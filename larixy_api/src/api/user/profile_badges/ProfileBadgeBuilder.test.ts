// SPDX-License-Identifier: AGPL-3.0-or-later

import {CONTENT_I18N_LOCALE_MESSAGES} from '@app/api/content_i18n/ContentI18nLocales';
import {CONTENT_I18N_MESSAGES} from '@app/api/content_i18n/ContentI18nMessages';
import {
	buildOwnProfileBadges,
	buildProfileBadges,
	type ProfileBadgeInput,
	type ProfileBadgeSubject,
} from '@app/api/user/profile_badges/ProfileBadgeBuilder';
import type {ProfileBadgeEnvironment} from '@app/api/user/profile_badges/ProfileBadgeRegistry';
import type {ProfileBadgeKey} from '@larixy/constants/src/BadgeConstants';
import {PremiumFlags, UserFlags, UserPremiumTypes} from '@larixy/constants/src/UserConstants';
import {describe, expect, test} from 'vitest';

const HOSTED: ProfileBadgeEnvironment = {
	selfHosted: false,
	premiumTieringActive: true,
	productName: 'Larixy',
	premiumName: 'Plutonium',
	premiumInfoUrl: null,
	marketingUrl: 'https://larixy.example',
	mediaUrl: 'https://media.larixy.example',
	customBadges: [],
	builtInImages: {},
};

const OCTOBER = new Date('2026-10-15T12:00:00Z');

function subject(overrides: Partial<ProfileBadgeSubject> = {}): ProfileBadgeSubject {
	return {
		flags: 0n,
		premiumFlags: 0,
		premiumType: null,
		premiumSince: null,
		premiumLifetimeSequence: null,
		premiumStreakStartedAt: null,
		premiumStreakLowerBound: null,
		badgeIds: new Set(),
		hiddenProfileBadges: new Set(),
		badgeOrder: [],
		...overrides,
	};
}

const visionary = (premiumFlags = 0, premiumLifetimeSequence: number | null = 42) =>
	subject({
		premiumType: UserPremiumTypes.LIFETIME,
		premiumSince: OCTOBER,
		premiumLifetimeSequence,
		premiumFlags,
	});

function build(overrides: Partial<ProfileBadgeInput> = {}) {
	return buildProfileBadges({
		user: subject(),
		operatorPass: null,
		locale: 'en-US',
		environment: HOSTED,
		...overrides,
	});
}

const kinds = (overrides: Partial<ProfileBadgeInput> = {}) => build(overrides).map((badge) => badge.kind);

const everything = subject({
	flags: UserFlags.STAFF | UserFlags.PARTNER | UserFlags.BUG_HUNTER,
	premiumType: UserPremiumTypes.SUBSCRIPTION,
	premiumSince: OCTOBER,
});

