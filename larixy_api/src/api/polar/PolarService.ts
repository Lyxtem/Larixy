// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import {createUserID} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import {CREATOR_DISCOUNT_PERCENT, isDiscountEligible} from '@app/api/creator/CreatorCodeLogic';
import {CreatorCodeRepository} from '@app/api/creator/CreatorCodeRepository';
import {CreatorCodeService} from '@app/api/creator/CreatorCodeService';
import type {PolarSubscriptionRow} from '@app/api/database/types/PolarTypes';
import type {IGatewayService} from '@app/api/infrastructure/IGatewayService';
import type {InstanceConfigRepository} from '@app/api/instance/InstanceConfigRepository';
import {Logger} from '@app/api/Logger';
import {createGiftCodeRow, generateUniqueGiftCode, mapGiftDurationMonthsToFields} from '@app/api/models/GiftCode';
import type {User} from '@app/api/models/User';
import {bumpGiftInventory} from '@app/api/user/GiftInventory';
import type {UserRepository} from '@app/api/user/repositories/UserRepository';
import {getPremiumPaymentRecoveryGraceMs} from '@app/api/user/UserHelpers';
import {PolarNoSubscriptionError} from '@larixy/errors/src/domains/payment/PolarNoSubscriptionError';
import {PolarNotAvailableError} from '@larixy/errors/src/domains/payment/PolarNotAvailableError';
import {PolarWebhookSignatureInvalidError} from '@larixy/errors/src/domains/payment/PolarWebhookSignatureInvalidError';
import {PolarWebhookSignatureMissingError} from '@larixy/errors/src/domains/payment/PolarWebhookSignatureMissingError';
import type {PolarGiftDuration} from '@larixy/schema/src/domains/premium/PremiumSchemas';
import {
	type PolarCheckoutSessionResponse,
	PolarClient,
	type PolarCustomerSessionResponse,
	type PolarSubscriptionResponse,
} from './PolarClient';
import {PolarPremiumService} from './PolarPremiumService';
import type {PolarRepository} from './PolarRepository';
import {verifyPolarWebhookSignature} from './PolarWebhookSignature';

const POLAR_USER_ID_METADATA_KEY = 'larixy_user_id';
const POLAR_GIFT_DURATION_METADATA_KEY = 'larixy_gift_duration_months';
const POLAR_CREATOR_CODE_METADATA_KEY = 'larixy_creator_code';

// The promo product is a one-time purchase that grants this many calendar
// months of premium from the moment the order is paid.
const POLAR_PROMO_TERM_MONTHS = 3;

// Gift products are one-time purchases too: a paid gift order mints a gift
// code of this many months for the buyer instead of granting them premium.
const POLAR_GIFT_DURATION_MONTHS: Record<PolarGiftDuration, number> = {
	'1_month': 1,
	'1_year': 12,
};

interface PolarProductIds {
	monthlyProductId: string | null;
	yearlyProductId: string | null;
	promoProductId: string | null;
	gift1MonthProductId: string | null;
	gift1YearProductId: string | null;
}

interface ResolvedPolarConfig extends PolarProductIds {
	accessToken: string;
	webhookSecret: string;
	testMode: boolean;
}

function addMonths(date: Date, months: number): Date {
	const next = new Date(date);
	next.setMonth(next.getMonth() + months);
	return next;
}

interface PolarWebhookEvent {
	type: string;
	data?: Record<string, unknown>;
}

function readString(value: unknown): string | null {
	return typeof value === 'string' && value.length > 0 ? value : null;
}

