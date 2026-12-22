// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {BoostRepository} from '@app/api/boost/BoostRepository';
import {changeVanitySource} from '@app/api/boost/VanitySources';
import {Config} from '@app/api/Config';
import type {
	GuildPartnerApplicationRow,
	PartnerMetricsSnapshot,
	PartnerSocialLink,
} from '@app/api/database/types/GuildPartnerApplicationTypes';
import {mapGuildToGuildResponse} from '@app/api/guild/GuildModel';
import type {GuildPartnerApplicationRepository} from '@app/api/guild/repositories/GuildPartnerApplicationRepository';
import type {GuildRepository} from '@app/api/guild/repositories/GuildRepository';
import {contentModerationService} from '@app/api/infrastructure/ContentModerationService';
import type {IGatewayService} from '@app/api/infrastructure/IGatewayService';
import type {InviteRepository} from '@app/api/invite/InviteRepository';
import type {Guild} from '@app/api/models/Guild';
import {recordBadgeFlagChanges} from '@app/api/user/profile_badges/BadgeGrantRegistry';
import type {UserRepository} from '@app/api/user/repositories/UserRepository';
import {VanitySources} from '@larixy/constants/src/BoostConstants';
import {GuildFeatures} from '@larixy/constants/src/GuildConstants';
import {
	PARTNER_ACTIVITY_MIN_ACTIVE_WEEKS,
	PARTNER_ACTIVITY_WINDOW_WEEKS,
	PARTNER_RETENTION_MIN_COHORT,
	PARTNER_RETENTION_WINDOW_WEEKS,
	PartnerApplicationStatus,
	type PartnerChecklistKey,
	PartnerChecklistKeys,
	PartnerChecklistStatus,
	type PartnerChecklistStatus as PartnerChecklistStatusType,
	type PartnerCommunityType,
} from '@larixy/constants/src/PartnerProgramConstants';
import {UserFlags} from '@larixy/constants/src/UserConstants';
import {PartnerProgramAlreadyAppliedError} from '@larixy/errors/src/domains/partner/PartnerProgramAlreadyAppliedError';
import {PartnerProgramAlreadyPartnerError} from '@larixy/errors/src/domains/partner/PartnerProgramAlreadyPartnerError';
import {PartnerProgramApplicationAlreadyReviewedError} from '@larixy/errors/src/domains/partner/PartnerProgramApplicationAlreadyReviewedError';
import {PartnerProgramApplicationNotFoundError} from '@larixy/errors/src/domains/partner/PartnerProgramApplicationNotFoundError';
import {PartnerProgramNotEligibleError} from '@larixy/errors/src/domains/partner/PartnerProgramNotEligibleError';
import {PartnerProgramNotOwnerError} from '@larixy/errors/src/domains/partner/PartnerProgramNotOwnerError';
import {snowflakeToDate} from '@larixy/snowflake/src/Snowflake';

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

interface PartnerChecklistItem {
	key: PartnerChecklistKey;
	status: PartnerChecklistStatusType;
	current: number | boolean | null;
	required: number | boolean | null;
}

export interface PartnerProgramOverview {
	metrics: PartnerMetricsSnapshot;
	checklist: Array<PartnerChecklistItem>;
	eligible: boolean;
	requirements: {
		min_member_count: number;
		min_age_weeks: number;
		min_retention_percent: number;
		reapply_cooldown_days: number;
	};
}

function checklistItem(
	key: PartnerChecklistKey,
	met: boolean,
	current: number | boolean | null,
	required: number | boolean | null,
): PartnerChecklistItem {
	return {key, status: met ? PartnerChecklistStatus.MET : PartnerChecklistStatus.UNMET, current, required};
}

export class GuildPartnerProgramService {
	constructor(
		private readonly partnerRepository: GuildPartnerApplicationRepository,
		private readonly guildRepository: GuildRepository,
		private readonly userRepository: UserRepository,
		private readonly gatewayService: IGatewayService,
		private readonly inviteRepository: InviteRepository,
	) {}

