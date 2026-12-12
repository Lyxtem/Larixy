// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import type {CreatorCodeRow, CreatorCommissionRow} from '@app/api/database/types/CreatorCodeTypes';
import {Logger} from '@app/api/Logger';
import {
	type CommissionSummary,
	DEFAULT_CREATOR_COMMISSION_PERCENT,
	decideCommission,
	listCommissionPurchases,
	normalizeCreatorCode,
	normalizePaypalEmail,
	summarizeCommissions,
} from './CreatorCodeLogic';
import type {CreatorCodeRepository} from './CreatorCodeRepository';

export interface CreatorPayoutMethod {
	method: 'paypal';
	paypal_email: string;
}

export interface CreatorCodeSummary {
	code: string;
	active: boolean;
	commission_percent: number;
	summary: CommissionSummary;
	payout_method: CreatorPayoutMethod | null;
}

export interface AdminCreatorCodeSummary extends CreatorCodeSummary {
	owner_user_id: string;
}

export class CreatorCodeService {
	constructor(private readonly repository: CreatorCodeRepository) {}

	/** Returns the active code row for a raw user-typed code, or null. */
	async resolveActiveCode(raw: string | null | undefined): Promise<CreatorCodeRow | null> {
		const code = normalizeCreatorCode(raw);
		if (!code) {
			return null;
		}
		const row = await this.repository.findCode(code);
		return row?.active ? row : null;
	}

	/**
	 * Tells a buyer whether a typed code can attribute their purchase.
	 * Own codes report own_code so the UI can explain instead of a
	 * generic invalid message; inactive and unknown codes are invalid.
	 */
	async validateCode(
		raw: string | null | undefined,
		buyerUserId: UserID,
	): Promise<{valid: boolean; own_code: boolean}> {
		const row = await this.resolveActiveCode(raw);
		if (!row) {
			return {valid: false, own_code: false};
		}
		const ownCode = row.owner_user_id.toString() === buyerUserId.toString();
		return {valid: !ownCode, own_code: ownCode};
	}

	/** The creator code this buyer saved on their account, if any. */
	async savedCodeForUser(userId: UserID): Promise<string | null> {
		const row = await this.repository.findSavedCode(userId);
		return row?.code ?? null;
	}

	/**
	 * Remembers a buyer-typed code on the account so it survives leaving
	 * the purchase screen, reloading and switching devices. An empty or
	 * malformed code clears the save. Existence is not checked here: the
	 * validate endpoint reports that, and a code deactivated later simply
	 * stops attributing at checkout.
	 */
	async saveCodeForUser(userId: UserID, raw: string | null | undefined): Promise<string | null> {
		const code = normalizeCreatorCode(raw);
		if (!code) {
			await this.repository.deleteSavedCode(userId);
			return null;
		}
		await this.repository.upsertSavedCode({user_id: userId, code, updated_at: new Date()});
		return code;
	}

	async summaryForOwner(ownerUserId: UserID): Promise<CreatorCodeSummary | null> {
		const row = await this.repository.findCodeByOwner(ownerUserId);
		if (!row) {
			return null;
		}
		const commissions = await this.repository.listCommissionsByOwner(ownerUserId);
		return {
			code: row.code,
			active: row.active,
			commission_percent: row.commission_percent,
			summary: summarizeCommissions(commissions.filter((commission) => commission.code === row.code)),
			payout_method: await this.payoutMethodForUser(ownerUserId),
		};
	}

	/** One page of the creator's attributed purchases, newest first. */
	async purchasesForOwner(ownerUserId: UserID, page: number, limit: number) {
		const row = await this.repository.findCodeByOwner(ownerUserId);
		if (!row) {
			return listCommissionPurchases([], page, limit);
		}
		const commissions = await this.repository.listCommissionsByOwner(ownerUserId);
		return listCommissionPurchases(
			commissions.filter((commission) => commission.code === row.code),
			page,
			limit,
		);
	}

	/** The payout destination saved on the account, if any. */
	async payoutMethodForUser(userId: UserID): Promise<CreatorPayoutMethod | null> {
		const row = await this.repository.findPayoutMethod(userId);
		if (!row || row.method !== 'paypal' || !row.paypal_email) {
			return null;
		}
		return {method: 'paypal', paypal_email: row.paypal_email};
	}

	/**
	 * Saves where the creator wants manual payouts sent. PayPal only for
	 * now; returns null when the email does not look like one, so the
	 * controller can answer with a validation error instead of saving it.
	 */
	async savePayoutMethod(userId: UserID, rawEmail: string | null | undefined): Promise<CreatorPayoutMethod | null> {
		const paypalEmail = normalizePaypalEmail(rawEmail);
		if (!paypalEmail) {
			return null;
		}
		await this.repository.upsertPayoutMethod({
			user_id: userId,
			method: 'paypal',
			paypal_email: paypalEmail,
			updated_at: new Date(),
		});
		return {method: 'paypal', paypal_email: paypalEmail};
	}

