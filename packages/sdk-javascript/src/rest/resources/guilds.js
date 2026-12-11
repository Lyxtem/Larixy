// SPDX-License-Identifier: Apache-2.0

/** Guilds and everything scoped to them: members, bans, roles, emojis, stickers. */
export class GuildsResource {
	#transport;

	constructor(transport) {
		this.#transport = transport;
	}

	async get(guildId) {
		return this.#transport.request('GET', `/guilds/${guildId}`);
	}

	/** Guilds the bot account belongs to. */
	async listMine() {
		return this.#transport.request('GET', '/users/@me/guilds');
	}

	async create(body) {
		return this.#transport.request('POST', '/guilds', {json: body});
	}

	async update(guildId, body, reason) {
		return this.#transport.request('PATCH', `/guilds/${guildId}`, {json: body, reason});
	}

	async delete(guildId, body) {
		return this.#transport.request('POST', `/guilds/${guildId}/delete`, {json: body});
	}

	async leave(guildId) {
		return this.#transport.request('DELETE', `/users/@me/guilds/${guildId}`);
	}

	// --- channels (creation and listing; the rest lives in ChannelsResource) ---

	async listChannels(guildId) {
		return this.#transport.request('GET', `/guilds/${guildId}/channels`);
	}

	async createChannel(guildId, body, reason) {
		return this.#transport.request('POST', `/guilds/${guildId}/channels`, {json: body, reason});
	}

	// --- members ---

	async getMember(guildId, userId) {
		return this.#transport.request('GET', `/guilds/${guildId}/members/${userId}`);
	}

	async listMembers(guildId, query = {}) {
		return this.#transport.request('GET', `/guilds/${guildId}/members`, {query});
	}

	async searchMembers(guildId, body) {
		return this.#transport.request('POST', `/guilds/${guildId}/members-search`, {json: body});
	}

	async updateMember(guildId, userId, body, reason) {
		return this.#transport.request('PATCH', `/guilds/${guildId}/members/${userId}`, {json: body, reason});
	}

	async updateCurrentMember(guildId, body) {
		return this.#transport.request('PATCH', `/guilds/${guildId}/members/@me`, {json: body});
	}

	/** Kick a member from the guild. */
	async kick(guildId, userId, reason) {
		return this.#transport.request('DELETE', `/guilds/${guildId}/members/${userId}`, {reason});
	}

	async addMemberRole(guildId, userId, roleId, reason) {
		return this.#transport.request('PUT', `/guilds/${guildId}/members/${userId}/roles/${roleId}`, {reason});
	}

	async removeMemberRole(guildId, userId, roleId, reason) {
		return this.#transport.request('DELETE', `/guilds/${guildId}/members/${userId}/roles/${roleId}`, {reason});
	}

	// --- bans ---

	async listBans(guildId) {
		return this.#transport.request('GET', `/guilds/${guildId}/bans`);
	}

	async getBan(guildId, userId) {
		return this.#transport.request('GET', `/guilds/${guildId}/bans/${userId}`);
	}

	async ban(guildId, userId, body = {}, reason) {
		return this.#transport.request('PUT', `/guilds/${guildId}/bans/${userId}`, {json: body, reason});
	}

	async unban(guildId, userId, reason) {
		return this.#transport.request('DELETE', `/guilds/${guildId}/bans/${userId}`, {reason});
	}

	// --- roles ---

	async listRoles(guildId) {
		return this.#transport.request('GET', `/guilds/${guildId}/roles`);
	}

	async createRole(guildId, body, reason) {
		return this.#transport.request('POST', `/guilds/${guildId}/roles`, {json: body, reason});
	}

	async updateRole(guildId, roleId, body, reason) {
		return this.#transport.request('PATCH', `/guilds/${guildId}/roles/${roleId}`, {json: body, reason});
	}

	async deleteRole(guildId, roleId, reason) {
		return this.#transport.request('DELETE', `/guilds/${guildId}/roles/${roleId}`, {reason});
	}

	async updateRolePositions(guildId, body, reason) {
		return this.#transport.request('PATCH', `/guilds/${guildId}/roles`, {json: body, reason});
	}

	// --- emojis and stickers ---

	async listEmojis(guildId) {
		return this.#transport.request('GET', `/guilds/${guildId}/emojis`);
	}

	async createEmoji(guildId, body, reason) {
		return this.#transport.request('POST', `/guilds/${guildId}/emojis`, {json: body, reason});
	}

	async updateEmoji(guildId, emojiId, body, reason) {
		return this.#transport.request('PATCH', `/guilds/${guildId}/emojis/${emojiId}`, {json: body, reason});
	}

	async deleteEmoji(guildId, emojiId, reason) {
		return this.#transport.request('DELETE', `/guilds/${guildId}/emojis/${emojiId}`, {reason});
	}

	async listStickers(guildId) {
		return this.#transport.request('GET', `/guilds/${guildId}/stickers`);
	}

	async createSticker(guildId, body, reason) {
		return this.#transport.request('POST', `/guilds/${guildId}/stickers`, {json: body, reason});
	}

	async updateSticker(guildId, stickerId, body, reason) {
		return this.#transport.request('PATCH', `/guilds/${guildId}/stickers/${stickerId}`, {json: body, reason});
	}

	async deleteSticker(guildId, stickerId, reason) {
		return this.#transport.request('DELETE', `/guilds/${guildId}/stickers/${stickerId}`, {reason});
	}

	// --- invites, webhooks, audit log, vanity ---

	async listInvites(guildId) {
		return this.#transport.request('GET', `/guilds/${guildId}/invites`);
	}

	async listWebhooks(guildId) {
		return this.#transport.request('GET', `/guilds/${guildId}/webhooks`);
	}

	async listAuditLogs(guildId, query = {}) {
		return this.#transport.request('GET', `/guilds/${guildId}/audit-logs`, {query});
	}

	async getVanityUrl(guildId) {
		return this.#transport.request('GET', `/guilds/${guildId}/vanity-url`);
	}

	async updateVanityUrl(guildId, body) {
		return this.#transport.request('PATCH', `/guilds/${guildId}/vanity-url`, {json: body});
	}
}
