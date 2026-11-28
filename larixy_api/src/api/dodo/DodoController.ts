// SPDX-License-Identifier: AGPL-3.0-or-later

import {DefaultUserOnly, LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {OpenAPI} from '@app/api/middleware/ResponseTypeMiddleware';
import {RateLimitConfigs} from '@app/api/RateLimitConfig';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {UrlResponse, WebhookReceivedResponse} from '@larixy/schema/src/domains/premium/PremiumSchemas';

export function DodoController(app: HonoApp) {
	app.post(
		'/webhooks/dodo',
		RateLimitMiddleware(RateLimitConfigs.DODO_WEBHOOK),
		OpenAPI({
			operationId: 'process_dodo_webhook',
			summary: 'Process Dodo webhook',
			description: 'Handles incoming Dodo Payments webhook events for premium subscription management.',
			responseSchema: WebhookReceivedResponse,
			statusCode: 200,
			security: [],
			tags: 'Billing',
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

	app.post(
		'/users/@me/premium/dodo/checkout',
		RateLimitMiddleware(RateLimitConfigs.DODO_CHECKOUT),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'create_dodo_checkout_session',
			summary: 'Create Dodo checkout session',
			description: 'Creates a Dodo Payments checkout session for the configured premium product.',
			responseSchema: UrlResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		async (ctx) => {
			const url = await ctx.get('dodoService').createCheckoutSession(ctx.get('user'));
			return ctx.json({url});
		},
	);

	app.post(
		'/users/@me/premium/dodo/cancel',
		RateLimitMiddleware(RateLimitConfigs.DODO_CANCEL),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'cancel_dodo_subscription',
			summary: 'Cancel Dodo subscription',
			description:
				"Cancels the authenticated user's Dodo premium subscription at the end of the current billing period.",
			responseSchema: null,
			statusCode: 204,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		async (ctx) => {
			await ctx.get('dodoService').cancelSubscription(ctx.get('user'));
			return ctx.body(null, 204);
		},
	);

	app.post(
		'/users/@me/premium/dodo/portal',
		RateLimitMiddleware(RateLimitConfigs.DODO_PORTAL),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'create_dodo_customer_portal_session',
			summary: 'Create Dodo customer portal session',
			description: 'Creates a Dodo Payments customer portal session for the linked customer.',
			responseSchema: UrlResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		async (ctx) => {
			const url = await ctx.get('dodoService').createCustomerPortalSession(ctx.get('user'));
			return ctx.json({url});
		},
	);
}
