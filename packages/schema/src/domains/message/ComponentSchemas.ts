// SPDX-License-Identifier: AGPL-3.0-or-later

import {MessageFlags} from '@larixy/constants/src/ChannelConstants';
import {
	ACTION_ROW_MAX_COMPONENTS,
	ButtonStyles,
	COMPONENT_BUTTON_LABEL_MAX_LENGTH,
	COMPONENT_BUTTON_URL_MAX_LENGTH,
	COMPONENT_CUSTOM_ID_MAX_LENGTH,
	COMPONENT_CUSTOM_ID_MIN_LENGTH,
	COMPONENT_SELECT_MAX_OPTIONS,
	COMPONENT_SELECT_MAX_VALUES_LIMIT,
	COMPONENT_SELECT_OPTION_DESCRIPTION_MAX_LENGTH,
	COMPONENT_SELECT_OPTION_LABEL_MAX_LENGTH,
	COMPONENT_SELECT_OPTION_VALUE_MAX_LENGTH,
	COMPONENT_SELECT_PLACEHOLDER_MAX_LENGTH,
	COMPONENT_TEXT_DISPLAY_MAX_LENGTH,
	COMPONENT_TEXT_INPUT_LABEL_MAX_LENGTH,
	COMPONENT_TEXT_INPUT_PLACEHOLDER_MAX_LENGTH,
	COMPONENT_TEXT_INPUT_VALUE_MAX_LENGTH,
	ComponentTypes,
	MAX_ACTION_ROWS_PER_MESSAGE,
	MAX_COMPONENTS_JSON_BYTES,
	MAX_COMPONENTS_PER_MESSAGE,
	MESSAGE_TEXT_DISPLAY_TOTAL_MAX_LENGTH,
	SeparatorSpacing,
} from '@larixy/constants/src/ComponentConstants';
import {hasVisibleContent} from '@larixy/schema/src/primitives/MessageValidators';
import {
	ColorType,
	createStringType,
	Int32Type,
	SnowflakeStringType,
} from '@larixy/schema/src/primitives/SchemaPrimitives';
import {z} from 'zod';

const ComponentIdField = Int32Type.optional().describe('Optional component identifier, unique within the message');

export const ComponentEmojiSchema = z.object({
	// SnowflakeStringType, not SnowflakeType: components are stored and served
	// as JSON inside message responses, and SnowflakeType is an input-only
	// union->bigint transform that cannot be represented in an output schema
	// (it breaks OpenAPI generation for every response embedding a message).
	id: SnowflakeStringType.optional().describe('The custom emoji ID'),
	name: createStringType(1, 64).optional().describe('The emoji name or unicode emoji character'),
	animated: z.boolean().optional().describe('Whether the emoji is animated'),
});

export type ComponentEmoji = z.infer<typeof ComponentEmojiSchema>;

function isHttpUrl(value: string): boolean {
	if (!value.startsWith('http://') && !value.startsWith('https://')) {
		return false;
	}
	try {
		new URL(value);
		return true;
	} catch {
		return false;
	}
}

const ButtonUrlType = createStringType(1, COMPONENT_BUTTON_URL_MAX_LENGTH).refine(isHttpUrl, {
	message: 'Button URL must be a valid http(s) URL',
});

