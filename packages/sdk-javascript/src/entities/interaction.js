// SPDX-License-Identifier: Apache-2.0

import {InteractionCallbackTypes, InteractionTypes, MessageFlags} from '../types/index.js';
import {BaseEntity} from './base.js';
import {GuildMember} from './member.js';
import {Message, normalizeSendOptions} from './message.js';
import {User} from './user.js';

// The string select (3) is the only select menu type the API has:
// there are no user/role/mentionable/channel selects.
const SELECT_COMPONENT_TYPES = new Set([3]);

/**
 * An interaction: a button click, a select menu choice, or a modal
 * submit, delivered by the gateway as INTERACTION_CREATE.
 *
 * An interaction takes exactly ONE initial response:
 *   reply()      — a new message (optionally ephemeral)
 *   deferReply() — "thinking" state; the answer lands via editReply()
 *   deferUpdate()— silent ack; the source message stays untouched
 *   update()     — edit the message that carried the component
 *   showModal()  — open a modal (not valid for a modal submit)
 *
 * After the initial response, editReply() edits it and followUp()
 * sends more messages, while the interaction token lives (15 min).
 * The token is the credential for all of this; no bot token is sent.
 */
export class Interaction extends BaseEntity {
	#responded = false;
	#deferred = false;

	get id() {
		return this.raw.id;
	}

	/** The continuation token: the credential for every response route. */
	get token() {
		return this.raw.token;
	}

	/** One of InteractionTypes (1 ping, 2 command, 3 component, 4 autocomplete, 5 modal submit). */
	get type() {
		return this.raw.type;
	}

	get applicationId() {
		return this.raw.application_id;
	}

	get guildId() {
		return this.raw.guild_id ?? undefined;
	}

	get channelId() {
		return this.raw.channel_id ?? undefined;
	}

	/** The custom_id of the component that was used, or of the submitted modal. */
	get customId() {
		return this.raw.data?.custom_id;
	}

	/** The component type of the control that was used (2 button, 3 string select, ...). */
	get componentType() {
		return this.raw.data?.component_type;
	}

	/** The chosen values of a select menu interaction. */
	get values() {
		return this.raw.data?.values ?? [];
	}

	/** The message that carried the component, when the payload includes it. */
	get message() {
		return this.raw.message ? new Message(this.client, this.raw.message) : null;
	}

	/** The user who interacted. */
	get user() {
		const raw = this.raw.user ?? this.raw.member?.user;
		return raw ? new User(this.client, raw) : null;
	}

	/** The guild member who interacted (null in DMs). */
	get member() {
		if (!this.raw.member || !this.guildId) {
			return null;
		}
		return new GuildMember(this.client, this.raw.member, this.guildId);
	}

	/** True once the initial response has been sent. */
	get responded() {
		return this.#responded;
	}

	/** True when the initial response was a defer (type 5 or 6). */
	get deferred() {
		return this.#deferred;
	}

	isMessageComponent() {
		return this.type === InteractionTypes.MessageComponent;
	}

	isModalSubmit() {
		return this.type === InteractionTypes.ModalSubmit;
	}

	isButton() {
		return this.isMessageComponent() && this.componentType === 2;
	}

	isSelectMenu() {
		return this.isMessageComponent() && SELECT_COMPONENT_TYPES.has(this.componentType);
	}

	/** Alias matching the TypeScript SDK's name for the same check. */
	isStringSelect() {
		return this.isSelectMenu();
	}

	// --- modal submit values ---

	/**
	 * The submitted fields of a modal submit, flattened across the
	 * action rows that carry them: a Map of custom_id to the raw
	 * field component ({type, custom_id, value} for text inputs —
	 * the only fields a modal can hold).
	 */
	get fields() {
		const map = new Map();
		const walk = (components) => {
			for (const component of components ?? []) {
				if (!component || typeof component !== 'object') {
					continue;
				}
				if (component.type === 1 && Array.isArray(component.components)) {
					walk(component.components);
				} else if (component.custom_id) {
					map.set(component.custom_id, component);
				}
			}
		};
		walk(this.raw.data?.components);
		return map;
	}

	/** The value a text input was submitted with (undefined when absent). */
	getTextInputValue(customId) {
		return this.fields.get(customId)?.value;
	}

	// --- initial responses (exactly one per interaction) ---

	/** Answer with a new message. `ephemeral: true` shows it only to the user who interacted. */
	async reply(options) {
		await this.#respond(InteractionCallbackTypes.ChannelMessageWithSource, normalizeInteractionData(options));
	}

	/**
	 * Acknowledge now and answer later with editReply(). A deferred
	 * response carries no payload, so it cannot start out ephemeral.
	 */
	async deferReply() {
		await this.#respond(InteractionCallbackTypes.DeferredChannelMessageWithSource);
		this.#deferred = true;
	}

	/** Acknowledge silently; the source message is left untouched. */
	async deferUpdate() {
		await this.#respond(InteractionCallbackTypes.DeferredUpdateMessage);
		this.#deferred = true;
	}

	/** Edit the message that carried the component, in place. */
	async update(options) {
		await this.#respond(InteractionCallbackTypes.UpdateMessage, normalizeInteractionData(options));
	}

	/** Open a modal for the user who interacted. Accepts a ModalBuilder or raw modal data. */
	async showModal(modal) {
		if (this.isModalSubmit()) {
			throw new Error('A modal submit cannot be answered with another modal');
		}
		await this.#respond(InteractionCallbackTypes.Modal, modal);
	}

	async #respond(type, data) {
		if (this.#responded) {
			throw new Error('This interaction has already been responded to');
		}
		await this.client.rest.interactions.callback(this.id, this.token, data === undefined ? {type} : {type, data});
		this.#responded = true;
	}

	// --- after the initial response (token valid for 15 minutes) ---

	/** Edit the original response message. */
	async editReply(options) {
		const raw = await this.client.rest.interactions.editOriginal(this.id, this.token, normalizeSendOptions(options));
		return raw && typeof raw === 'object' && raw.id ? new Message(this.client, raw) : raw;
	}

	/** Send an additional message tied to this interaction. */
	async followUp(options) {
		const raw = await this.client.rest.interactions.followUp(this.id, this.token, normalizeInteractionData(options));
		return raw && typeof raw === 'object' && raw.id ? new Message(this.client, raw) : raw;
	}
}

/** A modal submit interaction (type 5): the answer to a modal the bot opened. */
export class ModalSubmitInteraction extends Interaction {
	/** Submitted text input values, as a plain object keyed by custom_id. */
	get textValues() {
		const values = {};
		for (const [customId, field] of this.fields) {
			if (typeof field.value === 'string') {
				values[customId] = field.value;
			}
		}
		return values;
	}
}

/**
 * Normalize an interaction message body: a string becomes content,
 * and the ergonomic `ephemeral: true` becomes the EPHEMERAL flag.
 * Builders in embeds/components are serialized downstream.
 */
export function normalizeInteractionData(options) {
	const body = typeof options === 'string' ? {content: options} : {...options};
	if (body.ephemeral) {
		body.flags = (body.flags ?? 0) | MessageFlags.Ephemeral;
	}
	delete body.ephemeral;
	return body;
}
