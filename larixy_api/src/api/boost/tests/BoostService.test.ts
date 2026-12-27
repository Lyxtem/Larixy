// SPDX-License-Identifier: AGPL-3.0-or-later

import {describe, expect, it} from 'vitest';
import {createGuildID, createUserID} from '../../BrandedTypes';
import type {BoostEventRow, BoostSlotRow, GuildBoostStateRow} from '../../database/types/BoostTypes';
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
const premiumUser = {
	id: USER_ID,
	isBot: false,
	premiumFlags: 0,
	premiumType: 1,
	premiumSince: new Date('2026-11-22T00:00:00.000Z'),
	premiumUntil: new Date('2027-01-22T00:00:00.000Z'),
	premiumGiftExtensionEndsAt: null,
	premiumGraceEndsAt: null,
	premiumBillingCycle: 'monthly',
	premiumStreakStartedAt: null,
	premiumStreakPaidUntil: null,
	toRow: () => ({}),
} as never;

function makeService() {
	const slots = new Map<string, BoostSlotRow>();
	const events: Array<BoostEventRow> = [];
	const releasedVanity: Array<string> = [];
	let guildState: GuildBoostStateRow | null = null;
	let nextId = 1000;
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
		vanityUrlCode: null as string | null,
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
			listSlotsByUser: async (userId: typeof USER_ID) => [...slots.values()].filter((slot) => slot.user_id === userId),
			listSlotsByGuild: async (guildId: typeof GUILD_ID) =>
				[...slots.values()].filter((slot) => slot.guild_id === guildId),
			findGuildState: async () => guildState,
			upsertGuildState: async (state: GuildBoostStateRow) => {
				guildState = state;
			},
			listAllSlots: async () => [...slots.values()],
			listAllGuildStates: async () => (guildState ? [guildState] : []),
			appendBoostEvents: async (rows: Array<BoostEventRow>) => {
				events.push(...rows);
			},
			listBoostEventsByUser: async (userId: typeof USER_ID) => events.filter((event) => event.user_id === userId),
		} as never,
		guildRepository: {
			findUnique: async () => guild,
			listUserGuilds: async () => [guild],
			getMember: async () => member,
			getRole: async () => null,
			upsertRole: async (role: unknown) => role,
			upsertMember: async () => member,
			upsertPartial: async (_guildId: unknown, partial: {features?: Set<string>; vanity_url_code?: string | null}) => {
				if (partial.features) guild.features = partial.features;
				if ('vanity_url_code' in partial) guild.vanityUrlCode = partial.vanity_url_code ?? null;
				return guild;
			},
		} as never,
		inviteRepository: {
			releaseVanityInvite: async (code: string) => {
				releasedVanity.push(code);
			},
		} as never,
		gatewayService: {dispatchGuild: async () => {}} as never,
		userRepository: {
			findUnique: async () => premiumUser,
			patchUpsert: async () => premiumUser,
		} as never,
		generateSlotId: async () => String(nextId++),
	});
	return {
		service,
		slots,
		events,
		releasedVanity,
		guild,
		setGuildState: (state: GuildBoostStateRow | null) => {
			guildState = state;
		},
		guildState: () => guildState,
	};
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

const DAY_MS = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(NOW.getTime() + days * DAY_MS);

function guildStateRow(overrides: Partial<GuildBoostStateRow> = {}): GuildBoostStateRow {
	return {
		guild_id: GUILD_ID,
		boost_count: 7,
		tag_unlocked_at: null,
		vanity_unlocked_at: NOW,
		vanity_grace_until: null,
		vanity_sources: new Set(['boost']),
		tag_text: null,
		tag_icon: null,
		tag_updated_at: null,
		tag_removed_text: null,
		tag_removed_icon: null,
		tag_edit_locked_until: null,
		booster_role_id: null,
		grace_last_used_at: null,
		vanity_reserved_until: null,
		updated_at: NOW,
		...overrides,
	};
}

