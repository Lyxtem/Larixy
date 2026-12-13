// SPDX-License-Identifier: AGPL-3.0-or-later

import {mapGuildToAdminResponse} from '@app/api/admin/models/GuildTypes';
import type {AdminAuditService} from '@app/api/admin/services/AdminAuditService';
import type {AdminGuildUpdatePropagator} from '@app/api/admin/services/guild/AdminGuildUpdatePropagator';
import {
	createGuildID,
	createInviteCode,
	createVanityURLCode,
	type UserID,
	vanityCodeToInviteCode,
} from '@app/api/BrandedTypes';
import {BoostRepository} from '@app/api/boost/BoostRepository';
import {changeVanitySource} from '@app/api/boost/VanitySources';
import type {GuildRepository} from '@app/api/guild/repositories/GuildRepository';
import {enqueueEndGuildVisitsForCode} from '@app/api/guild/visits/GuildVisitLifecycle';
import type {InviteRepository} from '@app/api/invite/InviteRepository';
import {VanitySources} from '@larixy/constants/src/BoostConstants';
import {ValidationErrorCodes} from '@larixy/constants/src/ValidationErrorCodes';
import {InputValidationError} from '@larixy/errors/src/domains/core/InputValidationError';
import {UnknownGuildError} from '@larixy/errors/src/domains/guild/UnknownGuildError';
import type {UpdateGuildVanityRequest} from '@larixy/schema/src/domains/admin/AdminGuildSchemas';

interface AdminGuildVanityServiceDeps {
	guildRepository: GuildRepository;
	inviteRepository: InviteRepository;
	auditService: AdminAuditService;
	updatePropagator: AdminGuildUpdatePropagator;
}

export class AdminGuildVanityService {
	constructor(private readonly deps: AdminGuildVanityServiceDeps) {}

	async updateGuildVanity(data: UpdateGuildVanityRequest, adminUserId: UserID, auditLogReason: string | null) {
		const {guildRepository, inviteRepository, auditService, updatePropagator} = this.deps;
		const guildId = createGuildID(data.guild_id);
		const guild = await guildRepository.findUnique(guildId);
		if (!guild) {
			throw new UnknownGuildError();
		}
		const oldVanity = guild.vanityUrlCode;
		if (data.vanity_url_code) {
			const inviteCode = createInviteCode(data.vanity_url_code);
			const claimed = await inviteRepository.claimVanityInvite(inviteCode, guildId);
			if (!claimed) {
				throw InputValidationError.fromCode('vanity_url_code', ValidationErrorCodes.THIS_VANITY_URL_IS_ALREADY_TAKEN);
			}
			if (oldVanity) {
				await inviteRepository.releaseVanityInvite(vanityCodeToInviteCode(oldVanity), guildId);
				await enqueueEndGuildVisitsForCode(guildId, vanityCodeToInviteCode(oldVanity));
			}
		} else if (oldVanity) {
			await inviteRepository.releaseVanityInvite(vanityCodeToInviteCode(oldVanity), guildId);
			await enqueueEndGuildVisitsForCode(guildId, vanityCodeToInviteCode(oldVanity));
		}
		const codeUpdatedGuild = await guildRepository.upsertPartial(
			guildId,
			{vanity_url_code: data.vanity_url_code ? createVanityURLCode(data.vanity_url_code) : null},
			guild.toRow(),
		);
		// An admin grant is the manual vanity origin; clearing the code
		// removes only that origin, so a vanity also held via Partner,
		// verification or boosts keeps its feature.
		const updatedGuild = await changeVanitySource(
			{boostRepository: new BoostRepository(), guildRepository, inviteRepository},
			codeUpdatedGuild,
			VanitySources.MANUAL,
			Boolean(data.vanity_url_code),
		);
		await updatePropagator.dispatchGuildUpdate(guildId, updatedGuild);
		await auditService.createAuditLog({
			adminUserId,
			targetType: 'guild',
			targetId: BigInt(guildId),
			action: 'update_vanity',
			auditLogReason,
			metadata: new Map([
				['old_vanity', oldVanity ?? ''],
				['new_vanity', data.vanity_url_code ?? ''],
			]),
		});
		return {
			guild: mapGuildToAdminResponse(updatedGuild),
		};
	}
}
