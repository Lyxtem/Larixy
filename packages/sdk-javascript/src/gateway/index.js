// SPDX-License-Identifier: Apache-2.0

/**
 * The gateway client: a state-machine WebSocket connection with
 * heartbeat tracking, resume inside the replay window, close-code
 * driven recovery and a dispatcher keyed by the gateway event map.
 * Bring your own WebSocket implementation, or use the runtime's
 * global one (Node >= 21; on Node 20 pass the `ws` package).
 */

export {GatewayClient, withGatewayQuery} from './client.js';
export {GatewayCloseError, GatewayError} from './errors.js';
export {Emitter} from './emitter.js';
export {WEBSOCKET_OPEN, defaultWebSocketFactory, messageDataToText} from './socket.js';
