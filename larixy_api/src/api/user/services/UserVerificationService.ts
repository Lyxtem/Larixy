// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import type {PartnerSocialLink} from '@app/api/database/types/GuildPartnerApplicationTypes';
import type {UserVerificationApplicationRow} from '@app/api/database/types/UserVerificationApplicationTypes';
import type {VerificationApplicationInput} from '@app/api/guild/services/GuildVerificationService';
import {contentModerationService} from '@app/api/infrastructure/ContentModerationService';
import type {UserRepository} from '@app/api/user/repositories/UserRepository';
import type {UserVerificationApplicationRepository} from '@app/api/user/repositories/UserVerificationApplicationRepository';
import {UserFlags} from '@larixy/constants/src/UserConstants';
import {VerificationApplicationStatus, type VerificationEntityType} from '@larixy/constants/src/VerificationConstants';
import {VerificationAccountAlreadyAppliedError} from '@larixy/errors/src/domains/verification/VerificationAccountAlreadyAppliedError';
import {VerificationAccountAlreadyVerifiedError} from '@larixy/errors/src/domains/verification/VerificationAccountAlreadyVerifiedError';
import {VerificationApplicationAlreadyReviewedError} from '@larixy/errors/src/domains/verification/VerificationApplicationAlreadyReviewedError';
import {VerificationApplicationNotFoundError} from '@larixy/errors/src/domains/verification/VerificationApplicationNotFoundError';
import {VerificationReapplyCooldownError} from '@larixy/errors/src/domains/verification/VerificationReapplyCooldownError';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface UserVerificationStatus {
	application: UserVerificationApplicationRow | null;
	verified: boolean;
	canApply: boolean;
	reapplyAvailableAt: Date | null;
	requirements: {reapply_cooldown_days: number};
}

function reapplyAvailableAt(row: UserVerificationApplicationRow | null): Date | null {
	if (row?.status !== VerificationApplicationStatus.REJECTED || !row.reviewed_at) return null;
	return new Date(row.reviewed_at.getTime() + Config.verificationProgram.reapplyCooldownDays * DAY_MS);
}

export class UserVerificationService {
	constructor(
		private readonly verificationRepository: UserVerificationApplicationRepository,
		private readonly userRepository: UserRepository,
	) {}

	async getStatus(userId: UserID): Promise<UserVerificationStatus> {
		const users = await this.userRepository.listUsers([userId]);
		const user = users[0] ?? null;
		if (!user) {
			throw new VerificationApplicationNotFoundError();
		}
		const application = await this.verificationRepository.findByUserId(userId);
		const availableAt = reapplyAvailableAt(application);
		const verified = (user.flags & UserFlags.VERIFIED) !== 0n;
		return {
			application,
			verified,
			canApply:
				!verified &&
				application?.status !== VerificationApplicationStatus.PENDING &&
				application?.status !== VerificationApplicationStatus.APPROVED &&
				(availableAt === null || availableAt.getTime() <= Date.now()),
			reapplyAvailableAt: availableAt,
			requirements: {reapply_cooldown_days: Config.verificationProgram.reapplyCooldownDays},
		};
	}

	async getApplication(userId: UserID): Promise<UserVerificationApplicationRow | null> {
		return this.verificationRepository.findByUserId(userId);
	}

	async apply(params: {userId: UserID; data: VerificationApplicationInput}): Promise<UserVerificationApplicationRow> {
		const {userId, data} = params;
		const users = await this.userRepository.listUsers([userId]);
		const user = users[0] ?? null;
		if (!user) {
			throw new VerificationApplicationNotFoundError();
		}
		if ((user.flags & UserFlags.VERIFIED) !== 0n) {
			throw new VerificationAccountAlreadyVerifiedError();
		}
		contentModerationService.scanText(data.about, {
			userId,
			guildId: null,
			channelId: null,
			messageId: null,
			surface: 'profile_field',
		});
		contentModerationService.scanText(data.audience, {
			userId,
			guildId: null,
			channelId: null,
			messageId: null,
			surface: 'profile_field',
		});
		const existing = await this.verificationRepository.findByUserId(userId);
		if (existing?.status === VerificationApplicationStatus.PENDING) {
			throw new VerificationAccountAlreadyAppliedError();
		}
		if (existing?.status === VerificationApplicationStatus.APPROVED) {
			throw new VerificationAccountAlreadyVerifiedError();
		}
		const availableAt = reapplyAvailableAt(existing);
		if (availableAt && availableAt.getTime() > Date.now()) {
			throw new VerificationReapplyCooldownError();
		}
		const row: UserVerificationApplicationRow = {
			user_id: userId,
			status: VerificationApplicationStatus.PENDING,
			entity_type: data.entityType as VerificationEntityType,
			entity_name: data.entityName,
			about: data.about,
			audience: data.audience,
			website: data.website ?? null,
			social_links: [...data.socialLinks] as Array<PartnerSocialLink>,
			applied_at: new Date(),
			reviewed_at: null,
			reviewed_by: null,
			review_reason: null,
		};
		if (existing) {
			await this.verificationRepository.updateStatus(userId, existing.status, existing.applied_at, row);
		} else {
			await this.verificationRepository.upsert(row);
		}
		return row;
	}

	async withdraw(params: {userId: UserID}): Promise<void> {
		const existing = await this.verificationRepository.findByUserId(params.userId);
		if (!existing) {
			throw new VerificationApplicationNotFoundError();
		}
		if (existing.status !== VerificationApplicationStatus.PENDING) {
			throw new VerificationApplicationAlreadyReviewedError();
		}
		await this.verificationRepository.deleteByUserId(params.userId, existing.status, existing.applied_at);
	}

	async listByStatus(params: {status: string}): Promise<Array<UserVerificationApplicationRow>> {
		return this.verificationRepository.listFullByStatus(params.status);
	}

	async approve(params: {
		userId: UserID;
		adminUserId: UserID;
		reason?: string;
	}): Promise<UserVerificationApplicationRow> {
		const existing = await this.verificationRepository.findByUserId(params.userId);
		if (!existing) {
			throw new VerificationApplicationNotFoundError();
		}
		if (existing.status !== VerificationApplicationStatus.PENDING) {
			throw new VerificationApplicationAlreadyReviewedError();
		}
		const updatedRow: UserVerificationApplicationRow = {
			...existing,
			status: VerificationApplicationStatus.APPROVED,
			reviewed_at: new Date(),
			reviewed_by: params.adminUserId,
			review_reason: params.reason ?? null,
		};
		await this.verificationRepository.updateStatus(params.userId, existing.status, existing.applied_at, updatedRow);
		await this.userRepository.updateFlags(params.userId, (flags) => flags | UserFlags.VERIFIED);
		return updatedRow;
	}

	async reject(params: {userId: UserID; adminUserId: UserID; reason: string}): Promise<UserVerificationApplicationRow> {
		const existing = await this.verificationRepository.findByUserId(params.userId);
		if (!existing) {
			throw new VerificationApplicationNotFoundError();
		}
		if (existing.status !== VerificationApplicationStatus.PENDING) {
			throw new VerificationApplicationAlreadyReviewedError();
		}
		const updatedRow: UserVerificationApplicationRow = {
			...existing,
			status: VerificationApplicationStatus.REJECTED,
			reviewed_at: new Date(),
			reviewed_by: params.adminUserId,
			review_reason: params.reason,
		};
		await this.verificationRepository.updateStatus(params.userId, existing.status, existing.applied_at, updatedRow);
		return updatedRow;
	}
}
