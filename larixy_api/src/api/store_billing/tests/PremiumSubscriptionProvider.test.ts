// SPDX-License-Identifier: AGPL-3.0-or-later

import {createTestAccount, type TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createUserID} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import {getInstanceConfigRepository} from '@app/api/middleware/ServiceSingletons';
import {PolarRepository} from '@app/api/polar/PolarRepository';
import type {StoreEntitlementService} from '@app/api/store_billing/StoreEntitlementService';
import {
	createTestStoreEntitlementService,
	seedStorePurchase,
	setTestPremium,
} from '@app/api/store_billing/tests/StoreBillingTestUtils';
import {createTestUserWithPremium} from '@app/api/stripe/tests/StripeWebhookTestUtils';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import {createStripeApiHandlers} from '@app/api/test/msw/handlers/StripeApiHandlers';
import {server} from '@app/api/test/msw/server';
import {HTTP_STATUS} from '@app/api/test/TestConstants';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import {UserPremiumTypes} from '@larixy/constants/src/UserConstants';
import type {PremiumStateResponse} from '@larixy/schema/src/domains/premium/PremiumSchemas';
import {ms} from 'itty-time';
import {HttpResponse, http} from 'msw';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it} from 'vitest';

describe('Premium state subscription provider', () => {
	let harness: ApiTestHarness;
	let service: StoreEntitlementService;

	beforeAll(async () => {
		harness = await createApiTestHarness();
	});

	afterAll(async () => {
		await harness.shutdown();
	});

	beforeEach(async () => {
		await harness.resetData();
		server.use(...createStripeApiHandlers().handlers);
		service = createTestStoreEntitlementService();
	});

	afterEach(() => {
		server.resetHandlers();
	});

	async function getState(account: TestAccount): Promise<PremiumStateResponse> {
		return createBuilder<PremiumStateResponse>(harness, account.token)
			.get('/premium/state')
			.expect(HTTP_STATUS.OK)
			.execute();
	}

	async function seedPolarSubscription(account: TestAccount, periodEnd: Date): Promise<void> {
		await setTestPremium(harness, account.token, account.userId, {
			premium_type: UserPremiumTypes.SUBSCRIPTION,
			premium_until: periodEnd.toISOString(),
			premium_billing_cycle: 'monthly',
		});
		await new PolarRepository().upsertLink(createUserID(BigInt(account.userId)), {
			polar_customer_id: `cust_provider_${account.userId}`,
			polar_subscription_id: `sub_polar_provider_${account.userId}`,
			status: 'active',
			current_period_end: periodEnd,
		});
	}

	async function makeStripeSubscriber(account: TestAccount, premiumUntil: Date): Promise<void> {
		await setTestPremium(harness, account.token, account.userId, {
			premium_type: UserPremiumTypes.SUBSCRIPTION,
			premium_until: premiumUntil.toISOString(),
			premium_billing_cycle: 'monthly',
			stripe_customer_id: `cus_provider_${account.userId}`,
			stripe_subscription_id: `sub_provider_${account.userId}`,
		});
	}

	it('reports null for a stale Stripe subscription id without a billing cycle', async () => {
		const account = await createTestUserWithPremium(harness, UserPremiumTypes.SUBSCRIPTION, {
			premiumUntil: new Date(Date.now() + ms('30 days')),
			stripeSubscriptionId: 'sub_provider_stale',
		});
		const state = await getState(account);
		expect(state.actual.premium_billing_cycle).toBeNull();
		expect(state.subscription_provider).toBeNull();
	});

	it('reports the provider paid through later when Stripe and a store both bill', async () => {
		const stripeLater = await createTestAccount(harness);
		const stripeLaterId = createUserID(BigInt(stripeLater.userId));
		await makeStripeSubscriber(stripeLater, new Date(Date.now() + ms('60 days')));
		await seedStorePurchase(stripeLaterId, {expires_at: new Date(Date.now() + ms('20 days'))});
		await service.applyStoreEntitlementToUser(stripeLaterId);
		const stripeLaterState = await getState(stripeLater);
		expect(stripeLaterState.store?.provider).toBe('app_store');
		expect(stripeLaterState.subscription_provider).toBe('stripe');

		const storeLater = await createTestAccount(harness);
		const storeLaterId = createUserID(BigInt(storeLater.userId));
		await makeStripeSubscriber(storeLater, new Date(Date.now() + ms('10 days')));
		await seedStorePurchase(storeLaterId, {expires_at: new Date(Date.now() + ms('90 days'))});
		await service.applyStoreEntitlementToUser(storeLaterId);
		const storeLaterState = await getState(storeLater);
		expect(storeLaterState.subscription_provider).toBe('app_store');
	});

	it('reports stripe on a self-hosted instance and ignores store rows', async () => {
		const account = await createTestAccount(harness);
		await makeStripeSubscriber(account, new Date(Date.now() + ms('30 days')));
		await seedStorePurchase(createUserID(BigInt(account.userId)), {expires_at: new Date(Date.now() + ms('90 days'))});
		const originalSelfHosted = Config.instance.selfHosted;
		Config.instance.selfHosted = true;
		try {
			const state = await getState(account);
			expect(state.store).toBeNull();
			expect(state.subscription_provider).toBe('stripe');
		} finally {
			Config.instance.selfHosted = originalSelfHosted;
		}
	});

	it('reports polar for an active Polar subscription', async () => {
		const account = await createTestAccount(harness);
		await seedPolarSubscription(account, new Date(Date.now() + ms('30 days')));
		const state = await getState(account);
		expect(state.subscription_provider).toBe('polar');
	});

	it('reports stripe when Stripe is paid through later than Polar', async () => {
		const account = await createTestAccount(harness);
		await seedPolarSubscription(account, new Date(Date.now() + ms('30 days')));
		await makeStripeSubscriber(account, new Date(Date.now() + ms('60 days')));
		const state = await getState(account);
		expect(state.subscription_provider).toBe('stripe');
	});

	it('reports the polar block as unavailable when Polar is not configured', async () => {
		const account = await createTestAccount(harness);
		const state = await getState(account);
		expect(state.polar).toEqual({
			available: false,
			monthly: false,
			yearly: false,
			monthly_price: null,
			yearly_price: null,
			promo: false,
			promo_price: null,
			gift_1_month: false,
			gift_1_year: false,
			gift_1_month_price: null,
			gift_1_year_price: null,
		});
	});

	it('reports the polar block from the configured gift products', async () => {
		const account = await createTestAccount(harness);
		await getInstanceConfigRepository().setInstanceIntegrationsConfig({
			polar: {
				enabled: true,
				test_mode: true,
				access_token: 'polar_at_test_token',
				webhook_secret: 'polar_test_webhook_secret',
				monthly_product_id: 'monthly-product-test',
				yearly_product_id: null,
				promo_product_id: null,
				gift_1_month_product_id: 'gift-1-month-product-test',
				gift_1_year_product_id: null,
			},
		});
		server.use(
			http.get('https://sandbox-api.polar.sh/v1/products/monthly-product-test', () =>
				HttpResponse.json({
					id: 'monthly-product-test',
					prices: [{amount_type: 'fixed', price_amount: 499, price_currency: 'usd'}],
				}),
			),
		);
		const state = await getState(account);
		expect(state.polar).toEqual({
			available: true,
			monthly: true,
			yearly: false,
			monthly_price: {amount_minor: 499, currency: 'usd'},
			yearly_price: null,
			promo: false,
			promo_price: null,
			gift_1_month: true,
			gift_1_year: false,
			gift_1_month_price: null,
			gift_1_year_price: null,
		});
	});

	it('reports the polar subscription plans with the prices read from Polar', async () => {
		const account = await createTestAccount(harness);
		await getInstanceConfigRepository().setInstanceIntegrationsConfig({
			polar: {
				enabled: true,
				test_mode: true,
				access_token: 'polar_at_test_token',
				webhook_secret: 'polar_test_webhook_secret',
				monthly_product_id: 'monthly-price-test',
				yearly_product_id: 'yearly-price-test',
				promo_product_id: 'promo-price-test',
				gift_1_month_product_id: null,
				gift_1_year_product_id: null,
			},
		});
		server.use(
			http.get('https://sandbox-api.polar.sh/v1/products/monthly-price-test', () =>
				HttpResponse.json({
					id: 'monthly-price-test',
					prices: [{amount_type: 'fixed', price_amount: 499, price_currency: 'usd'}],
				}),
			),
			http.get('https://sandbox-api.polar.sh/v1/products/yearly-price-test', () =>
				HttpResponse.json({
					id: 'yearly-price-test',
					prices: [{amount_type: 'fixed', price_amount: 3999, price_currency: 'usd'}],
				}),
			),
			http.get('https://sandbox-api.polar.sh/v1/products/promo-price-test', () =>
				HttpResponse.json({
					id: 'promo-price-test',
					prices: [{amount_type: 'fixed', price_amount: 100, price_currency: 'usd'}],
				}),
			),
		);
		const state = await getState(account);
		expect(state.polar).toEqual({
			available: true,
			monthly: true,
			yearly: true,
			monthly_price: {amount_minor: 499, currency: 'usd'},
			yearly_price: {amount_minor: 3999, currency: 'usd'},
			promo: true,
			promo_price: {amount_minor: 100, currency: 'usd'},
			gift_1_month: false,
			gift_1_year: false,
			gift_1_month_price: null,
			gift_1_year_price: null,
		});
	});

	it('keeps the polar plans available with null prices when the Polar API fails', async () => {
		const account = await createTestAccount(harness);
		await getInstanceConfigRepository().setInstanceIntegrationsConfig({
			polar: {
				enabled: true,
				test_mode: true,
				access_token: 'polar_at_test_token',
				webhook_secret: 'polar_test_webhook_secret',
				monthly_product_id: 'monthly-failing-test',
				yearly_product_id: null,
				promo_product_id: null,
				gift_1_month_product_id: null,
				gift_1_year_product_id: null,
			},
		});
		server.use(
			http.get(
				'https://sandbox-api.polar.sh/v1/products/monthly-failing-test',
				() => new HttpResponse(null, {status: 500}),
			),
		);
		const state = await getState(account);
		expect(state.polar).toEqual({
			available: true,
			monthly: true,
			yearly: false,
			monthly_price: null,
			yearly_price: null,
			promo: false,
			promo_price: null,
			gift_1_month: false,
			gift_1_year: false,
			gift_1_month_price: null,
			gift_1_year_price: null,
		});
	});

	it('reports the polar block as unavailable while the integration is disabled', async () => {
		const account = await createTestAccount(harness);
		await getInstanceConfigRepository().setInstanceIntegrationsConfig({
			polar: {
				enabled: false,
				test_mode: true,
				access_token: 'polar_at_test_token',
				webhook_secret: 'polar_test_webhook_secret',
				monthly_product_id: 'monthly-product-test',
				yearly_product_id: null,
				promo_product_id: null,
				gift_1_month_product_id: 'gift-1-month-product-test',
				gift_1_year_product_id: 'gift-1-year-product-test',
			},
		});
		const state = await getState(account);
		expect(state.polar).toEqual({
			available: false,
			monthly: false,
			yearly: false,
			monthly_price: null,
			yearly_price: null,
			promo: false,
			promo_price: null,
			gift_1_month: false,
			gift_1_year: false,
			gift_1_month_price: null,
			gift_1_year_price: null,
		});
	});

	it('reports null when the Polar link has no subscription (one-time promo only)', async () => {
		const account = await createTestAccount(harness);
		const periodEnd = new Date(Date.now() + ms('90 days'));
		await setTestPremium(harness, account.token, account.userId, {
			premium_type: UserPremiumTypes.SUBSCRIPTION,
			premium_until: periodEnd.toISOString(),
		});
		await new PolarRepository().upsertLink(createUserID(BigInt(account.userId)), {
			polar_customer_id: `cust_provider_${account.userId}`,
		});
		const state = await getState(account);
		expect(state.subscription_provider).toBeNull();
	});
});
