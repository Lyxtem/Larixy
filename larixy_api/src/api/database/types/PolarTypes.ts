// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';

/**
 * One row per account that has interacted with Polar checkout. The row is
 * the link between a Larixy user and their Polar customer and subscription,
 * and mirrors the subscription state Polar last reported so webhook
 * handling does not need to call the Polar API.
 */
export interface PolarSubscriptionRow {
	user_id: UserID;
	polar_customer_id: string;
	polar_subscription_id: string | null;
	status: string | null;
	cancel_at_period_end: boolean;
	current_period_end: Date | null;
	updated_at: Date;
}

export const POLAR_SUBSCRIPTION_COLUMNS = [
	'user_id',
	'polar_customer_id',
	'polar_subscription_id',
	'status',
	'cancel_at_period_end',
	'current_period_end',
	'updated_at',
] as const satisfies ReadonlyArray<keyof PolarSubscriptionRow>;

export interface PolarSubscriptionByCustomerRow {
	polar_customer_id: string;
	user_id: UserID;
	polar_subscription_id: string | null;
}

export const POLAR_SUBSCRIPTION_BY_CUSTOMER_COLUMNS = [
	'polar_customer_id',
	'user_id',
	'polar_subscription_id',
] as const satisfies ReadonlyArray<keyof PolarSubscriptionByCustomerRow>;

export interface PolarSubscriptionBySubscriptionRow {
	polar_subscription_id: string;
	user_id: UserID;
	polar_customer_id: string;
}

export const POLAR_SUBSCRIPTION_BY_SUBSCRIPTION_COLUMNS = [
	'polar_subscription_id',
	'user_id',
	'polar_customer_id',
] as const satisfies ReadonlyArray<keyof PolarSubscriptionBySubscriptionRow>;

/**
 * One row per extra server-boost subscription bought through Polar. Boost
 * subscriptions are additional subscriptions of the same Polar customer, so
 * they cannot live in polar_subscriptions (one row per user, the Premium
 * link): each boost subscription gets its own row keyed by the Polar
 * subscription id, mirroring the state Polar last reported. The boost slot
 * itself lives in boost_slots (slot id extra:<polar_subscription_id>); this
 * row is the billing-side record the webhook and the cancel endpoint read.
 */
export interface PolarBoostSubscriptionRow {
	polar_subscription_id: string;
	user_id: UserID;
	polar_customer_id: string;
	status: string | null;
	cancel_at_period_end: boolean;
	current_period_end: Date | null;
	updated_at: Date;
}

export const POLAR_BOOST_SUBSCRIPTION_COLUMNS = [
	'polar_subscription_id',
	'user_id',
	'polar_customer_id',
	'status',
	'cancel_at_period_end',
	'current_period_end',
	'updated_at',
] as const satisfies ReadonlyArray<keyof PolarBoostSubscriptionRow>;

/** Mirror row, so a user's boost subscriptions list without a scan. */
export interface PolarBoostSubscriptionByUserRow extends PolarBoostSubscriptionRow {}

export const POLAR_BOOST_SUBSCRIPTION_BY_USER_COLUMNS = POLAR_BOOST_SUBSCRIPTION_COLUMNS;

/**
 * Dedupe registry for Polar webhook deliveries. Polar retries a delivery
 * with the same webhook-id, so the id is the idempotency key. Rows expire
 * through the table default TTL.
 */
export interface PolarWebhookEventRow {
	event_id: string;
	event_type: string;
	received_at: Date;
}

export const POLAR_WEBHOOK_EVENT_COLUMNS = ['event_id', 'event_type', 'received_at'] as const satisfies ReadonlyArray<
	keyof PolarWebhookEventRow
>;
