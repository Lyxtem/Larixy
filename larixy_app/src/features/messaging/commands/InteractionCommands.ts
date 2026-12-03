// SPDX-License-Identifier: AGPL-3.0-or-later

import {Endpoints} from '@app/features/app/constants/Endpoints';
import type {Message} from '@app/features/messaging/models/MessagingMessage';
import InteractionState from '@app/features/messaging/state/InteractionState';
import Messages from '@app/features/messaging/state/MessagingMessages';
import {http} from '@app/features/platform/transport/RestTransport';
import {Logger} from '@app/features/platform/utils/AppLogger';

const logger = new Logger('InteractionCommands');

/** Interaction type for message component interactions (button clicks, select submissions). */
const MESSAGE_COMPONENT_INTERACTION_TYPE = 3;

/** Interaction type for modal submissions. */
const MODAL_SUBMIT_INTERACTION_TYPE = 5;

/** Component type for an action row in a modal submission. */
const ACTION_ROW_COMPONENT_TYPE = 1;

/** Component type for a text input in a modal submission. */
const TEXT_INPUT_COMPONENT_TYPE = 4;

export interface ComponentInteractionSubmission {
	message: Message;
	customId: string;
	componentType: number;
	values?: ReadonlyArray<string>;
}

/**
 * Sends a message component interaction (button click or select submission)
 * to the API with the current user's session. The API routes it to the bot
 * or native handler that owns the component; any visible effect (a new
 * message, an update of the source message or an ephemeral response) comes
 * back through the gateway and is tracked by InteractionState.
 */
export async function submitComponentInteraction({
	message,
	customId,
	componentType,
	values,
}: ComponentInteractionSubmission): Promise<void> {
	InteractionState.begin(message.channelId, message.id, customId);
	try {
		await http.post(Endpoints.INTERACTIONS, {
			body: {
				type: MESSAGE_COMPONENT_INTERACTION_TYPE,
				message_id: message.id,
				channel_id: message.channelId,
				custom_id: customId,
				component_type: componentType,
				...(values ? {values: [...values]} : {}),
			},
		});
		logger.debug(`Submitted component interaction ${customId} for message ${message.id}`);
	} catch (error) {
		logger.error(`Failed to submit component interaction ${customId} for message ${message.id}:`, error);
		InteractionState.fail(message.id, customId);
	}
}

export interface ModalTextInputSubmission {
	customId: string;
	value: string;
}

export interface ModalInteractionSubmission {
	modalId: string;
	customId: string;
	/** One entry per action row of the modal definition, in definition order. */
	rows: ReadonlyArray<ReadonlyArray<ModalTextInputSubmission>>;
}

/**
 * Sends a modal submission to the API. The API routes it to the bot or
 * native handler that opened the modal; any visible effect (a new message
 * or an ephemeral response) comes back through the gateway.
 *
 * Unlike component interactions, failures are rethrown: the modal stays
 * open and shows the error so the user does not lose what they typed.
 */
export async function submitModalInteraction({modalId, customId, rows}: ModalInteractionSubmission): Promise<void> {
	try {
		await http.post(Endpoints.INTERACTIONS, {
			body: {
				type: MODAL_SUBMIT_INTERACTION_TYPE,
				modal_id: modalId,
				custom_id: customId,
				components: rows.map((row) => ({
					type: ACTION_ROW_COMPONENT_TYPE,
					components: row.map((input) => ({
						type: TEXT_INPUT_COMPONENT_TYPE,
						custom_id: input.customId,
						value: input.value,
					})),
				})),
			},
		});
		logger.debug(`Submitted modal ${customId} (${modalId})`);
	} catch (error) {
		logger.error(`Failed to submit modal ${customId} (${modalId}):`, error);
		throw error;
	}
}

/** Removes an ephemeral (interaction response) message from this client only. */
export function dismissEphemeralMessage(channelId: string, messageId: string): void {
	logger.debug(`Dismissing ephemeral message ${messageId} in channel ${channelId}`);
	Messages.dismissEphemeralMessage({channelId, messageId});
}
