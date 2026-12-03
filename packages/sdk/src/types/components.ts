// SPDX-License-Identifier: Apache-2.0

/**
 * Message component types, handwritten as a mirror of the component
 * schemas in \@larixy/schema (ComponentSchemas) and the numeric tables
 * in \@larixy/constants (ComponentConstants, InteractionConstants).
 * The generated REST types predate message components, so — like the
 * gateway types — these are maintained by hand until the codegen
 * snapshot catches up. Field names and numeric values match the API
 * exactly: builders produce these objects and the API validates them
 * against the same rules.
 */
import type {Snowflake} from './index';

type ValueOf<T> = T[keyof T];

/** Component type numbers (mirror of ComponentTypes in \@larixy/constants). */
export const ComponentTypes = {
	ACTION_ROW: 1,
	BUTTON: 2,
	STRING_SELECT: 3,
	TEXT_INPUT: 4,
	TEXT_DISPLAY: 10,
	SEPARATOR: 14,
	CONTAINER: 17,
} as const;
export type ComponentType = ValueOf<typeof ComponentTypes>;

/** Button style numbers (mirror of ButtonStyles in \@larixy/constants). */
export const ButtonStyles = {
	PRIMARY: 1,
	SECONDARY: 2,
	SUCCESS: 3,
	DANGER: 4,
	LINK: 5,
} as const;
export type ButtonStyle = ValueOf<typeof ButtonStyles>;

/** Text input style numbers (mirror of TextInputStyles in \@larixy/constants). */
export const TextInputStyles = {
	SHORT: 1,
	PARAGRAPH: 2,
} as const;
export type TextInputStyle = ValueOf<typeof TextInputStyles>;

/** Separator spacing numbers (mirror of SeparatorSpacing in \@larixy/constants). */
export const SeparatorSpacing = {
	SMALL: 1,
	LARGE: 2,
} as const;
export type SeparatorSpacing = ValueOf<typeof SeparatorSpacing>;

/**
 * Message flag bits relevant to components (mirror of MessageFlags in
 * \@larixy/constants): EPHEMERAL marks an interaction response only the
 * interacting user can see; IS_COMPONENTS_V2 switches a message to the
 * components-V2 layout, where content and embeds no longer apply.
 */
export const ComponentMessageFlags = {
	EPHEMERAL: 1 << 6,
	IS_COMPONENTS_V2: 1 << 15,
} as const;

/** Client-side limits the builders enforce, mirroring \@larixy/constants. */
export const ComponentLimits = {
	CUSTOM_ID_MAX_LENGTH: 100,
	BUTTON_LABEL_MAX_LENGTH: 80,
	BUTTON_URL_MAX_LENGTH: 512,
	SELECT_MAX_OPTIONS: 25,
	SELECT_OPTION_LABEL_MAX_LENGTH: 100,
	SELECT_OPTION_VALUE_MAX_LENGTH: 100,
	SELECT_OPTION_DESCRIPTION_MAX_LENGTH: 100,
	SELECT_PLACEHOLDER_MAX_LENGTH: 150,
	SELECT_MAX_VALUES_LIMIT: 25,
	TEXT_DISPLAY_MAX_LENGTH: 4000,
	ACTION_ROW_MAX_COMPONENTS: 5,
	TEXT_INPUT_LABEL_MAX_LENGTH: 45,
	TEXT_INPUT_PLACEHOLDER_MAX_LENGTH: 100,
	TEXT_INPUT_VALUE_MAX_LENGTH: 4000,
	MODAL_TITLE_MAX_LENGTH: 45,
	MODAL_MAX_ACTION_ROWS: 5,
} as const;

/** A partial emoji shown on a button or a select option. */
export interface ComponentEmoji {
	id?: Snowflake;
	/** The emoji name, or the unicode emoji character. */
	name?: string;
	animated?: boolean;
}

/** A button (type 2). Non-link styles require `custom_id`; LINK requires `url`. */
export interface MessageComponentButton {
	type: typeof ComponentTypes.BUTTON;
	/** Optional component identifier, unique within the message; the API assigns one when omitted. */
	id?: number;
	style: ButtonStyle;
	label?: string;
	emoji?: ComponentEmoji;
	custom_id?: string;
	url?: string;
	disabled?: boolean;
}

/** One option of a string select menu. */
export interface MessageComponentSelectOption {
	label: string;
	value: string;
	description?: string;
	emoji?: ComponentEmoji;
	default?: boolean;
}

/** A string select menu (type 3). Lives alone inside an action row. */
export interface MessageComponentStringSelect {
	type: typeof ComponentTypes.STRING_SELECT;
	id?: number;
	custom_id: string;
	options: MessageComponentSelectOption[];
	placeholder?: string;
	min_values?: number;
	max_values?: number;
	disabled?: boolean;
}

/**
 * A text input (type 4). Only lives inside an action row of a modal:
 * the user fills it in and its value comes back in the modal submit
 * interaction (type 5), keyed by `custom_id`. Text inputs have no
 * `disabled` state.
 */
export interface MessageComponentTextInput {
	type: typeof ComponentTypes.TEXT_INPUT;
	id?: number;
	custom_id: string;
	style: TextInputStyle;
	label: string;
	min_length?: number;
	max_length?: number;
	required?: boolean;
	value?: string;
	placeholder?: string;
}

/**
 * An action row (type 1): up to 5 buttons, or a single select menu in
 * a message; a single text input in a modal.
 */
export interface MessageComponentActionRow {
	type: typeof ComponentTypes.ACTION_ROW;
	id?: number;
	components: Array<MessageComponentButton | MessageComponentStringSelect | MessageComponentTextInput>;
}

/**
 * A modal: the payload of the type 9 interaction callback and the
 * shape `ModalBuilder` produces. Its components are action rows that
 * each hold a single text input.
 */
export interface ModalData {
	custom_id: string;
	title: string;
	components: MessageComponentActionRow[];
}

/** A text display (type 10): markdown content rendered like message text. */
export interface MessageComponentTextDisplay {
	type: typeof ComponentTypes.TEXT_DISPLAY;
	id?: number;
	content: string;
}

/** A separator (type 14): spacing with an optional divider line. */
export interface MessageComponentSeparator {
	type: typeof ComponentTypes.SEPARATOR;
	id?: number;
	divider?: boolean;
	spacing?: SeparatorSpacing;
}

/**
 * A container (type 17): groups action rows, text displays and
 * separators behind an accent color. Containers cannot nest.
 */
export interface MessageComponentContainer {
	type: typeof ComponentTypes.CONTAINER;
	id?: number;
	accent_color?: number | null;
	spoiler?: boolean;
	components: Array<MessageComponentActionRow | MessageComponentTextDisplay | MessageComponentSeparator>;
}

/** Any component node that can appear in a message component tree. */
export type MessageComponent =
	| MessageComponentActionRow
	| MessageComponentButton
	| MessageComponentStringSelect
	| MessageComponentTextInput
	| MessageComponentTextDisplay
	| MessageComponentSeparator
	| MessageComponentContainer;

/** Component nodes allowed at the top level of a message. */
export type MessageComponentTopLevel =
	| MessageComponentActionRow
	| MessageComponentTextDisplay
	| MessageComponentSeparator
	| MessageComponentContainer;
