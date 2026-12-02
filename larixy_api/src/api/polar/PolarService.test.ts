// SPDX-License-Identifier: AGPL-3.0-or-later

import {createTestAccount, type TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createUserID, type UserID} from '@app/api/BrandedTypes';
import {getGatewayService} from '@app/api/middleware/ServiceRegistry';
import {getInstanceConfigRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {PolarRepository} from '@app/api/polar/PolarRepository';
import {PolarService} from '@app/api/polar/PolarService';
import {computePolarWebhookSignature} from '@app/api/polar/PolarWebhookSignature';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import {UserPremiumTypes} from '@larixy/constants/src/UserConstants';
import {PolarNotAvailableError} from '@larixy/errors/src/domains/payment/PolarNotAvailableError';
import {PolarWebhookSignatureInvalidError} from '@larixy/errors/src/domains/payment/PolarWebhookSignatureInvalidError';
import {PolarWebhookSignatureMissingError} from '@larixy/errors/src/domains/payment/PolarWebhookSignatureMissingError';
import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vitest';

const WEBHOOK_SECRET = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw';
const PRODUCT_ID = '588e3b9a-e768-4a31-8350-4d9f25afd5b9';
const YEARLY_PRODUCT_ID = 'yearly-product-test';
const PROMO_PRODUCT_ID = 'promo-product-test';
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

	async function enablePolar(): Promise<void> {
		await getInstanceConfigRepository().setInstanceIntegrationsConfig({
			polar: {
				enabled: true,
				test_mode: true,
				access_token: 'polar_at_test_token',
				webhook_secret: WEBHOOK_SECRET,
				monthly_product_id: PRODUCT_ID,
				yearly_product_id: YEARLY_PRODUCT_ID,
				promo_product_id: PROMO_PRODUCT_ID,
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
});
