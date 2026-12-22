// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {createGuildID, createUserID} from '@app/api/BrandedTypes';
import {BoostRepository} from '@app/api/boost/BoostRepository';
import {BoostService} from '@app/api/boost/BoostService';
import {Config} from '@app/api/Config';
import {CREATOR_DISCOUNT_PERCENT, isDiscountEligible} from '@app/api/creator/CreatorCodeLogic';
import {CreatorCodeRepository} from '@app/api/creator/CreatorCodeRepository';
import {CreatorCodeService} from '@app/api/creator/CreatorCodeService';
import type {BoostSlotRow} from '@app/api/database/types/BoostTypes';
import type {PolarSubscriptionRow} from '@app/api/database/types/PolarTypes';
import type {IGatewayService} from '@app/api/infrastructure/IGatewayService';
import type {InstanceConfigRepository} from '@app/api/instance/InstanceConfigRepository';
import {Logger} from '@app/api/Logger';
import {getSnowflakeService, getWorkerService} from '@app/api/middleware/ServiceRegistry';
import {getGuildRepository, getInviteRepository} from '@app/api/middleware/ServiceSingletons';
import {createGiftCodeRow, generateUniqueGiftCode, mapGiftDurationMonthsToFields} from '@app/api/models/GiftCode';
import type {User} from '@app/api/models/User';
import {assertUserCanPurchase} from '@app/api/stripe/services/StripeCheckoutService';
import {SUPPORTER_METADATA_KEY, SupporterService} from '@app/api/supporter/SupporterService';
import {bumpGiftInventory} from '@app/api/user/GiftInventory';
import type {UserRepository} from '@app/api/user/repositories/UserRepository';
import {getPremiumPaymentRecoveryGraceMs} from '@app/api/user/UserHelpers';
import {APIErrorCodes} from '@larixy/constants/src/ApiErrorCodes';
import {BoostEventReasons, BoostSlotStatuses} from '@larixy/constants/src/BoostConstants';
import {NotFoundError} from '@larixy/errors/src/domains/core/NotFoundError';
import {PolarNoSubscriptionError} from '@larixy/errors/src/domains/payment/PolarNoSubscriptionError';
import {PolarNotAvailableError} from '@larixy/errors/src/domains/payment/PolarNotAvailableError';
import {PolarWebhookSignatureInvalidError} from '@larixy/errors/src/domains/payment/PolarWebhookSignatureInvalidError';
import {PolarWebhookSignatureMissingError} from '@larixy/errors/src/domains/payment/PolarWebhookSignatureMissingError';
import {PremiumPurchaseBlockedError} from '@larixy/errors/src/domains/payment/PremiumPurchaseBlockedError';
import type {PolarGiftDuration, PremiumPolarPrice} from '@larixy/schema/src/domains/premium/PremiumSchemas';
import type {ICacheService} from '@pkgs/cache/src/ICacheService';
import {isLivePolarPremiumLink, mapPolarBoostSubscriptionEvent} from './PolarBoostLogic';
import {
	type PolarCheckoutSessionResponse,
	PolarClient,
	type PolarCustomerSessionResponse,
	type PolarSubscriptionResponse,
} from './PolarClient';
import {PolarPremiumService} from './PolarPremiumService';
import {getCachedPolarPriceSummary} from './PolarPriceSummaryCache';
import type {PolarRepository} from './PolarRepository';
import {verifyPolarWebhookSignature} from './PolarWebhookSignature';

const POLAR_USER_ID_METADATA_KEY = 'larixy_user_id';
const POLAR_GIFT_DURATION_METADATA_KEY = 'larixy_gift_duration_months';
const POLAR_CREATOR_CODE_METADATA_KEY = 'larixy_creator_code';
// Extra server boosts are their own Polar subscription product. The
// checkout metadata marks the purchase as a boost and optionally names
// the guild to apply it to once paid. Creator codes never apply to
// boosts, so no creator metadata (and no discount) rides along.
const POLAR_BOOST_METADATA_KEY = 'larixy_boost';
const POLAR_BOOST_GUILD_METADATA_KEY = 'larixy_boost_guild_id';
const POLAR_BOOST_QUANTITY_METADATA_KEY = 'larixy_boost_quantity';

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
	boostProductId: string | null;
	supporterProductId: string | null;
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