export const MessageComponentButtonSchema = z
	.object({
		type: z.literal(ComponentTypes.BUTTON).describe('Component type: button'),
		id: ComponentIdField,
		style: z
			.number()
			.int()
			.min(ButtonStyles.PRIMARY)
			.max(ButtonStyles.LINK)
			.describe('Button style (1 Primary, 2 Secondary, 3 Success, 4 Danger, 5 Link)'),
		label: createStringType(0, COMPONENT_BUTTON_LABEL_MAX_LENGTH)
			.optional()
			.describe(`Button label (max ${COMPONENT_BUTTON_LABEL_MAX_LENGTH} characters)`),
		emoji: ComponentEmojiSchema.optional().describe('Partial emoji shown on the button'),
		custom_id: createStringType(COMPONENT_CUSTOM_ID_MIN_LENGTH, COMPONENT_CUSTOM_ID_MAX_LENGTH)
			.optional()
			.describe('Developer-defined identifier returned in the interaction (required for non-link buttons)'),
		url: ButtonUrlType.optional().describe('URL opened when clicked (link buttons only)'),
		disabled: z.boolean().optional().describe('Whether the button is disabled'),
	})
	.superRefine((button, ctx) => {
		if (button.style === ButtonStyles.LINK) {
			if (!button.url) {
				ctx.addIssue({code: 'custom', message: 'Link buttons require a url', path: ['url']});
			}
			if (button.custom_id !== undefined) {
				ctx.addIssue({code: 'custom', message: 'Link buttons cannot have a custom_id', path: ['custom_id']});
			}
		} else {
			if (!button.custom_id) {
				ctx.addIssue({code: 'custom', message: 'Buttons require a custom_id', path: ['custom_id']});
			}
			if (button.url !== undefined) {
				ctx.addIssue({code: 'custom', message: 'Only link buttons can have a url', path: ['url']});
			}
		}
		if (!button.label && !button.emoji) {
			ctx.addIssue({code: 'custom', message: 'Buttons require a label or an emoji', path: ['label']});
		}
	});

export type MessageComponentButton = z.infer<typeof MessageComponentButtonSchema>;

export const MessageComponentSelectOptionSchema = z.object({
	label: createStringType(1, COMPONENT_SELECT_OPTION_LABEL_MAX_LENGTH).describe(
		`Option label (max ${COMPONENT_SELECT_OPTION_LABEL_MAX_LENGTH} characters)`,
	),
	value: createStringType(1, COMPONENT_SELECT_OPTION_VALUE_MAX_LENGTH).describe(
		`Option value returned in the interaction (max ${COMPONENT_SELECT_OPTION_VALUE_MAX_LENGTH} characters)`,
	),
	description: createStringType(1, COMPONENT_SELECT_OPTION_DESCRIPTION_MAX_LENGTH)
		.optional()
		.describe(`Option description (max ${COMPONENT_SELECT_OPTION_DESCRIPTION_MAX_LENGTH} characters)`),
	emoji: ComponentEmojiSchema.optional().describe('Partial emoji shown on the option'),
	default: z.boolean().optional().describe('Whether the option is selected by default'),
});

export type MessageComponentSelectOption = z.infer<typeof MessageComponentSelectOptionSchema>;

export const MessageComponentStringSelectSchema = z
	.object({
		type: z.literal(ComponentTypes.STRING_SELECT).describe('Component type: string select'),
		id: ComponentIdField,
		custom_id: createStringType(COMPONENT_CUSTOM_ID_MIN_LENGTH, COMPONENT_CUSTOM_ID_MAX_LENGTH).describe(
			'Developer-defined identifier returned in the interaction',
		),
		options: z
			.array(MessageComponentSelectOptionSchema)
			.min(1)
			.max(COMPONENT_SELECT_MAX_OPTIONS)
			.describe(`Selectable options (max ${COMPONENT_SELECT_MAX_OPTIONS})`),
		placeholder: createStringType(0, COMPONENT_SELECT_PLACEHOLDER_MAX_LENGTH)
			.optional()
			.describe(
				`Placeholder text when nothing is selected (max ${COMPONENT_SELECT_PLACEHOLDER_MAX_LENGTH} characters)`,
			),
		min_values: z
			.number()
			.int()
			.min(0)
			.max(COMPONENT_SELECT_MAX_VALUES_LIMIT)
			.optional()
			.describe('Minimum number of values to select (default 1)'),
		max_values: z
			.number()
			.int()
			.min(1)
			.max(COMPONENT_SELECT_MAX_VALUES_LIMIT)
			.optional()
			.describe('Maximum number of values to select (default 1)'),
		disabled: z.boolean().optional().describe('Whether the select is disabled'),
	})
	.superRefine((select, ctx) => {
		const minValues = select.min_values ?? 1;
		const maxValues = select.max_values ?? 1;
		if (minValues > maxValues) {
			ctx.addIssue({code: 'custom', message: 'min_values cannot exceed max_values', path: ['min_values']});
		}
		if (maxValues > select.options.length) {
			ctx.addIssue({
				code: 'custom',
				message: 'max_values cannot exceed the number of options',
				path: ['max_values'],
			});
		}
	});

