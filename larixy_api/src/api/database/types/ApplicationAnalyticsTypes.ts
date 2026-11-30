// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ApplicationID} from '@app/api/BrandedTypes';

export interface ApplicationGuildCountSnapshotRow {
	application_id: ApplicationID;
	snapshot_day: Date;
	guild_count: number;
	user_count: number;
}

export const APPLICATION_GUILD_COUNT_SNAPSHOT_COLUMNS = [
	'application_id',
	'snapshot_day',
	'guild_count',
	'user_count',
] as const satisfies ReadonlyArray<keyof ApplicationGuildCountSnapshotRow>;
