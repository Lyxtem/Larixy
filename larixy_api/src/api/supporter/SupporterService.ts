// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import type {SupporterOrderRow, SupporterTotalRow} from '@app/api/database/types/SupporterTypes';
import type {IGatewayService} from '@app/api/infrastructure/IGatewayService';
import type {InstanceConfigRepository} from '@app/api/instance/InstanceConfigRepository';
import {Logger} from '@app/api/Logger';
import {createGiftCodeRow, generateUniqueGiftCode} from '@app/api/models/GiftCode';
import type {User} from '@app/api/models/User';
import {OperatorPassRepository} from '@app/api/operator_pass/OperatorPassRepository';
import {PolarClient} from '@app/api/polar/PolarClient';
import type {PolarRepository} from '@app/api/polar/PolarRepository';
import {assertUserCanPurchase} from '@app/api/stripe/services/StripeCheckoutService';
import {
	isValidSupporterGift,
	isValidSupporterPayment,
	SUPPORTER_GIFT_MAX_CENTS,
	SUPPORTER_GIFT_MAX_PER_DAY,
	SUPPORTER_VISIONARY_CENTS,
	supporterLevelsForTotal,
	supporterMaxPaymentCents,
	supporterNetSeconds,
	supporterNetTotalCents,
	supporterOpenCheckoutAction,
	supporterSecondsForCents,
} from '@app/api/supporter/SupporterLogic';
import {SupporterRepository} from '@app/api/supporter/SupporterRepository';
import {bumpGiftInventory} from '@app/api/user/GiftInventory';
import type {UserRepository} from '@app/api/user/repositories/UserRepository';
import {clearPerksSanitizedFlag, createPremiumClearPatch, nextPremiumStreak} from '@app/api/user/UserHelpers';
import {dispatchUserUpdate} from '@app/api/user/UserMappers';
import {UserPremiumTypes} from '@larixy/constants/src/UserConstants';
import {PolarNotAvailableError} from '@larixy/errors/src/domains/payment/PolarNotAvailableError';
import {PremiumPurchaseBlockedError} from '@larixy/errors/src/domains/payment/PremiumPurchaseBlockedError';

export const SUPPORTER_METADATA_KEY = 'larixy_supporter';
export const SUPPORTER_KIND_METADATA_KEY = 'larixy_supporter_kind';
const CHECKOUT_TTL_MS = 24 * 60 * 60 * 1000;

function readString(value: unknown): string | null {
	return typeof value === 'string' && value.length > 0 ? value : null;
}

function readNumber(value: unknown): number | null {
	return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : null;
}

function metadataValue(data: Record<string, unknown>, key: string): string | null {
	const metadata = data.metadata;
	if (metadata === null || typeof metadata !== 'object') return null;
	return readString((metadata as Record<string, unknown>)[key]);
}

export interface SupporterState {
	available: boolean;
	total_cents: number;
	operator: boolean;
	visionary: boolean;
	lifetime: boolean;
	max_payment_cents: number | null;
	gift_max_cents: number;
	block_gifts: boolean;
}

/**
 * Larixy Supporter prepaid Premium through Polar. Every payment grants
 * Premium seconds immediately (6 days per dollar before tax);
 * accumulated own payments unlock Operator Pass at US$100 and
 * Visionary lifetime Premium at US$250. Lifetime accounts may only
 * buy gift codes for other users.
 */
export class SupporterService {
	private readonly repository = new SupporterRepository();
	private readonly operatorPassRepository = new OperatorPassRepository();

	constructor(
		private userRepository: UserRepository,
		private gatewayService: IGatewayService,
		private instanceConfigRepository: InstanceConfigRepository,
		private polarRepository: PolarRepository,
	) {}

