// SPDX-License-Identifier: AGPL-3.0-or-later

import {getContentMessage} from '@app/api/content_i18n/ContentI18n';
import type {CustomBadge} from '@app/api/instance/custom_badges/CustomBadgeRepository';
import type {BuiltInBadgeImages} from '@app/api/instance/InstanceConfigRepository';
import {Logger} from '@app/api/Logger';
import {type BadgeStreak, type BadgeTierFamily, deriveBadgeTier} from '@app/api/user/profile_badges/BadgeTiers';
import type {VisiblePremiumBadge} from '@app/api/user/profile_badges/PremiumBadgeMasking';
import {
	operatorPassBadgeAsset,
	operatorPassSmallBadgeAsset,
	PROFILE_BADGE_ASSETS,
} from '@app/api/user/profile_badges/ProfileBadgeAssets';
import {getVisionaryNumberTag} from '@app/api/user/profile_badges/VisionaryNumberTags';
import type {ProfileBadgeKind} from '@larixy/constants/src/BadgeConstants';
import {UserFlags, UserPremiumTypes} from '@larixy/constants/src/UserConstants';
import {getDateFormatter} from '@larixy/date_utils/src/DateFormatterCache';

export interface ProfileBadgeEnvironment {
	selfHosted: boolean;
	premiumTieringActive: boolean;
	productName: string;
	premiumName: string;
	premiumInfoUrl: string | null;
	marketingUrl: string;
	mediaUrl: string;
	customBadges: ReadonlyArray<Pick<CustomBadge, 'id' | 'name' | 'description' | 'asset' | 'href'>>;
	builtInImages: BuiltInBadgeImages;
	hiddenBuiltInBadges?: ReadonlySet<ProfileBadgeKind>;
}

export interface VisibleOperatorPass {
	since: Date | null;
	count: number | null;
	quote: string | null;
}

export interface BadgeTenure {
	since: Date;
	/** True when the date is a proven lower bound, not the grant date. */
	lowerBound: boolean;
}

export interface ProfileBadgeView {
	flags: bigint;
	/** Current booster streak, already filtered by hiding/restriction. */
	boosterStreak?: BadgeStreak | null;
	now: Date;
	/** Tenure by badge key (kind, or custom:{id}), from the grant registry. */
	grantTenure?: ReadonlyMap<string, BadgeTenure>;
	premium: VisiblePremiumBadge;
	operatorPass: VisibleOperatorPass | null;
	environment: ProfileBadgeEnvironment;
	locale: string;
	timeZone: string;
	shown: ReadonlySet<ProfileBadgeKind>;
}

interface ProfileBadgeContent {
	label: string;
	count?: number;
	accessibleLabel?: string;
	details?: {title: string; lines: Array<string>};
	quote?: string;
	caption?: string;
	asset?: string | null;
	smallAsset?: string | null;
	aspectRatio?: number;
}

export interface ProfileBadgeDefinition {
	kind: ProfileBadgeKind;
	asset: string | null;
	availability: 'everywhere' | 'hosted' | 'self_hosted';
	href(environment: ProfileBadgeEnvironment): string | null;
	qualify(view: ProfileBadgeView): ProfileBadgeContent | null;
}

function premiumName(environment: ProfileBadgeEnvironment): string {
	return `${environment.productName} ${environment.premiumName}`;
}

function formatSinceDate(date: Date, view: Pick<ProfileBadgeView, 'locale' | 'timeZone'>): string {
	return getDateFormatter(view.locale, {dateStyle: 'long', timeZone: view.timeZone}).format(date);
}

function premiumLabel(view: ProfileBadgeView): string {
	if (view.premium.premiumType === UserPremiumTypes.LIFETIME) {
		return getContentMessage('profile_badge.premium_lifetime', view.locale, {
			premium_name: premiumName(view.environment),
		});
	}
	const since = view.premium.premiumSince;
	if (since) {
		return getContentMessage('profile_badge.premium_since', view.locale, {
			premium_name: premiumName(view.environment),
			since_date: formatSinceDate(since, view),
		});
	}
	return getContentMessage('profile_badge.premium', view.locale, {premium_name: premiumName(view.environment)});
}

export function tenureLine(
	view: Pick<ProfileBadgeView, 'grantTenure' | 'locale' | 'timeZone'>,
	key: string,
): string | null {
	const tenure = view.grantTenure?.get(key);
	if (!tenure) return null;
	return getContentMessage(
		tenure.lowerBound ? 'profile_badge.held_since_at_least' : 'profile_badge.held_since',
		view.locale,
		{since_date: formatSinceDate(tenure.since, view)},
	);
}

function durationText(
	view: Pick<ProfileBadgeView, 'locale'>,
	derivation: {currentMonths: number; currentDays: number},
): string {
	if (derivation.currentMonths >= 1) {
		return getContentMessage('profile_badge.duration_months', view.locale, {months: derivation.currentMonths});
	}
	return getContentMessage('profile_badge.duration_days', view.locale, {days: Math.max(1, derivation.currentDays)});
}

