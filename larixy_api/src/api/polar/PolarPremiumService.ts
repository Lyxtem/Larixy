// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import type {IGatewayService} from '@app/api/infrastructure/IGatewayService';
import {Logger} from '@app/api/Logger';
import {shiftGiftExtensionPastPremiumUntil} from '@app/api/user/GiftExtensionShift';
import type {UserRepository} from '@app/api/user/repositories/UserRepository';
import {clearPerksSanitizedFlag, createPremiumClearPatch, nextPremiumStreak} from '@app/api/user/UserHelpers';
import {dispatchUserUpdate} from '@app/api/user/UserMappers';
import {UserPremiumTypes} from '@larixy/constants/src/UserConstants';
import {PolarError} from '@larixy/errors/src/domains/payment/PolarError';

/**
 * Applies Polar-driven premium changes to user rows. Mirrors the grant,
 * will-cancel, grace and revoke behaviour of StripePremiumService, with one
 * deliberate difference: lifetime premium is never touched by Polar events,
 * neither granted over nor revoked.
 */
export class PolarPremiumService {
	constructor(
		private userRepository: UserRepository,
		private gatewayService: IGatewayService,
	) {}

	async grantFromSubscriptionPeriod(
		userId: UserID,
		periodEnd: Date,
		periodStart: Date | null,
		willCancel: boolean,
		billingCycle: 'monthly' | 'yearly' = 'monthly',
	): Promise<void> {
		const user = await this.userRepository.findUnique(userId);
		if (!user) {
			throw new PolarError('User not found for premium grant');
		}
		if (user.premiumType === UserPremiumTypes.LIFETIME) {
			Logger.debug({userId}, 'Polar premium grant skipped for lifetime premium user');
			return;
		}
		const now = new Date();
		const adjustedGiftEnd = shiftGiftExtensionPastPremiumUntil(
			{premiumUntil: user.premiumUntil, giftEnd: user.premiumGiftExtensionEndsAt},
			periodEnd,
			now,
			periodStart,
		);
		const streak = nextPremiumStreak({
			currentStartedAt: user.premiumStreakStartedAt,
			currentPaidUntil: user.premiumStreakPaidUntil,
			currentLowerBound: user.premiumStreakLowerBound,
			grantStartsAt: periodStart ?? now,
			paidUntil: adjustedGiftEnd && adjustedGiftEnd.getTime() > periodEnd.getTime() ? adjustedGiftEnd : periodEnd,
		});
		const updatedUser = await this.userRepository.patchUpsert(
			userId,
			{
				premium_type: UserPremiumTypes.SUBSCRIPTION,
				premium_since: this.resolvePremiumSince(user.premiumSince, periodStart, now),
				premium_streak_started_at: streak.startedAt,
				premium_streak_paid_until: streak.paidUntil,
				premium_streak_lower_bound: streak.lowerBound,
				premium_until: periodEnd,
				premium_gift_extension_ends_at: adjustedGiftEnd,
				premium_lifetime_sequence: user.premiumLifetimeSequence,
				has_ever_purchased: true,
				premium_will_cancel: willCancel,
				premium_billing_cycle: billingCycle,
				premium_grace_ends_at: null,
				premium_flags: clearPerksSanitizedFlag(user.premiumFlags),
			},
			user.toRow(),
		);
		await dispatchUserUpdate(this.gatewayService, updatedUser);
		Logger.debug({userId, periodEnd, willCancel}, 'Premium set from Polar subscription period');
	}

