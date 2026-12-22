// SPDX-License-Identifier: AGPL-3.0-or-later

import {createTestAccount, type TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createGuildID, createUserID, type UserID} from '@app/api/BrandedTypes';
import {BoostRepository} from '@app/api/boost/BoostRepository';
import {CreatorCodeRepository} from '@app/api/creator/CreatorCodeRepository';
import {CreatorCodeService} from '@app/api/creator/CreatorCodeService';
import {createGuild} from '@app/api/guild/tests/GuildTestUtils';
import {getGatewayService} from '@app/api/middleware/ServiceRegistry';
import {getInstanceConfigRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {PolarRepository} from '@app/api/polar/PolarRepository';
import {PolarService} from '@app/api/polar/PolarService';
import {computePolarWebhookSignature} from '@app/api/polar/PolarWebhookSignature';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import {server} from '@app/api/test/msw/server';
import {HTTP_STATUS} from '@app/api/test/TestConstants';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import {UserPremiumTypes} from '@larixy/constants/src/UserConstants';
import {PolarNotAvailableError} from '@larixy/errors/src/domains/payment/PolarNotAvailableError';
import {PolarWebhookSignatureInvalidError} from '@larixy/errors/src/domains/payment/PolarWebhookSignatureInvalidError';
import {PolarWebhookSignatureMissingError} from '@larixy/errors/src/domains/payment/PolarWebhookSignatureMissingError';
import {PremiumPurchaseBlockedError} from '@larixy/errors/src/domains/payment/PremiumPurchaseBlockedError';
import type {UrlResponse} from '@larixy/schema/src/domains/premium/PremiumSchemas';
import {HttpResponse, http} from 'msw';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it} from 'vitest';

const WEBHOOK_SECRET = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw';
const PRODUCT_ID = '588e3b9a-e768-4a31-8350-4d9f25afd5b9';
const YEARLY_PRODUCT_ID = 'yearly-product-test';
const PROMO_PRODUCT_ID = 'promo-product-test';
const GIFT_1_MONTH_PRODUCT_ID = 'gift-1-month-product-test';
const GIFT_1_YEAR_PRODUCT_ID = 'gift-1-year-product-test';
const BOOST_PRODUCT_ID = 'boost-product-test';
const BOOST_SUBSCRIPTION_ID = 'sub_polar_boost_test';
const UNKNOWN_PRODUCT_ID = 'unknown-product-test';
const CUSTOMER_ID = 'cust_polar_test';
const SUBSCRIPTION_ID = 'sub_polar_test';
const ORDER_ID = 'order_polar_test';

const PERIOD_START = new Date(Date.now() - 60_000);
const PERIOD_END = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
const YEARLY_PERIOD_END = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);

let deliveryCounter = 0;

function addMonths(date: Date, months: number): Date {
	const next = new Date(date);
	next.setMonth(next.getMonth() + months);
	return next;
}

function subscriptionData(userId: UserID, overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		id: SUBSCRIPTION_ID,
		customer_id: CUSTOMER_ID,
		product_id: PRODUCT_ID,
		status: 'active',
		current_period_start: PERIOD_START.toISOString(),
		current_period_end: PERIOD_END.toISOString(),
		cancel_at_period_end: false,
		metadata: {larixy_user_id: userId.toString()},
		...overrides,
	};
}

function boostSubscriptionData(userId: UserID, overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return subscriptionData(userId, {
		id: BOOST_SUBSCRIPTION_ID,
		product_id: BOOST_PRODUCT_ID,
		metadata: {larixy_user_id: userId.toString(), larixy_boost: '1'},
		...overrides,
	});
}

function orderData(userId: UserID, overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		id: ORDER_ID,
		status: 'paid',
		paid: true,
		customer_id: CUSTOMER_ID,
		product_id: PROMO_PRODUCT_ID,
		subscription_id: null,
		metadata: {larixy_user_id: userId.toString()},
		...overrides,
	};
}

function giftOrderData(userId: UserID, overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		id: ORDER_ID,
		status: 'paid',
		paid: true,
		customer_id: CUSTOMER_ID,
		product_id: GIFT_1_MONTH_PRODUCT_ID,
		subscription_id: null,
		metadata: {larixy_user_id: userId.toString(), larixy_gift_duration_months: '1'},
		...overrides,
	};
}

