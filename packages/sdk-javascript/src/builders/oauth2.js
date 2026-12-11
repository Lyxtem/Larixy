// SPDX-License-Identifier: Apache-2.0

import {PermissionsBitField} from './permissions.js';

/**
 * The bot invite URL: the instance's OAuth2 authorize page with the
 * bot scope, as the developer docs describe. Share it and server
 * admins can add the bot with the permissions you request.
 *
 * @param {object} options
 * @param {string} options.clientId The application's client id.
 * @param {*} [options.permissions] Permissions the bot asks for; serialized as the decimal mask.
 * @param {string} [options.guildId] Pre-select a guild in the authorize page.
 * @param {boolean} [options.disableGuildSelect] Ask the user not to change the preselected guild.
 * @param {string[]} [options.scopes] OAuth2 scopes. Default: just `bot`.
 * @param {string} [options.origin] Instance origin. Default https://larixy.xyz.
 * @returns {string}
 */
export function inviteUrl(options) {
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
