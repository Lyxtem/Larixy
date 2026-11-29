// SPDX-License-Identifier: AGPL-3.0-or-later

import {AdminAuditReadActions} from '@app/api/admin/AdminAuditActions';
import {recordAdminRead, recordAdminWrite} from '@app/api/admin/AdminAuditRecorder';
import {formatOwnerFields} from '@app/api/admin/models/GuildTypes';
import {createGuildID} from '@app/api/BrandedTypes';
import type {GuildPartnerApplicationRow} from '@app/api/database/types/GuildPartnerApplicationTypes';
import {mapGuildFeatures} from '@app/api/guild/GuildFeatureUtils';
import type {GuildService} from '@app/api/guild/services/GuildService';
import {requireAdminACL} from '@app/api/middleware/AdminMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {OpenAPI} from '@app/api/middleware/ResponseTypeMiddleware';
import type {User} from '@app/api/models/User';
import {RateLimitConfigs} from '@app/api/RateLimitConfig';
import type {HonoApp} from '@app/api/types/HonoEnv';
import type {UserRepository} from '@app/api/user/repositories/UserRepository';
import {Validator} from '@app/api/Validator';
import {AdminACLs} from '@larixy/constants/src/AdminACLs';
import {PartnerApplicationStatus} from '@larixy/constants/src/PartnerProgramConstants';
import {GuildIdParam} from '@larixy/schema/src/domains/common/CommonParamSchemas';
import {
	PartnerAdminApplicationListResponse,
	PartnerAdminApplicationUpdateRequest,
	PartnerProgramApplicationResponse,
} from '@larixy/schema/src/domains/guild/GuildPartnerProgramSchemas';

function mapRowToApplicationResponse(row: GuildPartnerApplicationRow) {
	return {
		guild_id: row.guild_id.toString(),
		status: row.status,
		community_type: row.community_type,
		about: row.about,
		website: row.website ?? null,
		social_links: row.social_links ?? [],
		why_partner: row.why_partner,
		metrics_snapshot: row.metrics_snapshot ?? null,
		applied_at: row.applied_at.toISOString(),
		reviewed_at: row.reviewed_at?.toISOString() ?? null,
		review_reason: row.review_reason ?? null,
	};
}

interface GuildEnrichment {
	name: string;
	icon: string | null;
	owner_id: string;
	owner_username: string | null;
	owner_global_name: string | null;
	owner_discriminator: string | null;
	member_count: number;
	features: Array<string>;
}

async function enrichGuilds(
	rows: ReadonlyArray<GuildPartnerApplicationRow>,
	guildService: GuildService,
	userRepository: UserRepository,
): Promise<Map<string, GuildEnrichment>> {
	const map = new Map<string, GuildEnrichment>();
	const guilds = await Promise.all(
		rows.map(async (row) => {
			try {
				return await guildService.data.operations.getGuildSystem(row.guild_id);
			} catch {
				return null;
			}
		}),
	);
	const ownerIds = [...new Set(guilds.filter((g) => g != null).map((g) => g.ownerId))];
	const owners = await userRepository.listUsers(ownerIds);
	const ownerMap = new Map<string, User>();
	for (const owner of owners) {
		ownerMap.set(owner.id.toString(), owner);
	}
	for (let i = 0; i < rows.length; i++) {
		const guild = guilds[i];
		const guildId = rows[i].guild_id.toString();
		if (!guild) continue;
		const owner = ownerMap.get(guild.ownerId.toString()) ?? null;
		map.set(guildId, {
			name: guild.name,
			icon: guild.iconHash,
			owner_id: guild.ownerId.toString(),
			...formatOwnerFields(owner),
			member_count: guild.memberCount,
			features: mapGuildFeatures(guild.features),
		});
	}
	return map;
}

function mapAdminResponse(row: GuildPartnerApplicationRow, enrichment: GuildEnrichment | undefined) {
	return {
		...mapRowToApplicationResponse(row),
		guild_name: enrichment?.name ?? '(unknown guild)',
		guild_icon: enrichment?.icon ?? null,
		guild_owner_id: enrichment?.owner_id ?? '0',
		guild_owner_username: enrichment?.owner_username ?? null,
		guild_owner_global_name: enrichment?.owner_global_name ?? null,
		guild_owner_discriminator: enrichment?.owner_discriminator ?? null,
		guild_member_count: enrichment?.member_count ?? 0,
	};
}

