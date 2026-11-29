// SPDX-License-Identifier: Apache-2.0

import type {Snowflake} from '../types/index';
import {PermissionsBitField, type PermissionResolvable} from './permissions';

export interface InviteUrlOptions {
	/** The application's client id (from the developer portal / profile). */
	clientId: Snowflake;
	/** Permissions the bot asks for; serialized as the decimal mask. */
	permissions?: PermissionResolvable;
	/** Pre-select a guild in the authorize page. */
	guildId?: Snowflake;
	/** Ask the user not to change the preselected guild. */
	disableGuildSelect?: boolean;
	/** OAuth2 scopes. Default: just `bot`. */
	scopes?: string[];
	/** Instance origin. Default https://larixy.xyz. */
	origin?: string;
}

/**
 * The bot invite URL: the instance's OAuth2 authorize page with the
 * bot scope, as the developer docs describe. Share it and server
 * admins can add the bot with the permissions you request.
 */
export function inviteUrl(options: InviteUrlOptions): string {
	const origin = (options.origin ?? 'https://larixy.xyz').replace(/\/+$/, '');
	const url = new URL(`${origin}/oauth2/authorize`);
	url.searchParams.set('client_id', options.clientId);
	url.searchParams.set('scope', (options.scopes ?? ['bot']).join(' '));
	if (options.permissions !== undefined) {
		url.searchParams.set('permissions', new PermissionsBitField(options.permissions).serialize());
	}
	if (options.guildId) {
		url.searchParams.set('guild_id', options.guildId);
	}
	if (options.disableGuildSelect) {
		url.searchParams.set('disable_guild_select', 'true');
	}
	return url.toString();
}
