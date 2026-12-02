// SPDX-License-Identifier: AGPL-3.0-or-later

import {AdminAuditReadActions} from '@app/api/admin/AdminAuditActions';
import {recordAdminRead, recordAdminWrite} from '@app/api/admin/AdminAuditRecorder';
import {formatOwnerFields} from '@app/api/admin/models/GuildTypes';
import {createGuildID, createUserID} from '@app/api/BrandedTypes';
import type {GuildVerificationApplicationRow} from '@app/api/database/types/GuildVerificationApplicationTypes';
import type {UserVerificationApplicationRow} from '@app/api/database/types/UserVerificationApplicationTypes';
import {mapGuildVerificationApplicationToResponse} from '@app/api/guild/controllers/GuildVerificationController';
import type {GuildService} from '@app/api/guild/services/GuildService';
import {requireAdminACL} from '@app/api/middleware/AdminMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {OpenAPI} from '@app/api/middleware/ResponseTypeMiddleware';
import type {User} from '@app/api/models/User';
import {RateLimitConfigs} from '@app/api/RateLimitConfig';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {mapUserVerificationApplicationToResponse} from '@app/api/user/controllers/UserVerificationController';
import type {UserRepository} from '@app/api/user/repositories/UserRepository';
import {Validator} from '@app/api/Validator';
import {AdminACLs} from '@larixy/constants/src/AdminACLs';
import {VerificationApplicationStatus} from '@larixy/constants/src/VerificationConstants';
import {GuildIdParam, UserIdParam} from '@larixy/schema/src/domains/common/CommonParamSchemas';
import {
	GuildVerificationApplicationResponse,
	UserVerificationApplicationResponse,
	VerificationAdminApplicationUpdateRequest,
	VerificationAdminGuildApplicationListResponse,
	VerificationAdminUserApplicationListResponse,
} from '@larixy/schema/src/domains/verification/VerificationSchemas';

interface GuildEnrichment {
	name: string;
	icon: string | null;
	owner_id: string;
	owner_username: string | null;
	owner_global_name: string | null;
	owner_discriminator: string | null;
	member_count: number;
}

async function enrichGuilds(
	rows: ReadonlyArray<GuildVerificationApplicationRow>,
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
		});
	}
	return map;
}

function mapAdminGuildResponse(row: GuildVerificationApplicationRow, enrichment: GuildEnrichment | undefined) {
	return {
		...mapGuildVerificationApplicationToResponse(row),
		guild_name: enrichment?.name ?? '(unknown guild)',
		guild_icon: enrichment?.icon ?? null,
		guild_owner_id: enrichment?.owner_id ?? '0',
		guild_owner_username: enrichment?.owner_username ?? null,
		guild_owner_global_name: enrichment?.owner_global_name ?? null,
		guild_owner_discriminator: enrichment?.owner_discriminator ?? null,
		guild_member_count: enrichment?.member_count ?? 0,
	};
}

function mapAdminUserResponse(row: UserVerificationApplicationRow, user: User | undefined) {
	return {
		...mapUserVerificationApplicationToResponse(row),
		user_username: user?.username ?? null,
		user_global_name: user?.globalName ?? null,
		user_discriminator: user ? String(user.discriminator).padStart(4, '0') : null,
		user_avatar: user?.avatarHash ?? null,
	};
}

