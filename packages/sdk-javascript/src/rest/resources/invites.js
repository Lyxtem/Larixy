// SPDX-License-Identifier: Apache-2.0

/** Invites. */
export class InvitesResource {
	#transport;

	constructor(transport) {
		this.#transport = transport;
	}

	async get(code) {
		return this.#transport.request('GET', `/invites/${code}`);
	}

	async delete(code, reason) {
		return this.#transport.request('DELETE', `/invites/${code}`, {reason});
	}

	async accept(code) {
		return this.#transport.request('POST', `/invites/${code}`);
	}

	async createForChannel(channelId, body = {}, reason) {
		return this.#transport.request('POST', `/channels/${channelId}/invites`, {json: body, reason});
	}

	async listForChannel(channelId) {
		return this.#transport.request('GET', `/channels/${channelId}/invites`);
	}
}
