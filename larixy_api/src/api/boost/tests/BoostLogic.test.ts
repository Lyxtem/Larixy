// SPDX-License-Identifier: AGPL-3.0-or-later

import {describe, expect, it} from 'vitest';
import {
	addVanitySource,
	BOOST_DAY_MS,
	boostLevelForCount,
	canMoveSlot,
	graceAvailableAt,
	inferLegacyVanitySource,
	isExtraSlotPeriodExpired,
	normalizeServerTagText,
	removeVanitySource,
	resolvePrimaryGuildTag,
	serverTagMatchesModerationFilter,
	slotCountingEndsAt,
	slotCountsTowardGuild,
	validateServerTag,
	vanityGraceTransition,
} from '../BoostLogic';

const NOW = new Date('2026-12-12T12:00:00.000Z');
const daysFromNow = (days: number) => new Date(NOW.getTime() + days * BOOST_DAY_MS);

describe('boost levels', () => {
	it('unlocks the tag at 3 and the vanity at 7', () => {
		expect(boostLevelForCount(0)).toBe(0);
		expect(boostLevelForCount(2)).toBe(0);
		expect(boostLevelForCount(3)).toBe(1);
		expect(boostLevelForCount(6)).toBe(1);
		expect(boostLevelForCount(7)).toBe(2);
		expect(boostLevelForCount(20)).toBe(2);
	});
});

describe('slot counting', () => {
	it('past_due still counts while the payment retries, even past period end', () => {
		expect(slotCountsTowardGuild({status: 'past_due', guild_id: '1', current_period_end: daysFromNow(-2)}, NOW)).toBe(
			true,
		);
		expect(isExtraSlotPeriodExpired({status: 'past_due', current_period_end: daysFromNow(-2)}, NOW)).toBe(false);
	});

	it('cancel_at_period_end counts until the period ends, then stops', () => {
		expect(
			slotCountsTowardGuild({status: 'cancel_at_period_end', guild_id: '1', current_period_end: daysFromNow(5)}, NOW),
		).toBe(true);
		expect(
			slotCountsTowardGuild({status: 'cancel_at_period_end', guild_id: '1', current_period_end: daysFromNow(-1)}, NOW),
		).toBe(false);
	});

	it('past_due stops counting 3 days after the paid period ends, webhook or not', () => {
		const slot = {status: 'past_due', guild_id: '1', current_period_end: daysFromNow(-3)};
		expect(slotCountingEndsAt(slot)).toEqual(NOW);
		expect(slotCountsTowardGuild(slot, NOW)).toBe(false);
		expect(isExtraSlotPeriodExpired(slot, NOW)).toBe(true);
		const withinGrace = {status: 'past_due', guild_id: '1', current_period_end: daysFromNow(-2)};
		expect(slotCountsTowardGuild(withinGrace, NOW)).toBe(true);
		expect(isExtraSlotPeriodExpired(withinGrace, NOW)).toBe(false);
	});

	it('expired and unapplied slots never count', () => {
		expect(slotCountsTowardGuild({status: 'expired', guild_id: '1', current_period_end: null}, NOW)).toBe(false);
		expect(slotCountsTowardGuild({status: 'active', guild_id: null, current_period_end: null}, NOW)).toBe(false);
	});
});

describe('3-day move rule', () => {
	it('first application never waits and removing never waits', () => {
		expect(canMoveSlot({lastMovedAt: null, currentGuildId: null, targetGuildId: '1', now: NOW}).allowed).toBe(true);
		expect(canMoveSlot({lastMovedAt: NOW, currentGuildId: '1', targetGuildId: null, now: NOW}).allowed).toBe(true);
	});

	it('blocks moving to another guild for 3 days from the last move', () => {
		const decision = canMoveSlot({
			lastMovedAt: daysFromNow(-1),
			currentGuildId: '1',
			targetGuildId: '2',
			now: NOW,
		});
		expect(decision.allowed).toBe(false);
		expect(decision.retry_at).toEqual(daysFromNow(2));
		expect(canMoveSlot({lastMovedAt: daysFromNow(-3), currentGuildId: '1', targetGuildId: '2', now: NOW}).allowed).toBe(
			true,
		);
	});

	it('removing does not skip the wait: unapplied slots still cool down', () => {
		// Applied to guild 1 yesterday, removed today (last_moved_at kept):
		// applying anywhere else still waits out the 3 days.
		const decision = canMoveSlot({
			lastMovedAt: daysFromNow(-1),
			currentGuildId: null,
			targetGuildId: '2',
			now: NOW,
		});
		expect(decision.allowed).toBe(false);
		expect(decision.retry_at).toEqual(daysFromNow(2));
	});

	it('re-applying to the same guild is a no-op and always allowed', () => {
		expect(canMoveSlot({lastMovedAt: NOW, currentGuildId: '1', targetGuildId: '1', now: NOW}).allowed).toBe(true);
	});
});

