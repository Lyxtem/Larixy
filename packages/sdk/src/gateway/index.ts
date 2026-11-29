// SPDX-License-Identifier: Apache-2.0

/**
 * The gateway client: a state-machine WebSocket connection with
 * heartbeat tracking, resume inside the replay window, close-code
 * driven recovery and a dispatcher typed by the gateway event map.
 * Bring your own WebSocket implementation, or use the runtime's
 * global one (Node >= 21).
 */

export {GatewayClient} from './client';
export type {GatewayClientEventMap, GatewayClientOptions, GatewayClientState, GatewayReconnectOptions} from './client';
export {GatewayCloseError, GatewayError} from './errors';
export {defaultWebSocketFactory} from './socket';
export type {WebSocketFactory, WebSocketLike} from './socket';
