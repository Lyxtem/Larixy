// SPDX-License-Identifier: Apache-2.0

import {
	GatewayCloseCodes,
	GatewayOpcodes,
	type GatewayEventMap,
	type GatewayPayload,
	type HelloPayload,
	type IdentifyPayload,
	type PresenceErrorPayload,
	type PresenceUpdatePayload,
	type ReadyPayload,
	type RequestGuildMembersPayload,
} from '../types/gateway';
import {GATEWAY_VERSION, VERSION} from '../version';
import {TypedEmitter} from './emitter';
import {GatewayCloseError, GatewayError} from './errors';
import {defaultWebSocketFactory, messageDataToText, WEBSOCKET_OPEN, type WebSocketFactory, type WebSocketLike} from './socket';

export interface GatewayReconnectOptions {
	/** Reconnect attempts before giving up. Default: unlimited. */
	maxAttempts?: number;
	/** First reconnect delay; doubles per attempt. Default 1000. */
	baseDelayMs?: number;
	/** Delay cap. Default 30000. */
	maxDelayMs?: number;
}

export interface GatewayClientOptions {
	/** Bot token, without the `Bot ` prefix. */
	token: string;
	/** Explicit gateway URL. Wins over resolveUrl. */
	url?: string;
	/** Async gateway URL discovery (wired to REST by the high-level client). */
	resolveUrl?: () => Promise<string>;
	/** WebSocket implementation factory. Defaults to the global WebSocket. */
	webSocket?: WebSocketFactory;
	/** Identify connection properties; sensible SDK defaults are filled in. */
	properties?: Partial<IdentifyPayload['properties']>;
	/** Presence sent with Identify. */
	presence?: PresenceUpdatePayload;
	/** Identify session flags (GatewayIdentifyFlags). */
	flags?: number;
	/** Gateway events the session is not interested in (ignored_events). */
	ignoredEvents?: string[];
	shard?: [number, number];
	reconnect?: GatewayReconnectOptions;
}

/** Client-level events, on top of every gateway dispatch event. */
export type GatewayClientEventMap = GatewayEventMap & {
	/** The socket closed. fatal: the client will not reconnect. */
	disconnected: {code: number; reason: string; fatal: boolean};
	/** A reconnect was scheduled after a drop. */
	reconnecting: {attempt: number; delayMs: number};
	/** A non-fatal protocol or socket error. */
	error: Error;
};

export type GatewayClientState =
	| 'idle'
	| 'connecting'
	| 'identifying'
	| 'resuming'
	| 'ready'
	| 'reconnecting'
	| 'disconnected'
	| 'closed';

const FATAL_CLOSE_CODES = new Set<number>([GatewayCloseCodes.AUTHENTICATION_FAILED]);
const SESSION_DEAD_CLOSE_CODES = new Set<number>([GatewayCloseCodes.INVALID_SEQ, GatewayCloseCodes.SESSION_TIMEOUT]);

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
 */
/**
 * The gateway refuses connections without an API version (close
 * 4012, "Invalid API version"): the URL must carry ?v=<version> and
 * the encoding, exactly like the official clients send
 * (?v=1&encoding=json). The URL handed out by GET /gateway/bot has
 * neither, so both are appended here unless already present.
 */
export function withGatewayQuery(url: string): string {
	const parsed = new URL(url);
	if (!parsed.searchParams.has('v')) {
		parsed.searchParams.set('v', String(GATEWAY_VERSION));
	}
	if (!parsed.searchParams.has('encoding')) {
		parsed.searchParams.set('encoding', 'json');
	}
	return parsed.toString();
}

export class GatewayClient extends TypedEmitter<GatewayClientEventMap> {
	readonly options: Required<Pick<GatewayClientOptions, 'token'>> & GatewayClientOptions;
	state: GatewayClientState = 'idle';
	sessionId: string | null = null;
	lastSeq: number | null = null;
	/** The bot's own user object, from READY. */
	user: ReadyPayload['user'] | null = null;

