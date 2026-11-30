// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ApplicationID} from '@app/api/BrandedTypes';
import {BatchBuilder, fetchMany} from '@app/api/database/CassandraQueryExecution';
import type {ApplicationGuildCountSnapshotRow} from '@app/api/database/types/ApplicationAnalyticsTypes';
import {ApplicationGuildCountSnapshots} from '@app/api/Tables';

const FETCH_SNAPSHOTS_BY_APPLICATION = ApplicationGuildCountSnapshots.selectCql({
	where: ApplicationGuildCountSnapshots.where.eq('application_id'),
});

export class ApplicationAnalyticsRepository {
	async upsertSnapshot(row: ApplicationGuildCountSnapshotRow): Promise<void> {
		const batch = new BatchBuilder();
		batch.addPrepared(
			ApplicationGuildCountSnapshots.insert({
				application_id: row.application_id,
				snapshot_day: row.snapshot_day,
				guild_count: row.guild_count,
				user_count: row.user_count,
			}),
		);
		await batch.execute();
	}

	async listSnapshots(applicationId: ApplicationID): Promise<Array<ApplicationGuildCountSnapshotRow>> {
		const rows = await fetchMany<ApplicationGuildCountSnapshotRow>(FETCH_SNAPSHOTS_BY_APPLICATION, {
			application_id: applicationId,
		});
		return rows.sort((a, b) => a.snapshot_day.getTime() - b.snapshot_day.getTime());
	}
}
