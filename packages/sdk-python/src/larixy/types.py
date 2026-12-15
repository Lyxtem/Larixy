# SPDX-License-Identifier: Apache-2.0
"""Shared types and protocol constants.

Mirrors ``types/gateway.ts`` and ``types/index.ts`` in the TypeScript SDK.
Gateway payloads are not defined by any schema package, so these constants
are maintained by hand from the gateway documentation and cross-checked
against ``@larixy/constants``.

Larixy has no gateway intents: event filtering is done with the Identify
``ignored_events`` list and Lazy Request subscriptions.
"""

from __future__ import annotations

from enum import IntEnum, StrEnum

#: A snowflake ID. On the wire snowflakes are strings; in Python they stay
#: ``str`` end to end (never ``int``), exactly as the API sends them.
Snowflake = str


class GatewayOpcode(IntEnum):
    """Gateway opcodes (mirror of GatewayOpcodes in @larixy/constants)."""

    DISPATCH = 0
    HEARTBEAT = 1
    IDENTIFY = 2
    PRESENCE_UPDATE = 3
    VOICE_STATE_UPDATE = 4
    VOICE_SERVER_PING = 5
    RESUME = 6
    RECONNECT = 7
    REQUEST_GUILD_MEMBERS = 8
    INVALID_SESSION = 9
    HELLO = 10
    HEARTBEAT_ACK = 11
    GATEWAY_ERROR = 12
    VOICE_SIGNAL = 13
    LAZY_REQUEST = 14
    REQUEST_GUILD_COUNTS = 15
    REQUEST_CHANNEL_MEMBER_COUNTS = 16
    REQUEST_FORUM_UNREADS = 28


class ActivityType(IntEnum):
    """Rich Presence activity types accepted in V1 (no streaming yet)."""

    PLAYING = 0
    LISTENING = 2
    WATCHING = 3
    COMPETING = 5


class PresenceErrorCode(StrEnum):
    """Non-fatal presence error codes carried by PRESENCE_ERROR.

    ``applied`` in the payload says whether the rest of the update was
    applied: true for INVALID_ACTIVITY / NOT_ALLOWED (only
    ``activities`` rejected), false for RATE_LIMITED (whole update
    discarded; ``retry_after`` is in seconds, float).
    """

    INVALID_ACTIVITY = "invalid_activity"
    NOT_ALLOWED = "not_allowed"
    RATE_LIMITED = "rate_limited"


class GatewayIdentifyFlags(IntEnum):
    """Session flags accepted in Identify (GatewayIdentifyFlags)."""

    DEBOUNCE_MESSAGE_REACTIONS = 1 << 1
    CHANNEL_THREADS = 1 << 2
    GUILD_VISITS = 1 << 3


class GatewayCloseCode(IntEnum):
    """Gateway close codes (mirror of GatewayCloseCodes in @larixy/constants)."""

    UNKNOWN_ERROR = 4000
    UNKNOWN_OPCODE = 4001
    DECODE_ERROR = 4002
    NOT_AUTHENTICATED = 4003
    AUTHENTICATION_FAILED = 4004
    ALREADY_AUTHENTICATED = 4005
    INVALID_SEQ = 4007
    RATE_LIMITED = 4008
    SESSION_TIMEOUT = 4009
    INVALID_SHARD = 4010
    SHARDING_REQUIRED = 4011
    INVALID_API_VERSION = 4012


#: Close codes after which reconnecting is pointless.
FATAL_CLOSE_CODES = frozenset({int(GatewayCloseCode.AUTHENTICATION_FAILED)})

#: Close codes after which the stored session can no longer be resumed.
SESSION_DEAD_CLOSE_CODES = frozenset(
    {int(GatewayCloseCode.INVALID_SEQ), int(GatewayCloseCode.SESSION_TIMEOUT)}
)


class ComponentType(IntEnum):
    """Message/modal component types, as implemented by the API
    (verified against main ``a1257cc``). This is the complete catalog:
    there are no entity select menus (user/role/mentionable/channel),
    and no section, thumbnail, media gallery, file or label components.
    """

    ACTION_ROW = 1
    BUTTON = 2
    STRING_SELECT = 3
    TEXT_INPUT = 4
    TEXT_DISPLAY = 10
    SEPARATOR = 14
    CONTAINER = 17


class ButtonStyle(IntEnum):
    """Button styles. LINK buttons never fire an interaction."""

    PRIMARY = 1
    SECONDARY = 2
    SUCCESS = 3
    DANGER = 4
    LINK = 5


class TextInputStyle(IntEnum):
    SHORT = 1
    PARAGRAPH = 2


