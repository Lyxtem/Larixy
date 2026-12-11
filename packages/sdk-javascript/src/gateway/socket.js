// SPDX-License-Identifier: Apache-2.0

/**
 * The minimal WebSocket surface the gateway client needs, shaped like
 * the standard (WHATWG) WebSocket so the runtime's global WebSocket,
 * the `ws` package and test doubles all fit it.
 */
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
export function defaultWebSocketFactory(url) {
	const Ctor = globalThis.WebSocket;
	if (!Ctor) {
		throw new Error(
			'No global WebSocket in this runtime. Pass one via the `webSocket` option (for example the `ws` package).',
		);
	}
	return new Ctor(url);
}

/** Normalize a message event's data (string, Buffer, Uint8Array, ArrayBuffer) to text. */
export function messageDataToText(data) {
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
