// SPDX-License-Identifier: Apache-2.0

import {componentsToJSON} from '../../builders/components.js';
import {embedToJSON} from '../../builders/embed.js';
import {LarixyAPIError} from '../errors.js';
import {AttachmentUploader} from '../uploads.js';

/** Normalize a message body: builders (embeds, components) become API data. */
export function normalizeMessageBody(body) {
	if (!body || typeof body !== 'object') {
		return body;
	}
	const {embeds, components, ...rest} = body;
	return {
		...rest,
		embeds: embeds?.map(embedToJSON),
		components: componentsToJSON(components),
	};
}

/**
 * Messages, reactions and pins.
 *
 * Send/edit bodies accept `files` (in-memory file inputs) on top of
 * the API body, plus builders anywhere `embeds` or `components` go.
 */
export class MessagesResource {
	#transport;
	#uploader;

	constructor(transport) {
		this.#transport = transport;
		this.#uploader = new AttachmentUploader(transport);
	}

	/**
	 * Send a message. With `files`, the bytes go through the presigned
	 * upload flow first; if the instance has that feature off, the send
	 * falls back to a direct multipart message.
	 */
	async send(channelId, body) {
		const {files, ...rest} = normalizeMessageBody(body);
		if (!files || files.length === 0) {
			return this.#transport.request('POST', `/channels/${channelId}/messages`, {json: rest});
		}
		try {
			const attachments = await this.#uploader.upload(channelId, files);
			return await this.#transport.request('POST', `/channels/${channelId}/messages`, {
				json: {...rest, attachments: [...(rest.attachments ?? []), ...attachments]},
			});
		} catch (error) {
			if (error instanceof LarixyAPIError && error.code === 'FEATURE_TEMPORARILY_DISABLED') {
				return this.#sendMultipart(channelId, rest, files);
			}
			throw error;
		}
	}

	async #sendMultipart(channelId, body, files) {
		const form = new FormData();
		form.set('payload_json', JSON.stringify(body));
		files.forEach((file, index) => {
			const blob = file.data instanceof Blob
				? file.data
				: new Blob([file.data.buffer.slice(file.data.byteOffset, file.data.byteOffset + file.data.byteLength)], {type: file.contentType});
			form.set(`files[${index}]`, blob, file.name);
		});
		return this.#transport.request('POST', `/channels/${channelId}/messages`, {formData: form});
	}

	async get(channelId, messageId) {
		return this.#transport.request('GET', `/channels/${channelId}/messages/${messageId}`);
	}

	async list(channelId, query = {}) {
		return this.#transport.request('GET', `/channels/${channelId}/messages`, {query});
	}

	async edit(channelId, messageId, body) {
		const {files, ...rest} = normalizeMessageBody(body);
		if (!files || files.length === 0) {
			return this.#transport.request('PATCH', `/channels/${channelId}/messages/${messageId}`, {json: rest});
		}
		const attachments = await this.#uploader.upload(channelId, files);
		return this.#transport.request('PATCH', `/channels/${channelId}/messages/${messageId}`, {
			json: {...rest, attachments: [...(rest.attachments ?? []), ...attachments]},
		});
	}

	async delete(channelId, messageId, reason) {
		return this.#transport.request('DELETE', `/channels/${channelId}/messages/${messageId}`, {reason});
	}

	async bulkDelete(channelId, body) {
		return this.#transport.request('POST', `/channels/${channelId}/messages/bulk-delete`, {json: body});
	}

	async crosspost(channelId, messageId) {
		return this.#transport.request('POST', `/channels/${channelId}/messages/${messageId}/crosspost`);
	}

	// --- pins ---

	async pin(channelId, messageId, reason) {
		return this.#transport.request('PUT', `/channels/${channelId}/pins/${messageId}`, {reason});
	}

	async unpin(channelId, messageId, reason) {
		return this.#transport.request('DELETE', `/channels/${channelId}/pins/${messageId}`, {reason});
	}

	async listPinned(channelId) {
		return this.#transport.request('GET', `/channels/${channelId}/messages/pins`);
	}

	// --- reactions ---

	/** Add the bot's own reaction. Emoji: a unicode emoji or `name:id` for custom. */
	async addReaction(channelId, messageId, emoji) {
		return this.#transport.request('PUT', `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`);
	}

	async removeOwnReaction(channelId, messageId, emoji) {
		return this.#transport.request('DELETE', `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`);
	}

	async removeReaction(channelId, messageId, emoji, userId) {
		return this.#transport.request('DELETE', `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/${userId}`);
	}

	async removeAllReactions(channelId, messageId) {
		return this.#transport.request('DELETE', `/channels/${channelId}/messages/${messageId}/reactions`);
	}

	async removeAllReactionsForEmoji(channelId, messageId, emoji) {
		return this.#transport.request('DELETE', `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`);
	}

	async listReactionUsers(channelId, messageId, emoji, query = {}) {
		return this.#transport.request('GET', `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`, {query});
	}
}