	/**
	 * Grants premium until a fixed date, for one-time purchases such as the
	 * three-month promo product. A grant never shortens premium the user
	 * already has: if their current premium runs past the fixed end, it is
	 * left untouched. Lifetime premium is never touched, as with every
	 * other Polar grant.
	 */
	async grantFixedTerm(userId: UserID, termEnd: Date): Promise<void> {
		const user = await this.userRepository.findUnique(userId);
		if (!user) {
			throw new PolarError('User not found for premium grant');
		}
		if (user.premiumType === UserPremiumTypes.LIFETIME) {
			Logger.debug({userId}, 'Polar premium grant skipped for lifetime premium user');
			return;
		}
		if (user.premiumUntil && user.premiumUntil.getTime() > termEnd.getTime()) {
			if (!user.hasEverPurchased) {
				const updatedUser = await this.userRepository.patchUpsert(userId, {has_ever_purchased: true}, user.toRow());
				await dispatchUserUpdate(this.gatewayService, updatedUser);
			}
			Logger.debug(
				{userId, premiumUntil: user.premiumUntil, termEnd},
				'Polar fixed-term grant skipped: existing premium runs longer',
			);
			return;
		}
		const now = new Date();
		const adjustedGiftEnd = shiftGiftExtensionPastPremiumUntil(
			{premiumUntil: user.premiumUntil, giftEnd: user.premiumGiftExtensionEndsAt},
			termEnd,
			now,
			null,
		);
		const streak = nextPremiumStreak({
			currentStartedAt: user.premiumStreakStartedAt,
			currentPaidUntil: user.premiumStreakPaidUntil,
			currentLowerBound: user.premiumStreakLowerBound,
			grantStartsAt: now,
			paidUntil: adjustedGiftEnd && adjustedGiftEnd.getTime() > termEnd.getTime() ? adjustedGiftEnd : termEnd,
		});
		const updatedUser = await this.userRepository.patchUpsert(
			userId,
			{
				premium_type: UserPremiumTypes.SUBSCRIPTION,
				premium_since: this.resolvePremiumSince(user.premiumSince, null, now),
				premium_streak_started_at: streak.startedAt,
				premium_streak_paid_until: streak.paidUntil,
				premium_streak_lower_bound: streak.lowerBound,
				premium_until: termEnd,
				premium_gift_extension_ends_at: adjustedGiftEnd,
				premium_lifetime_sequence: user.premiumLifetimeSequence,
				has_ever_purchased: true,
				premium_will_cancel: user.premiumWillCancel,
				premium_billing_cycle: user.premiumBillingCycle,
				premium_grace_ends_at: null,
				premium_flags: clearPerksSanitizedFlag(user.premiumFlags),
			},
			user.toRow(),
		);
		await dispatchUserUpdate(this.gatewayService, updatedUser);
		Logger.debug({userId, termEnd}, 'Premium granted for a fixed term from a Polar one-time order');
	}

	async setWillCancel(userId: UserID, willCancel: boolean): Promise<void> {
		const user = await this.userRepository.findUnique(userId);
		if (!user || user.premiumType !== UserPremiumTypes.SUBSCRIPTION || user.premiumWillCancel === willCancel) {
			return;
		}
		const updatedUser = await this.userRepository.patchUpsert(userId, {premium_will_cancel: willCancel}, user.toRow());
		await dispatchUserUpdate(this.gatewayService, updatedUser);
		Logger.debug({userId, willCancel}, 'Premium will-cancel mirrored from Polar');
	}

	async startGracePeriod(userId: UserID, graceEndsAt: Date): Promise<void> {
		const user = await this.userRepository.findUnique(userId);
		if (!user || user.premiumType !== UserPremiumTypes.SUBSCRIPTION) {
			return;
		}
		if (user.premiumGraceEndsAt?.getTime() === graceEndsAt.getTime()) {
			return;
		}
		const updatedUser = await this.userRepository.patchUpsert(
			userId,
			{premium_grace_ends_at: graceEndsAt},
			user.toRow(),
		);
		await dispatchUserUpdate(this.gatewayService, updatedUser);
		Logger.debug({userId, graceEndsAt}, 'Premium grace period started from Polar');
	}

	async revokePremium(userId: UserID): Promise<void> {
		const user = await this.userRepository.findUnique(userId);
		if (!user || user.premiumType !== UserPremiumTypes.SUBSCRIPTION) {
			return;
		}
		const updatedUser = await this.userRepository.patchUpsert(userId, createPremiumClearPatch(), user.toRow());
		await dispatchUserUpdate(this.gatewayService, updatedUser);
		Logger.debug({userId}, 'Premium revoked from Polar subscription end');
	}

	private resolvePremiumSince(currentPremiumSince: Date | null, premiumSinceAnchor: Date | null, fallback: Date): Date {
		if (premiumSinceAnchor && (!currentPremiumSince || currentPremiumSince > premiumSinceAnchor)) {
			return premiumSinceAnchor;
		}
		return currentPremiumSince ?? fallback;
	}
}
