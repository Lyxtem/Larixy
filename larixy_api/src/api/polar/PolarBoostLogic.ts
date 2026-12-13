// SPDX-License-Identifier: AGPL-3.0-or-later

import {type BoostSlotStatus, BoostSlotStatuses} from '@larixy/constants/src/BoostConstants';

/**
 * Pure mapping from Polar subscription state to extra boost slot state,
 * kept apart from PolarService so the webhook rules are unit-testable
 * without the API harness. One Polar boost subscription is one slot, and
 * the slot id is deterministic, so redelivered or repeated events for
 * the same subscription always land on the same slot.
 */
export function extraBoostSlotId(polarSubscriptionId: string): string {
	return `extra:${polarSubscriptionId}`;
}

export interface PolarPremiumLinkFields {
	status: string | null;
	current_period_end: Date | null;
}

/**
 * Whether the stored Polar link is a live Premium subscription. Since
 * Polar's "allow multiple subscriptions" lets one customer hold several
 * subscriptions, Polar no longer stops a second Premium purchase, so
 * the Premium checkout checks this itself. past_due still counts: the
 * subscription is alive while Polar retries the charge. A link whose
 * period already ended (canceled, revoked, or a gift-only customer
 * seed with no subscription) never blocks a new purchase.
 */
export function isLivePolarPremiumLink(link: PolarPremiumLinkFields | null, now: Date): boolean {
	if (!link) {
		return false;
	}
	if (link.status !== 'active' && link.status !== 'trialing' && link.status !== 'past_due') {
		return false;
	}
	return link.current_period_end !== null && link.current_period_end.getTime() > now.getTime();
}

export type PolarBoostSlotAction =
	/** Create or update the slot with the given status. */
	| {kind: 'sync'; status: BoostSlotStatus}
	/** The subscription ended for good: expire the slot now. */
	| {kind: 'expire'}
	/** Nothing to grant or change (unpaid/incomplete, unknown event). */
	| {kind: 'ignore'};

export interface PolarBoostSubscriptionEvent {
	eventType: string;
	status: string | null;
	cancelAtPeriodEnd: boolean;
	currentPeriodEnd: Date | null;
	now: Date;
}

/**
 * What a Polar boost subscription event does to its slot:
 * - active/trialing grants (or keeps) the boost; with
 *   cancel_at_period_end set it counts until the period ends.
 * - past_due keeps counting while Polar retries the charge; only a
 *   final canceled/revoked (or unpaid, retries exhausted) expires it.
 * - canceled with cancel_at_period_end and period left keeps counting
 *   until the period ends; any other canceled, revoked or paused
 *   expires immediately.
 * - incomplete (created but not paid yet) grants nothing: the
 *   subscription.active that follows a successful payment creates the
 *   slot, so an abandoned checkout never boosts a guild.
 */
export function mapPolarBoostSubscriptionEvent(event: PolarBoostSubscriptionEvent): PolarBoostSlotAction {
	const {eventType, status, cancelAtPeriodEnd, currentPeriodEnd, now} = event;
	const periodLeft = currentPeriodEnd !== null && currentPeriodEnd.getTime() > now.getTime();
	const liveStatus: BoostSlotStatus = cancelAtPeriodEnd
		? BoostSlotStatuses.CANCEL_AT_PERIOD_END
		: BoostSlotStatuses.ACTIVE;

	switch (eventType) {
		case 'subscription.revoked':
		case 'subscription.paused':
			return {kind: 'expire'};
		case 'subscription.canceled':
			return cancelAtPeriodEnd && periodLeft
				? {kind: 'sync', status: BoostSlotStatuses.CANCEL_AT_PERIOD_END}
				: {kind: 'expire'};
		case 'subscription.created':
		case 'subscription.active':
		case 'subscription.cycled':
		case 'subscription.updated':
		case 'subscription.resumed':
		case 'subscription.uncanceled':
			break;
		default:
			return {kind: 'ignore'};
	}

	switch (status) {
		case 'active':
		case 'trialing':
			return {kind: 'sync', status: eventType === 'subscription.uncanceled' ? BoostSlotStatuses.ACTIVE : liveStatus};
		case 'past_due':
			return {kind: 'sync', status: BoostSlotStatuses.PAST_DUE};
		case 'canceled':
			return cancelAtPeriodEnd && periodLeft
				? {kind: 'sync', status: BoostSlotStatuses.CANCEL_AT_PERIOD_END}
				: {kind: 'expire'};
		case 'unpaid':
		case 'paused':
			return {kind: 'expire'};
		default:
			// incomplete / incomplete_expired / unknown / missing status:
			// on the granting events (active/cycled/resumed) Polar has
			// already told us the subscription is live even if the
			// payload omits the status; anything else grants nothing.
			if (
				status === null &&
				(eventType === 'subscription.active' ||
					eventType === 'subscription.cycled' ||
					eventType === 'subscription.resumed')
			) {
				return {kind: 'sync', status: liveStatus};
			}
			return {kind: 'ignore'};
	}
}
