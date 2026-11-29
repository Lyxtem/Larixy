// SPDX-License-Identifier: Apache-2.0

/**
 * The minimal WebSocket surface the gateway client needs, shaped like
 * the standard (WHATWG) WebSocket so the runtime's global WebSocket,
 * the `ws` package and test doubles all fit it.
 */
export interface WebSocketLike {
	readonly readyState: number;
	send(data: string): void;
	close(code?: number, reason?: string): void;
	addEventListener(type: 'open', listener: () => void): void;
	addEventListener(type: 'message', listener: (event: {data: unknown}) => void): void;
	addEventListener(type: 'close', listener: (event: {code: number; reason: string}) => void): void;
	addEventListener(type: 'error', listener: (event: {message?: string; error?: unknown}) => void): void;
	removeEventListener(type: string, listener: (...args: never[]) => void): void;
}

export type WebSocketFactory = (url: string) => WebSocketLike;

export const WEBSOCKET_OPEN = 1;

/**
 * The default factory: the runtime's global WebSocket (Node >= 21,
 * every browser, Bun, Deno). On Node 20 the global exists only behind
 * a flag, so pass any compliant implementation instead — the `ws`
 * package is the usual choice:
 *
 *   import WebSocket from 'ws';
 *   new GatewayClient({token, webSocket: (url) => new WebSocket(url)})
 */
export function defaultWebSocketFactory(url: string): WebSocketLike {
	const Ctor = (globalThis as {WebSocket?: new (url: string) => WebSocketLike}).WebSocket;
	if (!Ctor) {
		throw new Error(
			'No global WebSocket in this runtime. Pass one via the `webSocket` option (for example the `ws` package).',
		);
	}
	return new Ctor(url);
}

/** Normalize a message event's data (string, Buffer, Uint8Array, ArrayBuffer) to text. */
export function messageDataToText(data: unknown): string | null {
	if (typeof data === 'string') {
		return data;
	}
	if (data instanceof Uint8Array) {
		return new TextDecoder().decode(data);
	}
	if (data instanceof ArrayBuffer) {
		return new TextDecoder().decode(new Uint8Array(data));
	}
	return null;
}
