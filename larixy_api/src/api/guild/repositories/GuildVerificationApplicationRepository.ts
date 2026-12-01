// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID} from '@app/api/BrandedTypes';
import {BatchBuilder, fetchMany, fetchOne} from '@app/api/database/CassandraQueryExecution';
import type {
	GuildVerificationApplicationByStatusRow,
	GuildVerificationApplicationRow,
} from '@app/api/database/types/GuildVerificationApplicationTypes';
import {GuildVerificationApplications, GuildVerificationApplicationsByStatus} from '@app/api/Tables';

const FETCH_VERIFICATION_APPLICATION_BY_GUILD_ID = GuildVerificationApplications.selectCql({
	where: GuildVerificationApplications.where.eq('guild_id'),
	limit: 1,
});
const FETCH_VERIFICATION_APPLICATIONS_BY_STATUS = GuildVerificationApplicationsByStatus.selectCql({
	where: GuildVerificationApplicationsByStatus.where.eq('status'),
});

function insertApplication(batch: BatchBuilder, row: GuildVerificationApplicationRow): void {
	batch.addPrepared(
		GuildVerificationApplications.insert({
			guild_id: row.guild_id,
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
		GuildVerificationApplicationsByStatus.insert({
			status: row.status,
			applied_at: row.applied_at,
			guild_id: row.guild_id,
		}),
	);
}

export class GuildVerificationApplicationRepository {
	async findByGuildId(guildId: GuildID): Promise<GuildVerificationApplicationRow | null> {
		const row = await fetchOne<GuildVerificationApplicationRow>(FETCH_VERIFICATION_APPLICATION_BY_GUILD_ID, {
			guild_id: guildId,
		});
		if (row) {
			row.social_links ??= [];
		}
		return row;
	}

	async listByStatus(status: string): Promise<Array<GuildVerificationApplicationByStatusRow>> {
		return fetchMany<GuildVerificationApplicationByStatusRow>(FETCH_VERIFICATION_APPLICATIONS_BY_STATUS, {
			status,
		});
	}

	async listFullByStatus(status: string): Promise<Array<GuildVerificationApplicationRow>> {
		const indexRows = await this.listByStatus(status);
		const fullRows = await Promise.all(indexRows.map((indexRow) => this.findByGuildId(indexRow.guild_id)));
		return fullRows.filter((row): row is GuildVerificationApplicationRow => row !== null);
	}

	async upsert(row: GuildVerificationApplicationRow): Promise<void> {
		const batch = new BatchBuilder();
		insertApplication(batch, row);
		await batch.execute();
	}

	async deleteByGuildId(guildId: GuildID, status: string, appliedAt: Date): Promise<void> {
		const batch = new BatchBuilder();
		batch.addPrepared(GuildVerificationApplications.deleteByPk({guild_id: guildId}));
		batch.addPrepared(
			GuildVerificationApplicationsByStatus.deleteByPk({
				status,
				applied_at: appliedAt,
				guild_id: guildId,
			}),
		);
		await batch.execute();
	}

	async updateStatus(
		guildId: GuildID,
		oldStatus: string,
		oldAppliedAt: Date,
		updatedRow: GuildVerificationApplicationRow,
	): Promise<void> {
		const batch = new BatchBuilder();
		const sameEntry = oldStatus === updatedRow.status && oldAppliedAt.getTime() === updatedRow.applied_at.getTime();
		if (!sameEntry) {
			batch.addPrepared(
				GuildVerificationApplicationsByStatus.deleteByPk({
					status: oldStatus,
					applied_at: oldAppliedAt,
					guild_id: guildId,
				}),
			);
		}
		insertApplication(batch, updatedRow);
		await batch.execute();
	}
}
