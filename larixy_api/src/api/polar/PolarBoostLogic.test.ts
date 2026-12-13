// SPDX-License-Identifier: AGPL-3.0-or-later

import {describe, expect, it} from 'vitest';
import {extraBoostSlotId, isLivePolarPremiumLink, mapPolarBoostSubscriptionEvent} from './PolarBoostLogic';

const NOW = new Date('2026-12-12T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(NOW.getTime() + days * DAY_MS);

describe('extra boost slot id', () => {
	it('is deterministic per Polar subscription', () => {
		expect(extraBoostSlotId('sub_123')).toBe('extra:sub_123');
		expect(extraBoostSlotId('sub_123')).toBe(extraBoostSlotId('sub_123'));
	});
});

describe('live Polar premium link (double-Premium guard)', () => {
	it('blocks while an active subscription period is still running', () => {
		expect(isLivePolarPremiumLink({status: 'active', current_period_end: daysFromNow(10)}, NOW)).toBe(true);
		expect(isLivePolarPremiumLink({status: 'trialing', current_period_end: daysFromNow(10)}, NOW)).toBe(true);
	});

	it('blocks while payment is retrying (past_due)', () => {
		expect(isLivePolarPremiumLink({status: 'past_due', current_period_end: daysFromNow(10)}, NOW)).toBe(true);
	});

	it('does not block once the period ended', () => {
		expect(isLivePolarPremiumLink({status: 'active', current_period_end: daysFromNow(-1)}, NOW)).toBe(false);
		expect(isLivePolarPremiumLink({status: 'past_due', current_period_end: daysFromNow(-1)}, NOW)).toBe(false);
	});

	it('does not block without a live subscription (gift/lifetime buyer, boost-only customer seed)', () => {
		expect(isLivePolarPremiumLink(null, NOW)).toBe(false);
		expect(isLivePolarPremiumLink({status: null, current_period_end: null}, NOW)).toBe(false);
		expect(isLivePolarPremiumLink({status: 'canceled', current_period_end: daysFromNow(10)}, NOW)).toBe(false);
		expect(isLivePolarPremiumLink({status: 'active', current_period_end: null}, NOW)).toBe(false);
	});
});

describe('Polar boost subscription event mapping', () => {
	const map = (overrides: Partial<Parameters<typeof mapPolarBoostSubscriptionEvent>[0]> = {}) =>
		mapPolarBoostSubscriptionEvent({
			eventType: 'subscription.active',
			status: 'active',
			cancelAtPeriodEnd: false,
			currentPeriodEnd: daysFromNow(30),
			now: NOW,
			...overrides,
		});

	it('grants an active slot on created/active/cycled/resumed', () => {
		for (const eventType of [
			'subscription.created',
			'subscription.active',
			'subscription.cycled',
			'subscription.resumed',
		]) {
			expect(map({eventType})).toEqual({kind: 'sync', status: 'active'});
		}
	});

	it('grants nothing for an incomplete (unpaid) subscription', () => {
		expect(map({eventType: 'subscription.created', status: 'incomplete'})).toEqual({kind: 'ignore'});
		expect(map({eventType: 'subscription.updated', status: 'incomplete_expired'})).toEqual({kind: 'ignore'});
	});

	it('keeps the slot counting while past_due', () => {
		expect(map({eventType: 'subscription.updated', status: 'past_due', currentPeriodEnd: daysFromNow(-2)})).toEqual({
			kind: 'sync',
			status: 'past_due',
		});
	});

	it('keeps a cancel-at-period-end slot until the period ends', () => {
		expect(map({eventType: 'subscription.canceled', status: 'active', cancelAtPeriodEnd: true})).toEqual({
			kind: 'sync',
			status: 'cancel_at_period_end',
		});
		expect(map({eventType: 'subscription.updated', status: 'active', cancelAtPeriodEnd: true})).toEqual({
			kind: 'sync',
			status: 'cancel_at_period_end',
		});
	});

	it('expires on immediate cancellation, period already over, revoked and paused', () => {
		expect(map({eventType: 'subscription.canceled', status: 'canceled'})).toEqual({kind: 'expire'});
		expect(
			map({
				eventType: 'subscription.canceled',
				status: 'canceled',
				cancelAtPeriodEnd: true,
				currentPeriodEnd: daysFromNow(-1),
			}),
		).toEqual({kind: 'expire'});
		expect(map({eventType: 'subscription.revoked', status: 'canceled', cancelAtPeriodEnd: true})).toEqual({
			kind: 'expire',
		});
		expect(map({eventType: 'subscription.paused', status: 'paused'})).toEqual({kind: 'expire'});
		expect(map({eventType: 'subscription.updated', status: 'unpaid'})).toEqual({kind: 'expire'});
	});

	it('uncancelling returns the slot to plain active', () => {
		expect(map({eventType: 'subscription.uncanceled', status: 'active', cancelAtPeriodEnd: false})).toEqual({
			kind: 'sync',
			status: 'active',
		});
	});

	it('ignores unknown subscription events', () => {
		expect(map({eventType: 'subscription.something_new'})).toEqual({kind: 'ignore'});
	});
});