	private socket: WebSocketLike | null = null;
	private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
	private heartbeatAcked = true;
	private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	private reconnectAttempts = 0;
	private manualClose = false;
	private lastPresence: PresenceUpdatePayload | null = null;
	private pendingPresence: PresenceUpdatePayload | null = null;
	private presenceRetryTimer: ReturnType<typeof setTimeout> | null = null;
	private readyDeferred: {resolve: () => void; reject: (error: Error) => void} | null = null;
	private connectPromise: Promise<void> | null = null;

	constructor(options: GatewayClientOptions) {
		super();
		this.options = options;
	}

	/** Open the connection; resolves on the first READY or RESUMED. */
	connect(): Promise<void> {
		if (this.connectPromise) {
			return this.connectPromise;
		}
		this.manualClose = false;
		this.connectPromise = new Promise<void>((resolve, reject) => {
			this.readyDeferred = {resolve, reject};
		});
		void this.openSocket();
		return this.connectPromise;
	}

	/** Close for good: no reconnect, pending connect() rejects. */
	disconnect(): void {
		this.manualClose = true;
		if (this.presenceRetryTimer) {
			clearTimeout(this.presenceRetryTimer);
			this.presenceRetryTimer = null;
		}
		this.pendingPresence = null;
		this.clearReconnectTimer();
		this.stopHeartbeat();
		this.setState('closed');
		this.socket?.close(1000, 'Client disconnect');
		this.socket = null;
		this.settleReady(new GatewayError('Disconnected by the client'));
		this.connectPromise = null;
	}

	/**
	 * op 3: update the session presence. Omitting `activities` leaves
	 * the activity unchanged; `activities: []` (or `null`) clears it.
	 *
	 * If the gateway answers PRESENCE_ERROR `rate_limited`, the SDK
	 * waits `retry_after` seconds and then sends only the latest
	 * presence requested in the meantime; intermediate requests made
	 * during the wait are dropped here, never queued.
	 */
	updatePresence(presence: PresenceUpdatePayload): void {
		this.lastPresence = presence;
		if (this.presenceRetryTimer) {
			this.pendingPresence = presence;
			return;
		}
		this.send(GatewayOpcodes.PRESENCE_UPDATE, presence);
	}

	private handlePresenceError(payload: PresenceErrorPayload): void {
		if (payload.code !== 'rate_limited' || this.presenceRetryTimer) {
			return;
		}
		this.pendingPresence = this.lastPresence;
		const delayMs = Math.max(0, (payload.retry_after ?? 0) * 1000);
		this.presenceRetryTimer = setTimeout(() => {
			this.presenceRetryTimer = null;
			const pending = this.pendingPresence;
			this.pendingPresence = null;
			if (pending && !this.manualClose) {
				try {
					this.send(GatewayOpcodes.PRESENCE_UPDATE, pending);
				} catch {
					// Socket gone; the next updatePresence after reconnect wins.
				}
			}
		}, delayMs);
	}

	/** op 8: request guild members (answer arrives as GUILD_MEMBERS_CHUNK). */
	requestGuildMembers(payload: RequestGuildMembersPayload): void {
		this.send(GatewayOpcodes.REQUEST_GUILD_MEMBERS, payload);
	}

	/** op 14: lazy-load a channel/guild slice the session has not received yet. */
	lazyRequest(payload: unknown): void {
		this.send(GatewayOpcodes.LAZY_REQUEST, payload);
	}

	/** op 4: join/move/leave a voice channel. */
	updateVoiceState(payload: unknown): void {
		this.send(GatewayOpcodes.VOICE_STATE_UPDATE, payload);
	}

	/** Raw opcode escape hatch. Throws when the socket is not open. */
	send(op: number, data?: unknown): void {
		if (!this.socket || this.socket.readyState !== WEBSOCKET_OPEN) {
			throw new GatewayError('Gateway socket is not open');
		}
		const payload: GatewayPayload = {op: op as GatewayPayload['op'], d: data};
		this.socket.send(JSON.stringify(payload));
	}

	// --- connection lifecycle ---

