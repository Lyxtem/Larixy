// SPDX-License-Identifier: Apache-2.0

/**
 * Gateway protocol types, handwritten from the gateway documentation
 * (gateway/events.md, gateway/threads.md, gateway/commands.md and
 * gateway/opcodes-and-close-codes.md) and cross-checked against
 * \@larixy/constants. Unlike the REST types, gateway payloads are not
 * defined by any schema package, so this file is maintained by hand;
 * the conformance test in gateway.test.ts pins the event catalog to
 * the documented one.
 *
 * Larixy has no gateway intents: event filtering is done with the
 * Identify `ignored_events` list and Lazy Request subscriptions, and
 * these types mirror that.
 */
import type {
	ChannelResponse,
	GuildAuditLogEntryResponse,
	GuildEmojiResponse,
	GuildMemberResponse,
	GuildResponse,
	GuildRoleResponse,
	GuildStickerResponse,
	InviteResponseSchema,
	MessageResponseSchema,
	ThreadChannelResponse,
	UserGuildSettingsResponse,
	UserPartialResponse,
	UserPrivateResponse,
	UserSettingsResponse,
} from './api.generated';
import type {ComponentTypes, MessageComponentActionRow, MessageComponentTopLevel} from './components';
import type {Snowflake} from './index';

type ValueOf<T> = T[keyof T];

/** Gateway opcodes (mirror of GatewayOpcodes in \@larixy/constants). */
export const GatewayOpcodes = {
	DISPATCH: 0,
	HEARTBEAT: 1,
	IDENTIFY: 2,
	PRESENCE_UPDATE: 3,
	VOICE_STATE_UPDATE: 4,
	VOICE_SERVER_PING: 5,
	RESUME: 6,
	RECONNECT: 7,
	REQUEST_GUILD_MEMBERS: 8,
	INVALID_SESSION: 9,
	HELLO: 10,
	HEARTBEAT_ACK: 11,
	GATEWAY_ERROR: 12,
	VOICE_SIGNAL: 13,
	LAZY_REQUEST: 14,
	REQUEST_GUILD_COUNTS: 15,
	REQUEST_CHANNEL_MEMBER_COUNTS: 16,
	REQUEST_FORUM_UNREADS: 28,
} as const;
export type GatewayOpcode = ValueOf<typeof GatewayOpcodes>;

/** Session flags accepted in Identify (GatewayIdentifyFlags). */
export const GatewayIdentifyFlags = {
	DEBOUNCE_MESSAGE_REACTIONS: 1 << 1,
	CHANNEL_THREADS: 1 << 2,
	GUILD_VISITS: 1 << 3,
} as const;

/** Gateway close codes (mirror of GatewayCloseCodes in \@larixy/constants). */
export const GatewayCloseCodes = {
	UNKNOWN_ERROR: 4000,
	UNKNOWN_OPCODE: 4001,
	DECODE_ERROR: 4002,
	NOT_AUTHENTICATED: 4003,
	AUTHENTICATION_FAILED: 4004,
	ALREADY_AUTHENTICATED: 4005,
	INVALID_SEQ: 4007,
	RATE_LIMITED: 4008,
	SESSION_TIMEOUT: 4009,
	INVALID_SHARD: 4010,
	SHARDING_REQUIRED: 4011,
	INVALID_API_VERSION: 4012,
} as const;
export type GatewayCloseCode = ValueOf<typeof GatewayCloseCodes>;

/** The envelope every gateway payload travels in. */
export interface GatewayPayload<D = unknown> {
	op: GatewayOpcode;
	d?: D;
	s?: number;
	t?: string;
}

/** op 10, the first payload on every connection. */
export interface HelloPayload {
	heartbeat_interval: number;
}

/** Connection properties sent in Identify. */
export interface IdentifyProperties {
	os: string;
	browser: string;
	device: string;
	e2ee_capable?: boolean;
	mobile?: boolean;
	latitude?: string;
	longitude?: string;
}

/**
 * op 2 payload. The token goes in raw, WITHOUT the `Bot ` prefix used
 * by the REST Authorization header. There is deliberately no `intents`
 * field: Larixy does not have gateway intents.
 */
export interface IdentifyPayload {
	token: string;
	properties: IdentifyProperties;
	presence?: PresenceUpdatePayload;
	ignored_events?: string[];
	flags?: number;
	initial_guild_id?: Snowflake;
	shard?: [number, number];
}

