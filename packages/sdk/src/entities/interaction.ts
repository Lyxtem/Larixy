// SPDX-License-Identifier: Apache-2.0

import {
	type ComponentResolvable,
	componentToJSON,
	type ModalBuilder,
	type ModalData,
	modalToJSON,
} from '../builders/components';
import {type EmbedBuilder, embedToJSON} from '../builders/embed';
import type {InteractionCallbackData} from '../rest/resources/interactions';
import type {RichEmbedRequest} from '../types/api.generated';
import {ComponentMessageFlags, ComponentTypes} from '../types/components';
import {
	InteractionCallbackTypes,
	type InteractionCreatePayload,
	InteractionTypes,
	type MessageCreatePayload,
} from '../types/gateway';
import type {Snowflake} from '../types/index';
import {BaseEntity} from './base';
import {GuildMember} from './member';
import {Message} from './message';
import {User} from './user';

/**
 * What an interaction response accepts: a string, or a body whose
 * embeds and components may be builders. `ephemeral: true` marks the
 * response with the EPHEMERAL flag: only the user who interacted can
 * see it, and it is never persisted to the channel.
 */
export interface InteractionResponseOptions {
	content?: string | null;
	embeds?: Array<RichEmbedRequest | EmbedBuilder>;
	components?: ComponentResolvable[];
	flags?: number;
	ephemeral?: boolean;
}

export type InteractionReplyOptions = string | InteractionResponseOptions;

/** What an interaction update accepts: a reply body without the ephemeral flag. */
export type InteractionUpdateOptions = string | Omit<InteractionResponseOptions, 'ephemeral'>;

export function normalizeInteractionResponse(options: InteractionReplyOptions): InteractionCallbackData {
	if (typeof options === 'string') {
		return {content: options};
	}
	const {embeds, components, ephemeral, flags, ...rest} = options;
	// Flags are only sent when the caller asked for some (or for an
	// ephemeral response): an edit with flags: 0 would clear the flags
	// the message already has.
	const resolvedFlags =
		flags === undefined && !ephemeral ? undefined : (flags ?? 0) | (ephemeral ? ComponentMessageFlags.EPHEMERAL : 0);
	return {
		...rest,
		embeds: embeds?.map(embedToJSON),
		components: components?.map(componentToJSON),
		...(resolvedFlags !== undefined ? {flags: resolvedFlags} : {}),
	};
}

/**
 * An interaction: a user used a button or a select menu on one of the
 * bot's messages (type 3), or submitted a modal the bot opened
 * (type 5, see `isModalSubmit` and `fields`). Received through the
 * client's `interactionCreate` event.
 *
 * The bot answers exactly once through `reply`, `deferReply`,
 * `deferUpdate`, `update` or `showModal`; afterwards it can
 * `editReply` and send `followUp` messages while the interaction
 * token lives (15 minutes). The helpers call the interaction
 * endpoints with the interaction's own id and token — no bot token
 * is involved, by design.
 */
export class Interaction extends BaseEntity<InteractionCreatePayload> {
	get id(): Snowflake {
		return this.raw.id;
	}

	/** The interaction token: the credential of the interaction endpoints. */
	get token(): string {
		return this.raw.token;
	}

	/** The interaction type: 3 (message component) or 5 (modal submit). */
	get type(): number {
		return this.raw.type;
	}

	/** The custom_id of the component that was used, or of the submitted modal. */
	get customId(): string {
		return this.raw.data.custom_id;
	}

	/**
	 * The type of the component that was used: 2 (button) or 3 (string
	 * select). Modal submit interactions (type 5) carry no
	 * `component_type`, so this is `undefined` for them.
	 */
	get componentType(): number | undefined {
		return 'component_type' in this.raw.data ? this.raw.data.component_type : undefined;
	}

	/**
	 * The chosen option values of a select menu interaction; empty for
	 * buttons and for modal submits (whose data carries no `values`).
	 */
	get values(): string[] {
		return 'values' in this.raw.data ? (this.raw.data.values ?? []) : [];
	}

	/**
	 * The submitted text input values of a modal submit interaction,
	 * keyed by each input's `custom_id`, in row order. Empty for
	 * component interactions (type 3).
	 */
	get fields(): Map<string, string> {
		const fields = new Map<string, string>();
		if ('components' in this.raw.data) {
			for (const row of this.raw.data.components) {
				for (const component of row.components) {
					if (component.type === ComponentTypes.TEXT_INPUT && component.value !== undefined) {
						fields.set(component.custom_id, component.value);
					}
				}
			}
		}
		return fields;
	}

	/** The value a modal's text input was submitted with, or `undefined` when absent. */
	getTextInputValue(customId: string): string | undefined {
		return this.fields.get(customId);
	}

