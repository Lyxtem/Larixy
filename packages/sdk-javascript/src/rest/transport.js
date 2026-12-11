// SPDX-License-Identifier: Apache-2.0

import {VERSION} from '../version.js';
import {LarixyAPIError, LarixyRateLimitError} from './errors.js';
import {BucketQueue, jitter, sleep} from './rateLimit.js';

const IDEMPOTENT = new Set(['GET', 'HEAD', 'PUT', 'DELETE', 'OPTIONS']);

/**
 * The HTTP engine of the REST client: instance discovery, auth,
 * per-bucket queues, 429 absorption with the body's retry_after,
 * global-limit pauses, and bounded backoff retries on 5xx/network
 * failures for idempotent methods. Non-idempotent requests (such as
 * sending a message) are never retried blindly, so a flaky network
 * cannot post twice.
 *
 * @typedef {object} RestTransportOptions
 * @property {string} token Bot token, without the `Bot ` prefix.
 * @property {string} [baseUrl] Full API base URL (e.g. https://larixy.xyz/api/v1). Skips discovery.
 * @property {string} [origin] Instance origin used for discovery. Defaults to https://larixy.xyz.
 * @property {Function} [fetch] Custom fetch implementation (tests, proxies). Defaults to global fetch.
 * @property {string} [userAgent]
 * @property {number} [maxRateLimitRetries] How many times a 429 is absorbed before surfacing. Default 5.
 * @property {number} [maxServerRetries] Retries for 5xx/network failures on idempotent methods. Default 2.
 *
 * @typedef {object} RequestOptions
 * @property {object} [query] Query parameters; values are stringified, null/undefined skipped.
 * @property {*} [json] JSON body.
 * @property {FormData} [formData] Multipart body (wins over json).
 * @property {boolean} [auth] Send the Authorization header. Default true.
 * @property {string} [reason] Audit-trail reason header some moderation routes accept.
 */
export class RestTransport {
	/** The per-bucket queue every request runs through. */
	queue = new BucketQueue();

	#token;
	#origin;
	#explicitBaseUrl;
	#fetchFn;
	#userAgent;
	#maxRateLimitRetries;
	#maxServerRetries;
	#baseUrlPromise;
	#wellKnownPromise;

	/** @param {RestTransportOptions} options */
	constructor(options) {
		this.#token = options.token;
		this.#origin = (options.origin ?? 'https://larixy.xyz').replace(/\/+$/, '');
		this.#explicitBaseUrl = options.baseUrl?.replace(/\/+$/, '');
		this.#fetchFn = options.fetch ?? fetch;
		this.#userAgent = options.userAgent ?? `larixy-js/${VERSION} (Node ${process.versions.node})`;
		this.#maxRateLimitRetries = options.maxRateLimitRetries ?? 5;
		this.#maxServerRetries = options.maxServerRetries ?? 2;
	}

