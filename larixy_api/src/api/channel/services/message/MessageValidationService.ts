// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import type {MessageRequest, MessageUpdateRequest} from '@app/api/channel/MessageTypes';
import {assertAttachmentFileSizesWithinLimit} from '@app/api/channel/services/message/MessageHelpers';
import {contentModerationService} from '@app/api/infrastructure/ContentModerationService';
import {resolveAttachmentMaxFileSize} from '@app/api/limits/AttachmentFileSizeLimit';
import type {LimitConfigService} from '@app/api/limits/LimitConfigService';
import {resolveLimitSafe} from '@app/api/limits/LimitConfigUtils';
import {createLimitMatchContext} from '@app/api/limits/LimitMatchContextBuilder';
import type {Message} from '@app/api/models/Message';
import type {User} from '@app/api/models/User';
import {
	isMessageTypeDeletable,
	MessageFlags,
	MessageTypes,
	Permissions,
	SENDABLE_MESSAGE_FLAGS,
} from '@larixy/constants/src/ChannelConstants';
import {
	ComponentTypes,
	MAX_ACTION_ROWS_PER_MESSAGE,
	NATIVE_CUSTOM_ID_PREFIX,
} from '@larixy/constants/src/ComponentConstants';
import {
	MAX_ATTACHMENTS_PER_MESSAGE,
	MAX_EMBEDS_PER_MESSAGE,
	MAX_MESSAGE_LENGTH_NON_PREMIUM,
	MAX_MESSAGE_LENGTH_PREMIUM,
	MAX_VOICE_MESSAGE_DURATION,
} from '@larixy/constants/src/LimitConstants';
import {ValidationErrorCodes} from '@larixy/constants/src/ValidationErrorCodes';
import {CannotEditSystemMessageError} from '@larixy/errors/src/domains/channel/CannotEditSystemMessageError';
import {CannotSendEmptyMessageError} from '@larixy/errors/src/domains/channel/CannotSendEmptyMessageError';
import {InputValidationError} from '@larixy/errors/src/domains/core/InputValidationError';
import type {GuildResponse} from '@larixy/schema/src/domains/guild/GuildResponseSchemas';
import {collectComponentCustomIds} from '@larixy/schema/src/domains/message/ComponentSchemas';
import {hasVisibleContent} from '@larixy/schema/src/primitives/MessageValidators';

export class MessageValidationService {
	constructor(private limitConfigService: LimitConfigService) {}