/** op 6 payload. Resume must happen within 60 s of the disconnect. */
export interface ResumePayload {
	token: string;
	session_id: string;
	seq: number;
}

/** Rich Presence activity types accepted in V1 (no streaming yet). */
export const ActivityTypes = {
	PLAYING: 0,
	LISTENING: 2,
	WATCHING: 3,
	COMPETING: 5,
} as const;
export type ActivityType = ValueOf<typeof ActivityTypes>;

/** Activity timestamps, in Unix milliseconds. `end: null` means no end. */
export interface ActivityTimestamps {
	start?: number | null;
	end?: number | null;
}

/**
 * One Rich Presence activity (V1: text only, bots only, at most one
 * per session). `name` is 1-64 characters; `details`/`state` up to
 * 128. Control characters (including newlines) are rejected by the
 * gateway. Unknown fields (e.g. V2 `application_id`, `assets`,
 * `buttons`) are ignored by the gateway in V1.
 */
export interface PresenceActivity {
	type: ActivityType;
	name: string;
	details?: string;
	state?: string;
	timestamps?: ActivityTimestamps;
}

/** Non-fatal presence error codes carried by PRESENCE_ERROR. */
export type PresenceErrorCode = 'invalid_activity' | 'not_allowed' | 'rate_limited';

/**
 * PRESENCE_ERROR payload: a non-fatal dispatch (the connection stays
 * open). `applied` says whether the rest of the presence update was
 * applied: true for `invalid_activity`/`not_allowed` (only
 * `activities` was rejected), false for `rate_limited` (the whole
 * update was discarded; `retry_after` is in seconds, float).
 */
export interface PresenceErrorPayload {
	code: PresenceErrorCode;
	message: string;
	applied: boolean;
	retry_after?: number;
}

/**
 * op 3 payload (also the `presence` field of Identify).
 *
 * Omitting `activities` leaves the session's activity unchanged;
 * `activities: []` or `activities: null` clears it. At most one
 * activity in V1.
 */
export interface PresenceUpdatePayload {
	status?: 'online' | 'idle' | 'dnd' | 'invisible' | 'offline';
	afk?: boolean;
	since?: number | null;
	activities?: PresenceActivity[] | null;
}

/** op 8 payload: request members of a guild, by ids or by name query. */
export interface RequestGuildMembersPayload {
	guild_id: Snowflake;
	user_ids?: Snowflake[];
	query?: string;
	limit?: number;
	presences?: boolean;
	nonce?: string;
}

/** One session's presence, as listed in READY. */
export interface SessionPresence {
	session_id: string;
	status: string;
	afk: boolean;
	mobile: boolean;
}

/** A voice region offered in READY. */
export interface RtcRegion {
	id: string;
	name: string;
	emoji: string;
}

/** A WebAuthn credential, as listed in READY. */
export interface WebAuthnCredential {
	id: string;
	name: string;
	created_at: string;
	last_used_at: string | null;
	rp_id: string;
}

/** A voice state, as listed in the guild ready object and in VOICE_STATE_UPDATE. */
export interface VoiceStateObject {
	user_id: Snowflake;
	channel_id: Snowflake | null;
	guild_id?: Snowflake;
	session_id: string;
	member?: GuildMemberResponse;
	deaf: boolean;
	mute: boolean;
	self_deaf: boolean;
	self_mute: boolean;
	self_stream?: boolean;
	self_video: boolean;
	suppress: boolean;
	request_to_speak_timestamp?: string | null;
}

/**
 * The guild state in READY, GUILD_CREATE and GUILD_SYNC. On a bot
 * session the READY entries are all unavailable stubs; a full object
 * per guild follows in the GUILD_CREATE burst.
 */
export interface GatewayGuildObject {
	id: Snowflake;
	properties: GuildResponse;
	roles: GuildRoleResponse[];
	channels: ChannelResponse[];
	emojis: GuildEmojiResponse[];
	stickers: GuildStickerResponse[];
	members: GuildMemberResponse[];
	member_count: number;
	online_count: number;
	/** Always an empty array; presences arrive as their own events. */
	presences: unknown[];
	voice_states: VoiceStateObject[];
	joined_at: string | null;
	unavailable?: boolean;
	visiting?: boolean;
	unavailable_hidden?: boolean;
	threads?: ThreadChannelResponse[];
}