function readDate(value: unknown): Date | null {
	const raw = readString(value);
	if (!raw) {
		return null;
	}
	const parsed = new Date(raw);
	return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function extractCustomerId(data: Record<string, unknown>): string | null {
	const direct = readString(data.customer_id);
	if (direct) {
		return direct;
	}
	const customer = data.customer;
	if (customer !== null && typeof customer === 'object') {
		return readString((customer as Record<string, unknown>).id);
	}
	return null;
}

function parseUserId(raw: string | null): UserID | null {
	if (!raw || !/^\d+$/.test(raw)) {
		return null;
	}
	try {
		return createUserID(BigInt(raw));
	} catch {
		return null;
	}
}

function extractMetadataUserId(data: Record<string, unknown>): UserID | null {
	const metadata = data.metadata;
	if (metadata === null || typeof metadata !== 'object') {
		return null;
	}
	return parseUserId(readString((metadata as Record<string, unknown>)[POLAR_USER_ID_METADATA_KEY]));
}

function extractExternalCustomerId(data: Record<string, unknown>): UserID | null {
	const direct = parseUserId(readString(data.customer_external_id));
	if (direct) {
		return direct;
	}
	const customer = data.customer;
	if (customer !== null && typeof customer === 'object') {
		return parseUserId(readString((customer as Record<string, unknown>).external_id));
	}
	return null;
}

/** What a premium checkout session sells: a subscription cycle, or the one-time launch promo. */
export type PolarCheckoutPlan = 'monthly' | 'yearly' | 'promo';

export class PolarService {
	private readonly premiumService: PolarPremiumService;
	// Discounts already widened to the full product set in this process,
	// so repeat checkouts skip the Polar PATCH.
	private readonly widenedDiscountIds = new Set<string>();

	constructor(
		private userRepository: UserRepository,
		private gatewayService: IGatewayService,
		private instanceConfigRepository: InstanceConfigRepository,
		private polarRepository: PolarRepository,
		private creatorCodeService: CreatorCodeService = new CreatorCodeService(new CreatorCodeRepository()),
	) {
		this.premiumService = new PolarPremiumService(userRepository, gatewayService);
	}

	async createCheckoutSession(user: User, plan?: PolarCheckoutPlan, creatorCode?: string): Promise<string> {
		const config = await this.requireAvailableConfig();
		// An explicit plan checks out exactly that plan's product and
		// fails when it is not configured: a subscription cycle, or the
		// one-time promo product, whose paid order grants the fixed term
		// to this same account through the webhook (see handlePaidOrder).
		// Without a plan the default is the monthly product, falling back
		// to the yearly product so instances that only configured the
		// yearly plan keep selling.
		let productId: string | null;
		if (plan === 'promo') {
			// The launch promo is disabled: no new promo checkout can be
			// created. The webhook still recognises the promo product so
			// an order paid before this change still grants its term.
			productId = null;
		} else if (plan === 'yearly') {
			productId = config.yearlyProductId;
		} else if (plan === 'monthly') {
			productId = config.monthlyProductId;
		} else {
			productId = config.monthlyProductId ?? config.yearlyProductId;
		}
		if (!productId) {
			throw new PolarNotAvailableError();
		}
		const link = await this.polarRepository.findLinkByUser(user.id);
		const client = new PolarClient(config.accessToken, config.testMode);
		const {codeRow, discountId} = await this.resolveCreatorDiscount(user, client, config, plan, creatorCode);
		const session: PolarCheckoutSessionResponse = await client.createCheckoutSession({
			productId,
			customerId: link?.polar_customer_id ?? undefined,
			externalCustomerId: user.id.toString(),
			customerEmail: user.email ?? undefined,
			customerName: user.globalName ?? user.username,
			metadata: {
				[POLAR_USER_ID_METADATA_KEY]: user.id.toString(),
				...(codeRow ? {[POLAR_CREATOR_CODE_METADATA_KEY]: codeRow.code} : {}),
			},
			successUrl: `${Config.endpoints.webApp}/premium-callback?status=success`,
			discountId,
		});
		return session.url;
	}

	/**
	 * Creates a checkout session for one of the gift products. Gifts are
	 * one-time purchases: the paid order that comes back through the webhook
	 * mints a gift code for the buyer (see handlePaidGiftOrder). The creator
	 * code saved on the account rides along exactly like a subscription
	 * checkout: the 10% creator discount attached locked, and the
	 * code in metadata so the paid order records the commission.
	 */
	async createGiftCheckoutSession(user: User, duration: PolarGiftDuration): Promise<string> {
		const config = await this.requireAvailableConfig();
		const productId = duration === '1_month' ? config.gift1MonthProductId : config.gift1YearProductId;
		if (!productId) {
			throw new PolarNotAvailableError();
		}
		const link = await this.polarRepository.findLinkByUser(user.id);
		const client = new PolarClient(config.accessToken, config.testMode);
		const {codeRow, discountId} = await this.resolveCreatorDiscount(user, client, config, undefined, undefined);
		const session: PolarCheckoutSessionResponse = await client.createCheckoutSession({
			productId,
			customerId: link?.polar_customer_id ?? undefined,
			externalCustomerId: user.id.toString(),
			customerEmail: user.email ?? undefined,
			customerName: user.globalName ?? user.username,
			metadata: {
				[POLAR_USER_ID_METADATA_KEY]: user.id.toString(),
				[POLAR_GIFT_DURATION_METADATA_KEY]: String(POLAR_GIFT_DURATION_MONTHS[duration]),
				...(codeRow ? {[POLAR_CREATOR_CODE_METADATA_KEY]: codeRow.code} : {}),
			},
			successUrl: `${Config.endpoints.webApp}/premium-callback?status=success`,
			discountId,
		});
		return session.url;
	}

	/**
	 * Creator code attribution shared by subscription and gift checkout:
	 * only a code that exists and is active is carried into checkout
	 * metadata. The 10% discount applies to every purchase made with
	 * the code, never on the promo; Polar duration 'once' keeps it off
	 * renewals. Falls back to the code saved on the account, so a buyer
	 * who saved it earlier (or arrived through a creator link on another
	 * device) is attributed even if the field was left empty this time.
	 * The discount covers every Premium product, gifts included, so the
	 * same discount attaches whichever checkout the buyer opens;
	 * discounts created before gift checkout carried the code are widened
	 * in place.
	 */
	private async resolveCreatorDiscount(
		user: User,
		client: PolarClient,
		config: ResolvedPolarConfig,
		plan: PolarCheckoutPlan | undefined,
		creatorCode: string | undefined,
	): Promise<{codeRow: Awaited<ReturnType<CreatorCodeService['resolveActiveCode']>>; discountId: string | undefined}> {
		const effectiveCreatorCode = creatorCode ?? (await this.creatorCodeService.savedCodeForUser(user.id));
		const codeRow = effectiveCreatorCode ? await this.creatorCodeService.resolveActiveCode(effectiveCreatorCode) : null;
		let discountId: string | undefined;
		if (
			codeRow &&
			isDiscountEligible({
				plan,
				ownerUserId: codeRow.owner_user_id.toString(),
				buyerUserId: user.id.toString(),
			})
		) {
			const productIds = [
				config.monthlyProductId,
				config.yearlyProductId,
				config.gift1MonthProductId,
				config.gift1YearProductId,
			].filter((id): id is string => id !== null);
			discountId = codeRow.polar_discount_id ?? undefined;
			try {
				if (!discountId) {
					const discount = await client.createPercentageDiscountOnce({
						name: `Creator code ${codeRow.code}`,
						basisPoints: CREATOR_DISCOUNT_PERCENT * 100,
						productIds,
					});
					discountId = discount.id;
					await this.creatorCodeService.rememberPolarDiscountId(codeRow, discount.id);
					this.widenedDiscountIds.add(discount.id);
				} else if (!this.widenedDiscountIds.has(discountId)) {
					await client.updateDiscountProducts(discountId, productIds);
					this.widenedDiscountIds.add(discountId);
				}
			} catch (error) {
				// Attribution and commission still work without the
				// discount; a missing discounts:write scope on the
				// Polar token must not block checkout.
				Logger.error({error, code: codeRow.code}, 'Polar creator discount could not be created or widened');
			}
		}
		if (codeRow) {
			Logger.info(
				{code: codeRow.code, discountAttached: discountId !== undefined},
				'Polar checkout creator code resolved',
			);
		}
		return {codeRow, discountId};
	}

	async cancelSubscription(user: User): Promise<void> {
		const config = await this.requireAvailableConfig();
		const link = await this.polarRepository.findLinkByUser(user.id);
		if (!link?.polar_subscription_id) {
			throw new PolarNoSubscriptionError();
		}
		const client = new PolarClient(config.accessToken, config.testMode);
		const updated: PolarSubscriptionResponse = await client.updateSubscription(link.polar_subscription_id, {
			cancel_at_period_end: true,
		});
		const currentPeriodEnd = readDate(updated.current_period_end);
		await this.polarRepository.upsertLink(user.id, {
			polar_customer_id: extractCustomerId(updated) ?? undefined,
			cancel_at_period_end: true,
			status: updated.status,
			...(currentPeriodEnd ? {current_period_end: currentPeriodEnd} : {}),
		});
		await this.premiumService.setWillCancel(user.id, true);
		Logger.debug(
			{userId: user.id, subscriptionId: link.polar_subscription_id},
			'Polar subscription set to cancel at period end',
		);
	}

	async createCustomerPortalSession(user: User): Promise<string> {
		const config = await this.requireAvailableConfig();
		const link = await this.polarRepository.findLinkByUser(user.id);
		if (!link?.polar_customer_id) {
			throw new PolarNoSubscriptionError();
		}
		const client = new PolarClient(config.accessToken, config.testMode);
		const session: PolarCustomerSessionResponse = await client.createCustomerSession(
			link.polar_customer_id,
			`${Config.endpoints.webApp}/premium-callback?status=closed-billing-portal`,
		);
		return session.customer_portal_url;
	}

	async handleWebhook(params: {
		body: string;
		webhookId: string | null;
		timestamp: string | null;
		signature: string | null;
	}): Promise<void> {
		const effective = await this.instanceConfigRepository.getEffectivePolarConfig();
		if (!effective.available || !effective.webhook_secret) {
			throw new PolarNotAvailableError();
		}
		if (!params.webhookId || !params.timestamp || !params.signature) {
			throw new PolarWebhookSignatureMissingError();
		}
		const verified = verifyPolarWebhookSignature({
			secret: effective.webhook_secret,
			webhookId: params.webhookId,
			timestamp: params.timestamp,
			signatureHeader: params.signature,
			body: params.body,
		});
		if (!verified) {
			throw new PolarWebhookSignatureInvalidError();
		}
		let event: PolarWebhookEvent;
		try {
			event = JSON.parse(params.body) as PolarWebhookEvent;
		} catch (error) {
			Logger.error({error}, 'Polar webhook body was not valid JSON');
			return;
		}
		if (typeof event.type !== 'string') {
			Logger.error('Polar webhook body had no event type');
			return;
		}
		if (await this.polarRepository.hasProcessedEvent(params.webhookId)) {
			Logger.debug({webhookId: params.webhookId, type: event.type}, 'Polar webhook delivery already processed');
			return;
		}
		await this.processEvent(event, {
			monthlyProductId: effective.monthly_product_id,
			yearlyProductId: effective.yearly_product_id,
			promoProductId: effective.promo_product_id,
			gift1MonthProductId: effective.gift_1_month_product_id,
			gift1YearProductId: effective.gift_1_year_product_id,
		});
		await this.polarRepository.recordProcessedEvent(params.webhookId, event.type);
	}

	private async processEvent(event: PolarWebhookEvent, products: PolarProductIds): Promise<void> {
		const data = event.data ?? {};
		if (event.type.startsWith('order.') || event.type.startsWith('refund.')) {
			if (event.type === 'order.paid') {
				await this.recordCreatorCommission(data);
				await this.handlePaidOrder(data, products);
			} else if (event.type === 'order.refunded' || event.type === 'refund.created') {
				const orderId = readString(data.order_id) ?? readString(data.id);
				if (orderId) {
					await this.creatorCodeService.reverseCommissionForOrder(orderId);
				}
			} else {
				Logger.info(
					{subscriptionId: readString(data.subscription_id), orderId: readString(data.id)},
					`Polar order event recorded: ${event.type}`,
				);
			}
			return;
		}
		if (!event.type.startsWith('subscription.')) {
			Logger.info({type: event.type}, 'Polar webhook event ignored');
			return;
		}

		const billingCycle = this.subscriptionBillingCycle(data, products);
		if (!billingCycle) {
			Logger.info(
				{type: event.type, productId: readString(data.product_id)},
				'Polar subscription event ignored: product is not a configured premium product',
			);
			return;
		}

		const subscriptionId = readString(data.id);
		const resolved = await this.resolveLinkedUser(data, subscriptionId);
		if (!resolved) {
			Logger.info(
				{type: event.type, subscriptionId, customerId: extractCustomerId(data)},
				'Polar webhook event could not be linked to a user',
			);
			return;
		}
		const {userId} = resolved;

		const patch = this.subscriptionPatch(data);
		const periodEnd = readDate(data.current_period_end);
		const periodStart = readDate(data.current_period_start);
		const status = readString(data.status);
		const willCancel = data.cancel_at_period_end === true;

		switch (event.type) {
			case 'subscription.created': {
				// A created subscription has not necessarily been paid for
				// yet; it only turns into premium if it is already active.
				await this.polarRepository.upsertLink(userId, patch);
				if (status === 'active' && periodEnd) {
					await this.premiumService.grantFromSubscriptionPeriod(
						userId,
						periodEnd,
						periodStart,
						willCancel,
						billingCycle,
					);
				}
				break;
			}
			case 'subscription.active': {
				await this.polarRepository.upsertLink(userId, {...patch, status: status ?? 'active'});
				if (periodEnd) {
					await this.premiumService.grantFromSubscriptionPeriod(
						userId,
						periodEnd,
						periodStart,
						willCancel,
						billingCycle,
					);
				} else {
					Logger.warn({userId, type: event.type}, 'Polar subscription event had no current_period_end to grant from');
				}
				break;
			}
			case 'subscription.cycled': {
				// Renewal: a new billing period started, so premium extends
				// to the new period end while the subscription is active.
				await this.polarRepository.upsertLink(userId, patch);
				if (status === 'active' && periodEnd) {
					await this.premiumService.grantFromSubscriptionPeriod(
						userId,
						periodEnd,
						periodStart,
						willCancel,
						billingCycle,
					);
				}
				break;
			}
			case 'subscription.updated': {
				await this.polarRepository.upsertLink(userId, patch);
				if (typeof data.cancel_at_period_end === 'boolean') {
					await this.premiumService.setWillCancel(userId, data.cancel_at_period_end);
				}
				if (status === 'past_due') {
					const graceEndsAt = new Date(Date.now() + getPremiumPaymentRecoveryGraceMs(billingCycle));
					await this.premiumService.startGracePeriod(userId, graceEndsAt);
				}
				break;
			}
			case 'subscription.canceled': {
				if (willCancel && periodEnd && periodEnd.getTime() > Date.now()) {
					await this.polarRepository.upsertLink(userId, {...patch, cancel_at_period_end: true});
					await this.premiumService.setWillCancel(userId, true);
				} else {
					await this.polarRepository.upsertLink(userId, {...patch, status: status ?? 'canceled'});
					await this.premiumService.revokePremium(userId);
				}
				break;
			}
			case 'subscription.revoked': {
				await this.polarRepository.upsertLink(userId, {...patch, status: status ?? 'canceled'});
				await this.premiumService.revokePremium(userId);
				break;
			}
			case 'subscription.paused': {
				// Polar stops billing and revokes benefits when a pause takes
				// effect, so premium ends with it; a later resume re-grants.
				await this.polarRepository.upsertLink(userId, {...patch, status: status ?? 'paused'});
				await this.premiumService.revokePremium(userId);
				break;
			}
			case 'subscription.resumed': {
				await this.polarRepository.upsertLink(userId, patch);
				if (status === 'active' && periodEnd) {
					await this.premiumService.grantFromSubscriptionPeriod(
						userId,
						periodEnd,
						periodStart,
						willCancel,
						billingCycle,
					);
				}
				break;
			}
			case 'subscription.uncanceled': {
				await this.polarRepository.upsertLink(userId, {...patch, cancel_at_period_end: false});
				await this.premiumService.setWillCancel(userId, false);
				break;
			}
			default: {
				Logger.info({type: event.type, userId}, 'Polar subscription event recorded without premium action');
				await this.polarRepository.upsertLink(userId, patch);
				break;
			}
		}
	}

	/**
	 * Maps a subscription payload to the billing cycle of the configured
	 * product it belongs to. Returns null for any other product: events for
	 * products that are not a configured premium plan never touch premium.
	 */
	private subscriptionBillingCycle(
		data: Record<string, unknown>,
		products: PolarProductIds,
	): 'monthly' | 'yearly' | null {
		const productId = readString(data.product_id);
		if (!productId) {
			return null;
		}
		if (products.monthlyProductId && productId === products.monthlyProductId) {
			return 'monthly';
		}
		if (products.yearlyProductId && productId === products.yearlyProductId) {
			return 'yearly';
		}
		return null;
	}

	/**
	 * Resolves the Larixy user a Polar payload belongs to, in the house
	 * order: checkout metadata, the customer's external id, the link stored
	 * for the subscription, then the link stored for the customer.
	 */
	private async resolveLinkedUser(
		data: Record<string, unknown>,
		subscriptionId: string | null,
	): Promise<{userId: UserID; link: PolarSubscriptionRow | null} | null> {
		const customerId = extractCustomerId(data);
		let link: PolarSubscriptionRow | null = null;
		let userId: UserID | null = extractMetadataUserId(data) ?? extractExternalCustomerId(data);
		if (!userId && subscriptionId) {
			link = await this.polarRepository.findLinkBySubscriptionId(subscriptionId);
			userId = link?.user_id ?? null;
		}
		if (!userId && customerId) {
			link = await this.polarRepository.findLinkByCustomerId(customerId);
			userId = link?.user_id ?? null;
		}
		if (!userId) {
			return null;
		}
		if (!link) {
			link = await this.polarRepository.findLinkByUser(userId);
		}
		return {userId, link};
	}

	private async recordCreatorCommission(data: Record<string, unknown>): Promise<void> {
		const orderId = readString(data.id);
		const metadata = data.metadata;
		const rawCode =
			metadata !== null && typeof metadata === 'object'
				? readString((metadata as Record<string, unknown>)[POLAR_CREATOR_CODE_METADATA_KEY])
				: null;
		if (!orderId || !rawCode) {
			return;
		}
		const resolved = await this.resolveLinkedUser(data, readString(data.subscription_id));
		if (!resolved) {
			return;
		}
		const amountRaw = data.amount ?? data.total_amount ?? data.net_amount;
		const amountCents = typeof amountRaw === 'number' ? Math.round(amountRaw) : 0;
		await this.creatorCodeService.recordCommissionForPaidOrder({
			orderId,
			rawCode,
			buyerUserId: resolved.userId,
			amountCents,
			currency: readString(data.currency) ?? 'usd',
		});
	}

	/**
	 * Handles a paid order. Two one-time products act: the promo product
	 * grants the buyer a fixed term of premium, and a gift product mints a
	 * gift code for the buyer. Paid orders for the subscription products are
	 * recorded only; their premium flows through the subscription events.
	 */
	private async handlePaidOrder(data: Record<string, unknown>, products: PolarProductIds): Promise<void> {
		const orderId = readString(data.id);
		const productId = readString(data.product_id);
		const giftDurationMonths = productId ? this.giftDurationMonths(productId, products) : null;
		if (giftDurationMonths !== null) {
			await this.handlePaidGiftOrder(data, orderId, giftDurationMonths);
			return;
		}
		if (!products.promoProductId || productId !== products.promoProductId) {
			Logger.info(
				{subscriptionId: readString(data.subscription_id), orderId},
				'Polar order event recorded: order.paid',
			);
			return;
		}
		const resolved = await this.resolveLinkedUser(data, readString(data.subscription_id));
		if (!resolved) {
			Logger.info(
				{type: 'order.paid', orderId, customerId: extractCustomerId(data)},
				'Polar webhook event could not be linked to a user',
			);
			return;
		}
		const customerId = extractCustomerId(data);
		if (customerId) {
			await this.polarRepository.upsertLink(resolved.userId, {polar_customer_id: customerId});
		}
		const termEnd = addMonths(new Date(), POLAR_PROMO_TERM_MONTHS);
		await this.premiumService.grantFixedTerm(resolved.userId, termEnd);
		Logger.info({userId: resolved.userId, orderId, termEnd}, 'Polar promo order granted fixed-term premium');
	}

	/**
	 * Maps a paid order's product to a gift length in months, or null when
	 * the product is not one of the configured gift products.
	 */
	private giftDurationMonths(productId: string, products: PolarProductIds): number | null {
		if (products.gift1MonthProductId && productId === products.gift1MonthProductId) {
			return POLAR_GIFT_DURATION_MONTHS['1_month'];
		}
		if (products.gift1YearProductId && productId === products.gift1YearProductId) {
			return POLAR_GIFT_DURATION_MONTHS['1_year'];
		}
		return null;
	}

	/**
	 * Mints a gift code for the buyer of a paid gift order, following the
	 * store gift fulfilment pattern: the code row itself carries the order
	 * id as its checkout session id, which doubles as the idempotency key.
	 * The webhook-id dedupe alone is not enough here, because a redelivery
	 * under a fresh webhook id would mint a second code for the same order.
	 */
	private async handlePaidGiftOrder(
		data: Record<string, unknown>,
		orderId: string | null,
		durationMonths: number,
	): Promise<void> {
		if (!orderId) {
			Logger.info({type: 'order.paid'}, 'Polar gift order had no order id to mint against');
			return;
		}
		const resolved = await this.resolveLinkedUser(data, readString(data.subscription_id));
		if (!resolved) {
			Logger.info(
				{type: 'order.paid', orderId, customerId: extractCustomerId(data)},
				'Polar webhook event could not be linked to a user',
			);
			return;
		}
		const buyerId = resolved.userId;
		const existing = (await this.userRepository.findGiftCodesByCreator(buyerId)).find(
			(gift) => gift.checkoutSessionId === orderId,
		);
		if (existing) {
			Logger.info({userId: buyerId, orderId, code: existing.code}, 'Polar gift order already minted a gift code');
			return;
		}
		const customerId = extractCustomerId(data);
		if (customerId) {
			await this.polarRepository.upsertLink(buyerId, {polar_customer_id: customerId});
		}
		const code = await generateUniqueGiftCode((candidate) => this.userRepository.findGiftCode(candidate));
		const duration = mapGiftDurationMonthsToFields(durationMonths);
		await this.userRepository.createGiftCode(
			createGiftCodeRow({
				code,
				durationType: duration.durationType,
				durationQuantity: duration.durationQuantity,
				createdAt: new Date(),
				createdByUserId: buyerId,
				checkoutSessionId: orderId,
			}),
		);
		const buyer = await this.userRepository.findUnique(buyerId);
		const bumped = await bumpGiftInventory(this.userRepository, this.gatewayService, buyerId, {
			...(buyer?.hasEverPurchased ? {} : {has_ever_purchased: true}),
		});
		if (!bumped) {
			Logger.error({userId: buyerId, orderId}, 'Polar gift purchaser not found for gift inventory bump');
		}
		Logger.info({userId: buyerId, orderId, durationMonths}, 'Polar gift order minted a gift code');
	}

	private subscriptionPatch(data: Record<string, unknown>): Partial<Omit<PolarSubscriptionRow, 'user_id'>> {
		const patch: Partial<Omit<PolarSubscriptionRow, 'user_id'>> = {};
		const customerId = extractCustomerId(data);
		if (customerId) {
			patch.polar_customer_id = customerId;
		}
		const subscriptionId = readString(data.id);
		if (subscriptionId) {
			patch.polar_subscription_id = subscriptionId;
		}
		const status = readString(data.status);
		if (status) {
			patch.status = status;
		}
		if (typeof data.cancel_at_period_end === 'boolean') {
			patch.cancel_at_period_end = data.cancel_at_period_end;
		}
		const currentPeriodEnd = readDate(data.current_period_end);
		if (currentPeriodEnd) {
			patch.current_period_end = currentPeriodEnd;
		}
		return patch;
	}

	private async requireAvailableConfig(): Promise<ResolvedPolarConfig> {
		const effective = await this.instanceConfigRepository.getEffectivePolarConfig();
		if (
			!effective.available ||
			!effective.access_token ||
			!effective.webhook_secret ||
			(!effective.monthly_product_id &&
				!effective.yearly_product_id &&
				!effective.gift_1_month_product_id &&
				!effective.gift_1_year_product_id)
		) {
			throw new PolarNotAvailableError();
		}
		return {
			accessToken: effective.access_token,
			webhookSecret: effective.webhook_secret,
			monthlyProductId: effective.monthly_product_id,
			yearlyProductId: effective.yearly_product_id,
			promoProductId: effective.promo_product_id,
			gift1MonthProductId: effective.gift_1_month_product_id,
			gift1YearProductId: effective.gift_1_year_product_id,
			testMode: effective.test_mode,
		};
	}
}
