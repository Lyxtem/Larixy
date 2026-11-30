// SPDX-License-Identifier: AGPL-3.0-or-later

import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {OpenAPI} from '@app/api/middleware/ResponseTypeMiddleware';
import {RateLimitConfigs} from '@app/api/RateLimitConfig';
import type {StreamerWebhookResult} from '@app/api/streamer/events/StreamerWebhookService';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {WebhookReceivedResponse} from '@larixy/schema/src/domains/premium/PremiumSchemas';
import type {Context} from 'hono';

function respond(ctx: Context, result: StreamerWebhookResult) {
	return ctx.body(result.body, result.status as 200, {'Content-Type': result.contentType});
}

/**
 * Public receivers for the streamer mode platform webhooks (v2). No session
 * auth: each platform's signature scheme is the authentication, verified
 * inside the service before anything is processed. While the experiment is
 * off, the service answers 404 so the routes behave as if they did not
 * exist.
 */
export function StreamerWebhookController(app: HonoApp) {
	app.post(
		'/webhooks/streamer/twitch',
		RateLimitMiddleware(RateLimitConfigs.STREAMER_WEBHOOK_TWITCH),
		OpenAPI({
			operationId: 'process_streamer_twitch_webhook',
			summary: 'Process a Twitch EventSub webhook',
			description:
				'Receives Twitch EventSub deliveries (stream.online / stream.offline) for streamer mode. Authenticated by the EventSub HMAC signature. Answers the callback verification challenge in plain text.',
			responseSchema: WebhookReceivedResponse,
			statusCode: 200,
			security: [],
			tags: 'Webhooks',
		}),
		async (ctx) => {
			const result = await ctx.get('streamerWebhookService').handleTwitchEventSub({
				messageId: ctx.req.header('Twitch-Eventsub-Message-Id') ?? null,
				messageType: ctx.req.header('Twitch-Eventsub-Message-Type') ?? null,
				timestamp: ctx.req.header('Twitch-Eventsub-Message-Timestamp') ?? null,
				signature: ctx.req.header('Twitch-Eventsub-Message-Signature') ?? null,
				rawBody: await ctx.req.text(),
			});
			return respond(ctx, result);
		},
	);

	app.post(
		'/webhooks/streamer/kick',
		RateLimitMiddleware(RateLimitConfigs.STREAMER_WEBHOOK_KICK),
		OpenAPI({
			operationId: 'process_streamer_kick_webhook',
			summary: 'Process a Kick webhook',
			description:
				'Receives Kick webhook deliveries (livestream.status.updated) for streamer mode. Authenticated by the Kick RSA signature against the public key Kick publishes.',
			responseSchema: WebhookReceivedResponse,
			statusCode: 200,
			security: [],
			tags: 'Webhooks',
		}),
		async (ctx) => {
			const result = await ctx.get('streamerWebhookService').handleKickWebhook({
				messageId: ctx.req.header('Kick-Event-Message-Id') ?? null,
				timestamp: ctx.req.header('Kick-Event-Message-Timestamp') ?? null,
				signature: ctx.req.header('Kick-Event-Signature') ?? null,
				eventType: ctx.req.header('Kick-Event-Type') ?? null,
				rawBody: await ctx.req.text(),
			});
			return respond(ctx, result);
		},
	);
}
