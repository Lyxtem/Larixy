// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	BOOST_BILLING_GRACE_DAYS,
	BOOST_GRACE_BUDGET_DAYS,
	BOOST_MOVE_COOLDOWN_DAYS,
	BOOST_TAG_REQUIRED_COUNT,
	BOOST_VANITY_GRACE_DAYS,
	BOOST_VANITY_REQUIRED_COUNT,
	BOOST_VANITY_RESERVE_DAYS,
	BoostSlotStatuses,
	SERVER_TAG_ICON_MAX_CODE_UNITS,
	SERVER_TAG_TEXT_MAX_LENGTH,
	type VanitySource,
	VanitySources,
} from '@larixy/constants/src/BoostConstants';
import {GuildFeatures} from '@larixy/constants/src/GuildConstants';

export const BOOST_DAY_MS = 24 * 60 * 60 * 1000;

/** V1 levels: 0 below 3 boosts, 1 (server tag) at 3+, 2 (vanity) at 7+. */
export function boostLevelForCount(count: number): 0 | 1 | 2 {
	if (count >= BOOST_VANITY_REQUIRED_COUNT) return 2;
	if (count >= BOOST_TAG_REQUIRED_COUNT) return 1;
	return 0;
}

export interface SlotCountingFields {
	status: string;
	guild_id: unknown;
	current_period_end: Date | null;
}

/**
 * When a slot stops counting, from its paid period alone: at the
 * period end, except past_due, which keeps counting through the
 * 3-day billing grace while the payment retries. Null means no known
 * end (lifetime/override included slot, or a legacy row not yet
 * synced). The cutoff is computed from the paid date, never from
 * when the system notices, so a lost webhook or a stopped worker
 * cannot keep a guild level or a streak alive without payment.
 */
export function slotCountingEndsAt(slot: {status: string; current_period_end: Date | null}): Date | null {
	if (slot.current_period_end == null) return null;
	if (slot.status === BoostSlotStatuses.PAST_DUE) {
		return new Date(slot.current_period_end.getTime() + BOOST_BILLING_GRACE_DAYS * BOOST_DAY_MS);
	}
	return slot.current_period_end;
}

/**
 * Whether a slot currently counts toward its guild's level. past_due
 * counts only through the billing grace after its period end: before
 * fase 0 it counted until a terminal webhook arrived, forever if that
 * webhook was lost.
 */
export function slotCountsTowardGuild(slot: SlotCountingFields, now: Date): boolean {
	if (slot.guild_id == null) return false;
	if (
		slot.status !== BoostSlotStatuses.ACTIVE &&
		slot.status !== BoostSlotStatuses.PAST_DUE &&
		slot.status !== BoostSlotStatuses.CANCEL_AT_PERIOD_END
	) {
		return false;
	}
	const endsAt = slotCountingEndsAt(slot);
	return endsAt == null || endsAt.getTime() > now.getTime();
}

/**
 * Whether the sweep should expire an extra slot: its counting end
 * (period end, plus the billing grace while past_due) has passed.
 * The expiry event's effective_at is that counting end, however late
 * the sweep runs.
 */
export function isExtraSlotPeriodExpired(slot: {status: string; current_period_end: Date | null}, now: Date): boolean {
	if (slot.status === BoostSlotStatuses.EXPIRED) {
		return false;
	}
	const endsAt = slotCountingEndsAt(slot);
	return endsAt != null && endsAt.getTime() <= now.getTime();
}

/** When the guild's next grace may start, or null if one is available now. */
export function graceAvailableAt(graceLastUsedAt: Date | null, now: Date): Date | null {
	if (graceLastUsedAt == null) return null;
	const available = new Date(graceLastUsedAt.getTime() + BOOST_GRACE_BUDGET_DAYS * BOOST_DAY_MS);
	return available.getTime() > now.getTime() ? available : null;
}

export interface MoveDecision {
	allowed: boolean;
	/** When the slot may move again, if the cooldown blocks it now. */
	retry_at: Date | null;
}

/**
 * The 3-day move rule. Applying for the first time (no last_moved_at)
 * never waits; removing a slot never waits and never touches
 * last_moved_at, so remove-then-apply-elsewhere still waits out the
 * cooldown from the last move, even while the slot is unapplied.
 * Re-applying to the guild the slot is already in is a no-op and
 * always allowed.
 */
