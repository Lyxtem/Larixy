// SPDX-License-Identifier: AGPL-3.0-or-later

import {OpenAPI} from '@app/api/middleware/OpenAPIMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {DefaultUserOnly, LoginRequired} from '@app/api/middleware/RouteAccessMiddleware';
import {RateLimitConfigs} from '@app/api/RateLimitConfig';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {UrlResponse, WebhookReceivedResponse} from '@larixy/schema/src/domains/premium/PremiumSchemas';

export function DodoController(routes: HonoApp) {
	routes.post(
		'/webhooks/dodo',
		RateLimitMiddleware(RateLimitConfigs.DODO_WEBHOOK),
		OpenAPI({
			operationId: 'dodoWebhook',
			summary: 'Dodo webhook',
			description: 'Receives Dodo Payments webhook deliveries (Standard Webhooks signatures)',
			tags: ['dodo'],
			responseSchema: WebhookReceivedResponse,
		}),
		async (ctx) => {
			const body = await ctx.req.text();
			await ctx.get('dodoService').handleWebhook({
				body,
				webhookId: ctx.req.header('webhook-id') ?? null,
				timestamp: ctx.req.header('webhook-timestamp') ?? null,
				signature: ctx.req.header('webhook-signature') ?? null,
			});
			return ctx.json({received: true});
		},
	);

	routes.post(
		'/users/@me/premium/dodo/checkout',
		RateLimitMiddleware(RateLimitConfigs.DODO_CHECKOUT),
		OpenAPI({
			operationId: 'createDodoCheckoutSession',
			summary: 'Create a Dodo checkout session for premium',
			description: 'Creates a Dodo Payments checkout session for the configured premium product',
			tags: ['dodo'],
			responseSchema: UrlResponse,
			auth: true,
		}),
		LoginRequired,
		DefaultUserOnly,
		async (ctx) => {
			const url = await ctx.get('dodoService').createCheckoutSession(ctx.get('user'));
			return ctx.json({url});
		},
	);

	routes.post(
		'/users/@me/premium/dodo/cancel',
		RateLimitMiddleware(RateLimitConfigs.DODO_CANCEL),
		OpenAPI({
			operationId: 'cancelDodoSubscription',
			summary: 'Cancel the Dodo premium subscription at period end',
			description: 'Schedules the linked Dodo subscription to cancel at the end of the current billing period',
			tags: ['dodo'],
			responseSchema: null,
			status: 204,
			auth: true,
		}),
		LoginRequired,
		DefaultUserOnly,
		async (ctx) => {
			await ctx.get('dodoService').cancelSubscription(ctx.get('user'));
			return ctx.body(null, 204);
		},
	);

	routes.post(
		'/users/@me/premium/dodo/portal',
		RateLimitMiddleware(RateLimitConfigs.DODO_PORTAL),
		OpenAPI({
			operationId: 'createDodoCustomerPortalSession',
			summary: 'Create a Dodo customer portal session',
			description: 'Creates a Dodo Payments customer portal session for the linked customer',
			tags: ['dodo'],
			responseSchema: UrlResponse,
			auth: true,
		}),
		LoginRequired,
		DefaultUserOnly,
		async (ctx) => {
			const url = await ctx.get('dodoService').createCustomerPortalSession(ctx.get('user'));
			return ctx.json({url});
		},
	);
}
