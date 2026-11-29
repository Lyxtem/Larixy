// SPDX-License-Identifier: Apache-2.0

/** A protocol-level gateway problem (bad frame, GATEWAY_ERROR payload, misuse). */
export class GatewayError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'GatewayError';
	}
}

/**
 * The gateway closed the connection. `fatal` says whether the client
 * gave up reconnecting (authentication failed, or the configured
 * reconnect budget ran out); a non-fatal close is followed by a
 * resume or a fresh identify.
 */
export class GatewayCloseError extends GatewayError {
	readonly code: number;
	readonly reason: string;
	readonly fatal: boolean;

	constructor(code: number, reason: string, fatal: boolean) {
		super(`Gateway closed with code ${code}${reason ? `: ${reason}` : ''}`);
		this.name = 'GatewayCloseError';
		this.code = code;
		this.reason = reason;
		this.fatal = fatal;
	}
}
