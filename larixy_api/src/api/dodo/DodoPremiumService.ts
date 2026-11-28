// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import type {IGatewayService} from '@app/api/infrastructure/IGatewayService';
import {Logger} from '@app/api/Logger';
import {shiftGiftExtensionPastPremiumUntil} from '@app/api/user/GiftExtensionShift';
import type {UserRepository} from '@app/api/user/repositories/UserRepository';
import {clearPerksSanitizedFlag, createPremiumClearPatch} from '@app/api/user/UserHelpers';
import {dispatchUserUpdate} from '@app/api/user/UserMappers';
import {UserPremiumTypes} from '@larixy/constants/src/UserConstants';
import {DodoError} from '@larixy/errors/src/domains/payment/DodoError';

/**
 * Applies Dodo-driven premium changes to user rows. Mirrors the grant,
 * will-cancel, grace and revoke behaviour of StripePremiumService, with one
 * deliberate difference: lifetime premium is never touched by Dodo events,
 * neither granted over nor revoked.
 */
export class DodoPremiumService {
	constructor(
		private userRepository: UserRepository,
		private gatewayService: IGatewayService,
	) {}

	async grantFromSubscriptionPeriod(
		userId: UserID,
		periodEnd: Date,
		periodStart: Date | null,
		willCancel: boolean,
	): Promise<void> {
		const user = await this.userRepository.findUnique(userId);
		if (!user) {
			throw new DodoError('User not found for premium grant');
		}
		if (user.premiumType === UserPremiumTypes.LIFETIME) {
			Logger.debug({userId}, 'Dodo premium grant skipped for lifetime premium user');
			return;
		}
		const now = new Date();
		const adjustedGiftEnd = shiftGiftExtensionPastPremiumUntil(
			{premiumUntil: user.premiumUntil, giftEnd: user.premiumGiftExtensionEndsAt},
			periodEnd,
			now,
			periodStart,
		);
		const updatedUser = await this.userRepository.patchUpsert(
			userId,
			{
				premium_type: UserPremiumTypes.SUBSCRIPTION,
				premium_since: this.resolvePremiumSince(user.premiumSince, periodStart, now),
				premium_until: periodEnd,
				premium_gift_extension_ends_at: adjustedGiftEnd,
				premium_lifetime_sequence: user.premiumLifetimeSequence,
				has_ever_purchased: true,
				premium_will_cancel: willCancel,
				premium_billing_cycle: 'monthly',
				premium_grace_ends_at: null,
				premium_flags: clearPerksSanitizedFlag(user.premiumFlags),
			},
			user.toRow(),
		);
		await dispatchUserUpdate(this.gatewayService, updatedUser);
		Logger.debug({userId, periodEnd, willCancel}, 'Premium set from Dodo subscription period');
	}

	async setWillCancel(userId: UserID, willCancel: boolean): Promise<void> {
		const user = await this.userRepository.findUnique(userId);
		if (!user || user.premiumType !== UserPremiumTypes.SUBSCRIPTION || user.premiumWillCancel === willCancel) {
			return;
		}
		const updatedUser = await this.userRepository.patchUpsert(
			userId,
			{premium_will_cancel: willCancel},
			user.toRow(),
		);
		await dispatchUserUpdate(this.gatewayService, updatedUser);
		Logger.debug({userId, willCancel}, 'Premium will-cancel mirrored from Dodo');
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
		Logger.debug({userId, graceEndsAt}, 'Premium grace period started from Dodo');
	}

	async revokePremium(userId: UserID): Promise<void> {
		const user = await this.userRepository.findUnique(userId);
		if (!user || user.premiumType !== UserPremiumTypes.SUBSCRIPTION) {
			return;
		}
		const updatedUser = await this.userRepository.patchUpsert(userId, createPremiumClearPatch(), user.toRow());
		await dispatchUserUpdate(this.gatewayService, updatedUser);
		Logger.debug({userId}, 'Premium revoked from Dodo subscription end');
	}

	private resolvePremiumSince(currentPremiumSince: Date | null, premiumSinceAnchor: Date | null, fallback: Date): Date {
		if (premiumSinceAnchor && (!currentPremiumSince || currentPremiumSince > premiumSinceAnchor)) {
			return premiumSinceAnchor;
		}
		return currentPremiumSince ?? fallback;
	}
}
