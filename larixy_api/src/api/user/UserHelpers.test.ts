// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	backfillPremiumStreak,
	canOwnerRunBots,
	checkIsPremium,
	getBadgePremiumType,
	getEffectivePremiumUntil,
	getPremiumPaymentRecoveryGraceMs,
	isSignInRefused,
	isTemporarilyBanned,
	nextPremiumStreak,
} from '@app/api/user/UserHelpers';
import {PremiumFlags, UserFlags, UserPremiumTypes} from '@larixy/constants/src/UserConstants';
import {describe, expect, it} from 'vitest';

describe('checkIsPremium', () => {
	it('uses the later gift extension as the effective premium end', () => {
		const premiumUntil = new Date(Date.now() + 60_000);
		const premiumGiftExtensionEndsAt = new Date(Date.now() + 120_000);
		expect(getEffectivePremiumUntil({premiumUntil, premiumGiftExtensionEndsAt})?.toISOString()).toBe(
			premiumGiftExtensionEndsAt.toISOString(),
		);
	});
	it('treats a future gift extension as active after the subscription period ended', () => {
		const user = {
			isBot: false,
			premiumType: UserPremiumTypes.SUBSCRIPTION,
			premiumUntil: new Date(Date.now() - 60_000),
			premiumGiftExtensionEndsAt: new Date(Date.now() + 60_000),
			premiumGraceEndsAt: null,
			premiumWillCancel: false,
			flags: 0n,
			premiumFlags: 0,
		};
		expect(checkIsPremium(user)).toBe(true);
	});
	it('lets the perks-disabled flag override an active paid subscription', () => {
		const user = {
			isBot: false,
			premiumType: UserPremiumTypes.SUBSCRIPTION,
			premiumUntil: new Date(Date.now() + 60_000),
			premiumGiftExtensionEndsAt: null,
			premiumGraceEndsAt: null,
			premiumWillCancel: false,
			flags: 0n,
			premiumFlags: PremiumFlags.PERKS_DISABLED,
		};
		expect(checkIsPremium(user)).toBe(false);
	});
	it('lets the perks-disabled flag override backend premium override', () => {
		const user = {
			isBot: false,
			premiumType: UserPremiumTypes.NONE,
			premiumUntil: null,
			premiumGiftExtensionEndsAt: null,
			premiumGraceEndsAt: null,
			premiumWillCancel: false,
			flags: 0n,
			premiumFlags: PremiumFlags.ENABLED_OVERRIDE | PremiumFlags.PERKS_DISABLED,
		};
		expect(checkIsPremium(user)).toBe(false);
	});
});

describe('getBadgePremiumType', () => {
	it('shows a subscription badge for a backend premium override', () => {
		expect(getBadgePremiumType({premiumType: null, premiumFlags: PremiumFlags.ENABLED_OVERRIDE})).toBe(
			UserPremiumTypes.SUBSCRIPTION,
		);
		expect(getBadgePremiumType({premiumType: UserPremiumTypes.NONE, premiumFlags: PremiumFlags.ENABLED_OVERRIDE})).toBe(
			UserPremiumTypes.SUBSCRIPTION,
		);
	});
	it('keeps the stored premium type', () => {
		expect(
			getBadgePremiumType({premiumType: UserPremiumTypes.LIFETIME, premiumFlags: PremiumFlags.ENABLED_OVERRIDE}),
		).toBe(UserPremiumTypes.LIFETIME);
	});
	it('shows no badge without premium or while perks are disabled', () => {
		expect(getBadgePremiumType({premiumType: null, premiumFlags: 0})).toBeUndefined();
		expect(
			getBadgePremiumType({
				premiumType: null,
				premiumFlags: PremiumFlags.ENABLED_OVERRIDE | PremiumFlags.PERKS_DISABLED,
			}),
		).toBeUndefined();
	});
});

describe('account standing', () => {
	const hour = 3_600_000;
	function standing(flags: bigint, tempBannedUntil: Date | null = null, deletionStartedAt: Date | null = null) {
		return {isBot: false, isSystem: false, flags, tempBannedUntil, deletionStartedAt};
	}
	it('treats an active temporary ban as a refused sign-in', () => {
		const banned = standing(UserFlags.DISABLED, new Date(Date.now() + hour));
		expect(isTemporarilyBanned(banned)).toBe(true);
		expect(isSignInRefused(banned)).toBe(true);
		expect(canOwnerRunBots(banned)).toBe(false);
	});
	it('lets an expired temporary ban through', () => {
		const expired = standing(UserFlags.DISABLED, new Date(Date.now() - hour));
		expect(isTemporarilyBanned(expired)).toBe(false);
		expect(isSignInRefused(expired)).toBe(false);
		expect(canOwnerRunBots(expired)).toBe(true);
	});
	it('keeps a self-disabled account able to sign in but stops its bots', () => {
		const disabled = standing(UserFlags.DISABLED);
		expect(isSignInRefused(disabled)).toBe(false);
		expect(canOwnerRunBots(disabled)).toBe(false);
	});
	it('refuses closed accounts', () => {
		expect(isSignInRefused(standing(UserFlags.DELETED))).toBe(true);
		expect(isSignInRefused(standing(0n, null, new Date()))).toBe(true);
		expect(canOwnerRunBots(standing(UserFlags.DELETED))).toBe(false);
	});
	it('accepts an account in good standing', () => {
		expect(isSignInRefused(standing(0n))).toBe(false);
		expect(canOwnerRunBots(standing(0n))).toBe(true);
	});
	it('stops bots of a limited owner unless the owner is exempt', () => {
		expect(canOwnerRunBots(standing(UserFlags.ACCOUNT_LIMITED))).toBe(false);
		expect(canOwnerRunBots(standing(UserFlags.ACCOUNT_LIMITED | UserFlags.LIMIT_EXEMPT))).toBe(true);
	});
});

