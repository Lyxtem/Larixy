// SPDX-License-Identifier: AGPL-3.0-or-later

import {describe, expect, it} from 'vitest';
import {
	commissionCents,
	decideCommission,
	isDiscountEligible,
	listCommissionPurchases,
	normalizeCreatorCode,
	normalizePaypalEmail,
	summarizeCommissions,
} from '../CreatorCodeLogic';

describe('creator code commission logic', () => {
	it('normalizes codes case-insensitively and rejects invalid ones', () => {
		expect(normalizeCreatorCode(' lyxtem ')).toBe('LYXTEM');
		expect(normalizeCreatorCode('ab')).toBeNull();
		expect(normalizeCreatorCode('bad code!')).toBeNull();
		expect(normalizeCreatorCode(null)).toBeNull();
	});

	it('pays 40% of the amount actually paid, after the 10% discount', () => {
		// Monthly $4.99 with 10% off is $4.49 paid; 40% of that is $1.80.
		expect(commissionCents(449, 40)).toBe(180);
		expect(commissionCents(499, 40)).toBe(200);
		expect(commissionCents(0, 40)).toBe(0);
	});

	it('never pays a creator for their own purchase', () => {
		const decision = decideCommission({
			active: true,
			ownerUserId: '1',
			buyerUserId: '1',
			amountCents: 499,
			percent: 40,
		});
		expect(decision.eligible).toBe(false);
		expect(decision.reason).toBe('self_purchase');
	});

	it('never pays on an inactive code', () => {
		const decision = decideCommission({
			active: false,
			ownerUserId: '1',
			buyerUserId: '2',
			amountCents: 499,
			percent: 40,
		});
		expect(decision.eligible).toBe(false);
	});

	it('discount is first purchase only, never on the promo or self-purchase', () => {
		expect(isDiscountEligible({plan: 'monthly', hasEverPurchased: false, ownerUserId: '1', buyerUserId: '2'})).toBe(
			true,
		);
		expect(isDiscountEligible({plan: 'promo', hasEverPurchased: false, ownerUserId: '1', buyerUserId: '2'})).toBe(
			false,
		);
		expect(isDiscountEligible({plan: 'monthly', hasEverPurchased: true, ownerUserId: '1', buyerUserId: '2'})).toBe(
			false,
		);
		expect(isDiscountEligible({plan: 'monthly', hasEverPurchased: false, ownerUserId: '1', buyerUserId: '1'})).toBe(
			false,
		);
	});

	it('summarizes balances and payout eligibility at $20', () => {
		const summary = summarizeCommissions([
			{status: 'pending', commission_cents: 2000},
			{status: 'paid', commission_cents: 500},
			{status: 'reversed', commission_cents: 999},
		]);
		expect(summary.pending_cents).toBe(2000);
		expect(summary.total_cents).toBe(2500);
		expect(summary.available_cents).toBe(2000);
		expect(summary.processing_cents).toBe(0);
		expect(summary.next_available_at).toBeNull();
		expect(summary.attributed_purchases).toBe(2);
		expect(summary.payout_eligible).toBe(true);
	});

	it('only counts sales at least 20 days old as available, minus what was paid', () => {
		const now = new Date('2026-12-31T00:00:00.000Z');
		const summary = summarizeCommissions(
			[
				{status: 'paid', commission_cents: 500, created_at: new Date('2026-11-01T00:00:00.000Z')},
				{status: 'pending', commission_cents: 2000, created_at: new Date('2026-12-11T00:00:00.000Z')},
				{status: 'pending', commission_cents: 700, created_at: new Date('2026-12-20T00:00:00.000Z')},
			],
			now,
		);
		// The 2026-12-11 sale is exactly 20 days old at `now`, so it is available.
		expect(summary.available_cents).toBe(2000);
		expect(summary.processing_cents).toBe(700);
		expect(summary.next_available_at).toBe('2027-01-09T00:00:00.000Z');
		expect(summary.payout_eligible).toBe(true);
	});

	it('keeps payout ineligible while the $20 is still processing', () => {
		const now = new Date('2026-12-31T00:00:00.000Z');
		const summary = summarizeCommissions(
			[{status: 'pending', commission_cents: 2500, created_at: new Date('2026-12-25T00:00:00.000Z')}],
			now,
		);
		expect(summary.available_cents).toBe(0);
		expect(summary.processing_cents).toBe(2500);
		expect(summary.payout_eligible).toBe(false);
	});

	it('does not go negative when a payout happened before commissions matured', () => {
		const now = new Date('2026-12-31T00:00:00.000Z');
		const summary = summarizeCommissions(
			[
				{status: 'pending', commission_cents: 2000, created_at: new Date('2026-12-20T00:00:00.000Z')},
				{status: 'paid', commission_cents: 500, created_at: new Date('2026-12-21T00:00:00.000Z')},
			],
			now,
		);
		expect(summary.available_cents).toBe(0);
		expect(summary.processing_cents).toBe(2000);
	});

	it('normalizes the PayPal payout email and rejects non-emails', () => {
		expect(normalizePaypalEmail('  Creator@Example.COM ')).toBe('creator@example.com');
		expect(normalizePaypalEmail('not-an-email')).toBeNull();
		expect(normalizePaypalEmail('')).toBeNull();
		expect(normalizePaypalEmail(null)).toBeNull();
	});
});

