// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Pure rules for Larixy Supporter prepaid Premium. Amounts are USD
 * cents before tax; every payment grants Premium time immediately at
 * 6 days per dollar, and accumulated own payments unlock the
 * Operator Pass (US$100) and Visionary lifetime Premium (US$250).
 */

export const SUPPORTER_MIN_CENTS = 500;
export const SUPPORTER_OPERATOR_CENTS = 10_000;
export const SUPPORTER_VISIONARY_CENTS = 25_000;
export const SUPPORTER_GIFT_MAX_CENTS = 6_000;
export const SUPPORTER_GIFT_MAX_SECONDS_LIFETIME = 720 * 24 * 60 * 60;
export const SUPPORTER_GIFT_MAX_PER_DAY = 5;
export const SECONDS_PER_DAY = 24 * 60 * 60;

/** Premium seconds a payment grants: dollars (before tax) x 6 days. */
export function supporterSecondsForCents(cents: number): number {
	return Math.floor((cents / 100) * 6 * SECONDS_PER_DAY);
}

export interface SupporterPaymentCapInput {
	totalCents: number;
	lifetime: boolean;
	visionarySlotsAvailable: boolean;
}

/**
 * Largest own payment allowed right now, or null when the account may
 * not buy for itself at all (already lifetime). The cap is what is
 * missing to reach US$250, with a US$5 floor; when no Visionary slot
 * is available the cap stops one cent below US$250 so nobody pays for
 * a level that cannot be delivered.
 */
export function supporterMaxPaymentCents(input: SupporterPaymentCapInput): number | null {
	if (input.lifetime) return null;
	const missing = SUPPORTER_VISIONARY_CENTS - input.totalCents;
	if (missing <= 0) return null;
	if (!input.visionarySlotsAvailable) {
		const belowVisionary = SUPPORTER_VISIONARY_CENTS - 1 - input.totalCents;
		return belowVisionary >= SUPPORTER_MIN_CENTS ? belowVisionary : null;
	}
	return Math.max(SUPPORTER_MIN_CENTS, missing);
}

export function isValidSupporterPayment(amountCents: number, maxCents: number | null): boolean {
	return (
		Number.isInteger(amountCents) && amountCents >= SUPPORTER_MIN_CENTS && maxCents !== null && amountCents <= maxCents
	);
}

export function isValidSupporterGift(amountCents: number): boolean {
	return Number.isInteger(amountCents) && amountCents >= SUPPORTER_MIN_CENTS && amountCents <= SUPPORTER_GIFT_MAX_CENTS;
}

export interface SupporterLevels {
	operator: boolean;
	visionary: boolean;
}

export function supporterLevelsForTotal(totalCents: number): SupporterLevels {
	return {
		operator: totalCents >= SUPPORTER_OPERATOR_CENTS,
		visionary: totalCents >= SUPPORTER_VISIONARY_CENTS,
	};
}

/** Net accumulated cents from orders: paid minus refunded, own orders only. */
export function supporterNetTotalCents(
	orders: ReadonlyArray<{kind: string; paid_cents: number; refunded_cents: number}>,
): number {
	return orders
		.filter((order) => order.kind === 'self')
		.reduce((sum, order) => sum + Math.max(0, order.paid_cents - order.refunded_cents), 0);
}

/** Seconds an order still entitles after refunds, proportional to net paid. */
export function supporterNetSeconds(order: {paid_cents: number; refunded_cents: number}): number {
	return supporterSecondsForCents(Math.max(0, order.paid_cents - order.refunded_cents));
}

export function canReceiveSupporterGift(input: {
	lifetime: boolean;
	blockGifts: boolean;
	giftSecondsReceived: number;
	seconds: number;
}): boolean {
	if (input.lifetime || input.blockGifts) return false;
	return input.giftSecondsReceived + input.seconds <= SUPPORTER_GIFT_MAX_SECONDS_LIFETIME;
}