/** An unavailable guild stub: only an id and the unavailable flag. */
export interface GatewayUnavailableGuildObject {
	id: Snowflake;
	unavailable: true;
	unavailable_hidden?: boolean;
}

/** READY payload: the session's initial state, sent once after Identify. */
export interface ReadyPayload {
	session_id: string;
	/** Gateway API version the connection negotiated; always 1. */
	version: number;
	user: UserPrivateResponse;
	guilds: Array<GatewayGuildObject | GatewayUnavailableGuildObject>;
	private_channels: ChannelResponse[];
	/** Always empty for a bot session. */
	presences: unknown[];
	/** Account relationships; empty for bots. Typed loosely in v1. */
	relationships: unknown[];
	/** Users referenced by the payload; empty for bots. */
	users: UserPartialResponse[];
	sessions: SessionPresence[];
	/** Per-channel read states. Typed loosely in v1. */
	read_states: unknown[];
	user_settings: UserSettingsResponse | null;
	user_guild_settings: UserGuildSettingsResponse[];
	notes: Record<Snowflake, string>;
	pinned_dms: Snowflake[];
	/** Saved memes. Typed loosely in v1. */
	favorite_memes: unknown[];
	webauthn_credentials: WebAuthnCredential[];
	rtc_regions: RtcRegion[];
	country_code: string;
	latitude?: string;
	longitude?: string;
	auth_session_id_hash?: string;
	shard?: [number, number];
}

/** A partial member as carried by message and reaction events: no full user. */
export interface GatewayPartialMember {
	user_id?: Snowflake;
	nick?: string | null;
	roles?: Snowflake[];
	joined_at?: string | null;
	premium_since?: string | null;
	deaf?: boolean;
	mute?: boolean;
}

/** MESSAGE_CREATE: the REST message plus gateway-only context. */
export interface MessageCreatePayload extends MessageResponseSchema {
	guild_id?: Snowflake;
	channel_type: number;
	member?: GatewayPartialMember;
	mention_here?: boolean;
	/**
	 * The message's component tree, when it carries components. The
	 * generated REST type predates components; the API does send the
	 * field, so it is declared here by hand.
	 */
	components?: MessageComponentTopLevel[];
}

/** Interaction type numbers (mirror of InteractionTypes in \@larixy/constants). */
export const InteractionTypes = {
	PING: 1,
	APPLICATION_COMMAND: 2,
	MESSAGE_COMPONENT: 3,
	APPLICATION_COMMAND_AUTOCOMPLETE: 4,
	MODAL_SUBMIT: 5,
} as const;
export type InteractionType = ValueOf<typeof InteractionTypes>;

/**
 * Callback type numbers a bot answers an interaction with (mirror of
 * InteractionCallbackTypes in \@larixy/constants). Type 9 (MODAL)
 * opens a modal: its `data` is the modal object itself (see
 * `Interaction.showModal`).
 */
export const InteractionCallbackTypes = {
	PONG: 1,
	CHANNEL_MESSAGE_WITH_SOURCE: 4,
	DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE: 5,
	DEFERRED_UPDATE_MESSAGE: 6,
	UPDATE_MESSAGE: 7,
	APPLICATION_COMMAND_AUTOCOMPLETE_RESULT: 8,
	MODAL: 9,
} as const;
export type InteractionCallbackType = ValueOf<typeof InteractionCallbackTypes>;

/** The component data of a message component interaction. */
export interface MessageComponentInteractionData {
	custom_id: string;
	/** The component that was used: 2 (button) or 3 (string select). */
	component_type: typeof ComponentTypes.BUTTON | typeof ComponentTypes.STRING_SELECT;
	/** The chosen option values; only present for select menus. */
	values?: string[];
}

/**
 * The data of a modal submit interaction: the modal's `custom_id` and
 * the submitted rows — action rows whose text inputs carry the value
 * the user typed in their `value` field. There is no `component_type`
 * and no `values` here; those belong to component interactions.
 */
export interface ModalSubmitInteractionData {
	custom_id: string;
	components: MessageComponentActionRow[];
}