describe('fase 0 registry and unpaid cutoff', () => {
	it('records applied/removed events with reason and effective date', async () => {
		const {service, slots, events} = makeService();
		slots.set('a', freeSlot('a'));
		await service.moveSlot({user, slotId: 'a', guildId: GUILD_ID, now: NOW});
		await service.moveSlot({user, slotId: 'a', guildId: null, now: daysFromNow(1)});
		expect(events.map((event) => [event.type, event.reason])).toEqual([
			['applied', 'move'],
			['removed', 'manual_remove'],
		]);
		expect(events[0]?.to_guild_id).toBe(GUILD_ID);
		expect(events[1]?.from_guild_id).toBe(GUILD_ID);
		expect(events[1]?.effective_at).toEqual(daysFromNow(1));
	});

	it('sweep expires past_due after the billing grace, effective at the paid date', async () => {
		const {service, slots, events} = makeService();
		slots.set('a', {
			...freeSlot('a'),
			status: 'past_due',
			current_period_end: daysFromNow(-10),
			guild_id: GUILD_ID,
			applied_at: daysFromNow(-40),
		});
		const result = await service.sweep(NOW);
		expect(result.expired_extra_slots).toBe(1);
		expect(slots.get('a')?.status).toBe('expired');
		const expired = events.find((event) => event.type === 'expired');
		// Period end + 3 days, not the sweep date: late detection does
		// not extend the streak or the guild level.
		expect(expired?.effective_at).toEqual(daysFromNow(-7));
		expect(expired?.recorded_at).toEqual(NOW);
		expect(expired?.reason).toBe('billing_lapse');
	});

	it('sweep seeds a backfill event from applied_at for slots without history', async () => {
		const {service, slots, events} = makeService();
		slots.set('a', {...freeSlot('a'), guild_id: GUILD_ID, applied_at: daysFromNow(-90)});
		const first = await service.sweep(NOW);
		expect(first.backfilled_events).toBe(1);
		expect(events[0]?.type).toBe('backfill');
		expect(events[0]?.effective_at).toEqual(daysFromNow(-90));
		const second = await service.sweep(NOW);
		expect(second.backfilled_events).toBe(0);
	});

	it('included slot syncs its counting end and expires effective at paid access end', async () => {
		const {service, slots, events} = makeService();
		const created = await service.ensureIncludedSlot(premiumUser, NOW);
		// Premium until 2027-01-22 plus its own 3-day grace.
		expect(created?.current_period_end).toEqual(new Date('2027-01-25T00:00:00.000Z'));

		const lapsedUser = {
			...(premiumUser as object),
			premiumUntil: daysFromNow(-10),
			premiumGraceEndsAt: daysFromNow(-7),
		} as never;
		const gone = await service.ensureIncludedSlot(lapsedUser, NOW);
		expect(gone).toBeNull();
		expect(slots.get(`included:${USER_ID}`)?.status).toBe('expired');
		const expired = events.find((event) => event.type === 'expired');
		expect(expired?.effective_at).toEqual(new Date('2027-01-25T00:00:00.000Z'));
	});
});

describe('fase 0 grace budget and vanity reserve', () => {
	it('dropping below 7 without budget closes the link but reserves the code', async () => {
		const {service, guild, releasedVanity, setGuildState, guildState} = makeService();
		guild.features = new Set(['VANITY_URL']);
		guild.vanityUrlCode = 'mangavault';
		setGuildState(guildStateRow({grace_last_used_at: daysFromNow(-6)}));
		const state = await service.recalculateGuild(GUILD_ID, {now: NOW});
		expect(state?.vanity_sources).toBeNull();
		expect(state?.vanity_reserved_until).toEqual(daysFromNow(30));
		expect(guild.features.has('VANITY_URL')).toBe(false);
		// Code stays claimed during the reserve: no release.
		expect(releasedVanity).toEqual([]);
		expect(guild.vanityUrlCode).toBe('mangavault');
		expect(guildState()?.grace_last_used_at).toEqual(daysFromNow(-6));
	});

	it('reserve expiry releases the code', async () => {
		const {service, guild, releasedVanity, setGuildState} = makeService();
		guild.vanityUrlCode = 'mangavault';
		setGuildState(
			guildStateRow({
				boost_count: 0,
				vanity_sources: null,
				grace_last_used_at: daysFromNow(-50),
				vanity_reserved_until: daysFromNow(-1),
			}),
		);
		const state = await service.recalculateGuild(GUILD_ID, {now: NOW});
		expect(state?.vanity_reserved_until).toBeNull();
		expect(releasedVanity).toHaveLength(1);
		expect(guild.vanityUrlCode).toBeNull();
	});

	it('a grace running from before the budget counts as consumed at its inferred start', async () => {
		const {service, guild, setGuildState} = makeService();
		guild.features = new Set(['VANITY_URL']);
		guild.vanityUrlCode = 'mangavault';
		setGuildState(guildStateRow({vanity_grace_until: daysFromNow(10), grace_last_used_at: null}));
		const state = await service.recalculateGuild(GUILD_ID, {now: NOW});
		expect(state?.vanity_grace_until).toEqual(daysFromNow(10));
		expect(state?.grace_last_used_at).toEqual(daysFromNow(-4));
	});
});

