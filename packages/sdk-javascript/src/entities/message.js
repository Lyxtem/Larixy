// SPDX-License-Identifier: Apache-2.0

import {componentsToJSON} from '../builders/components.js';
import {embedToJSON} from '../builders/embed.js';
import {BaseEntity} from './base.js';
import {User} from './user.js';

/**
 * What a send/reply accepts: a string, or a body object. Builders are
 * allowed anywhere `embeds` or `components` go; `files` carries
 * in-memory attachments (see the REST messages resource).
 */
export function normalizeSendOptions(options) {
	if (typeof options === 'string') {
		return {content: options};
	}
	const {embeds, components, ...rest} = options;
	return {...rest, embeds: embeds?.map(embedToJSON), components: componentsToJSON(components)};
}

/** What an edit accepts. */
export function normalizeEditOptions(options) {
	return normalizeSendOptions(options);
}

/** A message in a channel. */
export class Message extends BaseEntity {
	get id() {
		return this.raw.id;
	}

	get channelId() {
		return this.raw.channel_id;
	}

	get guildId() {
		return this.raw.guild_id ?? undefined;
	}

	get content() {
		return typeof this.raw.content === 'string' ? this.raw.content : '';
	}

	/** The component tree the message carries (Components V2), raw API objects. */
	get components() {
		return this.raw.components ?? [];
	}

	get authorId() {
		return this.raw.author?.id;
	}

	/** The message author, wrapped (and cached) when the payload carries it. */
	get author() {
		if (!this.raw.author) {
			return null;
		}
		const user = new User(this.client, this.raw.author);
		this.client.cache.users.set(user.id, user);
		return user;
	}

	get embeds() {
		return this.raw.embeds ?? [];
	}

	get createdAt() {
		return new Date(this.raw.timestamp);
	}

	get editedAt() {
		return this.raw.edited_timestamp ? new Date(this.raw.edited_timestamp) : null;
	}

	get url() {
		return this.guildId
			? `https://larixy.xyz/channels/${this.guildId}/${this.channelId}/${this.id}`
			: `https://larixy.xyz/channels/@me/${this.channelId}/${this.id}`;
	}

	/** Reply to this message in its channel. */
	async reply(options) {
		const body = normalizeSendOptions(options);
		const sent = await this.client.rest.messages.send(this.channelId, {
			...body,
			message_reference: {message_id: this.id, channel_id: this.channelId, guild_id: this.guildId},
		});
		return new Message(this.client, sent);
	}

	async edit(options) {
		const edited = await this.client.rest.messages.edit(this.channelId, this.id, normalizeEditOptions(options));
		return new Message(this.client, edited);
	}

	async delete(reason) {
		await this.client.rest.messages.delete(this.channelId, this.id, reason);
	}

	/** Add the bot's reaction. Emoji: a unicode emoji or `name:id` for custom. */
	async react(emoji) {
		await this.client.rest.messages.addReaction(this.channelId, this.id, emoji);
	}

	async unreact(emoji) {
		await this.client.rest.messages.removeOwnReaction(this.channelId, this.id, emoji);
	}

	async pin(reason) {
		await this.client.rest.messages.pin(this.channelId, this.id, reason);
	}

	async unpin(reason) {
		await this.client.rest.messages.unpin(this.channelId, this.id, reason);
	}

	async crosspost() {
		const posted = await this.client.rest.messages.crosspost(this.channelId, this.id);
		return new Message(this.client, posted);
	}
}
