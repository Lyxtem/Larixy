// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ApplicationID, UserID} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import type {ApplicationDirectoryListingRow} from '@app/api/database/types/ApplicationDirectoryTypes';
import type {Application} from '@app/api/models/Application';
import type {ApplicationAnalyticsService} from '@app/api/oauth/ApplicationAnalyticsService';
import type {ApplicationService} from '@app/api/oauth/ApplicationService';
import type {ApplicationRepository} from '@app/api/oauth/repositories/ApplicationRepository';
import type {ApplicationDirectoryRepository} from '@app/api/oauth/repositories/ApplicationDirectoryRepository';
import {ApplicationFlags} from '@larixy/constants/src/BotConstants';
import {DirectoryListingStatuses} from '@larixy/constants/src/DeveloperConstants';
import {InputValidationError} from '@larixy/errors/src/domains/core/InputValidationError';
import {DirectoryListingAlreadyPendingError} from '@larixy/errors/src/domains/developer/DirectoryListingAlreadyPendingError';
import {DirectoryListingIncompleteError} from '@larixy/errors/src/domains/developer/DirectoryListingIncompleteError';
import {DirectoryListingNotFoundError} from '@larixy/errors/src/domains/developer/DirectoryListingNotFoundError';
import type {
	DirectoryChecklist,
	DirectoryListingResponse,
	PublicDirectoryEntry,
} from '@larixy/schema/src/domains/developer/ApplicationDirectorySchemas';

interface ApplicationDirectoryServiceDeps {
	applicationService: ApplicationService;
	applicationRepository: ApplicationRepository;
	directoryRepository: ApplicationDirectoryRepository;
	analyticsService: ApplicationAnalyticsService;
}

function buildDirectoryChecklist(application: Application): DirectoryChecklist {
	return {
		description: application.description !== null && application.description.length > 0,
		tags: application.tags.length > 0,
		terms_of_service_url: application.termsUrl !== null,
		privacy_policy_url: application.privacyUrl !== null,
		bot_public: application.botIsPublic,
	};
}

function isDirectoryChecklistComplete(checklist: DirectoryChecklist): boolean {
	return (
		checklist.description &&
		checklist.tags &&
		checklist.terms_of_service_url &&
		checklist.privacy_policy_url &&
		checklist.bot_public
	);
}

function toListingResponse(
	application: Application,
	listing: ApplicationDirectoryListingRow | null,
): DirectoryListingResponse {
	const checklist = buildDirectoryChecklist(application);
	return {
		application_id: application.applicationId.toString(),
		status: (listing?.status ?? DirectoryListingStatuses.DRAFT) as DirectoryListingResponse['status'],
		submitted_at: listing?.submitted_at?.toISOString() ?? null,
		reviewed_at: listing?.reviewed_at?.toISOString() ?? null,
		reviewed_by: listing?.reviewed_by?.toString() ?? null,
		review_reason: listing?.review_reason ?? null,
		checklist,
		complete: isDirectoryChecklistComplete(checklist),
	};
}

/**
 * The bot directory listing state machine: draft -> pending -> approved |
 * rejected, plus unlisted (owner withdrawal). Review is a manual admin step
 * (DISCOVERY_REVIEW ACL); this service implements the state machine and the
 * completeness validation only, no additional listing policy.
 */
export class ApplicationDirectoryService {
	constructor(private readonly deps: ApplicationDirectoryServiceDeps) {}

	async getListingState(userId: UserID, applicationId: ApplicationID): Promise<DirectoryListingResponse> {
		const application = await this.deps.applicationService.verifyAccess(userId, applicationId, 'read');
		const listing = await this.deps.directoryRepository.getListing(applicationId);
		return toListingResponse(application, listing);
	}