describe('fase 4 server tag moderation and profile selector', () => {
	function applyBoosts(slots: Map<string, BoostSlotRow>, count: number) {
		for (let i = 0; i < count; i++) {
			slots.set(`boost-${i}`, {...freeSlot(`boost-${i}`), guild_id: GUILD_ID, applied_at: NOW});
		}
	}

	it('allows one tag change per hour per guild, first change free', async () => {
		const {service, slots, guildState} = makeService();
		applyBoosts(slots, 3);
		await service.configureGuildTag({guildId: GUILD_ID, text: 'ANI', icon: '🔥', now: NOW});
		expect(guildState()?.tag_text).toBe('ANI');
		// Same tag again is a no-op, not a change.
		await service.configureGuildTag({guildId: GUILD_ID, text: 'ANI', icon: '🔥', now: NOW});
		await expect(
			service.configureGuildTag({guildId: GUILD_ID, text: 'KAGE', now: new Date(NOW.getTime() + 30 * 60 * 1000)}),
		).rejects.toMatchObject({data: {reason: 'tag_change_cooldown'}});
		const later = await service.configureGuildTag({
			guildId: GUILD_ID,
			text: 'KAGE',
			now: new Date(NOW.getTime() + 61 * 60 * 1000),
		});
		expect(later.text).toBe('KAGE');
	});

	it('staff removal clears the tag, keeps boosts and locks editing 30 days', async () => {
		const {service, slots, guildState, setGuildState} = makeService();
		applyBoosts(slots, 3);
		setGuildState(guildStateRow({boost_count: 3, tag_text: 'ANI', tag_icon: '🔥', tag_updated_at: NOW}));
		const removed = await service.removeGuildTagByStaff({guildId: GUILD_ID, now: NOW});
		expect(removed.removed_text).toBe('ANI');
		expect(guildState()?.tag_text).toBeNull();
		expect(guildState()?.tag_icon).toBeNull();
		expect(guildState()?.boost_count).toBe(3);
		expect(guildState()?.tag_removed_text).toBe('ani');
		expect(guildState()?.tag_edit_locked_until).toEqual(daysFromNow(30));
		// Any edit is locked, even a different innocent tag.
		await expect(
			service.configureGuildTag({guildId: GUILD_ID, text: 'KAGE', now: daysFromNow(1)}),
		).rejects.toMatchObject({data: {reason: 'tag_edit_locked'}});
		// After the lock, configuring works again.
		const restored = await service.configureGuildTag({guildId: GUILD_ID, text: 'KAGE', now: daysFromNow(31)});
		expect(restored.text).toBe('KAGE');
	});

	it('existing offensive tags go to the review queue, untouched', async () => {
		const {service, guildState, setGuildState} = makeService();
		setGuildState(guildStateRow({boost_count: 3, tag_text: 'PUTA', tag_updated_at: NOW}));
		const queue = await service.listGuildTagsForReview();
		expect(queue).toEqual([
			{guild_id: GUILD_ID.toString(), text: 'PUTA', icon: null, boost_count: 3, tag_updated_at: NOW.toISOString()},
		]);
		expect(guildState()?.tag_text).toBe('PUTA');
	});

	it('lists eligible guild tags with the current choice marked', async () => {
		const {service, slots, setGuildState} = makeService();
		applyBoosts(slots, 3);
		setGuildState(guildStateRow({boost_count: 3, tag_text: 'ANI', tag_icon: '🔥', tag_updated_at: NOW}));
		const wearer = {id: USER_ID, primaryGuildId: GUILD_ID} as never;
		const result = await service.listEligibleGuildTags(wearer);
		expect(result.primary_guild_id).toBe(GUILD_ID.toString());
		expect(result.primary_guild_tag).toEqual({guild_id: GUILD_ID.toString(), text: 'ANI', icon: '🔥'});
		expect(result.guilds).toEqual([
			{
				guild_id: GUILD_ID.toString(),
				guild_name: 'MangaVault',
				tag: {guild_id: GUILD_ID.toString(), text: 'ANI', icon: '🔥'},
				selected: true,
			},
		]);
	});
});