	async state(user: User): Promise<SupporterState> {
		const [effective, total, slots] = await Promise.all([
			this.instanceConfigRepository.getEffectivePolarConfig(),
			this.repository.findTotal(user.id),
			this.userRepository.listVisionarySlots(),
		]);
		const totalCents = total?.total_cents ?? 0;
		const lifetime = user.premiumType === UserPremiumTypes.LIFETIME;
		const levels = supporterLevelsForTotal(totalCents);
		return {
			available: effective.supporter_available,
			total_cents: totalCents,
			operator: levels.operator,
			visionary: levels.visionary,
			lifetime,
			max_payment_cents: supporterMaxPaymentCents({
				totalCents,
				lifetime,
				visionarySlotsAvailable: slots.some((slot) => !slot.isReserved()),
			}),
			gift_max_cents: SUPPORTER_GIFT_MAX_CENTS,
			block_gifts: total?.block_gifts ?? false,
		};
	}

	async setGiftBlock(user: User, blockGifts: boolean): Promise<void> {
		const total = await this.ensureTotal(user.id);
		await this.repository.upsertTotal({...total, block_gifts: blockGifts, updated_at: new Date()});
	}

	async createCheckout(user: User, amountCents: number, gift: boolean, comment?: string): Promise<string> {
		assertUserCanPurchase(user);
		const effective = await this.instanceConfigRepository.getEffectivePolarConfig();
		if (!effective.supporter_available || !effective.supporter_product_id || !effective.access_token) {
			throw new PolarNotAvailableError();
		}
		const now = new Date();
		const kind = gift ? 'gift' : 'self';
		const client = new PolarClient(effective.access_token, effective.test_mode);
		const metadata = {
			larixy_user_id: user.id.toString(),
			[SUPPORTER_METADATA_KEY]: '1',
			[SUPPORTER_KIND_METADATA_KEY]: kind,
			...(comment ? {larixy_supporter_comment: comment.slice(0, 500)} : {}),
		};
		// An open checkout is resumed or updated in place, never a 24 h
		// lockout: abandoning the Polar tab used to block every retry
		// until the row expired, with only a generic error to show for it.
		const open = await this.repository.findCheckout(user.id);
		if (open && open.expires_at.getTime() > now.getTime()) {
			let session;
			try {
				session = await client.getCheckoutSession(open.checkout_id);
			} catch (error) {
				// Cannot verify the open session is unpayable, so opening a
				// second one could double-charge past the US$250 cap.
				Logger.error({error, userId: user.id}, 'Supporter open checkout lookup failed');
				throw new PremiumPurchaseBlockedError('payment_in_progress', {provider: 'polar'});
			}
			const action = supporterOpenCheckoutAction({
				openKind: open.kind,
				openAmountCents: open.amount_cents,
				kind,
				amountCents,
				sessionStatus: session.status ?? '',
			});
			if (action === 'resume') {
				return session.url;
			}
			if (action === 'blocked') {
				throw new PremiumPurchaseBlockedError('payment_in_progress', {provider: 'polar'});
			}
			if (action === 'replace') {
				const slotIndex = await this.validateCheckout(user, amountCents, gift, now, open.slot_index);
				let updated;
				try {
					updated = await client.updateCheckoutSession(open.checkout_id, {
						productId: effective.supporter_product_id,
						amountMinor: amountCents,
						currency: 'usd',
						metadata,
					});
				} catch (error) {
					Logger.error({error, userId: user.id}, 'Supporter open checkout update failed');
					throw new PremiumPurchaseBlockedError('payment_in_progress', {provider: 'polar'});
				}
				await this.repository.upsertCheckout({...open, kind, amount_cents: amountCents, slot_index: slotIndex});
				return updated.url;
			}
			// Expired or failed in Polar: no longer payable, start fresh.
			await this.repository.deleteCheckout(user.id);
			if (open.slot_index != null) {
				await this.userRepository.unreserveVisionarySlot(open.slot_index, user.id);
			}
		}
		const slotIndex = await this.validateCheckout(user, amountCents, gift, now, null);
		const link = await this.polarRepository.findLinkByUser(user.id);
		const session = await client.createCheckoutSession({
			productId: effective.supporter_product_id,
			adHocPrice: {amountMinor: amountCents, currency: 'usd'},
			customerId: link?.polar_customer_id ?? undefined,
			externalCustomerId: user.id.toString(),
			customerEmail: user.email ?? undefined,
			customerName: user.globalName ?? user.username,
			metadata,
			successUrl: `${Config.endpoints.webApp}/premium-callback?status=success`,
		});
		await this.repository.upsertCheckout({
			user_id: user.id,
			checkout_id: session.id,
			kind,
			amount_cents: amountCents,
			slot_index: slotIndex,
			expires_at: new Date(now.getTime() + CHECKOUT_TTL_MS),
			created_at: now,
		});
		return session.url;
	}