export function PartnerProgramAdminController(app: HonoApp) {
	app.get(
		'/admin/partner-program/applications',
		RateLimitMiddleware(RateLimitConfigs.PARTNER_PROGRAM_ADMIN_LIST),
		requireAdminACL(AdminACLs.DISCOVERY_REVIEW),
		OpenAPI({
			operationId: 'list_admin_partner_program_applications',
			summary: 'List Partner program applications',
			description:
				'Returns every pending Partner program application, enriched with guild metadata. No pagination. Requires DISCOVERY_REVIEW permission.',
			responseSchema: PartnerAdminApplicationListResponse,
			statusCode: 200,
			security: 'adminApiKey',
			tags: 'Admin',
		}),
		async (ctx) => {
			const partnerProgramService = ctx.get('partnerProgramService');
			const guildService = ctx.get('guildService');
			const userRepository = ctx.get('userRepository');
			const rows = await partnerProgramService.listByStatus({status: PartnerApplicationStatus.PENDING});
			const enrichment = await enrichGuilds(rows, guildService, userRepository);
			await recordAdminRead(ctx, {
				targetType: 'guild',
				targetId: 0n,
				action: AdminAuditReadActions.LIST_PARTNER_PROGRAM_APPLICATIONS,
				metadata: {result_count: rows.length},
			});
			return ctx.json(rows.map((row) => mapAdminResponse(row, enrichment.get(row.guild_id.toString()))));
		},
	);
	app.get(
		'/admin/partner-program/partners',
		RateLimitMiddleware(RateLimitConfigs.PARTNER_PROGRAM_ADMIN_LIST),
		requireAdminACL(AdminACLs.DISCOVERY_REVIEW),
		OpenAPI({
			operationId: 'list_admin_partner_program_partners',
			summary: 'List Partner program partners',
			description:
				'Returns every approved Partner program application, enriched with guild metadata. No pagination. Requires DISCOVERY_REVIEW permission.',
			responseSchema: PartnerAdminApplicationListResponse,
			statusCode: 200,
			security: 'adminApiKey',
			tags: 'Admin',
		}),
		async (ctx) => {
			const partnerProgramService = ctx.get('partnerProgramService');
			const guildService = ctx.get('guildService');
			const userRepository = ctx.get('userRepository');
			const rows = await partnerProgramService.listByStatus({status: PartnerApplicationStatus.APPROVED});
			const enrichment = await enrichGuilds(rows, guildService, userRepository);
			await recordAdminRead(ctx, {
				targetType: 'guild',
				targetId: 0n,
				action: AdminAuditReadActions.LIST_PARTNER_PROGRAM_PARTNERS,
				metadata: {result_count: rows.length},
			});
			return ctx.json(rows.map((row) => mapAdminResponse(row, enrichment.get(row.guild_id.toString()))));
		},
	);
	app.patch(
		'/admin/partner-program/applications/:guild_id',
		RateLimitMiddleware(RateLimitConfigs.PARTNER_PROGRAM_ADMIN_ACTION),
		requireAdminACL(AdminACLs.DISCOVERY_REVIEW),
		Validator('param', GuildIdParam),
		Validator('json', PartnerAdminApplicationUpdateRequest),
		OpenAPI({
			operationId: 'update_admin_partner_program_application',
			summary: 'Review Partner program application',
			description:
				'Approve or reject a pending Partner program application. Approving grants the PARTNERED, VANITY_URL and DISCOVERABLE guild features and the Partner badge to the guild owner. Requires DISCOVERY_REVIEW permission.',
			responseSchema: PartnerProgramApplicationResponse,
			statusCode: 200,
			security: 'adminApiKey',
			tags: 'Admin',
		}),
		async (ctx) => {
			const {guild_id} = ctx.req.valid('param');
			const guildId = createGuildID(guild_id);
			const data = ctx.req.valid('json');
			const adminUserId = ctx.get('adminUserId');
			const partnerProgramService = ctx.get('partnerProgramService');
			const approved = data.status === PartnerApplicationStatus.APPROVED;
			const row = approved
				? await partnerProgramService.approve({guildId, adminUserId, reason: data.reason})
				: await partnerProgramService.reject({guildId, adminUserId, reason: data.reason});
			await recordAdminWrite(ctx, {
				targetType: 'guild',
				targetId: guildId,
				action: approved ? 'approve_partner_program_application' : 'reject_partner_program_application',
				metadata: {status: data.status},
			});
			return ctx.json(mapRowToApplicationResponse(row));
		},
	);
}
