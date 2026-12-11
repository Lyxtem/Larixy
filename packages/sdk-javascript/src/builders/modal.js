// SPDX-License-Identifier: Apache-2.0

import {ComponentTypes, TextInputStyles} from '../types/index.js';

/**
 * Builders for modals: a modal is opened as the answer to an
 * interaction (`interaction.showModal(modal)`), carries 1 to 5 text
 * inputs, and comes back as a modal submit interaction whose values
 * are read with `interaction.getTextInputValue(customId)`.
 *
 * On the wire a modal's `components` are action rows (type 1), each
 * holding exactly one text input, and the input itself carries its
 * `label` — as implemented by the API (verified against main
 * `a1257cc`). There is no label-wrapper component.
 */
export class TextInputBuilder {
	#data = {type: ComponentTypes.TextInput, style: TextInputStyles.Short};

	setCustomId(customId) {
		if (typeof customId !== 'string' || customId.length < 1 || customId.length > 100) {
			throw new RangeError('custom_id must be a string of 1 to 100 characters');
		}
		this.#data.custom_id = customId;
		return this;
	}

	/** The label shown above the input in the modal (at most 45 characters). */
	setLabel(label) {
		if (typeof label !== 'string' || label.length > 45) {
			throw new RangeError('Text input label must be at most 45 characters');
		}
		this.#data.label = label;
		return this;
	}

	/** TextInputStyles.Short (1, one line) or TextInputStyles.Paragraph (2, multiline). */
	setStyle(style) {
		this.#data.style = style;
		return this;
	}

	setMinLength(minLength) {
		this.#data.min_length = minLength;
		return this;
	}

	setMaxLength(maxLength) {
		this.#data.max_length = maxLength;
		return this;
	}

	/**
	 * Required inputs must be filled before the modal can be submitted.
	 * Optional inputs may be left empty (the submit then carries an
	 * empty value for them).
	 */
	setRequired(required = true) {
		this.#data.required = required;
		return this;
	}

	/** Pre-filled value (at most 4000 characters). */
	setValue(value) {
		this.#data.value = value;
		return this;
	}

	setPlaceholder(placeholder) {
		if (typeof placeholder !== 'string' || placeholder.length > 100) {
			throw new RangeError('Text input placeholder must be at most 100 characters');
		}
		this.#data.placeholder = placeholder;
		return this;
	}

	get customId() {
		return this.#data.custom_id;
	}

	get label() {
		return this.#data.label;
	}

	/** The bare text input component. */
	toJSON() {
		if (!this.#data.custom_id) {
			throw new RangeError('A text input requires a custom_id');
		}
		return {...this.#data};
	}

	/** The component as it travels inside a modal: the input in its own action row. */
	toActionRowJSON() {
		return {type: ComponentTypes.ActionRow, components: [this.toJSON()]};
	}

	static from(data) {
		if (data instanceof TextInputBuilder) {
			return data;
		}
		const builder = new TextInputBuilder();
		builder.#data = {...data, type: ComponentTypes.TextInput};
		return builder;
	}
}

/** A modal dialog: title plus 1 to 5 text inputs. */
export class ModalBuilder {
	#data = {};
	#inputs = [];

	setCustomId(customId) {
		if (typeof customId !== 'string' || customId.length < 1 || customId.length > 100) {
			throw new RangeError('custom_id must be a string of 1 to 100 characters');
		}
		this.#data.custom_id = customId;
		return this;
	}

	/** At most 45 characters. */
	setTitle(title) {
		if (typeof title !== 'string' || title.length > 45) {
			throw new RangeError('Modal title must be at most 45 characters');
		}
		this.#data.title = title;
		return this;
	}

	/** Add a text input (a TextInputBuilder, or raw data for one). */
	addTextInput(input) {
		if (this.#inputs.length >= 5) {
			throw new RangeError('A modal holds at most 5 text inputs');
		}
		this.#inputs.push(TextInputBuilder.from(input));
		return this;
	}

	addTextInputs(...inputs) {
		for (const input of inputs) {
			this.addTextInput(input);
		}
		return this;
	}

	setTextInputs(...inputs) {
		this.#inputs = [];
		return this.addTextInputs(...inputs);
	}

	toJSON() {
		if (!this.#data.custom_id) {
			throw new RangeError('A modal requires a custom_id');
		}
		if (!this.#data.title) {
			throw new RangeError('A modal requires a title');
		}
		if (this.#inputs.length === 0) {
			throw new RangeError('A modal requires at least one text input');
		}
		return {...this.#data, components: this.#inputs.map((input) => input.toActionRowJSON())};
	}

	static from(data) {
		if (data instanceof ModalBuilder) {
			return data;
		}
		const builder = new ModalBuilder();
		builder.#data = {custom_id: data.custom_id, title: data.title};
		for (const component of data.components ?? []) {
			// On the wire each input travels in its own action row; a
			// bare text input is accepted too, for convenience.
			const input = component?.type === ComponentTypes.ActionRow ? component.components?.[0] : component;
			if (input) {
				builder.addTextInput(input);
			}
		}
		return builder;
	}
}

/** Normalize a modal given as data or builder into API data. */
export function modalToJSON(modal) {
	return modal instanceof ModalBuilder ? modal.toJSON() : modal;
}