	/** The instance's discovery document (/.well-known/larixy), cached. */
	async wellKnown() {
		this.#wellKnownPromise ??= (async () => {
			const res = await this.#fetchFn(`${this.#origin}/.well-known/larixy`, {
				headers: {accept: 'application/json', 'user-agent': this.#userAgent},
			});
			if (!res.ok) {
				throw new Error(`Instance discovery failed: HTTP ${res.status}`);
			}
			return res.json();
		})();
		return this.#wellKnownPromise;
	}

	/** The API base URL: explicit, discovered, or the conventional fallback. */
	async baseUrl() {
		if (this.#explicitBaseUrl) {
			return this.#explicitBaseUrl;
		}
		this.#baseUrlPromise ??= (async () => {
			try {
				const wellKnown = await this.wellKnown();
				const api = wellKnown.endpoints?.api;
				if (typeof api === 'string' && api.length > 0) {
					return api.replace(/\/+$/, '');
				}
			} catch {
				// Discovery is an optimization; the conventional path works.
			}
			return `${this.#origin}/api/v1`;
		})();
		return this.#baseUrlPromise;
	}

	/** The gateway URL from discovery (used by the gateway client). */
	async gatewayUrl() {
		const wellKnown = await this.wellKnown();
		return wellKnown.endpoints.gateway;
	}

	async request(method, path, options = {}) {
		const key = bucketKey(method, path);
		return this.queue.run(key, () => this.#execute(method, path, options, key));
	}

	/** A raw fetch against an absolute URL, without auth or queues (uploads). */
	async fetchRaw(url, init) {
		return this.#fetchFn(url, init);
	}

	async #execute(method, path, options, key) {
		const base = await this.baseUrl();
		const url = new URL(`${base}${path}`);
		if (options.query) {
			for (const [name, value] of Object.entries(options.query)) {
				if (value !== undefined && value !== null) {
					url.searchParams.set(name, String(value));
				}
			}
		}
		const headers = {
			accept: 'application/json',
			'user-agent': this.#userAgent,
		};
		if (options.auth !== false) {
			headers.authorization = `Bot ${this.#token}`;
		}
		if (options.reason) {
			headers['x-audit-log-reason'] = encodeURIComponent(options.reason);
		}
		let body;
		if (options.formData) {
			body = options.formData;
		} else if (options.json !== undefined) {
			headers['content-type'] = 'application/json';
			body = JSON.stringify(options.json);
		}

		let rateLimitAttempts = 0;
		let serverAttempts = 0;
		for (;;) {
			let res;
			try {
				res = await this.#fetchFn(url, {method, headers, body});
			} catch (networkError) {
				if (IDEMPOTENT.has(method) && serverAttempts < this.#maxServerRetries) {
					serverAttempts += 1;
					await sleep(jitter(500 * 2 ** serverAttempts));
					continue;
				}
				throw networkError;
			}
			this.queue.updateFromHeaders(key, res.headers);

			if (res.status === 429) {
				const parsed = await safeJson(res);
				const retryAfter = typeof parsed?.retry_after === 'number' ? parsed.retry_after : 1;
				const global = parsed?.global === true || res.headers.get('x-ratelimit-scope') === 'global';
				if (rateLimitAttempts < this.#maxRateLimitRetries) {
					rateLimitAttempts += 1;
					this.queue.pause(key, jitter(retryAfter * 1000), global);
					// The pause applies to the NEXT acquire; this retry waits here.
					await sleep(jitter(retryAfter * 1000));
					continue;
				}
				throw new LarixyRateLimitError({
					body: parsed ?? {},
					retryAfter,
					global,
					scope: res.headers.get('x-ratelimit-scope') ?? undefined,
					bucket: res.headers.get('x-ratelimit-bucket') ?? undefined,
					method,
					path,
				});
			}

			if (res.status >= 500 && IDEMPOTENT.has(method) && serverAttempts < this.#maxServerRetries) {
				serverAttempts += 1;
				const retryAfterHeader = Number(res.headers.get('retry-after'));
				const waitMs = Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
					? retryAfterHeader * 1000
					: 500 * 2 ** serverAttempts;
				await sleep(jitter(waitMs));
				continue;
			}

			if (!res.ok) {
				throw LarixyAPIError.fromBody(res.status, await safeJson(res), method, path);
			}

			if (res.status === 204) {
				return undefined;
			}
			const contentType = res.headers.get('content-type') ?? '';
			if (contentType.includes('application/json')) {
				return res.json();
			}
			return res.text();
		}
	}
}

async function safeJson(res) {
	try {
		return await res.json();
	} catch {
		return null;
	}
}

const MAJOR_PARAM_PARENTS = new Set(['channels', 'guilds', 'webhooks']);

/**
 * Queue key for a route: the first id after a major resource
 * (channels/guilds/webhooks) stays in the key, every other id segment
 * is normalized away, mirroring how the API scopes its buckets.
 */
export function bucketKey(method, path) {
	const segments = path.split('/').filter(Boolean);
	const normalized = segments.map((segment, index) => {
		if (!/^\d{15,}$/.test(segment)) {
			return segment;
		}
		const parent = segments[index - 1];
		return parent && MAJOR_PARAM_PARENTS.has(parent) ? segment : ':id';
	});
	return `${method} /${normalized.join('/')}`;
}
