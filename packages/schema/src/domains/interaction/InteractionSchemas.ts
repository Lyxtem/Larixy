// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	COMPONENT_SELECT_OPTION_VALUE_MAX_LENGTH,
	COMPONENT_TEXT_INPUT_VALUE_MAX_LENGTH,
	ComponentTypes,
	MODAL_MAX_TEXT_INPUTS,
	MODAL_TITLE_MAX_LENGTH,
} from '@larixy/constants/src/ComponentConstants';
import {
	INTERACTION_CUSTOM_ID_MAX_LENGTH,
	INTERACTION_SELECT_VALUES_MAX,
	InteractionCallbackTypes,
	InteractionTypes,
} from '@larixy/constants/src/InteractionConstants';
import {MessageComponentTextInputSchema} from '@larixy/schema/src/domains/message/ComponentSchemas';
import {
	MessageRequestSchema,
	MessageUpdateRequestSchema,
} from '@larixy/schema/src/domains/message/MessageRequestSchemas';
import {createStringType, SnowflakeStringType, SnowflakeType} from '@larixy/schema/src/primitives/SchemaPrimitives';
import {schemaMetadata} from '@larixy/schema/src/SchemaMetadata';
import {z} from 'zod';

// Body of POST /interactions for a message component interaction: a user
// clicked a component on a message. Application commands (type 2) stay
// reserved in the protocol constants.
export const InteractionComponentCreateRequestSchema = z.object({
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

export type InteractionCreateRequest = z.infer<typeof InteractionComponentCreateRequestSchema>;

// One row of a modal submission: an action row carrying the single text
// input value the user submitted under that row.
export const InteractionModalSubmitRowSchema = z.object({
	type: z.literal(ComponentTypes.ACTION_ROW).describe('Component type: action row'),
	components: z
		.array(
			z.object({
				type: z.literal(ComponentTypes.TEXT_INPUT).describe('Component type: text input'),
				custom_id: createStringType(1, INTERACTION_CUSTOM_ID_MAX_LENGTH).describe(
					'The custom_id of the text input this value belongs to',
				),
				value: createStringType(0, COMPONENT_TEXT_INPUT_VALUE_MAX_LENGTH).describe(
					`The submitted value (max ${COMPONENT_TEXT_INPUT_VALUE_MAX_LENGTH} characters)`,
				),
			}),
		)
		.length(1)
		.describe('Exactly one text input value per row'),
});

export type InteractionModalSubmitRow = z.infer<typeof InteractionModalSubmitRowSchema>;

// Body of POST /interactions for a modal submission: the user submitted a
// modal that was opened for them as an interaction response. `modal_id`
// references the pending modal session created when the modal was opened;
// the API validates the submitted values against that stored definition.
export const InteractionModalSubmitRequestSchema = z.object({
	type: z.literal(InteractionTypes.MODAL_SUBMIT).describe('Interaction type: 5 (modal submit)'),
	modal_id: SnowflakeStringType.describe('The ID of the pending modal session being submitted'),
	custom_id: createStringType(1, INTERACTION_CUSTOM_ID_MAX_LENGTH).describe('The custom_id of the modal'),
	components: z
		.array(InteractionModalSubmitRowSchema)
		.min(1)
		.max(MODAL_MAX_TEXT_INPUTS)
		.describe(`Submitted rows (1 to ${MODAL_MAX_TEXT_INPUTS})`),
});

export type InteractionModalSubmitRequest = z.infer<typeof InteractionModalSubmitRequestSchema>;

// Full body of POST /interactions: either a message component interaction
// (type 3) or a modal submission (type 5), discriminated by `type`.
//
// `preserveEmptyValues` is registered on the union itself, not on the modal
// submit branch or on the text input `value` below: the Validator's
// empty-value conversion only ever consults the metadata of the schema it is
// handed (this union) — it unwraps optional/nullable wrappers and descends
// through plain objects and arrays, but it cannot see through a
// discriminated union, so a registration on any inner node is never visited
// for this route. The preservation is safe for the whole body: every other
// string field in both branches requires a minimum length of 1 (or is a
// snowflake), so an empty string there still fails validation — the only
// field that legitimately accepts an empty string is the modal submit text
// input value (minimum length 0), which the conversion otherwise rewrote to
// `null` and got the submission rejected with a 400 before dispatch.
export const InteractionCreateRequestSchema = z
	.discriminatedUnion('type', [InteractionComponentCreateRequestSchema, InteractionModalSubmitRequestSchema])
	.register(schemaMetadata, {preserveEmptyValues: true});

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

// One row of a modal definition: an action row wrapping exactly one text
// input.
export const InteractionModalTextInputRowSchema = z.object({
	type: z.literal(ComponentTypes.ACTION_ROW).describe('Component type: action row'),
	components: z
		.array(MessageComponentTextInputSchema)
		.length(1)
		.describe('Exactly one text input per row'),
});

export type InteractionModalTextInputRow = z.infer<typeof InteractionModalTextInputRowSchema>;

// Modal definition carried by a type 9 (MODAL) interaction callback: the
// modal the application wants to open for the interacting user.
export const InteractionModalCallbackDataSchema = z
	.object({
		custom_id: createStringType(1, INTERACTION_CUSTOM_ID_MAX_LENGTH).describe(
			'Developer-defined identifier returned with the modal submission',
		),
		title: createStringType(1, MODAL_TITLE_MAX_LENGTH).describe(
			`Modal title (max ${MODAL_TITLE_MAX_LENGTH} characters)`,
		),
		components: z
			.array(InteractionModalTextInputRowSchema)
			.min(1)
			.max(MODAL_MAX_TEXT_INPUTS)
			.describe(`Modal rows (1 to ${MODAL_MAX_TEXT_INPUTS}), one text input each`),
	})
	.superRefine((modal, ctx) => {
		const seen = new Set<string>();
		for (const row of modal.components) {
			for (const input of row.components) {
				if (seen.has(input.custom_id)) {
					ctx.addIssue({
						code: 'custom',
						message: `Duplicate custom_id in modal components: ${input.custom_id}`,
						path: ['components'],
					});
					return;
				}
				seen.add(input.custom_id);
			}
		}
	});

export type InteractionModalCallbackData = z.infer<typeof InteractionModalCallbackDataSchema>;

// Body of POST /interactions/{interaction_id}/{token}/callback, discriminated
// by `type`: message-style responses (types 4-7) carry an optional message
// payload, while a modal response (type 9) requires the modal definition.
export const InteractionCallbackRequestSchema = z.discriminatedUnion('type', [
	z.object({
		type: z
			.union([
				z.literal(InteractionCallbackTypes.CHANNEL_MESSAGE_WITH_SOURCE),
				z.literal(InteractionCallbackTypes.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE),
				z.literal(InteractionCallbackTypes.DEFERRED_UPDATE_MESSAGE),
				z.literal(InteractionCallbackTypes.UPDATE_MESSAGE),
			])
			.describe(
				'Callback type: 4 message response, 5 deferred response, 6 deferred update, 7 update the original message',
			),
		data: InteractionCallbackDataSchema.optional().describe('Response payload for callback types 4 and 7'),
	}),
	z.object({
		type: z.literal(InteractionCallbackTypes.MODAL).describe('Callback type: 9 opens a modal for the user'),
		data: InteractionModalCallbackDataSchema.describe('Modal definition to open'),
	}),
]);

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
