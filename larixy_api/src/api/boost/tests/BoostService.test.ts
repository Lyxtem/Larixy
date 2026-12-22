// SPDX-License-Identifier: AGPL-3.0-or-later

import {describe, expect, it} from 'vitest';
import {createGuildID, createUserID} from '../../BrandedTypes';
import type {BoostSlotRow, GuildBoostStateRow} from '../../database/types/BoostTypes';
import {BoostService} from '../BoostService';

const NOW = new Date('2026-12-22T19:37:00.000Z');
const USER_ID = createUserID(7n);
const GUILD_ID = createGuildID(9n);

/**
 * In-memory fakes for the repositories BoostService touches. There is
 * no per-user-per-guild cap (decision by Lyxtem, 2026-12-22): these
 * tests pin that a third and fourth boost from the same user land in
 * the same guild, both when applied by hand and when a multi-boost
 * purchase auto-applies.
 */
function makeService() {
	const slots = new Map<string, BoostSlotRow>();
	let guildState: GuildBoostStateRow | null = null;
	const guild = {
		id: GUILD_ID,
		ownerId: USER_ID,
		name: 'MangaVault',
		features: new Set<string>(),
		badgeIds: new Set<bigint>(),
		iconHash: null,
		bannerHash: null,
		splashHash: null,
		embedSplashHash: null,
		splashCardAlignment: null,
		vanityUrlCode: null,
		systemChannelId: null,
		systemChannelFlags: 0,
		rulesChannelId: null,
		afkChannelId: null,
		afkTimeout: 0,
		verificationLevel: 0,
		mfaLevel: 0,
		nsfwLevel: 0,
		nsfw: false,
		contentWarningLevel: 0,
		contentWarningText: null,
		explicitContentFilter: 0,
		defaultMessageNotifications: 0,
		disabledOperations: null,
		messageHistoryCutoff: null,
		toRow: () => ({}),
	};
	const member = {roleIds: new Set<bigint>(), toRow: () => ({})};
	const service = new BoostService({
		boostRepository: {
			findSlot: async (slotId: string) => slots.get(slotId) ?? null,
			upsertSlot: async (row: BoostSlotRow) => {
				slots.set(row.slot_id, row);
			},
			listSlotsByUser: async (userId: typeof USER_ID) =>
				[...slots.values()].filter((slot) => slot.user_id === userId),
			listSlotsByGuild: async (guildId: typeof GUILD_ID) =>
				[...slots.values()].filter((slot) => slot.guild_id === guildId),
			findGuildState: async () => guildState,
			upsertGuildState: async (state: GuildBoostStateRow) => {
				guildState = state;
			},
		} as never,
		guildRepository: {
			findUnique: async () => guild,
			getMember: async () => member,
			getRole: async () => null,
			upsertRole: async (role: unknown) => role,
			upsertMember: async () => member,
			upsertPartial: async (_guildId: unknown, partial: {features?: Set<string>}) => ({
				...guild,
				features: partial.features ?? guild.features,
			}),
		} as never,
		inviteRepository: {releaseVanityInvite: async () => {}} as never,
		gatewayService: {dispatchGuild: async () => {}} as never,
		userRepository: {} as never,
		generateSlotId: async () => '123456789',
	});
	return {service, slots, guildState: () => guildState};
}

function freeSlot(slotId: string): BoostSlotRow {
	return {
		slot_id: slotId,
		user_id: USER_ID,
		source: 'extra_subscription',
		polar_subscription_id: `sub-${slotId}`,
		status: 'active',
		current_period_end: null,
		guild_id: null,
		applied_at: null,
		last_moved_at: null,
		created_at: NOW,
		updated_at: NOW,
	};
}

const user = {id: USER_ID} as never;

describe('no per-user-per-guild cap', () => {
	it('applies a third and fourth boost from the same user to the same guild', async () => {
		const {service, slots, guildState} = makeService();
		for (const slotId of ['a', 'b', 'c', 'd']) {
			slots.set(slotId, freeSlot(slotId));
		}
		for (const slotId of ['a', 'b', 'c', 'd']) {
			const moved = await service.moveSlot({user, slotId, guildId: GUILD_ID, now: NOW});
			expect(moved.guild_id).toBe(GUILD_ID);
		}
		expect(guildState()?.boost_count).toBe(4);
	});

	it('auto-applies every slot of a multi-boost purchase to the checkout guild', async () => {
		const {service, guildState} = makeService();
		const created = await service.syncExtraSlots({
			userId: USER_ID,
			polarSubscriptionId: 'sub-multi',
			status: 'active',
			currentPeriodEnd: null,
			applyGuildId: GUILD_ID,
			quantity: 5,
			now: NOW,
		});
		expect(created).toHaveLength(5);
		expect(created.every((slot) => slot.guild_id === GUILD_ID)).toBe(true);
		expect(guildState()?.boost_count).toBe(5);
	});
});