	/**
	 * Validates a supporter checkout amount and settles the Visionary
	 * slot reservation for it, returning the reserved slot or null.
	 * existingSlotIndex is the reservation the open checkout already
	 * holds when it is being updated in place: it is kept while the new
	 * amount still crosses US$250 and released when it no longer does.
	 */
	private async validateCheckout(
		user: User,
		amountCents: number,
		gift: boolean,
		now: Date,
		existingSlotIndex: number | null,
	): Promise<number | null> {
		if (gift) {
			if (!isValidSupporterGift(amountCents)) {
				throw new PremiumPurchaseBlockedError('existing_subscription', {provider: 'polar'});
			}
			const today = now.toISOString().slice(0, 10);
			const giftsToday = (await this.repository.listOrdersByBuyer(user.id)).filter(
				(order) => order.kind === 'gift' && order.created_at.toISOString().slice(0, 10) === today,
			).length;
			if (giftsToday >= SUPPORTER_GIFT_MAX_PER_DAY) {
				throw new PremiumPurchaseBlockedError('existing_subscription', {provider: 'polar'});
			}
			if (existingSlotIndex != null) {
				await this.userRepository.unreserveVisionarySlot(existingSlotIndex, user.id);
			}
			return null;
		}
		const state = await this.state(user);
		// A slot this account already reserved counts as available for
		// its own cap, or updating a Visionary-crossing checkout would
		// be capped below the amount it was created with.
		const maxPaymentCents =
			existingSlotIndex != null
				? supporterMaxPaymentCents({
						totalCents: state.total_cents,
						lifetime: state.lifetime,
						visionarySlotsAvailable: true,
					})
				: state.max_payment_cents;
		if (!isValidSupporterPayment(amountCents, maxPaymentCents)) {
			throw new PremiumPurchaseBlockedError('existing_subscription', {provider: 'polar'});
		}
		if (state.total_cents + amountCents >= SUPPORTER_VISIONARY_CENTS) {
			if (existingSlotIndex != null) return existingSlotIndex;
			const free = (await this.userRepository.listVisionarySlots()).find((slot) => !slot.isReserved());
			if (!free || !(await this.userRepository.reserveVisionarySlot(free.slotIndex, user.id))) {
				throw new PolarNotAvailableError();
			}
			return free.slotIndex;
		}
		if (existingSlotIndex != null) {
			await this.userRepository.unreserveVisionarySlot(existingSlotIndex, user.id);
		}
		return null;
	}