describe('vanity grace', () => {
	it('grants the boost source at 7 and cancels any grace', () => {
		const transition = vanityGraceTransition({
			boostCount: 7,
			sources: ['partner'],
			graceUntil: daysFromNow(3),
			now: NOW,
		});
		expect(transition.action).toBe('grant_boost_source');
		expect(transition.sources.sort()).toEqual(['boost', 'partner']);
		expect(transition.grace_until).toBeNull();
	});

	it('starts a 14-day grace when dropping below 7, keeping the source', () => {
		const transition = vanityGraceTransition({
			boostCount: 6,
			sources: ['boost'],
			graceUntil: null,
			now: NOW,
		});
		expect(transition.action).toBe('start_grace');
		expect(transition.sources).toEqual(['boost']);
		expect(transition.grace_until).toEqual(daysFromNow(14));
	});

	it('keeps the vanity while grace runs and removes only boost when it expires', () => {
		const inGrace = vanityGraceTransition({
			boostCount: 6,
			sources: ['boost', 'partner'],
			graceUntil: daysFromNow(1),
			now: NOW,
		});
		expect(inGrace.action).toBe('in_grace');
		expect(inGrace.sources.sort()).toEqual(['boost', 'partner']);

		const expired = vanityGraceTransition({
			boostCount: 6,
			sources: ['boost', 'partner'],
			graceUntil: daysFromNow(-1),
			now: NOW,
		});
		expect(expired.action).toBe('expire_grace');
		// Partner keeps the vanity: the list never empties.
		expect(expired.sources).toEqual(['partner']);
		expect(expired.grace_until).toBeNull();
	});

	it('below 7 without the boost source there is no grace to run', () => {
		const transition = vanityGraceTransition({
			boostCount: 0,
			sources: ['manual'],
			graceUntil: daysFromNow(5),
			now: NOW,
		});
		expect(transition.action).toBe('none');
		expect(transition.sources).toEqual(['manual']);
		expect(transition.grace_until).toBeNull();
	});
});

