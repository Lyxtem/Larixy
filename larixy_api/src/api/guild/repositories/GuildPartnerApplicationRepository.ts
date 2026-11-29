// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID} from '@app/api/BrandedTypes';
import {BatchBuilder, fetchMany, fetchOne} from '@app/api/database/CassandraQueryExecution';
import type {
	GuildPartnerApplicationByStatusRow,
	GuildPartnerApplicationRow,
} from '@app/api/database/types/GuildPartnerApplicationTypes';
import {GuildPartnerApplications, GuildPartnerApplicationsByStatus} from '@app/api/Tables';

const FETCH_PARTNER_APPLICATION_BY_GUILD_ID = GuildPartnerApplications.selectCql({
	where: GuildPartnerApplications.where.eq('guild_id'),
	limit: 1,
});
const FETCH_PARTNER_APPLICATIONS_BY_STATUS = GuildPartnerApplicationsByStatus.selectCql({
	where: GuildPartnerApplicationsByStatus.where.eq('status'),
});

function insertApplication(batch: BatchBuilder, row: GuildPartnerApplicationRow): void {
	batch.addPrepared(
		GuildPartnerApplications.insert({
			guild_id: row.guild_id,
			status: row.status,
			community_type: row.community_type,
			about: row.about,
			website: row.website,
			social_links: row.social_links,
			why_partner: row.why_partner,
			metrics_snapshot: row.metrics_snapshot,
			applied_at: row.applied_at,
			reviewed_at: row.reviewed_at,
			reviewed_by: row.reviewed_by,
			review_reason: row.review_reason,
		}),
	);
	batch.addPrepared(
		GuildPartnerApplicationsByStatus.insert({
			status: row.status,
			applied_at: row.applied_at,
			guild_id: row.guild_id,
		}),
	);
}

export class GuildPartnerApplicationRepository {
	async findByGuildId(guildId: GuildID): Promise<GuildPartnerApplicationRow | null> {
		const row = await fetchOne<GuildPartnerApplicationRow>(FETCH_PARTNER_APPLICATION_BY_GUILD_ID, {
			guild_id: guildId,
		});
		if (row) {
			row.social_links ??= [];
		}
		return row;
	}

	async listByStatus(status: string): Promise<Array<GuildPartnerApplicationByStatusRow>> {
		return fetchMany<GuildPartnerApplicationByStatusRow>(FETCH_PARTNER_APPLICATIONS_BY_STATUS, {
			status,
		});
	}

	async listFullByStatus(status: string): Promise<Array<GuildPartnerApplicationRow>> {
		const indexRows = await this.listByStatus(status);
		const fullRows = await Promise.all(indexRows.map((indexRow) => this.findByGuildId(indexRow.guild_id)));
		return fullRows.filter((row): row is GuildPartnerApplicationRow => row !== null);
	}

	async upsert(row: GuildPartnerApplicationRow): Promise<void> {
		const batch = new BatchBuilder();
		insertApplication(batch, row);
		await batch.execute();
	}

	async deleteByGuildId(guildId: GuildID, status: string, appliedAt: Date): Promise<void> {
		const batch = new BatchBuilder();
		batch.addPrepared(GuildPartnerApplications.deleteByPk({guild_id: guildId}));
		batch.addPrepared(
			GuildPartnerApplicationsByStatus.deleteByPk({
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
		updatedRow: GuildPartnerApplicationRow,
	): Promise<void> {
		const batch = new BatchBuilder();
		const sameEntry = oldStatus === updatedRow.status && oldAppliedAt.getTime() === updatedRow.applied_at.getTime();
		if (!sameEntry) {
			batch.addPrepared(
				GuildPartnerApplicationsByStatus.deleteByPk({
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
