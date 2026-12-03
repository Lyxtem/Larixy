// SPDX-License-Identifier: Apache-2.0

import {componentToJSON, type ComponentResolvable} from '../builders/components';
import {embedToJSON, type EmbedBuilder} from '../builders/embed';
import type {RichEmbedRequest} from '../types/api.generated';
import type {MessageComponentTopLevel} from '../types/components';
import type {MessageCreatePayload} from '../types/gateway';
import type {Snowflake} from '../types/index';
import type {EditMessageBody, SendMessageBody} from '../rest/resources/messages';
import {BaseEntity} from './base';
import {User} from './user';

/** What a send/reply accepts: a string, or a body with builders allowed as embeds and components. */
export type MessageSendOptions =
	| string
	| (Omit<SendMessageBody, 'embeds' | 'components'> & {
			embeds?: Array<RichEmbedRequest | EmbedBuilder>;
			components?: ComponentResolvable[];
	  });

/** What an edit accepts. */
export type MessageEditOptions =
	| string
	| (Omit<EditMessageBody, 'embeds' | 'components'> & {
			embeds?: Array<RichEmbedRequest | EmbedBuilder>;
			components?: ComponentResolvable[];
	  });

export function normalizeSendOptions(options: MessageSendOptions): SendMessageBody {
	if (typeof options === 'string') {
		return {content: options};
	}
	const {embeds, components, ...rest} = options;
	return {...rest, embeds: embeds?.map(embedToJSON), components: components?.map(componentToJSON)};
}

export function normalizeEditOptions(options: MessageEditOptions): EditMessageBody {
	if (typeof options === 'string') {
		return {content: options};
	}
	const {embeds, components, ...rest} = options;
	return {...rest, embeds: embeds?.map(embedToJSON), components: components?.map(componentToJSON)};
}

/** A message in a channel. */
export class Message extends BaseEntity<MessageCreatePayload> {
	get id(): Snowflake {
		return this.raw.id;
	}

	get channelId(): Snowflake {
		return this.raw.channel_id;
	}

	get guildId(): Snowflake | undefined {
		return this.raw.guild_id ?? undefined;
	}

	get content(): string {
		return typeof this.raw.content === 'string' ? this.raw.content : '';
	}

	get authorId(): Snowflake | undefined {
		return this.raw.author?.id;
	}

	/** The message author, wrapped (and cached) when the payload carries it. */
	get author(): User | null {
		if (!this.raw.author) {
			return null;
		}
		const user = new User(this.client, this.raw.author);
		this.client.cache.users.set(user.id, user);
		return user;
	}

	get embeds(): RichEmbedRequest[] {
		return (this.raw.embeds ?? []) as RichEmbedRequest[];
	}

	/** The message's component tree (buttons, selects, layout), when it carries components. */
	get components(): MessageComponentTopLevel[] {
		return this.raw.components ?? [];
	}

	get createdAt(): Date {
		return new Date(this.raw.timestamp);
	}

	get editedAt(): Date | null {
		return this.raw.edited_timestamp ? new Date(this.raw.edited_timestamp) : null;
	}

	get url(): string {
		return this.guildId
			? `https://larixy.xyz/channels/${this.guildId}/${this.channelId}/${this.id}`
			: `https://larixy.xyz/channels/@me/${this.channelId}/${this.id}`;
	}

	/** Reply to this message in its channel. */
	async reply(options: MessageSendOptions): Promise<Message> {
		const body = normalizeSendOptions(options);
		const sent = await this.client.rest.messages.send(this.channelId, {
			...body,
			message_reference: {message_id: this.id, channel_id: this.channelId, guild_id: this.guildId},
		});
		return new Message(this.client, sent as MessageCreatePayload);
	}

	async edit(options: MessageEditOptions): Promise<Message> {
		const edited = await this.client.rest.messages.edit(this.channelId, this.id, normalizeEditOptions(options));
		return new Message(this.client, edited as MessageCreatePayload);
	}

	async delete(reason?: string): Promise<void> {
		await this.client.rest.messages.delete(this.channelId, this.id, reason);
	}

	/** Add the bot's reaction. Emoji: a unicode emoji or `name:id` for custom. */
	async react(emoji: string): Promise<void> {
		await this.client.rest.messages.addReaction(this.channelId, this.id, emoji);
	}

	async unreact(emoji: string): Promise<void> {
		await this.client.rest.messages.removeOwnReaction(this.channelId, this.id, emoji);
	}

	async pin(reason?: string): Promise<void> {
		await this.client.rest.messages.pin(this.channelId, this.id, reason);
	}

	async unpin(reason?: string): Promise<void> {
		await this.client.rest.messages.unpin(this.channelId, this.id, reason);
	}

	async crosspost(): Promise<Message> {
		const posted = await this.client.rest.messages.crosspost(this.channelId, this.id);
		return new Message(this.client, posted as MessageCreatePayload);
	}
}
