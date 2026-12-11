// SPDX-License-Identifier: Apache-2.0

import {BaseEntity} from './base.js';
import {Message, normalizeSendOptions} from './message.js';

/** A channel of any kind; text operations live here for text-capable ones. */
export class Channel extends BaseEntity {
	get id() {
		return this.raw.id;
	}

	get guildId() {
		return this.raw.guild_id ?? undefined;
	}

	get name() {
		return this.raw.name ?? undefined;
	}

	/** The raw channel type value, as the API numbers it. */
	get type() {
		return this.raw.type;
	}

	get topic() {
		return this.raw.topic ?? undefined;
	}

	get mention() {
		return `<#${this.id}>`;
	}

	toString() {
		return this.mention;
	}

	/** Send a message to this channel. Accepts a string or a body (components included). */
	async send(options) {
		const sent = await this.client.rest.messages.send(this.id, normalizeSendOptions(options));
		return new Message(this.client, sent);
	}

	async fetchMessage(messageId) {
		const fetched = await this.client.rest.messages.get(this.id, messageId);
		return new Message(this.client, fetched);
	}

	/** Show the typing indicator (lasts a few seconds). */
	async sendTyping() {
		await this.client.rest.channels.indicateTyping(this.id);
	}

	async delete(reason) {
		await this.client.rest.channels.delete(this.id, reason);
	}
}