	private async openSocket(): Promise<void> {
		this.setState(this.sessionId ? 'resuming' : 'connecting');
		let url: string;
		try {
			url = this.options.url ?? (this.options.resolveUrl ? await this.options.resolveUrl() : 'wss://larixy.xyz/gateway');
		} catch (error) {
			this.handleFatal(error instanceof Error ? error : new GatewayError(String(error)));
			return;
		}
		let socket: WebSocketLike;
		try {
			socket = (this.options.webSocket ?? defaultWebSocketFactory)(withGatewayQuery(url));
		} catch (error) {
			this.handleFatal(error instanceof Error ? error : new GatewayError(String(error)));
			return;
		}
		this.socket = socket;
		// Events from a stale socket (replaced by a restart) are ignored:
		// its close was already handled by whoever replaced it.
		socket.addEventListener('message', (event) => {
			if (this.socket === socket) {
				this.handleMessage(event.data);
			}
		});
		socket.addEventListener('close', (event) => {
			if (this.socket === socket) {
				this.handleClose(event.code, event.reason ?? '');
			}
		});
		socket.addEventListener('error', (event) => {
			if (this.socket === socket) {
				this.emit('error', event.error instanceof Error ? event.error : new GatewayError(event.message ?? 'WebSocket error'));
			}
		});
	}

	private handleMessage(data: unknown): void {
		const text = messageDataToText(data);
		if (text === null) {
			return;
		}
		let payload: GatewayPayload;
		try {
			payload = JSON.parse(text) as GatewayPayload;
		} catch {
			this.emit('error', new GatewayError('Received a non-JSON gateway frame'));
			return;
		}
		if (typeof payload.s === 'number') {
			this.lastSeq = payload.s;
		}
		switch (payload.op) {
			case GatewayOpcodes.HELLO:
				this.handleHello(payload.d as HelloPayload);
				break;
			case GatewayOpcodes.HEARTBEAT:
				this.sendHeartbeat();
				break;
			case GatewayOpcodes.HEARTBEAT_ACK:
				this.heartbeatAcked = true;
				break;
			case GatewayOpcodes.DISPATCH:
				this.handleDispatch(payload);
				break;
			case GatewayOpcodes.RECONNECT:
				this.restartSocket(true);
				break;
			case GatewayOpcodes.INVALID_SESSION:
				this.handleInvalidSession(payload.d === true);
				break;
			case GatewayOpcodes.GATEWAY_ERROR:
				this.emit('error', new GatewayError(`Gateway error payload: ${JSON.stringify(payload.d)}`));
				break;
			default:
				break;
		}
	}

	private handleHello(hello: HelloPayload): void {
		this.startHeartbeat(hello.heartbeat_interval);
		if (this.sessionId && this.lastSeq !== null) {
			this.setState('resuming');
			this.send(GatewayOpcodes.RESUME, {
				token: this.options.token,
				session_id: this.sessionId,
				seq: this.lastSeq,
			});
		} else {
			this.setState('identifying');
			const identify: IdentifyPayload = {
				token: this.options.token,
				properties: {
					os: typeof process !== 'undefined' ? process.platform : 'unknown',
					browser: `@larixy/sdk ${VERSION}`,
					device: `@larixy/sdk ${VERSION}`,
					...this.options.properties,
				},
				presence: this.options.presence,
				flags: this.options.flags,
				ignored_events: this.options.ignoredEvents,
				shard: this.options.shard,
			};
			this.send(GatewayOpcodes.IDENTIFY, identify);
		}
	}

	private handleDispatch(payload: GatewayPayload): void {
		if (!payload.t) {
			return;
		}
		if (payload.t === 'READY') {
			const ready = payload.d as ReadyPayload;
			this.sessionId = ready.session_id;
			this.user = ready.user;
			this.reconnectAttempts = 0;
			this.setState('ready');
			this.settleReady();
		} else if (payload.t === 'RESUMED') {
			this.reconnectAttempts = 0;
			this.setState('ready');
			this.settleReady();
		}
		if (payload.t === 'PRESENCE_ERROR') {
			this.handlePresenceError(payload.d as PresenceErrorPayload);
		}
		this.emit(payload.t as keyof GatewayEventMap, payload.d as never);
	}

