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
	CreateSupporterCheckoutRequest,
	CreatorCodeSummaryResponseNullable,
	CreatorCodeValidationResponse,
	CreatorPayoutMethodResponse,
	CreatorPurchasesResponse,
	ListCreatorPurchasesQuery,
	SaveCreatorCodeRequest,
	SaveCreatorPayoutMethodRequest,
	SavedCreatorCodeResponse,
	SupporterGiftBlockRequest,
	SupporterStateResponse,
	UrlResponse,
	ValidateCreatorCodeRequest,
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
			const {billing_cycle: billingCycle, plan, creator_code: creatorCode} = ctx.req.valid('json');
			const url = await ctx
				.get('polarService')
				.createCheckoutSession(ctx.get('user'), plan ?? billingCycle, creatorCode);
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

	app.get(
		'/users/@me/supporter',
		RateLimitMiddleware(RateLimitConfigs.POLAR_CHECKOUT),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'get_supporter_state',
			summary: 'Get supporter state',
			description: 'Returns accumulated supporter payments, loyalty levels and the largest payment allowed now.',
			responseSchema: SupporterStateResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		async (ctx) => ctx.json(await ctx.get('polarService').getSupporterState(ctx.get('user'))),
	);

	app.post(
		'/users/@me/supporter/polar/checkout',
		RateLimitMiddleware(RateLimitConfigs.POLAR_CHECKOUT),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'create_supporter_checkout_session',
			summary: 'Create supporter checkout session',
			description:
				'Creates a Polar checkout for prepaid Premium with a customer-chosen amount. Every payment grants Premium days immediately; accumulated payments unlock Operator Pass and Visionary. Lifetime accounts may only buy gift codes.',
			responseSchema: UrlResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		Validator('json', CreateSupporterCheckoutRequest),
		async (ctx) => {
			const {amount_cents: amountCents, gift, comment} = ctx.req.valid('json');
			const url = await ctx
				.get('polarService')
				.createSupporterCheckoutSession(ctx.get('user'), amountCents, gift ?? false, comment);
			return ctx.json({url});
		},
	);

	app.put(
		'/users/@me/supporter/gift-block',
		RateLimitMiddleware(RateLimitConfigs.POLAR_CHECKOUT),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'set_supporter_gift_block',
			summary: 'Block or unblock supporter gifts',
			description: 'Lets the account refuse supporter gift codes.',
			responseSchema: null,
			statusCode: 204,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		Validator('json', SupporterGiftBlockRequest),
		async (ctx) => {
			await ctx.get('polarService').setSupporterGiftBlock(ctx.get('user'), ctx.req.valid('json').block_gifts);
			return ctx.body(null, 204);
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

	app.get(
		'/users/@me/creator-code',
		RateLimitMiddleware(RateLimitConfigs.CREATOR_CODE_READ),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'get_own_creator_code',
			summary: 'Get own creator code summary',
			description:
				'Returns the creator code owned by the current user with its commission balances, or null when the account has no creator code. Commission becomes available 20 days after each purchase; payouts are manual, to the saved PayPal email, once the available balance reaches the minimum.',
			responseSchema: CreatorCodeSummaryResponseNullable,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		async (ctx) => {
			const summary = await ctx.get('creatorCodeService').summaryForOwner(ctx.get('user').id);
			if (!summary) {
				return ctx.json(null);
			}
			return ctx.json({
				code: summary.code,
				active: summary.active,
				commission_percent: summary.commission_percent,
				pending_cents: summary.summary.pending_cents,
				paid_cents: summary.summary.paid_cents,
				total_cents: summary.summary.total_cents,
				available_cents: summary.summary.available_cents,
				processing_cents: summary.summary.processing_cents,
				next_available_at: summary.summary.next_available_at,
				attributed_purchases: summary.summary.attributed_purchases,
				payout_eligible: summary.summary.payout_eligible,
				payout_method: summary.payout_method?.method ?? null,
				paypal_email: summary.payout_method?.paypal_email ?? null,
			});
		},
	);

	app.get(
		'/users/@me/creator-code/purchases',
		RateLimitMiddleware(RateLimitConfigs.CREATOR_CODE_READ),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'list_own_creator_purchases',
			summary: 'List own attributed creator purchases',
			description:
				'Returns one page of purchases attributed to the current user creator code, newest first, with the commission, its status and the date it can be withdrawn. Commission becomes available 20 days after each purchase.',
			responseSchema: CreatorPurchasesResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		Validator('query', ListCreatorPurchasesQuery),
		async (ctx) => {
			const {page, limit} = ctx.req.valid('query');
			const result = await ctx.get('creatorCodeService').purchasesForOwner(ctx.get('user').id, page, limit);
			return ctx.json(result);
		},
	);

	app.post(
		'/users/@me/creator-code/validate',
		RateLimitMiddleware(RateLimitConfigs.CREATOR_CODE_VALIDATE),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'validate_creator_code',
			summary: 'Validate a creator code',
			description:
				'Tells the current user whether a typed creator code exists, is active and can attribute their purchase. Own codes are reported separately because they cannot be used by their owner.',
			responseSchema: CreatorCodeValidationResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		Validator('json', ValidateCreatorCodeRequest),
		async (ctx) => {
			const {code} = ctx.req.valid('json');
			const result = await ctx.get('creatorCodeService').validateCode(code, ctx.get('user').id);
			return ctx.json(result);
		},
	);

	app.get(
		'/users/@me/creator-code/saved',
		RateLimitMiddleware(RateLimitConfigs.CREATOR_CODE_READ),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'get_saved_creator_code',
			summary: 'Get saved creator code',
			description:
				'Returns the creator code this account saved for its next Premium purchase, or null when none is saved. The saved code is remembered on the account, not only in the browser.',
			responseSchema: SavedCreatorCodeResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		async (ctx) => {
			const code = await ctx.get('creatorCodeService').savedCodeForUser(ctx.get('user').id);
			return ctx.json({code});
		},
	);

	app.put(
		'/users/@me/creator-code/saved',
		RateLimitMiddleware(RateLimitConfigs.CREATOR_CODE_VALIDATE),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'save_creator_code',
			summary: 'Save creator code',
			description:
				'Remembers a creator code on the account so the purchase field is prefilled on any device until it is cleared or used. Null or an empty code clears the saved code.',
			responseSchema: SavedCreatorCodeResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		Validator('json', SaveCreatorCodeRequest),
		async (ctx) => {
			const {code: rawCode} = ctx.req.valid('json');
			const code = await ctx.get('creatorCodeService').saveCodeForUser(ctx.get('user').id, rawCode);
			return ctx.json({code});
		},
	);

	app.put(
		'/users/@me/creator-code/payout-method',
		RateLimitMiddleware(RateLimitConfigs.CREATOR_CODE_VALIDATE),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'save_creator_payout_method',
			summary: 'Save creator payout method',
			description:
				'Saves where manual creator payouts should be sent. PayPal is the only method today; the email is stored on the account and shown to the instance team in the admin panel when a payout is due.',
			responseSchema: CreatorPayoutMethodResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		Validator('json', SaveCreatorPayoutMethodRequest),
		async (ctx) => {
			const {paypal_email: paypalEmail} = ctx.req.valid('json');
			const saved = await ctx.get('creatorCodeService').savePayoutMethod(ctx.get('user').id, paypalEmail);
			return ctx.json({method: saved?.method ?? null, paypal_email: saved?.paypal_email ?? null});
		},
	);
}