	/** Paid supporter order from the Polar webhook. Idempotent by order id. */
	async handlePaidOrder(data: Record<string, unknown>, buyerId: UserID): Promise<void> {
		const orderId = readString(data.id);
		if (!orderId) return;
		if (await this.repository.findOrder(orderId)) return;
		const currency = (readString(data.currency) ?? 'usd').toLowerCase();
		const taxCents = readNumber(data.tax_amount) ?? 0;
		const netCents =
			readNumber(data.net_amount) ??
			Math.max(0, (readNumber(data.amount) ?? readNumber(data.total_amount) ?? 0) - taxCents);
		const kind = metadataValue(data, SUPPORTER_KIND_METADATA_KEY) === 'gift' ? 'gift' : 'self';
		const buyer = await this.userRepository.findUnique(buyerId);
		if (!buyer) return;
		const now = new Date();
		const order: SupporterOrderRow = {
			order_id: orderId,
			buyer_id: buyerId,
			recipient_id: kind === 'self' ? buyerId : null,
			kind,
			paid_cents: netCents,
			refunded_cents: 0,
			seconds_granted: supporterSecondsForCents(netCents),
			gift_code: null,
			comment: metadataValue(data, 'larixy_supporter_comment'),
			benefit_source: 'supporter',
			status: 'paid',
			created_at: now,
			updated_at: now,
		};
		// Revalidate at payment time: a self payment that can no longer
		// deliver (lifetime reached meanwhile, wrong currency) refunds.
		const lifetime = buyer.premiumType === UserPremiumTypes.LIFETIME;
		if (currency !== 'usd' || (kind === 'self' && lifetime)) {
			await this.refundOrder(orderId);
			await this.repository.upsertOrder({...order, refunded_cents: netCents, status: 'refunded'});
			await this.repository.deleteCheckout(buyerId);
			return;
		}
		if (kind === 'gift') {
			const code = await generateUniqueGiftCode((candidate) => this.userRepository.findGiftCode(candidate));
			await this.userRepository.createGiftCode(
				createGiftCodeRow({
					code,
					durationType: 'seconds',
					durationQuantity: order.seconds_granted,
					createdAt: now,
					createdByUserId: buyerId,
					checkoutSessionId: orderId,
				}),
			);
			order.gift_code = code;
			await bumpGiftInventory(this.userRepository, this.gatewayService, buyerId, {
				...(buyer.hasEverPurchased ? {} : {has_ever_purchased: true}),
			});
		} else {
			await this.grantSeconds(buyerId, order.seconds_granted);
		}
		await this.repository.upsertOrder(order);
		await this.repository.deleteCheckout(buyerId);
		if (kind === 'self') await this.recalculateLevels(buyerId);
		Logger.info({userId: buyerId, orderId, kind, netCents}, 'Supporter order fulfilled');
	}

	/** Refund or dispute: recalculate from paid minus refunded and revoke what this system granted. */
	async handleRefund(data: Record<string, unknown>, full: boolean): Promise<void> {
		const orderId = readString(data.order_id) ?? readString(data.id);
		if (!orderId) return;
		const order = await this.repository.findOrder(orderId);
		if (!order) return;
		const refundedRaw = readNumber(data.refunded_amount) ?? readNumber(data.amount) ?? (full ? order.paid_cents : 0);
		const refundedCents = Math.min(order.paid_cents, Math.max(order.refunded_cents, refundedRaw));
		if (refundedCents === order.refunded_cents) return;
		const secondsBefore = supporterNetSeconds(order);
		const updated: SupporterOrderRow = {
			...order,
			refunded_cents: refundedCents,
			status: refundedCents >= order.paid_cents ? 'refunded' : 'partially_refunded',
			updated_at: new Date(),
		};
		const secondsAfter = supporterNetSeconds(updated);
		const secondsToRemove = Math.max(0, secondsBefore - secondsAfter);
		await this.repository.upsertOrder(updated);
		if (order.kind === 'gift') {
			if (order.gift_code) {
				const gift = await this.userRepository.findGiftCode(order.gift_code);
				if (gift && !gift.redeemedByUserId && refundedCents >= order.paid_cents) {
					await this.userRepository.revokeGiftCode(order.gift_code);
				}
			}
			if (order.recipient_id && secondsToRemove > 0) {
				await this.removeSeconds(order.recipient_id, secondsToRemove);
				const total = await this.ensureTotal(order.recipient_id);
				await this.repository.upsertTotal({
					...total,
					gift_seconds_received: Math.max(0, total.gift_seconds_received - secondsToRemove),
					updated_at: new Date(),
				});
			}
			return;
		}
		if (secondsToRemove > 0) await this.removeSeconds(order.buyer_id, secondsToRemove);
		await this.recalculateLevels(order.buyer_id);
	}

	private async refundOrder(orderId: string): Promise<void> {
		const effective = await this.instanceConfigRepository.getEffectivePolarConfig();
		if (!effective.access_token) return;
		try {
			await new PolarClient(effective.access_token, effective.test_mode).refundOrder(orderId);
		} catch (error) {
			Logger.error({error, orderId}, 'Supporter auto-refund failed');
		}
	}