	get channelId(): Snowflake {
		return this.raw.channel_id;
	}

	get guildId(): Snowflake | undefined {
		return this.raw.guild_id ?? undefined;
	}

	get messageId(): Snowflake {
		return this.raw.message.id;
	}

	/** The message that carries the component, wrapped. */
	get message(): Message {
		return new Message(this.client, this.raw.message as MessageCreatePayload);
	}

	/** The user who used the component, wrapped (and cached). */
	get user(): User {
		const user = new User(this.client, this.raw.user);
		this.client.cache.users.set(user.id, user);
		return user;
	}

	/** The interacting user's membership in the guild, when the payload carries it. */
	get member(): GuildMember | null {
		if (!this.raw.member || !this.guildId) {
			return null;
		}
		return new GuildMember(this.client, this.raw.member, this.guildId);
	}

	isButton(): boolean {
		return this.componentType === ComponentTypes.BUTTON;
	}

	isStringSelect(): boolean {
		return this.componentType === ComponentTypes.STRING_SELECT;
	}

	/** Whether this interaction is a modal submission (type 5); read its values through `fields`. */
	isModalSubmit(): boolean {
		return this.type === InteractionTypes.MODAL_SUBMIT;
	}

	/**
	 * Answer with a message in the channel (callback type 4). With
	 * `ephemeral: true` the message is only visible to the user who
	 * interacted. The created message itself arrives over the gateway
	 * as a normal MESSAGE_CREATE (or not at all, when ephemeral); use
	 * `editReply` to change it afterwards.
	 */
	async reply(options: InteractionReplyOptions): Promise<void> {
		await this.client.rest.interactions.callback(this.id, this.token, {
			type: InteractionCallbackTypes.CHANNEL_MESSAGE_WITH_SOURCE,
			data: normalizeInteractionResponse(options),
		});
	}

	/**
	 * Acknowledge without answering yet (callback type 5): the response
	 * stays pending until `editReply` creates it. A deferral carries no
	 * payload, so an ephemeral answer cannot start deferred — use
	 * `reply` with `ephemeral: true` for those.
	 */
	async deferReply(): Promise<void> {
		await this.client.rest.interactions.callback(this.id, this.token, {
			type: InteractionCallbackTypes.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
		});
	}

	/** Acknowledge without touching the original message (callback type 6), for a later `editReply`. */
	async deferUpdate(): Promise<void> {
		await this.client.rest.interactions.callback(this.id, this.token, {
			type: InteractionCallbackTypes.DEFERRED_UPDATE_MESSAGE,
		});
	}

	/** Answer by editing the message that carries the component (callback type 7). */
	async update(options: InteractionUpdateOptions): Promise<void> {
		await this.client.rest.interactions.callback(this.id, this.token, {
			type: InteractionCallbackTypes.UPDATE_MESSAGE,
			data: normalizeInteractionResponse(options),
		});
	}

	/**
	 * Answer by opening a modal (callback type 9): a form with text
	 * inputs the client shows over the app. Like `reply`, this is the
	 * one initial response to the interaction. When the user submits
	 * the modal, a new interaction of type 5 arrives; read its values
	 * through `fields` / `getTextInputValue`.
	 *
	 * The modal payload is normalized by `modalToJSON` (builders to
	 * API data), NOT by `normalizeInteractionResponse`: that helper
	 * builds message payloads, while the type 9 callback's `data` is
	 * the modal object itself, so it is deliberately exempt from it.
	 */
	async showModal(modal: ModalBuilder | ModalData): Promise<void> {
		await this.client.rest.interactions.callback(this.id, this.token, {
			type: InteractionCallbackTypes.MODAL,
			data: modalToJSON(modal),
		});
	}

	/**
	 * Edit the initial response (@original): the message `reply` sent,
	 * the one a deferral creates on first edit, or the original message
	 * for update-type responses. Returns the edited message.
	 */
	async editReply(options: InteractionReplyOptions): Promise<Message> {
		const edited = await this.client.rest.interactions.editOriginal(
			this.id,
			this.token,
			normalizeInteractionResponse(options),
		);
		return new Message(this.client, edited as MessageCreatePayload);
	}

	/**
	 * Send an additional message into the interaction's channel
	 * (requires an initial response first). Accepts `ephemeral: true`
	 * like `reply`.
	 */
	async followUp(options: InteractionReplyOptions): Promise<Message> {
		const sent = await this.client.rest.interactions.followUp(
			this.id,
			this.token,
			normalizeInteractionResponse(options),
		);
		return new Message(this.client, sent as MessageCreatePayload);
	}
}
