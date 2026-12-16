// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';

/**
 * Larixy Supporter: prepaid Premium bought through Polar with a
 * customer-chosen amount. Every paid order is one row keyed by the
 * Polar order id, which makes webhook fulfilment idempotent even
 * under a fresh webhook id. Buyer and recipient are separate: a gift
 * order's recipient is only known once its code is redeemed.
 */
export interface SupporterOrderRow {
	order_id: string;
	buyer_id: UserID;
	recipient_id: UserID | null;
	kind: string;
	paid_cents: number;
	refunded_cents: number;
	seconds_granted: number;
	gift_code: string | null;
	comment: string | null;
	benefit_source: string;
	status: string;
	created_at: Date;
	updated_at: Date;
}

export const SUPPORTER_ORDER_COLUMNS = [
	'order_id',
	'buyer_id',
	'recipient_id',
	'kind',
	'paid_cents',
	'refunded_cents',
	'seconds_granted',
	'gift_code',
	'comment',
	'benefit_source',
	'status',
	'created_at',
	'updated_at',
] as const satisfies ReadonlyArray<keyof SupporterOrderRow>;

export interface SupporterOrderByBuyerRow extends SupporterOrderRow {}

export const SUPPORTER_ORDER_BY_BUYER_COLUMNS = SUPPORTER_ORDER_COLUMNS;

/**
 * Per-account supporter state: the accumulated own payments that drive
 * the Operator (US$100) and Visionary (US$250) loyalty levels, plus
 * lifetime gift seconds received (capped) and the gift block switch.
 * Level timestamps double as the benefit-origin record: only levels
 * stamped here may be revoked by a supporter refund.
 */
export interface SupporterTotalRow {
	user_id: UserID;
	total_cents: number;
	operator_since: Date | null;
	visionary_since: Date | null;
	visionary_sequence: number | null;
	gift_seconds_received: number;
	block_gifts: boolean;
	updated_at: Date;
}

export const SUPPORTER_TOTAL_COLUMNS = [
	'user_id',
	'total_cents',
	'operator_since',
	'visionary_since',
	'visionary_sequence',
	'gift_seconds_received',
	'block_gifts',
	'updated_at',
] as const satisfies ReadonlyArray<keyof SupporterTotalRow>;

/**
 * The single open supporter checkout per account. Creating a second
 * one is refused while this row is unexpired, so two tabs cannot both
 * pay "what is missing" and overshoot US$250. When the checkout would
 * cross US$250 it also reserves the Visionary slot until expiry,
 * which is at least the Polar checkout session lifetime.
 */
export interface SupporterCheckoutRow {
	user_id: UserID;
	checkout_id: string;
	kind: string;
	amount_cents: number;
	slot_index: number | null;
	expires_at: Date;
	created_at: Date;
}

export const SUPPORTER_CHECKOUT_COLUMNS = [
	'user_id',
	'checkout_id',
	'kind',
	'amount_cents',
	'slot_index',
	'expires_at',
	'created_at',
] as const satisfies ReadonlyArray<keyof SupporterCheckoutRow>;