	private async ensureTotal(userId: UserID): Promise<SupporterTotalRow> {
		return (
			(await this.repository.findTotal(userId)) ?? {
				user_id: userId,
				total_cents: 0,
				operator_since: null,
				visionary_since: null,
				visionary_sequence: null,
				gift_seconds_received: 0,
				block_gifts: false,
				updated_at: new Date(),
			}
		);
	}

	private async grantSeconds(userId: UserID, seconds: number): Promise<void> {
		const user = await this.userRepository.findUnique(userId);
		if (!user || user.premiumType === UserPremiumTypes.LIFETIME || seconds <= 0) return;
		const now = Date.now();
		const anchor = Math.max(now, user.premiumUntil?.getTime() ?? 0, user.premiumGiftExtensionEndsAt?.getTime() ?? 0);
		const streak = nextPremiumStreak({
			currentStartedAt: user.premiumStreakStartedAt,
			currentPaidUntil: user.premiumStreakPaidUntil,
			currentLowerBound: user.premiumStreakLowerBound,
			grantStartsAt: new Date(now),
			paidUntil: new Date(anchor + seconds * 1000),
		});
		const updated = await this.userRepository.patchUpsert(
			userId,
			{
				premium_type: (user.premiumType ?? 0) > 0 ? user.premiumType : UserPremiumTypes.SUBSCRIPTION,
				premium_since: user.premiumSince ?? new Date(now),
				premium_streak_started_at: streak.startedAt,
				premium_streak_paid_until: streak.paidUntil,
				premium_streak_lower_bound: streak.lowerBound,
				premium_gift_extension_ends_at: new Date(anchor + seconds * 1000),
				premium_grace_ends_at: null,
				premium_flags: clearPerksSanitizedFlag(user.premiumFlags),
				has_ever_purchased: true,
			},
			user.toRow(),
		);
		await dispatchUserUpdate(this.gatewayService, updated);
	}

	private async removeSeconds(userId: UserID, seconds: number): Promise<void> {
		const user = await this.userRepository.findUnique(userId);
		if (!user || user.premiumType === UserPremiumTypes.LIFETIME || seconds <= 0) return;
		const giftEnd = user.premiumGiftExtensionEndsAt;
		if (!giftEnd) return;
		const next = new Date(giftEnd.getTime() - seconds * 1000);
		const expired = next.getTime() <= Date.now() && (!user.premiumUntil || user.premiumUntil.getTime() <= Date.now());
		const updated = await this.userRepository.patchUpsert(
			userId,
			expired ? createPremiumClearPatch() : {premium_gift_extension_ends_at: next},
			user.toRow(),
		);
		await dispatchUserUpdate(this.gatewayService, updated);
	}

