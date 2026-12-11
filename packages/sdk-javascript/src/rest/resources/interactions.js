// SPDX-License-Identifier: Apache-2.0

import {normalizeMessageBody} from './messages.js';

/**
 * Interaction responses (Components V2).
 *
 * The interaction token is the credential for every route here — no
 * bot Authorization header is sent. An interaction takes exactly one
 * initial response (the callback); afterwards the original response
 * can be edited and followup messages sent while the token lives
 * (15 minutes).
 *
 * Callback body types: 4 = new message, 5 = deferred message,
 * 6 = deferred update, 7 = update the source message, 9 = open a
 * modal. Message data accepts the same bodies as a channel send,
 * builders included; `flags: 64` makes a response ephemeral.
 */
export class InteractionsResource {
	#transport;

	constructor(transport) {
		this.#transport = transport;
	}

	/** The one initial response to an interaction. */
	async callback(interactionId, token, body) {
		const data = body?.data
			? {...body, data: body.type === 9 ? normalizeModalData(body.data) : normalizeMessageBody(body.data)}
			: body;
		return this.#transport.request('POST', `/interactions/${interactionId}/${token}/callback`, {json: data, auth: false});
	}

	/** Edit the original response (after a type 4/5 callback). */
	async editOriginal(interactionId, token, body) {
		return this.#transport.request('PATCH', `/interactions/${interactionId}/${token}/messages/@original`, {
			json: normalizeMessageBody(body),
			auth: false,
		});
	}

	/** Send an additional message tied to the interaction. */
	async followUp(interactionId, token, body) {
		return this.#transport.request('POST', `/interactions/${interactionId}/${token}/followups`, {
			json: normalizeMessageBody(body),
			auth: false,
		});
	}
}

function normalizeModalData(data) {
	// A modal body is the modal itself ({custom_id, title, components});
	// builders become API data, raw objects pass through. A bare
	// TextInputBuilder in the components array is wrapped in its own
	// action row, which is the only layout a modal accepts.
	if (!data || typeof data !== 'object') {
		return data;
	}
	if (typeof data.toJSON === 'function') {
		return data.toJSON();
	}
	const {components, ...rest} = data;
	if (!components) {
		return data;
	}
	return {
		...rest,
		components: components.map((component) => {
			if (component && typeof component.toActionRowJSON === 'function') {
				return component.toActionRowJSON();
			}
			if (component && typeof component.toJSON === 'function') {
				return component.toJSON();
			}
			return component;
		}),
	};
}
