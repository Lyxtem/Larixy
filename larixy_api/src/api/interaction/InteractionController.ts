// SPDX-License-Identifier: AGPL-3.0-or-later

import {viewerFromCtx} from '@app/api/experiment/ChannelThreadsGate';
import {LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {OpenAPI} from '@app/api/middleware/ResponseTypeMiddleware';
import {RateLimitConfigs} from '@app/api/RateLimitConfig';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {InteractionTypes} from '@larixy/constants/src/InteractionConstants';
import {
	InteractionCallbackRequestSchema,
	InteractionCreateRequestSchema,
	InteractionFollowupRequestSchema,
	InteractionIdTokenParam,
	InteractionOriginalMessageUpdateSchema,
} from '@larixy/schema/src/domains/interaction/InteractionSchemas';
import {MessageResponseSchema} from '@larixy/schema/src/domains/message/MessageResponseSchemas';

export function InteractionController(app: HonoApp) {
	// A human user clicked a component on a message (type 3) or submitted
	// a modal that was opened for them (type 5). Creates the interaction
	// and delivers it to the application (bot) over the gateway, or to a
	// native in-process handler for system messages with `larixy:` custom
	// ids. Returns 204: the application's answer arrives asynchronously
	// through the interaction callback endpoints.
	app.post(
		'/interactions',
		RateLimitMiddleware(RateLimitConfigs.INTERACTION_CREATE),
		LoginRequired,
		OpenAPI({
			operationId: 'create_interaction',
			summary: 'Create an interaction',
			description:
				'Records an interaction by the current user and dispatches it to the application that authored the message: a message component interaction (type 3) or a modal submission (type 5, validated against the pending modal session). Bot accounts cannot create interactions.',
			responseSchema: null,
			statusCode: 204,
			tags: ['Interactions'],
		}),
		Validator('json', InteractionCreateRequestSchema),
		async (ctx) => {
			const data = ctx.req.valid('json');
			const serviceParams = {
				user: ctx.get('user'),
				viewer: viewerFromCtx(ctx),
				requestCache: ctx.get('requestCache'),
			};
			if (data.type === InteractionTypes.MODAL_SUBMIT) {
				await ctx.get('interactionService').createModalSubmitInteraction({...serviceParams, data});
			} else {
				await ctx.get('interactionService').createInteraction({...serviceParams, data});
			}
			return ctx.body(null, 204);
		},
	);

	// The application's initial response to an interaction. No session: the
	// interaction token in the path is the credential. Exactly one initial
	// response is accepted per interaction.
	app.post(
		'/interactions/:interaction_id/:token/callback',
		RateLimitMiddleware(RateLimitConfigs.INTERACTION_CALLBACK),
		OpenAPI({
			operationId: 'create_interaction_callback',
			summary: 'Respond to an interaction',
			description:
				'Sends the initial response to an interaction: a channel message (type 4, optionally ephemeral), a deferral (types 5 and 6), an update of the original message (type 7), or a modal opened for the interacting user (type 9, not valid for modal submit interactions).',
			responseSchema: null,
			statusCode: 204,
			tags: ['Interactions'],
		}),
		Validator('param', InteractionIdTokenParam),
		Validator('json', InteractionCallbackRequestSchema),
		async (ctx) => {
			const {interaction_id: interactionId, token} = ctx.req.valid('param');
			await ctx.get('interactionService').handleCallback({
				interactionId,
				token,
				body: ctx.req.valid('json'),
				requestCache: ctx.get('requestCache'),
			});
			return ctx.body(null, 204);
		},
	);

	// Edits the initial interaction response (@original): the persisted
	// response message, the message a deferral creates on first edit, the
	// ephemeral response, or the original message for update-type responses.
	app.patch(
		'/interactions/:interaction_id/:token/messages/@original',
		RateLimitMiddleware(RateLimitConfigs.INTERACTION_CALLBACK),
		OpenAPI({
			operationId: 'edit_interaction_original_message',
			summary: 'Edit the initial interaction response',
			description:
				'Edits the message created as the initial response to an interaction, completing a deferred response when it does not exist yet.',
			responseSchema: MessageResponseSchema,
			statusCode: 200,
			tags: ['Interactions'],
		}),
		Validator('param', InteractionIdTokenParam),
		Validator('json', InteractionOriginalMessageUpdateSchema),
		async (ctx) => {
			const {interaction_id: interactionId, token} = ctx.req.valid('param');
			const response = await ctx.get('interactionService').editOriginalMessage({
				interactionId,
				token,
				data: ctx.req.valid('json'),
				requestCache: ctx.get('requestCache'),
			});
			return ctx.json(response);
		},
	);

	// Additional messages from the application into the interaction channel
	// while the interaction token lives (15 minutes).
	app.post(
		'/interactions/:interaction_id/:token/followups',
		RateLimitMiddleware(RateLimitConfigs.INTERACTION_FOLLOWUP),
		OpenAPI({
			operationId: 'create_interaction_followup',
			summary: 'Send an interaction follow-up message',
			description:
				'Sends an additional message from the application into the interaction channel. Requires the interaction to have been responded to first.',
			responseSchema: MessageResponseSchema,
			statusCode: 200,
			tags: ['Interactions'],
		}),
		Validator('param', InteractionIdTokenParam),
		Validator('json', InteractionFollowupRequestSchema),
		async (ctx) => {
			const {interaction_id: interactionId, token} = ctx.req.valid('param');
			const response = await ctx.get('interactionService').createFollowup({
				interactionId,
				token,
				data: ctx.req.valid('json'),
				requestCache: ctx.get('requestCache'),
			});
			return ctx.json(response);
		},
	);
}