	async getOverview(guildId: GuildID): Promise<PartnerProgramOverview> {
		const cfg = Config.partnerProgram;
		const guild = await this.guildRepository.findUnique(guildId);
		if (!guild) {
			throw new PartnerProgramApplicationNotFoundError();
		}
		const now = new Date();
		const members = await this.guildRepository.listMembers(guildId);

		const weeklyJoins: Array<number> = new Array(PARTNER_RETENTION_WINDOW_WEEKS).fill(0);
		for (const member of members) {
			const ageMs = now.getTime() - member.joinedAt.getTime();
			if (ageMs < 0) continue;
			const weekIndex = Math.floor(ageMs / WEEK_MS);
			if (weekIndex < weeklyJoins.length) {
				weeklyJoins[weekIndex] += 1;
			}
		}

		const cohort = members.filter((member) => {
			const ageMs = now.getTime() - member.joinedAt.getTime();
			return ageMs >= WEEK_MS && ageMs < PARTNER_RETENTION_WINDOW_WEEKS * WEEK_MS;
		});
		let retentionPercent: number | null = null;
		if (cohort.length >= PARTNER_RETENTION_MIN_COHORT) {
			const users = await this.userRepository.listUsers(cohort.map((member) => member.userId));
			const lastActiveByUser = new Map<string, Date | null>();
			for (const user of users) {
				lastActiveByUser.set(user.id.toString(), user.lastActiveAt);
			}
			let retained = 0;
			for (const member of cohort) {
				const lastActiveAt = lastActiveByUser.get(member.userId.toString());
				if (lastActiveAt && lastActiveAt.getTime() >= member.joinedAt.getTime() + WEEK_MS) {
					retained += 1;
				}
			}
			retentionPercent = Math.round((retained / cohort.length) * 100);
		}

		const guildAgeDays = Math.floor((now.getTime() - snowflakeToDate(guildId).getTime()) / DAY_MS);
		const activeWeeks = weeklyJoins.slice(0, PARTNER_ACTIVITY_WINDOW_WEEKS).filter((joins) => joins > 0).length;
		const owners = await this.userRepository.listUsers([guild.ownerId]);
		const owner = owners[0] ?? null;

		const metrics: PartnerMetricsSnapshot = {
			member_count: guild.memberCount,
			guild_age_days: guildAgeDays,
			weekly_joins: weeklyJoins,
			retention_percent: retentionPercent,
			retention_cohort_size: cohort.length,
		};

		const checklist: Array<PartnerChecklistItem> = [
			checklistItem(
				PartnerChecklistKeys.MEMBERS,
				guild.memberCount >= cfg.minMemberCount,
				guild.memberCount,
				cfg.minMemberCount,
			),
			checklistItem(
				PartnerChecklistKeys.SERVER_AGE,
				guildAgeDays >= cfg.minAgeWeeks * 7,
				guildAgeDays,
				cfg.minAgeWeeks * 7,
			),
			checklistItem(
				PartnerChecklistKeys.REGULAR_ACTIVITY,
				activeWeeks >= PARTNER_ACTIVITY_MIN_ACTIVE_WEEKS,
				activeWeeks,
				PARTNER_ACTIVITY_MIN_ACTIVE_WEEKS,
			),
			retentionPercent === null
				? {
						key: PartnerChecklistKeys.RETENTION,
						status: PartnerChecklistStatus.INSUFFICIENT_DATA,
						current: null,
						required: cfg.minRetentionPercent,
					}
				: checklistItem(
						PartnerChecklistKeys.RETENTION,
						retentionPercent >= cfg.minRetentionPercent,
						retentionPercent,
						cfg.minRetentionPercent,
					),
			checklistItem(
				PartnerChecklistKeys.RULES_CHANNEL,
				guild.rulesChannelId !== null,
				guild.rulesChannelId !== null,
				true,
			),
			checklistItem(PartnerChecklistKeys.MODERATION_2FA, guild.mfaLevel >= 1, guild.mfaLevel, 1),
			checklistItem(
				PartnerChecklistKeys.OWNER_STANDING,
				owner !== null && owner.emailVerified,
				owner?.emailVerified ?? false,
				true,
			),
		];

		return {
			metrics,
			checklist,
			eligible: checklist.every((item) => item.status !== PartnerChecklistStatus.UNMET),
			requirements: {
				min_member_count: cfg.minMemberCount,
				min_age_weeks: cfg.minAgeWeeks,
				min_retention_percent: cfg.minRetentionPercent,
				reapply_cooldown_days: cfg.reapplyCooldownDays,
			},
		};
	}