describe('buildProfileBadges', () => {
	test('a hidden key drops the badge it names, and hiding a held Visionary also drops its mask', () => {
		const hide = (...keys: Array<ProfileBadgeKey>) => new Set(keys);
		expect(kinds({user: {...everything, hiddenProfileBadges: hide('staff', 'bug_hunter')}})).toEqual([
			'partner',
			'plutonium',
		]);
		expect(kinds({user: {...visionary(), hiddenProfileBadges: hide('visionary_number')}})).toEqual(['visionary']);
		const masked = visionary(PremiumFlags.BADGE_MASKED);
		expect(kinds({user: masked})).toEqual(['plutonium']);
		expect(kinds({user: {...masked, hiddenProfileBadges: hide('visionary')}})).toEqual([]);
		expect(kinds({user: {...masked, hiddenProfileBadges: hide('plutonium')}})).toEqual(['plutonium']);
	});

	test('restricted profiles keep only the flag badges', () => {
		expect(kinds({user: everything, restricted: true})).toEqual(['staff', 'partner', 'bug_hunter']);
		expect(kinds({user: visionary(), restricted: true})).toEqual([]);
	});

	test('hidden accounts show nothing', () => {
		expect(build({user: everything, profileHidden: true})).toEqual([]);
	});

	describe('localization', () => {
		test('the date is computed in UTC', () => {
			const user = subject({
				premiumType: UserPremiumTypes.SUBSCRIPTION,
				premiumSince: new Date('2026-10-31T23:30:00Z'),
			});
			expect(build({user})[0]!.label).toBe('Larixy Premium subscriber since October 31, 2026');
		});

		test('every profile badge key is present and keeps its variables in every locale', () => {
			const keys = Object.keys(CONTENT_I18N_MESSAGES).filter((key) => key.startsWith('profile_badge.'));
			expect(keys.length).toBeGreaterThan(0);
			const variables = (template: string) => [...template.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
			for (const [locale, messages] of Object.entries(CONTENT_I18N_LOCALE_MESSAGES)) {
				for (const key of keys) {
					const template = (messages as Record<string, string | undefined>)[key];
					expect(template, `${locale} ${key}`).toBeTypeOf('string');
					if (template === '') continue;
					expect(variables(template!), `${locale} ${key}`).toEqual(
						variables(CONTENT_I18N_MESSAGES[key as keyof typeof CONTENT_I18N_MESSAGES]),
					);
				}
			}
		});

		test('every locale renders every badge without falling back to the key', () => {
			const user = {...everything, premiumType: UserPremiumTypes.LIFETIME, premiumLifetimeSequence: 7};
			for (const locale of Object.keys(CONTENT_I18N_LOCALE_MESSAGES)) {
				const undated = {
					...user,
					premiumFlags: PremiumFlags.BADGE_TIMESTAMP_HIDDEN,
				};
				for (const badge of [...build({user, locale}), ...build({user: undated, locale})]) {
					expect(badge.label.startsWith('profile_badge.'), `${locale} ${badge.kind}`).toBe(false);
				}
			}
		});
	});
});

describe('badge detail content', () => {
	test('flag badges carry a description and exact tenure when the registry proves it', () => {
		const [staff] = build({
			user: subject({flags: UserFlags.STAFF}),
			grantTenure: new Map([['staff', {since: OCTOBER, lowerBound: false}]]),
		});
		expect(staff!.details).toEqual({
			title: 'Larixy Staff',
			lines: ['Given to members of the Larixy team.', 'Held since October 15, 2026'],
		});
	});

	test('backfill tenure reads as a lower bound, never as the grant date', () => {
		const [staff] = build({
			user: subject({flags: UserFlags.STAFF}),
			locale: 'es-419',
			grantTenure: new Map([['staff', {since: OCTOBER, lowerBound: true}]]),
		});
		expect(staff!.details!.lines[0]).toContain('equipo de Larixy');
		expect(staff!.details!.lines[1]).toContain('desde al menos');
	});

	test('without registry tenure no date is invented', () => {
		const [partner] = build({user: subject({flags: UserFlags.PARTNER})});
		expect(partner!.details!.lines).toHaveLength(1);
	});
	test('booster badge carries tier lines and a provisional caption', () => {
		const [booster] = build({
			boosterStreak: {startedAt: new Date('2026-06-15T12:00:00Z'), lowerBound: false},
			now: new Date('2026-12-26T12:00:00Z'),
		});
		expect(booster!.kind).toBe('booster');
		expect(booster!.asset).toBeNull();
		expect(booster!.caption).toBe('6m');
		expect(booster!.details!.lines).toEqual([
			'Given to people who boost a community with an active server boost.',
			'Boosting for 6 months · since June 15, 2026',
			'Next tier in 171 days',
		]);
	});

	test('a hidden booster badge does not travel to other people but stays in own badges', () => {
		const input = {
			user: subject({hiddenProfileBadges: new Set(['booster' as const])}),
			operatorPass: null,
			locale: 'es-419',
			environment: HOSTED,
			boosterStreak: {startedAt: new Date('2026-10-15T12:00:00Z'), lowerBound: true},
			now: new Date('2026-12-26T12:00:00Z'),
		};
		expect(buildProfileBadges(input)).toEqual([]);
		const [own] = buildOwnProfileBadges(input);
		expect(own!.kind).toBe('booster');
		expect(own!.hidden).toBe(true);
		expect(own!.details!.lines[1]).toContain('desde al menos');
		expect(own!.details!.lines[2]).toContain('como máximo');
	});

	test('restricted profiles do not show the booster badge', () => {
		expect(
			kinds({
				restricted: true,
				boosterStreak: {startedAt: OCTOBER, lowerBound: false},
				now: OCTOBER,
			}),
		).toEqual([]);
	});

	test('premium detail gains tier lines from the honest streak', () => {
		const [plutonium] = build({
			user: subject({
				premiumType: UserPremiumTypes.SUBSCRIPTION,
				premiumSince: OCTOBER,
				premiumStreakStartedAt: new Date('2026-01-15T12:00:00Z'),
				premiumStreakLowerBound: false,
			}),
			now: new Date('2026-12-26T12:00:00Z'),
		});
		expect(plutonium!.details!.lines).toEqual([
			'Given to people with an active Larixy Plutonium subscription.',
			'Larixy Plutonium for 11 months · since January 15, 2026',
			'Next tier in 20 days',
		]);
	});

	test('an unmarked legacy premium streak reads as a lower bound', () => {
		const [plutonium] = build({
			user: subject({
				premiumType: UserPremiumTypes.SUBSCRIPTION,
				premiumSince: OCTOBER,
				premiumStreakStartedAt: new Date('2026-10-15T12:00:00Z'),
				premiumStreakLowerBound: null,
			}),
			locale: 'es-419',
			now: new Date('2026-12-26T12:00:00Z'),
		});
		expect(plutonium!.details!.lines[1]).toContain('desde al menos');
		expect(plutonium!.details!.lines[2]).toContain('como máximo');
	});

	test('hiding the premium date hides the streak lines too', () => {
		const [plutonium] = build({
			user: subject({
				premiumType: UserPremiumTypes.SUBSCRIPTION,
				premiumSince: OCTOBER,
				premiumFlags: PremiumFlags.BADGE_TIMESTAMP_HIDDEN,
				premiumStreakStartedAt: new Date('2026-01-15T12:00:00Z'),
				premiumStreakLowerBound: false,
			}),
			now: new Date('2026-12-26T12:00:00Z'),
		});
		expect(plutonium!.details!.lines).toHaveLength(1);
	});

	test('visionary and masked visionary stay out of the premium ladder', () => {
		const streak = {
			premiumStreakStartedAt: new Date('2024-01-15T12:00:00Z'),
			premiumStreakLowerBound: false,
		};
		const now = new Date('2026-12-26T12:00:00Z');
		const [visionaryBadge] = build({user: {...visionary(), ...streak}, now});
		expect(visionaryBadge!.kind).toBe('visionary');
		expect(visionaryBadge!.details!.lines).toHaveLength(1);
		const [masked] = build({user: {...visionary(PremiumFlags.BADGE_MASKED), ...streak}, now});
		expect(masked!.kind).toBe('plutonium');
		expect(masked!.details!.lines).toHaveLength(1);
	});
});

describe('badge order', () => {
	const flagBadges = subject({flags: UserFlags.STAFF | UserFlags.PARTNER | UserFlags.BUG_HUNTER});

	test('the public list follows the owner order, unlisted badges keep default order after', () => {
		const user = {...flagBadges, badgeOrder: ['bug_hunter'] as Array<ProfileBadgeKey>};
		expect(kinds({user})).toEqual(['bug_hunter', 'staff', 'partner']);
	});

	test('hidden badges stay out and do not shift the visible order', () => {
		const user = {
			...flagBadges,
			badgeOrder: ['partner', 'staff', 'bug_hunter'] as Array<ProfileBadgeKey>,
			hiddenProfileBadges: new Set<ProfileBadgeKey>(['staff']),
		};
		expect(kinds({user})).toEqual(['partner', 'bug_hunter']);
	});

	test('own badges list in the same order, hidden ones included', () => {
		const user = {
			...flagBadges,
			badgeOrder: ['bug_hunter', 'staff'] as Array<ProfileBadgeKey>,
			hiddenProfileBadges: new Set<ProfileBadgeKey>(['staff']),
		};
		const own = buildOwnProfileBadges({user, operatorPass: null, locale: 'en-US', environment: HOSTED});
		expect(own.map((badge) => badge.key)).toEqual(['bug_hunter', 'staff', 'partner']);
		expect(own.find((badge) => badge.key === 'staff')!.hidden).toBe(true);
	});

	test('an empty order keeps the registry order', () => {
		expect(kinds({user: flagBadges})).toEqual(['staff', 'partner', 'bug_hunter']);
	});
});
