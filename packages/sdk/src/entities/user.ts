// SPDX-License-Identifier: Apache-2.0

import type {UserPartialResponse, UserPrivateResponse} from '../types/api.generated';
import type {Snowflake} from '../types/index';
import {BaseEntity} from './base';
import {Channel} from './channel';
import type {Message, MessageSendOptions} from './message';

export type UserRaw = UserPartialResponse | UserPrivateResponse;

/** A user (or bot) account. */
export class User extends BaseEntity<UserRaw> {
	get id(): Snowflake {
		return this.raw.id;
	}

	get username(): string {
		return this.raw.username;
	}

	get bot(): boolean {
		return 'bot' in this.raw && this.raw.bot === true;
	}

	/** The mention string for this user. */
	get mention(): string {
		return `<@${this.id}>`;
	}

	override toString(): string {
		return this.mention;
	}

	/** Open (or fetch) the DM channel with this user. */
	async createDM(): Promise<Channel> {
		const channel = await this.client.rest.users.createDM({recipient_id: this.id});
		const wrapped = new Channel(this.client, channel);
		this.client.cache.channels.set(wrapped.id, wrapped);
		return wrapped;
	}

	/** Send a DM to this user. */
	async send(options: MessageSendOptions): Promise<Message> {
		const channel = await this.createDM();
		return channel.send(options);
	}
}