class MessageFlags:
    """Message flag bits (MessageFlags in @larixy/constants, plus the
    Components V2 additions EPHEMERAL and IS_COMPONENTS_V2)."""

    CROSSPOSTED = 1 << 0
    IS_CROSSPOST = 1 << 1
    SUPPRESS_EMBEDS = 1 << 2
    SOURCE_MESSAGE_DELETED = 1 << 3
    EPHEMERAL = 1 << 6
    SUPPRESS_NOTIFICATIONS = 1 << 12
    VOICE_MESSAGE = 1 << 13
    IS_COMPONENTS_V2 = 1 << 15


class GuildFeature(StrEnum):
    """Guild feature strings, as documented for the guild object's
    ``features`` array (verified against main ``d564a6a``, 2026-12-11).

    ``VERIFIED`` is the Verify program's status, ``PARTNERED`` the
    Partner program's, and ``DISCOVERABLE`` / ``VANITY_URL`` the
    discovery and custom-invite-code features. A bot only reads these:
    granting them is an instance-staff (admin) action, and applying for
    verification is a user-account flow, so neither belongs in a bot SDK.
    Unknown future features still arrive as plain strings in
    ``Guild.features``; this enum is the known catalog, not a filter.
    """

    ANIMATED_BANNER = "ANIMATED_BANNER"
    ANIMATED_ICON = "ANIMATED_ICON"
    ANNOUNCEMENT_CHANNELS_DISABLED = "ANNOUNCEMENT_CHANNELS_DISABLED"
    AUDIO_BITRATE_128_KBPS = "AUDIO_BITRATE_128_KBPS"
    AUDIO_BITRATE_256_KBPS = "AUDIO_BITRATE_256_KBPS"
    AUDIO_BITRATE_384_KBPS = "AUDIO_BITRATE_384_KBPS"
    BANNER = "BANNER"
    CLONE_EMOJI_DISABLED = "CLONE_EMOJI_DISABLED"
    CLONE_EMOJI_ENABLED = "CLONE_EMOJI_ENABLED"
    CLONE_STICKER_DISABLED = "CLONE_STICKER_DISABLED"
    CLONE_STICKER_ENABLED = "CLONE_STICKER_ENABLED"
    DETACHED_BANNER = "DETACHED_BANNER"
    DISCOVERABLE = "DISCOVERABLE"
    EXPRESSION_PURGE_ALLOWED = "EXPRESSION_PURGE_ALLOWED"
    HIDE_OWNER_CROWN = "HIDE_OWNER_CROWN"
    INVITE_SPLASH = "INVITE_SPLASH"
    INVITES_DISABLED = "INVITES_DISABLED"
    LARGE_GUILD_OVERRIDE = "LARGE_GUILD_OVERRIDE"
    MEMBER_DMS_DISABLED = "MEMBER_DMS_DISABLED"
    MORE_EMOJI = "MORE_EMOJI"
    MORE_STICKERS = "MORE_STICKERS"
    PARTNERED = "PARTNERED"
    PLANNED_JOIN_WAVES = "PLANNED_JOIN_WAVES"
    RAID_DETECTED = "RAID_DETECTED"
    TEXT_CHANNEL_FLEXIBLE_NAMES = "TEXT_CHANNEL_FLEXIBLE_NAMES"
    UNAVAILABLE_FOR_EVERYONE = "UNAVAILABLE_FOR_EVERYONE"
    UNAVAILABLE_FOR_EVERYONE_BUT_STAFF = "UNAVAILABLE_FOR_EVERYONE_BUT_STAFF"
    UNAVAILABLE_HIDDEN = "UNAVAILABLE_HIDDEN"
    UNLIMITED_EMOJI = "UNLIMITED_EMOJI"
    UNLIMITED_STICKERS = "UNLIMITED_STICKERS"
    VANITY_URL = "VANITY_URL"
    VERIFIED = "VERIFIED"
    VERY_LARGE_GUILD = "VERY_LARGE_GUILD"
    VIP_VOICE = "VIP_VOICE"
    VISITS_ENABLED = "VISITS_ENABLED"
    VOICE_E2EE = "VOICE_E2EE"


class InteractionType(IntEnum):
    """The ``type`` field of an interaction object. All five values are
    defined, but applications only ever receive MESSAGE_COMPONENT (3)
    and MODAL_SUBMIT (5): Larixy has no bot application commands yet,
    so types 1, 2 and 4 are never dispatched."""

    PING = 1
    APPLICATION_COMMAND = 2
    MESSAGE_COMPONENT = 3
    APPLICATION_COMMAND_AUTOCOMPLETE = 4
    MODAL_SUBMIT = 5


class InteractionCallbackType(IntEnum):
    """Response types for the interaction callback endpoint. This is the
    complete set the API accepts (verified against main ``a1257cc``)."""

    CHANNEL_MESSAGE_WITH_SOURCE = 4
    DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE = 5
    DEFERRED_UPDATE_MESSAGE = 6
    UPDATE_MESSAGE = 7
    MODAL = 9


