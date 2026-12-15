// SPDX-License-Identifier: Apache-2.0

/**
 * `larixy` — the official JavaScript SDK for the Larixy API and gateway.
 *
 * One package, with submodules by import path:
 * - `larixy` — the high-level bot client and its entities.
 * - `larixy/rest` — the rate-limit-aware REST client.
 * - `larixy/gateway` — the gateway client.
 * - `larixy/types` — protocol constants (opcodes, events, component types).
 * - `larixy/builders` — payload builders and permission helpers.
 *
 * Plain ESM, no build step, no runtime dependencies: REST uses the
 * global fetch, and the gateway uses the global WebSocket where one
 * exists (Node.js 21+). On Node.js 20, pass a `webSocket` factory —
 * for example from the `ws` package — in the client options.
 */

export {GATEWAY_VERSION, VERSION} from './version.js';
export {Client} from './client.js';
export {ClientCache} from './cache.js';
export {
	BaseEntity,
	Channel,
	Guild,
	GuildMember,
	Interaction,
	Message,
	ModalSubmitInteraction,
	Role,
	User,
	normalizeEditOptions,
	normalizeInteractionData,
	normalizeSendOptions,
} from './entities/index.js';
export {
	ALL_PERMISSIONS,
	ActionRowBuilder,
	ActivityBuilder,
	activityToJSON,
	ButtonBuilder,
	ContainerBuilder,
	EmbedBuilder,
	ModalBuilder,
	PermissionFlags,
	PermissionsBitField,
	SelectMenuBuilder,
	SeparatorBuilder,
	StringSelectMenuBuilder,
	TextDisplayBuilder,
	TextInputBuilder,
	componentToJSON,
	componentsToJSON,
	embedToJSON,
	inviteUrl,
	modalToJSON,
} from './builders/index.js';
export {LarixyAPIError, LarixyRateLimitError} from './rest/errors.js';
export {
	ActivityTypes,
	ButtonStyles,
	ComponentTypes,
	GatewayCloseCodes,
	GatewayIdentifyFlags,
	GatewayOpcodes,
	GuildFeatures,
	InteractionCallbackTypes,
	InteractionTypes,
	MessageFlags,
	PresenceErrorCodes,
	TextInputStyles,
} from './types/index.js';
