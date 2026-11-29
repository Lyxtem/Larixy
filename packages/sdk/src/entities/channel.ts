// SPDX-License-Identifier: Apache-2.0

import type {ChannelResponse} from '../types/api.generated';
import type {MessageCreatePayload} from '../types/gateway';
import type {Snowflake} from '../types/index';
import {BaseEntity} from './base';
import {Message, normalizeSendOptions, type MessageSendOptions} from './message';

/** A channel of any kind; text operations live here for text-capable ones. */
export class Channel extends BaseEntity<ChannelResponse> {
	get id(): Snowflake {
		return this.raw.id;
	}

	get guildId(): Snowflake | undefined {
		return this.raw.guild_id ?? undefined;
	}

	get name(): string | undefined {
		return this.raw.name ?? undefined;
	}

	/** The raw channel type value, as the API numbers it. */
	get type(): number {
		return this.raw.type;
	}

	get topic(): string | undefined {
		return this.raw.topic ?? undefined;
	}

	get mention(): string {
		return `<#${this.id}>`;
	}

	override toString(): string {
		return this.mention;
	}

	/** Send a message to this channel. */
	async send(options: MessageSendOptions): Promise<Message> {
		const sent = await this.client.rest.messages.send(this.id, normalizeSendOptions(options));
		return new Message(this.client, sent as MessageCreatePayload);
	}

	async fetchMessage(messageId: Snowflake): Promise<Message> {
		const fetched = await this.client.rest.messages.get(this.id, messageId);
		return new Message(this.client, fetched as MessageCreatePayload);
	}

	/** Show the typing indicator (lasts a few seconds). */
	async sendTyping(): Promise<void> {
		await this.client.rest.channels.indicateTyping(this.id);
	}

	async delete(reason?: string): Promise<void> {
		await this.client.rest.channels.delete(this.id, reason);
	}
}
