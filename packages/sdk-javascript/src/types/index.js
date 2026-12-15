// SPDX-License-Identifier: Apache-2.0

/**
 * Protocol constants for the Larixy API and gateway, mirroring the
 * TypeScript SDK's `@larixy/sdk/types` module: gateway opcodes and
 * close codes, the dispatch event catalog, message flags, and the
 * Components V2 / interaction constants.
 *
 * IDs are snowflakes (strings). Permissions are bigint bitfields
 * serialized as decimal strings, exactly as the API sends them.
 */

/** Gateway opcodes (mirror of GatewayOpcodes in @larixy/constants). */
export const GatewayOpcodes = Object.freeze({
	Dispatch: 0,
	Heartbeat: 1,
	Identify: 2,
	PresenceUpdate: 3,
	VoiceStateUpdate: 4,
	VoiceServerPing: 5,
	Resume: 6,
	Reconnect: 7,
	RequestGuildMembers: 8,
	InvalidSession: 9,
	Hello: 10,
	HeartbeatAck: 11,
	GatewayError: 12,
	VoiceSignal: 13,
	LazyRequest: 14,
	RequestGuildCounts: 15,
	RequestChannelMemberCounts: 16,
	RequestForumUnreads: 28,
});

/** Rich Presence activity types accepted in V1 (no streaming yet). */
export const ActivityTypes = Object.freeze({
	Playing: 0,
	Listening: 2,
	Watching: 3,
	Competing: 5,
});

/**
 * Non-fatal presence error codes carried by PRESENCE_ERROR.
 * `applied` in the payload: true for invalid_activity/not_allowed
 * (only `activities` rejected), false for rate_limited (whole
 * update discarded; `retry_after` is in seconds, float).
 */
export const PresenceErrorCodes = Object.freeze({
	InvalidActivity: 'invalid_activity',
	NotAllowed: 'not_allowed',
	RateLimited: 'rate_limited',
});

/** Session flags accepted in Identify (GatewayIdentifyFlags). */
export const GatewayIdentifyFlags = Object.freeze({
	DebounceMessageReactions: 1 << 1,
	ChannelThreads: 1 << 2,
	GuildVisits: 1 << 3,
});

/** Gateway close codes (mirror of GatewayCloseCodes in @larixy/constants). */
export const GatewayCloseCodes = Object.freeze({
	UnknownError: 4000,
	UnknownOpcode: 4001,
	DecodeError: 4002,
	NotAuthenticated: 4003,
	AuthenticationFailed: 4004,
	AlreadyAuthenticated: 4005,
	InvalidSeq: 4007,
	RateLimited: 4008,
	SessionTimeout: 4009,
	InvalidShard: 4010,
	ShardingRequired: 4011,
	InvalidApiVersion: 4012,
});

/**
 * Every dispatch event name the SDK knows. The TypeScript catalog
 * predates Components V2; `INTERACTION_CREATE`, `MODAL_CREATE` and
 * `INTERACTION_EPHEMERAL_MESSAGE` are included here because the
 * gateway delivers them in production. The latter two go only to the
 * interacting user's own sessions, so a bot observes them through
 * `raw` only for its own account, never for other users.
 */
export const GATEWAY_EVENTS = Object.freeze([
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
	// Non-fatal Rich Presence error; clients without a handler ignore it:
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
	'INTERACTION_CREATE',
	'MODAL_CREATE',
	'INTERACTION_EPHEMERAL_MESSAGE',
	// Known but not documented (consumed by the app's event router):
	'OPERATOR_PASS_UPDATE',
	'GUILD_HEALTH_UPDATE',
]);

/** Message flags. Bits 6 and 15 match the Components V2 design. */
export const MessageFlags = Object.freeze({
	Crossposted: 1 << 0,
	IsCrosspost: 1 << 1,
	SuppressEmbeds: 1 << 2,
	SourceMessageDeleted: 1 << 3,
	Ephemeral: 1 << 6,
	SuppressNotifications: 1 << 12,
	VoiceMessage: 1 << 13,
	IsComponentsV2: 1 << 15,
});

/**
 * Message component types, as implemented by the API (verified
 * against main `a1257cc`). This is the complete catalog: there are
 * no entity select menus (user/role/mentionable/channel), and no
 * section, thumbnail, media gallery, file or label components.
 */
export const ComponentTypes = Object.freeze({
	ActionRow: 1,
	Button: 2,
	StringSelect: 3,
	TextInput: 4,
	TextDisplay: 10,
	Separator: 14,
	Container: 17,
});