/**
 * Detail lines for a tenure tier family: how long the streak has run
 * (proven minimum for a lower bound, said as "desde al menos") and,
 * while a next tier exists, the wait for it ("en como máximo" when
 * the bound means the real wait can only be shorter).
 */
function tierLines(
	family: BadgeTierFamily,
	streak: BadgeStreak | null | undefined,
	view: ProfileBadgeView,
): Array<string> {
	if (!streak) return [];
	const derivation = deriveBadgeTier({
		family,
		streakStartedAt: streak.startedAt,
		lowerBound: streak.lowerBound,
		now: view.now,
	});
	if (!derivation) return [];
	const variables = {
		duration: durationText(view, derivation),
		since_date: formatSinceDate(streak.startedAt, view),
		premium_name: premiumName(view.environment),
	};
	const lines = [
		family === 'booster'
			? getContentMessage(
					streak.lowerBound ? 'profile_badge.booster_stat_at_least' : 'profile_badge.booster_stat',
					view.locale,
					variables,
				)
			: getContentMessage(
					streak.lowerBound ? 'profile_badge.premium_stat_at_least' : 'profile_badge.premium_stat',
					view.locale,
					variables,
				),
	];
	if (derivation.daysToNextTier != null) {
		lines.push(
			getContentMessage(
				streak.lowerBound ? 'profile_badge.next_tier_in_at_most_days' : 'profile_badge.next_tier_in_days',
				view.locale,
				{days: derivation.daysToNextTier},
			),
		);
	}
	return lines;
}

function flagBadge(
	kind: ProfileBadgeKind,
	flag: bigint,
	label: (view: ProfileBadgeView) => string,
	description: (view: ProfileBadgeView) => string,
): ProfileBadgeDefinition['qualify'] {
	return (view) => {
		if ((view.flags & flag) === 0n) return null;
		const title = label(view);
		const lines = [description(view)];
		const tenure = tenureLine(view, kind);
		if (tenure) lines.push(tenure);
		return {label: title, details: {title, lines}};
	};
}

type DescriptionKey =
	| 'profile_badge.booster_description'
	| 'profile_badge.bug_hunter_description'
	| 'profile_badge.operator_description'
	| 'profile_badge.partner_description'
	| 'profile_badge.premium_description'
	| 'profile_badge.staff_description'
	| 'profile_badge.verified_description'
	| 'profile_badge.visionary_description'
	| 'profile_badge.visionary_number_description';

function descriptionMessage(key: DescriptionKey) {
	return (view: ProfileBadgeView) =>
		getContentMessage(key, view.locale, {
			product_name: view.environment.productName,
			premium_name: premiumName(view.environment),
		} as never);
}

const marketing = (path: string) => (environment: ProfileBadgeEnvironment) => `${environment.marketingUrl}/${path}`;

