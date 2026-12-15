// SPDX-License-Identifier: Apache-2.0

/**
 * @larixy/sdk — the official TypeScript SDK for the Larixy API and gateway.
 *
 * One package, with submodules by import path:
 * - `@larixy/sdk` — the high-level bot client and its entities.
 * - `@larixy/sdk/rest` — the rate-limit-aware REST client.
 * - `@larixy/sdk/gateway` — the gateway client.
 * - `@larixy/sdk/types` — API and gateway types.
 * - `@larixy/sdk/builders` — payload builders and permission helpers.
 */

export {GATEWAY_VERSION, VERSION} from './version';
export {Client} from './client';
export type {
	ClientEventMap,
	ClientOptions,
	GuildDeleteInfo,
	GuildMemberRemoveInfo,
	MessageDeleteInfo,
} from './client';
export {ClientCache} from './cache';
export {
	BaseEntity,
	Channel,
	Guild,
	GuildMember,
	Interaction,
	Message,
	Role,
	User,
	normalizeEditOptions,
	normalizeInteractionResponse,
	normalizeSendOptions,
} from './entities/index';
export type {
	InteractionReplyOptions,
	InteractionResponseOptions,
	InteractionUpdateOptions,
	MessageEditOptions,
	MessageSendOptions,
	UserRaw,
} from './entities/index';
export {
	ActionRowBuilder,
	ButtonBuilder,
	ContainerBuilder,
	ActivityBuilder,
	EmbedBuilder,
	ModalBuilder,
	PermissionsBitField,
	PermissionFlags,
	ALL_PERMISSIONS,
	SeparatorBuilder,
	StringSelectMenuBuilder,
	StringSelectMenuOptionBuilder,
	TextDisplayBuilder,
	TextInputBuilder,
	inviteUrl,
} from './builders/index';
export type {InviteUrlOptions, PermissionFlag, PermissionResolvable} from './builders/index';
