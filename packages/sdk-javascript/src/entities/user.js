// SPDX-License-Identifier: Apache-2.0

import {BaseEntity} from './base.js';
import {Channel} from './channel.js';

/** A user (or bot) account. */
export class User extends BaseEntity {
	get id() {
		return this.raw.id;
	}

	get username() {
		return this.raw.username;
	}

	get bot() {
		return this.raw.bot === true;
	}

	/** The mention string for this user. */
	get mention() {
		return `<@${this.id}>`;
	}

	toString() {
		return this.mention;
	}

	/** Open (or fetch) the DM channel with this user. */
	async createDM() {
		const channel = await this.client.rest.users.createDM({recipient_id: this.id});
		const wrapped = new Channel(this.client, channel);
		this.client.cache.channels.set(wrapped.id, wrapped);
		return wrapped;
	}

	/** Send a DM to this user. */
	async send(options) {
		const channel = await this.createDM();
		return channel.send(options);
	}
}
