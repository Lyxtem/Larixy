// SPDX-License-Identifier: AGPL-3.0-or-later

export const DEFAULT_CREATOR_COMMISSION_PERCENT = 40;
export const CREATOR_DISCOUNT_PERCENT = 10;
export const CREATOR_PAYOUT_MINIMUM_CENTS = 2000;
/**
 * Days after a purchase before its commission can be paid out. Covers the
 * payment processor's release window plus the transfer time for the money
 * to reach the instance, weekends included.
 */
export const CREATOR_AVAILABILITY_DAYS = 20;
const AVAILABILITY_MS = CREATOR_AVAILABILITY_DAYS * 24 * 60 * 60 * 1000;

/** Normalized PayPal payout email, or null when it does not look like one. */
export function normalizePaypalEmail(raw: string | null | undefined): string | null {
	if (!raw) {
		return null;
	}
	const normalized = raw.trim().toLowerCase();
	return normalized.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) ? normalized : null;
}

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
 * The 10% buyer discount applies to every purchase made with a creator
 * code, subscription checkouts and gifts alike, because the creator
 * earns commission on every attributed purchase. Never on the $1 promo
 * and never on the creator's own purchases. Renewals do not go through
 * checkout, so the discount never touches them.
 */
export function isDiscountEligible(params: {
	plan: string | undefined;
	ownerUserId: string;
	buyerUserId: string;
}): boolean {
	return params.plan !== 'promo' && params.ownerUserId !== params.buyerUserId;
}

export interface CommissionSummary {
	pending_cents: number;
	paid_cents: number;
	total_cents: number;
	/** Unpaid commission from purchases at least CREATOR_AVAILABILITY_DAYS old. */
	available_cents: number;
	/** Unpaid commission still inside the availability window. */
	processing_cents: number;
	/** When the oldest processing commission becomes available, if any. */
	next_available_at: string | null;
	attributed_purchases: number;
	/** True once the available balance reaches the payout minimum. */
	payout_eligible: boolean;
}

export function summarizeCommissions(
	rows: ReadonlyArray<{status: string; commission_cents: number; created_at?: Date | string}>,
	now: Date = new Date(),
): CommissionSummary {
	let pending = 0;
	let paid = 0;
	let attributed = 0;
	const counted: Array<{cents: number; createdAtMs: number}> = [];
	for (const row of rows) {
		if (row.status !== 'pending' && row.status !== 'paid') {
			continue;
		}
		if (row.status === 'pending') {
			pending += row.commission_cents;
		} else {
			paid += row.commission_cents;
		}
		attributed += 1;
		const createdAtMs = row.created_at ? new Date(row.created_at).getTime() : 0;
		counted.push({cents: row.commission_cents, createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : 0});
	}
	// What was already paid out is consumed from the oldest commissions
	// first, so the remainder splits cleanly into available (purchase at
	// least CREATOR_AVAILABILITY_DAYS old) and still processing. That is
	// the same as matured sales minus paid, clamped at zero, even when a
	// payout happened before some commissions matured.
	counted.sort((a, b) => a.createdAtMs - b.createdAtMs);
	let paidLeftToConsume = paid;
	let available = 0;
	let processing = 0;
	let nextAvailableMs: number | null = null;
	for (const row of counted) {
		const consumed = Math.min(paidLeftToConsume, row.cents);
		paidLeftToConsume -= consumed;
		const remaining = row.cents - consumed;
		if (remaining <= 0) {
			continue;
		}
		const availableAtMs = row.createdAtMs + AVAILABILITY_MS;
		if (availableAtMs <= now.getTime()) {
			available += remaining;
		} else {
			processing += remaining;
			if (nextAvailableMs === null || availableAtMs < nextAvailableMs) {
				nextAvailableMs = availableAtMs;
			}
		}
	}
	return {
		pending_cents: pending,
		paid_cents: paid,
		total_cents: pending + paid,
		available_cents: available,
		processing_cents: processing,
		next_available_at: nextAvailableMs === null ? null : new Date(nextAvailableMs).toISOString(),
		attributed_purchases: attributed,
		payout_eligible: available >= CREATOR_PAYOUT_MINIMUM_CENTS,
	};
}

export type CreatorPurchaseStatus = 'processing' | 'available' | 'paid';

export interface CreatorPurchaseEntry {
	purchased_at: string;
	commission_cents: number;
	status: CreatorPurchaseStatus;
	available_at: string;
}

export interface CreatorPurchasePage {
	purchases: Array<CreatorPurchaseEntry>;
	page: number;
	limit: number;
	total: number;
	total_pages: number;
}

/**
 * One page of attributed purchases, newest first, for the creator's own
 * log. Reversed commissions are left out, matching the balances: a
 * refunded purchase earns nothing and does not count as attributed.
 * Status mirrors the balance split: paid once marked paid, available
 * once the purchase is at least CREATOR_AVAILABILITY_DAYS old, and
 * processing until then, with the date it can be withdrawn.
 */
export function listCommissionPurchases(
	rows: ReadonlyArray<{status: string; commission_cents: number; created_at?: Date | string}>,
	page: number,
	limit: number,
	now: Date = new Date(),
): CreatorPurchasePage {
	const counted = rows
		.filter((row) => row.status === 'pending' || row.status === 'paid')
		.map((row) => {
			const createdAtMs = row.created_at ? new Date(row.created_at).getTime() : 0;
			return {...row, createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : 0};
		})
		.sort((a, b) => b.createdAtMs - a.createdAtMs);
	const safeLimit = Math.min(Math.max(Math.trunc(limit) || 10, 1), 50);
	const total = counted.length;
	const totalPages = Math.max(1, Math.ceil(total / safeLimit));
	const safePage = Math.min(Math.max(Math.trunc(page) || 1, 1), totalPages);
	const start = (safePage - 1) * safeLimit;
	const purchases = counted.slice(start, start + safeLimit).map((row) => {
		const availableAtMs = row.createdAtMs + AVAILABILITY_MS;
		let status: CreatorPurchaseStatus = 'processing';
		if (row.status === 'paid') {
			status = 'paid';
		} else if (availableAtMs <= now.getTime()) {
			status = 'available';
		}
		return {
			purchased_at: new Date(row.createdAtMs).toISOString(),
			commission_cents: row.commission_cents,
			status,
			available_at: new Date(availableAtMs).toISOString(),
		};
	});
	return {purchases, page: safePage, limit: safeLimit, total, total_pages: totalPages};
}