export const PROFILE_BADGE_REGISTRY: ReadonlyArray<ProfileBadgeDefinition> = [
	{
		kind: 'staff',
		asset: PROFILE_BADGE_ASSETS.staff,
		availability: 'everywhere',
		href: (environment) => (environment.selfHosted ? null : marketing('careers')(environment)),
		qualify: flagBadge(
			'staff',
			UserFlags.STAFF,
			(view) => getContentMessage('profile_badge.staff', view.locale, {product_name: view.environment.productName}),
			descriptionMessage('profile_badge.staff_description'),
		),
	},
	{
		kind: 'partner',
		asset: PROFILE_BADGE_ASSETS.partner,
		availability: 'everywhere',
		href: marketing('partners'),
		qualify: flagBadge(
			'partner',
			UserFlags.PARTNER,
			(view) => getContentMessage('profile_badge.partner', view.locale, {product_name: view.environment.productName}),
			descriptionMessage('profile_badge.partner_description'),
		),
	},
	{
		kind: 'verified',
		asset: PROFILE_BADGE_ASSETS.verified,
		availability: 'everywhere',
		href: marketing('help/verify'),
		qualify: flagBadge(
			'verified',
			UserFlags.VERIFIED,
			(view) => getContentMessage('profile_badge.verified', view.locale, {product_name: view.environment.productName}),
			descriptionMessage('profile_badge.verified_description'),
		),
	},
	{
		kind: 'bug_hunter',
		asset: PROFILE_BADGE_ASSETS.bug_hunter,
		availability: 'everywhere',
		href: () => 'https://www.youtube.com/watch?v=ez8m4PXksQs',
		qualify: flagBadge(
			'bug_hunter',
			UserFlags.BUG_HUNTER,
			(view) =>
				getContentMessage('profile_badge.bug_hunter', view.locale, {product_name: view.environment.productName}),
			descriptionMessage('profile_badge.bug_hunter_description'),
		),
	},
	{
		kind: 'operator_pass',
		asset: PROFILE_BADGE_ASSETS.operator_pass,
		availability: 'everywhere',
		href: marketing('pass'),
		qualify: (view) => {
			if (!view.operatorPass) return null;
			const {since, count, quote} = view.operatorPass;
			const stacked = count != null && count >= 2;
			const sinceDate = since ? formatSinceDate(since, view) : null;
			const lines: Array<string> = [descriptionMessage('profile_badge.operator_description')(view)];
			if (sinceDate) {
				lines.push(
					getContentMessage('profile_badge.operator_pass_since_line', view.locale, {
						since_date: sinceDate,
					}),
				);
			}
			if (stacked) {
				lines.push(getContentMessage('profile_badge.operator_pass_count', view.locale, {count}));
			}
			let label: string;
			if (sinceDate && stacked) {
				label = getContentMessage('profile_badge.operator_pass_since_count', view.locale, {
					since_date: sinceDate,
					count,
				});
			} else if (sinceDate) {
				label = getContentMessage('profile_badge.operator_pass_since', view.locale, {
					since_date: sinceDate,
				});
			} else {
				label = getContentMessage('profile_badge.operator_pass', view.locale);
			}
			const title = getContentMessage('profile_badge.operator_pass_title', view.locale);
			return {
				label,
				asset: operatorPassBadgeAsset(count),
				smallAsset: operatorPassSmallBadgeAsset(count),
				...(stacked ? {count} : {}),
				accessibleLabel: stacked
					? getContentMessage('profile_badge.operator_pass_accessible_count', view.locale, {count})
					: title,
				details: {title, lines},
				...(quote ? {quote} : {}),
			};
		},
	},
	{
		kind: 'visionary',
		asset: PROFILE_BADGE_ASSETS.visionary,
		availability: 'everywhere',
		href: marketing('help/visionary'),
		qualify: (view) => {
			if (view.premium.premiumType !== UserPremiumTypes.LIFETIME) return null;
			const since = view.premium.premiumSince;
			const productName = view.environment.productName;
			const label = since
				? getContentMessage('profile_badge.visionary_since', view.locale, {
						product_name: productName,
						since_date: formatSinceDate(since, view),
					})
				: getContentMessage('profile_badge.visionary', view.locale, {product_name: productName});
			return {
				label,
				details: {
					title: getContentMessage('profile_badge.visionary', view.locale, {product_name: productName}),
					lines: [descriptionMessage('profile_badge.visionary_description')(view)],
				},
			};
		},
	},
	{
		kind: 'visionary_number',
		asset: null,
		availability: 'everywhere',
		href: marketing('help/visionary'),
		qualify: (view) => {
			const sequence = view.premium.premiumLifetimeSequence;
			if (!view.shown.has('visionary') || sequence == null) return null;
			const caption = `#${String(sequence)}`;
			const label = getContentMessage('profile_badge.visionary_number', view.locale, {number: caption});
			const tag = getVisionaryNumberTag(sequence);
			const details = {
				title: label,
				lines: [descriptionMessage('profile_badge.visionary_number_description')(view)],
			};
			if (!tag) {
				Logger.warn({sequence}, 'No Visionary number tag for this sequence');
				return {label, caption, details};
			}
			return {label, caption, details, asset: tag.asset, aspectRatio: tag.width / tag.height};
		},
	},
	{
		kind: 'plutonium',
		asset: PROFILE_BADGE_ASSETS.plutonium,
		availability: 'everywhere',
		href: marketing('plutonium'),
		qualify: (view) =>
			view.premium.premiumType === UserPremiumTypes.SUBSCRIPTION
				? {
						label: premiumLabel(view),
						details: {
							title: premiumName(view.environment),
							lines: [
								descriptionMessage('profile_badge.premium_description')(view),
								...tierLines('premium', view.premium.premiumStreak, view),
							],
						},
					}
				: null,
	},
	{
		kind: 'premium',
		asset: PROFILE_BADGE_ASSETS.premium,
		availability: 'everywhere',
		href: (environment) => environment.premiumInfoUrl,
		qualify: (view) => {
			const premiumType = view.premium.premiumType;
			if (!view.environment.premiumTieringActive || !premiumType) return null;
			return {
				label: premiumLabel(view),
				details: {
					title: premiumName(view.environment),
					lines: [
						descriptionMessage('profile_badge.premium_description')(view),
						...tierLines('premium', view.premium.premiumStreak, view),
					],
				},
			};
		},
	},
	{
		kind: 'booster',
		// Provisional: asset stays null with a tier caption until the
		// booster tier art is approved.
		asset: PROFILE_BADGE_ASSETS.booster,
		availability: 'everywhere',
		href: () => null,
		qualify: (view) => {
			const streak = view.boosterStreak;
			if (!streak) return null;
			const derivation = deriveBadgeTier({
				family: 'booster',
				streakStartedAt: streak.startedAt,
				lowerBound: streak.lowerBound,
				now: view.now,
			});
			if (!derivation) return null;
			const label = getContentMessage('profile_badge.booster', view.locale, {
				product_name: view.environment.productName,
			});
			return {
				label,
				...(derivation.tierMonths != null && derivation.tierMonths > 0 ? {caption: `${derivation.tierMonths}m`} : {}),
				details: {
					title: label,
					lines: [descriptionMessage('profile_badge.booster_description')(view), ...tierLines('booster', streak, view)],
				},
			};
		},
	},
];
