// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import type {PartnerSocialLink} from '@app/api/database/types/GuildPartnerApplicationTypes';
import type {GuildVerificationApplicationRow} from '@app/api/database/types/GuildVerificationApplicationTypes';
import {mapGuildToGuildResponse} from '@app/api/guild/GuildModel';
import type {GuildRepository} from '@app/api/guild/repositories/GuildRepository';
import type {GuildVerificationApplicationRepository} from '@app/api/guild/repositories/GuildVerificationApplicationRepository';
import {contentModerationService} from '@app/api/infrastructure/ContentModerationService';
import type {IGatewayService} from '@app/api/infrastructure/IGatewayService';
import type {Guild} from '@app/api/models/Guild';
import {GuildFeatures} from '@larixy/constants/src/GuildConstants';
import {VerificationApplicationStatus, type VerificationEntityType} from '@larixy/constants/src/VerificationConstants';
import {VerificationAlreadyAppliedError} from '@larixy/errors/src/domains/verification/VerificationAlreadyAppliedError';
import {VerificationAlreadyVerifiedError} from '@larixy/errors/src/domains/verification/VerificationAlreadyVerifiedError';
import {VerificationApplicationAlreadyReviewedError} from '@larixy/errors/src/domains/verification/VerificationApplicationAlreadyReviewedError';
import {VerificationApplicationNotFoundError} from '@larixy/errors/src/domains/verification/VerificationApplicationNotFoundError';
import {VerificationNotOwnerError} from '@larixy/errors/src/domains/verification/VerificationNotOwnerError';
import {VerificationReapplyCooldownError} from '@larixy/errors/src/domains/verification/VerificationReapplyCooldownError';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface GuildVerificationStatus {
	application: GuildVerificationApplicationRow | null;
	verified: boolean;
	canApply: boolean;
	reapplyAvailableAt: Date | null;
	requirements: {reapply_cooldown_days: number};
}

export interface VerificationApplicationInput {
	entityType: number;
	entityName: string;
	about: string;
	audience: string;
	website?: string | null;
	socialLinks: ReadonlyArray<PartnerSocialLink>;
}

function reapplyAvailableAt(row: GuildVerificationApplicationRow | null): Date | null {
	if (row?.status !== VerificationApplicationStatus.REJECTED || !row.reviewed_at) return null;
	return new Date(row.reviewed_at.getTime() + Config.verificationProgram.reapplyCooldownDays * DAY_MS);
}

export class GuildVerificationService {
	constructor(
		private readonly verificationRepository: GuildVerificationApplicationRepository,
		private readonly guildRepository: GuildRepository,
		private readonly gatewayService: IGatewayService,
	) {}