	async apply(params: {
		guildId: GuildID;
		userId: UserID;
		communityType: number;
		about: string;
		website?: string | null;
		socialLinks?: ReadonlyArray<PartnerSocialLink>;
		whyPartner: string;
	}): Promise<GuildPartnerApplicationRow> {
		const {guildId, userId} = params;
		const guild = await this.guildRepository.findUnique(guildId);
		if (!guild) {
			throw new PartnerProgramApplicationNotFoundError();
		}
		if (guild.ownerId !== userId) {
			throw new PartnerProgramNotOwnerError();
		}
		if (guild.features.has(GuildFeatures.PARTNERED)) {
			throw new PartnerProgramAlreadyPartnerError();
		}
		contentModerationService.scanText(params.about, {
			userId,
			guildId,
			channelId: null,
			messageId: null,
			surface: 'profile_field',
		});
		contentModerationService.scanText(params.whyPartner, {
			userId,
			guildId,
			channelId: null,
			messageId: null,
			surface: 'profile_field',
		});
		const existing = await this.partnerRepository.findByGuildId(guildId);
		if (existing?.status === PartnerApplicationStatus.PENDING) {
			throw new PartnerProgramAlreadyAppliedError();
		}
		if (existing?.status === PartnerApplicationStatus.APPROVED) {
			throw new PartnerProgramAlreadyPartnerError();
		}
		if (existing?.status === PartnerApplicationStatus.REJECTED && existing.reviewed_at) {
			const cooldownMs = Config.partnerProgram.reapplyCooldownDays * DAY_MS;
			if (Date.now() - existing.reviewed_at.getTime() < cooldownMs) {
				throw new PartnerProgramNotEligibleError();
			}
		}
		const overview = await this.getOverview(guildId);
		if (!overview.eligible) {
			throw new PartnerProgramNotEligibleError();
		}
		const row: GuildPartnerApplicationRow = {
			guild_id: guildId,
			status: PartnerApplicationStatus.PENDING,
			community_type: params.communityType as PartnerCommunityType,
			about: params.about,
			website: params.website ?? null,
			social_links: params.socialLinks ? [...params.socialLinks] : [],
			why_partner: params.whyPartner,
			metrics_snapshot: overview.metrics,
			applied_at: new Date(),
			reviewed_at: null,
			reviewed_by: null,
			review_reason: null,
		};
		if (existing) {
			await this.partnerRepository.updateStatus(guildId, existing.status, existing.applied_at, row);
		} else {
			await this.partnerRepository.upsert(row);
		}
		return row;
	}

	async withdraw(params: {guildId: GuildID}): Promise<void> {
		const {guildId} = params;
		const existing = await this.partnerRepository.findByGuildId(guildId);
		if (!existing) {
			throw new PartnerProgramApplicationNotFoundError();
		}
		await this.partnerRepository.deleteByGuildId(guildId, existing.status, existing.applied_at);
		if (existing.status === PartnerApplicationStatus.APPROVED) {
			const guild = await this.guildRepository.findUnique(guildId);
			await this.setPartneredFeature(guildId, false);
			if (guild) {
				await this.revokeOwnerFlagIfOrphaned(guild.ownerId, guildId);
			}
		}
	}

	async getApplication(guildId: GuildID): Promise<GuildPartnerApplicationRow | null> {
		return this.partnerRepository.findByGuildId(guildId);
	}

	async listByStatus(params: {status: string}): Promise<Array<GuildPartnerApplicationRow>> {
		return this.partnerRepository.listFullByStatus(params.status);
	}

