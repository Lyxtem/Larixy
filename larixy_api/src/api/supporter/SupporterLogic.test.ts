// SPDX-License-Identifier: AGPL-3.0-or-later

import {describe, expect, it} from 'vitest';
import {
	canReceiveSupporterGift,
	isValidSupporterGift,
	isValidSupporterPayment,
	SECONDS_PER_DAY,
	SUPPORTER_GIFT_MAX_SECONDS_LIFETIME,
	supporterLevelsForTotal,
	supporterMaxPaymentCents,
	supporterNetSeconds,
	supporterNetTotalCents,
	supporterOpenCheckoutAction,
	supporterSecondsForCents,
} from './SupporterLogic';

describe('supporterSecondsForCents', () => {
	it('grants 6 days per dollar, exact to the second', () => {
		expect(supporterSecondsForCents(500)).toBe(30 * SECONDS_PER_DAY);
		expect(supporterSecondsForCents(1000)).toBe(60 * SECONDS_PER_DAY);
		expect(supporterSecondsForCents(2200)).toBe(132 * SECONDS_PER_DAY);
		expect(supporterSecondsForCents(501)).toBe(Math.floor(5.01 * 6 * SECONDS_PER_DAY));
	});
});

describe('supporterMaxPaymentCents', () => {
	it('caps at what is missing to reach US$250 with a US$5 floor', () => {
		expect(supporterMaxPaymentCents({totalCents: 0, lifetime: false, visionarySlotsAvailable: true})).toBe(25_000);
		expect(supporterMaxPaymentCents({totalCents: 24_800, lifetime: false, visionarySlotsAvailable: true})).toBe(500);
		expect(supporterMaxPaymentCents({totalCents: 25_000, lifetime: false, visionarySlotsAvailable: true})).toBeNull();
	});

	it('refuses own payments for lifetime accounts', () => {
		expect(supporterMaxPaymentCents({totalCents: 0, lifetime: true, visionarySlotsAvailable: true})).toBeNull();
	});

	it('stops below US$250 when no Visionary slot is available', () => {
		expect(supporterMaxPaymentCents({totalCents: 20_000, lifetime: false, visionarySlotsAvailable: false})).toBe(4_999);
		expect(supporterMaxPaymentCents({totalCents: 24_600, lifetime: false, visionarySlotsAvailable: false})).toBeNull();
	});
});

describe('payment validation', () => {
	it('enforces minimum, cap and integer cents', () => {
		expect(isValidSupporterPayment(500, 25_000)).toBe(true);
		expect(isValidSupporterPayment(499, 25_000)).toBe(false);
		expect(isValidSupporterPayment(25_001, 25_000)).toBe(false);
		expect(isValidSupporterPayment(500.5, 25_000)).toBe(false);
		expect(isValidSupporterPayment(500, null)).toBe(false);
	});

	it('caps gifts at US$60', () => {
		expect(isValidSupporterGift(6_000)).toBe(true);
		expect(isValidSupporterGift(6_001)).toBe(false);
		expect(isValidSupporterGift(499)).toBe(false);
	});
});

describe('levels and refunds', () => {
	it('unlocks Operator at US$100 and Visionary at US$250', () => {
		expect(supporterLevelsForTotal(9_999)).toEqual({operator: false, visionary: false});
		expect(supporterLevelsForTotal(10_000)).toEqual({operator: true, visionary: false});
		expect(supporterLevelsForTotal(25_000)).toEqual({operator: true, visionary: true});
	});

	it('recalculates the total from paid minus refunded, own orders only', () => {
		const orders = [
			{kind: 'self', paid_cents: 10_000, refunded_cents: 2_500},
			{kind: 'gift', paid_cents: 6_000, refunded_cents: 0},
			{kind: 'self', paid_cents: 5_000, refunded_cents: 5_000},
		];
		expect(supporterNetTotalCents(orders)).toBe(7_500);
		expect(supporterNetSeconds(orders[0]!)).toBe(supporterSecondsForCents(7_500));
	});
});

describe('canReceiveSupporterGift', () => {
	it('enforces lifetime, block switch and the 720-day lifetime cap', () => {
		const base = {lifetime: false, blockGifts: false, giftSecondsReceived: 0, seconds: 360 * SECONDS_PER_DAY};
		expect(canReceiveSupporterGift(base)).toBe(true);
		expect(canReceiveSupporterGift({...base, lifetime: true})).toBe(false);
		expect(canReceiveSupporterGift({...base, blockGifts: true})).toBe(false);
		expect(
			canReceiveSupporterGift({...base, giftSecondsReceived: SUPPORTER_GIFT_MAX_SECONDS_LIFETIME - 1, seconds: 2}),
		).toBe(false);
	});
});

describe('supporterOpenCheckoutAction', () => {
	const open = {openKind: 'self', openAmountCents: 1_500, kind: 'self', amountCents: 1_500};

	it('resumes the same open checkout instead of blocking for 24 hours', () => {
		expect(supporterOpenCheckoutAction({...open, sessionStatus: 'open'})).toBe('resume');
	});

	it('replaces in place when the amount or kind differs', () => {
		expect(supporterOpenCheckoutAction({...open, amountCents: 2_000, sessionStatus: 'open'})).toBe('replace');
		expect(supporterOpenCheckoutAction({...open, kind: 'gift', sessionStatus: 'open'})).toBe('replace');
	});

	it('creates a fresh checkout when the open session can no longer be paid', () => {
		expect(supporterOpenCheckoutAction({...open, sessionStatus: 'expired'})).toBe('create');
		expect(supporterOpenCheckoutAction({...open, sessionStatus: 'failed'})).toBe('create');
	});

	it('blocks while a payment is confirmed or already succeeded', () => {
		expect(supporterOpenCheckoutAction({...open, sessionStatus: 'confirmed'})).toBe('blocked');
		expect(supporterOpenCheckoutAction({...open, sessionStatus: 'succeeded'})).toBe('blocked');
		expect(supporterOpenCheckoutAction({...open, sessionStatus: 'unknown'})).toBe('blocked');
	});
});
