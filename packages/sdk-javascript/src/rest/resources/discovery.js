// SPDX-License-Identifier: Apache-2.0

/** Server discovery: browse it, and manage a guild's application. */
export class DiscoveryResource {
	#transport;

	constructor(transport) {
		this.#transport = transport;
	}

	async searchGuilds(query = {}) {
		return this.#transport.request('GET', '/discovery/guilds', {query});
	}

	async listCategories() {
		return this.#transport.request('GET', '/discovery/categories');
	}

	async getStatus(guildId) {
		return this.#transport.request('GET', `/guilds/${guildId}/discovery`);
	}

	async apply(guildId, body) {
		return this.#transport.request('POST', `/guilds/${guildId}/discovery`, {json: body});
	}

	async editApplication(guildId, body) {
		return this.#transport.request('PATCH', `/guilds/${guildId}/discovery`, {json: body});
	}

	async withdrawApplication(guildId) {
		return this.#transport.request('DELETE', `/guilds/${guildId}/discovery`);
	}
}
