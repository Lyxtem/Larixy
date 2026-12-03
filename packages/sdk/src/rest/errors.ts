// SPDX-License-Identifier: Apache-2.0

import type {APIErrorCode, Error as ApiErrorBody, ThrottledError} from '../types/api.generated';

/** One field-level validation failure inside an API error body. */
export interface ApiFieldError {
	path: string;
	code?: string;
	message: string;
}

/**
 * An error answered by the Larixy API. Branch on `code` (stable,
 * machine-readable); `message` is localized human text for logs.
 * Unknown future codes keep their raw string value, so comparisons
 * against the APIErrorCode catalog stay forward-compatible.
 */
export class LarixyAPIError extends Error {
	/** HTTP status of the response. */
	readonly status: number;
	/** Stable machine-readable error code (APIErrorCode or a future code). */
	readonly code: APIErrorCode | (string & {});
	/** Field-level validation failures, when the API returned them. */
	readonly fieldErrors?: ApiFieldError[];
	/** The parsed error body, untouched. */
	readonly raw: unknown;
	readonly method: string;
	readonly path: string;

	constructor(init: {
		status: number;
		code: string;
		message: string;
		fieldErrors?: ApiFieldError[];
		raw: unknown;
		method: string;
		path: string;
	}) {
		super(init.message);
		this.name = 'LarixyAPIError';
		this.status = init.status;
		this.code = init.code;
		this.fieldErrors = init.fieldErrors;
		this.raw = init.raw;
		this.method = init.method;
		this.path = init.path;
	}

	static fromBody(status: number, body: unknown, method: string, path: string): LarixyAPIError {
		const parsed = (body ?? {}) as Partial<ApiErrorBody>;
		return new LarixyAPIError({
			status,
			code: typeof parsed.code === 'string' ? parsed.code : 'UNKNOWN_ERROR',
			message: typeof parsed.message === 'string' ? parsed.message : `HTTP ${status}`,
			fieldErrors: Array.isArray(parsed.errors) ? (parsed.errors as ApiFieldError[]) : undefined,
			raw: body,
			method,
			path,
		});
	}

	/** Slowmode is a 400 with this code, not a 429; it carries retry_after. */
	get isSlowmode(): boolean {
		return this.code === 'SLOWMODE_RATE_LIMITED';
	}

	/** Seconds to wait before retrying a slowmode-limited send, when given. */
	get slowmodeRetryAfter(): number | undefined {
		const raw = this.raw as {retry_after?: unknown} | null;
		return typeof raw?.retry_after === 'number' ? raw.retry_after : undefined;
	}
}

/**
 * The API error codes of the interaction endpoints, as a handwritten
 * mirror of APIErrorCodes in \@larixy/constants. The generated
 * APIErrorCode union predates the interaction endpoints, so until the
 * REST types are regenerated these constants keep comparisons like
 * `error.code === InteractionErrorCodes.UNKNOWN_INTERACTION` typed;
 * LarixyAPIError.code already accepts any string value.
 */
export const InteractionErrorCodes = {
	/** The interaction id is unknown, expired (15 min TTL), or the token does not match. */
	UNKNOWN_INTERACTION: 'UNKNOWN_INTERACTION',
	/** The interaction already received its one initial response. */
	INTERACTION_ALREADY_RESPONDED: 'INTERACTION_ALREADY_RESPONDED',
	/** A follow-up or @original edit was attempted before any initial response. */
	INTERACTION_NOT_RESPONDED: 'INTERACTION_NOT_RESPONDED',
	/** The callback type is part of the protocol but not implemented yet (modals). */
	INTERACTION_TYPE_NOT_IMPLEMENTED: 'INTERACTION_TYPE_NOT_IMPLEMENTED',
	/** The message's author is not a bot, webhook or system sender, so it cannot take interactions. */
	MESSAGE_NOT_INTERACTIVE: 'MESSAGE_NOT_INTERACTIVE',
	/** The custom_id does not exist in the message's component tree. */
	INTERACTION_COMPONENT_NOT_FOUND: 'INTERACTION_COMPONENT_NOT_FOUND',
	/** Bot accounts cannot create interactions; only human users can. */
	BOTS_CANNOT_CREATE_INTERACTIONS: 'BOTS_CANNOT_CREATE_INTERACTIONS',
} as const;
export type InteractionErrorCode = (typeof InteractionErrorCodes)[keyof typeof InteractionErrorCodes];

/**
 * A 429 the transport could not absorb within its retry budget (or
 * with retries disabled). `retryAfter` is in seconds, from the
 * response body — the value the API actually enforces.
 */
export class LarixyRateLimitError extends LarixyAPIError {
	readonly retryAfter: number;
	readonly global: boolean;
	readonly scope?: string;
	readonly bucket?: string;

	constructor(init: {
		body: Partial<ThrottledError> & Record<string, unknown>;
		retryAfter: number;
		global: boolean;
		scope?: string;
		bucket?: string;
		method: string;
		path: string;
	}) {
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
