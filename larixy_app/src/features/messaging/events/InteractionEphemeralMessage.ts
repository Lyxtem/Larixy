// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GatewayHandlerContext} from '@app/features/gateway/events/EventRouter';
import InteractionState from '@app/features/messaging/state/InteractionState';
import Messages from '@app/features/messaging/state/MessagingMessages';
import type {Message} from '@larixy/schema/src/domains/message/MessageResponseSchemas';

export interface InteractionEphemeralMessagePayload {
	interaction_id: string;
	message: Message;
}

/**
 * Ephemeral interaction responses are delivered only to the sessions of the
 * user who interacted. They are inserted as local-only messages: they never
 * come from channel history and are never requested from the server.
 */
export function handleInteractionEphemeralMessage(
	data: InteractionEphemeralMessagePayload,
	_context: GatewayHandlerContext,
): void {
	if (!data?.interaction_id || !data.message?.id || !data.message.channel_id) return;
	Messages.handleEphemeralMessage({interactionId: data.interaction_id, message: data.message});
	InteractionState.noteEphemeralReceived(data.message.channel_id);
}