export function canMoveSlot(params: {
	lastMovedAt: Date | null;
	currentGuildId: string | null;
	targetGuildId: string | null;
	now: Date;
}): MoveDecision {
	const {lastMovedAt, currentGuildId, targetGuildId, now} = params;
	if (targetGuildId == null || targetGuildId === currentGuildId || lastMovedAt == null) {
		return {allowed: true, retry_at: null};
	}
	const retryAt = new Date(lastMovedAt.getTime() + BOOST_MOVE_COOLDOWN_DAYS * BOOST_DAY_MS);
	return now.getTime() >= retryAt.getTime() ? {allowed: true, retry_at: null} : {allowed: false, retry_at: retryAt};
}

/** When the slot may next move to a different guild, or null if it may now. */
export function slotMoveAvailableAt(lastMovedAt: Date | null, now: Date): Date | null {
	if (lastMovedAt == null) return null;
	const retryAt = new Date(lastMovedAt.getTime() + BOOST_MOVE_COOLDOWN_DAYS * BOOST_DAY_MS);
	return now.getTime() >= retryAt.getTime() ? null : retryAt;
}

export function addVanitySource(sources: Iterable<string>, source: VanitySource): Array<string> {
	const next = new Set(sources);
	next.add(source);
	return Array.from(next);
}

export function removeVanitySource(sources: Iterable<string>, source: VanitySource): Array<string> {
	const next = new Set(sources);
	next.delete(source);
	return Array.from(next);
}

/**
 * Origin inferred for a guild that already holds VANITY_URL but has no
 * recorded sources (granted before boosts existed). Backfill: partner
 * if PARTNERED, verified if VERIFIED, otherwise a manual grant. This
 * runs before any recalculation can strip the feature, so nobody
 * loses a vanity they already had on day one.
 */
export function inferLegacyVanitySource(features: Iterable<string>): VanitySource {
	const set = new Set(features);
	if (set.has(GuildFeatures.PARTNERED)) return VanitySources.PARTNER;
	if (set.has(GuildFeatures.VERIFIED)) return VanitySources.VERIFIED;
	return VanitySources.MANUAL;
}

export type VanityGraceAction =
	| 'none'
	| 'grant_boost_source'
	| 'start_grace'
	| 'in_grace'
	| 'expire_grace'
	| 'drop_no_budget'
	| 'in_reserve'
	| 'reserve_expired';

export interface VanityGraceTransition {
	sources: Array<string>;
	grace_until: Date | null;
	/** Budget consumption stamp; set when a grace starts, never refunded. */
	grace_last_used_at: Date | null;
	/** Code reserved-but-closed until this date, when no source remains. */
	vanity_reserved_until: Date | null;
	action: VanityGraceAction;
}

/**
 * Vanity-by-boosts state machine for one recalculation, with the
 * one-grace-every-30-days budget that closes the slot-alternation
 * exploit (grace 14 days + move cooldown 3 days + no consumption
 * record let one slot keep two vanities alive forever):
 * - At 7+ the boost source is present; grace and reserve cancel. The
 *   budget stamp stays: recovering never refunds it.
 * - Dropping below 7 with the boost source starts the 14-day grace
 *   only if the budget is available, consuming it at the start.
 *   Chained drops inside the grace keep the original end date.
 * - Dropping below 7 without budget removes the boost source at
 *   once; the code goes straight to reserve.
 * - Grace expiring below 7 removes only the boost source. If no
 *   source remains, the code is reserved (claimed but closed) for
 *   30 days counted from the grace end; other sources keep the
 *   vanity alive and no reserve is needed.
 * - Reserve expiring below 7 releases the code for anyone to claim.
 */