	async approve(params: {guildId: GuildID; adminUserId: UserID; reason?: string}): Promise<GuildPartnerApplicationRow> {
		const {guildId, adminUserId, reason} = params;
		const existing = await this.partnerRepository.findByGuildId(guildId);
		if (!existing) {
			throw new PartnerProgramApplicationNotFoundError();
		}
		if (existing.status !== PartnerApplicationStatus.PENDING) {
			throw new PartnerProgramApplicationAlreadyReviewedError();
		}
		const guild = await this.guildRepository.findUnique(guildId);
		if (!guild) {
			throw new PartnerProgramApplicationNotFoundError();
		}
		const updatedRow: GuildPartnerApplicationRow = {
			...existing,
			status: PartnerApplicationStatus.APPROVED,
			reviewed_at: new Date(),
			reviewed_by: adminUserId,
			review_reason: reason ?? null,
		};
		await this.partnerRepository.updateStatus(guildId, existing.status, existing.applied_at, updatedRow);
		await this.setPartneredFeature(guildId, true);
		let beforeFlags = 0n;
		const updatedOwner = await this.userRepository.updateFlags(guild.ownerId, (flags) => {
			beforeFlags = flags;
			return flags | UserFlags.PARTNER;
		});
		if (updatedOwner) {
			await recordBadgeFlagChanges({
				userId: guild.ownerId,
				beforeFlags,
				afterFlags: updatedOwner.flags,
				source: 'partner_program',
			});
		}
		return updatedRow;
	}

	async reject(params: {guildId: GuildID; adminUserId: UserID; reason: string}): Promise<GuildPartnerApplicationRow> {
		const {guildId, adminUserId, reason} = params;
		const existing = await this.partnerRepository.findByGuildId(guildId);
		if (!existing) {
			throw new PartnerProgramApplicationNotFoundError();
		}
		if (existing.status !== PartnerApplicationStatus.PENDING) {
			throw new PartnerProgramApplicationAlreadyReviewedError();
		}
		const updatedRow: GuildPartnerApplicationRow = {
			...existing,
			status: PartnerApplicationStatus.REJECTED,
			reviewed_at: new Date(),
			reviewed_by: adminUserId,
			review_reason: reason,
		};
		await this.partnerRepository.updateStatus(guildId, existing.status, existing.applied_at, updatedRow);
		return updatedRow;
	}

	private async revokeOwnerFlagIfOrphaned(ownerId: UserID, withdrawnGuildId: GuildID): Promise<void> {
		const approved = await this.partnerRepository.listFullByStatus(PartnerApplicationStatus.APPROVED);
		for (const row of approved) {
			if (row.guild_id === withdrawnGuildId) continue;
			const other = await this.guildRepository.findUnique(row.guild_id);
			if (other?.ownerId === ownerId) {
				return;
			}
		}
		let beforeFlags = 0n;
		const updatedOwner = await this.userRepository.updateFlags(ownerId, (flags) => {
			beforeFlags = flags;
			return flags & ~UserFlags.PARTNER;
		});
		if (updatedOwner) {
			await recordBadgeFlagChanges({
				userId: ownerId,
				beforeFlags,
				afterFlags: updatedOwner.flags,
				source: 'partner_program',
			});
		}
	}

	private async setPartneredFeature(guildId: GuildID, enabled: boolean): Promise<void> {
		const guild: Guild | null = await this.guildRepository.findUnique(guildId);
		if (!guild) return;
		// Vanity first, while PARTNERED still reflects the old state, so
		// the legacy-origin backfill infers correctly. Partner only adds
		// or removes its own vanity source: a vanity also granted by
		// boosts, verification or an admin survives leaving Partner.
		const vanitySynced = await changeVanitySource(
			{
				boostRepository: new BoostRepository(),
				guildRepository: this.guildRepository,
				inviteRepository: this.inviteRepository,
			},
			guild,
			VanitySources.PARTNER,
			enabled,
		);
		const newFeatures = new Set(vanitySynced.features);
		if (enabled) {
			newFeatures.add(GuildFeatures.PARTNERED);
			newFeatures.add(GuildFeatures.DISCOVERABLE);
		} else {
			newFeatures.delete(GuildFeatures.PARTNERED);
			newFeatures.delete(GuildFeatures.DISCOVERABLE);
		}
		const updatedGuild = await this.guildRepository.upsertPartial(
			guildId,
			{features: newFeatures},
			vanitySynced.toRow(),
		);
		await this.gatewayService.dispatchGuild({
			guildId,
			event: 'GUILD_UPDATE',
			data: mapGuildToGuildResponse(updatedGuild),
		});
	}
}