	validateMessageContent(
		data: MessageRequest | MessageUpdateRequest,
		user: User | null,
		options?: {
			isUpdate?: boolean;
			guildFeatures?: Iterable<string> | null;
			messageAuthorType?: 'webhook';
			existingMessageFlags?: number;
		},
	): void {
		const isUpdate = options?.isUpdate ?? false;
		const hasContent = data.content != null && hasVisibleContent(data.content);
		const hasEmbeds = Boolean(data.embeds && data.embeds.length > 0);
		const hasComponents = Boolean(data.components && data.components.length > 0);
		const hasAttachments = Boolean(data.attachments && data.attachments.length > 0);
		const hasFavoriteMeme = Boolean('favorite_meme_id' in data && data.favorite_meme_id != null);
		const hasStickers = Boolean('sticker_ids' in data && data.sticker_ids != null && data.sticker_ids.length > 0);
		const hasFlags = data.flags !== undefined && data.flags !== null;
		const guildFeatures = options?.guildFeatures ?? null;
		const hasVoiceMessageFlag = !!(data.flags && data.flags & MessageFlags.VOICE_MESSAGE);
		if (hasVoiceMessageFlag) {
			this.validateVoiceMessageConstraints(
				data,
				hasContent,
				hasEmbeds,
				hasStickers,
				hasFavoriteMeme,
				user,
				guildFeatures,
			);
		}
		if (
			!hasContent &&
			!hasEmbeds &&
			!hasComponents &&
			!hasAttachments &&
			!hasFavoriteMeme &&
			!hasStickers &&
			(!isUpdate || !hasFlags)
		) {
			throw new CannotSendEmptyMessageError();
		}
		this.validateMessageComponents(data, user, options, hasContent, hasEmbeds, hasComponents);
		this.validateContentLength(data.content, user, guildFeatures, options?.messageAuthorType);
		const modCtx = {
			userId: user ? user.id : null,
			guildId: null,
			channelId: null,
			messageId: null,
			surface: 'message_content' as const,
		};
		contentModerationService.scanText(data.content, modCtx);
		if (data.embeds) {
			for (const embed of data.embeds) {
				if (embed.url) contentModerationService.scanUrl(embed.url, modCtx);
				contentModerationService.scanText(embed.title ?? null, modCtx);
				contentModerationService.scanText(embed.description ?? null, modCtx);
				if (embed.footer) {
					contentModerationService.scanText(embed.footer.text ?? null, modCtx);
					if (embed.footer.icon_url) contentModerationService.scanUrl(embed.footer.icon_url, modCtx);
				}
				if (embed.author) {
					contentModerationService.scanText(embed.author.name ?? null, modCtx);
					if (embed.author.url) contentModerationService.scanUrl(embed.author.url, modCtx);
					if (embed.author.icon_url) contentModerationService.scanUrl(embed.author.icon_url, modCtx);
				}
				for (const media of [embed.image, embed.thumbnail]) {
					if (!media) continue;
					contentModerationService.scanUrl(media.url, modCtx);
					contentModerationService.scanText(media.description ?? null, modCtx);
				}
				if (embed.fields) {
					for (const field of embed.fields) {
						contentModerationService.scanText(field.name ?? null, modCtx);
						contentModerationService.scanText(field.value ?? null, modCtx);
					}
				}
			}
		}
		if (data.attachments) {
			for (const attachment of data.attachments) {
				contentModerationService.scanText(attachment.title ?? null, modCtx);
				contentModerationService.scanText(attachment.description ?? null, modCtx);
			}
		}
		if ('message_snapshots' in data && data.message_snapshots) {
			for (const snapshot of data.message_snapshots) {
				for (const attachment of snapshot.attachments ?? []) {
					contentModerationService.scanText(attachment.title ?? null, modCtx);
					contentModerationService.scanText(attachment.description ?? null, modCtx);
				}
			}
		}
		const ctx = createLimitMatchContext({user, guildFeatures});
		const evaluationContext = guildFeatures ? 'guild' : 'user';
		const snapshot = this.limitConfigService.getConfigSnapshot();
		const maxEmbeds = Math.floor(
			resolveLimitSafe(snapshot, ctx, 'max_embeds_per_message', MAX_EMBEDS_PER_MESSAGE, evaluationContext),
		);
		const maxAttachments = Math.floor(
			resolveLimitSafe(snapshot, ctx, 'max_attachments_per_message', MAX_ATTACHMENTS_PER_MESSAGE, evaluationContext),
		);
		const totalEmbeds = data.embeds?.length ?? 0;
		if (totalEmbeds > maxEmbeds) {
			throw InputValidationError.fromCode('embeds', ValidationErrorCodes.TOO_MANY_EMBEDS, {maxEmbeds});
		}
		const totalAttachments = data.attachments?.length ?? 0;
		if (totalAttachments > maxAttachments) {
			throw InputValidationError.fromCode('attachments', ValidationErrorCodes.TOO_MANY_FILES, {
				maxFiles: maxAttachments,
			});
		}
	}