export function vanityGraceTransition(params: {
	boostCount: number;
	sources: Iterable<string>;
	graceUntil: Date | null;
	graceLastUsedAt?: Date | null;
	vanityReservedUntil?: Date | null;
	now: Date;
}): VanityGraceTransition {
	const {boostCount, graceUntil, now} = params;
	const graceLastUsedAt = params.graceLastUsedAt ?? null;
	const reservedUntil = params.vanityReservedUntil ?? null;
	const sources = new Set(params.sources);
	if (boostCount >= BOOST_VANITY_REQUIRED_COUNT) {
		const hadBoost = sources.has(VanitySources.BOOST);
		sources.add(VanitySources.BOOST);
		return {
			sources: Array.from(sources),
			grace_until: null,
			grace_last_used_at: graceLastUsedAt,
			vanity_reserved_until: null,
			action: hadBoost && graceUntil == null && reservedUntil == null ? 'none' : 'grant_boost_source',
		};
	}
	if (!sources.has(VanitySources.BOOST)) {
		if (sources.size === 0 && reservedUntil != null) {
			if (reservedUntil.getTime() > now.getTime()) {
				return {
					sources: [],
					grace_until: null,
					grace_last_used_at: graceLastUsedAt,
					vanity_reserved_until: reservedUntil,
					action: 'in_reserve',
				};
			}
			return {
				sources: [],
				grace_until: null,
				grace_last_used_at: graceLastUsedAt,
				vanity_reserved_until: null,
				action: 'reserve_expired',
			};
		}
		return {
			sources: Array.from(sources),
			grace_until: null,
			grace_last_used_at: graceLastUsedAt,
			vanity_reserved_until: null,
			action: 'none',
		};
	}
	if (graceUntil != null && graceUntil.getTime() > now.getTime()) {
		return {
			sources: Array.from(sources),
			grace_until: graceUntil,
			grace_last_used_at: graceLastUsedAt,
			vanity_reserved_until: null,
			action: 'in_grace',
		};
	}
	if (graceUntil != null) {
		// Grace ran out below 7. Reserve counts from the grace end, so
		// a late recalculation does not extend it.
		sources.delete(VanitySources.BOOST);
		const reserveEnd = new Date(graceUntil.getTime() + BOOST_VANITY_RESERVE_DAYS * BOOST_DAY_MS);
		const reserve = sources.size === 0 && reserveEnd.getTime() > now.getTime() ? reserveEnd : null;
		return {
			sources: Array.from(sources),
			grace_until: null,
			grace_last_used_at: graceLastUsedAt,
			vanity_reserved_until: reserve,
			action: 'expire_grace',
		};
	}
	if (graceAvailableAt(graceLastUsedAt, now) == null) {
		return {
			sources: Array.from(sources),
			grace_until: new Date(now.getTime() + BOOST_VANITY_GRACE_DAYS * BOOST_DAY_MS),
			grace_last_used_at: now,
			vanity_reserved_until: null,
			action: 'start_grace',
		};
	}
	sources.delete(VanitySources.BOOST);
	return {
		sources: Array.from(sources),
		grace_until: null,
		grace_last_used_at: graceLastUsedAt,
		vanity_reserved_until:
			sources.size === 0 ? new Date(now.getTime() + BOOST_VANITY_RESERVE_DAYS * BOOST_DAY_MS) : null,
		action: 'drop_no_budget',
	};
}

export interface ServerTag {
	guild_id: string;
	text: string;
	icon: string | null;
}

export type ServerTagValidation =
	| {ok: true; text: string; icon: string | null}
	| {ok: false; reason: 'tag_text_invalid' | 'tag_text_blocked' | 'tag_icon_invalid' | 'tag_icon_blocked'};

/**
 * Words a server tag may not impersonate. Deliberately short: this is
 * the impersonation guard, separate from the offensive filter below.
 */
const BLOCKED_TAG_WORDS = [
	'mod',
	'larixy',
	'staff',
	'admin',
	'oficial',
	'official',
	'soporte',
	'support',
	'sistema',
	'system',
];

/**
 * Offensive tag texts, curated by hand for Spanish first. Tag text is
 * 1-4 graphemes, so only whole-text matches count: blocking substrings
 * would false-positive on innocent short tags. Entries are stored
 * already normalized (see normalizeServerTagText) and only words that
 * fit in 4 graphemes can ever match. Existing tags that match are not
 * deleted automatically; they go to manual staff review (fase 4).
 */
const OFFENSIVE_TAG_WORDS = new Set([
	// Spanish vulgarities and slurs that fit in 4 graphemes.
	'puta',
	'puto',
	'culo',
	'cono', // con tilde: the vulgar word, accents stripped
	'pija',
	'teta',
	'mmg', // Dominican abbreviation of a common insult
	'hdp',
	'ptm',
	'ctm',
	'nazi',
	'kkk',
	// English equivalents members actually try.
	'fuck',
	'shit',
	'cunt',
	'dick',
	'porn',
	'rape',
]);

/**
 * Offensive tag icons, reviewed by hand: middle finger, eggplant and
 * peach used as genitalia, the adults-only sign and the swearing face.
 * Compared after stripping variation selectors and skin tones, so a
 * toned variant cannot slip past.
 */
const BLOCKED_TAG_ICONS = new Set(['\u{1F595}', '\u{1F346}', '\u{1F351}', '\u{1F51E}', '\u{1F92C}']);

const LEET_DIGITS: Record<string, string> = {
	'0': 'o',
	'1': 'i',
	'3': 'e',
	'4': 'a',
	'5': 's',
	'7': 't',
	'8': 'b',
};

