// SPDX-License-Identifier: Apache-2.0

import {
	type ButtonStyle,
	ButtonStyles,
	type ComponentEmoji,
	ComponentLimits,
	ComponentTypes,
	type MessageComponentActionRow,
	type MessageComponentButton,
	type MessageComponentContainer,
	type MessageComponentSelectOption,
	type MessageComponentSeparator,
	type MessageComponentStringSelect,
	type MessageComponentTextDisplay,
	type MessageComponentTextInput,
	type MessageComponentTopLevel,
	type ModalData as ModalPayload,
	type SeparatorSpacing,
	type TextInputStyle,
	TextInputStyles,
} from '../types/components';

export type ButtonData = MessageComponentButton;
export type StringSelectMenuData = MessageComponentStringSelect;
export type StringSelectMenuOptionData = MessageComponentSelectOption;
export type TextInputData = MessageComponentTextInput;
export type ModalData = ModalPayload;
export type ActionRowData = MessageComponentActionRow;
export type ContainerData = MessageComponentContainer;
export type TextDisplayData = MessageComponentTextDisplay;
export type SeparatorData = MessageComponentSeparator;

function checkLength(name: string, value: string, min: number, max: number): void {
	if (value.length < min || value.length > max) {
		throw new RangeError(`${name} must be between ${min} and ${max} characters (got ${value.length})`);
	}
}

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

/**
 * A fluent builder for a message button. `toJSON()` produces the
 * button object the API expects; builders are accepted anywhere the
 * REST layer and the interaction helpers take components.
 *
 * Non-link buttons need a `custom_id` (it comes back in the
 * interaction when the button is clicked); link buttons need a `url`
 * and open it instead of creating an interaction.
 */
export class ButtonBuilder {
	private data: Partial<MessageComponentButton> = {type: ComponentTypes.BUTTON, style: ButtonStyles.PRIMARY};

	setStyle(style: ButtonStyle): this {
		this.data.style = style;
		return this;
	}

	setCustomId(customId: string): this {
		checkLength('Button custom_id', customId, 1, ComponentLimits.CUSTOM_ID_MAX_LENGTH);
		this.data.custom_id = customId;
		return this;
	}

	setLabel(label: string): this {
		checkLength('Button label', label, 0, ComponentLimits.BUTTON_LABEL_MAX_LENGTH);
		this.data.label = label;
		return this;
	}

	setURL(url: string): this {
		checkLength('Button url', url, 1, ComponentLimits.BUTTON_URL_MAX_LENGTH);
		if (!isHttpUrl(url)) {
			throw new RangeError('Button url must be a valid http(s) URL');
		}
		this.data.url = url;
		return this;
	}

	setEmoji(emoji: ComponentEmoji): this {
		this.data.emoji = emoji;
		return this;
	}

	setDisabled(disabled = true): this {
		this.data.disabled = disabled;
		return this;
	}

	/** The API payload. A copy: mutating it does not affect the builder. */
	toJSON(): MessageComponentButton {
		const button = {...this.data} as MessageComponentButton;
		if (button.style === ButtonStyles.LINK) {
			if (!button.url) {
				throw new RangeError('Link buttons require a url');
			}
			if (button.custom_id !== undefined) {
				throw new RangeError('Link buttons cannot have a custom_id');
			}
		} else {
			if (!button.custom_id) {
				throw new RangeError('Buttons require a custom_id');
			}
			if (button.url !== undefined) {
				throw new RangeError('Only link buttons can have a url');
			}
		}
		if (!button.label && !button.emoji) {
			throw new RangeError('Buttons require a label or an emoji');
		}
		return button;
	}

	/** Build one button from plain data (or return a builder as-is). */
	static from(data: ButtonData | ButtonBuilder): ButtonBuilder {
		if (data instanceof ButtonBuilder) {
			return data;
		}
		const builder = new ButtonBuilder();
		builder.data = {...data};
		return builder;
	}
}

/** Normalize a button given as data or builder into API data. */
export function buttonToJSON(button: ButtonData | ButtonBuilder): ButtonData {
	return button instanceof ButtonBuilder ? button.toJSON() : button;
}

/** A fluent builder for one option of a string select menu. */
export class StringSelectMenuOptionBuilder {
	private data: Partial<MessageComponentSelectOption> = {};