	/**
	 * Recomputes the accumulated total from orders and applies level
	 * changes. Only levels stamped in supporter_totals are revoked, so
	 * a Visionary or Operator Pass from another source is never taken.
	 */
	private async recalculateLevels(userId: UserID): Promise<void> {
		const [orders, total, user] = await Promise.all([
			this.repository.listOrdersByBuyer(userId),
			this.ensureTotal(userId),
			this.userRepository.findUnique(userId),
		]);
		if (!user) return;
		const totalCents = supporterNetTotalCents(orders);
		const levels = supporterLevelsForTotal(totalCents);
		const now = new Date();
		const next: SupporterTotalRow = {...total, total_cents: totalCents, updated_at: now};

		if (levels.operator && !next.operator_since) {
			next.operator_since = now;
			const existing = await this.operatorPassRepository.findOperatorPass(userId);
			if (!existing) {
				await this.operatorPassRepository.saveOperatorPass({
					user_id: userId,
					granted_at: now,
					source: 'supporter',
					pass_count: 1,
					checkout_session_id: null,
					payment_intent_id: null,
					amount_minor: totalCents,
					currency: 'usd',
					paused_at: null,
					terms_version: null,
					terms_accepted_at: null,
					waiver_consent_at: null,
					waiver_consent_version: null,
					waiver_consent_ip: null,
					waiver_consent_user_agent: null,
					version: 1,
				});
			}
		} else if (!levels.operator && next.operator_since) {
			next.operator_since = null;
			const existing = await this.operatorPassRepository.findOperatorPass(userId);
			if (existing?.source === 'supporter') {
				await this.operatorPassRepository.deleteOperatorPass(userId);
			}
		}

		if (levels.visionary && !next.visionary_since) {
			let sequence = user.premiumLifetimeSequence ?? next.visionary_sequence;
			if (sequence == null) {
				const free = (await this.userRepository.listVisionarySlots()).find(
					(slot) => !slot.isReserved() || slot.userId === userId,
				);
				if (free && (await this.userRepository.reserveVisionarySlot(free.slotIndex, userId))) {
					sequence = free.slotIndex;
				}
			}
			next.visionary_since = now;
			next.visionary_sequence = sequence;
			const streak = nextPremiumStreak({
				currentStartedAt: user.premiumStreakStartedAt,
				currentPaidUntil: user.premiumStreakPaidUntil,
				currentLowerBound: user.premiumStreakLowerBound,
				grantStartsAt: now,
				paidUntil: null,
			});
			const updated = await this.userRepository.patchUpsert(
				userId,
				{
					premium_type: UserPremiumTypes.LIFETIME,
					premium_since: user.premiumSince ?? now,
					premium_streak_started_at: streak.startedAt,
					premium_streak_paid_until: null,
					premium_streak_lower_bound: streak.lowerBound,
					premium_until: null,
					premium_lifetime_sequence: sequence,
					premium_will_cancel: false,
					premium_billing_cycle: null,
					premium_grace_ends_at: null,
					premium_flags: clearPerksSanitizedFlag(user.premiumFlags),
					has_ever_purchased: true,
				},
				user.toRow(),
			);
			await dispatchUserUpdate(this.gatewayService, updated);
			await this.cancelActiveSubscription(userId);
		} else if (!levels.visionary && next.visionary_since) {
			const consumedSeconds = Math.floor((now.getTime() - next.visionary_since.getTime()) / 1000);
			const netSeconds = orders
				.filter((order) => order.kind === 'self')
				.reduce((sum, order) => sum + supporterNetSeconds(order), 0);
			const remainingSeconds = Math.max(0, netSeconds - consumedSeconds);
			if (next.visionary_sequence != null) {
				await this.userRepository.unreserveVisionarySlot(next.visionary_sequence, userId);
			}
			next.visionary_since = null;
			next.visionary_sequence = null;
			const updated = await this.userRepository.patchUpsert(
				userId,
				{
					premium_type: remainingSeconds > 0 ? UserPremiumTypes.SUBSCRIPTION : null,
					premium_streak_started_at: remainingSeconds > 0 ? user.premiumStreakStartedAt : null,
					premium_streak_paid_until: remainingSeconds > 0 ? new Date(now.getTime() + remainingSeconds * 1000) : null,
					premium_streak_lower_bound: remainingSeconds > 0 ? user.premiumStreakLowerBound : null,
					premium_until: null,
					premium_lifetime_sequence: null,
					premium_gift_extension_ends_at:
						remainingSeconds > 0 ? new Date(now.getTime() + remainingSeconds * 1000) : null,
				},
				user.toRow(),
			);
			await dispatchUserUpdate(this.gatewayService, updated);
		}
		await this.repository.upsertTotal(next);
		Logger.info({userId, totalCents, levels}, 'Supporter levels recalculated');
	}

	private async cancelActiveSubscription(userId: UserID): Promise<void> {
		const link = await this.polarRepository.findLinkByUser(userId);
		if (!link?.polar_subscription_id) return;
		const effective = await this.instanceConfigRepository.getEffectivePolarConfig();
		if (!effective.access_token) return;
		try {
			await new PolarClient(effective.access_token, effective.test_mode).updateSubscription(
				link.polar_subscription_id,
				{cancel_at_period_end: true},
			);
			await this.polarRepository.upsertLink(userId, {cancel_at_period_end: true});
		} catch (error) {
			Logger.error({error, userId}, 'Supporter Visionary subscription cancel failed');
		}
	}
}