export type MessageComponentStringSelect = z.infer<typeof MessageComponentStringSelectSchema>;

// Text inputs are modal-only components: they are deliberately NOT part of
// the message component unions below. The object is strict so unknown keys
// are rejected; in particular a text input can never be `disabled` (a modal
// field the user cannot edit makes no sense), so sending `disabled` fails
// validation instead of being silently ignored.
export const MessageComponentTextInputSchema = z
	.object({
		type: z.literal(ComponentTypes.TEXT_INPUT).describe('Component type: text input'),
		id: ComponentIdField,
		custom_id: createStringType(COMPONENT_CUSTOM_ID_MIN_LENGTH, COMPONENT_CUSTOM_ID_MAX_LENGTH).describe(
			'Developer-defined identifier the submitted value is returned under',
		),
		style: z
			.union([z.literal(1), z.literal(2)])
			.describe('Text input style (1 short single-line, 2 paragraph multi-line)'),
		label: createStringType(1, COMPONENT_TEXT_INPUT_LABEL_MAX_LENGTH).describe(
			`Label shown above the input (max ${COMPONENT_TEXT_INPUT_LABEL_MAX_LENGTH} characters)`,
		),
		min_length: z
			.number()
			.int()
			.min(0)
			.max(COMPONENT_TEXT_INPUT_VALUE_MAX_LENGTH)
			.optional()
			.describe('Minimum length of the submitted value'),
		max_length: z
			.number()
			.int()
			.min(1)
			.max(COMPONENT_TEXT_INPUT_VALUE_MAX_LENGTH)
			.optional()
			.describe('Maximum length of the submitted value'),
		required: z.boolean().optional().describe('Whether a value must be provided (default true)'),
		value: createStringType(0, COMPONENT_TEXT_INPUT_VALUE_MAX_LENGTH)
			.optional()
			.describe(`Pre-filled value (max ${COMPONENT_TEXT_INPUT_VALUE_MAX_LENGTH} characters)`),
		placeholder: createStringType(0, COMPONENT_TEXT_INPUT_PLACEHOLDER_MAX_LENGTH)
			.optional()
			.describe(
				`Placeholder text shown while the input is empty (max ${COMPONENT_TEXT_INPUT_PLACEHOLDER_MAX_LENGTH} characters)`,
			),
	})
	.strict()
	.superRefine((input, ctx) => {
		if (input.min_length !== undefined && input.max_length !== undefined && input.min_length > input.max_length) {
			ctx.addIssue({
				code: 'custom',
				message: 'min_length cannot exceed max_length',
				path: ['min_length'],
			});
		}
	});

export type MessageComponentTextInput = z.infer<typeof MessageComponentTextInputSchema>;

export const MessageComponentActionRowSchema = z
	.object({
		type: z.literal(ComponentTypes.ACTION_ROW).describe('Component type: action row'),
		id: ComponentIdField,
		components: z
			.array(z.discriminatedUnion('type', [MessageComponentButtonSchema, MessageComponentStringSelectSchema]))
			.min(1)
			.max(ACTION_ROW_MAX_COMPONENTS)
			.describe(`Child components: up to ${ACTION_ROW_MAX_COMPONENTS} buttons or a single select`),
	})
	.superRefine((row, ctx) => {
		const hasSelect = row.components.some((component) => component.type === ComponentTypes.STRING_SELECT);
		if (hasSelect && row.components.length > 1) {
			ctx.addIssue({
				code: 'custom',
				message: 'An action row can contain either up to 5 buttons or a single select menu',
				path: ['components'],
			});
		}
	});

export type MessageComponentActionRow = z.infer<typeof MessageComponentActionRowSchema>;