	setLabel(label: string): this {
		checkLength('Select option label', label, 1, ComponentLimits.SELECT_OPTION_LABEL_MAX_LENGTH);
		this.data.label = label;
		return this;
	}

	setValue(value: string): this {
		checkLength('Select option value', value, 1, ComponentLimits.SELECT_OPTION_VALUE_MAX_LENGTH);
		this.data.value = value;
		return this;
	}

	setDescription(description: string): this {
		checkLength('Select option description', description, 1, ComponentLimits.SELECT_OPTION_DESCRIPTION_MAX_LENGTH);
		this.data.description = description;
		return this;
	}

	setEmoji(emoji: ComponentEmoji): this {
		this.data.emoji = emoji;
		return this;
	}

	setDefault(isDefault = true): this {
		this.data.default = isDefault;
		return this;
	}

	/** The API payload. A copy: mutating it does not affect the builder. */
	toJSON(): MessageComponentSelectOption {
		if (!this.data.label) {
			throw new RangeError('Select options require a label');
		}
		if (!this.data.value) {
			throw new RangeError('Select options require a value');
		}
		return {...this.data} as MessageComponentSelectOption;
	}

	/** Build one option from plain data (or return a builder as-is). */
	static from(data: StringSelectMenuOptionData | StringSelectMenuOptionBuilder): StringSelectMenuOptionBuilder {
		if (data instanceof StringSelectMenuOptionBuilder) {
			return data;
		}
		const builder = new StringSelectMenuOptionBuilder();
		builder.data = {...data};
		return builder;
	}
}

/** Normalize a select option given as data or builder into API data. */
export function stringSelectMenuOptionToJSON(
	option: StringSelectMenuOptionData | StringSelectMenuOptionBuilder,
): StringSelectMenuOptionData {
	return option instanceof StringSelectMenuOptionBuilder ? option.toJSON() : option;
}

export type StringSelectMenuOptionResolvable = StringSelectMenuOptionData | StringSelectMenuOptionBuilder;

/**
 * A fluent builder for a string select menu. The chosen values come
 * back in the interaction when a user confirms the selection.
 */
export class StringSelectMenuBuilder {
	private data: Partial<MessageComponentStringSelect> = {type: ComponentTypes.STRING_SELECT};
	private options: StringSelectMenuOptionResolvable[] = [];

	setCustomId(customId: string): this {
		checkLength('Select custom_id', customId, 1, ComponentLimits.CUSTOM_ID_MAX_LENGTH);
		this.data.custom_id = customId;
		return this;
	}

	setPlaceholder(placeholder: string): this {
		checkLength('Select placeholder', placeholder, 0, ComponentLimits.SELECT_PLACEHOLDER_MAX_LENGTH);
		this.data.placeholder = placeholder;
		return this;
	}

	setMinValues(minValues: number): this {
		if (!Number.isInteger(minValues) || minValues < 0 || minValues > ComponentLimits.SELECT_MAX_VALUES_LIMIT) {
			throw new RangeError(
				`Select min_values must be an integer between 0 and ${ComponentLimits.SELECT_MAX_VALUES_LIMIT}`,
			);
		}
		this.data.min_values = minValues;
		return this;
	}

	setMaxValues(maxValues: number): this {
		if (!Number.isInteger(maxValues) || maxValues < 1 || maxValues > ComponentLimits.SELECT_MAX_VALUES_LIMIT) {
			throw new RangeError(
				`Select max_values must be an integer between 1 and ${ComponentLimits.SELECT_MAX_VALUES_LIMIT}`,
			);
		}
		this.data.max_values = maxValues;
		return this;
	}

	setDisabled(disabled = true): this {
		this.data.disabled = disabled;
		return this;
	}

	addOptions(...options: StringSelectMenuOptionResolvable[]): this {
		if (this.options.length + options.length > ComponentLimits.SELECT_MAX_OPTIONS) {
			throw new RangeError(`A select menu can have at most ${ComponentLimits.SELECT_MAX_OPTIONS} options`);
		}
		this.options.push(...options);
		return this;
	}

	setOptions(...options: StringSelectMenuOptionResolvable[]): this {
		this.options = [];
		return this.addOptions(...options);
	}

