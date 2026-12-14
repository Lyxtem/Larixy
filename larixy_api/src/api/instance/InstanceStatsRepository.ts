// SPDX-License-Identifier: AGPL-3.0-or-later

import {BatchBuilder, fetchMany, fetchOne} from '@app/api/database/CassandraQueryExecution';
import type {InstanceStatsSnapshotRow} from '@app/api/database/types/InstanceStatsTypes';
import type {InstanceStatsSnapshot} from '@app/api/instance/InstanceStatsCounting';
import {InstanceStatsSnapshots} from '@app/api/Tables';

const SCOPE = 'instance';

const FETCH_ALL_SNAPSHOTS = InstanceStatsSnapshots.selectCql({
	where: InstanceStatsSnapshots.where.eq('scope'),
	orderBy: {col: 'snapshot_at', direction: 'ASC'},
});

const FETCH_LATEST_SNAPSHOT = InstanceStatsSnapshots.selectCql({
	where: InstanceStatsSnapshots.where.eq('scope'),
	orderBy: {col: 'snapshot_at', direction: 'DESC'},
	limit: 1,
});

function toSnapshot(row: InstanceStatsSnapshotRow): InstanceStatsSnapshot {
	return {
		snapshotAt: row.snapshot_at instanceof Date ? row.snapshot_at : new Date(row.snapshot_at),
		users: row.users,
		guilds: row.guilds,
		reconstructed: row.reconstructed ?? false,
	};
}

export class InstanceStatsRepository {
	async upsertSnapshot(snapshot: InstanceStatsSnapshot): Promise<void> {
		await this.upsertSnapshots([snapshot]);
	}

	async upsertSnapshots(snapshots: ReadonlyArray<InstanceStatsSnapshot>): Promise<void> {
		if (snapshots.length === 0) {
			return;
		}
		for (let offset = 0; offset < snapshots.length; offset += 100) {
			const batch = new BatchBuilder();
			for (const snapshot of snapshots.slice(offset, offset + 100)) {
				batch.addPrepared(
					InstanceStatsSnapshots.insert({
						scope: SCOPE,
						snapshot_at: snapshot.snapshotAt,
						users: snapshot.users,
						guilds: snapshot.guilds,
						reconstructed: snapshot.reconstructed,
					}),
				);
			}
			await batch.execute();
		}
	}

	async listSnapshots(): Promise<Array<InstanceStatsSnapshot>> {
		const rows = await fetchMany<InstanceStatsSnapshotRow>(FETCH_ALL_SNAPSHOTS, {scope: SCOPE});
		return rows.map(toSnapshot).sort((a, b) => a.snapshotAt.getTime() - b.snapshotAt.getTime());
	}

	async latestSnapshot(): Promise<InstanceStatsSnapshot | null> {
		const row = await fetchOne<InstanceStatsSnapshotRow>(FETCH_LATEST_SNAPSHOT, {scope: SCOPE});
		return row === null ? null : toSnapshot(row);
	}
}
