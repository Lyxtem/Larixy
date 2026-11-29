// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
	DiscordTemplateLookupFailure,
	DiscordTemplateLookupResponse,
} from '@larixy/schema/src/domains/guild/GuildTemplateLookupSchemas';

const TEMPLATE_ENDPOINT_ORIGIN = 'https://discord.com';
const TEMPLATE_ENDPOINT_PATH = '/api/v10/guilds/templates/';
const FETCH_TIMEOUT_MS = 15_000;
const MAX_TEMPLATE_RESPONSE_BYTES = 4 * 1024 * 1024;
const TEMPLATE_CODE_PATTERN = /^[A-Za-z0-9]{1,64}$/;
const TEMPLATE_LOOKUP_USER_AGENT =
	'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

class ResponseTooLargeError extends Error {
	public constructor() {
		super('Template response exceeded the size cap');
		this.name = 'ResponseTooLargeError';
	}
}

function failure(kind: DiscordTemplateLookupFailure): DiscordTemplateLookupResponse {
	return {ok: false, failure: kind};
}

async function readBoundedText(response: Response): Promise<string> {
	const declaredLength = Number.parseInt(response.headers.get('content-length') ?? '', 10);
	if (Number.isFinite(declaredLength) && declaredLength > MAX_TEMPLATE_RESPONSE_BYTES) {
		throw new ResponseTooLargeError();
	}
	if (response.body === null) {
		return '';
	}
	const reader = response.body.getReader();
	const chunks: Array<Uint8Array> = [];
	let received = 0;
	try {
		for (;;) {
			const {done, value} = await reader.read();
			if (done) {
				break;
			}
			received += value.byteLength;
			if (received > MAX_TEMPLATE_RESPONSE_BYTES) {
				throw new ResponseTooLargeError();
			}
			chunks.push(value);
		}
	} finally {
		reader.cancel().catch(() => undefined);
	}
	return Buffer.concat(chunks).toString('utf8');
}

/**
 * Server-side twin of the desktop app's template fetch: web and mobile
 * clients cannot call the other platform's API from the browser, so the
 * API resolves the template code for them and answers with the exact
 * same result contract the desktop bridge uses.
 */
export class DiscordTemplateLookupService {
	async lookup(code: string): Promise<DiscordTemplateLookupResponse> {
		if (!TEMPLATE_CODE_PATTERN.test(code)) {
			return failure('invalid_code');
		}
		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
		try {
			const response = await fetch(`${TEMPLATE_ENDPOINT_ORIGIN}${TEMPLATE_ENDPOINT_PATH}${code}`, {
				method: 'GET',
				headers: {
					Accept: 'application/json',
					'User-Agent': TEMPLATE_LOOKUP_USER_AGENT,
				},
				cache: 'no-store',
				credentials: 'omit',
				redirect: 'error',
				signal: controller.signal,
			});
			if (response.status === 404) {
				return failure('not_found');
			}
			if (response.status === 429) {
				return failure('rate_limited');
			}
			if (!response.ok) {
				return failure('network');
			}
			let template: unknown;
			try {
				template = JSON.parse(await readBoundedText(response));
			} catch (error) {
				if (controller.signal.aborted) {
					throw error;
				}
				return failure('invalid_response');
			}
			if (typeof template !== 'object' || template === null || Array.isArray(template)) {
				return failure('invalid_response');
			}
			return {ok: true, template: template as Record<string, unknown>};
		} catch {
			return failure('network');
		} finally {
			clearTimeout(timeout);
		}
	}
}
