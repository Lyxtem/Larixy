// SPDX-License-Identifier: AGPL-3.0-or-later

export const DEFAULT_CREATOR_COMMISSION_PERCENT = 40;
export const CREATOR_FIRST_PURCHASE_DISCOUNT_PERCENT = 10;
export const CREATOR_PAYOUT_MINIMUM_CENTS = 2000;

/** Codes are case-insensitive and alphanumeric, 3 to 32 characters. */
export function normalizeCreatorCode(raw: string | null | undefined): string | null {
	if (!raw) {
		return null;
	}
	const normalized = raw.trim().toUpperCase();
	return /^[A-Z0-9]{3,32}$/.test(normalized) ? normalized : null;
}

/** Commission in cents, rounded to the nearest cent. */
export function commissionCents(amountCents: number, percent: number): number {
	if (!Number.isFinite(amountCents) || amountCents <= 0 || percent <= 0) {
		return 0;
	}
	return Math.round((amountCents * percent) / 100);
}

export interface CommissionDecision {
	eligible: boolean;
	reason: 'ok' | 'inactive' | 'self_purchase' | 'invalid_amount';
	commission_cents: number;
}

export function decideCommission(params: {
	active: boolean;
	ownerUserId: string;
	buyerUserId: string;
	amountCents: number;
	percent: number;
}): CommissionDecision {
	if (!params.active) {
		return {eligible: false, reason: 'inactive', commission_cents: 0};
	}
	if (params.ownerUserId === params.buyerUserId) {
		return {eligible: false, reason: 'self_purchase', commission_cents: 0};
	}
	const cents = commissionCents(params.amountCents, params.percent);
	if (cents <= 0) {
		return {eligible: false, reason: 'invalid_amount', commission_cents: 0};
	}
	return {eligible: true, reason: 'ok', commission_cents: cents};
}

/**
 * The 10% buyer discount applies only to the first Premium purchase,
 * never on the $1 promo and never on renewals (a renewal never goes
 * through checkout, and a buyer who already purchased is not first).
 */
export function isDiscountEligible(params: {
	plan: string | undefined;
	hasEverPurchased: boolean;
	ownerUserId: string;
	buyerUserId: string;
}): boolean {
	return params.plan !== 'promo' && !params.hasEverPurchased && params.ownerUserId !== params.buyerUserId;
}

export interface CommissionSummary {
	pending_cents: number;
	paid_cents: number;
	total_cents: number;
	attributed_purchases: number;
	payout_eligible: boolean;
}

export function summarizeCommissions(
	rows: ReadonlyArray<{status: string; commission_cents: number}>,
): CommissionSummary {
	let pending = 0;
	let paid = 0;
	let attributed = 0;
	for (const row of rows) {
		if (row.status === 'pending') {
			pending += row.commission_cents;
			attributed += 1;
		} else if (row.status === 'paid') {
			paid += row.commission_cents;
			attributed += 1;
		}
	}
	return {
		pending_cents: pending,
		paid_cents: paid,
		total_cents: pending + paid,
		attributed_purchases: attributed,
		payout_eligible: pending >= CREATOR_PAYOUT_MINIMUM_CENTS,
	};
}