describe('PolarService webhook handling', () => {
	let harness: ApiTestHarness;
	let service: PolarService;
	let account: TestAccount;
	let userId: UserID;

	beforeAll(async () => {
		harness = await createApiTestHarness();
	});

	beforeEach(async () => {
		await harness.reset();
		account = await createTestAccount(harness);
		userId = createUserID(BigInt(account.userId));
		service = new PolarService(
			getUserRepository(),
			getGatewayService(),
			getInstanceConfigRepository(),
			new PolarRepository(),
		);
	});

	afterAll(async () => {
		await harness.shutdown();
	});

	async function enablePolar(overrides: Record<string, unknown> = {}): Promise<void> {
		await getInstanceConfigRepository().setInstanceIntegrationsConfig({
			polar: {
				enabled: true,
				test_mode: true,
				access_token: 'polar_at_test_token',
				webhook_secret: WEBHOOK_SECRET,
				monthly_product_id: PRODUCT_ID,
				yearly_product_id: YEARLY_PRODUCT_ID,
				promo_product_id: PROMO_PRODUCT_ID,
				gift_1_month_product_id: GIFT_1_MONTH_PRODUCT_ID,
				gift_1_year_product_id: GIFT_1_YEAR_PRODUCT_ID,
				boost_product_id: BOOST_PRODUCT_ID,
				...overrides,
			},
		});
	}

	async function deliver(
		type: string,
		data: Record<string, unknown>,
		options: {webhookId?: string; secret?: string; signature?: string | null} = {},
	): Promise<void> {
		const body = JSON.stringify({type, timestamp: new Date().toISOString(), data});
		const webhookId = options.webhookId ?? `msg_polar_${++deliveryCounter}`;
		const timestamp = Math.floor(Date.now() / 1000).toString();
		const signature =
			options.signature === undefined
				? `v1,${computePolarWebhookSignature(options.secret ?? WEBHOOK_SECRET, webhookId, timestamp, body)}`
				: options.signature;
		await service.handleWebhook({body, webhookId, timestamp, signature});
	}

	async function premiumState() {
		const user = await getUserRepository().findUniqueAssert(userId);
		return {
			premiumType: user.premiumType ?? null,
			premiumUntil: user.premiumUntil,
			premiumWillCancel: user.premiumWillCancel,
			premiumGraceEndsAt: user.premiumGraceEndsAt,
			premiumBillingCycle: user.premiumBillingCycle,
			hasEverPurchased: user.hasEverPurchased,
		};
	}

	it('grants premium until the period end when a subscription becomes active', async () => {
		await enablePolar();
		await deliver('subscription.active', subscriptionData(userId));
		const state = await premiumState();
		expect(state.premiumType).toBe(UserPremiumTypes.SUBSCRIPTION);
		expect(state.premiumUntil?.getTime()).toBe(PERIOD_END.getTime());
		expect(state.premiumWillCancel).toBe(false);
		expect(state.hasEverPurchased).toBe(true);
		const link = await new PolarRepository().findLinkByUser(userId);
		expect(link?.polar_customer_id).toBe(CUSTOMER_ID);
		expect(link?.polar_subscription_id).toBe(SUBSCRIPTION_ID);
	});

	it('rejects a delivery whose signature does not verify', async () => {
		await enablePolar();
		await expect(
			deliver('subscription.active', subscriptionData(userId), {
				secret: 'whsec_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
			}),
		).rejects.toBeInstanceOf(PolarWebhookSignatureInvalidError);
		const state = await premiumState();
		expect(state.premiumType).toBeNull();
	});

	it('rejects a delivery without signature headers', async () => {
		await enablePolar();
		await expect(deliver('subscription.active', subscriptionData(userId), {signature: null})).rejects.toBeInstanceOf(
			PolarWebhookSignatureMissingError,
		);
		const state = await premiumState();
		expect(state.premiumType).toBeNull();
	});

	it('does nothing while the integration is disabled', async () => {
		await expect(deliver('subscription.active', subscriptionData(userId))).rejects.toBeInstanceOf(
			PolarNotAvailableError,
		);
		const state = await premiumState();
		expect(state.premiumType).toBeNull();
		expect(await new PolarRepository().findLinkByUser(userId)).toBeNull();
	});

	it('processes a duplicated delivery only once', async () => {
		await enablePolar();
		const data = subscriptionData(userId);
		await deliver('subscription.active', data, {webhookId: 'msg_polar_duplicate'});
		const first = await premiumState();
		await deliver('subscription.active', data, {webhookId: 'msg_polar_duplicate'});
		const second = await premiumState();
		expect(second).toEqual(first);
		expect(await new PolarRepository().hasProcessedEvent('msg_polar_duplicate')).toBe(true);
	});

	it('mirrors will-cancel on an end-of-period cancellation and keeps premium', async () => {
		await enablePolar();
		await deliver('subscription.active', subscriptionData(userId));
		await deliver(
			'subscription.canceled',
			subscriptionData(userId, {cancel_at_period_end: true, canceled_at: new Date().toISOString()}),
		);
		const state = await premiumState();
		expect(state.premiumType).toBe(UserPremiumTypes.SUBSCRIPTION);
		expect(state.premiumWillCancel).toBe(true);
		expect(state.premiumUntil?.getTime()).toBe(PERIOD_END.getTime());
	});

	it('revokes premium when the subscription is revoked', async () => {
		await enablePolar();
		await deliver('subscription.active', subscriptionData(userId));
		await deliver('subscription.revoked', subscriptionData(userId, {status: 'canceled', cancel_at_period_end: true}));
		const state = await premiumState();
		expect(state.premiumType).toBeNull();
		expect(state.premiumUntil).toBeNull();
	});

	it('revokes premium on an immediate cancellation', async () => {
		await enablePolar();
		await deliver('subscription.active', subscriptionData(userId));
		await deliver('subscription.canceled', subscriptionData(userId, {status: 'canceled'}));
		const state = await premiumState();
		expect(state.premiumType).toBeNull();
		expect(state.premiumUntil).toBeNull();
	});

	it('grants premium until the yearly period end for the yearly product', async () => {
		await enablePolar();
		await deliver(
			'subscription.active',
			subscriptionData(userId, {
				product_id: YEARLY_PRODUCT_ID,
				current_period_end: YEARLY_PERIOD_END.toISOString(),
			}),
		);
		const state = await premiumState();
		expect(state.premiumType).toBe(UserPremiumTypes.SUBSCRIPTION);
		expect(state.premiumUntil?.getTime()).toBe(YEARLY_PERIOD_END.getTime());
		expect(state.premiumBillingCycle).toBe('yearly');
	});

	it('ignores subscription events for a product that is not configured', async () => {
		await enablePolar();
		await deliver('subscription.active', subscriptionData(userId, {product_id: UNKNOWN_PRODUCT_ID}));
		const state = await premiumState();
		expect(state.premiumType).toBeNull();
		expect(state.premiumUntil).toBeNull();
		expect(await new PolarRepository().findLinkByUser(userId)).toBeNull();
	});

	it('grants three months of premium when the promo order is paid', async () => {
		await enablePolar();
		const before = new Date();
		await deliver('order.paid', orderData(userId));
		const after = new Date();
		const state = await premiumState();
		expect(state.premiumType).toBe(UserPremiumTypes.SUBSCRIPTION);
		expect(state.hasEverPurchased).toBe(true);
		expect(state.premiumUntil).not.toBeNull();
		expect(state.premiumUntil!.getTime()).toBeGreaterThanOrEqual(addMonths(before, 3).getTime());
		expect(state.premiumUntil!.getTime()).toBeLessThanOrEqual(addMonths(after, 3).getTime());
		const link = await new PolarRepository().findLinkByUser(userId);
		expect(link?.polar_customer_id).toBe(CUSTOMER_ID);
	});

	it('processes a duplicated promo order delivery only once', async () => {
		await enablePolar();
		const data = orderData(userId);
		await deliver('order.paid', data, {webhookId: 'msg_polar_promo_duplicate'});
		const first = await premiumState();
		await deliver('order.paid', data, {webhookId: 'msg_polar_promo_duplicate'});
		const second = await premiumState();
		expect(second.premiumUntil?.getTime()).toBe(first.premiumUntil?.getTime());
		expect(await new PolarRepository().hasProcessedEvent('msg_polar_promo_duplicate')).toBe(true);
	});

	it('ignores a paid order for a product that is not configured', async () => {
		await enablePolar();
		await deliver('order.paid', orderData(userId, {product_id: UNKNOWN_PRODUCT_ID}));
		const state = await premiumState();
		expect(state.premiumType).toBeNull();
		expect(state.premiumUntil).toBeNull();
	});

	it('does not grant promo premium for a paid subscription product order', async () => {
		await enablePolar();
		await deliver('order.paid', orderData(userId, {product_id: PRODUCT_ID, subscription_id: SUBSCRIPTION_ID}));
		const state = await premiumState();
		expect(state.premiumType).toBeNull();
		expect(state.premiumUntil).toBeNull();
	});

	it('does not grant anything for an unpaid promo order', async () => {
		await enablePolar();
		await deliver('order.created', orderData(userId, {status: 'pending', paid: false}));
		const state = await premiumState();
		expect(state.premiumType).toBeNull();
		expect(state.premiumUntil).toBeNull();
	});

	it('does not shorten a longer premium when a promo order is paid', async () => {
		await enablePolar();
		await deliver(
			'subscription.active',
			subscriptionData(userId, {
				product_id: YEARLY_PRODUCT_ID,
				current_period_end: YEARLY_PERIOD_END.toISOString(),
			}),
		);
		await deliver('order.paid', orderData(userId));
		const state = await premiumState();
		expect(state.premiumType).toBe(UserPremiumTypes.SUBSCRIPTION);
		expect(state.premiumUntil?.getTime()).toBe(YEARLY_PERIOD_END.getTime());
	});

	it('mints a 1 month gift code for the buyer when a gift order is paid', async () => {
		await enablePolar();
		await deliver('order.paid', giftOrderData(userId));
		const gifts = await getUserRepository().findGiftCodesByCreator(userId);
		expect(gifts).toHaveLength(1);
		expect(gifts[0]?.durationMonths).toBe(1);
		expect(gifts[0]?.checkoutSessionId).toBe(ORDER_ID);
		expect(gifts[0]?.redeemedByUserId).toBeNull();
		// The buyer receives a code to give away, not premium for themselves.
		const state = await premiumState();
		expect(state.premiumType).toBeNull();
		expect(state.hasEverPurchased).toBe(true);
		const buyer = await getUserRepository().findUniqueAssert(userId);
		expect(buyer.giftInventoryServerSeq).toBe(1);
		const link = await new PolarRepository().findLinkByUser(userId);
		expect(link?.polar_customer_id).toBe(CUSTOMER_ID);
	});

	it('mints a 1 year gift code for the buyer when a yearly gift order is paid', async () => {
		await enablePolar();
		await deliver(
			'order.paid',
			giftOrderData(userId, {
				product_id: GIFT_1_YEAR_PRODUCT_ID,
				metadata: {larixy_user_id: userId.toString(), larixy_gift_duration_months: '12'},
			}),
		);
		const gifts = await getUserRepository().findGiftCodesByCreator(userId);
		expect(gifts).toHaveLength(1);
		expect(gifts[0]?.durationType).toBe('years');
		expect(gifts[0]?.durationQuantity).toBe(1);
		expect(gifts[0]?.durationMonths).toBe(12);
		expect(gifts[0]?.checkoutSessionId).toBe(ORDER_ID);
	});

	it('mints only one gift code when the same gift order is redelivered under a new webhook id', async () => {
		await enablePolar();
		const data = giftOrderData(userId);
		await deliver('order.paid', data, {webhookId: 'msg_polar_gift_first'});
		await deliver('order.paid', data, {webhookId: 'msg_polar_gift_redelivery'});
		const gifts = await getUserRepository().findGiftCodesByCreator(userId);
		expect(gifts).toHaveLength(1);
		const buyer = await getUserRepository().findUniqueAssert(userId);
		expect(buyer.giftInventoryServerSeq).toBe(1);
	});

	it('does not mint a gift code for a gift product that is not configured', async () => {
		await enablePolar({gift_1_month_product_id: null, gift_1_year_product_id: null});
		await deliver('order.paid', giftOrderData(userId));
		const gifts = await getUserRepository().findGiftCodesByCreator(userId);
		expect(gifts).toHaveLength(0);
		const state = await premiumState();
		expect(state.premiumType).toBeNull();
	});

	it('extends premium on renewal (subscription.cycled)', async () => {
		await enablePolar();
		await deliver('subscription.active', subscriptionData(userId));
		const nextPeriodEnd = new Date(PERIOD_END.getTime() + 30 * 24 * 60 * 60 * 1000);
		await deliver(
			'subscription.cycled',
			subscriptionData(userId, {
				current_period_start: PERIOD_END.toISOString(),
				current_period_end: nextPeriodEnd.toISOString(),
			}),
		);
		const state = await premiumState();
		expect(state.premiumType).toBe(UserPremiumTypes.SUBSCRIPTION);
		expect(state.premiumUntil?.getTime()).toBe(nextPeriodEnd.getTime());
	});

	it('creates an extra boost slot from a boost subscription without touching premium or its link', async () => {
		await enablePolar();
		await deliver('subscription.active', subscriptionData(userId));
		await deliver('subscription.active', boostSubscriptionData(userId));
		const slot = await new BoostRepository().findSlot(`extra:${BOOST_SUBSCRIPTION_ID}`);
		expect(slot?.status).toBe('active');
		expect(slot?.source).toBe('extra_subscription');
		expect(slot?.guild_id).toBeNull();
		expect(slot?.current_period_end?.getTime()).toBe(PERIOD_END.getTime());
		const row = await new PolarRepository().findBoostSubscription(BOOST_SUBSCRIPTION_ID);
		expect(row?.user_id).toBe(userId);
		expect(row?.status).toBe('active');
		// The Premium link still points at the Premium subscription, and
		// premium still ends with the Premium period.
		const link = await new PolarRepository().findLinkByUser(userId);
		expect(link?.polar_subscription_id).toBe(SUBSCRIPTION_ID);
		const state = await premiumState();
		expect(state.premiumUntil?.getTime()).toBe(PERIOD_END.getTime());
	});

	it('auto-applies a boost bought for a guild the buyer belongs to', async () => {
		await enablePolar();
		const guild = await createGuild(harness, account.token, 'Boost Target');
		await deliver(
			'subscription.active',
			boostSubscriptionData(userId, {
				metadata: {larixy_user_id: userId.toString(), larixy_boost: '1', larixy_boost_guild_id: guild.id},
			}),
		);
		const slot = await new BoostRepository().findSlot(`extra:${BOOST_SUBSCRIPTION_ID}`);
		expect(slot?.guild_id?.toString()).toBe(guild.id);
		const guildState = await new BoostRepository().findGuildState(createGuildID(BigInt(guild.id)));
		expect(guildState?.boost_count).toBe(1);
	});

	it('mints one slot per boost in a multi-boost purchase and expires them together', async () => {
		await enablePolar();
		const guild = await createGuild(harness, account.token, 'Multi Boost');
		await deliver(
			'subscription.active',
			boostSubscriptionData(userId, {
				metadata: {
					larixy_user_id: userId.toString(),
					larixy_boost: '1',
					larixy_boost_quantity: '3',
					larixy_boost_guild_id: guild.id,
				},
			}),
		);
		const repo = new BoostRepository();
		const slots = await repo.listSlotsByUser(userId);
		expect(slots).toHaveLength(3);
		// No per-user-per-guild cap (removed 2026-12-22): all three
		// auto-apply to the checkout guild.
		expect(slots.filter((slot) => slot.guild_id != null)).toHaveLength(3);
		const guildState = await repo.findGuildState(createGuildID(BigInt(guild.id)));
		expect(guildState?.boost_count).toBe(3);
		expect(guildState?.booster_role_id).not.toBeNull();
		await deliver(
			'subscription.revoked',
			boostSubscriptionData(userId, {
				status: 'canceled',
				metadata: {larixy_user_id: userId.toString(), larixy_boost: '1', larixy_boost_quantity: '3'},
			}),
		);
		const after = await repo.listSlotsByUser(userId);
		expect(after.every((slot) => slot.status === 'expired')).toBe(true);
	});

	it('keeps the boost slot through past_due and end-of-period cancellation, then expires it on revoke', async () => {
		await enablePolar();
		await deliver('subscription.active', boostSubscriptionData(userId));
		await deliver('subscription.updated', boostSubscriptionData(userId, {status: 'past_due'}));
		let slot = await new BoostRepository().findSlot(`extra:${BOOST_SUBSCRIPTION_ID}`);
		expect(slot?.status).toBe('past_due');
		await deliver(
			'subscription.canceled',
			boostSubscriptionData(userId, {status: 'active', cancel_at_period_end: true}),
		);
		slot = await new BoostRepository().findSlot(`extra:${BOOST_SUBSCRIPTION_ID}`);
		expect(slot?.status).toBe('cancel_at_period_end');
		await deliver('subscription.revoked', boostSubscriptionData(userId, {status: 'canceled'}));
		slot = await new BoostRepository().findSlot(`extra:${BOOST_SUBSCRIPTION_ID}`);
		expect(slot?.status).toBe('expired');
	});

	it('expires the boost slot immediately when its order is refunded', async () => {
		await enablePolar();
		await deliver('subscription.active', boostSubscriptionData(userId));
		await deliver(
			'order.refunded',
			orderData(userId, {product_id: BOOST_PRODUCT_ID, subscription_id: BOOST_SUBSCRIPTION_ID, status: 'refunded'}),
		);
		const slot = await new BoostRepository().findSlot(`extra:${BOOST_SUBSCRIPTION_ID}`);
		expect(slot?.status).toBe('expired');
	});

	it('seeds only the customer id for a boost-only buyer, without a premium subscription link', async () => {
		await enablePolar();
		await deliver('subscription.active', boostSubscriptionData(userId));
		const link = await new PolarRepository().findLinkByUser(userId);
		expect(link?.polar_customer_id).toBe(CUSTOMER_ID);
		expect(link?.polar_subscription_id).toBeNull();
		const state = await premiumState();
		expect(state.premiumType).toBeNull();
	});

	describe('checkout sessions', () => {
		const checkoutRequests: Array<Record<string, unknown>> = [];

		beforeEach(() => {
			checkoutRequests.length = 0;
			server.use(
				http.post('https://sandbox-api.polar.sh/v1/checkouts/', async ({request}) => {
					checkoutRequests.push((await request.json()) as Record<string, unknown>);
					return HttpResponse.json({
						id: 'checkout_polar_test',
						url: 'https://sandbox.polar.sh/checkout/checkout_polar_test',
					});
				}),
			);
		});

		afterEach(() => {
			server.resetHandlers();
		});

		it('checks out the monthly product when the monthly cycle is requested', async () => {
			await enablePolar();
			const user = await getUserRepository().findUniqueAssert(userId);
			const url = await service.createCheckoutSession(user, 'monthly');
			expect(url).toBe('https://sandbox.polar.sh/checkout/checkout_polar_test');
			expect(checkoutRequests).toHaveLength(1);
			expect(checkoutRequests[0]?.products).toEqual([PRODUCT_ID]);
		});

		it('checks out the yearly product when the yearly cycle is requested', async () => {
			await enablePolar();
			const user = await getUserRepository().findUniqueAssert(userId);
			const url = await service.createCheckoutSession(user, 'yearly');
			expect(url).toBe('https://sandbox.polar.sh/checkout/checkout_polar_test');
			expect(checkoutRequests).toHaveLength(1);
			expect(checkoutRequests[0]?.products).toEqual([YEARLY_PRODUCT_ID]);
		});

		it('checks out the monthly product when no cycle is requested', async () => {
			await enablePolar();
			const user = await getUserRepository().findUniqueAssert(userId);
			const url = await service.createCheckoutSession(user);
			expect(url).toBe('https://sandbox.polar.sh/checkout/checkout_polar_test');
			expect(checkoutRequests).toHaveLength(1);
			expect(checkoutRequests[0]?.products).toEqual([PRODUCT_ID]);
		});

		it('rejects a checkout for a cycle whose product is not configured', async () => {
			await enablePolar({yearly_product_id: null});
			const user = await getUserRepository().findUniqueAssert(userId);
			await expect(service.createCheckoutSession(user, 'yearly')).rejects.toBeInstanceOf(PolarNotAvailableError);
			expect(checkoutRequests).toHaveLength(0);
		});

		it('accepts a billing_cycle in the checkout endpoint body', async () => {
			await enablePolar();
			const response = await createBuilder<UrlResponse>(harness, account.token)
				.post('/users/@me/premium/polar/checkout')
				.body({billing_cycle: 'yearly'})
				.expect(HTTP_STATUS.OK)
				.execute();
			expect(response.url).toBe('https://sandbox.polar.sh/checkout/checkout_polar_test');
			expect(checkoutRequests).toHaveLength(1);
			expect(checkoutRequests[0]?.products).toEqual([YEARLY_PRODUCT_ID]);
		});

		it('accepts an empty body at the checkout endpoint and checks out the monthly product', async () => {
			await enablePolar();
			const response = await createBuilder<UrlResponse>(harness, account.token)
				.post('/users/@me/premium/polar/checkout')
				.expect(HTTP_STATUS.OK)
				.execute();
			expect(response.url).toBe('https://sandbox.polar.sh/checkout/checkout_polar_test');
			expect(checkoutRequests).toHaveLength(1);
			expect(checkoutRequests[0]?.products).toEqual([PRODUCT_ID]);
		});

		it('rejects a promo checkout while the launch promo is disabled', async () => {
			await enablePolar();
			const user = await getUserRepository().findUniqueAssert(userId);
			await expect(service.createCheckoutSession(user, 'promo')).rejects.toBeInstanceOf(PolarNotAvailableError);
			expect(checkoutRequests).toHaveLength(0);
		});

		it('rejects a promo checkout when the promo product is not configured', async () => {
			await enablePolar({promo_product_id: null});
			const user = await getUserRepository().findUniqueAssert(userId);
			await expect(service.createCheckoutSession(user, 'promo')).rejects.toBeInstanceOf(PolarNotAvailableError);
			expect(checkoutRequests).toHaveLength(0);
		});

		it('rejects the promo plan at the checkout endpoint while disabled', async () => {
			await enablePolar();
			await createBuilder(harness, account.token)
				.post('/users/@me/premium/polar/checkout')
				.body({plan: 'promo'})
				.expect(HTTP_STATUS.BAD_REQUEST)
				.execute();
			expect(checkoutRequests).toHaveLength(0);
		});

		it('checks out the 1 month gift product for a 1 month gift', async () => {
			await enablePolar();
			const user = await getUserRepository().findUniqueAssert(userId);
			const url = await service.createGiftCheckoutSession(user, '1_month');
			expect(url).toBe('https://sandbox.polar.sh/checkout/checkout_polar_test');
			expect(checkoutRequests).toHaveLength(1);
			expect(checkoutRequests[0]?.products).toEqual([GIFT_1_MONTH_PRODUCT_ID]);
			expect(checkoutRequests[0]?.external_customer_id).toBe(userId.toString());
			expect(checkoutRequests[0]?.metadata).toEqual({
				larixy_user_id: userId.toString(),
				larixy_gift_duration_months: '1',
			});
		});

		it('checks out the 1 year gift product for a 1 year gift', async () => {
			await enablePolar();
			const user = await getUserRepository().findUniqueAssert(userId);
			const url = await service.createGiftCheckoutSession(user, '1_year');
			expect(url).toBe('https://sandbox.polar.sh/checkout/checkout_polar_test');
			expect(checkoutRequests).toHaveLength(1);
			expect(checkoutRequests[0]?.products).toEqual([GIFT_1_YEAR_PRODUCT_ID]);
			expect(checkoutRequests[0]?.metadata).toEqual({
				larixy_user_id: userId.toString(),
				larixy_gift_duration_months: '12',
			});
		});

		it('attaches the creator discount and code to a gift checkout', async () => {
			await enablePolar();
			const creatorService = new CreatorCodeService(new CreatorCodeRepository());
			const owner = await createTestAccount(harness);
			await creatorService.createCode({
				code: 'STREAMER',
				ownerUserId: createUserID(BigInt(owner.userId)),
				commissionPercent: 40,
			});
			await creatorService.saveCodeForUser(userId, 'STREAMER');
			const discountRequests: Array<Record<string, unknown>> = [];
			server.use(
				http.post('https://sandbox-api.polar.sh/v1/discounts/', async ({request}) => {
					discountRequests.push((await request.json()) as Record<string, unknown>);
					return HttpResponse.json({id: 'discount_polar_test'});
				}),
			);
			const user = await getUserRepository().findUniqueAssert(userId);
			const url = await service.createGiftCheckoutSession(user, '1_year');
			expect(url).toBe('https://sandbox.polar.sh/checkout/checkout_polar_test');
			expect(discountRequests).toHaveLength(1);
			expect(discountRequests[0]?.products).toEqual([
				PRODUCT_ID,
				YEARLY_PRODUCT_ID,
				GIFT_1_MONTH_PRODUCT_ID,
				GIFT_1_YEAR_PRODUCT_ID,
			]);
			expect(checkoutRequests).toHaveLength(1);
			expect(checkoutRequests[0]?.discount_id).toBe('discount_polar_test');
			expect(checkoutRequests[0]?.allow_discount_codes).toBe(false);
			expect(checkoutRequests[0]?.metadata).toEqual({
				larixy_user_id: userId.toString(),
				larixy_gift_duration_months: '12',
				larixy_creator_code: 'STREAMER',
			});
		});

		it('widens an existing creator discount to the gift products', async () => {
			await enablePolar();
			const creatorService = new CreatorCodeService(new CreatorCodeRepository());
			const owner = await createTestAccount(harness);
			const row = await creatorService.createCode({
				code: 'STREAMER',
				ownerUserId: createUserID(BigInt(owner.userId)),
				commissionPercent: 40,
			});
			await creatorService.rememberPolarDiscountId(row, 'discount_existing_test');
			await creatorService.saveCodeForUser(userId, 'STREAMER');
			const patchRequests: Array<Record<string, unknown>> = [];
			server.use(
				http.patch('https://sandbox-api.polar.sh/v1/discounts/discount_existing_test', async ({request}) => {
					patchRequests.push((await request.json()) as Record<string, unknown>);
					return HttpResponse.json({id: 'discount_existing_test'});
				}),
			);
			const user = await getUserRepository().findUniqueAssert(userId);
			await service.createGiftCheckoutSession(user, '1_month');
			expect(patchRequests).toHaveLength(1);
			expect(patchRequests[0]?.products).toEqual([
				PRODUCT_ID,
				YEARLY_PRODUCT_ID,
				GIFT_1_MONTH_PRODUCT_ID,
				GIFT_1_YEAR_PRODUCT_ID,
			]);
			expect(checkoutRequests[0]?.discount_id).toBe('discount_existing_test');
		});

		it('rejects a gift checkout for a duration whose product is not configured', async () => {
			await enablePolar({gift_1_year_product_id: null});
			const user = await getUserRepository().findUniqueAssert(userId);
			await expect(service.createGiftCheckoutSession(user, '1_year')).rejects.toBeInstanceOf(PolarNotAvailableError);
			expect(checkoutRequests).toHaveLength(0);
		});

		it('accepts a duration in the gift checkout endpoint body', async () => {
			await enablePolar();
			const response = await createBuilder<UrlResponse>(harness, account.token)
				.post('/users/@me/premium/polar/gift/checkout')
				.body({duration: '1_year'})
				.expect(HTTP_STATUS.OK)
				.execute();
			expect(response.url).toBe('https://sandbox.polar.sh/checkout/checkout_polar_test');
			expect(checkoutRequests).toHaveLength(1);
			expect(checkoutRequests[0]?.products).toEqual([GIFT_1_YEAR_PRODUCT_ID]);
		});

		it('checks out the boost product with boost metadata and no creator code', async () => {
			await enablePolar();
			const creatorService = new CreatorCodeService(new CreatorCodeRepository());
			const owner = await createTestAccount(harness);
			await creatorService.createCode({
				code: 'STREAMER',
				ownerUserId: createUserID(BigInt(owner.userId)),
				commissionPercent: 40,
			});
			await creatorService.saveCodeForUser(userId, 'STREAMER');
			const user = await getUserRepository().findUniqueAssert(userId);
			const url = await service.createBoostCheckoutSession(user, createGuildID(123456789n));
			expect(url).toBe('https://sandbox.polar.sh/checkout/checkout_polar_test');
			expect(checkoutRequests).toHaveLength(1);
			expect(checkoutRequests[0]?.products).toEqual([BOOST_PRODUCT_ID]);
			expect(checkoutRequests[0]?.discount_id).toBeUndefined();
			expect(checkoutRequests[0]?.metadata).toEqual({
				larixy_user_id: userId.toString(),
				larixy_boost: '1',
				larixy_boost_quantity: '1',
				larixy_boost_guild_id: '123456789',
			});
		});

		it('checks out multiple boosts as one subscription at the ad-hoc total price', async () => {
			await enablePolar();
			server.use(
				http.get(`https://sandbox-api.polar.sh/v1/products/${BOOST_PRODUCT_ID}`, () =>
					HttpResponse.json({
						id: BOOST_PRODUCT_ID,
						prices: [{amount_type: 'fixed', price_amount: 299, price_currency: 'usd'}],
					}),
				),
			);
			const user = await getUserRepository().findUniqueAssert(userId);
			await service.createBoostCheckoutSession(user, null, 3);
			expect(checkoutRequests).toHaveLength(1);
			expect(checkoutRequests[0]?.prices).toEqual({
				[BOOST_PRODUCT_ID]: [{amount_type: 'fixed', price_amount: 897, price_currency: 'usd'}],
			});
			expect((checkoutRequests[0]?.metadata as Record<string, string> | undefined)?.larixy_boost_quantity).toBe('3');
		});

		it('rejects a boost checkout when the boost product is not configured', async () => {
			await enablePolar({boost_product_id: null});
			const user = await getUserRepository().findUniqueAssert(userId);
			await expect(service.createBoostCheckoutSession(user)).rejects.toBeInstanceOf(PolarNotAvailableError);
			expect(checkoutRequests).toHaveLength(0);
		});

		it('rejects a second premium checkout while a Polar premium subscription is live', async () => {
			await enablePolar();
			await deliver('subscription.active', subscriptionData(userId));
			const user = await getUserRepository().findUniqueAssert(userId);
			await expect(service.createCheckoutSession(user, 'monthly')).rejects.toBeInstanceOf(PremiumPurchaseBlockedError);
			expect(checkoutRequests).toHaveLength(0);
		});

		it('does not block a premium checkout for a gift buyer with only a customer link', async () => {
			await enablePolar();
			await deliver('order.paid', giftOrderData(userId));
			const user = await getUserRepository().findUniqueAssert(userId);
			const url = await service.createCheckoutSession(user, 'monthly');
			expect(url).toBe('https://sandbox.polar.sh/checkout/checkout_polar_test');
			expect(checkoutRequests).toHaveLength(1);
			expect(checkoutRequests[0]?.products).toEqual([PRODUCT_ID]);
		});

		it('cancels an extra boost at period end through the Polar API', async () => {
			await enablePolar();
			await deliver('subscription.active', boostSubscriptionData(userId));
			const patchRequests: Array<Record<string, unknown>> = [];
			server.use(
				http.patch(`https://sandbox-api.polar.sh/v1/subscriptions/${BOOST_SUBSCRIPTION_ID}`, async ({request}) => {
					patchRequests.push((await request.json()) as Record<string, unknown>);
					return HttpResponse.json({
						id: BOOST_SUBSCRIPTION_ID,
						customer_id: CUSTOMER_ID,
						product_id: BOOST_PRODUCT_ID,
						status: 'active',
						cancel_at_period_end: true,
						current_period_end: PERIOD_END.toISOString(),
					});
				}),
			);
			const user = await getUserRepository().findUniqueAssert(userId);
			const slot = await service.cancelBoostSubscription(user, `extra:${BOOST_SUBSCRIPTION_ID}`);
			expect(patchRequests).toEqual([{cancel_at_period_end: true}]);
			expect(slot.status).toBe('cancel_at_period_end');
			const row = await new PolarRepository().findBoostSubscription(BOOST_SUBSCRIPTION_ID);
			expect(row?.cancel_at_period_end).toBe(true);
		});
	});
});