describe('premium grace lengths', () => {
	it('maps billing cycles to payment recovery grace', () => {
		const day = 24 * 60 * 60 * 1000;
		expect(getPremiumPaymentRecoveryGraceMs('monthly')).toBe(7 * day);
		expect(getPremiumPaymentRecoveryGraceMs('yearly')).toBe(14 * day);
		expect(getPremiumPaymentRecoveryGraceMs(null)).toBe(7 * day);
		expect(getPremiumPaymentRecoveryGraceMs(undefined)).toBe(7 * day);
	});
});

describe('premium streak (fase 0)', () => {
	const start = new Date('2026-01-01T00:00:00.000Z');
	const paidUntil = new Date('2026-02-01T00:00:00.000Z');

	it('continues when renewal lands inside the 3-day billing grace', () => {
		const streak = nextPremiumStreak({
			currentStartedAt: start,
			currentPaidUntil: paidUntil,
			grantStartsAt: new Date('2026-02-03T00:00:00.000Z'),
			paidUntil: new Date('2026-03-03T00:00:00.000Z'),
		});
		expect(streak.startedAt).toEqual(start);
		expect(streak.paidUntil).toEqual(new Date('2026-03-03T00:00:00.000Z'));
	});

	it('starts a new streak after a real gap, never inheriting premium_since', () => {
		const streak = nextPremiumStreak({
			currentStartedAt: start,
			currentPaidUntil: paidUntil,
			grantStartsAt: new Date('2026-06-01T00:00:00.000Z'),
			paidUntil: new Date('2026-07-01T00:00:00.000Z'),
		});
		expect(streak.startedAt).toEqual(new Date('2026-06-01T00:00:00.000Z'));
	});

	it('lifetime keeps the streak start and has no paid end', () => {
		const streak = nextPremiumStreak({
			currentStartedAt: start,
			currentPaidUntil: paidUntil,
			grantStartsAt: new Date('2026-01-15T00:00:00.000Z'),
			paidUntil: null,
		});
		expect(streak).toEqual({startedAt: start, paidUntil: null, lowerBound: true});
	});

	it('a continuing streak keeps its lower-bound mark; a new one is exact', () => {
		const continued = nextPremiumStreak({
			currentStartedAt: start,
			currentPaidUntil: paidUntil,
			currentLowerBound: true,
			grantStartsAt: new Date('2026-02-01T00:00:00.000Z'),
			paidUntil: new Date('2026-03-01T00:00:00.000Z'),
		});
		expect(continued.lowerBound).toBe(true);
		const exact = nextPremiumStreak({
			currentStartedAt: start,
			currentPaidUntil: paidUntil,
			currentLowerBound: false,
			grantStartsAt: new Date('2026-02-01T00:00:00.000Z'),
			paidUntil: new Date('2026-03-01T00:00:00.000Z'),
		});
		expect(exact.lowerBound).toBe(false);
		const fresh = nextPremiumStreak({
			currentStartedAt: start,
			currentPaidUntil: paidUntil,
			currentLowerBound: true,
			grantStartsAt: new Date('2026-06-01T00:00:00.000Z'),
			paidUntil: new Date('2026-07-01T00:00:00.000Z'),
		});
		expect(fresh).toEqual({
			startedAt: new Date('2026-06-01T00:00:00.000Z'),
			paidUntil: new Date('2026-07-01T00:00:00.000Z'),
			lowerBound: false,
		});
	});

	it('backfill seeds from the current paid period bound, not premium_since', () => {
		const now = new Date('2026-12-22T00:00:00.000Z');
		const seed = backfillPremiumStreak(
			{
				premiumType: UserPremiumTypes.SUBSCRIPTION,
				premiumUntil: new Date('2027-01-10T00:00:00.000Z'),
				premiumGiftExtensionEndsAt: null,
				premiumGraceEndsAt: null,
				premiumBillingCycle: 'monthly',
			},
			now,
		);
		// 31 days before the period end: inside the paid period, a
		// lower bound that undercounts instead of exaggerating.
		expect(seed?.startedAt).toEqual(new Date('2026-12-10T00:00:00.000Z'));
		expect(seed?.paidUntil).toEqual(new Date('2027-01-10T00:00:00.000Z'));
		expect(seed?.lowerBound).toBe(true);
	});

	it('backfill returns null without active paid premium', () => {
		const seed = backfillPremiumStreak(
			{
				premiumType: UserPremiumTypes.SUBSCRIPTION,
				premiumUntil: new Date('2026-01-01T00:00:00.000Z'),
				premiumGiftExtensionEndsAt: null,
				premiumGraceEndsAt: null,
				premiumBillingCycle: 'monthly',
			},
			new Date('2026-12-22T00:00:00.000Z'),
		);
		expect(seed).toBeNull();
	});
});
