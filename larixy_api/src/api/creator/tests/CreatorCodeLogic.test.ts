// SPDX-License-Identifier: AGPL-3.0-or-later

import {describe, expect, it} from 'vitest';
import {
	commissionCents,
	decideCommission,
	isDiscountEligible,
	normalizeCreatorCode,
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
		expect(
			isDiscountEligible({plan: 'monthly', hasEverPurchased: false, ownerUserId: '1', buyerUserId: '2'}),
		).toBe(true);
		expect(
			isDiscountEligible({plan: 'promo', hasEverPurchased: false, ownerUserId: '1', buyerUserId: '2'}),
		).toBe(false);
		expect(
			isDiscountEligible({plan: 'monthly', hasEverPurchased: true, ownerUserId: '1', buyerUserId: '2'}),
		).toBe(false);
		expect(
			isDiscountEligible({plan: 'monthly', hasEverPurchased: false, ownerUserId: '1', buyerUserId: '1'}),
		).toBe(false);
	});

	it('summarizes balances and payout eligibility at $20', () => {
		const summary = summarizeCommissions([
			{status: 'pending', commission_cents: 2000},
			{status: 'paid', commission_cents: 500},
			{status: 'reversed', commission_cents: 999},
		]);
		expect(summary.pending_cents).toBe(2000);
		expect(summary.total_cents).toBe(2500);
		expect(summary.attributed_purchases).toBe(2);
		expect(summary.payout_eligible).toBe(true);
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
});
