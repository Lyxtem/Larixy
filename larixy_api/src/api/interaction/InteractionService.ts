// SPDX-License-Identifier: AGPL-3.0-or-later

import {createHash, randomBytes, timingSafeEqual} from 'node:crypto';
import {
	createChannelID,
	createGuildID,
	createMessageID,
	createUserID,
	createWebhookID,
	type GuildID,
	type MessageID,
} from '@app/api/BrandedTypes';
import type {ChannelRepository} from '@app/api/channel/ChannelRepository';
import type {MessageRequest, MessageUpdateRequest} from '@app/api/channel/MessageTypes';
import type {MessageRequestService} from '@app/api/channel/services/message/MessageRequestService';
import type {ThreadViewer} from '@app/api/experiment/ChannelThreadsGate';
import {mapGuildMemberToResponse} from '@app/api/guild/GuildModel';
import type {GuildRepository} from '@app/api/guild/repositories/GuildRepository';
import type {IGatewayService} from '@app/api/infrastructure/IGatewayService';
import type {ISnowflakeService} from '@app/api/infrastructure/ISnowflakeService';
import type {UserCacheService} from '@app/api/infrastructure/UserCacheService';
import {
	type NativeInteractionContext,
	resolveNativeInteractionHandler,
} from '@app/api/interaction/NativeInteractionHandlers';
import {Logger} from '@app/api/Logger';
import type {RequestCache} from '@app/api/middleware/RequestCacheMiddleware';
import type {User} from '@app/api/models/User';
import type {Webhook} from '@app/api/models/Webhook';
import type {UserRepository} from '@app/api/user/repositories/UserRepository';
import {mapUserToPartialResponse} from '@app/api/user/UserMappers';
import type {WebhookRepository} from '@app/api/webhook/WebhookRepository';
import type {WebhookRequestService} from '@app/api/webhook/WebhookRequestService';
import {MessageFlags, MessageTypes} from '@larixy/constants/src/ChannelConstants';
import {
	COMPONENT_TEXT_INPUT_VALUE_MAX_LENGTH,
	ComponentTypes,
	NATIVE_CUSTOM_ID_PREFIX,
} from '@larixy/constants/src/ComponentConstants';
import {
	INTERACTION_CREATE_EVENT,
	INTERACTION_EPHEMERAL_MESSAGE_EVENT,
	INTERACTION_TOKEN_BYTE_LENGTH,
	INTERACTION_TOKEN_TTL_SECONDS,
	InteractionCallbackTypes,
	InteractionTypes,
	MODAL_CREATE_EVENT,
} from '@larixy/constants/src/InteractionConstants';
import {ValidationErrorCodes} from '@larixy/constants/src/ValidationErrorCodes';
import {InputValidationError} from '@larixy/errors/src/domains/core/InputValidationError';
import {BotsCannotCreateInteractionsError} from '@larixy/errors/src/domains/interaction/BotsCannotCreateInteractionsError';
import {InteractionAlreadyRespondedError} from '@larixy/errors/src/domains/interaction/InteractionAlreadyRespondedError';
import {InteractionComponentNotFoundError} from '@larixy/errors/src/domains/interaction/InteractionComponentNotFoundError';
import {InteractionNotRespondedError} from '@larixy/errors/src/domains/interaction/InteractionNotRespondedError';
import {MessageNotInteractiveError} from '@larixy/errors/src/domains/interaction/MessageNotInteractiveError';
import {UnknownInteractionError} from '@larixy/errors/src/domains/interaction/UnknownInteractionError';
import type {LoggerInterface} from '@larixy/logger/src/LoggerInterface';
import type {
	InteractionCallbackData,
	InteractionCallbackRequest,
	InteractionCreateRequest,
	InteractionModalCallbackData,
	InteractionModalSubmitRequest,
	InteractionModalSubmitRow,
	InteractionModalTextInputRow,
	InteractionOriginalMessageUpdate,
} from '@larixy/schema/src/domains/interaction/InteractionSchemas';
import type {
	MessageComponentStringSelect,
	MessageComponentTextInput,
} from '@larixy/schema/src/domains/message/ComponentSchemas';
import type {MessageEmbedResponse} from '@larixy/schema/src/domains/message/EmbedSchemas';
import type {RichEmbedRequest} from '@larixy/schema/src/domains/message/MessageRequestSchemas';
import type {MessageResponse} from '@larixy/schema/src/domains/message/MessageResponseSchemas';
import type {UserPartialResponse} from '@larixy/schema/src/domains/user/UserResponseSchemas';
import type {ICacheService} from '@pkgs/cache/src/ICacheService';

let interactionLogger: LoggerInterface | undefined;