describe('grace budget: one grace every 30 days per guild', () => {
	it('consumes the budget when grace starts and recovering does not refund it', () => {
		const start = vanityGraceTransition({
			boostCount: 6,
			sources: ['boost'],
			graceUntil: null,
			graceLastUsedAt: null,
			now: NOW,
		});
		expect(start.action).toBe('start_grace');
		expect(start.grace_last_used_at).toEqual(NOW);

		const recovered = vanityGraceTransition({
			boostCount: 7,
			sources: start.sources,
			graceUntil: start.grace_until,
			graceLastUsedAt: start.grace_last_used_at,
			now: daysFromNow(3),
		});
		expect(recovered.grace_until).toBeNull();
		expect(recovered.grace_last_used_at).toEqual(NOW);
	});

	it('the A/B alternation loses the vanity on the second drop inside 30 days', () => {
		// Day 0: A drops to 6, grace starts, budget consumed.
		const drop = vanityGraceTransition({
			boostCount: 6,
			sources: ['boost'],
			graceUntil: null,
			graceLastUsedAt: null,
			now: NOW,
		});
		// Day 3: the slot returns, A is back at 7, grace cancels.
		const back = vanityGraceTransition({
			boostCount: 7,
			sources: drop.sources,
			graceUntil: drop.grace_until,
			graceLastUsedAt: drop.grace_last_used_at,
			now: daysFromNow(3),
		});
		// Day 6: the slot leaves again. No second grace: immediate drop
		// to reserve, so alternating cannot keep both vanities alive.
		const secondDrop = vanityGraceTransition({
			boostCount: 6,
			sources: back.sources,
			graceUntil: back.grace_until,
			graceLastUsedAt: back.grace_last_used_at,
			now: daysFromNow(6),
		});
		expect(secondDrop.action).toBe('drop_no_budget');
		expect(secondDrop.sources).toEqual([]);
		expect(secondDrop.vanity_reserved_until).toEqual(daysFromNow(36));
		expect(graceAvailableAt(secondDrop.grace_last_used_at, daysFromNow(6))).toEqual(daysFromNow(30));
	});

	it('grace is available again on day 30', () => {
		const transition = vanityGraceTransition({
			boostCount: 6,
			sources: ['boost'],
			graceUntil: null,
			graceLastUsedAt: daysFromNow(-30),
			now: NOW,
		});
		expect(transition.action).toBe('start_grace');
		expect(graceAvailableAt(daysFromNow(-30), NOW)).toBeNull();
		expect(graceAvailableAt(daysFromNow(-29), NOW)).toEqual(daysFromNow(1));
	});

	it('chained drops inside one grace do not extend it or consume again', () => {
		const inGrace = vanityGraceTransition({
			boostCount: 2,
			sources: ['boost'],
			graceUntil: daysFromNow(10),
			graceLastUsedAt: daysFromNow(-4),
			now: NOW,
		});
		expect(inGrace.action).toBe('in_grace');
		expect(inGrace.grace_until).toEqual(daysFromNow(10));
		expect(inGrace.grace_last_used_at).toEqual(daysFromNow(-4));
	});

	it('reserve counts 30 days from the grace end, even when noticed late', () => {
		const expired = vanityGraceTransition({
			boostCount: 6,
			sources: ['boost'],
			graceUntil: daysFromNow(-20),
			graceLastUsedAt: daysFromNow(-34),
			now: NOW,
		});
		expect(expired.action).toBe('expire_grace');
		expect(expired.vanity_reserved_until).toEqual(daysFromNow(10));

		const inReserve = vanityGraceTransition({
			boostCount: 6,
			sources: [],
			graceUntil: null,
			graceLastUsedAt: daysFromNow(-34),
			vanityReservedUntil: daysFromNow(10),
			now: NOW,
		});
		expect(inReserve.action).toBe('in_reserve');
		expect(inReserve.vanity_reserved_until).toEqual(daysFromNow(10));

		const reserveOver = vanityGraceTransition({
			boostCount: 6,
			sources: [],
			graceUntil: null,
			graceLastUsedAt: daysFromNow(-50),
			vanityReservedUntil: daysFromNow(-1),
			now: NOW,
		});
		expect(reserveOver.action).toBe('reserve_expired');
		expect(reserveOver.vanity_reserved_until).toBeNull();
	});

	it('no reserve while another source keeps the vanity alive', () => {
		const expired = vanityGraceTransition({
			boostCount: 6,
			sources: ['boost', 'partner'],
			graceUntil: daysFromNow(-1),
			graceLastUsedAt: daysFromNow(-15),
			now: NOW,
		});
		expect(expired.sources).toEqual(['partner']);
		expect(expired.vanity_reserved_until).toBeNull();
	});
});

describe('vanity sources', () => {
	it('each path adds and removes only its own source', () => {
		let sources = addVanitySource([], 'partner');
		sources = addVanitySource(sources, 'manual');
		sources = addVanitySource(sources, 'partner');
		expect(sources.sort()).toEqual(['manual', 'partner']);
		sources = removeVanitySource(sources, 'partner');
		expect(sources).toEqual(['manual']);
		sources = removeVanitySource(sources, 'manual');
		expect(sources).toEqual([]);
	});

	it('infers the legacy origin for pre-boost vanities', () => {
		expect(inferLegacyVanitySource(['VANITY_URL', 'PARTNERED'])).toBe('partner');
		expect(inferLegacyVanitySource(['VANITY_URL', 'VERIFIED'])).toBe('verified');
		expect(inferLegacyVanitySource(['VANITY_URL', 'PARTNERED', 'VERIFIED'])).toBe('partner');
		expect(inferLegacyVanitySource(['VANITY_URL'])).toBe('manual');
	});
});

