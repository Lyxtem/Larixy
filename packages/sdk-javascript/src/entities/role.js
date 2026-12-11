// SPDX-License-Identifier: Apache-2.0

import {PermissionsBitField} from '../builders/permissions.js';
import {BaseEntity} from './base.js';

/** A guild role. The @everyone role has the same id as its guild. */
export class Role extends BaseEntity {
	guildId;

	constructor(client, raw, guildId) {
		super(client, raw);
		this.guildId = guildId;
	}

	get id() {
		return this.raw.id;
	}

	get name() {
		return this.raw.name;
	}

	get permissions() {
		return new PermissionsBitField(this.raw.permissions);
	}

	get color() {
		return this.raw.color;
	}

	get position() {
		return this.raw.position;
	}

	get mentionable() {
		return this.raw.mentionable;
	}

	get mention() {
		return `<@&${this.id}>`;
	}

	toString() {
		return this.mention;
	}
}
