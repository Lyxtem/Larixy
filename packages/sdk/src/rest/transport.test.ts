// SPDX-License-Identifier: Apache-2.0

import {describe, expect, it} from 'vitest';
import {LarixyAPIError, LarixyRateLimitError} from './errors';
import {bucketKey, RestTransport} from './transport';

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: {'content-type': 'application/json', ...headers},
	});
}

function scriptedFetch(script: Array<Response | Error>, calls: Array<{url: string; init?: RequestInit}>) {
	return async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
		calls.push({url: String(input), init});
		const next = script.shift();
		if (!next) {
			throw new Error('scripted fetch exhausted');
		}
		if (next instanceof Error) {
			throw next;
		}
		return next;
	};
}

const base = {token: 'test-token', baseUrl: 'https://instance.test/api/v1'};

describe('RestTransport', () => {
	it('sends the Bot authorization header and parses JSON', async () => {
		const calls: Array<{url: string; init?: RequestInit}> = [];
		const transport = new RestTransport({
			...base,
			fetch: scriptedFetch([jsonResponse(200, {id: '42'})], calls) as typeof fetch,
		});
		const result = await transport.request<{id: string}>('GET', '/users/@me');
		expect(result.id).toBe('42');
		const headers = (calls[0].init?.headers ?? {}) as Record<string, string>;
		expect(headers.authorization).toBe('Bot test-token');
	});

	it('absorbs a 429 using the body retry_after and retries', async () => {
		const calls: Array<{url: string; init?: RequestInit}> = [];
		const transport = new RestTransport({
			...base,
			fetch: scriptedFetch(
				[
					jsonResponse(429, {code: 'RATE_LIMITED', message: 'slow down', retry_after: 0.01, global: false}),
					jsonResponse(200, {ok: true}),
				],
				calls,
			) as typeof fetch,
		});
		const result = await transport.request<{ok: boolean}>('POST', '/channels/1575916858895237124/messages', {
			json: {content: 'hi'},
		});
		expect(result.ok).toBe(true);
		expect(calls.length).toBe(2);
	});

	it('surfaces a LarixyRateLimitError when the retry budget runs out', async () => {
		const calls: Array<{url: string; init?: RequestInit}> = [];
		const transport = new RestTransport({
			...base,
			maxRateLimitRetries: 1,
			fetch: scriptedFetch(
				[
					jsonResponse(429, {code: 'RATE_LIMITED', message: 'slow down', retry_after: 0.01, global: true}),
					jsonResponse(429, {code: 'RATE_LIMITED', message: 'slow down', retry_after: 0.01, global: true}),
				],
				calls,
			) as typeof fetch,
		});
		await expect(transport.request('GET', '/users/@me')).rejects.toBeInstanceOf(LarixyRateLimitError);
	});

	it('maps error bodies onto LarixyAPIError with code and field errors', async () => {
		const calls: Array<{url: string; init?: RequestInit}> = [];
		const transport = new RestTransport({
			...base,
			fetch: scriptedFetch(
				[jsonResponse(400, {code: 'VALIDATION_ERROR', message: 'bad', errors: [{path: 'name', message: 'too short'}]})],
				calls,
			) as typeof fetch,
		});
		const error = await transport.request('POST', '/guilds', {json: {}}).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(LarixyAPIError);
		const apiError = error as LarixyAPIError;
		expect(apiError.status).toBe(400);
		expect(apiError.code).toBe('VALIDATION_ERROR');
		expect(apiError.fieldErrors?.[0].path).toBe('name');
	});

	it('retries a 503 on an idempotent method but not on POST', async () => {
		const getCalls: Array<{url: string; init?: RequestInit}> = [];
		const getTransport = new RestTransport({
			...base,
			fetch: scriptedFetch([jsonResponse(503, {code: 'X', message: 'down'}), jsonResponse(200, {ok: true})], getCalls) as typeof fetch,
		});
		await expect(getTransport.request('GET', '/users/@me')).resolves.toEqual({ok: true});

		const postCalls: Array<{url: string; init?: RequestInit}> = [];
		const postTransport = new RestTransport({
			...base,
			fetch: scriptedFetch([jsonResponse(503, {code: 'X', message: 'down'})], postCalls) as typeof fetch,
		});
		await expect(postTransport.request('POST', '/guilds', {json: {}})).rejects.toBeInstanceOf(LarixyAPIError);
		expect(postCalls.length).toBe(1);
	});
});

describe('bucketKey', () => {
	it('keeps the major id and normalizes the rest', () => {
		expect(bucketKey('POST', '/channels/1575916858895237124/messages')).toBe(
			'POST /channels/1575916858895237124/messages',
		);
		expect(bucketKey('DELETE', '/channels/1575916858895237124/messages/1575916858895237999')).toBe(
			'DELETE /channels/1575916858895237124/messages/:id',
		);
		expect(bucketKey('GET', '/users/@me')).toBe('GET /users/@me');
	});
});
