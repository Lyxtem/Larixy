// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';

/**
 * Creator codes: closed program. Only codes created by an admin exist;
 * there is no self-registration. The code is stored normalized
 * (uppercase, alphanumeric) and is the primary key.
 */
export interface CreatorCodeRow {
	code: string;
	owner_user_id: UserID;
	commission_percent: number;
	active: boolean;
	polar_discount_id: string | null;
	created_at: Date;
	updated_at: Date;
}

export const CREATOR_CODE_COLUMNS = [
	'code',
	'owner_user_id',
	'commission_percent',
	'active',
	'polar_discount_id',
	'created_at',
	'updated_at',
] as const satisfies ReadonlyArray<keyof CreatorCodeRow>;

/** A buyer-saved creator code, remembered on the account until cleared. */
export interface CreatorCodeSaveRow {
	user_id: UserID;
	code: string;
	updated_at: Date;
}

export const CREATOR_CODE_SAVE_COLUMNS = ['user_id', 'code', 'updated_at'] as const satisfies ReadonlyArray<
	keyof CreatorCodeSaveRow
>;

export interface CreatorCodeByOwnerRow {
	owner_user_id: UserID;
	code: string;
}

export const CREATOR_CODE_BY_OWNER_COLUMNS = ['owner_user_id', 'code'] as const satisfies ReadonlyArray<
	keyof CreatorCodeByOwnerRow
>;

/**
 * One row per attributed Polar order. The order id is the primary key,
 * which makes commission recording idempotent even if the webhook is
 * redelivered under a fresh webhook id. Status: pending, paid, reversed.
 */
export interface CreatorCommissionRow {
	order_id: string;
	code: string;
	owner_user_id: UserID;
	buyer_user_id: UserID;
	amount_cents: number;
	commission_cents: number;
	currency: string;
	status: string;
	created_at: Date;
	paid_at: Date | null;
}

export const CREATOR_COMMISSION_COLUMNS = [
	'order_id',
	'code',
	'owner_user_id',
	'buyer_user_id',
	'amount_cents',
	'commission_cents',
	'currency',
	'status',
	'created_at',
	'paid_at',
] as const satisfies ReadonlyArray<keyof CreatorCommissionRow>;

export interface CreatorCommissionByOwnerRow extends CreatorCommissionRow {}

export const CREATOR_COMMISSION_BY_OWNER_COLUMNS = CREATOR_COMMISSION_COLUMNS;

/**
 * Where a creator wants their manual payout sent. PayPal is the only
 * method today; the method column keeps room for more without a new table.
 */
export interface CreatorPayoutMethodRow {
	user_id: UserID;
	method: string;
	paypal_email: string;
	updated_at: Date;
}

export const CREATOR_PAYOUT_METHOD_COLUMNS = ['user_id', 'method', 'paypal_email', 'updated_at'] as const satisfies ReadonlyArray<
	keyof CreatorPayoutMethodRow
>;