function getLogger(): LoggerInterface {
	interactionLogger ??= Logger.child({logger: 'InteractionService'});
	return interactionLogger;
}

// How the initial response of an interaction was (or will be) delivered:
// - 'message': a regular persisted channel message (callback type 4, or a
//   type 5 deferral completed later through the @original endpoint).
// - 'ephemeral': a type 4 response with the EPHEMERAL flag. Never persisted;
//   delivered only to the interacting user's sessions and kept on the record.
// - 'update': the response edited the original message in place (callback
//   type 7, or a type 6 deferral); @original addresses the original message.
// - 'modal': the response opened a modal for the interacting user (callback
//   type 9). There is no response message, so @original cannot edit one.
type InteractionResponseKind = 'message' | 'ephemeral' | 'update' | 'modal';

// The interaction record stored in the TTL cache (Valkey) for
// INTERACTION_TOKEN_TTL_SECONDS. Only the token HASH is ever stored; the
// plaintext token exists solely in the INTERACTION_CREATE gateway payload
// (and in the native handler context) so the application can authenticate
// its callbacks.
interface StoredInteraction {
	id: string;
	token_hash: string;
	type: number;
	application_id: string;
	webhook_id: string | null;
	user_id: string;
	channel_id: string;
	guild_id: string | null;
	message_id: string;
	custom_id: string;
	component_type: number | null;
	values: Array<string> | null;
	modal_values: Record<string, string> | null;
	responded: boolean;
	response_kind: InteractionResponseKind | null;
	response_message_id: string | null;
	ephemeral_message: MessageResponse | null;
	ephemeral_followups: Array<MessageResponse>;
}

export interface InteractionServiceDeps {
	cacheService: ICacheService;
	gatewayService: IGatewayService;
	snowflakeService: ISnowflakeService;
	userRepository: UserRepository;
	guildRepository: GuildRepository;
	userCacheService: UserCacheService;
	channelRepository: ChannelRepository;
	messageRequestService: Pick<MessageRequestService, 'getMessage' | 'sendMessage' | 'editMessage'>;
	webhookRepository: WebhookRepository;
	webhookRequestService: Pick<WebhookRequestService, 'executeWebhook' | 'editWebhookMessage'>;
}

function interactionCacheKey(interactionId: string): string {
	return `interaction:${interactionId}`;
}

// A pending modal session, stored when an application answers an
// interaction with a modal (callback type 9) and consumed by the modal
// submission. It carries the modal definition the submitted values are
// validated against, plus everything needed to turn the submission into a
// modal submit interaction for the same application.
interface StoredModalSession {
	custom_id: string;
	title: string;
	components: Array<InteractionModalTextInputRow>;
	application_id: string;
	webhook_id: string | null;
	user_id: string;
	channel_id: string;
	guild_id: string | null;
	message_id: string;
	origin_interaction_id: string;
}

function modalSessionCacheKey(modalId: string): string {
	return `modal_session:${modalId}`;
}