export function VerificationAdminController(app: HonoApp) {
	app.get(
		'/admin/verification/applications',
		RateLimitMiddleware(RateLimitConfigs.VERIFICATION_ADMIN_LIST),
		requireAdminACL(AdminACLs.DISCOVERY_REVIEW),
		OpenAPI({
			operationId: 'list_admin_verification_applications',
			summary: 'List guild verification applications',
			description:
				'Returns every pending guild verification application, enriched with guild metadata. No pagination. Requires DISCOVERY_REVIEW permission.',
			responseSchema: VerificationAdminGuildApplicationListResponse,
			statusCode: 200,
			security: 'adminApiKey',
			tags: 'Admin',
		}),
		async (ctx) => {
			const rows = await ctx
				.get('guildVerificationService')
				.listByStatus({status: VerificationApplicationStatus.PENDING});
			const enrichment = await enrichGuilds(rows, ctx.get('guildService'), ctx.get('userRepository'));
			await recordAdminRead(ctx, {
				targetType: 'guild',
				targetId: 0n,
				action: AdminAuditReadActions.LIST_VERIFICATION_APPLICATIONS,
				metadata: {result_count: rows.length},
			});
			return ctx.json(rows.map((row) => mapAdminGuildResponse(row, enrichment.get(row.guild_id.toString()))));
		},
	);
	app.get(
		'/admin/verification/user-applications',
		RateLimitMiddleware(RateLimitConfigs.VERIFICATION_ADMIN_LIST),
		requireAdminACL(AdminACLs.DISCOVERY_REVIEW),
		OpenAPI({
			operationId: 'list_admin_verification_user_applications',
			summary: 'List account verification applications',
			description:
				'Returns every pending account verification application, enriched with account metadata. No pagination. Requires DISCOVERY_REVIEW permission.',
			responseSchema: VerificationAdminUserApplicationListResponse,
			statusCode: 200,
			security: 'adminApiKey',
			tags: 'Admin',
		}),
		async (ctx) => {
			const rows = await ctx
				.get('userVerificationService')
				.listByStatus({status: VerificationApplicationStatus.PENDING});
			const users = await ctx.get('userRepository').listUsers(rows.map((row) => row.user_id));
			const userMap = new Map<string, User>();
			for (const user of users) {
				userMap.set(user.id.toString(), user);
			}
			await recordAdminRead(ctx, {
				targetType: 'user',
				targetId: 0n,
				action: AdminAuditReadActions.LIST_VERIFICATION_USER_APPLICATIONS,
				metadata: {result_count: rows.length},
			});
			return ctx.json(rows.map((row) => mapAdminUserResponse(row, userMap.get(row.user_id.toString()))));
		},
	);
	app.patch(
		'/admin/verification/applications/:guild_id',
		RateLimitMiddleware(RateLimitConfigs.VERIFICATION_ADMIN_ACTION),
		requireAdminACL(AdminACLs.DISCOVERY_REVIEW),
		Validator('param', GuildIdParam),
		Validator('json', VerificationAdminApplicationUpdateRequest),
		OpenAPI({
			operationId: 'update_admin_verification_application',
			summary: 'Review guild verification application',
			description:
				'Approve or reject a pending guild verification application. Approving grants the VERIFIED guild feature. Requires DISCOVERY_REVIEW permission.',
			responseSchema: GuildVerificationApplicationResponse,
			statusCode: 200,
			security: 'adminApiKey',
			tags: 'Admin',
		}),
		async (ctx) => {
			const {guild_id} = ctx.req.valid('param');
			const guildId = createGuildID(guild_id);
			const data = ctx.req.valid('json');
			const adminUserId = ctx.get('adminUserId');
			const approved = data.status === VerificationApplicationStatus.APPROVED;
			const row = approved
				? await ctx.get('guildVerificationService').approve({guildId, adminUserId, reason: data.reason})
				: await ctx.get('guildVerificationService').reject({guildId, adminUserId, reason: data.reason});
			await recordAdminWrite(ctx, {
				targetType: 'guild',
				targetId: guildId,
				action: approved ? 'approve_verification_application' : 'reject_verification_application',
				metadata: {status: data.status},
			});
			return ctx.json(mapGuildVerificationApplicationToResponse(row));
		},
	);
	app.patch(
		'/admin/verification/user-applications/:user_id',
		RateLimitMiddleware(RateLimitConfigs.VERIFICATION_ADMIN_ACTION),
		requireAdminACL(AdminACLs.DISCOVERY_REVIEW),
		Validator('param', UserIdParam),
		Validator('json', VerificationAdminApplicationUpdateRequest),
		OpenAPI({
			operationId: 'update_admin_verification_user_application',
			summary: 'Review account verification application',
			description:
				'Approve or reject a pending account verification application. Approving grants the VERIFIED user flag and profile badge. Requires DISCOVERY_REVIEW permission.',
			responseSchema: UserVerificationApplicationResponse,
			statusCode: 200,
			security: 'adminApiKey',
			tags: 'Admin',
		}),
		async (ctx) => {
			const {user_id} = ctx.req.valid('param');
			const userId = createUserID(user_id);
			const data = ctx.req.valid('json');
			const adminUserId = ctx.get('adminUserId');
			const approved = data.status === VerificationApplicationStatus.APPROVED;
			const row = approved
				? await ctx.get('userVerificationService').approve({userId, adminUserId, reason: data.reason})
				: await ctx.get('userVerificationService').reject({userId, adminUserId, reason: data.reason});
			await recordAdminWrite(ctx, {
				targetType: 'user',
				targetId: userId,
				action: approved ? 'approve_verification_user_application' : 'reject_verification_user_application',
				metadata: {status: data.status},
			});
			return ctx.json(mapUserVerificationApplicationToResponse(row));
		},
	);
}