	/** The API payload. A copy: mutating it does not affect the builder. */
	toJSON(): MessageComponentStringSelect {
		if (!this.data.custom_id) {
			throw new RangeError('Select menus require a custom_id');
		}
		const options = this.options.map(stringSelectMenuOptionToJSON);
		if (options.length < 1 || options.length > ComponentLimits.SELECT_MAX_OPTIONS) {
			throw new RangeError(`A select menu needs between 1 and ${ComponentLimits.SELECT_MAX_OPTIONS} options`);
		}
		const minValues = this.data.min_values ?? 1;
		const maxValues = this.data.max_values ?? 1;
		if (minValues > maxValues) {
			throw new RangeError('Select min_values cannot exceed max_values');
		}
		if (maxValues > options.length) {
			throw new RangeError('Select max_values cannot exceed the number of options');
		}
		return {...this.data, options} as MessageComponentStringSelect;
	}

	/** Build one select menu from plain data (or return a builder as-is). */
	static from(data: StringSelectMenuData | StringSelectMenuBuilder): StringSelectMenuBuilder {
		if (data instanceof StringSelectMenuBuilder) {
			return data;
		}
		const builder = new StringSelectMenuBuilder();
		const {options, ...rest} = data;
		builder.data = {...rest};
		builder.options = [...(options ?? [])];
		return builder;
	}
}

/** Normalize a select menu given as data or builder into API data. */
export function stringSelectMenuToJSON(menu: StringSelectMenuData | StringSelectMenuBuilder): StringSelectMenuData {
	return menu instanceof StringSelectMenuBuilder ? menu.toJSON() : menu;
}

/**
 * A fluent builder for a text input: one field of a modal. The value
 * the user types comes back in the modal submit interaction, keyed by
 * `custom_id`. Text inputs cannot be disabled, so there is no
 * `setDisabled` here.
 */
export class TextInputBuilder {
	private data: Partial<MessageComponentTextInput> = {type: ComponentTypes.TEXT_INPUT, style: TextInputStyles.SHORT};

	setCustomId(customId: string): this {
		checkLength('Text input custom_id', customId, 1, ComponentLimits.CUSTOM_ID_MAX_LENGTH);
		this.data.custom_id = customId;
		return this;
	}

	setStyle(style: TextInputStyle): this {
		if (style !== TextInputStyles.SHORT && style !== TextInputStyles.PARAGRAPH) {
			throw new RangeError(`Text input style must be one of ${Object.values(TextInputStyles).join(', ')}`);
		}
		this.data.style = style;
		return this;
	}

	setLabel(label: string): this {
		checkLength('Text input label', label, 1, ComponentLimits.TEXT_INPUT_LABEL_MAX_LENGTH);
		this.data.label = label;
		return this;
	}

	setMinLength(minLength: number): this {
		if (!Number.isInteger(minLength) || minLength < 0 || minLength > ComponentLimits.TEXT_INPUT_VALUE_MAX_LENGTH) {
			throw new RangeError(
				`Text input min_length must be an integer between 0 and ${ComponentLimits.TEXT_INPUT_VALUE_MAX_LENGTH}`,
			);
		}
		this.data.min_length = minLength;
		return this;
	}

	setMaxLength(maxLength: number): this {
		if (!Number.isInteger(maxLength) || maxLength < 1 || maxLength > ComponentLimits.TEXT_INPUT_VALUE_MAX_LENGTH) {
			throw new RangeError(
				`Text input max_length must be an integer between 1 and ${ComponentLimits.TEXT_INPUT_VALUE_MAX_LENGTH}`,
			);
		}
		this.data.max_length = maxLength;
		return this;
	}

	setRequired(required = true): this {
		this.data.required = required;
		return this;
	}

	setValue(value: string): this {
		checkLength('Text input value', value, 0, ComponentLimits.TEXT_INPUT_VALUE_MAX_LENGTH);
		this.data.value = value;
		return this;
	}

	setPlaceholder(placeholder: string): this {
		checkLength('Text input placeholder', placeholder, 0, ComponentLimits.TEXT_INPUT_PLACEHOLDER_MAX_LENGTH);
		this.data.placeholder = placeholder;
		return this;
	}

