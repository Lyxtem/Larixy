// SPDX-License-Identifier: AGPL-3.0-or-later

import {COMPONENT_SELECT_OPTION_VALUE_MAX_LENGTH, ComponentTypes} from '@larixy/constants/src/ComponentConstants';
import {
	INTERACTION_CUSTOM_ID_MAX_LENGTH,
	INTERACTION_SELECT_VALUES_MAX,
	InteractionCallbackTypes,
	InteractionTypes,
} from '@larixy/constants/src/InteractionConstants';
import {
	MessageRequestSchema,
	MessageUpdateRequestSchema,
} from '@larixy/schema/src/domains/message/MessageRequestSchemas';
import {createStringType, SnowflakeStringType, SnowflakeType} from '@larixy/schema/src/primitives/SchemaPrimitives';
import {z} from 'zod';

// Body of POST /interactions: a user clicked a component on a message. Only
// message component interactions (type 3) exist in this phase; application
// commands (type 2) stay reserved in the protocol constants.
export const InteractionCreateRequestSchema = z.object({
	type: z.literal(InteractionTypes.MESSAGE_COMPONENT).describe('Interaction type: 3 (message component)'),
	message_id: SnowflakeStringType.describe('The ID of the message that carries the component'),
	channel_id: SnowflakeStringType.describe('The ID of the channel the message is in'),
	custom_id: createStringType(1, INTERACTION_CUSTOM_ID_MAX_LENGTH).describe(
		'The custom_id of the component that was interacted with',
	),
	component_type: z
		.union([z.literal(ComponentTypes.BUTTON), z.literal(ComponentTypes.STRING_SELECT)])
		.describe('The type of the component that was interacted with (2 button, 3 string select)'),
	values: z
		.array(createStringType(1, COMPONENT_SELECT_OPTION_VALUE_MAX_LENGTH))
		.max(INTERACTION_SELECT_VALUES_MAX)
		.optional()
		.describe('The selected option values for select menu interactions'),
});

export type InteractionCreateRequest = z.infer<typeof InteractionCreateRequestSchema>;

// Message payload a bot can attach to an interaction response or follow-up.
// Attachments are not accepted here: bots upload files through the regular
// message endpoints, interaction responses carry content/embeds/components.
export const InteractionCallbackDataSchema = MessageRequestSchema.pick({
	content: true,
	embeds: true,
	components: true,
	flags: true,
}).describe('Message payload for an interaction response');

export type InteractionCallbackData = z.infer<typeof InteractionCallbackDataSchema>;

// Body of POST /interactions/{interaction_id}/{token}/callback. Type 9
// (MODAL) is accepted by the schema because it is part of the protocol, but
// the endpoint rejects it as not implemented until the modals phase ships.
export const InteractionCallbackRequestSchema = z.object({
	type: z
		.union([
			z.literal(InteractionCallbackTypes.CHANNEL_MESSAGE_WITH_SOURCE),
			z.literal(InteractionCallbackTypes.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE),
			z.literal(InteractionCallbackTypes.DEFERRED_UPDATE_MESSAGE),
			z.literal(InteractionCallbackTypes.UPDATE_MESSAGE),
			z.literal(InteractionCallbackTypes.MODAL),
		])
		.describe(
			'Callback type: 4 message response, 5 deferred response, 6 deferred update, 7 update the original message, 9 modal (reserved, not implemented yet)',
		),
	data: InteractionCallbackDataSchema.optional().describe('Response payload for callback types 4 and 7'),
});

export type InteractionCallbackRequest = z.infer<typeof InteractionCallbackRequestSchema>;

// Body of POST /interactions/{interaction_id}/{token}/followups: an
// additional message sent by the application into the interaction channel.
export const InteractionFollowupRequestSchema = InteractionCallbackDataSchema;

export type InteractionFollowupRequest = z.infer<typeof InteractionFollowupRequestSchema>;

// Body of PATCH /interactions/{interaction_id}/{token}/messages/@original:
// edits the initial response (including a deferred or ephemeral one).
export const InteractionOriginalMessageUpdateSchema = MessageUpdateRequestSchema.pick({
	content: true,
	embeds: true,
	components: true,
	flags: true,
}).describe('Edits for the initial interaction response');

export type InteractionOriginalMessageUpdate = z.infer<typeof InteractionOriginalMessageUpdateSchema>;

export const InteractionIdTokenParam = z.object({
	interaction_id: SnowflakeType.describe('The ID of the interaction'),
	token: z.string().min(1).max(128).describe('The interaction token issued when the interaction was created'),
});

export type InteractionIdTokenParam = z.infer<typeof InteractionIdTokenParam>;
