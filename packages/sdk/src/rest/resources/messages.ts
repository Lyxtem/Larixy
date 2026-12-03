// SPDX-License-Identifier: Apache-2.0

import type {MessageComponentTopLevel} from '../../types/components';
import type {Snowflake} from '../../types/index';
import type {
	AddReactionResponse,
	BulkDeleteMessagesRequest,
	BulkDeleteMessagesResponse,
	CrosspostMessageResponse,
	DeleteMessageResponse,
	EditMessageRequest,
	EditMessageResponse,
	GetMessageResponse,
	ListMessagesQueryParams,
	ListMessagesResponse,
	ListPinnedMessagesResponse,
	ListReactionUsersQueryParams,
	ListReactionUsersResponse,
	PinMessageResponse,
	RemoveAllReactionsForEmojiResponse,
	RemoveAllReactionsResponse,
	RemoveOwnReactionResponse,
	RemoveReactionResponse,
	SendMessageRequest,
	SendMessageResponse,
	UnpinMessageResponse,
} from '../../types/operations.generated';
import {LarixyAPIError} from '../errors';
import type {RestTransport} from '../transport';
import type {FileInput} from '../uploads';
import {AttachmentUploader} from '../uploads';

/**
 * A message body that may carry in-memory files to attach. The
 * `components` field is declared by hand: the generated request type
 * predates message components, but the API accepts the field.
 */
export type SendMessageBody = SendMessageRequest & {files?: FileInput[]; components?: MessageComponentTopLevel[]};

/** An edit body that may carry in-memory files to attach. */
export type EditMessageBody = EditMessageRequest & {files?: FileInput[]; components?: MessageComponentTopLevel[]};

/** Messages, reactions and pins. */
export class MessagesResource {
	private readonly uploader: AttachmentUploader;

	constructor(private readonly transport: RestTransport) {
		this.uploader = new AttachmentUploader(transport);
	}

	/**
	 * Send a message. With `files`, the bytes go through the presigned
	 * upload flow first; if the instance has that feature off, the send
	 * falls back to a direct multipart message.
	 */
	async send(channelId: Snowflake, body: SendMessageBody): Promise<SendMessageResponse> {
		const {files, ...rest} = body;
		if (!files || files.length === 0) {
			return this.transport.request('POST', `/channels/${channelId}/messages`, {json: rest});
		}
		try {
			const attachments = await this.uploader.upload(channelId, files);
			return await this.transport.request('POST', `/channels/${channelId}/messages`, {
				json: {...rest, attachments: [...(rest.attachments ?? []), ...attachments]},
			});
		} catch (error) {
			if (error instanceof LarixyAPIError && error.code === 'FEATURE_TEMPORARILY_DISABLED') {
				return this.sendMultipart(channelId, rest, files);
			}
			throw error;
		}
	}

	private async sendMultipart(
		channelId: Snowflake,
		body: SendMessageRequest,
		files: FileInput[],
	): Promise<SendMessageResponse> {
		const form = new FormData();
		form.set('payload_json', JSON.stringify(body));
		files.forEach((file, index) => {
			const blob =
				file.data instanceof Blob
					? file.data
					: new Blob([file.data.buffer.slice(file.data.byteOffset, file.data.byteOffset + file.data.byteLength) as ArrayBuffer], {
							type: file.contentType,
						});
			form.set(`files[${index}]`, blob, file.name);
		});
		return this.transport.request('POST', `/channels/${channelId}/messages`, {formData: form});
	}

	async get(channelId: Snowflake, messageId: Snowflake): Promise<GetMessageResponse> {
		return this.transport.request('GET', `/channels/${channelId}/messages/${messageId}`);
	}

	async list(channelId: Snowflake, query: ListMessagesQueryParams = {}): Promise<ListMessagesResponse> {
		return this.transport.request('GET', `/channels/${channelId}/messages`, {query});
	}

	async edit(channelId: Snowflake, messageId: Snowflake, body: EditMessageBody): Promise<EditMessageResponse> {
		const {files, ...rest} = body;
		if (!files || files.length === 0) {
			return this.transport.request('PATCH', `/channels/${channelId}/messages/${messageId}`, {json: rest});
		}
		const attachments = await this.uploader.upload(channelId, files);
		return this.transport.request('PATCH', `/channels/${channelId}/messages/${messageId}`, {
			json: {...rest, attachments: [...(rest.attachments ?? []), ...attachments]},
		});
	}

	async delete(channelId: Snowflake, messageId: Snowflake, reason?: string): Promise<DeleteMessageResponse> {
		return this.transport.request('DELETE', `/channels/${channelId}/messages/${messageId}`, {reason});
	}

	async bulkDelete(channelId: Snowflake, body: BulkDeleteMessagesRequest): Promise<BulkDeleteMessagesResponse> {
		return this.transport.request('POST', `/channels/${channelId}/messages/bulk-delete`, {json: body});
	}

	async crosspost(channelId: Snowflake, messageId: Snowflake): Promise<CrosspostMessageResponse> {
		return this.transport.request('POST', `/channels/${channelId}/messages/${messageId}/crosspost`);
	}

	// --- pins ---

	async pin(channelId: Snowflake, messageId: Snowflake, reason?: string): Promise<PinMessageResponse> {
		return this.transport.request('PUT', `/channels/${channelId}/pins/${messageId}`, {reason});
	}

	async unpin(channelId: Snowflake, messageId: Snowflake, reason?: string): Promise<UnpinMessageResponse> {
		return this.transport.request('DELETE', `/channels/${channelId}/pins/${messageId}`, {reason});
	}

	async listPinned(channelId: Snowflake): Promise<ListPinnedMessagesResponse> {
		return this.transport.request('GET', `/channels/${channelId}/messages/pins`);
	}

	// --- reactions ---

	/** Add the bot's own reaction. Emoji: a unicode emoji or `name:id` for custom. */
	async addReaction(channelId: Snowflake, messageId: Snowflake, emoji: string): Promise<AddReactionResponse> {
		return this.transport.request('PUT', `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`);
	}

	async removeOwnReaction(channelId: Snowflake, messageId: Snowflake, emoji: string): Promise<RemoveOwnReactionResponse> {
		return this.transport.request('DELETE', `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`);
	}

	async removeReaction(
		channelId: Snowflake,
		messageId: Snowflake,
		emoji: string,
		userId: Snowflake,
	): Promise<RemoveReactionResponse> {
		return this.transport.request('DELETE', `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/${userId}`);
	}

	async removeAllReactions(channelId: Snowflake, messageId: Snowflake): Promise<RemoveAllReactionsResponse> {
		return this.transport.request('DELETE', `/channels/${channelId}/messages/${messageId}/reactions`);
	}

	async removeAllReactionsForEmoji(
		channelId: Snowflake,
		messageId: Snowflake,
		emoji: string,
	): Promise<RemoveAllReactionsForEmojiResponse> {
		return this.transport.request('DELETE', `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`);
	}

	async listReactionUsers(
		channelId: Snowflake,
		messageId: Snowflake,
		emoji: string,
		query: ListReactionUsersQueryParams = {},
	): Promise<ListReactionUsersResponse> {
		return this.transport.request('GET', `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`, {query});
	}
}