export const MessageComponentTextDisplaySchema = z.object({
	type: z.literal(ComponentTypes.TEXT_DISPLAY).describe('Component type: text display'),
	id: ComponentIdField,
	content: createStringType(1, COMPONENT_TEXT_DISPLAY_MAX_LENGTH).describe(
		`Markdown text content (max ${COMPONENT_TEXT_DISPLAY_MAX_LENGTH} characters)`,
	),
});

export type MessageComponentTextDisplay = z.infer<typeof MessageComponentTextDisplaySchema>;

export const MessageComponentSeparatorSchema = z.object({
	type: z.literal(ComponentTypes.SEPARATOR).describe('Component type: separator'),
	id: ComponentIdField,
	divider: z.boolean().optional().describe('Whether a visual divider line is shown (default true)'),
	spacing: z
		.number()
		.int()
		.min(SeparatorSpacing.SMALL)
		.max(SeparatorSpacing.LARGE)
		.optional()
		.describe('Separator spacing (1 small, 2 large)'),
});

export type MessageComponentSeparator = z.infer<typeof MessageComponentSeparatorSchema>;

export const MessageComponentContainerSchema = z.object({
	type: z.literal(ComponentTypes.CONTAINER).describe('Component type: container'),
	id: ComponentIdField,
	accent_color: ColorType.nullish().describe('Accent color shown on the container border'),
	spoiler: z.boolean().optional().describe('Whether the container content is hidden behind a spoiler'),
	components: z
		.array(
			z.discriminatedUnion('type', [
				MessageComponentActionRowSchema,
				MessageComponentTextDisplaySchema,
				MessageComponentSeparatorSchema,
			]),
		)
		.min(1)
		.max(MAX_COMPONENTS_PER_MESSAGE)
		.describe('Child components (containers cannot contain other containers)'),
});

export type MessageComponentContainer = z.infer<typeof MessageComponentContainerSchema>;

/** Any component node that can appear in a message component tree. */
export const MessageComponentSchema = z.discriminatedUnion('type', [
	MessageComponentActionRowSchema,
	MessageComponentButtonSchema,
	MessageComponentStringSelectSchema,
	MessageComponentTextDisplaySchema,
	MessageComponentSeparatorSchema,
	MessageComponentContainerSchema,
]);

export type MessageComponent = z.infer<typeof MessageComponentSchema>;

/** Component nodes allowed at the top level of a message. */
export const MessageComponentTopLevelSchema = z.discriminatedUnion('type', [
	MessageComponentActionRowSchema,
	MessageComponentTextDisplaySchema,
	MessageComponentSeparatorSchema,
	MessageComponentContainerSchema,
]);

export type MessageComponentTopLevel = z.infer<typeof MessageComponentTopLevelSchema>;

type ComponentNode = {type: number; components?: ReadonlyArray<ComponentNode>};

function walkComponents(
	components: ReadonlyArray<MessageComponentTopLevel>,
	visit: (component: ComponentNode) => void,
): void {
	const visitNode = (component: ComponentNode): void => {
		visit(component);
		if (component.components) {
			for (const child of component.components) {
				visitNode(child);
			}
		}
	};
	for (const component of components) {
		visitNode(component as ComponentNode);
	}
}

/** Total number of components in the tree, counting nested children. */
export function countMessageComponents(components: ReadonlyArray<MessageComponentTopLevel>): number {
	let count = 0;
	walkComponents(components, () => {
		count++;
	});
	return count;
}

/** Every custom_id used by an interactive component in the tree, in document order. */
export function collectComponentCustomIds(components: ReadonlyArray<MessageComponentTopLevel>): Array<string> {
	const customIds: Array<string> = [];
	walkComponents(components, (component) => {
		const customId = (component as {custom_id?: unknown}).custom_id;
		if (typeof customId === 'string') {
			customIds.push(customId);
		}
	});
	return customIds;
}

