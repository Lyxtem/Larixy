// SPDX-License-Identifier: AGPL-3.0-or-later

export interface InstanceStatsSnapshotRow {
	scope: string;
	snapshot_at: Date;
	users: number;
	guilds: number;
	reconstructed: boolean;
}

export const INSTANCE_STATS_SNAPSHOT_COLUMNS = [
	'scope',
	'snapshot_at',
	'users',
	'guilds',
	'reconstructed',
] as const satisfies ReadonlyArray<keyof InstanceStatsSnapshotRow>;
