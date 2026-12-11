// SPDX-License-Identifier: Apache-2.0

/**
 * An error answered by the Larixy API. Branch on `code` (stable,
 * machine-readable); `message` is localized human text for logs.
 * Unknown future codes keep their raw string value, so comparisons
 * against the API's error catalog stay forward-compatible.
 */
export class LarixyAPIError extends Error {
	/**
	 * @param {object} init
	 * @param {number} init.status HTTP status of the response.
	 * @param {string} init.code Stable machine-readable error code.
	 * @param {string} init.message Human-readable message.
	 * @param {Array<{path: string, code?: string, message: string}>} [init.fieldErrors]
	 * @param {*} [init.raw] The parsed error body, untouched.
	 * @param {string} init.method
	 * @param {string} init.path
	 */
	constructor(init) {
		super(init.message);
		this.name = 'LarixyAPIError';
		this.status = init.status;
		this.code = init.code;
		this.fieldErrors = init.fieldErrors;
		this.raw = init.raw;
		this.method = init.method;
		this.path = init.path;
	}

	static fromBody(status, body, method, path) {
		const parsed = body ?? {};
		return new LarixyAPIError({
			status,
			code: typeof parsed.code === 'string' ? parsed.code : 'UNKNOWN_ERROR',
			message: typeof parsed.message === 'string' ? parsed.message : `HTTP ${status}`,
			fieldErrors: Array.isArray(parsed.errors) ? parsed.errors : undefined,
			raw: body,
			method,
			path,
		});
	}

	/** Slowmode is a 400 with this code, not a 429; it carries retry_after. */
	get isSlowmode() {
		return this.code === 'SLOWMODE_RATE_LIMITED';
	}

	/** Seconds to wait before retrying a slowmode-limited send, when given. */
	get slowmodeRetryAfter() {
		return typeof this.raw?.retry_after === 'number' ? this.raw.retry_after : undefined;
	}
}

/**
 * A 429 the transport could not absorb within its retry budget (or
 * with retries disabled). `retryAfter` is in seconds, from the
 * response body — the value the API actually enforces.
 */
export class LarixyRateLimitError extends LarixyAPIError {
	constructor(init) {
		super({
			status: 429,
			code: typeof init.body.code === 'string' ? init.body.code : 'RATE_LIMITED',
			message: typeof init.body.message === 'string' ? init.body.message : 'Rate limited',
			raw: init.body,
			method: init.method,
			path: init.path,
		});
		this.name = 'LarixyRateLimitError';
		this.retryAfter = init.retryAfter;
		this.global = init.global;
		this.scope = init.scope;
		this.bucket = init.bucket;
	}
}
