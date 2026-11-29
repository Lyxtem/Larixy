// SPDX-License-Identifier: Apache-2.0

import {PermissionsBitField} from '../builders/permissions';
import type {GuildRoleResponse} from '../types/api.generated';
import type {Snowflake} from '../types/index';
import {BaseEntity} from './base';

/** A guild role. The @everyone role has the same id as its guild. */
export class Role extends BaseEntity<GuildRoleResponse> {
	readonly guildId: Snowflake;

	constructor(client: Role['client'], raw: GuildRoleResponse, guildId: Snowflake) {
		super(client, raw);
		this.guildId = guildId;
	}

	get id(): Snowflake {
		return this.raw.id;
	}

	get name(): string {
		return this.raw.name;
	}

	get permissions(): PermissionsBitField {
		return new PermissionsBitField(this.raw.permissions);
	}

	get color(): number {
		return this.raw.color;
	}

	get position(): number {
		return this.raw.position;
	}

	get mentionable(): boolean {
		return this.raw.mentionable;
	}

	get mention(): string {
		return `<@&${this.id}>`;
	}

	override toString(): string {
		return this.mention;
	}
}
