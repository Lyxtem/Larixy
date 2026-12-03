// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GatewayHandlerContext} from '@app/features/gateway/events/EventRouter';
import {InteractionModal} from '@app/features/messaging/components/modals/InteractionModal';
import InteractionState from '@app/features/messaging/state/InteractionState';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {createElement} from 'react';

export interface ModalTextInputComponent {
	type: 4;
	custom_id: string;
	/** 1 for a single-line input, 2 for a paragraph (multi-line) input. */
	style: number;
	label: string;
	min_length?: number;
	max_length?: number;
	required?: boolean;
	value?: string;
	placeholder?: string;
}

export interface ModalActionRowComponent {
	type: 1;
	components: ModalTextInputComponent[];
}

export interface InteractionModalCreatePayload {
	interaction_id: string;
	modal_id: string;
	custom_id: string;
	title: string;
	components: ModalActionRowComponent[];
	channel_id: string;
	guild_id?: string;
	/** Display name of the application (bot or webhook) that will receive the submission, when the API could resolve it. */
	application_name?: string;
}

/**
 * A bot or native handler asked this client to open a modal (a Components V2
 * form). The request is delivered only to the sessions of the user who
 * interacted. The modal is opened through the app-wide modal system; the
 * submission goes back to the API as a type 5 interaction and the response
 * arrives through the regular message flows.
 */
export function handleInteractionModalCreate(
	data: InteractionModalCreatePayload,
	_context: GatewayHandlerContext,
): void {
	if (!data?.modal_id || !data.custom_id || !data.title) return;
	if (!Array.isArray(data.components) || data.components.length === 0) return;
	const hasTextInput = data.components.some(
		(row) => Array.isArray(row?.components) && row.components.some((component) => component?.type === 4),
	);
	if (!hasTextInput) return;
	// Opening the modal is the interaction's visible effect: without this,
	// InteractionState would report the interaction as failed while the
	// user is still filling in the form.
	InteractionState.noteModalReceived(data.channel_id);
	ModalCommands.push(ModalCommands.modal(() => createElement(InteractionModal, {payload: data})));
}
