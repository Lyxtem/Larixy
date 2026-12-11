// SPDX-License-Identifier: Apache-2.0

/** Channels, their permission overwrites, and threads. */
export class ChannelsResource {
	#transport;

	constructor(transport) {
		this.#transport = transport;
	}

	async get(channelId) {
		return this.#transport.request('GET', `/channels/${channelId}`);
	}

	async update(channelId, body, reason) {
		return this.#transport.request('PATCH', `/channels/${channelId}`, {json: body, reason});
	}

	async delete(channelId, reason) {
		return this.#transport.request('DELETE', `/channels/${channelId}`, {reason});
	}

	async updatePositions(guildId, body, reason) {
		return this.#transport.request('PATCH', `/guilds/${guildId}/channels`, {json: body, reason});
	}

	async setPermissionOverwrite(channelId, overwriteId, body, reason) {
		return this.#transport.request('PUT', `/channels/${channelId}/permissions/${overwriteId}`, {json: body, reason});
	}

	async deletePermissionOverwrite(channelId, overwriteId, reason) {
		return this.#transport.request('DELETE', `/channels/${channelId}/permissions/${overwriteId}`, {reason});
	}

	/** Show the typing indicator in a channel (lasts a few seconds). */
	async indicateTyping(channelId) {
		return this.#transport.request('POST', `/channels/${channelId}/typing`);
	}

	// --- threads ---

	async startThread(channelId, body, reason) {
		return this.#transport.request('POST', `/channels/${channelId}/threads`, {json: body, reason});
	}

	async startThreadFromMessage(channelId, messageId, body, reason) {
		return this.#transport.request('POST', `/channels/${channelId}/messages/${messageId}/threads`, {json: body, reason});
	}

	async joinThread(channelId) {
		return this.#transport.request('PUT', `/channels/${channelId}/thread-members/@me`);
	}

	async leaveThread(channelId) {
		return this.#transport.request('DELETE', `/channels/${channelId}/thread-members/@me`);
	}

	async addThreadMember(channelId, userId) {
		return this.#transport.request('PUT', `/channels/${channelId}/thread-members/${userId}`);
	}

	async removeThreadMember(channelId, userId) {
		return this.#transport.request('DELETE', `/channels/${channelId}/thread-members/${userId}`);
	}

	async getThreadMember(channelId, userId) {
		return this.#transport.request('GET', `/channels/${channelId}/thread-members/${userId}`);
	}

	async listThreadMembers(channelId) {
		return this.#transport.request('GET', `/channels/${channelId}/thread-members`);
	}

	async listGuildActiveThreads(guildId) {
		return this.#transport.request('GET', `/guilds/${guildId}/threads/active`);
	}

	async listPublicArchivedThreads(channelId) {
		return this.#transport.request('GET', `/channels/${channelId}/threads/archived/public`);
	}

	async listPrivateArchivedThreads(channelId) {
		return this.#transport.request('GET', `/channels/${channelId}/threads/archived/private`);
	}

	async listJoinedPrivateArchivedThreads(channelId) {
		return this.#transport.request('GET', `/channels/${channelId}/users/@me/threads/archived/private`);
	}
}
