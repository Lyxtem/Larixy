// SPDX-License-Identifier: AGPL-3.0-or-later

import {DefaultUserOnly, LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {OpenAPI} from '@app/api/middleware/ResponseTypeMiddleware';
import {RateLimitConfigs} from '@app/api/RateLimitConfig';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {
	CreatePolarCheckoutRequest,
	CreatePolarGiftCheckoutRequest,
	UrlResponse,
	WebhookReceivedResponse,
} from '@larixy/schema/src/domains/premium/PremiumSchemas';

export function PolarController(app: HonoApp) {
	app.post(
		'/webhooks/polar',
		RateLimitMiddleware(RateLimitConfigs.POLAR_WEBHOOK),
		OpenAPI({
			operationId: 'process_polar_webhook',
			summary: 'Process Polar webhook',
			description: 'Handles incoming Polar webhook events for premium subscription management.',
			responseSchema: WebhookReceivedResponse,
			statusCode: 200,
			security: [],
			tags: 'Billing',
		}),
		async (ctx) => {
			const body = await ctx.req.text();
			await ctx.get('polarService').handleWebhook({
				body,
				webhookId: ctx.req.header('webhook-id') ?? null,
				timestamp: ctx.req.header('webhook-timestamp') ?? null,
				signature: ctx.req.header('webhook-signature') ?? null,
			});
			return ctx.json({received: true});
		},
	);

	app.post(
		'/users/@me/premium/polar/checkout',
		RateLimitMiddleware(RateLimitConfigs.POLAR_CHECKOUT),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'create_polar_checkout_session',
			summary: 'Create Polar checkout session',
			description:
				'Creates a Polar checkout session for the configured premium product. The optional billing_cycle selects the monthly or yearly plan; without it the monthly plan is used, falling back to the yearly plan when no monthly plan is configured. The optional plan selects a one-time offer (the launch promo) instead of a subscription and takes precedence over billing_cycle.',
			responseSchema: UrlResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		Validator('json', CreatePolarCheckoutRequest),
		async (ctx) => {
			const {billing_cycle: billingCycle, plan} = ctx.req.valid('json');
			const url = await ctx.get('polarService').createCheckoutSession(ctx.get('user'), plan ?? billingCycle);
			return ctx.json({url});
		},
	);

	app.post(
		'/users/@me/premium/polar/gift/checkout',
		RateLimitMiddleware(RateLimitConfigs.POLAR_CHECKOUT),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'create_polar_gift_checkout_session',
			summary: 'Create Polar gift checkout session',
			description:
				'Creates a Polar checkout session for the configured gift product of the requested duration. The paid order mints a gift code for the buyer through the Polar webhook.',
			responseSchema: UrlResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		Validator('json', CreatePolarGiftCheckoutRequest),
		async (ctx) => {
			const {duration} = ctx.req.valid('json');
			const url = await ctx.get('polarService').createGiftCheckoutSession(ctx.get('user'), duration);
			return ctx.json({url});
		},
	);

	app.post(
		'/users/@me/premium/polar/cancel',
		RateLimitMiddleware(RateLimitConfigs.POLAR_CANCEL),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'cancel_polar_subscription',
			summary: 'Cancel Polar subscription',
			description:
				"Cancels the authenticated user's Polar premium subscription at the end of the current billing period.",
			responseSchema: null,
			statusCode: 204,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		async (ctx) => {
			await ctx.get('polarService').cancelSubscription(ctx.get('user'));
			return ctx.body(null, 204);
		},
	);

	app.post(
		'/users/@me/premium/polar/portal',
		RateLimitMiddleware(RateLimitConfigs.POLAR_PORTAL),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'create_polar_customer_portal_session',
			summary: 'Create Polar customer portal session',
			description: 'Creates a Polar customer portal session for the linked customer.',
			responseSchema: UrlResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		async (ctx) => {
			const url = await ctx.get('polarService').createCustomerPortalSession(ctx.get('user'));
			return ctx.json({url});
		},
	);
}