/**
 * Normalizes tag text for moderation comparison: lowercase, accents
 * stripped (NFD) and basic leet digits folded to letters, so
 * "p0rn"-style variants still match the whole-text list. Display
 * text is never normalized this way.
 */
export function normalizeServerTagText(text: string): string {
	const stripped = text
		.trim()
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '');
	return Array.from(stripped, (char) => LEET_DIGITS[char] ?? char).join('');
}

function normalizeServerTagIcon(icon: string): string {
	return icon.replace(/[\uFE0F\u{1F3FB}-\u{1F3FF}]/gu, '');
}

/**
 * Whether a configured tag matches the moderation filter. Used for
 * new tags (rejected) and for the manual-review queue of existing
 * tags (flagged for staff, never auto-deleted).
 */
export function serverTagMatchesModerationFilter(params: {text: string | null; icon?: string | null}): boolean {
	if (params.text != null) {
		const normalized = normalizeServerTagText(params.text);
		// Also try repeated letters collapsed ("puuta"), without
		// letting that turn a single innocent letter into a match.
		const collapsed = normalized.replace(/(.)\1+/g, '$1');
		if (BLOCKED_TAG_WORDS.some((word) => normalizeServerTagText(word) === normalized)) return true;
		if (OFFENSIVE_TAG_WORDS.has(normalized) || OFFENSIVE_TAG_WORDS.has(collapsed)) return true;
	}
	if (params.icon != null && params.icon.length > 0) {
		if (BLOCKED_TAG_ICONS.has(normalizeServerTagIcon(params.icon.trim()))) return true;
	}
	return false;
}

function graphemes(value: string): Array<string> {
	const segmenter = new Intl.Segmenter(undefined, {granularity: 'grapheme'});
	return Array.from(segmenter.segment(value), (part) => part.segment);
}

/**
 * Normalizes and validates a server tag configuration. Text is 1-4
 * graphemes of letters/numbers (stored uppercase, like a clan tag);
 * icon is a single emoji grapheme or null for a text-only tag.
 * Impersonation and offensive text/icon are rejected here; staff can
 * still remove a tag that slipped through, without touching boosts.
 */
export function validateServerTag(params: {text: string; icon?: string | null}): ServerTagValidation {
	const text = params.text.trim().toUpperCase();
	if (text.length === 0 || graphemes(text).length > SERVER_TAG_TEXT_MAX_LENGTH || !/^[\p{L}\p{N}]+$/u.test(text)) {
		return {ok: false, reason: 'tag_text_invalid'};
	}
	if (serverTagMatchesModerationFilter({text})) {
		return {ok: false, reason: 'tag_text_blocked'};
	}
	const rawIcon = params.icon?.trim() ?? '';
	if (rawIcon.length === 0) {
		return {ok: true, text, icon: null};
	}
	if (
		rawIcon.length > SERVER_TAG_ICON_MAX_CODE_UNITS ||
		graphemes(rawIcon).length !== 1 ||
		!/(\p{Extended_Pictographic}|\p{Regional_Indicator}|[#*0-9]\uFE0F?\u20E3)/u.test(rawIcon)
	) {
		return {ok: false, reason: 'tag_icon_invalid'};
	}
	if (serverTagMatchesModerationFilter({text: null, icon: rawIcon})) {
		return {ok: false, reason: 'tag_icon_blocked'};
	}
	return {ok: true, text, icon: rawIcon};
}

/**
 * Whether a guild's configured tag may be shown right now: the guild
 * reaches the tag level and has a tag configured. Below the level the
 * configuration is kept, it just does not paint.
 */
export function guildTagIsLive(state: {boost_count: number; tag_text: string | null} | null): boolean {
	return (
		state != null &&
		state.boost_count >= BOOST_TAG_REQUIRED_COUNT &&
		state.tag_text != null &&
		state.tag_text.length > 0
	);
}

/**
 * The tag a user shows, resolved from their chosen guild: only while
 * they are still a member and the guild tag is live. Returns null
 * otherwise without touching the stored choice, so the tag returns on
 * its own when the guild recovers the level.
 */
export function resolvePrimaryGuildTag(params: {
	guildId: string;
	isMember: boolean;
	state: {boost_count: number; tag_text: string | null; tag_icon: string | null} | null;
}): ServerTag | null {
	if (!params.isMember || !guildTagIsLive(params.state) || params.state?.tag_text == null) {
		return null;
	}
	return {guild_id: params.guildId, text: params.state.tag_text, icon: params.state.tag_icon};
}
