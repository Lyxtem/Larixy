// SPDX-License-Identifier: Apache-2.0

import {GatewayCloseCodes, GatewayOpcodes} from '../types/index.js';
import {GATEWAY_VERSION, VERSION} from '../version.js';
import {Emitter} from './emitter.js';
import {GatewayCloseError, GatewayError} from './errors.js';
import {WEBSOCKET_OPEN, defaultWebSocketFactory, messageDataToText} from './socket.js';

const FATAL_CLOSE_CODES = new Set([GatewayCloseCodes.AuthenticationFailed]);
const SESSION_DEAD_CLOSE_CODES = new Set([GatewayCloseCodes.InvalidSeq, GatewayCloseCodes.SessionTimeout]);

/**
 * The gateway refuses connections without an API version (close
 * 4012, "Invalid API version"): the URL must carry ?v=<version> and
 * the encoding, exactly like the official clients send
 * (?v=1&encoding=json). The URL handed out by GET /gateway/bot has
 * neither, so both are appended here unless already present.
 */
export function withGatewayQuery(url) {
	const parsed = new URL(url);
	if (!parsed.searchParams.has('v')) {
		parsed.searchParams.set('v', String(GATEWAY_VERSION));
	}
	if (!parsed.searchParams.has('encoding')) {
		parsed.searchParams.set('encoding', 'json');
	}
	return parsed.toString();
}

/**
 * The gateway client: an explicit state machine over one WebSocket.
 *
 * connect -> HELLO -> IDENTIFY (or RESUME while the 60 s replay
 * window lasts) -> READY. Heartbeats run on the server-given
 * interval; a missed ACK marks the connection a zombie and forces a
 * resume. Close codes decide the recovery: authentication failure is
 * fatal, a dead session re-identifies, everything else resumes.
 * There are no intents: filtering is `ignoredEvents` plus the lazy
 * request opcodes.
 *
 * Events: every dispatch by its gateway name (e.g. 'MESSAGE_CREATE',
 * 'INTERACTION_CREATE'), plus 'disconnected' ({code, reason, fatal}),
 * 'reconnecting' ({attempt, delayMs}) and 'error' (Error).
 *
 * @typedef {object} GatewayClientOptions
 * @property {string} token Bot token, without the `Bot ` prefix.
 * @property {string} [url] Explicit gateway URL. Wins over resolveUrl.
 * @property {Function} [resolveUrl] Async gateway URL discovery (wired to REST by the high-level client).
 * @property {Function} [webSocket] WebSocket implementation factory. Defaults to the global WebSocket.
 * @property {object} [properties] Identify connection properties; sensible SDK defaults are filled in.
 * @property {object} [presence] Presence sent with Identify.
 * @property {number} [flags] Identify session flags (GatewayIdentifyFlags).
 * @property {string[]} [ignoredEvents] Gateway events the session is not interested in.
 * @property {[number, number]} [shard]
 * @property {object} [reconnect] {maxAttempts?, baseDelayMs? (default 1000), maxDelayMs? (default 30000)}.
 */
export class GatewayClient extends Emitter {
	/** @type {'idle'|'connecting'|'identifying'|'resuming'|'ready'|'reconnecting'|'disconnected'|'closed'} */
	state = 'idle';
	sessionId = null;
	lastSeq = null;
	/** The bot's own user object, from READY. */
	user = null;
	options;

	#socket = null;
	#heartbeatTimer = null;
	#heartbeatAcked = true;
	#reconnectTimer = null;
	#reconnectAttempts = 0;
	#manualClose = false;
	#readyDeferred = null;
	#connectPromise = null;
	#lastPresence = null;
	#pendingPresence = null;
	#presenceRetryTimer = null;

	/** @param {GatewayClientOptions} options */
	constructor(options) {
		super();
		this.options = options;
	}

