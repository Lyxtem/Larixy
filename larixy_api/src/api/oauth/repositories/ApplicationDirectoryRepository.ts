// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ApplicationID} from '@app/api/BrandedTypes';
import {BatchBuilder, fetchMany, fetchOne} from '@app/api/database/CassandraQueryExecution';
import type {
	ApplicationDirectoryListingByStatusRow,
	ApplicationDirectoryListingRow,
} from '@app/api/database/types/ApplicationDirectoryTypes';
import {ApplicationDirectoryListings, ApplicationDirectoryListingsByStatus} from '@app/api/Tables';

const FETCH_LISTING_BY_APPLICATION_ID = ApplicationDirectoryListings.selectCql({
	where: ApplicationDirectoryListings.where.eq('application_id'),
});
const FETCH_LISTINGS_BY_STATUS = ApplicationDirectoryListingsByStatus.selectCql({
	where: ApplicationDirectoryListingsByStatus.where.eq('status'),
});

function insertListing(batch: BatchBuilder, row: ApplicationDirectoryListingRow): void {
	batch.addPrepared(
		ApplicationDirectoryListings.insert({
			application_id: row.application_id,
			status: row.status,
			submitted_at: row.submitted_at,
			reviewed_at: row.reviewed_at,
			reviewed_by: row.reviewed_by,
			review_reason: row.review_reason,
		}),
	);
	if (row.submitted_at !== null) {
		batch.addPrepared(
			ApplicationDirectoryListingsByStatus.insert({
				status: row.status,
				submitted_at: row.submitted_at,
				application_id: row.application_id,
			}),
		);
	}
}

export class ApplicationDirectoryRepository {
	async getListing(applicationId: ApplicationID): Promise<ApplicationDirectoryListingRow | null> {
		return fetchOne<ApplicationDirectoryListingRow>(FETCH_LISTING_BY_APPLICATION_ID, {
			application_id: applicationId,
		});
	}

	async listByStatus(status: string): Promise<Array<ApplicationDirectoryListingByStatusRow>> {
		return fetchMany<ApplicationDirectoryListingByStatusRow>(FETCH_LISTINGS_BY_STATUS, {status});
	}

	async listFullByStatus(status: string): Promise<Array<ApplicationDirectoryListingRow>> {
		const indexRows = await this.listByStatus(status);
		const fullRows = await Promise.all(indexRows.map((indexRow) => this.getListing(indexRow.application_id)));
		return fullRows.filter((row): row is ApplicationDirectoryListingRow => row !== null);
	}

	async upsertListing(row: ApplicationDirectoryListingRow): Promise<void> {
		const batch = new BatchBuilder();
		insertListing(batch, row);
		await batch.execute();
	}

	async updateStatus(
		applicationId: ApplicationID,
		oldStatus: string,
		oldSubmittedAt: Date | null,
		updatedRow: ApplicationDirectoryListingRow,
	): Promise<void> {
		const batch = new BatchBuilder();
		const sameEntry =
			oldSubmittedAt !== null &&
			oldStatus === updatedRow.status &&
			updatedRow.submitted_at !== null &&
			oldSubmittedAt.getTime() === updatedRow.submitted_at.getTime();
		if (oldSubmittedAt !== null && !sameEntry) {
			batch.addPrepared(
				ApplicationDirectoryListingsByStatus.deleteByPk({
					status: oldStatus,
					submitted_at: oldSubmittedAt,
					application_id: applicationId,
				}),
			);
		}
		insertListing(batch, updatedRow);
		await batch.execute();
	}
}