function hashInteractionToken(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

function interactionTokenMatches(token: string, storedHash: string): boolean {
	const presented = Buffer.from(hashInteractionToken(token), 'hex');
	const stored = Buffer.from(storedHash, 'hex');
	return presented.length === stored.length && timingSafeEqual(presented, stored);
}

type ComponentNode = {type: number; custom_id?: string; disabled?: boolean; components?: ReadonlyArray<ComponentNode>};

function findComponentByCustomId(components: ReadonlyArray<ComponentNode>, customId: string): ComponentNode | null {
	for (const component of components) {
		if (component.custom_id === customId) return component;
		if (component.components) {
			const nested = findComponentByCustomId(component.components, customId);
			if (nested) return nested;
		}
	}
	return null;
}

function isEphemeral(flags: number | undefined): boolean {
	return ((flags ?? 0) & MessageFlags.EPHEMERAL) !== 0;
}

// Converts request-shaped embeds into the response shape used by the
// ephemeral message object. Persisted messages go through the embed service
// for this normalization; ephemeral messages never touch persistence, so the
// conversion happens here and stays deliberately shallow (rich embeds only,
// no unfurling or media proxying).
function toEphemeralEmbeds(embeds: Array<RichEmbedRequest> | undefined): Array<MessageEmbedResponse> {
	return (embeds ?? []).map((embed) => ({
		type: 'rich',
		...(embed.url != null ? {url: embed.url} : {}),
		...(embed.title != null ? {title: embed.title} : {}),
		...(embed.color != null ? {color: embed.color} : {}),
		...(embed.timestamp != null ? {timestamp: embed.timestamp.toISOString()} : {}),
		...(embed.description != null ? {description: embed.description} : {}),
		...(embed.author != null
			? {
					author: {
						name: embed.author.name,
						...(embed.author.url != null ? {url: embed.author.url} : {}),
						...(embed.author.icon_url != null ? {icon_url: embed.author.icon_url} : {}),
					},
				}
			: {}),
		...(embed.image != null
			? {
					image: {
						url: embed.image.url,
						flags: 0,
						...(embed.image.description != null ? {description: embed.image.description} : {}),
					},
				}
			: {}),
		...(embed.thumbnail != null
			? {
					thumbnail: {
						url: embed.thumbnail.url,
						flags: 0,
						...(embed.thumbnail.description != null ? {description: embed.thumbnail.description} : {}),
					},
				}
			: {}),
		...(embed.footer != null
			? {
					footer: {
						text: embed.footer.text,
						...(embed.footer.icon_url != null ? {icon_url: embed.footer.icon_url} : {}),
					},
				}
			: {}),
		...(embed.fields != null
			? {fields: embed.fields.map((field) => ({name: field.name, value: field.value, inline: field.inline}))}
			: {}),
	}));
}

function toMessageRequest(data: InteractionCallbackData): MessageRequest {
	return {
		...(data.content !== undefined ? {content: data.content} : {}),
		...(data.embeds !== undefined ? {embeds: data.embeds} : {}),
		...(data.components !== undefined ? {components: data.components} : {}),
		flags: data.flags ?? 0,
	};
}

function toMessageUpdate(data: InteractionCallbackData | InteractionOriginalMessageUpdate): MessageUpdateRequest {
	return {
		...(data.content !== undefined ? {content: data.content} : {}),
		...(data.embeds !== undefined ? {embeds: data.embeds} : {}),
		...(data.components !== undefined ? {components: data.components} : {}),
		...(data.flags !== undefined ? {flags: data.flags} : {}),
	};
}

export class InteractionService {
	constructor(private readonly deps: InteractionServiceDeps) {}

	// POST /interactions. Validates the click against the real message,
	// stores the interaction record, and delivers the interaction to the
	// application: over the gateway for bots/webhooks, in-process for native
	// (system) features whose custom_id uses the reserved `larixy:` prefix.
	async createInteraction(params: {
		user: User;
		viewer: ThreadViewer;
		data: InteractionCreateRequest;
		requestCache: RequestCache;
	}): Promise<void> {
		const {user, viewer, data, requestCache} = params;
		if (user.isBot) {
			throw new BotsCannotCreateInteractionsError();
		}
		const channelId = createChannelID(BigInt(data.channel_id));
		const messageId = createMessageID(BigInt(data.message_id));
		// Throws UnknownMessageError when the message does not exist and the
		// channel-access errors when the user cannot view the channel. Because
		// ephemeral messages are never persisted, this lookup also makes it
		// impossible to interact with another user's ephemeral message: its id
		// simply does not resolve to a stored message.
		const message = await this.deps.messageRequestService.getMessage({
			userId: user.id,
			viewer,
			channelId,
			messageId,
			requestCache,
		});
		const webhookId = message.webhook_id ?? null;
		const authorIsBot = message.author.bot === true;
		const authorIsSystem = message.author.system === true;
		if (webhookId === null && !authorIsBot && !authorIsSystem) {
			throw new MessageNotInteractiveError();
		}
		const component = findComponentByCustomId(
			(message.components ?? []) as ReadonlyArray<ComponentNode>,
			data.custom_id,
		);
		if (component === null || component.type !== data.component_type || component.disabled === true) {
			throw new InteractionComponentNotFoundError();
		}
		const values = this.validateSelectValues(component, data.values);
		const channel = await this.deps.channelRepository.channelData.findUnique(channelId);
		const guildId: GuildID | null = channel?.guildId ?? null;
		const applicationId = createUserID(BigInt(message.author.id));

		const interactionId = await this.deps.snowflakeService.generate();
		const token = randomBytes(INTERACTION_TOKEN_BYTE_LENGTH).toString('base64url');
		const record: StoredInteraction = {
			id: interactionId.toString(),
			token_hash: hashInteractionToken(token),
			type: InteractionTypes.MESSAGE_COMPONENT,
			application_id: applicationId.toString(),
			webhook_id: webhookId,
			user_id: user.id.toString(),
			channel_id: channelId.toString(),
			guild_id: guildId?.toString() ?? null,
			message_id: messageId.toString(),
			custom_id: data.custom_id,
			component_type: data.component_type,
			values,
			modal_values: null,
			responded: false,
			response_kind: null,
			response_message_id: null,
			ephemeral_message: null,
			ephemeral_followups: [],
		};
		await this.deps.cacheService.set(interactionCacheKey(record.id), record, INTERACTION_TOKEN_TTL_SECONDS);

		if (authorIsSystem && data.custom_id.startsWith(NATIVE_CUSTOM_ID_PREFIX)) {
			await this.dispatchToNativeHandler({record, token, requestCache});
			return;
		}
		const payload = await this.buildInteractionPayload({record, token, message, user, guildId, requestCache});
		await this.deps.gatewayService.dispatchPresence({
			userId: applicationId,
			event: INTERACTION_CREATE_EVENT,
			data: payload,
		});
	}

	// POST /interactions with a modal submission body (type 5). Validates
	// the submitted values against the modal definition stored when the
	// modal was opened, consumes the single-use modal session, and turns
	// the submission into a regular interaction delivered to the
	// application exactly like a component interaction.
	async createModalSubmitInteraction(params: {
		user: User;
		viewer: ThreadViewer;
		data: InteractionModalSubmitRequest;
		requestCache: RequestCache;
	}): Promise<void> {
		const {user, viewer, data, requestCache} = params;
		if (user.isBot) {
			throw new BotsCannotCreateInteractionsError();
		}
		const sessionKey = modalSessionCacheKey(data.modal_id);
		const session = await this.deps.cacheService.get<StoredModalSession>(sessionKey);
		if (session === null || session.user_id !== user.id.toString() || session.custom_id !== data.custom_id) {
			throw new UnknownInteractionError();
		}
		const modalValues = this.validateModalValues(session, data.components);
		// The session is single-use: it is consumed once the values have
		// validated, before the interaction is created.
		await this.deps.cacheService.delete(sessionKey);

		const channelId = createChannelID(BigInt(session.channel_id));
		const messageId = createMessageID(BigInt(session.message_id));
		// Same lookup as createInteraction: it proves the user can still
		// view the channel and that the originating message exists.
		const message = await this.deps.messageRequestService.getMessage({
			userId: user.id,
			viewer,
			channelId,
			messageId,
			requestCache,
		});
		const webhookId = message.webhook_id ?? null;
		const authorIsBot = message.author.bot === true;
		const authorIsSystem = message.author.system === true;
		if (webhookId === null && !authorIsBot && !authorIsSystem) {
			throw new MessageNotInteractiveError();
		}
		const guildId: GuildID | null = session.guild_id !== null ? createGuildID(BigInt(session.guild_id)) : null;
		const applicationId = createUserID(BigInt(session.application_id));

		const interactionId = await this.deps.snowflakeService.generate();
		const token = randomBytes(INTERACTION_TOKEN_BYTE_LENGTH).toString('base64url');
		const record: StoredInteraction = {
			id: interactionId.toString(),
			token_hash: hashInteractionToken(token),
			type: InteractionTypes.MODAL_SUBMIT,
			application_id: session.application_id,
			webhook_id: session.webhook_id,
			user_id: user.id.toString(),
			channel_id: session.channel_id,
			guild_id: session.guild_id,
			message_id: session.message_id,
			custom_id: session.custom_id,
			component_type: null,
			values: null,
			modal_values: modalValues,
			responded: false,
			response_kind: null,
			response_message_id: null,
			ephemeral_message: null,
			ephemeral_followups: [],
		};
		await this.deps.cacheService.set(interactionCacheKey(record.id), record, INTERACTION_TOKEN_TTL_SECONDS);

		if (authorIsSystem && session.custom_id.startsWith(NATIVE_CUSTOM_ID_PREFIX)) {
			await this.dispatchToNativeHandler({record, token, requestCache});
			return;
		}
		const payload = await this.buildInteractionPayload({
			record,
			token,
			message,
			user,
			guildId,
			requestCache,
			submitRows: data.components,
		});
		await this.deps.gatewayService.dispatchPresence({
			userId: applicationId,
			event: INTERACTION_CREATE_EVENT,
			data: payload,
		});
	}

	// POST /interactions/{interaction_id}/{token}/callback. The token is the
	// only credential: exactly one initial response is accepted per
	// interaction.
	async handleCallback(params: {
		interactionId: bigint;
		token: string;
		body: InteractionCallbackRequest;
		requestCache: RequestCache;
	}): Promise<void> {
		const {body, requestCache} = params;
		const record = await this.loadInteraction(params.interactionId, params.token);
		if (body.type === InteractionCallbackTypes.MODAL) {
			// A modal opens as the response to a component interaction. A
			// modal submit interaction can never be answered with another
			// modal; that rejection runs before the responded check so the
			// answer does not depend on the interaction state.
			if (record.type === InteractionTypes.MODAL_SUBMIT) {
				throw InputValidationError.fromCode('type', ValidationErrorCodes.INTERACTION_MODAL_NOT_ALLOWED);
			}
			if (record.responded) {
				throw new InteractionAlreadyRespondedError();
			}
			await this.openModal({record, data: body.data});
			return;
		}
		if (record.responded) {
			throw new InteractionAlreadyRespondedError();
		}
		const data = body.data ?? {};
		switch (body.type) {
			case InteractionCallbackTypes.CHANNEL_MESSAGE_WITH_SOURCE: {
				if (isEphemeral(data.flags)) {
					const ephemeral = await this.buildEphemeralMessage({record, data, requestCache});
					record.responded = true;
					record.response_kind = 'ephemeral';
					record.ephemeral_message = ephemeral;
					await this.saveInteraction(record);
					await this.deliverEphemeral(record, ephemeral);
					return;
				}
				const response = await this.sendApplicationMessage({record, data, requestCache});
				record.responded = true;
				record.response_kind = 'message';
				record.response_message_id = response.id;
				await this.saveInteraction(record);
				return;
			}
			case InteractionCallbackTypes.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE: {
				// Acknowledged without a message yet: the response is created
				// by the later PATCH to @original.
				record.responded = true;
				record.response_kind = 'message';
				await this.saveInteraction(record);
				return;
			}
			case InteractionCallbackTypes.DEFERRED_UPDATE_MESSAGE: {
				record.responded = true;
				record.response_kind = 'update';
				await this.saveInteraction(record);
				return;
			}
			case InteractionCallbackTypes.UPDATE_MESSAGE: {
				await this.editApplicationMessage({
					record,
					messageId: createMessageID(BigInt(record.message_id)),
					data: toMessageUpdate(data),
					requestCache,
				});
				record.responded = true;
				record.response_kind = 'update';
				await this.saveInteraction(record);
				return;
			}
		}
	}

	// PATCH /interactions/{interaction_id}/{token}/messages/@original. Edits
	// the initial response: the persisted response message, the message a
	// deferral creates on first edit, the stored ephemeral object, or -- for
	// update-type responses -- the original message itself.
	async editOriginalMessage(params: {
		interactionId: bigint;
		token: string;
		data: InteractionOriginalMessageUpdate;
		requestCache: RequestCache;
	}): Promise<MessageResponse> {
		const {data, requestCache} = params;
		const record = await this.loadInteraction(params.interactionId, params.token);
		if (!record.responded || record.response_kind === null) {
			throw new InteractionNotRespondedError();
		}
		if (record.response_kind === 'modal') {
			// A modal response has no message to edit.
			throw new InteractionNotRespondedError();
		}
		if (record.response_kind === 'ephemeral') {
			const current = record.ephemeral_message;
			if (current === null) throw new UnknownInteractionError();
			const updated: MessageResponse = {
				...current,
				...(data.content !== undefined && data.content !== null ? {content: data.content} : {}),
				...(data.embeds !== undefined ? {embeds: toEphemeralEmbeds(data.embeds ?? undefined)} : {}),
				...(data.components !== undefined ? {components: data.components} : {}),
				flags: (data.flags ?? current.flags) | MessageFlags.EPHEMERAL,
				edited_timestamp: new Date().toISOString(),
			};
			record.ephemeral_message = updated;
			await this.saveInteraction(record);
			await this.deliverEphemeral(record, updated);
			return updated;
		}
		if (record.response_kind === 'update') {
			return await this.editApplicationMessage({
				record,
				messageId: createMessageID(BigInt(record.message_id)),
				data: toMessageUpdate(data),
				requestCache,
			});
		}
		if (record.response_message_id !== null) {
			return await this.editApplicationMessage({
				record,
				messageId: createMessageID(BigInt(record.response_message_id)),
				data: toMessageUpdate(data),
				requestCache,
			});
		}
		// Deferred response (type 5) not completed yet: this edit creates it.
		const created = await this.sendApplicationMessage({
			record,
			data: {
				content: data.content ?? undefined,
				embeds: data.embeds,
				components: data.components,
				flags: data.flags,
			},
			requestCache,
		});
		record.response_message_id = created.id;
		await this.saveInteraction(record);
		return created;
	}

	// POST /interactions/{interaction_id}/{token}/followups. Additional
	// messages from the application into the interaction channel, allowed
	// while the interaction token lives (15 minutes).
	async createFollowup(params: {
		interactionId: bigint;
		token: string;
		data: InteractionCallbackData;
		requestCache: RequestCache;
	}): Promise<MessageResponse> {
		const {data, requestCache} = params;
		const record = await this.loadInteraction(params.interactionId, params.token);
		if (!record.responded) {
			throw new InteractionNotRespondedError();
		}
		if (isEphemeral(data.flags)) {
			const ephemeral = await this.buildEphemeralMessage({record, data, requestCache});
			record.ephemeral_followups.push(ephemeral);
			await this.saveInteraction(record);
			await this.deliverEphemeral(record, ephemeral);
			return ephemeral;
		}
		return await this.sendApplicationMessage({record, data, requestCache});
	}

	// Answers an interaction by opening a modal for the interacting user:
	// stores the pending modal session, marks the interaction responded,
	// and pushes the modal definition to that user's sessions only. No
	// message is created.
	private async openModal(params: {record: StoredInteraction; data: InteractionModalCallbackData}): Promise<void> {
		const {record, data} = params;
		const modalId = await this.deps.snowflakeService.generate();
		const session: StoredModalSession = {
			custom_id: data.custom_id,
			title: data.title,
			components: data.components,
			application_id: record.application_id,
			webhook_id: record.webhook_id,
			user_id: record.user_id,
			channel_id: record.channel_id,
			guild_id: record.guild_id,
			message_id: record.message_id,
			origin_interaction_id: record.id,
		};
		await this.deps.cacheService.set(
			modalSessionCacheKey(modalId.toString()),
			session,
			INTERACTION_TOKEN_TTL_SECONDS,
		);
		record.responded = true;
		record.response_kind = 'modal';
		await this.saveInteraction(record);
		const applicationName = await this.resolveApplicationName(record);
		await this.deps.gatewayService.dispatchPresence({
			userId: createUserID(BigInt(record.user_id)),
			event: MODAL_CREATE_EVENT,
			data: {
				interaction_id: record.id,
				modal_id: modalId.toString(),
				custom_id: data.custom_id,
				title: data.title,
				components: data.components,
				channel_id: record.channel_id,
				...(record.guild_id !== null ? {guild_id: record.guild_id} : {}),
				...(applicationName !== null ? {application_name: applicationName} : {}),
			},
		});
	}

	// Best-effort display name of the application that will receive a
	// modal submission, so clients can tell the user who the form goes
	// to: the webhook name for webhook-authored components, otherwise the
	// application account's display name. Null when the account or
	// webhook no longer exists; the modal still opens, just unnamed.
	private async resolveApplicationName(record: StoredInteraction): Promise<string | null> {
		if (record.webhook_id !== null) {
			const webhook = await this.deps.webhookRepository.findUnique(
				createWebhookID(BigInt(record.webhook_id)),
			);
			return webhook?.name ?? null;
		}
		const applicationUser = await this.deps.userRepository.findUnique(
			createUserID(BigInt(record.application_id)),
		);
		if (applicationUser === null) {
			return null;
		}
		return applicationUser.globalName ?? applicationUser.username;
	}

	// Validates submitted modal values against the stored modal definition
	// and flattens them into a custom_id -> value map. Unknown fields,
	// missing required fields and out-of-range lengths are rejected with
	// the modal validation error codes.
	private validateModalValues(
		session: StoredModalSession,
		rows: Array<InteractionModalSubmitRow>,
	): Record<string, string> {
		const definitions = new Map<string, MessageComponentTextInput>();
		for (const row of session.components) {
			for (const input of row.components) {
				definitions.set(input.custom_id, input);
			}
		}
		const submitted = new Map<string, string>();
		for (const row of rows) {
			for (const input of row.components) {
				if (!definitions.has(input.custom_id)) {
					throw InputValidationError.fromCode(
						'components',
						ValidationErrorCodes.INTERACTION_MODAL_FIELD_NOT_ALLOWED,
					);
				}
				submitted.set(input.custom_id, input.value);
			}
		}
		const values: Record<string, string> = {};
		for (const [customId, definition] of definitions) {
			const value = submitted.get(customId);
			const required = definition.required ?? true;
			if (value === undefined) {
				if (required) {
					throw InputValidationError.fromCode(customId, ValidationErrorCodes.INTERACTION_MODAL_FIELD_REQUIRED);
				}
				continue;
			}
			if (required && value.length === 0) {
				throw InputValidationError.fromCode(customId, ValidationErrorCodes.INTERACTION_MODAL_FIELD_REQUIRED);
			}
			const minLength = definition.min_length ?? 0;
			const maxLength = definition.max_length ?? COMPONENT_TEXT_INPUT_VALUE_MAX_LENGTH;
			if (value.length < minLength || value.length > maxLength) {
				throw InputValidationError.fromCode(
					customId,
					ValidationErrorCodes.INTERACTION_MODAL_FIELD_INVALID_LENGTH,
				);
			}
			values[customId] = value;
		}
		return values;
	}

	private validateSelectValues(component: ComponentNode, values: Array<string> | undefined): Array<string> | null {
		if (component.type !== ComponentTypes.STRING_SELECT) {
			return null;
		}
		const select = component as unknown as MessageComponentStringSelect;
		const selected = values ?? [];
		const allowedValues = new Set(select.options.map((option) => option.value));
		const minValues = select.min_values ?? 1;
		const maxValues = select.max_values ?? 1;
		if (
			selected.length < minValues ||
			selected.length > maxValues ||
			selected.some((value) => !allowedValues.has(value))
		) {
			throw InputValidationError.fromCode('values', ValidationErrorCodes.INTERACTION_SELECT_VALUE_NOT_ALLOWED);
		}
		return selected;
	}

	private async buildInteractionPayload(params: {
		record: StoredInteraction;
		token: string;
		message: MessageResponse;
		user: User;
		guildId: GuildID | null;
		requestCache: RequestCache;
		// The submitted rows of a modal submit interaction. The record only
		// stores the flattened value map, so the row shape of the payload
		// comes from the submission request itself.
		submitRows?: Array<InteractionModalSubmitRow>;
	}): Promise<Record<string, unknown>> {
		const {record, token, message, user, guildId, requestCache} = params;
		let member: Record<string, unknown> | undefined;
		if (guildId !== null) {
			const guildMember = await this.deps.guildRepository.getMember(guildId, user.id);
			if (guildMember !== null) {
				member = await mapGuildMemberToResponse(guildMember, this.deps.userCacheService, requestCache);
			}
		}
		return {
			id: record.id,
			token,
			type: record.type,
			data:
				record.type === InteractionTypes.MODAL_SUBMIT
					? {
							custom_id: record.custom_id,
							components: params.submitRows ?? [],
						}
					: {
							custom_id: record.custom_id,
							component_type: record.component_type,
							...(record.values !== null ? {values: record.values} : {}),
						},
			message,
			channel_id: record.channel_id,
			...(record.guild_id !== null ? {guild_id: record.guild_id} : {}),
			user: mapUserToPartialResponse(user),
			...(member !== undefined ? {member} : {}),
		};
	}

	private async dispatchToNativeHandler(params: {
		record: StoredInteraction;
		token: string;
		requestCache: RequestCache;
	}): Promise<void> {
		const {record, token, requestCache} = params;
		const handler = resolveNativeInteractionHandler(record.custom_id);
		if (handler === null) {
			getLogger().warn(
				{interaction_id: record.id, custom_id: record.custom_id},
				'Native interaction has no registered handler; leaving it to expire',
			);
			return;
		}
		const context: NativeInteractionContext = {
			interactionId: record.id,
			token,
			applicationId: record.application_id,
			userId: record.user_id,
			channelId: record.channel_id,
			guildId: record.guild_id,
			messageId: record.message_id,
			customId: record.custom_id,
			componentType: record.component_type,
			values: record.values,
			modalValues: record.modal_values,
			respond: async (callback) => {
				await this.handleCallback({interactionId: BigInt(record.id), token, body: callback, requestCache});
			},
		};
		await handler(context);
	}

	private async loadInteraction(interactionId: bigint, token: string): Promise<StoredInteraction> {
		const record = await this.deps.cacheService.get<StoredInteraction>(interactionCacheKey(interactionId.toString()));
		if (record === null || !interactionTokenMatches(token, record.token_hash)) {
			throw new UnknownInteractionError();
		}
		return record;
	}

	private async saveInteraction(record: StoredInteraction): Promise<void> {
		const key = interactionCacheKey(record.id);
		const remaining = await this.deps.cacheService.ttl(key);
		if (remaining === 0 || remaining === -2) {
			throw new UnknownInteractionError();
		}
		await this.deps.cacheService.set(key, record, remaining > 0 ? remaining : INTERACTION_TOKEN_TTL_SECONDS);
	}

	private applicationViewer(record: StoredInteraction): ThreadViewer {
		return {kind: 'user', userId: createUserID(BigInt(record.application_id)), bot: true, capable: true};
	}

	private async requireApplicationUser(record: StoredInteraction): Promise<User> {
		const applicationUser = await this.deps.userRepository.findUnique(createUserID(BigInt(record.application_id)));
		if (applicationUser === null) {
			getLogger().warn(
				{interaction_id: record.id, application_id: record.application_id},
				'Interaction application account no longer exists',
			);
			throw new UnknownInteractionError();
		}
		return applicationUser;
	}

	private async requireWebhook(record: StoredInteraction): Promise<Webhook> {
		const webhook = await this.deps.webhookRepository.findUnique(createWebhookID(BigInt(record.webhook_id ?? '0')));
		if (webhook === null) {
			getLogger().warn(
				{interaction_id: record.id, webhook_id: record.webhook_id},
				'Interaction webhook no longer exists',
			);
			throw new UnknownInteractionError();
		}
		return webhook;
	}

	// Sends a message into the interaction channel as the application: the
	// normal message pipeline for bot accounts (which re-runs the Phase 0
	// component validation as the author), the webhook execution pipeline
	// for webhook-authored interactions.
	private async sendApplicationMessage(params: {
		record: StoredInteraction;
		data: InteractionCallbackData;
		requestCache: RequestCache;
	}): Promise<MessageResponse> {
		const {record, data, requestCache} = params;
		const channelId = createChannelID(BigInt(record.channel_id));
		if (record.webhook_id !== null) {
			const webhook = await this.requireWebhook(record);
			const response = await this.deps.webhookRequestService.executeWebhook({
				webhookId: webhook.id,
				token: webhook.token,
				data: toMessageRequest(data),
				wait: true,
				requestCache,
			});
			if (response === null) throw new UnknownInteractionError();
			return response;
		}
		const applicationUser = await this.requireApplicationUser(record);
		return await this.deps.messageRequestService.sendMessage({
			user: applicationUser,
			viewer: this.applicationViewer(record),
			channelId,
			data: toMessageRequest(data),
			requestCache,
		});
	}

	private async editApplicationMessage(params: {
		record: StoredInteraction;
		messageId: MessageID;
		data: MessageUpdateRequest;
		requestCache: RequestCache;
	}): Promise<MessageResponse> {
		const {record, messageId, data, requestCache} = params;
		const channelId = createChannelID(BigInt(record.channel_id));
		if (record.webhook_id !== null) {
			const webhook = await this.requireWebhook(record);
			return await this.deps.webhookRequestService.editWebhookMessage({
				webhookId: webhook.id,
				token: webhook.token,
				messageId,
				data,
				requestCache,
			});
		}
		return await this.deps.messageRequestService.editMessage({
			userId: createUserID(BigInt(record.application_id)),
			viewer: this.applicationViewer(record),
			channelId,
			messageId,
			data,
			requestCache,
		});
	}

	// Builds the complete message object for an ephemeral response. The
	// message is never persisted: it is delivered to the interacting user's
	// sessions over the gateway and stored on the interaction record so the
	// @original endpoint can edit it while the interaction lives.
	private async buildEphemeralMessage(params: {
		record: StoredInteraction;
		data: InteractionCallbackData;
		requestCache: RequestCache;
	}): Promise<MessageResponse> {
		const {record, data, requestCache} = params;
		const messageId = await this.deps.snowflakeService.generate();
		const author = await this.resolveApplicationAuthor(record, requestCache);
		return {
			id: messageId.toString(),
			channel_id: record.channel_id,
			...(record.guild_id !== null ? {guild_id: record.guild_id} : {}),
			author,
			...(record.webhook_id !== null ? {webhook_id: record.webhook_id} : {}),
			type: MessageTypes.DEFAULT,
			flags: (data.flags ?? 0) | MessageFlags.EPHEMERAL,
			pinned: false,
			tts: false,
			mention_everyone: false,
			content: data.content ?? '',
			timestamp: new Date().toISOString(),
			mentions: [],
			mention_roles: [],
			embeds: toEphemeralEmbeds(data.embeds ?? undefined),
			components: data.components ?? [],
			attachments: [],
			stickers: [],
		};
	}

	private async resolveApplicationAuthor(
		record: StoredInteraction,
		requestCache: RequestCache,
	): Promise<UserPartialResponse> {
		if (record.webhook_id !== null) {
			const webhook = await this.requireWebhook(record);
			return {
				id: webhook.id.toString(),
				username: webhook.name,
				discriminator: '0000',
				global_name: webhook.name,
				avatar: webhook.avatarHash,
				avatar_color: null,
				bot: true,
				flags: 0,
			};
		}
		return await this.deps.userCacheService.getUserPartialResponse(
			createUserID(BigInt(record.application_id)),
			requestCache,
		);
	}

	private async deliverEphemeral(record: StoredInteraction, message: MessageResponse): Promise<void> {
		await this.deps.gatewayService.dispatchPresence({
			userId: createUserID(BigInt(record.user_id)),
			event: INTERACTION_EPHEMERAL_MESSAGE_EVENT,
			data: {interaction_id: record.id, message},
		});
	}
}