function sumTextDisplayLength(components: ReadonlyArray<MessageComponentTopLevel>): number {
	let total = 0;
	walkComponents(components, (component) => {
		if (component.type === ComponentTypes.TEXT_DISPLAY) {
			const content = (component as {content?: unknown}).content;
			if (typeof content === 'string') {
				total += content.length;
			}
		}
	});
	return total;
}

/**
 * The components array of a message: mode-independent tree rules (total count,
 * duplicate custom_ids, combined text display length, total JSON size). The
 * mode-dependent rules (classic vs components V2) live in
 * MessageComponentConstraintsSchema and are also enforced by the API's message
 * validation service with localized error codes.
 */
export const MessageComponentsSchema = z
	.array(MessageComponentTopLevelSchema)
	.max(MAX_COMPONENTS_PER_MESSAGE)
	.superRefine((components, ctx) => {
		const total = countMessageComponents(components);
		if (total > MAX_COMPONENTS_PER_MESSAGE) {
			ctx.addIssue({
				code: 'custom',
				message: `A message can have at most ${MAX_COMPONENTS_PER_MESSAGE} components in total`,
				path: [],
			});
		}
		const seen = new Set<string>();
		for (const customId of collectComponentCustomIds(components)) {
			if (seen.has(customId)) {
				ctx.addIssue({
					code: 'custom',
					message: `Duplicate custom_id in message components: ${customId}`,
					path: [],
				});
				break;
			}
			seen.add(customId);
		}
		if (sumTextDisplayLength(components) > MESSAGE_TEXT_DISPLAY_TOTAL_MAX_LENGTH) {
			ctx.addIssue({
				code: 'custom',
				message: `The combined text display content of a message can be at most ${MESSAGE_TEXT_DISPLAY_TOTAL_MAX_LENGTH} characters`,
				path: [],
			});
		}
		const jsonBytes = new TextEncoder().encode(JSON.stringify(components)).length;
		if (jsonBytes > MAX_COMPONENTS_JSON_BYTES) {
			ctx.addIssue({
				code: 'custom',
				message: `The components payload can be at most ${MAX_COMPONENTS_JSON_BYTES} bytes of JSON`,
				path: [],
			});
		}
	});

export type MessageComponents = z.infer<typeof MessageComponentsSchema>;

/**
 * Message-level component rules that depend on the IS_COMPONENTS_V2 flag:
 * classic mode only allows top-level action rows (max 5) alongside content and
 * embeds; V2 mode forbids content and embeds entirely. The API enforces the
 * same rules in its message validation service with localized error codes;
 * this schema exists so the rules are testable at the schema level.
 */
export const MessageComponentConstraintsSchema = z
	.object({
		content: z.string().nullish(),
		embeds: z.array(z.unknown()).nullish(),
		flags: z.number().int().nonnegative().default(0),
		components: MessageComponentsSchema.optional(),
	})
	.superRefine((value, ctx) => {
		const components = value.components ?? [];
		const isV2 = (value.flags & MessageFlags.IS_COMPONENTS_V2) !== 0;
		if (isV2) {
			if (value.content != null && hasVisibleContent(value.content)) {
				ctx.addIssue({
					code: 'custom',
					message: 'Messages with the components V2 flag cannot have text content',
					path: ['content'],
				});
			}
			if (value.embeds && value.embeds.length > 0) {
				ctx.addIssue({
					code: 'custom',
					message: 'Messages with the components V2 flag cannot have embeds',
					path: ['embeds'],
				});
			}
			return;
		}
		if (components.length === 0) return;
		if (components.some((component) => component.type !== ComponentTypes.ACTION_ROW)) {
			ctx.addIssue({
				code: 'custom',
				message: 'Only action rows can be used without the components V2 flag',
				path: ['components'],
			});
		}
		if (components.length > MAX_ACTION_ROWS_PER_MESSAGE) {
			ctx.addIssue({
				code: 'custom',
				message: `A message without the components V2 flag can have at most ${MAX_ACTION_ROWS_PER_MESSAGE} action rows`,
				path: ['components'],
			});
		}
	});

export type MessageComponentConstraints = z.infer<typeof MessageComponentConstraintsSchema>;
