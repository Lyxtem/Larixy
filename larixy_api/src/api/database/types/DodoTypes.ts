// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';

/**
 * One row per account that has interacted with Dodo Payments checkout.
 * The row is the link between a Larixy user and their Dodo customer and
 * subscription, and mirrors the subscription state Dodo last reported so
 * webhook handling does not need to call the Dodo API.
 */
export interface DodoSubscriptionRow {
	user_id: UserID;
	dodo_customer_id: string;
	dodo_subscription_id: string | null;
	status: string | null;
	cancel_at_next_billing_date: boolean;
	next_billing_date: Date | null;
	updated_at: Date;
}

export const DODO_SUBSCRIPTION_COLUMNS = [
	'user_id',
	'dodo_customer_id',
	'dodo_subscription_id',
	'status',
	'cancel_at_next_billing_date',
	'next_billing_date',
	'updated_at',
] as const satisfies ReadonlyArray<keyof DodoSubscriptionRow>;

export interface DodoSubscriptionByCustomerRow {
	dodo_customer_id: string;
	user_id: UserID;
	dodo_subscription_id: string | null;
}

export const DODO_SUBSCRIPTION_BY_CUSTOMER_COLUMNS = [
	'dodo_customer_id',
	'user_id',
	'dodo_subscription_id',
] as const satisfies ReadonlyArray<keyof DodoSubscriptionByCustomerRow>;

export interface DodoSubscriptionBySubscriptionRow {
	dodo_subscription_id: string;
	user_id: UserID;
	dodo_customer_id: string;
}

export const DODO_SUBSCRIPTION_BY_SUBSCRIPTION_COLUMNS = [
	'dodo_subscription_id',
	'user_id',
	'dodo_customer_id',
] as const satisfies ReadonlyArray<keyof DodoSubscriptionBySubscriptionRow>;

/**
 * Dedupe registry for Dodo webhook deliveries. Dodo retries a delivery with
 * the same webhook-id, so the id is the idempotency key. Rows expire through
 * the table default TTL.
 */
export interface DodoWebhookEventRow {
	event_id: string;
	event_type: string;
	received_at: Date;
}

export const DODO_WEBHOOK_EVENT_COLUMNS = [
	'event_id',
	'event_type',
	'received_at',
] as const satisfies ReadonlyArray<keyof DodoWebhookEventRow>;
