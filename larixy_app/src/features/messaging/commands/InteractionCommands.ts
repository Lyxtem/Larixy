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

/** Removes an ephemeral (interaction response) message from this client only. */
export function dismissEphemeralMessage(channelId: string, messageId: string): void {
	logger.debug(`Dismissing ephemeral message ${messageId} in channel ${channelId}`);
	Messages.dismissEphemeralMessage({channelId, messageId});
}