/** Fields every INTERACTION_CREATE payload carries, whatever its type. */
interface InteractionCreatePayloadBase {
	id: Snowflake;
	token: string;
	/** The message that carries the component (or that the modal was opened from). */
	message: MessageResponseSchema & {components?: MessageComponentTopLevel[]};
	channel_id: Snowflake;
	guild_id?: Snowflake;
	/** The user who interacted. */
	user: UserPartialResponse;
	/** The user's membership in the guild, when the interaction happened in one. */
	member?: GuildMemberResponse;
}

/** INTERACTION_CREATE for a message component interaction (type 3). */
export interface MessageComponentInteractionCreatePayload extends InteractionCreatePayloadBase {
	type: typeof InteractionTypes.MESSAGE_COMPONENT;
	data: MessageComponentInteractionData;
}

/** INTERACTION_CREATE for a modal submit interaction (type 5). */
export interface ModalSubmitInteractionCreatePayload extends InteractionCreatePayloadBase {
	type: typeof InteractionTypes.MODAL_SUBMIT;
	data: ModalSubmitInteractionData;
}

/**
 * INTERACTION_CREATE: a user used a component on one of the bot's
 * messages (type 3), or submitted a modal the bot opened (type 5).
 * The `token` is the credential for the interaction callback
 * endpoints — it is not the bot token — and stays valid for 15
 * minutes. The bot answers through the REST interaction helpers
 * (see the Interaction entity), not over the gateway.
 */
export type InteractionCreatePayload = MessageComponentInteractionCreatePayload | ModalSubmitInteractionCreatePayload;

/** MESSAGE_UPDATE always carries the full message. */
export type MessageUpdatePayload = MessageCreatePayload;

/**
 * MESSAGE_DELETE. `content` and `author_id` are absent when an
 * instance admin or the system itself deleted the message.
 */
export interface MessageDeletePayload {
	id: Snowflake;
	channel_id: Snowflake;
	guild_id?: Snowflake;
	content?: string;
	author_id?: Snowflake;
}

/** MESSAGE_DELETE_BULK. */
export interface MessageDeleteBulkPayload {
	ids: Snowflake[];
	channel_id: Snowflake;
	guild_id?: Snowflake;
}

/** The emoji object carried by reaction events. */
export interface ReactionEmoji {
	id?: Snowflake | null;
	name: string;
	/** Only present on the first reaction with this emoji; absent is not false. */
	animated?: boolean;
}

/** MESSAGE_REACTION_ADD and MESSAGE_REACTION_REMOVE. */
export interface MessageReactionPayload {
	user_id: Snowflake;
	channel_id: Snowflake;
	message_id: Snowflake;
	emoji: ReactionEmoji;
	guild_id?: Snowflake;
	member?: GatewayPartialMember;
	session_id?: string;
}

/** MESSAGE_REACTION_REMOVE_ALL. */
export interface MessageReactionRemoveAllPayload {
	channel_id: Snowflake;
	message_id: Snowflake;
	guild_id?: Snowflake;
}

/** MESSAGE_REACTION_REMOVE_EMOJI. */
export interface MessageReactionRemoveEmojiPayload {
	channel_id: Snowflake;
	message_id: Snowflake;
	guild_id?: Snowflake;
	emoji: ReactionEmoji;
}

/** GUILD_MEMBER_ADD: the member object plus its guild id. */
export interface GuildMemberAddPayload extends GuildMemberResponse {
	guild_id: Snowflake;
}

/** GUILD_MEMBER_UPDATE: the member object plus its guild id. */
export interface GuildMemberUpdatePayload extends GuildMemberResponse {
	guild_id: Snowflake;
}

/**
 * GUILD_MEMBER_REMOVE. The `user` object carries ONLY an id; the SDK
 * does not promise the full user here.
 */
export interface GuildMemberRemovePayload {
	guild_id: Snowflake;
	user: {id: Snowflake};
}

/** GUILD_BAN_ADD and GUILD_BAN_REMOVE; `user` again carries only an id. */
export interface GuildBanPayload {
	guild_id: Snowflake;
	user: {id: Snowflake};
}

/** GUILD_MEMBERS_CHUNK, the answer to a Request Guild Members command. */
export interface GuildMembersChunkPayload {
	guild_id: Snowflake;
	members: GuildMemberResponse[];
	chunk_index: number;
	chunk_count: number;
	not_found?: Snowflake[];
	nonce?: string;
}