	async submitListing(userId: UserID, applicationId: ApplicationID): Promise<DirectoryListingResponse> {
		const application = await this.deps.applicationService.verifyAccess(userId, applicationId, 'write');
		const existing = await this.deps.directoryRepository.getListing(applicationId);
		if (existing?.status === DirectoryListingStatuses.PENDING) {
			throw new DirectoryListingAlreadyPendingError();
		}
		const checklist = buildDirectoryChecklist(application);
		if (!isDirectoryChecklistComplete(checklist)) {
			throw new DirectoryListingIncompleteError();
		}
		const now = new Date();
		const row: ApplicationDirectoryListingRow = {
			application_id: applicationId,
			status: DirectoryListingStatuses.PENDING,
			submitted_at: now,
			reviewed_at: null,
			reviewed_by: null,
			review_reason: null,
		};
		if (existing) {
			await this.deps.directoryRepository.updateStatus(applicationId, existing.status, existing.submitted_at, row);
		} else {
			await this.deps.directoryRepository.upsertListing(row);
		}
		return toListingResponse(application, row);
	}

	async unlist(userId: UserID, applicationId: ApplicationID): Promise<DirectoryListingResponse> {
		const application = await this.deps.applicationService.verifyAccess(userId, applicationId, 'write');
		const existing = await this.deps.directoryRepository.getListing(applicationId);
		if (!existing) {
			throw new DirectoryListingNotFoundError();
		}
		const row: ApplicationDirectoryListingRow = {...existing, status: DirectoryListingStatuses.UNLISTED};
		await this.deps.directoryRepository.updateStatus(applicationId, existing.status, existing.submitted_at, row);
		return toListingResponse(application, row);
	}

	async listPublic(): Promise<Array<PublicDirectoryEntry>> {
		if (!Config.developerProgram.directoryEnabled) {
			return [];
		}
		const listings = await this.deps.directoryRepository.listFullByStatus(DirectoryListingStatuses.APPROVED);
		const entries: Array<PublicDirectoryEntry> = [];
		for (const listing of listings) {
			const application = await this.deps.applicationRepository.getApplication(listing.application_id);
			if (!application || !application.botIsPublic) {
				continue;
			}
			const {guildCount} = application.botUserId
				? await this.deps.analyticsService.computeCounts(application.botUserId)
				: {guildCount: 0};
			entries.push({
				id: application.applicationId.toString(),
				name: application.name,
				description: application.description,
				icon: application.iconHash,
				tags: application.tags,
				verified: (application.flags & ApplicationFlags.VERIFIED) !== 0,
				guild_count: guildCount,
			});
		}
		return entries;
	}

	async listForReview(status: string): Promise<Array<DirectoryListingResponse>> {
		const listings = await this.deps.directoryRepository.listFullByStatus(status);
		const responses: Array<DirectoryListingResponse> = [];
		for (const listing of listings) {
			const application = await this.deps.applicationRepository.getApplication(listing.application_id);
			if (!application) {
				continue;
			}
			responses.push(toListingResponse(application, listing));
		}
		return responses;
	}

	async reviewListing(
		applicationId: ApplicationID,
		reviewerId: UserID,
		decision: 'approved' | 'rejected',
		reason: string | null,
	): Promise<DirectoryListingResponse> {
		const existing = await this.deps.directoryRepository.getListing(applicationId);
		if (!existing) {
			throw new DirectoryListingNotFoundError();
		}
		if (existing.status !== DirectoryListingStatuses.PENDING) {
			throw InputValidationError.create('status', 'Only a pending listing can be reviewed');
		}
		const application = await this.deps.applicationRepository.getApplication(applicationId);
		if (!application) {
			throw new DirectoryListingNotFoundError();
		}
		const row: ApplicationDirectoryListingRow = {
			...existing,
			status: decision,
			reviewed_at: new Date(),
			reviewed_by: reviewerId,
			review_reason: reason,
		};
		await this.deps.directoryRepository.updateStatus(applicationId, existing.status, existing.submitted_at, row);
		return toListingResponse(application, row);
	}
}