function extractMetadataGuildId(data: Record<string, unknown>): GuildID | null {
	const metadata = data.metadata;
	if (metadata === null || typeof metadata !== 'object') {
		return null;
	}
	const raw = readString((metadata as Record<string, unknown>)[POLAR_BOOST_GUILD_METADATA_KEY]);
	if (!raw || !/^\d+$/.test(raw)) {
		return null;
	}
	try {
		return createGuildID(BigInt(raw));
	} catch {
		return null;
	}
}

function extractMetadataBoostQuantity(data: Record<string, unknown>): number {
	const metadata = data.metadata;
	if (metadata === null || typeof metadata !== 'object') return 1;
	const raw = readString((metadata as Record<string, unknown>)[POLAR_BOOST_QUANTITY_METADATA_KEY]);
	const parsed = raw ? Number.parseInt(raw, 10) : 1;
	return Number.isFinite(parsed) ? Math.max(1, Math.min(10, parsed)) : 1;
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
	private cachedSupporterService: SupporterService | null = null;
	private cachedBoostService: BoostService | null = null;
	// Discounts already widened to the full product set in this process,
	// so repeat checkouts skip the Polar PATCH.
	private readonly widenedDiscountIds = new Set<string>();

	constructor(
		private userRepository: UserRepository,
		private gatewayService: IGatewayService,
		private instanceConfigRepository: InstanceConfigRepository,
		private polarRepository: PolarRepository,
		private creatorCodeService: CreatorCodeService = new CreatorCodeService(new CreatorCodeRepository()),
		private boostService?: BoostService,
	) {
		this.premiumService = new PolarPremiumService(userRepository, gatewayService);
	}

	private get boosts(): BoostService {
		this.cachedBoostService ??=
			this.boostService ??
			new BoostService({
				boostRepository: new BoostRepository(),
				guildRepository: getGuildRepository(),
				inviteRepository: getInviteRepository(),
				gatewayService: this.gatewayService,
				userRepository: this.userRepository,
				generateSlotId: async () => (await getSnowflakeService().generate()).toString(),
				workerService: getWorkerService(),
			});
		return this.cachedBoostService;
	}

	private get supporter(): SupporterService {
		this.cachedSupporterService ??= new SupporterService(
			this.userRepository,
			this.gatewayService,
			this.instanceConfigRepository,
			this.polarRepository,
		);
		return this.cachedSupporterService;
	}

	async getSupporterState(user: User) {
		return this.supporter.state(user);
	}

	async createSupporterCheckoutSession(
		user: User,
		amountCents: number,
		gift: boolean,
		comment?: string,
	): Promise<string> {
		return this.supporter.createCheckout(user, amountCents, gift, comment);
	}

	async setSupporterGiftBlock(user: User, blockGifts: boolean): Promise<void> {
		return this.supporter.setGiftBlock(user, blockGifts);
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
		// With Polar's "allow multiple subscriptions" on (needed so one
		// customer can hold Premium plus boost subscriptions), Polar no
		// longer stops a second Premium subscription, so this checkout
		// refuses while a live Premium link exists. Premium from a gift
		// code or lifetime has no live link and never blocks buying.
		if (isLivePolarPremiumLink(link, new Date())) {
			throw new PremiumPurchaseBlockedError('existing_subscription', {provider: 'polar'});
		}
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
	 * Creates a checkout session for one extra server boost: its own
	 * recurring Polar subscription (US$2.99/month), separate from the
	 * Premium subscription of the same customer. Each purchase is one
	 * subscription and therefore one boost slot, created by the webhook.
	 * Creator codes do not apply to boosts: no discount is attached and
	 * no creator metadata rides along, so the paid order records no
	 * commission. guildId, when given, is where the boost auto-applies
	 * once paid (membership and the per-guild cap are re-checked then).
	 */
	async createBoostCheckoutSession(user: User, guildId?: GuildID | null, quantity = 1): Promise<string> {
		const boostQuantity = Math.max(1, Math.min(10, Math.floor(quantity) || 1));
		const config = await this.requireAvailableConfig();
		if (!config.boostProductId) {
			throw new PolarNotAvailableError();
		}
		// Same purchase gate as Premium checkout: verified email (and no
		// purchase-disabled flag) before any money moves.
		assertUserCanPurchase(user);
		const link = await this.polarRepository.findLinkByUser(user.id);
		const client = new PolarClient(config.accessToken, config.testMode);
		// Polar has no quantity for fixed-price products (seats/units need
		// seat/unit pricing), so a multi-boost purchase is one subscription
		// at an ad-hoc total price; the quantity rides in metadata and the
		// webhook mints that many slots for the subscription.
		let adHocPrice: {amountMinor: number; currency: string} | undefined;
		if (boostQuantity > 1) {
			const price = await getCachedPolarPriceSummary({
				client,
				cacheService: null,
				productId: config.boostProductId,
			});
			if (!price) throw new PolarNotAvailableError();
			adHocPrice = {amountMinor: price.amount_minor * boostQuantity, currency: price.currency};
		}
		const session: PolarCheckoutSessionResponse = await client.createCheckoutSession({
			productId: config.boostProductId,
			adHocPrice,
			customerId: link?.polar_customer_id ?? undefined,
			externalCustomerId: user.id.toString(),
			customerEmail: user.email ?? undefined,
			customerName: user.globalName ?? user.username,
			metadata: {
				[POLAR_USER_ID_METADATA_KEY]: user.id.toString(),
				[POLAR_BOOST_METADATA_KEY]: '1',
				[POLAR_BOOST_QUANTITY_METADATA_KEY]: String(boostQuantity),
				...(guildId != null ? {[POLAR_BOOST_GUILD_METADATA_KEY]: guildId.toString()} : {}),
			},
			successUrl: `${Config.endpoints.webApp}/premium-callback?status=success`,
		});
		return session.url;
	}

	/**
	 * Cancels one extra boost subscription at the end of its paid
	 * period. The slot keeps counting until then; the webhook (or the
	 * hourly sweep) expires it when the period ends. Only the owner's
	 * own extra slots can be cancelled this way: the Premium-included
	 * slot ends with Premium, not here.
	 */
	async cancelBoostSubscription(user: User, slotId: string): Promise<BoostSlotRow> {
		const slot = await this.boosts.getOwnedSlot(user.id, slotId);
		const subscriptionId = slot?.polar_subscription_id;
		if (!slot || !subscriptionId) {
			throw new NotFoundError({
				code: APIErrorCodes.BAD_REQUEST,
				message: 'Boost slot not found',
				data: {reason: 'boost_slot_not_found'},
			});
		}
		if (slot.status === BoostSlotStatuses.EXPIRED) {
			throw new NotFoundError({
				code: APIErrorCodes.BAD_REQUEST,
				message: 'This boost has already expired',
				data: {reason: 'boost_slot_expired'},
			});
		}
		const config = await this.requireAvailableConfig();
		const client = new PolarClient(config.accessToken, config.testMode);
		const updated: PolarSubscriptionResponse = await client.updateSubscription(subscriptionId, {
			cancel_at_period_end: true,
		});
		const currentPeriodEnd = readDate(updated.current_period_end) ?? slot.current_period_end;
		const existingRow = await this.polarRepository.findBoostSubscription(subscriptionId);
		await this.polarRepository.upsertBoostSubscription({
			polar_subscription_id: subscriptionId,
			user_id: user.id,
			polar_customer_id: extractCustomerId(updated) ?? existingRow?.polar_customer_id ?? '',
			status: updated.status,
			cancel_at_period_end: true,
			current_period_end: currentPeriodEnd,
			updated_at: new Date(),
		});
		// One subscription may carry several slots (multi-boost purchase):
		// cancelling it cancels every slot it carries.
		const owned = await this.boosts.listUserBoosts(user);
		const quantity = Math.max(
			1,
			owned.filter((ownedSlot) => ownedSlot.polar_subscription_id === subscriptionId).length,
		);
		const syncedSlots = await this.boosts.syncExtraSlots({
			userId: user.id,
			polarSubscriptionId: subscriptionId,
			status: BoostSlotStatuses.CANCEL_AT_PERIOD_END,
			currentPeriodEnd,
			quantity,
		});
		const synced = syncedSlots.find((syncedSlot) => syncedSlot.slot_id === slotId) ?? syncedSlots[0];
		Logger.debug({userId: user.id, subscriptionId, slotId}, 'Polar boost subscription set to cancel at period end');
		return synced;
	}

	/**
	 * Whether extra boosts can be bought on this instance, and the
	 * current Polar price for display. Best-effort like the Premium
	 * prices: a Polar outage reports a null price, never a failed read.
	 */
	async getBoostOffer(
		cacheService: ICacheService | null,
	): Promise<{available: boolean; price: PremiumPolarPrice | null}> {
		const effective = await this.instanceConfigRepository.getEffectivePolarConfig();
		if (!effective.boost_available || !effective.boost_product_id || !effective.access_token) {
			return {available: false, price: null};
		}
		const client = new PolarClient(effective.access_token, effective.test_mode);
		const price = await getCachedPolarPriceSummary({
			client,
			cacheService,
			productId: effective.boost_product_id,
		});
		return {available: true, price};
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
			boostProductId: effective.boost_product_id,
			supporterProductId: effective.supporter_product_id,
		});
		await this.polarRepository.recordProcessedEvent(params.webhookId, event.type);
	}

	private async processEvent(event: PolarWebhookEvent, products: PolarProductIds): Promise<void> {
		const data = event.data ?? {};
		if (event.type.startsWith('order.') || event.type.startsWith('refund.') || event.type.startsWith('dispute.')) {
			if (event.type === 'order.paid') {
				if (this.isSupporterOrder(data, products)) {
					const resolved = await this.resolveLinkedUser(data, readString(data.subscription_id));
					if (resolved) await this.supporter.handlePaidOrder(data, resolved.userId);
					return;
				}
				await this.recordCreatorCommission(data);
				await this.handlePaidOrder(data, products);
			} else if (
				event.type === 'order.refunded' ||
				event.type === 'refund.created' ||
				event.type.startsWith('dispute.')
			) {
				const orderId = readString(data.order_id) ?? readString(data.id);
				if (orderId) {
					await this.creatorCodeService.reverseCommissionForOrder(orderId);
				}
				await this.supporter.handleRefund(data, event.type !== 'refund.created');
				// A refunded boost order ends the boost immediately, unlike
				// a normal cancellation which runs to the period end.
				await this.expireBoostForRefund(data, products);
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

		// Extra boost subscriptions are additional subscriptions of the
		// same customer, distinguished only by product id. They branch
		// off before the premium mapping below, and their handler never
		// writes the Premium link row (upsertLink would overwrite the
		// Premium subscription id with a boost one).
		if (this.isBoostProduct(readString(data.product_id), products)) {
			await this.handleBoostSubscriptionEvent(event.type, data);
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
		await this.syncIncludedBoost(userId);
	}

	/**
	 * Keeps the Premium-included boost slot in step with a Premium
	 * change: syncs its counting end on grant/renewal and expires it
	 * on revoke, effective at the paid access end. Best-effort: the
	 * hourly sweep reconciles anything missed here.
	 */
	private async syncIncludedBoost(userId: UserID): Promise<void> {
		try {
			const user = await this.userRepository.findUnique(userId);
			if (user) {
				await this.boosts.ensureIncludedSlot(user);
			}
		} catch (error) {
			Logger.warn({error, userId}, 'Failed to sync included boost after Polar premium event');
		}
	}

	/**
	 * Whether a product id is the configured extra-boost product. A
	 * boost product id accidentally set to a Premium product id never
	 * steals Premium events: the Premium mapping wins.
	 */
	private isSupporterOrder(data: Record<string, unknown>, products: PolarProductIds): boolean {
		const productId = readString(data.product_id);
		const metadata = data.metadata;
		const marked =
			metadata !== null &&
			typeof metadata === 'object' &&
			(metadata as Record<string, unknown>)[SUPPORTER_METADATA_KEY] === '1';
		return (
			marked && productId !== null && products.supporterProductId !== null && productId === products.supporterProductId
		);
	}

	private isBoostProduct(productId: string | null, products: PolarProductIds): boolean {
		return (
			productId !== null &&
			products.boostProductId !== null &&
			productId === products.boostProductId &&
			productId !== products.monthlyProductId &&
			productId !== products.yearlyProductId
		);
	}

	/**
	 * Applies one Polar boost subscription event to its boost slot and
	 * billing row. The slot id is deterministic per subscription, so
	 * redeliveries and repeated events update the same slot. The
	 * Premium link row is never written here, except seeding the Polar
	 * customer id when the account has none yet (a boost-only buyer
	 * still needs the billing portal); the Premium subscription fields
	 * are left exactly as they were.
	 */
	private async handleBoostSubscriptionEvent(eventType: string, data: Record<string, unknown>): Promise<void> {
		const subscriptionId = readString(data.id);
		if (!subscriptionId) {
			Logger.info({type: eventType}, 'Polar boost subscription event had no subscription id');
			return;
		}
		const resolved = await this.resolveBoostUser(data, subscriptionId);
		if (!resolved) {
			Logger.info(
				{type: eventType, subscriptionId, customerId: extractCustomerId(data)},
				'Polar boost subscription event could not be linked to a user',
			);
			return;
		}
		const {userId, link} = resolved;
		const customerId = extractCustomerId(data);
		const periodEnd = readDate(data.current_period_end);
		const cancelAtPeriodEnd = data.cancel_at_period_end === true;
		const status = readString(data.status);
		const existingRow = await this.polarRepository.findBoostSubscription(subscriptionId);
		await this.polarRepository.upsertBoostSubscription({
			polar_subscription_id: subscriptionId,
			user_id: userId,
			polar_customer_id: customerId ?? existingRow?.polar_customer_id ?? link?.polar_customer_id ?? '',
			status: status ?? existingRow?.status ?? null,
			cancel_at_period_end: cancelAtPeriodEnd,
			current_period_end: periodEnd ?? existingRow?.current_period_end ?? null,
			updated_at: new Date(),
		});
		if (customerId && !link?.polar_customer_id) {
			await this.polarRepository.upsertLink(userId, {polar_customer_id: customerId});
		}
		const action = mapPolarBoostSubscriptionEvent({
			eventType,
			status,
			cancelAtPeriodEnd,
			currentPeriodEnd: periodEnd,
			now: new Date(),
		});
		if (action.kind === 'ignore') {
			Logger.info(
				{type: eventType, subscriptionId, status},
				'Polar boost subscription event recorded without slot change',
			);
			return;
		}
		const slots = await this.boosts.syncExtraSlots({
			userId,
			polarSubscriptionId: subscriptionId,
			status: action.kind === 'expire' ? BoostSlotStatuses.EXPIRED : action.status,
			currentPeriodEnd: periodEnd,
			applyGuildId: extractMetadataGuildId(data),
			quantity: extractMetadataBoostQuantity(data),
		});
		Logger.info(
			{type: eventType, subscriptionId, userId, slotCount: slots.length, slotStatus: slots[0]?.status},
			'Polar boost subscription event applied to boost slots',
		);
	}

	/**
	 * Expires the boost slot behind a refunded order, immediately. The
	 * subscription id identifies the slot; a refund payload without one
	 * (or for a non-boost product) leaves slots untouched and the
	 * subscription.canceled/revoked that follows a refund still ends it.
	 */
	private async expireBoostForRefund(data: Record<string, unknown>, products: PolarProductIds): Promise<void> {
		const subscriptionId = readString(data.subscription_id);
		if (!subscriptionId) {
			return;
		}
		const row = await this.polarRepository.findBoostSubscription(subscriptionId);
		if (!row && !this.isBoostProduct(readString(data.product_id), products)) {
			return;
		}
		const resolved = row ? {userId: row.user_id} : await this.resolveBoostUser(data, subscriptionId);
		if (!resolved) {
			Logger.info({subscriptionId}, 'Polar boost refund could not be linked to a user');
			return;
		}
		if (row) {
			await this.polarRepository.upsertBoostSubscription({
				...row,
				status: 'canceled',
				cancel_at_period_end: false,
				updated_at: new Date(),
			});
		}
		await this.boosts.syncExtraSlots({
			userId: resolved.userId,
			polarSubscriptionId: subscriptionId,
			status: BoostSlotStatuses.EXPIRED,
			currentPeriodEnd: row?.current_period_end ?? null,
			expireReason: BoostEventReasons.REFUND,
			quantity: Math.max(
				extractMetadataBoostQuantity(data),
				await this.boosts.countSlotsByPolarSubscription(resolved.userId, subscriptionId),
			),
		});
		Logger.info({subscriptionId, userId: resolved.userId}, 'Polar boost refund expired the boost slots');
	}

	/**
	 * Resolves the owner of a boost subscription payload: checkout
	 * metadata, the customer's external id, the stored boost row, then
	 * the Premium link stored for the customer. Also returns the
	 * Premium link (when any) so the handler can seed the customer id
	 * without ever overwriting Premium subscription fields.
	 */
	private async resolveBoostUser(
		data: Record<string, unknown>,
		subscriptionId: string,
	): Promise<{userId: UserID; link: PolarSubscriptionRow | null} | null> {
		let userId: UserID | null = extractMetadataUserId(data) ?? extractExternalCustomerId(data);
		if (!userId) {
			const row = await this.polarRepository.findBoostSubscription(subscriptionId);
			userId = row?.user_id ?? null;
		}
		const customerId = extractCustomerId(data);
		let link: PolarSubscriptionRow | null = null;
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
		await this.syncIncludedBoost(resolved.userId);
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
				!effective.gift_1_year_product_id &&
				!effective.boost_product_id)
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
			boostProductId: effective.boost_product_id,
			supporterProductId: effective.supporter_product_id,
			testMode: effective.test_mode,
		};
	}
}