/** Button styles. Link (5) requires a url and never fires an interaction. */
export const ButtonStyles = Object.freeze({
	Primary: 1,
	Secondary: 2,
	Success: 3,
	Danger: 4,
	Link: 5,
});

/** Text input styles for modals. */
export const TextInputStyles = Object.freeze({
	Short: 1,
	Paragraph: 2,
});

/**
 * Guild feature strings, as documented for the guild object's
 * `features` array (verified against main `d564a6a`, 2026-12-11).
 * `Verified` is the Verify program's status, `Partnered` the Partner
 * program's, and `Discoverable` / `VanityUrl` the discovery and
 * custom-invite-code features. A bot only reads these: granting them
 * is an instance-staff (admin) action, and applying for verification
 * is a user-account flow, so neither belongs in a bot SDK. Unknown
 * future features still arrive as plain strings in `guild.features`;
 * this catalog is not a filter.
 */
export const GuildFeatures = Object.freeze({
	AnimatedBanner: 'ANIMATED_BANNER',
	AnimatedIcon: 'ANIMATED_ICON',
	AnnouncementChannelsDisabled: 'ANNOUNCEMENT_CHANNELS_DISABLED',
	AudioBitrate128Kbps: 'AUDIO_BITRATE_128_KBPS',
	AudioBitrate256Kbps: 'AUDIO_BITRATE_256_KBPS',
	AudioBitrate384Kbps: 'AUDIO_BITRATE_384_KBPS',
	Banner: 'BANNER',
	CloneEmojiDisabled: 'CLONE_EMOJI_DISABLED',
	CloneEmojiEnabled: 'CLONE_EMOJI_ENABLED',
	CloneStickerDisabled: 'CLONE_STICKER_DISABLED',
	CloneStickerEnabled: 'CLONE_STICKER_ENABLED',
	DetachedBanner: 'DETACHED_BANNER',
	Discoverable: 'DISCOVERABLE',
	ExpressionPurgeAllowed: 'EXPRESSION_PURGE_ALLOWED',
	HideOwnerCrown: 'HIDE_OWNER_CROWN',
	InviteSplash: 'INVITE_SPLASH',
	InvitesDisabled: 'INVITES_DISABLED',
	LargeGuildOverride: 'LARGE_GUILD_OVERRIDE',
	MemberDmsDisabled: 'MEMBER_DMS_DISABLED',
	MoreEmoji: 'MORE_EMOJI',
	MoreStickers: 'MORE_STICKERS',
	Partnered: 'PARTNERED',
	PlannedJoinWaves: 'PLANNED_JOIN_WAVES',
	RaidDetected: 'RAID_DETECTED',
	TextChannelFlexibleNames: 'TEXT_CHANNEL_FLEXIBLE_NAMES',
	UnavailableForEveryone: 'UNAVAILABLE_FOR_EVERYONE',
	UnavailableForEveryoneButStaff: 'UNAVAILABLE_FOR_EVERYONE_BUT_STAFF',
	UnavailableHidden: 'UNAVAILABLE_HIDDEN',
	UnlimitedEmoji: 'UNLIMITED_EMOJI',
	UnlimitedStickers: 'UNLIMITED_STICKERS',
	VanityUrl: 'VANITY_URL',
	Verified: 'VERIFIED',
	VeryLargeGuild: 'VERY_LARGE_GUILD',
	VipVoice: 'VIP_VOICE',
	VisitsEnabled: 'VISITS_ENABLED',
	VoiceE2ee: 'VOICE_E2EE',
});

/**
 * Interaction types (the `type` field of an INTERACTION_CREATE
 * payload). All five values are defined, but applications only ever
 * receive MessageComponent (3) and ModalSubmit (5): Larixy has no
 * bot application commands yet, so types 1, 2 and 4 never arrive.
 */
export const InteractionTypes = Object.freeze({
	Ping: 1,
	ApplicationCommand: 2,
	MessageComponent: 3,
	ApplicationCommandAutocomplete: 4,
	ModalSubmit: 5,
});

/**
 * Interaction callback types (the first, and only, initial
 * response). This is the complete set the API accepts (verified
 * against main `a1257cc`).
 */
export const InteractionCallbackTypes = Object.freeze({
	ChannelMessageWithSource: 4,
	DeferredChannelMessageWithSource: 5,
	DeferredUpdateMessage: 6,
	UpdateMessage: 7,
	Modal: 9,
});
