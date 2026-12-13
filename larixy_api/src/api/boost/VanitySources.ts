// SPDX-License-Identifier: AGPL-3.0-or-later

import {vanityCodeToInviteCode} from '@app/api/BrandedTypes';
import {addVanitySource, inferLegacyVanitySource, removeVanitySource} from '@app/api/boost/BoostLogic';
import type {BoostRepository} from '@app/api/boost/BoostRepository';
import type {GuildBoostStateRow} from '@app/api/database/types/BoostTypes';
import type {GuildRepository} from '@app/api/guild/repositories/GuildRepository';
import type {InviteRepository} from '@app/api/invite/InviteRepository';
import type {Guild} from '@app/api/models/Guild';
import type {VanitySource} from '@larixy/constants/src/BoostConstants';
import {GuildFeatures} from '@larixy/constants/src/GuildConstants';

export interface VanitySourceDeps {
	boostRepository: BoostRepository;
	guildRepository: GuildRepository;
	inviteRepository: InviteRepository;
}

export function defaultGuildBoostState(guildId: GuildBoostStateRow['guild_id'], now: Date): GuildBoostStateRow {
	return {
		guild_id: guildId,
		boost_count: 0,
		tag_unlocked_at: null,
		vanity_unlocked_at: null,
		vanity_grace_until: null,
		vanity_sources: null,
		tag_text: null,
		tag_icon: null,
		tag_updated_at: null,
		booster_role_id: null,
		updated_at: now,
	};
}

/**
 * Recorded vanity sources for a guild, backfilling the origin of a
 * vanity granted before boosts existed: a guild holding VANITY_URL
 * with no recorded sources gets its inferred origin (partner,
 * verified or manual) so a recalculation or a Partner withdrawal can
 * never strip a vanity that another path granted.
 */
export function backfilledVanitySources(state: GuildBoostStateRow | null, guild: Guild): Array<string> {
	const recorded = state?.vanity_sources ? Array.from(state.vanity_sources) : [];
	if (recorded.length === 0 && guild.features.has(GuildFeatures.VANITY_URL)) {
		return [inferLegacyVanitySource(guild.features)];
	}
	return recorded;
}

/**
 * Makes the guild row match the source list: VANITY_URL present if and
 * only if some source grants it, and the claimed code released (invite
 * deleted, vanity_url_code cleared) only when the list empties.
 * Returns the guild, updated when anything changed.
 */
export async function syncGuildVanityFeature(
	deps: VanitySourceDeps,
	guild: Guild,
	sources: ReadonlyArray<string>,
): Promise<Guild> {
	const features = new Set(guild.features);
	const shouldHaveFeature = sources.length > 0;
	const hasFeature = features.has(GuildFeatures.VANITY_URL);
	if (shouldHaveFeature && !hasFeature) {
		features.add(GuildFeatures.VANITY_URL);
	} else if (!shouldHaveFeature && hasFeature) {
		features.delete(GuildFeatures.VANITY_URL);
	}
	const releaseCode = !shouldHaveFeature && guild.vanityUrlCode != null;
	if (features.size === guild.features.size && hasFeature === shouldHaveFeature && !releaseCode) {
		return guild;
	}
	if (releaseCode && guild.vanityUrlCode != null) {
		await deps.inviteRepository.releaseVanityInvite(vanityCodeToInviteCode(guild.vanityUrlCode), guild.id);
	}
	return deps.guildRepository.upsertPartial(
		guild.id,
		{
			features,
			...(releaseCode ? {vanity_url_code: null} : {}),
		},
		guild.toRow(),
	);
}

/**
 * Adds or removes one vanity origin (partner approval/withdrawal,
 * admin grant/removal) without touching the others, persists the
 * state row, and syncs the feature/code. Callers dispatch GUILD_UPDATE
 * with the returned guild.
 */
export async function changeVanitySource(
	deps: VanitySourceDeps,
	guild: Guild,
	source: VanitySource,
	present: boolean,
	now: Date = new Date(),
): Promise<Guild> {
	const existing = await deps.boostRepository.findGuildState(guild.id);
	const state = existing ?? defaultGuildBoostState(guild.id, now);
	const before = backfilledVanitySources(existing, guild);
	const sources = present ? addVanitySource(before, source) : removeVanitySource(before, source);
	await deps.boostRepository.upsertGuildState({
		...state,
		vanity_sources: sources.length > 0 ? new Set(sources) : null,
		updated_at: now,
	});
	return syncGuildVanityFeature(deps, guild, sources);
}