	/**
	 * Message component rules that need request context the Zod schema does not
	 * have: who the author is (only bots, webhooks, and system accounts may send
	 * components), the reserved native custom_id prefix, the classic vs
	 * components V2 mode split, and the irreversibility of the V2 flag on edit.
	 * Tree-internal rules (limits, nesting, duplicate custom_ids) are enforced
	 * by MessageComponentsSchema in @larixy/schema.
	 */
	private validateMessageComponents(
		data: MessageRequest | MessageUpdateRequest,
		user: User | null,
		options:
			| {
					isUpdate?: boolean;
					messageAuthorType?: 'webhook';
					existingMessageFlags?: number;
			  }
			| undefined,
		hasContent: boolean,
		hasEmbeds: boolean,
		hasComponents: boolean,
	): void {
		const isUpdate = options?.isUpdate ?? false;
		const existingIsV2 = Boolean(
			options?.existingMessageFlags && options.existingMessageFlags & MessageFlags.IS_COMPONENTS_V2,
		);
		const requestedV2 = Boolean(data.flags && data.flags & MessageFlags.IS_COMPONENTS_V2);
		if (isUpdate && existingIsV2 && data.flags !== undefined && !requestedV2) {
			throw InputValidationError.fromCode('flags', ValidationErrorCodes.COMPONENTS_V2_FLAG_CANNOT_BE_REMOVED);
		}
		// On an edit that does not touch flags, the existing mode carries over.
		const effectiveV2 = requestedV2 || (isUpdate && data.flags === undefined && existingIsV2);
		if (!hasComponents && !requestedV2 && !existingIsV2) {
			return;
		}
		if (hasComponents) {
			const components = data.components ?? [];
			const isWebhook = options?.messageAuthorType === 'webhook';
			const isSystem = user?.isSystem ?? false;
			if (!isWebhook && !isSystem && !(user?.isBot ?? false)) {
				throw InputValidationError.fromCode('components', ValidationErrorCodes.USERS_CANNOT_SEND_MESSAGE_COMPONENTS);
			}
			if (!isSystem) {
				for (const customId of collectComponentCustomIds(components)) {
					if (customId.startsWith(NATIVE_CUSTOM_ID_PREFIX)) {
						throw InputValidationError.fromCode(
							'components',
							ValidationErrorCodes.MESSAGE_COMPONENT_CUSTOM_ID_PREFIX_RESERVED,
						);
					}
				}
			}
			if (!effectiveV2) {
				if (components.some((component) => component.type !== ComponentTypes.ACTION_ROW)) {
					throw InputValidationError.fromCode(
						'components',
						ValidationErrorCodes.COMPONENTS_REQUIRE_V2_FLAG_OUTSIDE_ACTION_ROWS,
					);
				}
				if (components.length > MAX_ACTION_ROWS_PER_MESSAGE) {
					throw InputValidationError.fromCode('components', ValidationErrorCodes.TOO_MANY_COMPONENTS, {
						maxComponents: MAX_ACTION_ROWS_PER_MESSAGE,
					});
				}
			}
		}
		if (effectiveV2) {
			if (hasContent) {
				throw InputValidationError.fromCode('content', ValidationErrorCodes.COMPONENTS_V2_CANNOT_HAVE_CONTENT);
			}
			if (hasEmbeds) {
				throw InputValidationError.fromCode('embeds', ValidationErrorCodes.COMPONENTS_V2_CANNOT_HAVE_EMBEDS);
			}
		}
	}

	private validateContentLength(
		content: string | null | undefined,
		user: User | null,
		guildFeatures?: Iterable<string> | null,
		messageAuthorType?: 'webhook',
	): void {
		if (content == null) return;
		const ctx = createLimitMatchContext({user, guildFeatures});
		const evaluationContext = guildFeatures ? 'guild' : 'user';
		const resolvedMaxLength = Math.floor(
			resolveLimitSafe(
				this.limitConfigService.getConfigSnapshot(),
				ctx,
				'max_message_length',
				MAX_MESSAGE_LENGTH_NON_PREMIUM,
				evaluationContext,
			),
		);
		const maxLength =
			user?.isBot || messageAuthorType === 'webhook'
				? Math.max(resolvedMaxLength, MAX_MESSAGE_LENGTH_PREMIUM)
				: resolvedMaxLength;
		if (content.length > maxLength) {
			throw InputValidationError.fromCode('content', ValidationErrorCodes.CONTENT_EXCEEDS_MAX_LENGTH, {
				maxLength,
			});
		}
	}