/** GUILD_CREATE and GUILD_SYNC carry the full guild ready object. */
export type GuildCreatePayload = GatewayGuildObject | GatewayUnavailableGuildObject;

/** GUILD_UPDATE carries the guild properties object. */
export interface GuildUpdatePayload extends GuildResponse {
	id: Snowflake;
}

/** GUILD_DELETE. */
export interface GuildDeletePayload {
	id: Snowflake;
	unavailable?: boolean;
}

/** GUILD_ROLE_CREATE and GUILD_ROLE_UPDATE. */
export interface GuildRolePayload {
	guild_id: Snowflake;
	role: GuildRoleResponse;
}

/** GUILD_ROLE_UPDATE_BULK. */
export interface GuildRoleUpdateBulkPayload {
	guild_id: Snowflake;
	roles: GuildRoleResponse[];
}

/** GUILD_ROLE_DELETE. */
export interface GuildRoleDeletePayload {
	guild_id: Snowflake;
	role_id: Snowflake;
}

/** GUILD_EMOJIS_UPDATE. */
export interface GuildEmojisUpdatePayload {
	guild_id: Snowflake;
	emojis: GuildEmojiResponse[];
}

/** GUILD_STICKERS_UPDATE. */
export interface GuildStickersUpdatePayload {
	guild_id: Snowflake;
	stickers: GuildStickerResponse[];
}

/** CHANNEL_UPDATE_BULK. */
export interface ChannelUpdateBulkPayload {
	guild_id?: Snowflake;
	channels: ChannelResponse[];
}

/** CHANNEL_PINS_UPDATE. */
export interface ChannelPinsUpdatePayload {
	channel_id: Snowflake;
	guild_id?: Snowflake;
	last_pin_timestamp?: string | null;
}

/** TYPING_START. */
export interface TypingStartPayload {
	channel_id: Snowflake;
	user_id: Snowflake;
	timestamp: number;
	guild_id?: Snowflake;
	member?: GatewayPartialMember;
}

/** INVITE_CREATE carries the invite object plus its guild/channel context. */
export type InviteCreatePayload = InviteResponseSchema & {
	guild_id?: Snowflake;
	channel_id: Snowflake;
};

/** INVITE_DELETE. */
export interface InviteDeletePayload {
	channel_id: Snowflake;
	code: string;
	guild_id?: Snowflake;
}

/** WEBHOOKS_UPDATE. */
export interface WebhooksUpdatePayload {
	guild_id: Snowflake;
	channel_id: Snowflake;
}

/** RATE_LIMITED, sent when a bounded gateway command is throttled. */
export interface RateLimitedPayload {
	opcode: number;
	retry_after: number;
	global_scope?: string | null;
}

/**
 * Every Dispatch event name the SDK knows: the 81 documented in
 * gateway/events.md and gateway/threads.md, plus two real events the
 * app consumes that the docs do not list yet (marked below).
 */