	private handleInvalidSession(resumable: boolean): void {
		if (!resumable) {
			this.sessionId = null;
			this.lastSeq = null;
			this.user = null;
		}
		// The gateway closes after an invalid session; reconnect fresh.
		this.restartSocket(resumable);
	}

	private handleClose(code: number, reason: string): void {
		this.stopHeartbeat();
		this.socket = null;
		if (this.manualClose) {
			return;
		}
		if (FATAL_CLOSE_CODES.has(code)) {
			this.sessionId = null;
			this.lastSeq = null;
			const error = new GatewayCloseError(code, reason, true);
			this.setState('closed');
			this.emit('disconnected', {code, reason, fatal: true});
			this.settleReady(error);
			this.connectPromise = null;
			return;
		}
		if (SESSION_DEAD_CLOSE_CODES.has(code)) {
			this.sessionId = null;
			this.lastSeq = null;
			this.user = null;
		}
		this.emit('disconnected', {code, reason, fatal: false});
		this.scheduleReconnect();
	}

	private restartSocket(resume: boolean): void {
		if (!resume) {
			this.sessionId = null;
			this.lastSeq = null;
		}
		this.stopHeartbeat();
		const socket = this.socket;
		this.socket = null;
		socket?.close();
		if (!this.manualClose) {
			this.scheduleReconnect();
		}
	}

	private scheduleReconnect(): void {
		const maxAttempts = this.options.reconnect?.maxAttempts;
		this.reconnectAttempts += 1;
		if (maxAttempts !== undefined && this.reconnectAttempts > maxAttempts) {
			const error = new GatewayCloseError(1006, 'Reconnect attempts exhausted', true);
			this.setState('closed');
			this.emit('disconnected', {code: error.code, reason: error.reason, fatal: true});
			this.settleReady(error);
			this.connectPromise = null;
			return;
		}
		const base = this.options.reconnect?.baseDelayMs ?? 1000;
		const cap = this.options.reconnect?.maxDelayMs ?? 30_000;
		const backoff = Math.min(cap, base * 2 ** (this.reconnectAttempts - 1));
		const delayMs = backoff + Math.floor(Math.random() * Math.min(250, backoff));
		this.setState('reconnecting');
		this.emit('reconnecting', {attempt: this.reconnectAttempts, delayMs});
		this.reconnectTimer = setTimeout(() => {
			this.reconnectTimer = null;
			void this.openSocket();
		}, delayMs);
	}

	private handleFatal(error: Error): void {
		this.setState('closed');
		this.emit('error', error);
		this.settleReady(error);
		this.connectPromise = null;
	}

	// --- heartbeat ---

	private startHeartbeat(intervalMs: number): void {
		this.stopHeartbeat();
		this.heartbeatAcked = true;
		this.heartbeatTimer = setInterval(() => {
			if (!this.heartbeatAcked) {
				// Zombie connection: the gateway stopped acknowledging.
				this.restartSocket(true);
				return;
			}
			this.sendHeartbeat();
		}, intervalMs);
	}

	private sendHeartbeat(): void {
		try {
			this.send(GatewayOpcodes.HEARTBEAT, this.lastSeq);
			this.heartbeatAcked = false;
		} catch {
			// Socket already gone; the close handler owns recovery.
		}
	}

	private stopHeartbeat(): void {
		if (this.heartbeatTimer) {
			clearInterval(this.heartbeatTimer);
			this.heartbeatTimer = null;
		}
	}

	// --- helpers ---

	private setState(state: GatewayClientState): void {
		this.state = state;
	}

	private settleReady(error?: Error): void {
		if (!this.readyDeferred) {
			return;
		}
		const deferred = this.readyDeferred;
		this.readyDeferred = null;
		if (error) {
			deferred.reject(error);
		} else {
			deferred.resolve();
		}
	}

	private clearReconnectTimer(): void {
		if (this.reconnectTimer) {
			clearTimeout(this.reconnectTimer);
			this.reconnectTimer = null;
		}
	}
}