	/** Open the connection; resolves on the first READY or RESUMED. */
	connect() {
		if (this.#connectPromise) {
			return this.#connectPromise;
		}
		this.#manualClose = false;
		this.#connectPromise = new Promise((resolve, reject) => {
			this.#readyDeferred = {resolve, reject};
		});
		void this.#openSocket();
		return this.#connectPromise;
	}

	/** Close for good: no reconnect, pending connect() rejects. */
	disconnect() {
		this.#manualClose = true;
		if (this.#presenceRetryTimer) {
			clearTimeout(this.#presenceRetryTimer);
			this.#presenceRetryTimer = null;
		}
		this.#pendingPresence = null;
		this.#clearReconnectTimer();
		this.#stopHeartbeat();
		this.state = 'closed';
		this.#socket?.close(1000, 'Client disconnect');
		this.#socket = null;
		this.#settleReady(new GatewayError('Disconnected by the client'));
		this.#connectPromise = null;
	}

	/**
	 * op 3: update the session presence. Rich Presence: `activities`
	 * holds at most one activity in V1 (bots only; plain objects or
	 * ActivityBuilder). Omitting `activities` leaves it unchanged;
	 * `[]` or `null` clears it. Non-fatal rejections arrive as
	 * PRESENCE_ERROR. On `rate_limited` the SDK waits `retry_after`
	 * seconds and sends only the latest presence requested in the
	 * meantime; intermediate requests during the wait are dropped.
	 */
	updatePresence(presence) {
		const normalized = normalizePresence(presence);
		this.#lastPresence = normalized;
		if (this.#presenceRetryTimer) {
			this.#pendingPresence = normalized;
			return;
		}
		this.send(GatewayOpcodes.PresenceUpdate, normalized);
	}

	#handlePresenceError(payload) {
		if (!payload || payload.code !== 'rate_limited' || this.#presenceRetryTimer) {
			return;
		}
		this.#pendingPresence = this.#lastPresence;
		const delayMs = Math.max(0, (payload.retry_after ?? 0) * 1000);
		this.#presenceRetryTimer = setTimeout(() => {
			this.#presenceRetryTimer = null;
			const pending = this.#pendingPresence;
			this.#pendingPresence = null;
			if (pending && !this.#manualClose) {
				try {
					this.send(GatewayOpcodes.PresenceUpdate, pending);
				} catch {
					// Socket gone; next updatePresence after reconnect wins.
				}
			}
		}, delayMs);
	}

	/** op 8: request guild members (answer arrives as GUILD_MEMBERS_CHUNK). */
	requestGuildMembers(payload) {
		this.send(GatewayOpcodes.RequestGuildMembers, payload);
	}

	/** op 14: lazy-load a channel/guild slice the session has not received yet. */
	lazyRequest(payload) {
		this.send(GatewayOpcodes.LazyRequest, payload);
	}

	/** op 4: join/move/leave a voice channel. */
	updateVoiceState(payload) {
		this.send(GatewayOpcodes.VoiceStateUpdate, payload);
	}

	/** Raw opcode escape hatch. Throws when the socket is not open. */
	send(op, data) {
		if (!this.#socket || this.#socket.readyState !== WEBSOCKET_OPEN) {
			throw new GatewayError('Gateway socket is not open');
		}
		this.#socket.send(JSON.stringify({op, d: data}));
	}

	// --- connection lifecycle ---

	async #openSocket() {
		this.state = this.sessionId ? 'resuming' : 'connecting';
		let url;
		try {
			url = this.options.url ?? (this.options.resolveUrl ? await this.options.resolveUrl() : 'wss://larixy.xyz/gateway');
		} catch (error) {
			this.#handleFatal(error instanceof Error ? error : new GatewayError(String(error)));
			return;
		}
		let socket;
		try {
			socket = (this.options.webSocket ?? defaultWebSocketFactory)(withGatewayQuery(url));
		} catch (error) {
			this.#handleFatal(error instanceof Error ? error : new GatewayError(String(error)));
			return;
		}
		this.#socket = socket;
		// Events from a stale socket (replaced by a restart) are ignored:
		// its close was already handled by whoever replaced it.
		socket.addEventListener('message', (event) => {
			if (this.#socket === socket) {
				this.#handleMessage(event.data);
			}
		});
		socket.addEventListener('close', (event) => {
			if (this.#socket === socket) {
				this.#handleClose(event.code, event.reason ?? '');
			}
		});
		socket.addEventListener('error', (event) => {
			if (this.#socket === socket) {
				this.emit('error', event.error instanceof Error ? event.error : new GatewayError(event.message ?? 'WebSocket error'));
			}
		});
	}

	#handleMessage(data) {
		const text = messageDataToText(data);
		if (text === null) {
			return;
		}
		let payload;
		try {
			payload = JSON.parse(text);
		} catch {
			this.emit('error', new GatewayError('Received a non-JSON gateway frame'));
			return;
		}
		if (typeof payload.s === 'number') {
			this.lastSeq = payload.s;
		}
		switch (payload.op) {
			case GatewayOpcodes.Hello:
				this.#handleHello(payload.d);
				break;
			case GatewayOpcodes.Heartbeat:
				this.#sendHeartbeat();
				break;
			case GatewayOpcodes.HeartbeatAck:
				this.#heartbeatAcked = true;
				break;
			case GatewayOpcodes.Dispatch:
				this.#handleDispatch(payload);
				break;
			case GatewayOpcodes.Reconnect:
				this.#restartSocket(true);
				break;
			case GatewayOpcodes.InvalidSession:
				this.#handleInvalidSession(payload.d === true);
				break;
			case GatewayOpcodes.GatewayError:
				this.emit('error', new GatewayError(`Gateway error payload: ${JSON.stringify(payload.d)}`));
				break;
			default:
				break;
		}
	}

	#handleHello(hello) {
		this.#startHeartbeat(hello.heartbeat_interval);
		if (this.sessionId && this.lastSeq !== null) {
			this.state = 'resuming';
			this.send(GatewayOpcodes.Resume, {
				token: this.options.token,
				session_id: this.sessionId,
				seq: this.lastSeq,
			});
		} else {
			this.state = 'identifying';
			this.send(GatewayOpcodes.Identify, {
				token: this.options.token,
				properties: {
					os: typeof process !== 'undefined' ? process.platform : 'unknown',
					browser: `larixy-js ${VERSION}`,
					device: `larixy-js ${VERSION}`,
					...this.options.properties,
				},
				presence: this.options.presence,
				flags: this.options.flags,
				ignored_events: this.options.ignoredEvents,
				shard: this.options.shard,
			});
		}
	}

	#handleDispatch(payload) {
		if (!payload.t) {
			return;
		}
		if (payload.t === 'READY') {
			this.sessionId = payload.d.session_id;
			this.user = payload.d.user;
			this.#reconnectAttempts = 0;
			this.state = 'ready';
			this.#settleReady();
		} else if (payload.t === 'RESUMED') {
			this.#reconnectAttempts = 0;
			this.state = 'ready';
			this.#settleReady();
		} else if (payload.t === 'PRESENCE_ERROR') {
			this.#handlePresenceError(payload.d);
		}
		this.emit(payload.t, payload.d);
	}

	#handleInvalidSession(resumable) {
		if (!resumable) {
			this.sessionId = null;
			this.lastSeq = null;
			this.user = null;
		}
		// The gateway closes after an invalid session; reconnect fresh.
		this.#restartSocket(resumable);
	}

	#handleClose(code, reason) {
		this.#stopHeartbeat();
		this.#socket = null;
		if (this.#manualClose) {
			return;
		}
		if (FATAL_CLOSE_CODES.has(code)) {
			this.sessionId = null;
			this.lastSeq = null;
			const error = new GatewayCloseError(code, reason, true);
			this.state = 'closed';
			this.emit('disconnected', {code, reason, fatal: true});
			this.#settleReady(error);
			this.#connectPromise = null;
			return;
		}
		if (SESSION_DEAD_CLOSE_CODES.has(code)) {
			this.sessionId = null;
			this.lastSeq = null;
			this.user = null;
		}
		this.emit('disconnected', {code, reason, fatal: false});
		this.#scheduleReconnect();
	}

	#restartSocket(resume) {
		if (!resume) {
			this.sessionId = null;
			this.lastSeq = null;
		}
		this.#stopHeartbeat();
		const socket = this.#socket;
		this.#socket = null;
		socket?.close();
		if (!this.#manualClose) {
			this.#scheduleReconnect();
		}
	}

	#scheduleReconnect() {
		const maxAttempts = this.options.reconnect?.maxAttempts;
		this.#reconnectAttempts += 1;
		if (maxAttempts !== undefined && this.#reconnectAttempts > maxAttempts) {
			const error = new GatewayCloseError(1006, 'Reconnect attempts exhausted', true);
			this.state = 'closed';
			this.emit('disconnected', {code: error.code, reason: error.reason, fatal: true});
			this.#settleReady(error);
			this.#connectPromise = null;
			return;
		}
		const base = this.options.reconnect?.baseDelayMs ?? 1000;
		const cap = this.options.reconnect?.maxDelayMs ?? 30_000;
		const backoff = Math.min(cap, base * 2 ** (this.#reconnectAttempts - 1));
		const delayMs = backoff + Math.floor(Math.random() * Math.min(250, backoff));
		this.state = 'reconnecting';
		this.emit('reconnecting', {attempt: this.#reconnectAttempts, delayMs});
		this.#reconnectTimer = setTimeout(() => {
			this.#reconnectTimer = null;
			void this.#openSocket();
		}, delayMs);
	}

	#handleFatal(error) {
		this.state = 'closed';
		this.emit('error', error);
		this.#settleReady(error);
		this.#connectPromise = null;
	}

	// --- heartbeat ---

	#startHeartbeat(intervalMs) {
		this.#stopHeartbeat();
		this.#heartbeatAcked = true;
		this.#heartbeatTimer = setInterval(() => {
			if (!this.#heartbeatAcked) {
				// Zombie connection: the gateway stopped acknowledging.
				this.#restartSocket(true);
				return;
			}
			this.#sendHeartbeat();
		}, intervalMs);
	}

	#sendHeartbeat() {
		try {
			this.send(GatewayOpcodes.Heartbeat, this.lastSeq);
			this.#heartbeatAcked = false;
		} catch {
			// Socket already gone; the close handler owns recovery.
		}
	}

	#stopHeartbeat() {
		if (this.#heartbeatTimer) {
			clearInterval(this.#heartbeatTimer);
			this.#heartbeatTimer = null;
		}
	}

	// --- helpers ---

	#settleReady(error) {
		if (!this.#readyDeferred) {
			return;
		}
		const deferred = this.#readyDeferred;
		this.#readyDeferred = null;
		if (error) {
			deferred.reject(error);
		} else {
			deferred.resolve();
		}
	}

	#clearReconnectTimer() {
		if (this.#reconnectTimer) {
			clearTimeout(this.#reconnectTimer);
			this.#reconnectTimer = null;
		}
	}
}

/** Convert ActivityBuilder activities to plain objects (copy on write). */
function normalizePresence(presence) {
	if (!presence || !Array.isArray(presence.activities)) {
		return presence;
	}
	const activities = presence.activities.map((activity) =>
		activity && typeof activity.toJSON === 'function' && activity.constructor?.name === 'ActivityBuilder'
			? activity.toJSON()
			: activity,
	);
	return activities.some((activity, i) => activity !== presence.activities[i])
		? {...presence, activities}
		: presence;
}
