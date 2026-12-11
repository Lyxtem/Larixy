// SPDX-License-Identifier: Apache-2.0

/** Users and the bot account's own surface. */
export class UsersResource {
	#transport;

	constructor(transport) {
		this.#transport = transport;
	}

	/** The bot's own user object. */
	async getCurrentUser() {
		return this.#transport.request('GET', '/users/@me');
	}

	async getUser(userId) {
		return this.#transport.request('GET', `/users/${userId}`);
	}

	async getUserProfile(userId) {
		return this.#transport.request('GET', `/users/${userId}/profile`);
	}

	async updateCurrentUser(body) {
		return this.#transport.request('PATCH', '/users/@me', {json: body});
	}

	/** Open (or fetch) the DM channel with a user. Body: {recipient_id}. */
	async createDM(body) {
		return this.#transport.request('POST', '/users/@me/channels', {json: body});
	}

	async listDMs() {
		return this.#transport.request('GET', '/users/@me/channels');
	}

	/** Applications owned by the bot account (its developer apps). */
	async listApplications() {
		return this.#transport.request('GET', '/applications/@me');
	}
}
