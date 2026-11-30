// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ApplicationID, UserID} from '@app/api/BrandedTypes';

export interface ApplicationDirectoryListingRow {
	application_id: ApplicationID;
	status: string;
	submitted_at: Date | null;
	reviewed_at: Date | null;
	reviewed_by: UserID | null;
	review_reason: string | null;
}

export const APPLICATION_DIRECTORY_LISTING_COLUMNS = [
	'application_id',
	'status',
	'submitted_at',
	'reviewed_at',
	'reviewed_by',
	'review_reason',
] as const satisfies ReadonlyArray<keyof ApplicationDirectoryListingRow>;

export interface ApplicationDirectoryListingByStatusRow {
	status: string;
	submitted_at: Date;
	application_id: ApplicationID;
}

export const APPLICATION_DIRECTORY_LISTING_BY_STATUS_COLUMNS = [
	'status',
	'submitted_at',
	'application_id',
] as const satisfies ReadonlyArray<keyof ApplicationDirectoryListingByStatusRow>;