export const GATEWAY_EVENTS = [
	'READY',
	'RESUMED',
	'SESSIONS_REPLACE',
	'AUTH_SESSION_CHANGE',
	'RATE_LIMITED',
	'USER_UPDATE',
	'USER_SETTINGS_UPDATE',
	'USER_GUILD_SETTINGS_UPDATE',
	'USER_NOTE_UPDATE',
	'USER_PINNED_DMS_UPDATE',
	'USER_CONNECTIONS_UPDATE',
	'WEBAUTHN_CREDENTIALS_UPDATE',
	'RELATIONSHIP_ADD',
	'RELATIONSHIP_UPDATE',
	'RELATIONSHIP_REMOVE',
	'SAVED_MESSAGE_CREATE',
	'SAVED_MESSAGE_DELETE',
	'RECENT_MENTION_DELETE',
	'FAVORITE_MEME_CREATE',
	'FAVORITE_MEME_UPDATE',
	'FAVORITE_MEME_DELETE',
	'GUILD_CREATE',
	'GUILD_SYNC',
	'GUILD_UPDATE',
	'GUILD_DELETE',
	'GUILD_ROLE_CREATE',
	'GUILD_ROLE_UPDATE',
	'GUILD_ROLE_UPDATE_BULK',
	'GUILD_ROLE_DELETE',
	'GUILD_EMOJIS_UPDATE',
	'GUILD_STICKERS_UPDATE',
	'CHANNEL_CREATE',
	'CHANNEL_UPDATE',
	'CHANNEL_UPDATE_BULK',
	'CHANNEL_DELETE',
	'CHANNEL_RECIPIENT_ADD',
	'CHANNEL_RECIPIENT_REMOVE',
	'WEBHOOKS_UPDATE',
	'INVITE_CREATE',
	'INVITE_DELETE',
	'THREAD_CREATE',
	'THREAD_UPDATE',
	'THREAD_DELETE',
	'THREAD_LIST_SYNC',
	'THREAD_MEMBER_UPDATE',
	'THREAD_MEMBERS_UPDATE',
	'THREAD_MEMBER_LIST_UPDATE',
	'FORUM_UNREADS',
	'GUILD_MEMBER_ADD',
	'GUILD_MEMBER_UPDATE',
	'GUILD_MEMBER_REMOVE',
	'GUILD_MEMBERS_CHUNK',
	'GUILD_MEMBER_LIST_UPDATE',
	'GUILD_AUDIT_LOG_ENTRY_CREATE',
	'GUILD_BAN_ADD',
	'GUILD_BAN_REMOVE',
	'PRESENCE_UPDATE',
	'PRESENCE_UPDATE_BULK',
	// Non-fatal Rich Presence error (invalid_activity / not_allowed /
	// rate_limited); old clients without a handler ignore it:
	'PRESENCE_ERROR',
	'PASSIVE_UPDATES',
	'MESSAGE_CREATE',
	'MESSAGE_UPDATE',
	'MESSAGE_DELETE',
	'MESSAGE_DELETE_BULK',
	'MESSAGE_ACK',
	'MESSAGE_REACTION_ADD',
	'MESSAGE_REACTION_ADD_MANY',
	'MESSAGE_REACTION_REMOVE',
	'MESSAGE_REACTION_REMOVE_ALL',
	'MESSAGE_REACTION_REMOVE_EMOJI',
	'TYPING_START',
	'CHANNEL_PINS_UPDATE',
	'CHANNEL_PINS_ACK',
	'VOICE_STATE_UPDATE',
	'VOICE_SERVER_UPDATE',
	'VOICE_SIGNAL',
	'ENTRANCE_SOUND_PLAY',
	'CALL_CREATE',
	'CALL_UPDATE',
	'CALL_DELETE',
	'GUILD_COUNTS_UPDATE',
	'CHANNEL_MEMBER_COUNTS_UPDATE',
	// Known but not documented (consumed by the app's event router):
	'OPERATOR_PASS_UPDATE',
	'GUILD_HEALTH_UPDATE',
	// Dispatched by the API to the message author's sessions when a
	// user interacts with one of its message components:
	'INTERACTION_CREATE',
] as const;

/** A Dispatch event name known to the SDK. */
export type GatewayEvent = (typeof GATEWAY_EVENTS)[number];

/**
 * The payload type per event. Events typed as `unknown` are the
 * deferred set (personal-account traffic, presences, calls and list
 * machinery): the dispatcher still emits them with their raw payload,
 * so deferred never means lost; their payloads get precise types in
 * v1.x.
 */
