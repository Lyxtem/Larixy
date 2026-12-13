// SPDX-License-Identifier: AGPL-3.0-or-later

import {describe, expect, it} from 'vitest';
import {
	addVanitySource,
	BOOST_DAY_MS,
	boostLevelForCount,
	canMoveSlot,
	exceedsPerGuildCap,
	inferLegacyVanitySource,
	isExtraSlotPeriodExpired,
	removeVanitySource,
	resolvePrimaryGuildTag,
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

describe('per-user-per-guild cap', () => {
	const slot = (slotId: string, userId: string) => ({
		slot_id: slotId,
		user_id: userId,
		status: 'active',
		guild_id: '9',
		current_period_end: null,
	});

	it('allows 2 boosts from the same user and blocks the third', () => {
		const guildSlots = [slot('a', '7'), slot('b', '7'), slot('c', '8')];
		expect(exceedsPerGuildCap({guildSlots, userId: '7', movingSlotId: 'new', now: NOW})).toBe(true);
		expect(exceedsPerGuildCap({guildSlots, userId: '8', movingSlotId: 'new', now: NOW})).toBe(false);
		expect(exceedsPerGuildCap({guildSlots: [slot('a', '7')], userId: '7', movingSlotId: 'new', now: NOW})).toBe(false);
	});

	it('does not count the moving slot against itself', () => {
		const guildSlots = [slot('a', '7'), slot('b', '7')];
		expect(exceedsPerGuildCap({guildSlots, userId: '7', movingSlotId: 'a', now: NOW})).toBe(false);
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
