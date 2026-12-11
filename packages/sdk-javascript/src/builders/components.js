// SPDX-License-Identifier: Apache-2.0

import {ButtonStyles, ComponentTypes} from '../types/index.js';

/**
 * Builders for message components (Components V2). The wire format is
 * Larixy's component tree, as implemented by the API (verified
 * against main `a1257cc`): numeric `type` per component, `custom_id`
 * on interactive ones, action rows on top.
 *
 * Builders are accepted anywhere a message body takes `components`
 * (channel.send, message.reply, interaction answers, webhook execute).
 */

function assertCustomId(customId) {
	if (typeof customId !== 'string' || customId.length < 1 || customId.length > 100) {
		throw new RangeError('custom_id must be a string of 1 to 100 characters');
	}
}

/** A clickable button. Non-link styles require a custom_id; the Link style requires a url. */
export class ButtonBuilder {
	#data = {type: ComponentTypes.Button, style: ButtonStyles.Primary};

	setCustomId(customId) {
		assertCustomId(customId);
		this.#data.custom_id = customId;
		return this;
	}

	setLabel(label) {
		if (typeof label !== 'string' || label.length > 80) {
			throw new RangeError('Button label must be at most 80 characters');
		}
		this.#data.label = label;
		return this;
	}

	/** One of ButtonStyles (1 Primary, 2 Secondary, 3 Success, 4 Danger, 5 Link). */
	setStyle(style) {
		this.#data.style = style;
		return this;
	}

	/** A partial emoji: {name} for unicode, {id, name} for custom. */
	setEmoji(emoji) {
		this.#data.emoji = emoji;
		return this;
	}

	/** Required for the Link style; forbidden on interactive styles. */
	setURL(url) {
		this.#data.url = url;
		return this;
	}

	setDisabled(disabled = true) {
		this.#data.disabled = disabled;
		return this;
	}

	toJSON() {
		const data = {...this.#data};
		if (data.style === ButtonStyles.Link) {
			if (!data.url) {
				throw new RangeError('A link button requires a url');
			}
			if (data.custom_id !== undefined) {
				throw new RangeError('A link button cannot carry a custom_id');
			}
		} else if (!data.custom_id) {
			throw new RangeError('An interactive button requires a custom_id');
		}
		return data;
	}

	static from(data) {
		if (data instanceof ButtonBuilder) {
			return data;
		}
		const builder = new ButtonBuilder();
		builder.#data = {...data, type: ComponentTypes.Button};
		return builder;
	}
}

/** A string select menu: the developer supplies the options. */
export class SelectMenuBuilder {
	#data = {type: ComponentTypes.StringSelect, options: []};

	setCustomId(customId) {
		assertCustomId(customId);
		this.#data.custom_id = customId;
		return this;
	}

	setPlaceholder(placeholder) {
		if (typeof placeholder !== 'string' || placeholder.length > 150) {
			throw new RangeError('Select placeholder must be at most 150 characters');
		}
		this.#data.placeholder = placeholder;
		return this;
	}

	setMinValues(minValues) {
		this.#data.min_values = minValues;
		return this;
	}

	setMaxValues(maxValues) {
		this.#data.max_values = maxValues;
		return this;
	}

	setDisabled(disabled = true) {
		this.#data.disabled = disabled;
		return this;
	}

	/**
	 * One option: {label, value, description?, emoji?, default?}.
	 * Label and value are at most 100 characters each; at most 25 options.
	 */
	addOption(option) {
		if (this.#data.options.length >= 25) {
			throw new RangeError('A select menu holds at most 25 options');
		}
		if (typeof option?.label !== 'string' || option.label.length > 100) {
			throw new RangeError('Select option label must be at most 100 characters');
		}
		if (typeof option?.value !== 'string' || option.value.length > 100) {
			throw new RangeError('Select option value must be at most 100 characters');
		}
		this.#data.options.push({...option});
		return this;
	}

	addOptions(...options) {
		for (const option of options) {
			this.addOption(option);
		}
		return this;
	}

	setOptions(...options) {
		this.#data.options = [];
		return this.addOptions(...options);
	}