	/** The API payload. A copy: mutating it does not affect the builder. */
	toJSON(): MessageComponentTextInput {
		if (!this.data.custom_id) {
			throw new RangeError('Text inputs require a custom_id');
		}
		if (!this.data.label) {
			throw new RangeError('Text inputs require a label');
		}
		if (
			this.data.min_length !== undefined &&
			this.data.max_length !== undefined &&
			this.data.min_length > this.data.max_length
		) {
			throw new RangeError('Text input min_length cannot exceed max_length');
		}
		return {...this.data} as MessageComponentTextInput;
	}

	/** Build one text input from plain data (or return a builder as-is). */
	static from(data: TextInputData | TextInputBuilder): TextInputBuilder {
		if (data instanceof TextInputBuilder) {
			return data;
		}
		const builder = new TextInputBuilder();
		builder.data = {...data};
		return builder;
	}
}

/** Normalize a text input given as data or builder into API data. */
export function textInputToJSON(input: TextInputData | TextInputBuilder): TextInputData {
	return input instanceof TextInputBuilder ? input.toJSON() : input;
}

export type ActionRowComponentResolvable =
	| ButtonData
	| ButtonBuilder
	| StringSelectMenuData
	| StringSelectMenuBuilder
	| TextInputData
	| TextInputBuilder;

/**
 * A fluent builder for an action row: up to 5 buttons, or a single
 * select menu on its own, or — inside a modal — a single text input
 * on its own.
 */
export class ActionRowBuilder {
	private components: ActionRowComponentResolvable[] = [];

	addComponents(...components: ActionRowComponentResolvable[]): this {
		if (this.components.length + components.length > ComponentLimits.ACTION_ROW_MAX_COMPONENTS) {
			throw new RangeError(`An action row can have at most ${ComponentLimits.ACTION_ROW_MAX_COMPONENTS} components`);
		}
		this.components.push(...components);
		return this;
	}

	setComponents(...components: ActionRowComponentResolvable[]): this {
		this.components = [];
		return this.addComponents(...components);
	}

	/** The API payload. A copy: mutating it does not affect the builder. */
	toJSON(): MessageComponentActionRow {
		const components = this.components.map((component) => {
			if (component instanceof StringSelectMenuBuilder) {
				return component.toJSON();
			}
			if (component instanceof ButtonBuilder) {
				return component.toJSON();
			}
			if (component instanceof TextInputBuilder) {
				return component.toJSON();
			}
			return component;
		});
		if (components.length < 1) {
			throw new RangeError('An action row needs at least one component');
		}
		const hasSelect = components.some((component) => component.type === ComponentTypes.STRING_SELECT);
		const hasTextInput = components.some((component) => component.type === ComponentTypes.TEXT_INPUT);
		if ((hasSelect || hasTextInput) && components.length > 1) {
			throw new RangeError('An action row can contain either up to 5 buttons or a single select menu or text input');
		}
		return {type: ComponentTypes.ACTION_ROW, components};
	}

	/** Build one action row from plain data (or return a builder as-is). */
	static from(data: ActionRowData | ActionRowBuilder): ActionRowBuilder {
		if (data instanceof ActionRowBuilder) {
			return data;
		}
		const builder = new ActionRowBuilder();
		builder.components = [...(data.components ?? [])];
		return builder;
	}
}

/** Normalize an action row given as data or builder into API data. */
export function actionRowToJSON(row: ActionRowData | ActionRowBuilder): ActionRowData {
	return row instanceof ActionRowBuilder ? row.toJSON() : row;
}

export type ModalComponentResolvable = ActionRowData | ActionRowBuilder;

/**
 * A fluent builder for a modal: a form the client shows over the app
 * when the bot answers an interaction with `Interaction.showModal`.
 * A modal holds up to 5 action rows, each with a single text input;
 * the submitted values come back as a modal submit interaction
 * (type 5), keyed by each input's `custom_id`.
 */
export class ModalBuilder {
	private data: Partial<ModalPayload> = {};
	private components: ModalComponentResolvable[] = [];

	setCustomId(customId: string): this {
		checkLength('Modal custom_id', customId, 1, ComponentLimits.CUSTOM_ID_MAX_LENGTH);
		this.data.custom_id = customId;
		return this;
	}

