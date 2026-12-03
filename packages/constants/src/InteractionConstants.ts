// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ValueOf} from '@larixy/constants/src/ValueOf';

// Numeric values intentionally match Discord's interaction model so bot
// developers can reuse their existing knowledge and payloads.
export const InteractionTypes = {
	PING: 1,
	APPLICATION_COMMAND: 2,
	MESSAGE_COMPONENT: 3,
	APPLICATION_COMMAND_AUTOCOMPLETE: 4,
	MODAL_SUBMIT: 5,
} as const;

export type InteractionType = ValueOf<typeof InteractionTypes>;

// Callback types a bot uses to answer an interaction. Type 9 (MODAL)
// answers the interaction by opening a modal for the interacting user; it
// is not a valid response to a modal submit interaction (type 5).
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

// Gateway event dispatched to the application (bot) sessions when a user
// interacts with one of its message components.
export const INTERACTION_CREATE_EVENT = 'INTERACTION_CREATE';

// Gateway event dispatched only to the interacting user's own sessions when an
// interaction response is ephemeral: the message is never persisted to the
// channel, so it is delivered straight to that user's sessions instead.
export const INTERACTION_EPHEMERAL_MESSAGE_EVENT = 'INTERACTION_EPHEMERAL_MESSAGE';

// Gateway event dispatched only to the interacting user's own sessions when
// an application answers an interaction with a modal (callback type 9): the
// modal definition travels with the event and the client renders it as a
// dialog for that user.
export const MODAL_CREATE_EVENT = 'MODAL_CREATE';

// How long an interaction token stays valid, in seconds (15 minutes, matching
// Discord). The interaction record, its deferred state and any ephemeral
// response all live in the TTL cache for exactly this long.
export const INTERACTION_TOKEN_TTL_SECONDS = 900;

export const INTERACTION_TOKEN_BYTE_LENGTH = 32;
export const INTERACTION_CUSTOM_ID_MAX_LENGTH = 100;
export const INTERACTION_SELECT_VALUES_MAX = 25;

// Placeholder segment used by the follow-up endpoints to address the initial
// interaction response, mirroring Discord's `@original` convention.
export const INTERACTION_ORIGINAL_MESSAGE_ID = '@original';