	/** Every code with its commission summary, for the admin panel listing. */
	async listAllForAdmin(): Promise<Array<AdminCreatorCodeSummary>> {
		const rows = await this.repository.listCodes();
		const summaries: Array<AdminCreatorCodeSummary> = [];
		for (const row of rows) {
			const commissions = await this.repository.listCommissionsByOwner(row.owner_user_id);
			summaries.push({
				code: row.code,
				owner_user_id: row.owner_user_id.toString(),
				active: row.active,
				commission_percent: row.commission_percent,
				summary: summarizeCommissions(commissions.filter((commission) => commission.code === row.code)),
				payout_method: await this.payoutMethodForUser(row.owner_user_id),
			});
		}
		return summaries.sort((a, b) => a.code.localeCompare(b.code));
	}

	async createCode(params: {code: string; ownerUserId: UserID; commissionPercent?: number}): Promise<CreatorCodeRow> {
		const code = normalizeCreatorCode(params.code);
		if (!code) {
			throw new Error('Creator code must be 3 to 32 alphanumeric characters');
		}
		const now = new Date();
		const existing = await this.repository.findCode(code);
		const row: CreatorCodeRow = {
			code,
			owner_user_id: params.ownerUserId,
			commission_percent:
				params.commissionPercent ?? existing?.commission_percent ?? DEFAULT_CREATOR_COMMISSION_PERCENT,
			active: true,
			polar_discount_id: existing?.polar_discount_id ?? null,
			created_at: existing?.created_at ?? now,
			updated_at: now,
		};
		await this.repository.upsertCode(row);
		return row;
	}

	async setCodeActive(code: string, active: boolean): Promise<CreatorCodeRow | null> {
		const normalized = normalizeCreatorCode(code);
		const row = normalized ? await this.repository.findCode(normalized) : null;
		if (!row) {
			return null;
		}
		const next = {...row, active, updated_at: new Date()};
		await this.repository.upsertCode(next);
		return next;
	}

	async rememberPolarDiscountId(row: CreatorCodeRow, discountId: string): Promise<void> {
		await this.repository.upsertCode({...row, polar_discount_id: discountId, updated_at: new Date()});
	}

	/**
	 * Records the commission for a paid Polar order carrying a creator
	 * code in its metadata. Idempotent by order id; self-purchases and
	 * inactive codes earn nothing. Amount is what the buyer actually
	 * paid, already net of the 10% first-purchase discount.
	 */
	async recordCommissionForPaidOrder(params: {
		orderId: string;
		rawCode: string | null;
		buyerUserId: UserID;
		amountCents: number;
		currency: string;
	}): Promise<CreatorCommissionRow | null> {
		const codeRow = await this.resolveActiveCode(params.rawCode);
		if (!codeRow) {
			return null;
		}
		const decision = decideCommission({
			active: codeRow.active,
			ownerUserId: codeRow.owner_user_id.toString(),
			buyerUserId: params.buyerUserId.toString(),
			amountCents: params.amountCents,
			percent: codeRow.commission_percent,
		});
		if (!decision.eligible) {
			Logger.info(
				{orderId: params.orderId, code: codeRow.code, reason: decision.reason},
				'Creator commission not recorded',
			);
			return null;
		}
		const existing = await this.repository.findCommission(params.orderId);
		if (existing) {
			return existing;
		}
		const row: CreatorCommissionRow = {
			order_id: params.orderId,
			code: codeRow.code,
			owner_user_id: codeRow.owner_user_id,
			buyer_user_id: params.buyerUserId,
			amount_cents: params.amountCents,
			commission_cents: decision.commission_cents,
			currency: params.currency,
			status: 'pending',
			created_at: new Date(),
			paid_at: null,
		};
		await this.repository.upsertCommission(row);
		Logger.info(
			{orderId: params.orderId, code: row.code, commissionCents: row.commission_cents},
			'Creator commission recorded',
		);
		return row;
	}

	/** Marks a commission reversed after a refund. Paid commissions stay paid and are logged. */
	async reverseCommissionForOrder(orderId: string): Promise<void> {
		const existing = await this.repository.findCommission(orderId);
		if (!existing || existing.status === 'reversed') {
			return;
		}
		if (existing.status === 'paid') {
			Logger.warn({orderId, code: existing.code}, 'Refund for an already paid creator commission');
			return;
		}
		await this.repository.upsertCommission({...existing, status: 'reversed'});
	}

	/** Marks every pending commission of a code as paid (manual payout, admin only). */
	async markPendingPaid(code: string): Promise<number> {
		const normalized = normalizeCreatorCode(code);
		const row = normalized ? await this.repository.findCode(normalized) : null;
		if (!row) {
			return 0;
		}
		const commissions = await this.repository.listCommissionsByOwner(row.owner_user_id);
		let marked = 0;
		for (const commission of commissions) {
			if (commission.code === row.code && commission.status === 'pending') {
				await this.repository.upsertCommission({...commission, status: 'paid', paid_at: new Date()});
				marked += 1;
			}
		}
		return marked;
	}
}