	async getStatus(guildId: GuildID): Promise<GuildVerificationStatus> {
		const guild = await this.guildRepository.findUnique(guildId);
		if (!guild) {
			throw new VerificationApplicationNotFoundError();
		}
		const application = await this.verificationRepository.findByGuildId(guildId);
		const availableAt = reapplyAvailableAt(application);
		const verified = guild.features.has(GuildFeatures.VERIFIED);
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

	async getApplication(guildId: GuildID): Promise<GuildVerificationApplicationRow | null> {
		return this.verificationRepository.findByGuildId(guildId);
	}

	async apply(params: {
		guildId: GuildID;
		userId: UserID;
		data: VerificationApplicationInput;
	}): Promise<GuildVerificationApplicationRow> {
		const {guildId, userId, data} = params;
		const guild = await this.guildRepository.findUnique(guildId);
		if (!guild) {
			throw new VerificationApplicationNotFoundError();
		}
		if (guild.ownerId !== userId) {
			throw new VerificationNotOwnerError();
		}
		if (guild.features.has(GuildFeatures.VERIFIED)) {
			throw new VerificationAlreadyVerifiedError();
		}
		contentModerationService.scanText(data.about, {
			userId,
			guildId,
			channelId: null,
			messageId: null,
			surface: 'profile_field',
		});
		contentModerationService.scanText(data.audience, {
			userId,
			guildId,
			channelId: null,
			messageId: null,
			surface: 'profile_field',
		});
		const existing = await this.verificationRepository.findByGuildId(guildId);
		if (existing?.status === VerificationApplicationStatus.PENDING) {
			throw new VerificationAlreadyAppliedError();
		}
		if (existing?.status === VerificationApplicationStatus.APPROVED) {
			throw new VerificationAlreadyVerifiedError();
		}
		const availableAt = reapplyAvailableAt(existing);
		if (availableAt && availableAt.getTime() > Date.now()) {
			throw new VerificationReapplyCooldownError();
		}
		const row: GuildVerificationApplicationRow = {
			guild_id: guildId,
			status: VerificationApplicationStatus.PENDING,
			entity_type: data.entityType as VerificationEntityType,
			entity_name: data.entityName,
			about: data.about,
			audience: data.audience,
			website: data.website ?? null,
			social_links: [...data.socialLinks],
			applied_at: new Date(),
			reviewed_at: null,
			reviewed_by: null,
			review_reason: null,
		};
		if (existing) {
			await this.verificationRepository.updateStatus(guildId, existing.status, existing.applied_at, row);
		} else {
			await this.verificationRepository.upsert(row);
		}
		return row;
	}

	async withdraw(params: {guildId: GuildID}): Promise<void> {
		const existing = await this.verificationRepository.findByGuildId(params.guildId);
		if (!existing) {
			throw new VerificationApplicationNotFoundError();
		}
		if (existing.status !== VerificationApplicationStatus.PENDING) {
			throw new VerificationApplicationAlreadyReviewedError();
		}
		await this.verificationRepository.deleteByGuildId(params.guildId, existing.status, existing.applied_at);
	}

	async listByStatus(params: {status: string}): Promise<Array<GuildVerificationApplicationRow>> {
		return this.verificationRepository.listFullByStatus(params.status);
	}

	async approve(params: {
		guildId: GuildID;
		adminUserId: UserID;
		reason?: string;
	}): Promise<GuildVerificationApplicationRow> {
		const existing = await this.verificationRepository.findByGuildId(params.guildId);
		if (!existing) {
			throw new VerificationApplicationNotFoundError();
		}
		if (existing.status !== VerificationApplicationStatus.PENDING) {
			throw new VerificationApplicationAlreadyReviewedError();
		}
		const guild = await this.guildRepository.findUnique(params.guildId);
		if (!guild) {
			throw new VerificationApplicationNotFoundError();
		}
		const updatedRow: GuildVerificationApplicationRow = {
			...existing,
			status: VerificationApplicationStatus.APPROVED,
			reviewed_at: new Date(),
			reviewed_by: params.adminUserId,
			review_reason: params.reason ?? null,
		};
		await this.verificationRepository.updateStatus(params.guildId, existing.status, existing.applied_at, updatedRow);
		await this.setVerifiedFeature(params.guildId, true);
		return updatedRow;
	}

	async reject(params: {
		guildId: GuildID;
		adminUserId: UserID;
		reason: string;
	}): Promise<GuildVerificationApplicationRow> {
		const existing = await this.verificationRepository.findByGuildId(params.guildId);
		if (!existing) {
			throw new VerificationApplicationNotFoundError();
		}
		if (existing.status !== VerificationApplicationStatus.PENDING) {
			throw new VerificationApplicationAlreadyReviewedError();
		}
		const updatedRow: GuildVerificationApplicationRow = {
			...existing,
			status: VerificationApplicationStatus.REJECTED,
			reviewed_at: new Date(),
			reviewed_by: params.adminUserId,
			review_reason: params.reason,
		};
		await this.verificationRepository.updateStatus(params.guildId, existing.status, existing.applied_at, updatedRow);
		return updatedRow;
	}

	private async setVerifiedFeature(guildId: GuildID, enabled: boolean): Promise<void> {
		const guild: Guild | null = await this.guildRepository.findUnique(guildId);
		if (!guild) return;
		const newFeatures = new Set(guild.features);
		if (enabled) {
			newFeatures.add(GuildFeatures.VERIFIED);
		} else {
			newFeatures.delete(GuildFeatures.VERIFIED);
		}
		const updatedGuild = await this.guildRepository.upsertPartial(guildId, {features: newFeatures}, guild.toRow());
		await this.gatewayService.dispatchGuild({
			guildId,
			event: 'GUILD_UPDATE',
			data: mapGuildToGuildResponse(updatedGuild),
		});
	}
}
