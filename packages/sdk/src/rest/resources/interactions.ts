// SPDX-License-Identifier: Apache-2.0

import type {MessageResponseSchema, RichEmbedRequest} from '../../types/api.generated';
import type {MessageComponentTopLevel, ModalData} from '../../types/components';
import type {InteractionCallbackType} from '../../types/gateway';
import type {Snowflake} from '../../types/index';
import type {RestTransport} from '../transport';

/**
 * The message payload of an interaction response or follow-up: the
 * same content/embeds/components/flags the message endpoints accept.
 */
export interface InteractionCallbackData {
	content?: string | null;
	embeds?: RichEmbedRequest[];
	components?: MessageComponentTopLevel[];
	flags?: number;
}

/**
 * Body of the interaction callback: one initial response per
 * interaction. `data` is a message payload for the message callbacks
 * (types 4–7); for the modal callback (type 9) it is the modal object
 * itself (`ModalData`), which is NOT a message payload and does not
 * go through `normalizeInteractionResponse`.
 */
export interface InteractionCallbackBody {
	type: InteractionCallbackType;
	data?: InteractionCallbackData | ModalData;
}

/** Body of a follow-up message: an interaction message payload. */
export type InteractionFollowupBody = InteractionCallbackData;

/** Body of an @original edit: an interaction message payload. */
export type InteractionOriginalEditBody = InteractionCallbackData;

/**
 * The interaction response endpoints. The interaction id and token in
 * the path are the only credential — the token was issued to the
 * application in the INTERACTION_CREATE gateway payload — so these
 * requests deliberately send NO bot Authorization header.
 */
export class InteractionsResource {
	constructor(private readonly transport: RestTransport) {}

	/** Send the one initial response to an interaction (callback types 4–7, or 9 for a modal). */
	async callback(interactionId: Snowflake, token: string, body: InteractionCallbackBody): Promise<void> {
		await this.transport.request('POST', `/interactions/${interactionId}/${token}/callback`, {json: body, auth: false});
	}

	/** Edit the initial interaction response (@original), completing a deferred response when needed. */
	async editOriginal(
		interactionId: Snowflake,
		token: string,
		body: InteractionOriginalEditBody,
	): Promise<MessageResponseSchema> {
		return this.transport.request('PATCH', `/interactions/${interactionId}/${token}/messages/@original`, {
			json: body,
			auth: false,
		});
	}

	/** Send an additional message into the interaction's channel while the token lives. */
	async followUp(
		interactionId: Snowflake,
		token: string,
		body: InteractionFollowupBody,
	): Promise<MessageResponseSchema> {
		return this.transport.request('POST', `/interactions/${interactionId}/${token}/followups`, {
			json: body,
			auth: false,
		});
	}
}