export interface GatewayEventMap {
	READY: ReadyPayload;
	RESUMED: Record<string, unknown>;
	SESSIONS_REPLACE: unknown;
	AUTH_SESSION_CHANGE: unknown;
	RATE_LIMITED: RateLimitedPayload;
	USER_UPDATE: unknown;
	USER_SETTINGS_UPDATE: unknown;
	USER_GUILD_SETTINGS_UPDATE: unknown;
	USER_NOTE_UPDATE: unknown;
	USER_PINNED_DMS_UPDATE: unknown;
	USER_CONNECTIONS_UPDATE: unknown;
	WEBAUTHN_CREDENTIALS_UPDATE: unknown;
	RELATIONSHIP_ADD: unknown;
	RELATIONSHIP_UPDATE: unknown;
	RELATIONSHIP_REMOVE: unknown;
	SAVED_MESSAGE_CREATE: unknown;
	SAVED_MESSAGE_DELETE: unknown;
	RECENT_MENTION_DELETE: unknown;
	FAVORITE_MEME_CREATE: unknown;
	FAVORITE_MEME_UPDATE: unknown;
	FAVORITE_MEME_DELETE: unknown;
	GUILD_CREATE: GuildCreatePayload;
	GUILD_SYNC: GuildCreatePayload;
	GUILD_UPDATE: GuildUpdatePayload;
	GUILD_DELETE: GuildDeletePayload;
	GUILD_ROLE_CREATE: GuildRolePayload;
	GUILD_ROLE_UPDATE: GuildRolePayload;
	GUILD_ROLE_UPDATE_BULK: GuildRoleUpdateBulkPayload;
	GUILD_ROLE_DELETE: GuildRoleDeletePayload;
	GUILD_EMOJIS_UPDATE: GuildEmojisUpdatePayload;
	GUILD_STICKERS_UPDATE: GuildStickersUpdatePayload;
	CHANNEL_CREATE: ChannelResponse;
	CHANNEL_UPDATE: ChannelResponse;
	CHANNEL_UPDATE_BULK: ChannelUpdateBulkPayload;
	CHANNEL_DELETE: ChannelResponse;
	CHANNEL_RECIPIENT_ADD: unknown;
	CHANNEL_RECIPIENT_REMOVE: unknown;
	WEBHOOKS_UPDATE: WebhooksUpdatePayload;
	INVITE_CREATE: InviteCreatePayload;
	INVITE_DELETE: InviteDeletePayload;
	THREAD_CREATE: ThreadChannelResponse;
	THREAD_UPDATE: ThreadChannelResponse;
	THREAD_DELETE: ThreadChannelResponse;
	THREAD_LIST_SYNC: unknown;
	THREAD_MEMBER_UPDATE: unknown;
	THREAD_MEMBERS_UPDATE: unknown;
	THREAD_MEMBER_LIST_UPDATE: unknown;
	FORUM_UNREADS: unknown;
	GUILD_MEMBER_ADD: GuildMemberAddPayload;
	GUILD_MEMBER_UPDATE: GuildMemberUpdatePayload;
	GUILD_MEMBER_REMOVE: GuildMemberRemovePayload;
	GUILD_MEMBERS_CHUNK: GuildMembersChunkPayload;
	GUILD_MEMBER_LIST_UPDATE: unknown;
	GUILD_AUDIT_LOG_ENTRY_CREATE: GuildAuditLogEntryResponse;
	GUILD_BAN_ADD: GuildBanPayload;
	GUILD_BAN_REMOVE: GuildBanPayload;
	PRESENCE_UPDATE: unknown;
	PRESENCE_UPDATE_BULK: unknown;
	PRESENCE_ERROR: PresenceErrorPayload;
	PASSIVE_UPDATES: unknown;
	MESSAGE_CREATE: MessageCreatePayload;
	MESSAGE_UPDATE: MessageUpdatePayload;
	MESSAGE_DELETE: MessageDeletePayload;
	MESSAGE_DELETE_BULK: MessageDeleteBulkPayload;
	MESSAGE_ACK: unknown;
	MESSAGE_REACTION_ADD: MessageReactionPayload;
	MESSAGE_REACTION_ADD_MANY: unknown;
	MESSAGE_REACTION_REMOVE: MessageReactionPayload;
	MESSAGE_REACTION_REMOVE_ALL: MessageReactionRemoveAllPayload;
	MESSAGE_REACTION_REMOVE_EMOJI: MessageReactionRemoveEmojiPayload;
	TYPING_START: TypingStartPayload;
	CHANNEL_PINS_UPDATE: ChannelPinsUpdatePayload;
	CHANNEL_PINS_ACK: unknown;
	VOICE_STATE_UPDATE: VoiceStateObject;
	VOICE_SERVER_UPDATE: unknown;
	VOICE_SIGNAL: unknown;
	ENTRANCE_SOUND_PLAY: unknown;
	CALL_CREATE: unknown;
	CALL_UPDATE: unknown;
	CALL_DELETE: unknown;
	GUILD_COUNTS_UPDATE: unknown;
	CHANNEL_MEMBER_COUNTS_UPDATE: unknown;
	OPERATOR_PASS_UPDATE: unknown;
	GUILD_HEALTH_UPDATE: unknown;
	INTERACTION_CREATE: InteractionCreatePayload;
}