	setTitle(title: string): this {
		checkLength('Modal title', title, 1, ComponentLimits.MODAL_TITLE_MAX_LENGTH);
		this.data.title = title;
		return this;
	}

	addComponents(...components: ModalComponentResolvable[]): this {
		if (this.components.length + components.length > ComponentLimits.MODAL_MAX_ACTION_ROWS) {
			throw new RangeError(`A modal can have at most ${ComponentLimits.MODAL_MAX_ACTION_ROWS} action rows`);
		}
		this.components.push(...components);
		return this;
	}

	setComponents(...components: ModalComponentResolvable[]): this {
		this.components = [];
		return this.addComponents(...components);
	}

	/** The API payload. A copy: mutating it does not affect the builder. */
	toJSON(): ModalPayload {
		if (!this.data.custom_id) {
			throw new RangeError('Modals require a custom_id');
		}
		if (!this.data.title) {
			throw new RangeError('Modals require a title');
		}
		if (this.components.length < 1) {
			throw new RangeError('A modal needs at least one action row');
		}
		const components = this.components.map(actionRowToJSON);
		const seenCustomIds = new Set<string>();
		for (const row of components) {
			if (row.components.length !== 1 || !row.components.every((c) => c.type === ComponentTypes.TEXT_INPUT)) {
				throw new RangeError('Modal action rows must each contain a single text input');
			}
			for (const input of row.components) {
				if ('custom_id' in input) {
					if (seenCustomIds.has(input.custom_id)) {
						throw new RangeError(`Duplicate custom_id in modal components: ${input.custom_id}`);
					}
					seenCustomIds.add(input.custom_id);
				}
			}
		}
		return {...this.data, components} as ModalPayload;
	}

	/** Build one modal from plain data (or return a builder as-is). */
	static from(data: ModalData | ModalBuilder): ModalBuilder {
		if (data instanceof ModalBuilder) {
			return data;
		}
		const builder = new ModalBuilder();
		const {components, ...rest} = data;
		builder.data = {...rest};
		builder.components = [...(components ?? [])];
		return builder;
	}
}

/** Normalize a modal given as data or builder into API data. */
export function modalToJSON(modal: ModalData | ModalBuilder): ModalData {
	return modal instanceof ModalBuilder ? modal.toJSON() : modal;
}

/** A fluent builder for a text display: markdown content, like message text. */
export class TextDisplayBuilder {
	private data: Partial<MessageComponentTextDisplay> = {type: ComponentTypes.TEXT_DISPLAY};

	constructor(content?: string) {
		if (content !== undefined) {
			this.setContent(content);
		}
	}

	setContent(content: string): this {
		checkLength('Text display content', content, 1, ComponentLimits.TEXT_DISPLAY_MAX_LENGTH);
		this.data.content = content;
		return this;
	}

	/** The API payload. A copy: mutating it does not affect the builder. */
	toJSON(): MessageComponentTextDisplay {
		if (!this.data.content) {
			throw new RangeError('Text displays require content');
		}
		return {...this.data} as MessageComponentTextDisplay;
	}

	/** Build one text display from plain data (or return a builder as-is). */
	static from(data: TextDisplayData | TextDisplayBuilder): TextDisplayBuilder {
		if (data instanceof TextDisplayBuilder) {
			return data;
		}
		const builder = new TextDisplayBuilder();
		builder.data = {...data};
		return builder;
	}
}

/** Normalize a text display given as data or builder into API data. */
export function textDisplayToJSON(display: TextDisplayData | TextDisplayBuilder): TextDisplayData {
	return display instanceof TextDisplayBuilder ? display.toJSON() : display;
}

/** A fluent builder for a separator: spacing with an optional divider line. */
export class SeparatorBuilder {
	private data: Partial<MessageComponentSeparator> = {type: ComponentTypes.SEPARATOR};

	setDivider(divider = true): this {
		this.data.divider = divider;
		return this;
	}

	setSpacing(spacing: SeparatorSpacing): this {
		this.data.spacing = spacing;
		return this;
	}

	/** The API payload. A copy: mutating it does not affect the builder. */
	toJSON(): MessageComponentSeparator {
		return {...this.data} as MessageComponentSeparator;
	}

