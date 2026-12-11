// SPDX-License-Identifier: Apache-2.0

import {componentsToJSON} from '../../builders/components.js';
import {embedToJSON} from '../../builders/embed.js';

/** Normalize a message-shaped body: builders become API data. */
function normalizeBody(body) {
	if (!body || typeof body !== 'object') {
		return body;
	}
	const {embeds, components, ...rest} = body;
	return {
		...rest,
		embeds: embeds?.map(embedToJSON),
		components: componentsToJSON(components),
	};
}

/** Webhooks, including executing them with id + token (no bot auth). */
export class WebhooksResource {
	#transport;

	constructor(transport) {
		this.#transport = transport;
	}

	async create(channelId, body, reason) {
		return this.#transport.request('POST', `/channels/${channelId}/webhooks`, {json: body, reason});
	}

	async get(webhookId) {
		return this.#transport.request('GET', `/webhooks/${webhookId}`);
	}

	async update(webhookId, body, reason) {
		return this.#transport.request('PATCH', `/webhooks/${webhookId}`, {json: body, reason});
	}

	async delete(webhookId, reason) {
		return this.#transport.request('DELETE', `/webhooks/${webhookId}`, {reason});
	}

	async listForChannel(channelId) {
		return this.#transport.request('GET', `/channels/${channelId}/webhooks`);
	}

	/** Post a message through a webhook. The token is the credential; no bot auth is sent. */
	async execute(webhookId, token, body, query = {}) {
		return this.#transport.request('POST', `/webhooks/${webhookId}/${token}`, {json: normalizeBody(body), query, auth: false});
	}

	async getMessage(webhookId, token, messageId) {
		return this.#transport.request('GET', `/webhooks/${webhookId}/${token}/messages/${messageId}`, {auth: false});
	}

	async editMessage(webhookId, token, messageId, body) {
		return this.#transport.request('PATCH', `/webhooks/${webhookId}/${token}/messages/${messageId}`, {json: normalizeBody(body), auth: false});
	}

	async deleteMessage(webhookId, token, messageId) {
		return this.#transport.request('DELETE', `/webhooks/${webhookId}/${token}/messages/${messageId}`, {auth: false});
	}
}