#: Every dispatch event name the gateway can send, mirroring GATEWAY_EVENTS
#: in the TypeScript SDK, plus the Components V2 events (INTERACTION_CREATE,
#: MODAL_CREATE, INTERACTION_EPHEMERAL_MESSAGE), which shipped after the TS
#: catalog snapshot this list was copied from — see NOTES.md. MODAL_CREATE
#: and INTERACTION_EPHEMERAL_MESSAGE are delivered only to the interacting
#: user's own sessions, so a bot normally observes them through ``raw``
#: only for its own account, never for other users.
GATEWAY_EVENTS: tuple[str, ...] = (
    "READY",
    "RESUMED",
    "SESSIONS_REPLACE",
    "AUTH_SESSION_CHANGE",
    "RATE_LIMITED",
    "USER_UPDATE",
    "USER_SETTINGS_UPDATE",
    "USER_GUILD_SETTINGS_UPDATE",
    "USER_NOTE_UPDATE",
    "USER_PINNED_DMS_UPDATE",
    "USER_CONNECTIONS_UPDATE",
    "WEBAUTHN_CREDENTIALS_UPDATE",
    "RELATIONSHIP_ADD",
    "RELATIONSHIP_UPDATE",
    "RELATIONSHIP_REMOVE",
    "SAVED_MESSAGE_CREATE",
    "SAVED_MESSAGE_DELETE",
    "RECENT_MENTION_DELETE",
    "FAVORITE_MEME_CREATE",
    "FAVORITE_MEME_UPDATE",
    "FAVORITE_MEME_DELETE",
    "GUILD_CREATE",
    "GUILD_SYNC",
    "GUILD_UPDATE",
    "GUILD_DELETE",
    "GUILD_ROLE_CREATE",
    "GUILD_ROLE_UPDATE",
    "GUILD_ROLE_UPDATE_BULK",
    "GUILD_ROLE_DELETE",
    "GUILD_EMOJIS_UPDATE",
    "GUILD_STICKERS_UPDATE",
    "CHANNEL_CREATE",
    "CHANNEL_UPDATE",
    "CHANNEL_UPDATE_BULK",
    "CHANNEL_DELETE",
    "CHANNEL_RECIPIENT_ADD",
    "CHANNEL_RECIPIENT_REMOVE",
    "WEBHOOKS_UPDATE",
    "INVITE_CREATE",
    "INVITE_DELETE",
    "THREAD_CREATE",
    "THREAD_UPDATE",
    "THREAD_DELETE",
    "THREAD_LIST_SYNC",
    "THREAD_MEMBER_UPDATE",
    "THREAD_MEMBERS_UPDATE",
    "THREAD_MEMBER_LIST_UPDATE",
    "FORUM_UNREADS",
    "GUILD_MEMBER_ADD",
    "GUILD_MEMBER_UPDATE",
    "GUILD_MEMBER_REMOVE",
    "GUILD_MEMBERS_CHUNK",
    "GUILD_MEMBER_LIST_UPDATE",
    "GUILD_AUDIT_LOG_ENTRY_CREATE",
    "GUILD_BAN_ADD",
    "GUILD_BAN_REMOVE",
    "PRESENCE_UPDATE",
    "PRESENCE_UPDATE_BULK",
    # Non-fatal Rich Presence error; clients without a handler ignore it:
    "PRESENCE_ERROR",
    "PASSIVE_UPDATES",
    "MESSAGE_CREATE",
    "MESSAGE_UPDATE",
    "MESSAGE_DELETE",
    "MESSAGE_DELETE_BULK",
    "MESSAGE_ACK",
    "MESSAGE_REACTION_ADD",
    "MESSAGE_REACTION_ADD_MANY",
    "MESSAGE_REACTION_REMOVE",
    "MESSAGE_REACTION_REMOVE_ALL",
    "MESSAGE_REACTION_REMOVE_EMOJI",
    "TYPING_START",
    "CHANNEL_PINS_UPDATE",
    "CHANNEL_PINS_ACK",
    "VOICE_STATE_UPDATE",
    "VOICE_SERVER_UPDATE",
    "VOICE_SIGNAL",
    "ENTRANCE_SOUND_PLAY",
    "CALL_CREATE",
    "CALL_UPDATE",
    "CALL_DELETE",
    "GUILD_COUNTS_UPDATE",
    "CHANNEL_MEMBER_COUNTS_UPDATE",
    "INTERACTION_CREATE",
    "MODAL_CREATE",
    "INTERACTION_EPHEMERAL_MESSAGE",
    # Known but not documented (consumed by the app's event router):
    "OPERATOR_PASS_UPDATE",
    "GUILD_HEALTH_UPDATE",
)