	/** Build one separator from plain data (or return a builder as-is). */
	static from(data: SeparatorData | SeparatorBuilder): SeparatorBuilder {
		if (data instanceof SeparatorBuilder) {
			return data;
		}
		const builder = new SeparatorBuilder();
		builder.data = {...data};
		return builder;
	}
}

/** Normalize a separator given as data or builder into API data. */
export function separatorToJSON(separator: SeparatorData | SeparatorBuilder): SeparatorData {
	return separator instanceof SeparatorBuilder ? separator.toJSON() : separator;
}

export type ContainerComponentResolvable =
	| ActionRowData
	| ActionRowBuilder
	| TextDisplayData
	| TextDisplayBuilder
	| SeparatorData
	| SeparatorBuilder;

/**
 * A fluent builder for a container: action rows, text displays and
 * separators grouped behind an accent color. Containers cannot
 * contain other containers.
 */
export class ContainerBuilder {
	private data: Partial<MessageComponentContainer> = {type: ComponentTypes.CONTAINER, accent_color: null};
	private components: ContainerComponentResolvable[] = [];

	/** Color as an integer, a `#RRGGBB` / `RRGGBB` hex string, or null for no accent. */
	setAccentColor(color: number | string | null): this {
		if (color === null) {
			this.data.accent_color = null;
		} else if (typeof color === 'string') {
			const hex = color.replace(/^#/, '');
			if (!/^[0-9a-fA-F]{6}$/.test(hex)) {
				throw new RangeError(`Invalid container accent color: ${color}`);
			}
			this.data.accent_color = Number.parseInt(hex, 16);
		} else {
			this.data.accent_color = color;
		}
		return this;
	}

	setSpoiler(spoiler = true): this {
		this.data.spoiler = spoiler;
		return this;
	}

	addComponents(...components: ContainerComponentResolvable[]): this {
		for (const component of components) {
			if (component instanceof ContainerBuilder || (component as {type?: number}).type === ComponentTypes.CONTAINER) {
				throw new RangeError('Containers cannot contain other containers');
			}
		}
		this.components.push(...components);
		return this;
	}

	setComponents(...components: ContainerComponentResolvable[]): this {
		this.components = [];
		return this.addComponents(...components);
	}

	/** The API payload. A copy: mutating it does not affect the builder. */
	toJSON(): MessageComponentContainer {
		if (this.components.length < 1) {
			throw new RangeError('A container needs at least one component');
		}
		const components = this.components.map((component) => {
			if (component instanceof ActionRowBuilder) {
				return component.toJSON();
			}
			if (component instanceof TextDisplayBuilder) {
				return component.toJSON();
			}
			if (component instanceof SeparatorBuilder) {
				return component.toJSON();
			}
			return component;
		});
		return {...this.data, components} as MessageComponentContainer;
	}

	/** Build one container from plain data (or return a builder as-is). */
	static from(data: ContainerData | ContainerBuilder): ContainerBuilder {
		if (data instanceof ContainerBuilder) {
			return data;
		}
		const builder = new ContainerBuilder();
		const {components, ...rest} = data;
		builder.data = {...rest};
		builder.components = [...(components ?? [])];
		return builder;
	}
}

/** Normalize a container given as data or builder into API data. */
export function containerToJSON(container: ContainerData | ContainerBuilder): ContainerData {
	return container instanceof ContainerBuilder ? container.toJSON() : container;
}

/** Anything accepted where a message's top-level components go: a builder or its data. */
export type ComponentResolvable =
	| ActionRowBuilder
	| ContainerBuilder
	| TextDisplayBuilder
	| SeparatorBuilder
	| MessageComponentTopLevel;

/** Normalize a top-level component given as data or builder into API data. */
export function componentToJSON(component: ComponentResolvable): MessageComponentTopLevel {
	if (component instanceof ActionRowBuilder) {
		return component.toJSON();
	}
	if (component instanceof ContainerBuilder) {
		return component.toJSON();
	}
	if (component instanceof TextDisplayBuilder) {
		return component.toJSON();
	}
	if (component instanceof SeparatorBuilder) {
		return component.toJSON();
	}
	return component;
}