describe('server tag validation', () => {
	it('normalizes text to uppercase and keeps a single emoji icon', () => {
		expect(validateServerTag({text: 'anime', icon: '🔥'})).toEqual({ok: false, reason: 'tag_text_invalid'});
		expect(validateServerTag({text: 'ani', icon: '🔥'})).toEqual({ok: true, text: 'ANI', icon: '🔥'});
		expect(validateServerTag({text: 'KAGE'})).toEqual({ok: true, text: 'KAGE', icon: null});
		expect(validateServerTag({text: '  mv  ', icon: ''})).toEqual({ok: true, text: 'MV', icon: null});
	});

	it('rejects long, spaced and symbol text', () => {
		expect(validateServerTag({text: 'ABCDE'}).ok).toBe(false);
		expect(validateServerTag({text: 'A B'}).ok).toBe(false);
		expect(validateServerTag({text: 'A!'}).ok).toBe(false);
		expect(validateServerTag({text: ''}).ok).toBe(false);
	});

	it('blocks impersonation words', () => {
		expect(validateServerTag({text: 'MOD'})).toEqual({ok: false, reason: 'tag_text_blocked'});
		expect(validateServerTag({text: 'ADM'})).toEqual({ok: true, text: 'ADM', icon: null});
	});

	it('blocks offensive Spanish text as a whole, normalized', () => {
		expect(validateServerTag({text: 'PUTA'})).toEqual({ok: false, reason: 'tag_text_blocked'});
		expect(validateServerTag({text: 'coño'})).toEqual({ok: false, reason: 'tag_text_blocked'});
		expect(validateServerTag({text: 'P0RN'})).toEqual({ok: false, reason: 'tag_text_blocked'});
		expect(validateServerTag({text: 'MMG'})).toEqual({ok: false, reason: 'tag_text_blocked'});
		// Whole text only: innocent tags containing a blocked fragment pass.
		expect(validateServerTag({text: 'PUT'})).toEqual({ok: true, text: 'PUT', icon: null});
		expect(validateServerTag({text: 'K'})).toEqual({ok: true, text: 'K', icon: null});
		expect(normalizeServerTagText('C0Ñ0')).toBe('cono');
	});

	it('blocks offensive icons, including skin-tone variants', () => {
		expect(validateServerTag({text: 'ANI', icon: '🖕'})).toEqual({ok: false, reason: 'tag_icon_blocked'});
		expect(validateServerTag({text: 'ANI', icon: '🖕🏽'})).toEqual({ok: false, reason: 'tag_icon_blocked'});
		expect(validateServerTag({text: 'ANI', icon: '🍆'})).toEqual({ok: false, reason: 'tag_icon_blocked'});
		expect(validateServerTag({text: 'ANI', icon: '🔥'}).ok).toBe(true);
	});

	it('flags existing tags for manual review without matching innocent ones', () => {
		expect(serverTagMatchesModerationFilter({text: 'PUTA', icon: null})).toBe(true);
		expect(serverTagMatchesModerationFilter({text: 'ANI', icon: '🍑'})).toBe(true);
		expect(serverTagMatchesModerationFilter({text: 'ANI', icon: '🔥'})).toBe(false);
		expect(serverTagMatchesModerationFilter({text: null, icon: null})).toBe(false);
	});

	it('rejects non-emoji and multi-emoji icons', () => {
		expect(validateServerTag({text: 'ANI', icon: 'x'}).ok).toBe(false);
		expect(validateServerTag({text: 'ANI', icon: '🔥⭐'}).ok).toBe(false);
		expect(validateServerTag({text: 'ANI', icon: '🇩🇴'}).ok).toBe(true);
	});
});

describe('primary guild tag resolution', () => {
	const live = {boost_count: 3, tag_text: 'ANI', tag_icon: '🔥'};

	it('paints only for members while the guild holds the level', () => {
		expect(resolvePrimaryGuildTag({guildId: '9', isMember: true, state: live})).toEqual({
			guild_id: '9',
			text: 'ANI',
			icon: '🔥',
		});
		expect(resolvePrimaryGuildTag({guildId: '9', isMember: false, state: live})).toBeNull();
		expect(resolvePrimaryGuildTag({guildId: '9', isMember: true, state: {...live, boost_count: 2}})).toBeNull();
		expect(resolvePrimaryGuildTag({guildId: '9', isMember: true, state: {...live, tag_text: null}})).toBeNull();
		expect(resolvePrimaryGuildTag({guildId: '9', isMember: true, state: null})).toBeNull();
	});
});
