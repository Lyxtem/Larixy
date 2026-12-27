// SPDX-License-Identifier: AGPL-3.0-or-later

import {Endpoints} from '@app/features/app/constants/Endpoints';
import BoostState from '@app/features/boost/state/BoostState';
import {http} from '@app/features/platform/transport/RestTransport';
import {Logger} from '@app/features/platform/utils/AppLogger';
import {reserveExternalNavigation} from '@app/features/ui/utils/NativeUtils';
import type {
	BoostSlotResponse,
	EligibleGuildTagsResponse,
	GuildBoostsResponse,
	GuildTagResponse,
	PrimaryGuildResponse,
	UserBoostsResponse,
} from '@larixy/schema/src/domains/premium/BoostSchemas';
import type {UrlResponse} from '@larixy/schema/src/domains/premium/PremiumSchemas';

const logger = new Logger('Boosts');

/** The current user's boost slots, primary guild choice and extra-boost offer. */
export async function fetchUserBoosts(): Promise<UserBoostsResponse> {
	const response = await http.get<UserBoostsResponse>(Endpoints.USER_BOOSTS);
	BoostState.setUserBoosts(response.body);
	return response.body;
}

/** One guild's boost count, level, boosters, vanity grace and tag. Members only. */
export async function fetchGuildBoosts(guildId: string): Promise<GuildBoostsResponse> {
	const response = await http.get<GuildBoostsResponse>(Endpoints.GUILD_BOOSTS(guildId));
	BoostState.setGuildBoosts(response.body);
	return response.body;
}

/**
 * Applies, moves or removes (guildId null) one boost slot, then
 * refreshes the cached user and guild summaries it touched.
 */
export async function moveBoostSlot(slotId: string, guildId: string | null): Promise<BoostSlotResponse> {
	const previousGuildId = BoostState.userBoosts?.boosts.find((slot) => slot.slot_id === slotId)?.guild_id ?? null;
	const response = await http.put<BoostSlotResponse>(Endpoints.BOOST_SLOT_GUILD(slotId), {
		body: {guild_id: guildId},
	});
	await refreshAfterSlotChange([previousGuildId, guildId]);
	return response.body;
}

/** Cancels an extra boost subscription at the end of its paid period. */
export async function cancelBoostSlot(slotId: string): Promise<BoostSlotResponse> {
	const response = await http.post<BoostSlotResponse>(Endpoints.BOOST_SLOT_CANCEL(slotId));
	await fetchUserBoosts().catch(() => {});
	return response.body;
}

/**
 * Starts the Polar checkout for extra boosts (quantity in one
 * recurring subscription). Must be called
 * synchronously from the click handler: the checkout tab is reserved
 * inside the click gesture, because opening it after the session
 * request resolves gets popup-blocked. guildId names the guild the
 * boost applies to once paid.
 */
export async function startBoostCheckout(guildId?: string | null, quantity = 1): Promise<void> {
	const pendingCheckout = reserveExternalNavigation();
	try {
		const response = await http.post<UrlResponse>(Endpoints.BOOST_CHECKOUT, {
			body: {...(guildId ? {guild_id: guildId} : {}), quantity},
		});
		await pendingCheckout.open(response.body.url);
		logger.debug('Boost checkout session created', {guildId: guildId ?? null});
	} catch (error) {
		pendingCheckout.cancel();
		logger.error('Failed to start boost checkout', error);
		throw error;
	}
}

/** Configures the guild server tag. Requires MANAGE_GUILD and 3 boosts. */
export async function configureGuildTag(guildId: string, text: string, icon: string | null): Promise<GuildTagResponse> {
	const response = await http.put<GuildTagResponse>(Endpoints.GUILD_BOOST_TAG(guildId), {
		body: {text, icon},
	});
	await fetchGuildBoosts(guildId).catch(() => {});
	return response.body;
}

/** Guilds whose server tag the user may wear, for the profile selector. */
export async function fetchEligibleGuildTags(): Promise<EligibleGuildTagsResponse> {
	const response = await http.get<EligibleGuildTagsResponse>(Endpoints.ELIGIBLE_GUILD_TAGS);
	return response.body;
}

/** Chooses (or clears) the guild whose server tag shows next to your name. */
export async function setPrimaryGuild(guildId: string | null): Promise<PrimaryGuildResponse> {
	const response = await http.put<PrimaryGuildResponse>(Endpoints.PRIMARY_GUILD, {
		body: {guild_id: guildId},
	});
	if (BoostState.userBoosts) {
		BoostState.setUserBoosts({
			...BoostState.userBoosts,
			primary_guild_id: response.body.primary_guild_id,
			primary_guild_tag: response.body.primary_guild_tag,
		});
	}
	return response.body;
}

async function refreshAfterSlotChange(guildIds: Array<string | null>): Promise<void> {
	const distinct = [...new Set(guildIds.filter((guildId): guildId is string => guildId != null))];
	await Promise.allSettled([fetchUserBoosts(), ...distinct.map((guildId) => fetchGuildBoosts(guildId))]);
}
