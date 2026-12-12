// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import {BatchBuilder, fetchMany, fetchOne} from '@app/api/database/CassandraQueryExecution';
import type {
	CreatorCodeByOwnerRow,
	CreatorCodeRow,
	CreatorCodeSaveRow,
	CreatorCommissionRow,
	CreatorPayoutMethodRow,
} from '@app/api/database/types/CreatorCodeTypes';
import {
	CreatorCodeSavesByUser,
	CreatorCodes,
	CreatorCodesByOwner,
	CreatorCommissions,
	CreatorCommissionsByOwner,
	CreatorPayoutMethodsByUser,
} from '@app/api/Tables';

const FETCH_CODE_QUERY = CreatorCodes.selectCql({where: CreatorCodes.where.eq('code'), limit: 1});
// The creator program is closed and small (approved creators only), so the
// admin listing scans the whole table instead of paging through an index.
const LIST_CODES_QUERY = CreatorCodes.selectCql({});
const FETCH_CODE_BY_OWNER_QUERY = CreatorCodesByOwner.selectCql({
	columns: ['code'],
	where: CreatorCodesByOwner.where.eq('owner_user_id'),
	limit: 1,
});
const FETCH_SAVED_CODE_QUERY = CreatorCodeSavesByUser.selectCql({
	where: CreatorCodeSavesByUser.where.eq('user_id'),
	limit: 1,
});
const FETCH_PAYOUT_METHOD_QUERY = CreatorPayoutMethodsByUser.selectCql({
	where: CreatorPayoutMethodsByUser.where.eq('user_id'),
	limit: 1,
});
const FETCH_COMMISSION_QUERY = CreatorCommissions.selectCql({
	where: CreatorCommissions.where.eq('order_id'),
	limit: 1,
});
const FETCH_COMMISSIONS_BY_OWNER_QUERY = CreatorCommissionsByOwner.selectCql({
	where: CreatorCommissionsByOwner.where.eq('owner_user_id'),
});

export class CreatorCodeRepository {
	async findCode(code: string): Promise<CreatorCodeRow | null> {
		return fetchOne<CreatorCodeRow>(FETCH_CODE_QUERY, {code});
	}

	async listCodes(): Promise<Array<CreatorCodeRow>> {
		return fetchMany<CreatorCodeRow>(LIST_CODES_QUERY, {});
	}

	async findCodeByOwner(ownerUserId: UserID): Promise<CreatorCodeRow | null> {
		const link = await fetchOne<Pick<CreatorCodeByOwnerRow, 'code'>>(FETCH_CODE_BY_OWNER_QUERY, {
			owner_user_id: ownerUserId,
		});
		return link ? this.findCode(link.code) : null;
	}

	async upsertCode(row: CreatorCodeRow): Promise<void> {
		const batch = new BatchBuilder();
		batch.addPrepared(CreatorCodes.insert(row));
		batch.addPrepared(CreatorCodesByOwner.upsertAll({owner_user_id: row.owner_user_id, code: row.code}));
		await batch.execute();
	}

	async findSavedCode(userId: UserID): Promise<CreatorCodeSaveRow | null> {
		return fetchOne<CreatorCodeSaveRow>(FETCH_SAVED_CODE_QUERY, {user_id: userId});
	}

	async upsertSavedCode(row: CreatorCodeSaveRow): Promise<void> {
		const batch = new BatchBuilder();
		batch.addPrepared(CreatorCodeSavesByUser.insert(row));
		await batch.execute();
	}

	async deleteSavedCode(userId: UserID): Promise<void> {
		const batch = new BatchBuilder();
		batch.addPrepared(
			CreatorCodeSavesByUser.delete({where: CreatorCodeSavesByUser.where.eq('user_id')}).bind({user_id: userId}),
		);
		await batch.execute();
	}

	async findPayoutMethod(userId: UserID): Promise<CreatorPayoutMethodRow | null> {
		return fetchOne<CreatorPayoutMethodRow>(FETCH_PAYOUT_METHOD_QUERY, {user_id: userId});
	}

	async upsertPayoutMethod(row: CreatorPayoutMethodRow): Promise<void> {
		const batch = new BatchBuilder();
		batch.addPrepared(CreatorPayoutMethodsByUser.insert(row));
		await batch.execute();
	}

	async findCommission(orderId: string): Promise<CreatorCommissionRow | null> {
		return fetchOne<CreatorCommissionRow>(FETCH_COMMISSION_QUERY, {order_id: orderId});
	}

	async listCommissionsByOwner(ownerUserId: UserID): Promise<Array<CreatorCommissionRow>> {
		return fetchMany<CreatorCommissionRow>(FETCH_COMMISSIONS_BY_OWNER_QUERY, {owner_user_id: ownerUserId});
	}

	/** Writes both the by-order row (idempotency key) and the by-owner listing row. */
	async upsertCommission(row: CreatorCommissionRow): Promise<void> {
		const batch = new BatchBuilder();
		batch.addPrepared(CreatorCommissions.insert(row));
		batch.addPrepared(CreatorCommissionsByOwner.insert(row));
		await batch.execute();
	}
}