describe('creator commission recording idempotency', () => {
	it('records one commission per Polar order even when redelivered', async () => {
		const {CreatorCodeService} = await import('../CreatorCodeService');
		const {createUserID} = await import('@app/api/BrandedTypes');
		const commissions = new Map<string, unknown>();
		const codeRow = {
			code: 'STREAMER',
			owner_user_id: createUserID(BigInt(1)),
			commission_percent: 40,
			active: true,
			polar_discount_id: null,
			created_at: new Date(),
			updated_at: new Date(),
		};
		const fakeRepository = {
			findCode: async () => codeRow,
			findCommission: async (orderId: string) => commissions.get(orderId) ?? null,
			upsertCommission: async (row: {order_id: string}) => {
				commissions.set(row.order_id, row);
			},
		};
		const service = new CreatorCodeService(fakeRepository as never);
		const params = {
			orderId: 'order_1',
			rawCode: 'streamer',
			buyerUserId: createUserID(BigInt(2)),
			amountCents: 449,
			currency: 'usd',
		};
		const first = await service.recordCommissionForPaidOrder(params);
		const second = await service.recordCommissionForPaidOrder(params);
		expect(first?.commission_cents).toBe(180);
		expect(second?.order_id).toBe('order_1');
		expect(commissions.size).toBe(1);
	});
	it('pages attributed purchases newest first with status and withdrawable date', () => {
		const now = new Date('2026-12-12T00:00:00.000Z');
		const rows = [
			{status: 'paid', commission_cents: 100, created_at: new Date('2026-11-01T00:00:00.000Z')},
			{status: 'pending', commission_cents: 200, created_at: new Date('2026-11-20T00:00:00.000Z')},
			{status: 'pending', commission_cents: 300, created_at: new Date('2026-12-10T00:00:00.000Z')},
			{status: 'reversed', commission_cents: 999, created_at: new Date('2026-12-11T00:00:00.000Z')},
		];
		const firstPage = listCommissionPurchases(rows, 1, 2, now);
		expect(firstPage.total).toBe(3);
		expect(firstPage.total_pages).toBe(2);
		expect(firstPage.purchases).toEqual([
			{
				purchased_at: '2026-12-10T00:00:00.000Z',
				commission_cents: 300,
				status: 'processing',
				available_at: '2026-12-30T00:00:00.000Z',
			},
			{
				purchased_at: '2026-11-20T00:00:00.000Z',
				commission_cents: 200,
				status: 'available',
				available_at: '2026-12-10T00:00:00.000Z',
			},
		]);
		const secondPage = listCommissionPurchases(rows, 2, 2, now);
		expect(secondPage.purchases).toEqual([
			{
				purchased_at: '2026-11-01T00:00:00.000Z',
				commission_cents: 100,
				status: 'paid',
				available_at: '2026-11-21T00:00:00.000Z',
			},
		]);
		expect(listCommissionPurchases(rows, 99, 2, now).page).toBe(2);
	});
});