	validateMessageEditable(message: Message): void {
		const editableTypes: ReadonlySet<Message['type']> = new Set([MessageTypes.DEFAULT, MessageTypes.REPLY]);
		if (!editableTypes.has(message.type)) {
			throw new CannotEditSystemMessageError();
		}
	}

	calculateMessageFlags(data: {flags?: number}): number {
		return data.flags ? data.flags & SENDABLE_MESSAGE_FLAGS : 0;
	}

	validateTotalAttachmentSize(
		attachments: Array<{
			size: number | bigint;
		}>,
		user: User,
		guildFeatures?: Iterable<string> | null,
	): void {
		const maxFileSize = resolveAttachmentMaxFileSize(this.limitConfigService.getConfigSnapshot(), {
			user,
			guildFeatures,
		});
		assertAttachmentFileSizesWithinLimit(
			attachments.map(({size}) => size),
			maxFileSize,
		);
	}

	async canDeleteMessage({
		message,
		userId,
		guild,
		hasPermission,
	}: {
		message: Message;
		userId: UserID;
		guild: GuildResponse | null;
		hasPermission: (permission: bigint) => Promise<boolean>;
	}): Promise<boolean> {
		if (!isMessageTypeDeletable(message.type)) {
			return false;
		}
		const isAuthor = message.authorId === userId;
		if (!guild) return isAuthor;
		if (isAuthor) return true;
		return hasPermission(Permissions.MANAGE_MESSAGES);
	}

	private validateVoiceMessageConstraints(
		data: MessageRequest,
		hasContent: boolean,
		hasEmbeds: boolean,
		hasStickers: boolean,
		hasFavoriteMeme: boolean,
		user: User | null,
		guildFeatures: Iterable<string> | null | undefined,
	): void {
		if (hasContent) {
			throw InputValidationError.fromCode('content', ValidationErrorCodes.VOICE_MESSAGES_CANNOT_HAVE_CONTENT);
		}
		if (hasEmbeds) {
			throw InputValidationError.fromCode('embeds', ValidationErrorCodes.VOICE_MESSAGES_CANNOT_HAVE_EMBEDS);
		}
		if (hasFavoriteMeme) {
			throw InputValidationError.fromCode(
				'favorite_meme_id',
				ValidationErrorCodes.VOICE_MESSAGES_CANNOT_HAVE_FAVORITE_MEMES,
			);
		}
		if (hasStickers) {
			throw InputValidationError.fromCode('sticker_ids', ValidationErrorCodes.VOICE_MESSAGES_CANNOT_HAVE_STICKERS);
		}
		const attachments = data.attachments ?? [];
		if (attachments.length !== 1) {
			throw InputValidationError.fromCode('attachments', ValidationErrorCodes.VOICE_MESSAGES_REQUIRE_SINGLE_ATTACHMENT);
		}
		const attachment = attachments[0];
		if (!('waveform' in attachment) || !attachment.waveform) {
			throw InputValidationError.fromCode(
				'attachments.0.waveform',
				ValidationErrorCodes.VOICE_MESSAGES_ATTACHMENT_WAVEFORM_REQUIRED,
			);
		}
		if (!('duration' in attachment) || attachment.duration == null) {
			throw InputValidationError.fromCode(
				'attachments.0.duration',
				ValidationErrorCodes.VOICE_MESSAGES_ATTACHMENT_DURATION_REQUIRED,
			);
		}
		const duration = attachment.duration;
		const ctx = createLimitMatchContext({user, guildFeatures});
		const evaluationContext = guildFeatures ? 'guild' : 'user';
		const maxDuration = Math.floor(
			resolveLimitSafe(
				this.limitConfigService.getConfigSnapshot(),
				ctx,
				'max_voice_message_duration',
				MAX_VOICE_MESSAGE_DURATION,
				evaluationContext,
			),
		);
		if (duration > maxDuration) {
			throw InputValidationError.fromCode(
				'attachments.0.duration',
				ValidationErrorCodes.VOICE_MESSAGES_DURATION_EXCEEDS_LIMIT,
				{maxDuration},
			);
		}
	}
}