	toJSON() {
		if (!this.#data.custom_id) {
			throw new RangeError('A select menu requires a custom_id');
		}
		if (this.#data.options.length === 0) {
			throw new RangeError('A select menu requires at least one option');
		}
		return {...this.#data, options: this.#data.options.map((option) => ({...option}))};
	}

	static from(data) {
		if (data instanceof SelectMenuBuilder) {
			return data;
		}
		const builder = new SelectMenuBuilder();
		builder.#data = {...data, type: ComponentTypes.StringSelect, options: [...(data.options ?? [])]};
		return builder;
	}
}

/** Alias matching the name most bot developers look for first. */
export const StringSelectMenuBuilder = SelectMenuBuilder;

/** A row of components: up to 5 buttons, or a single select menu. */
export class ActionRowBuilder {
	#components = [];

	addComponents(...components) {
		this.#components.push(...components);
		return this;
	}

	setComponents(...components) {
		this.#components = [...components];
		return this;
	}

	get components() {
		return [...this.#components];
	}

	toJSON() {
		if (this.#components.length === 0) {
			throw new RangeError('An action row requires at least one component');
		}
		if (this.#components.length > 5) {
			throw new RangeError('An action row holds at most 5 components');
		}
		const components = this.#components.map(componentToJSON);
		if (components.length > 1 && components.some((c) => c?.type === ComponentTypes.StringSelect)) {
			throw new RangeError('A select menu must be the only component in its action row');
		}
		return {type: ComponentTypes.ActionRow, components};
	}

	static from(data) {
		if (data instanceof ActionRowBuilder) {
			return data;
		}
		const builder = new ActionRowBuilder();
		builder.#components = [...(data.components ?? [])];
		return builder;
	}
}

/** A block of markdown text (Components V2 layout). */
export class TextDisplayBuilder {
	#data = {type: ComponentTypes.TextDisplay};

	setContent(content) {
		this.#data.content = content;
		return this;
	}

	toJSON() {
		if (typeof this.#data.content !== 'string' || this.#data.content.length === 0) {
			throw new RangeError('A text display requires content');
		}
		return {...this.#data};
	}

	static from(data) {
		if (data instanceof TextDisplayBuilder) {
			return data;
		}
		const builder = new TextDisplayBuilder();
		builder.#data = {...data, type: ComponentTypes.TextDisplay};
		return builder;
	}
}

/** A visual separator (Components V2 layout). */
export class SeparatorBuilder {
	#data = {type: ComponentTypes.Separator};

	/** Whether to draw the divider line. */
	setDivider(divider = true) {
		this.#data.divider = divider;
		return this;
	}

	/** 1 = small, 2 = large. */
	setSpacing(spacing) {
		this.#data.spacing = spacing;
		return this;
	}

	toJSON() {
		return {...this.#data};
	}

	static from(data) {
		if (data instanceof SeparatorBuilder) {
			return data;
		}
		const builder = new SeparatorBuilder();
		builder.#data = {...data, type: ComponentTypes.Separator};
		return builder;
	}
}

/** A grouped container of layout/interactive components (Components V2). */
export class ContainerBuilder {
	#data = {type: ComponentTypes.Container};
	#components = [];

	addComponents(...components) {
		this.#components.push(...components);
		return this;
	}

	setComponents(...components) {
		this.#components = [...components];
		return this;
	}

	/** Accent color as an integer, or a `#RRGGBB` hex string. */
	setAccentColor(color) {
		if (typeof color === 'string') {
			const hex = color.replace(/^#/, '');
			if (!/^[0-9a-fA-F]{6}$/.test(hex)) {
				throw new RangeError(`Invalid accent color: ${color}`);
			}
			this.#data.accent_color = Number.parseInt(hex, 16);
		} else {
			this.#data.accent_color = color;
		}
		return this;
	}

	setSpoiler(spoiler = true) {
		this.#data.spoiler = spoiler;
		return this;
	}

	toJSON() {
		return {...this.#data, components: this.#components.map(componentToJSON)};
	}

	static from(data) {
		if (data instanceof ContainerBuilder) {
			return data;
		}
		const builder = new ContainerBuilder();
		const {components, ...rest} = data;
		builder.#data = {...rest, type: ComponentTypes.Container};
		builder.#components = [...(components ?? [])];
		return builder;
	}
}

/** Anything with a toJSON (a builder) becomes API data; raw objects pass through. */
export function componentToJSON(component) {
	if (component && typeof component.toJSON === 'function') {
		return component.toJSON();
	}
	return component;
}

/** Normalize a components array (builders or raw objects) into API data. */
export function componentsToJSON(components) {
	if (components === undefined) {
		return undefined;
	}
	return components.map(componentToJSON);
}
