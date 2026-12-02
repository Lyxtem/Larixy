// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import {BatchBuilder, fetchMany, fetchOne} from '@app/api/database/CassandraQueryExecution';
import type {
	UserVerificationApplicationByStatusRow,
	UserVerificationApplicationRow,
} from '@app/api/database/types/UserVerificationApplicationTypes';
import {UserVerificationApplications, UserVerificationApplicationsByStatus} from '@app/api/Tables';

const FETCH_VERIFICATION_APPLICATION_BY_USER_ID = UserVerificationApplications.selectCql({
	where: UserVerificationApplications.where.eq('user_id'),
	limit: 1,
});
const FETCH_VERIFICATION_APPLICATIONS_BY_STATUS = UserVerificationApplicationsByStatus.selectCql({
	where: UserVerificationApplicationsByStatus.where.eq('status'),
});

function insertApplication(batch: BatchBuilder, row: UserVerificationApplicationRow): void {
	batch.addPrepared(
		UserVerificationApplications.insert({
			user_id: row.user_id,
			status: row.status,
			entity_type: row.entity_type,
			entity_name: row.entity_name,
			about: row.about,
			audience: row.audience,
			website: row.website,
			social_links: row.social_links,
			applied_at: row.applied_at,
			reviewed_at: row.reviewed_at,
			reviewed_by: row.reviewed_by,
			review_reason: row.review_reason,
		}),
	);
	batch.addPrepared(
		UserVerificationApplicationsByStatus.insert({
			status: row.status,
			applied_at: row.applied_at,
			user_id: row.user_id,
		}),
	);
}

export class UserVerificationApplicationRepository {
	async findByUserId(userId: UserID): Promise<UserVerificationApplicationRow | null> {
		const row = await fetchOne<UserVerificationApplicationRow>(FETCH_VERIFICATION_APPLICATION_BY_USER_ID, {
			user_id: userId,
		});
		if (row) {
			row.social_links ??= [];
		}
		return row;
	}

	async listByStatus(status: string): Promise<Array<UserVerificationApplicationByStatusRow>> {
		return fetchMany<UserVerificationApplicationByStatusRow>(FETCH_VERIFICATION_APPLICATIONS_BY_STATUS, {
			status,
		});
	}

	async listFullByStatus(status: string): Promise<Array<UserVerificationApplicationRow>> {
		const indexRows = await this.listByStatus(status);
		const fullRows = await Promise.all(indexRows.map((indexRow) => this.findByUserId(indexRow.user_id)));
		return fullRows.filter((row): row is UserVerificationApplicationRow => row !== null);
	}

	async upsert(row: UserVerificationApplicationRow): Promise<void> {
		const batch = new BatchBuilder();
		insertApplication(batch, row);
		await batch.execute();
	}

	async deleteByUserId(userId: UserID, status: string, appliedAt: Date): Promise<void> {
		const batch = new BatchBuilder();
		batch.addPrepared(UserVerificationApplications.deleteByPk({user_id: userId}));
		batch.addPrepared(
			UserVerificationApplicationsByStatus.deleteByPk({
				status,
				applied_at: appliedAt,
				user_id: userId,
			}),
		);
		await batch.execute();
	}

	async updateStatus(
		userId: UserID,
		oldStatus: string,
		oldAppliedAt: Date,
		updatedRow: UserVerificationApplicationRow,
	): Promise<void> {
		const batch = new BatchBuilder();
		const sameEntry = oldStatus === updatedRow.status && oldAppliedAt.getTime() === updatedRow.applied_at.getTime();
		if (!sameEntry) {
			batch.addPrepared(
				UserVerificationApplicationsByStatus.deleteByPk({
					status: oldStatus,
					applied_at: oldAppliedAt,
					user_id: userId,
				}),
			);
		}
		insertApplication(batch, updatedRow);
		await batch.execute();
	}
}
