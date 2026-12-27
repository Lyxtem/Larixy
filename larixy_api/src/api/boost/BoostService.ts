// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, RoleID, UserID} from '@app/api/BrandedTypes';
import {createRoleID} from '@app/api/BrandedTypes';
import {
	BOOST_DAY_MS,
	boostLevelForCount,
	canMoveSlot,
	graceAvailableAt,
	guildTagIsLive,
	isExtraSlotPeriodExpired,
	normalizeServerTagText,
	resolvePrimaryGuildTag,
	type ServerTag,
	serverTagMatchesModerationFilter,
	slotCountingEndsAt,
	slotCountsTowardGuild,
	slotMoveAvailableAt,
	validateServerTag,
	vanityGraceTransition,
} from '@app/api/boost/BoostLogic';
import type {BoostRepository} from '@app/api/boost/BoostRepository';
import {backfilledVanitySources, defaultGuildBoostState, syncGuildVanityFeature} from '@app/api/boost/VanitySources';
import type {BoostEventRow, BoostSlotRow, GuildBoostStateRow} from '@app/api/database/types/BoostTypes';
import {mapGuildMemberToResponse, mapGuildRoleToResponse, mapGuildToGuildResponse} from '@app/api/guild/GuildModel';
import type {GuildRepository} from '@app/api/guild/repositories/GuildRepository';
import type {IGatewayService} from '@app/api/infrastructure/IGatewayService';
import type {UserCacheService} from '@app/api/infrastructure/UserCacheService';
import type {InviteRepository} from '@app/api/invite/InviteRepository';
import {Logger} from '@app/api/Logger';
import {createRequestCache} from '@app/api/middleware/RequestCacheMiddleware';
import type {Guild} from '@app/api/models/Guild';
import type {User} from '@app/api/models/User';
import type {UserRepository} from '@app/api/user/repositories/UserRepository';
import {backfillPremiumStreak, checkHasActivePaidPremium, getPaidPremiumAccessEndsAt} from '@app/api/user/UserHelpers';
import {mapUserToPrivateResponse} from '@app/api/user/UserMappers';
import type {WorkerTaskName} from '@app/api/worker/WorkerLaneConfig';
import {APIErrorCodes} from '@larixy/constants/src/ApiErrorCodes';
import {
	BOOST_TAG_REQUIRED_COUNT,
	BOOST_VANITY_GRACE_DAYS,
	BOOSTER_ROLE_COLOR,
	BOOSTER_ROLE_NAME,
	BoostEventReasons,
	BoostEventTypes,
	BoostSlotSources,
	BoostSlotStatuses,
	SERVER_TAG_CHANGE_COOLDOWN_HOURS,
	SERVER_TAG_REMOVAL_LOCK_DAYS,
	VanitySources,
} from '@larixy/constants/src/BoostConstants';
import {GuildFeatures} from '@larixy/constants/src/GuildConstants';
import {PremiumFlags, UserPremiumTypes} from '@larixy/constants/src/UserConstants';
import {BadRequestError} from '@larixy/errors/src/domains/core/BadRequestError';
import {ConflictError} from '@larixy/errors/src/domains/core/ConflictError';
import {ForbiddenError} from '@larixy/errors/src/domains/core/ForbiddenError';
import {NotFoundError} from '@larixy/errors/src/domains/core/NotFoundError';
import {UnknownGuildError} from '@larixy/errors/src/domains/guild/UnknownGuildError';
import type {IWorkerService} from '@pkgs/worker/src/contracts/IWorkerService';

export interface BoostServiceDeps {
	boostRepository: BoostRepository;
	guildRepository: GuildRepository;
	inviteRepository: InviteRepository;
	gatewayService: IGatewayService;
	userRepository: UserRepository;
	/** Snowflake generator for extra slot ids (PR C); included ids are deterministic. */
	generateSlotId: () => Promise<string>;
	/** Optional: queues system-DM notices to guild owners. */
	workerService?: Pick<IWorkerService<WorkerTaskName>, 'addJob'>;
	/** Optional: drops the cached user partial so a tag change paints at once. */
	invalidateUserPartial?: (userId: UserID) => Promise<void>;
	/** Optional: posts the guild-boost system message to the system channel. */
	announceBoost?: (guildId: GuildID, userId: UserID) => Promise<void>;
	/** Optional: resolves member partials for GUILD_MEMBER_UPDATE dispatches. */
	userCacheService?: Pick<UserCacheService, 'getUserPartialResponse'>;
}

export interface GuildBoostSummary {
	guild_id: string;
	boost_count: number;
	level: 0 | 1 | 2;
	boosters: Array<{user_id: string; applied_at: string | null}>;
	vanity_grace_until: string | null;
	/** When the next grace may start (budget spent), or null if available. */
	grace_available_at: string | null;
	/** Code reserved-but-closed until this date, or null. */
	vanity_reserved_until: string | null;
	vanity_sources: Array<string>;
	tag: {text: string | null; icon: string | null; unlocked: boolean};
}

export interface BoostSweepResult {
	expired_extra_slots: number;
	expired_included_slots: number;
	recalculated_guilds: number;
	backfilled_events: number;
}

/**
 * The included slot id is deterministic per user, so ensuring it is
 * idempotent under concurrency (the primary key is the uniqueness
 * guard) and a lapsed-then-renewed Premium reactivates the same slot,
 * keeping its last_moved_at cooldown.
 */
export function includedSlotId(userId: UserID): string {
	return `included:${userId.toString()}`;
}

/**
 * Any active Premium carries the included boost: subscription, gift
 * time and lifetime alike. Bots never do, even though checkIsPremium
 * treats them as premium for limits.
 */
export function hasPremiumForBoost(user: User): boolean {
	if (user.isBot) return false;
	if ((user.premiumFlags & PremiumFlags.PERKS_DISABLED) !== 0) return false;
	if ((user.premiumFlags & PremiumFlags.ENABLED_OVERRIDE) !== 0) return true;
	return checkHasActivePaidPremium(user);
}

/**
 * When the included slot stops counting, synced onto the slot as its
 * current_period_end so the read-side cutoff works even if nobody
 * lists boosts after Premium lapses. The date is the paid access end
 * including Premium's own 3-day grace, so the boost and the Premium
 * streak share one deadline. Lifetime and override have no end.
 */
export function includedSlotCountingEndsAt(user: User): Date | null {
	if ((user.premiumFlags & PremiumFlags.ENABLED_OVERRIDE) !== 0) return null;
	if (user.premiumType === UserPremiumTypes.LIFETIME) return null;
	return getPaidPremiumAccessEndsAt(user);
}

export class BoostService {
	constructor(private readonly deps: BoostServiceDeps) {}

	/**
	 * Appends one slot event to the registry. Best-effort by design: a
	 * registry failure is logged loudly but never rolls back the boost
	 * the user just paid for or applied; the sweep backfill re-seeds a
	 * lower-bound event for any applied slot left without history.
	 */
	private async recordEvent(params: {
		slot: BoostSlotRow;
		type: string;
		reason: string | null;
		fromGuildId: GuildID | null;
		toGuildId: GuildID | null;
		effectiveAt: Date;
		recordedAt: Date;
	}): Promise<void> {
		try {
			const event: BoostEventRow = {
				event_id: await this.deps.generateSlotId(),
				user_id: params.slot.user_id,
				slot_id: params.slot.slot_id,
				type: params.type,
				reason: params.reason,
				source: params.slot.source,
				polar_subscription_id: params.slot.polar_subscription_id,
				from_guild_id: params.fromGuildId,
				to_guild_id: params.toGuildId,
				effective_at: params.effectiveAt,
				recorded_at: params.recordedAt,
			};
			await this.deps.boostRepository.appendBoostEvents([event]);
		} catch (error) {
			Logger.error(
				{error, slotId: params.slot.slot_id, type: params.type},
				'Failed to append boost event to the registry',
			);
		}
	}

	/**
	 * Creates/reactivates the included slot while Premium is active and
	 * expires it (unapplying it from its guild) once Premium lapses.
	 * Returns the live included slot, or null.
	 */
	async ensureIncludedSlot(user: User, now: Date = new Date()): Promise<BoostSlotRow | null> {
		const slotId = includedSlotId(user.id);
		const existing = await this.deps.boostRepository.findSlot(slotId);
		if (!hasPremiumForBoost(user)) {
			if (existing && existing.status !== BoostSlotStatuses.EXPIRED) {
				// Effective when paid access ran out, not when noticed:
				// the synced period end first, then the owner's access
				// end, then now (revoked/cleared rows have neither).
				const effectiveAt = existing.current_period_end ?? includedSlotCountingEndsAt(user) ?? now;
				await this.expireSlot(existing, now, {reason: BoostEventReasons.BILLING_LAPSE, effectiveAt});
			}
			return null;
		}
		const countingEndsAt = includedSlotCountingEndsAt(user);
		// Day-one streak seed for Premium that predates the registry:
		// earliest provable bound of the current paid period, never
		// premium_since. Best-effort; the next grant seeds it anyway.
		if (user.premiumStreakStartedAt == null) {
			const seed = backfillPremiumStreak(user, now);
			if (seed) {
				try {
					await this.deps.userRepository.patchUpsert(
						user.id,
						{
							premium_streak_started_at: seed.startedAt,
							premium_streak_paid_until: seed.paidUntil,
							premium_streak_lower_bound: seed.lowerBound,
						},
						user.toRow(),
					);
				} catch (error) {
					Logger.warn({error, userId: user.id.toString()}, 'Failed to seed premium streak backfill');
				}
			}
		}
		if (!existing) {
			const row: BoostSlotRow = {
				slot_id: slotId,
				user_id: user.id,
				source: BoostSlotSources.PREMIUM_INCLUDED,
				polar_subscription_id: null,
				status: BoostSlotStatuses.ACTIVE,
				current_period_end: countingEndsAt,
				guild_id: null,
				applied_at: null,
				last_moved_at: null,
				created_at: now,
				updated_at: now,
			};
			await this.deps.boostRepository.upsertSlot(row);
			await this.recordEvent({
				slot: row,
				type: BoostEventTypes.CREATED,
				reason: BoostEventReasons.PREMIUM,
				fromGuildId: null,
				toGuildId: null,
				effectiveAt: now,
				recordedAt: now,
			});
			return row;
		}
		if (existing.status === BoostSlotStatuses.EXPIRED) {
			const row: BoostSlotRow = {
				...existing,
				status: BoostSlotStatuses.ACTIVE,
				current_period_end: countingEndsAt,
				guild_id: null,
				applied_at: null,
				updated_at: now,
			};
			await this.deps.boostRepository.upsertSlot(row, existing);
			await this.recordEvent({
				slot: row,
				type: BoostEventTypes.REACTIVATED,
				reason: BoostEventReasons.PREMIUM,
				fromGuildId: null,
				toGuildId: null,
				effectiveAt: now,
				recordedAt: now,
			});
			return row;
		}
		// Keep the counting end synced with Premium renewals/extensions
		// so the read-side cutoff never kills a paid boost early, and a
		// later lapse stops counting on the paid date by itself.
		if ((existing.current_period_end?.getTime() ?? null) !== (countingEndsAt?.getTime() ?? null)) {
			const row: BoostSlotRow = {...existing, current_period_end: countingEndsAt, updated_at: now};
			await this.deps.boostRepository.upsertSlot(row, existing);
			return row;
		}
		return existing;
	}

	async listUserBoosts(user: User, now: Date = new Date()): Promise<Array<BoostSlotRow>> {
		await this.ensureIncludedSlot(user, now);
		const slots = await this.deps.boostRepository.listSlotsByUser(user.id);
		return slots
			.filter((slot) => slot.status !== BoostSlotStatuses.EXPIRED)
			.sort((a, b) => a.created_at.getTime() - b.created_at.getTime());
	}

	/**
	 * Applies, moves or removes (guildId null) one of the user's slots.
	 * Enforces membership in the target guild and the 3-day move
	 * cooldown counted from last_moved_at even while the slot is
	 * unapplied. Removing never touches last_moved_at. There is no
	 * per-user-per-guild cap: a user may apply every boost they own
	 * to the same guild (decision by Lyxtem, 2026-12-22).
	 */
	async moveSlot(params: {user: User; slotId: string; guildId: GuildID | null; now?: Date}): Promise<BoostSlotRow> {
		const now = params.now ?? new Date();
		const {user, slotId, guildId} = params;
		if (slotId === includedSlotId(user.id)) {
			await this.ensureIncludedSlot(user, now);
		}
		const slot = await this.deps.boostRepository.findSlot(slotId);
		if (!slot || slot.user_id !== user.id) {
			throw new NotFoundError({
				code: APIErrorCodes.BAD_REQUEST,
				message: 'Boost slot not found',
				data: {reason: 'boost_slot_not_found'},
			});
		}
		if (slot.status === BoostSlotStatuses.EXPIRED) {
			throw new BadRequestError({
				code: APIErrorCodes.BAD_REQUEST,
				message: 'This boost has expired',
				data: {reason: 'boost_slot_expired'},
			});
		}
		if (guildId != null && guildId !== slot.guild_id) {
			const guild = await this.deps.guildRepository.findUnique(guildId);
			if (!guild) throw new UnknownGuildError();
			const member = await this.deps.guildRepository.getMember(guildId, user.id);
			if (!member && guild.ownerId !== user.id) {
				throw new ForbiddenError({
					code: APIErrorCodes.MISSING_ACCESS,
					message: 'You can only boost a server you are a member of',
					data: {reason: 'boost_not_member'},
				});
			}
			const decision = canMoveSlot({
				lastMovedAt: slot.last_moved_at,
				currentGuildId: slot.guild_id?.toString() ?? null,
				targetGuildId: guildId.toString(),
				now,
			});
			if (!decision.allowed) {
				throw new ConflictError({
					code: APIErrorCodes.CONFLICT,
					message: 'This boost was moved recently and cannot change server yet',
					data: {
						reason: 'boost_move_cooldown',
						retry_at: decision.retry_at?.toISOString() ?? null,
					},
				});
			}
		}
		if (guildId === slot.guild_id) {
			return slot;
		}
		const updated: BoostSlotRow = {
			...slot,
			guild_id: guildId,
			applied_at: guildId == null ? null : now,
			// Only applying/moving stamps the cooldown; removing keeps the
			// previous last_moved_at so the wait cannot be skipped.
			last_moved_at: guildId == null ? slot.last_moved_at : now,
			updated_at: now,
		};
		await this.deps.boostRepository.upsertSlot(updated, slot);
		let eventType: string = BoostEventTypes.MOVED;
		if (guildId == null) eventType = BoostEventTypes.REMOVED;
		else if (slot.guild_id == null) eventType = BoostEventTypes.APPLIED;
		await this.recordEvent({
			slot: updated,
			type: eventType,
			reason: guildId == null ? BoostEventReasons.MANUAL_REMOVE : BoostEventReasons.MOVE,
			fromGuildId: slot.guild_id,
			toGuildId: guildId,
			effectiveAt: now,
			recordedAt: now,
		});
		if (slot.guild_id != null) {
			await this.recalculateGuild(slot.guild_id, {now, dispatch: true});
			await this.syncBoosterRole(slot.guild_id, user.id, now);
		}
		if (guildId != null) {
			await this.recalculateGuild(guildId, {now, dispatch: true});
			await this.afterBoostApplied(guildId, user.id, now);
		}
		return updated;
	}

	/** How many slots one Polar subscription carries for this user. */
	async countSlotsByPolarSubscription(userId: UserID, polarSubscriptionId: string): Promise<number> {
		const slots = await this.deps.boostRepository.listSlotsByUser(userId);
		return slots.filter((slot) => slot.polar_subscription_id === polarSubscriptionId).length;
	}

	/** The user's slot by id, or null when it does not exist or is not theirs. */
	async getOwnedSlot(userId: UserID, slotId: string): Promise<BoostSlotRow | null> {
		const slot = await this.deps.boostRepository.findSlot(slotId);
		return slot && slot.user_id === userId ? slot : null;
	}

	/**
	 * Creates or updates the extra slot owned by one Polar boost
	 * subscription (PR C). The slot id is deterministic
	 * (extra:<subscription_id>), so repeated webhook events for the same
	 * subscription always land on the same slot and never mint a second
	 * boost. status expired unapplies and recalculates the guild; any
	 * other status preserves where the slot is applied. applyGuildId is
	 * honoured only when the slot is first created (the buyer picked the
	 * guild at checkout): it applies only if the user is a member,
	 * otherwise the slot is left unapplied for the user to place
	 * themselves.
	 */
	async syncExtraSlot(params: {
		userId: UserID;
		polarSubscriptionId: string;
		status: string;
		currentPeriodEnd: Date | null;
		applyGuildId?: GuildID | null;
		/** 0-based index inside a multi-boost purchase; 0 keeps the legacy slot id. */
		slotIndex?: number;
		/** Why an expired status ends the slot; refunds cut instantly. */
		expireReason?: string;
		now?: Date;
	}): Promise<BoostSlotRow> {
		const now = params.now ?? new Date();
		const slotId =
			params.slotIndex != null && params.slotIndex > 0
				? `extra:${params.polarSubscriptionId}:${params.slotIndex + 1}`
				: `extra:${params.polarSubscriptionId}`;
		const existing = await this.deps.boostRepository.findSlot(slotId);
		if (params.status === BoostSlotStatuses.EXPIRED) {
			if (existing && existing.status !== BoostSlotStatuses.EXPIRED) {
				const reason = params.expireReason ?? BoostEventReasons.BILLING_LAPSE;
				// A refund ends the boost the moment it lands; a billing
				// end counts until the paid period (plus past_due grace).
				const effectiveAt = reason === BoostEventReasons.REFUND ? now : (slotCountingEndsAt(existing) ?? now);
				await this.expireSlot(existing, now, {reason, effectiveAt});
				return {...existing, status: BoostSlotStatuses.EXPIRED, guild_id: null, applied_at: null, updated_at: now};
			}
			if (existing) {
				return existing;
			}
			// Tombstone: a terminal event for a subscription we never saw
			// create (bought before this code, or events out of order)
			// still records the slot as expired instead of dropping it.
			const tombstone: BoostSlotRow = {
				slot_id: slotId,
				user_id: params.userId,
				source: BoostSlotSources.EXTRA_SUBSCRIPTION,
				polar_subscription_id: params.polarSubscriptionId,
				status: BoostSlotStatuses.EXPIRED,
				current_period_end: params.currentPeriodEnd,
				guild_id: null,
				applied_at: null,
				last_moved_at: null,
				created_at: now,
				updated_at: now,
			};
			await this.deps.boostRepository.upsertSlot(tombstone);
			return tombstone;
		}
		if (!existing) {
			let guildId: GuildID | null = null;
			if (params.applyGuildId != null) {
				guildId = await this.resolveCheckoutGuild(params.userId, params.applyGuildId);
			}
			const row: BoostSlotRow = {
				slot_id: slotId,
				user_id: params.userId,
				source: BoostSlotSources.EXTRA_SUBSCRIPTION,
				polar_subscription_id: params.polarSubscriptionId,
				status: params.status,
				current_period_end: params.currentPeriodEnd,
				guild_id: guildId,
				applied_at: guildId == null ? null : now,
				last_moved_at: guildId == null ? null : now,
				created_at: now,
				updated_at: now,
			};
			await this.deps.boostRepository.upsertSlot(row);
			await this.recordEvent({
				slot: row,
				type: guildId == null ? BoostEventTypes.CREATED : BoostEventTypes.APPLIED,
				reason: BoostEventReasons.PURCHASE,
				fromGuildId: null,
				toGuildId: guildId,
				effectiveAt: now,
				recordedAt: now,
			});
			if (guildId != null) {
				await this.recalculateGuild(guildId, {now, dispatch: true});
				await this.afterBoostApplied(guildId, params.userId, now);
			}
			return row;
		}
		const updated: BoostSlotRow = {
			...existing,
			// A resumed subscription reactivates its slot unapplied: the
			// guild it used to boost was already recalculated without it.
			guild_id: existing.status === BoostSlotStatuses.EXPIRED ? null : existing.guild_id,
			applied_at: existing.status === BoostSlotStatuses.EXPIRED ? null : existing.applied_at,
			status: params.status,
			current_period_end: params.currentPeriodEnd ?? existing.current_period_end,
			updated_at: now,
		};
		await this.deps.boostRepository.upsertSlot(updated, existing);
		if (existing.status === BoostSlotStatuses.EXPIRED && updated.status !== BoostSlotStatuses.EXPIRED) {
			await this.recordEvent({
				slot: updated,
				type: BoostEventTypes.REACTIVATED,
				reason: BoostEventReasons.PURCHASE,
				fromGuildId: null,
				toGuildId: null,
				effectiveAt: now,
				recordedAt: now,
			});
		} else if (updated.status === BoostSlotStatuses.PAST_DUE && existing.status !== BoostSlotStatuses.PAST_DUE) {
			await this.recordEvent({
				slot: updated,
				type: BoostEventTypes.PAST_DUE,
				reason: BoostEventReasons.BILLING_LAPSE,
				fromGuildId: updated.guild_id,
				toGuildId: updated.guild_id,
				effectiveAt: updated.current_period_end ?? now,
				recordedAt: now,
			});
		}
		if (updated.guild_id != null && updated.status !== existing.status) {
			// Counting statuses (active/past_due/cancel_at_period_end) all
			// count, so this only keeps the cached guild state honest; a
			// feature change inside still dispatches GUILD_UPDATE.
			await this.recalculateGuild(updated.guild_id, {now});
		}
		return updated;
	}

	/**
	 * Syncs every slot of a multi-boost purchase: one Polar subscription
	 * bought with quantity N carries N slots (deterministic ids), all
	 * sharing the subscription status and period. Auto-apply runs per
	 * slot and every slot lands in the checkout guild: no per-user cap
	 * strands part of a purchase unapplied.
	 */
	async syncExtraSlots(params: {
		userId: UserID;
		polarSubscriptionId: string;
		status: string;
		currentPeriodEnd: Date | null;
		applyGuildId?: GuildID | null;
		quantity: number;
		expireReason?: string;
		now?: Date;
	}): Promise<Array<BoostSlotRow>> {
		const quantity = Math.max(1, Math.min(10, Math.floor(params.quantity) || 1));
		const slots: Array<BoostSlotRow> = [];
		for (let index = 0; index < quantity; index++) {
			slots.push(await this.syncExtraSlot({...params, slotIndex: index}));
		}
		return slots;
	}

	/**
	 * The guild a just-bought boost auto-applies to, or null when the
	 * buyer is not a member (or the guild is gone).
	 */
	private async resolveCheckoutGuild(userId: UserID, guildId: GuildID): Promise<GuildID | null> {
		const guild = await this.deps.guildRepository.findUnique(guildId);
		if (!guild) return null;
		const member = await this.deps.guildRepository.getMember(guildId, userId);
		if (!member && guild.ownerId !== userId) return null;
		return guildId;
	}

	/**
	 * Expires a slot, unapplying it and recalculating its guild. The
	 * registry event carries the effective end (paid time plus billing
	 * grace, or the refund instant), which may be well before now when
	 * detection was lazy.
	 */
	async expireSlot(
		slot: BoostSlotRow,
		now: Date = new Date(),
		options: {reason?: string; effectiveAt?: Date} = {},
	): Promise<void> {
		const previousGuildId = slot.guild_id;
		const updated: BoostSlotRow = {
			...slot,
			status: BoostSlotStatuses.EXPIRED,
			guild_id: null,
			applied_at: null,
			updated_at: now,
		};
		await this.deps.boostRepository.upsertSlot(updated, slot);
		await this.recordEvent({
			slot: updated,
			type: BoostEventTypes.EXPIRED,
			reason: options.reason ?? BoostEventReasons.BILLING_LAPSE,
			fromGuildId: previousGuildId,
			toGuildId: null,
			effectiveAt: options.effectiveAt ?? slotCountingEndsAt(slot) ?? now,
			recordedAt: now,
		});
		if (previousGuildId != null) {
			await this.recalculateGuild(previousGuildId, {now, dispatch: true});
			await this.syncBoosterRole(previousGuildId, slot.user_id, now);
		}
	}

	/**
	 * Keeps the automatic Booster role in step with one member: created
	 * (once, recorded in guild boost state, non-deletable through the
	 * role service) and granted while the member has a counting boost
	 * in this guild, removed when they no longer do. Best-effort: a role
	 * failure never rolls back the boost itself.
	 */
	async syncBoosterRole(guildId: GuildID, userId: UserID, now: Date = new Date()): Promise<void> {
		try {
			const slots = await this.deps.boostRepository.listSlotsByGuild(guildId);
			const boosting = slots.some((slot) => slot.user_id === userId && slotCountsTowardGuild(slot, now));
			const state = await this.deps.boostRepository.findGuildState(guildId);
			let roleId: RoleID | null = state?.booster_role_id ?? null;
			if (boosting && roleId != null) {
				const existingRole = await this.deps.guildRepository.getRole(roleId, guildId);
				if (!existingRole) roleId = null;
			}
			if (boosting && roleId == null) {
				roleId = createRoleID(BigInt(await this.deps.generateSlotId()));
				const role = await this.deps.guildRepository.upsertRole({
					guild_id: guildId,
					role_id: roleId,
					name: BOOSTER_ROLE_NAME,
					permissions: 0n,
					position: 1,
					hoist_position: null,
					color: BOOSTER_ROLE_COLOR,
					icon_hash: null,
					unicode_emoji: null,
					hoist: true,
					mentionable: false,
					version: 1,
				});
				const base = state ?? defaultGuildBoostState(guildId, now);
				await this.deps.boostRepository.upsertGuildState({...base, booster_role_id: roleId, updated_at: now});
				await this.deps.gatewayService.dispatchGuild({
					guildId,
					event: 'GUILD_ROLE_CREATE',
					data: {role: mapGuildRoleToResponse(role)},
				});
			}
			if (roleId == null) return;
			const member = await this.deps.guildRepository.getMember(guildId, userId);
			if (!member) return;
			const hasRole = member.roleIds.has(roleId);
			if (boosting === hasRole) return;
			const roleIds = new Set(member.roleIds);
			if (boosting) roleIds.add(roleId);
			else roleIds.delete(roleId);
			const previousRow = member.toRow();
			const updated = await this.deps.guildRepository.upsertMember(
				{...previousRow, role_ids: roleIds.size > 0 ? roleIds : null},
				previousRow,
			);
			if (this.deps.userCacheService) {
				await this.deps.gatewayService.dispatchGuild({
					guildId,
					event: 'GUILD_MEMBER_UPDATE',
					data: await mapGuildMemberToResponse(updated, this.deps.userCacheService, createRequestCache()),
				});
			}
		} catch (error) {
			Logger.warn({error, guildId: guildId.toString(), userId: userId.toString()}, 'Failed to sync booster role');
		}
	}

	/** System-channel announcement + booster role after a slot lands in a guild. */
	private async afterBoostApplied(guildId: GuildID, userId: UserID, now: Date): Promise<void> {
		await this.syncBoosterRole(guildId, userId, now);
		try {
			await this.deps.announceBoost?.(guildId, userId);
		} catch (error) {
			Logger.warn({error, guildId: guildId.toString()}, 'Failed to announce guild boost');
		}
	}

	/**
	 * Recomputes a guild's boost count from its slots and syncs the
	 * derived state: SERVER_TAG at 3+, the boost vanity source at 7+,
	 * the 14-day grace when dropping below 7, and release of the vanity
	 * code only when no source remains. Legacy vanities are backfilled
	 * with their inferred origin first, so this never strips a vanity
	 * granted by Partner, verification or an admin.
	 */
	/**
	 * Slots counting toward a guild right now. Included slots written
	 * before the counting end was synced have current_period_end null
	 * and would count forever after Premium lapses; for those the
	 * owner is checked: no Premium, no count. The sweep expires the
	 * row itself; counting is already honest on read.
	 */
	private async countingSlots(slots: Array<BoostSlotRow>, now: Date): Promise<Array<BoostSlotRow>> {
		const counting: Array<BoostSlotRow> = [];
		for (const slot of slots) {
			if (!slotCountsTowardGuild(slot, now)) continue;
			if (slot.source === BoostSlotSources.PREMIUM_INCLUDED && slot.current_period_end == null) {
				const owner = await this.deps.userRepository.findUnique(slot.user_id);
				if (!owner || !hasPremiumForBoost(owner)) continue;
			}
			counting.push(slot);
		}
		return counting;
	}

	async recalculateGuild(
		guildId: GuildID,
		options: {now?: Date; dispatch?: boolean} = {},
	): Promise<GuildBoostStateRow | null> {
		const now = options.now ?? new Date();
		const guild = await this.deps.guildRepository.findUnique(guildId);
		if (!guild) return null;
		const slots = await this.deps.boostRepository.listSlotsByGuild(guildId);
		const count = (await this.countingSlots(slots, now)).length;
		const existing = await this.deps.boostRepository.findGuildState(guildId);
		const state = existing ?? defaultGuildBoostState(guildId, now);
		const sourcesBefore = backfilledVanitySources(existing, guild);
		// A grace already running when the budget shipped counts as
		// consumed at its inferred start, so the change of system
		// grants nobody a free extra grace.
		const graceLastUsedAt =
			state.grace_last_used_at ??
			(state.vanity_grace_until != null
				? new Date(state.vanity_grace_until.getTime() - BOOST_VANITY_GRACE_DAYS * BOOST_DAY_MS)
				: null);
		const transition = vanityGraceTransition({
			boostCount: count,
			sources: sourcesBefore,
			graceUntil: state.vanity_grace_until,
			graceLastUsedAt,
			vanityReservedUntil: state.vanity_reserved_until ?? null,
			now,
		});
		const tagUnlocked = count >= BOOST_TAG_REQUIRED_COUNT;
		const nextState: GuildBoostStateRow = {
			...state,
			boost_count: count,
			tag_unlocked_at: tagUnlocked ? (state.tag_unlocked_at ?? now) : null,
			vanity_unlocked_at: transition.sources.includes(VanitySources.BOOST) ? (state.vanity_unlocked_at ?? now) : null,
			vanity_grace_until: transition.grace_until,
			vanity_sources: transition.sources.length > 0 ? new Set(transition.sources) : null,
			booster_role_id: state.booster_role_id ?? null,
			grace_last_used_at: transition.grace_last_used_at,
			vanity_reserved_until: transition.vanity_reserved_until,
			updated_at: now,
		};
		await this.deps.boostRepository.upsertGuildState(nextState);

		let updatedGuild: Guild = await syncGuildVanityFeature(this.deps, guild, transition.sources, {
			keepCodeReserved: transition.vanity_reserved_until != null,
		});
		const features = new Set(updatedGuild.features);
		const hasTag = features.has(GuildFeatures.SERVER_TAG);
		if (tagUnlocked && !hasTag) {
			features.add(GuildFeatures.SERVER_TAG);
		} else if (!tagUnlocked && hasTag) {
			features.delete(GuildFeatures.SERVER_TAG);
		}
		if (features.has(GuildFeatures.SERVER_TAG) !== hasTag) {
			updatedGuild = await this.deps.guildRepository.upsertPartial(guildId, {features}, updatedGuild.toRow());
		}
		if (options.dispatch || updatedGuild !== guild) {
			await this.deps.gatewayService.dispatchGuild({
				guildId,
				event: 'GUILD_UPDATE',
				data: mapGuildToGuildResponse(updatedGuild),
			});
		}
		if (transition.action === 'start_grace' && transition.grace_until) {
			await this.notifyOwner(
				updatedGuild,
				`Tu servidor «${updatedGuild.name}» bajó de 7 mejoras y su enlace personalizado entró en gracia: ` +
					`se conserva hasta el ${transition.grace_until.toISOString().slice(0, 10)}. ` +
					'Si vuelve a 7 mejoras antes de esa fecha, la gracia se cancela.',
			);
		} else if (transition.action === 'expire_grace' || transition.action === 'drop_no_budget') {
			const reserved = transition.vanity_reserved_until;
			let message = `La gracia de mejoras de «${updatedGuild.name}» venció y su enlace personalizado quedó liberado. Volviendo a 7 mejoras podrá reclamar un enlace de nuevo.`;
			if (transition.sources.length > 0) {
				message = `La gracia de mejoras de «${updatedGuild.name}» venció, pero el servidor conserva su enlace personalizado por otra vía.`;
			} else if (reserved) {
				message =
					`«${updatedGuild.name}» bajó de 7 mejoras y su enlace personalizado dejó de funcionar. ` +
					`El código queda reservado para este servidor hasta el ${reserved.toISOString().slice(0, 10)}: ` +
					'volviendo a 7 mejoras antes de esa fecha, el mismo enlace vuelve a funcionar.';
			}
			await this.notifyOwner(updatedGuild, message);
		} else if (transition.action === 'reserve_expired') {
			await this.notifyOwner(
				updatedGuild,
				`La reserva del enlace personalizado de «${updatedGuild.name}» venció y el código quedó liberado. ` +
					'Volviendo a 7 mejoras podrá reclamar un enlace de nuevo.',
			);
		}
		return nextState;
	}

	/**
	 * Configures the guild server tag (PR D). The caller must already
	 * hold MANAGE_GUILD (checked in the controller, like discovery);
	 * here the guild must currently reach the tag level. The stored
	 * configuration survives dropping below 3 boosts: it stops
	 * painting (see resolvePrimaryGuildTag) and returns on its own.
	 */
	async configureGuildTag(params: {
		guildId: GuildID;
		text: string;
		icon?: string | null;
		now?: Date;
	}): Promise<{guild_id: string; text: string | null; icon: string | null; unlocked: boolean}> {
		const now = params.now ?? new Date();
		const guild = await this.deps.guildRepository.findUnique(params.guildId);
		if (!guild) throw new UnknownGuildError();
		const validation = validateServerTag({text: params.text, icon: params.icon});
		if (!validation.ok) {
			let message = 'The tag text must be 1 to 4 letters or numbers';
			if (validation.reason === 'tag_text_blocked') message = 'That tag text is not allowed';
			if (validation.reason === 'tag_icon_invalid') message = 'The tag icon must be a single emoji';
			if (validation.reason === 'tag_icon_blocked') message = 'That tag icon is not allowed';
			throw new BadRequestError({
				code: APIErrorCodes.BAD_REQUEST,
				message,
				data: {reason: validation.reason},
			});
		}
		// Recalculate first so the level check uses the live count, not
		// a cached state from before a slot expired.
		const state = await this.recalculateGuild(params.guildId, {now});
		const count = state?.boost_count ?? 0;
		if (count < BOOST_TAG_REQUIRED_COUNT) {
			throw new ConflictError({
				code: APIErrorCodes.CONFLICT,
				message: `The server tag unlocks at ${BOOST_TAG_REQUIRED_COUNT} boosts`,
				data: {reason: 'tag_locked', boost_count: count, required: BOOST_TAG_REQUIRED_COUNT},
			});
		}
		const base = state ?? defaultGuildBoostState(params.guildId, now);
		// Staff-removal lock: no tag edit at all until it expires, so
		// changing one letter does not bring an offensive tag back.
		const lockedUntil = base.tag_edit_locked_until ?? null;
		if (lockedUntil != null && lockedUntil.getTime() > now.getTime()) {
			throw new ConflictError({
				code: APIErrorCodes.CONFLICT,
				message: 'This server tag was removed by staff and cannot be edited yet',
				data: {reason: 'tag_edit_locked', retry_at: lockedUntil.toISOString()},
			});
		}
		const isSameTag = base.tag_text === validation.text && (base.tag_icon ?? null) === validation.icon;
		if (isSameTag) {
			return {guild_id: params.guildId.toString(), text: validation.text, icon: validation.icon, unlocked: true};
		}
		// One tag change per hour per guild (Micup rule), from the last
		// recorded change. The first configuration never waits.
		if (base.tag_updated_at != null && base.tag_text != null) {
			const retryAt = new Date(base.tag_updated_at.getTime() + SERVER_TAG_CHANGE_COOLDOWN_HOURS * 60 * 60 * 1000);
			if (retryAt.getTime() > now.getTime()) {
				throw new ConflictError({
					code: APIErrorCodes.CONFLICT,
					message: 'The server tag can only change once per hour',
					data: {reason: 'tag_change_cooldown', retry_at: retryAt.toISOString()},
				});
			}
		}
		await this.deps.boostRepository.upsertGuildState({
			...base,
			tag_text: validation.text,
			tag_icon: validation.icon,
			tag_updated_at: now,
			updated_at: now,
		});
		// Nudge connected clients: member partials carry the resolved
		// tag, and a guild update makes them refetch what they show.
		await this.deps.gatewayService.dispatchGuild({
			guildId: params.guildId,
			event: 'GUILD_UPDATE',
			data: mapGuildToGuildResponse(guild),
		});
		return {
			guild_id: params.guildId.toString(),
			text: validation.text,
			icon: validation.icon,
			unlocked: true,
		};
	}

	/**
	 * Staff removal of an offensive tag (fase 4): clears text and icon
	 * without touching boosts or the level, records the removed
	 * normalized tag, locks tag editing for 30 days and notifies the
	 * owner. Members who chose this guild keep their stored choice; it
	 * simply stops painting, like dropping below the level.
	 */
	async removeGuildTagByStaff(params: {
		guildId: GuildID;
		now?: Date;
	}): Promise<{
		guild_id: string;
		removed_text: string | null;
		removed_icon: string | null;
		tag_edit_locked_until: string;
	}> {
		const now = params.now ?? new Date();
		const guild = await this.deps.guildRepository.findUnique(params.guildId);
		if (!guild) throw new UnknownGuildError();
		const state = (await this.recalculateGuild(params.guildId, {now})) ?? defaultGuildBoostState(params.guildId, now);
		const lockedUntil = new Date(now.getTime() + SERVER_TAG_REMOVAL_LOCK_DAYS * BOOST_DAY_MS);
		await this.deps.boostRepository.upsertGuildState({
			...state,
			tag_text: null,
			tag_icon: null,
			tag_updated_at: now,
			tag_removed_text: state.tag_text != null ? normalizeServerTagText(state.tag_text) : null,
			tag_removed_icon: state.tag_icon ?? null,
			tag_edit_locked_until: lockedUntil,
			updated_at: now,
		});
		await this.deps.gatewayService.dispatchGuild({
			guildId: params.guildId,
			event: 'GUILD_UPDATE',
			data: mapGuildToGuildResponse(guild),
		});
		await this.notifyOwner(
			guild,
			`El equipo de Larixy retiró la etiqueta del servidor «${guild.name}» por incumplir las normas. ` +
				`Las mejoras del servidor no se tocaron. Podrás configurar una etiqueta nueva a partir del ${lockedUntil.toISOString().slice(0, 10)}.`,
		);
		return {
			guild_id: params.guildId.toString(),
			removed_text: state.tag_text ?? null,
			removed_icon: state.tag_icon ?? null,
			tag_edit_locked_until: lockedUntil.toISOString(),
		};
	}

	/**
	 * Manual-review queue: existing configured tags that match the
	 * moderation filter. They are flagged for staff here, never
	 * deleted automatically, because 4-grapheme texts false-positive.
	 */
	async listGuildTagsForReview(): Promise<
		Array<{guild_id: string; text: string; icon: string | null; boost_count: number; tag_updated_at: string | null}>
	> {
		const states = await this.deps.boostRepository.listAllGuildStates();
		return states
			.filter(
				(state) =>
					state.tag_text != null && serverTagMatchesModerationFilter({text: state.tag_text, icon: state.tag_icon}),
			)
			.map((state) => ({
				guild_id: state.guild_id.toString(),
				text: state.tag_text as string,
				icon: state.tag_icon ?? null,
				boost_count: state.boost_count,
				tag_updated_at: state.tag_updated_at?.toISOString() ?? null,
			}));
	}

	/**
	 * Guilds whose tag the user may wear right now: member (or owner)
	 * of a guild with a live, configured tag. Powers the Mi perfil
	 * selector (fase 4, surface adapted from Micup's guild tag wear
	 * section); choosing still goes through setPrimaryGuild.
	 */
	async listEligibleGuildTags(user: User): Promise<{
		primary_guild_id: string | null;
		primary_guild_tag: ServerTag | null;
		guilds: Array<{guild_id: string; guild_name: string; tag: ServerTag; selected: boolean}>;
	}> {
		const guilds = await this.deps.guildRepository.listUserGuilds(user.id);
		const eligible: Array<{guild_id: string; guild_name: string; tag: ServerTag; selected: boolean}> = [];
		for (const guild of guilds) {
			const state = await this.deps.boostRepository.findGuildState(guild.id);
			if (state?.tag_text == null) continue;
			// Recalculate so a stale cached count cannot offer a tag
			// whose level already dropped (or hide one that recovered).
			const live = await this.recalculateGuild(guild.id, {});
			if (!guildTagIsLive(live) || live?.tag_text == null) continue;
			eligible.push({
				guild_id: guild.id.toString(),
				guild_name: guild.name,
				tag: {guild_id: guild.id.toString(), text: live.tag_text, icon: live.tag_icon ?? null},
				selected: user.primaryGuildId === guild.id,
			});
		}
		eligible.sort((a, b) => a.guild_name.localeCompare(b.guild_name));
		return {
			primary_guild_id: user.primaryGuildId?.toString() ?? null,
			primary_guild_tag: await this.resolveUserPrimaryTag(user),
			guilds: eligible,
		};
	}

	/**
	 * The tag the user currently shows, resolved against live state:
	 * still a member (or owner) of the chosen guild and its tag live.
	 * The main serialization path resolves this in the Rust users
	 * service for every partial; this is the API-side resolution for
	 * the user's own endpoints.
	 */
	async resolveUserPrimaryTag(user: User): Promise<ServerTag | null> {
		if (user.primaryGuildId == null) return null;
		const guildId = user.primaryGuildId;
		const [guild, member, state] = await Promise.all([
			this.deps.guildRepository.findUnique(guildId),
			this.deps.guildRepository.getMember(guildId, user.id),
			this.deps.boostRepository.findGuildState(guildId),
		]);
		if (!guild) return null;
		return resolvePrimaryGuildTag({
			guildId: guildId.toString(),
			isMember: member != null || guild.ownerId === user.id,
			state,
		});
	}

	/**
	 * Chooses (or clears, with guildId null) the guild whose server
	 * tag the user shows next to their name. Choosing requires
	 * membership and a live, configured tag; the stored choice is
	 * kept even if the guild later drops below the level.
	 */
	async setPrimaryGuild(params: {
		user: User;
		guildId: GuildID | null;
		now?: Date;
	}): Promise<{primary_guild_id: string | null; primary_guild_tag: ServerTag | null}> {
		const {user, guildId} = params;
		if (guildId != null) {
			const guild = await this.deps.guildRepository.findUnique(guildId);
			if (!guild) throw new UnknownGuildError();
			const member = await this.deps.guildRepository.getMember(guildId, user.id);
			if (!member && guild.ownerId !== user.id) {
				throw new ForbiddenError({
					code: APIErrorCodes.MISSING_ACCESS,
					message: 'You can only show the tag of a server you are a member of',
					data: {reason: 'tag_not_member'},
				});
			}
			const state = await this.recalculateGuild(guildId, {now: params.now});
			if (!guildTagIsLive(state)) {
				throw new ConflictError({
					code: APIErrorCodes.CONFLICT,
					message: 'That server does not have a server tag available yet',
					data: {
						reason: 'tag_not_available',
						boost_count: state?.boost_count ?? 0,
						required: BOOST_TAG_REQUIRED_COUNT,
					},
				});
			}
		}
		const updated = await this.deps.userRepository.patchUpsert(user.id, {primary_guild_id: guildId}, user.toRow());
		const tag = await this.resolveUserPrimaryTag(updated);
		await this.deps.invalidateUserPartial?.(user.id).catch(() => {});
		await this.deps.gatewayService.dispatchPresence({
			userId: user.id,
			event: 'USER_UPDATE',
			data: {...mapUserToPrivateResponse(updated), primary_guild_tag: tag},
		});
		return {primary_guild_id: guildId?.toString() ?? null, primary_guild_tag: tag};
	}

	async getGuildBoosts(params: {user: User; guildId: GuildID; now?: Date}): Promise<GuildBoostSummary> {
		const now = params.now ?? new Date();
		const guild = await this.deps.guildRepository.findUnique(params.guildId);
		if (!guild) throw new UnknownGuildError();
		const member = await this.deps.guildRepository.getMember(params.guildId, params.user.id);
		if (!member && guild.ownerId !== params.user.id) {
			throw new ForbiddenError({
				code: APIErrorCodes.MISSING_ACCESS,
				message: 'You are not a member of this server',
				data: {reason: 'boost_not_member'},
			});
		}
		// Recalculating on read applies grace expiry and the legacy
		// vanity backfill even if an event or sweep was missed.
		const state = await this.recalculateGuild(params.guildId, {now});
		const slots = await this.deps.boostRepository.listSlotsByGuild(params.guildId);
		const counting = (await this.countingSlots(slots, now)).sort(
			(a, b) => (a.applied_at?.getTime() ?? 0) - (b.applied_at?.getTime() ?? 0),
		);
		const count = state?.boost_count ?? counting.length;
		return {
			guild_id: params.guildId.toString(),
			boost_count: count,
			level: boostLevelForCount(count),
			boosters: counting.map((slot) => ({
				user_id: slot.user_id.toString(),
				applied_at: slot.applied_at?.toISOString() ?? null,
			})),
			vanity_grace_until: state?.vanity_grace_until?.toISOString() ?? null,
			grace_available_at: graceAvailableAt(state?.grace_last_used_at ?? null, now)?.toISOString() ?? null,
			vanity_reserved_until: state?.vanity_reserved_until?.toISOString() ?? null,
			vanity_sources: state?.vanity_sources ? Array.from(state.vanity_sources) : [],
			tag: {
				text: state?.tag_text ?? null,
				icon: state?.tag_icon ?? null,
				unlocked: count >= BOOST_TAG_REQUIRED_COUNT,
			},
		};
	}

	/**
	 * Hourly safety net for lost events: expires extra slots whose
	 * counting end passed (including past_due past its billing grace),
	 * included slots whose Premium lapsed, guilds whose vanity grace
	 * or reserve ran out, and seeds the registry backfill for applied
	 * slots with no history. Webhooks remain the primary path; every
	 * expiry event is effective at the paid date, not at sweep time.
	 */
	async sweep(now: Date = new Date()): Promise<BoostSweepResult> {
		const result: BoostSweepResult = {
			expired_extra_slots: 0,
			expired_included_slots: 0,
			recalculated_guilds: 0,
			backfilled_events: 0,
		};
		const slots = await this.deps.boostRepository.listAllSlots();
		for (const slot of slots) {
			if (slot.status === BoostSlotStatuses.EXPIRED) continue;
			if (slot.source === BoostSlotSources.EXTRA_SUBSCRIPTION && isExtraSlotPeriodExpired(slot, now)) {
				await this.expireSlot(slot, now, {
					reason: BoostEventReasons.BILLING_LAPSE,
					effectiveAt: slotCountingEndsAt(slot) ?? now,
				});
				result.expired_extra_slots += 1;
			} else if (slot.source === BoostSlotSources.PREMIUM_INCLUDED) {
				const owner = await this.deps.userRepository.findUnique(slot.user_id);
				if (!owner || !hasPremiumForBoost(owner)) {
					await this.expireSlot(slot, now, {
						reason: BoostEventReasons.BILLING_LAPSE,
						effectiveAt: slot.current_period_end ?? (owner ? includedSlotCountingEndsAt(owner) : null) ?? now,
					});
					result.expired_included_slots += 1;
				} else {
					// Sync the counting end with renewals nobody listed.
					await this.ensureIncludedSlot(owner, now);
				}
			}
		}
		const states = await this.deps.boostRepository.listAllGuildStates();
		for (const state of states) {
			const graceDue = state.vanity_grace_until != null && state.vanity_grace_until.getTime() <= now.getTime();
			const reserveDue = state.vanity_reserved_until != null && state.vanity_reserved_until.getTime() <= now.getTime();
			if (graceDue || reserveDue) {
				await this.recalculateGuild(state.guild_id, {now, dispatch: true});
				result.recalculated_guilds += 1;
			}
		}
		result.backfilled_events = await this.backfillSlotEvents(slots, now);
		return result;
	}

	/**
	 * Day-one registry seed: an applied, counting slot with no events
	 * gets one backfill event effective at its applied_at. That date
	 * is a lower bound of the current stay (the slot may have boosted
	 * elsewhere before, which is unrecoverable and never claimed), so
	 * streaks derived from it undercount, never exaggerate.
	 */
	private async backfillSlotEvents(slots: Array<BoostSlotRow>, now: Date): Promise<number> {
		let seeded = 0;
		const eventsByUser = new Map<string, Set<string>>();
		for (const slot of slots) {
			if (slot.guild_id == null || slot.applied_at == null || !slotCountsTowardGuild(slot, now)) continue;
			const key = slot.user_id.toString();
			let known = eventsByUser.get(key);
			if (!known) {
				const events = await this.deps.boostRepository.listBoostEventsByUser(slot.user_id);
				known = new Set(events.map((event) => event.slot_id));
				eventsByUser.set(key, known);
			}
			if (known.has(slot.slot_id)) continue;
			await this.recordEvent({
				slot,
				type: BoostEventTypes.BACKFILL,
				reason: BoostEventReasons.BACKFILL,
				fromGuildId: null,
				toGuildId: slot.guild_id,
				effectiveAt: slot.applied_at,
				recordedAt: now,
			});
			known.add(slot.slot_id);
			seeded += 1;
		}
		return seeded;
	}

	/**
	 * One-off backfill: records the inferred origin of every existing
	 * vanity so the first recalculation cannot strip it. Recalculation
	 * also backfills lazily per guild; this walks all guilds up front.
	 */
	async backfillVanitySources(now: Date = new Date()): Promise<number> {
		let marked = 0;
		let lastGuildId: GuildID | undefined;
		for (;;) {
			const guilds = await this.deps.guildRepository.listAllGuildsPaginated(500, lastGuildId);
			if (guilds.length === 0) break;
			for (const guild of guilds) {
				lastGuildId = guild.id;
				if (!guild.features.has(GuildFeatures.VANITY_URL)) continue;
				const existing = await this.deps.boostRepository.findGuildState(guild.id);
				if (existing?.vanity_sources && existing.vanity_sources.size > 0) continue;
				const state = existing ?? defaultGuildBoostState(guild.id, now);
				await this.deps.boostRepository.upsertGuildState({
					...state,
					vanity_sources: new Set(backfilledVanitySources(existing, guild)),
					updated_at: now,
				});
				marked += 1;
			}
			if (guilds.length < 500) break;
		}
		return marked;
	}

	/**
	 * Best-effort system DM to the guild owner on grace start/expiry.
	 * TODO(boost-avisos): day-7 and day-13 reminders and an email copy
	 * need sent-notice tracking fields that do not exist yet; the
	 * transition notices here fire exactly once per transition.
	 */
	private async notifyOwner(guild: Guild, content: string): Promise<void> {
		if (!this.deps.workerService) return;
		try {
			await this.deps.workerService.addJob('sendSystemDm', {
				content,
				user_ids: [guild.ownerId.toString()],
			});
		} catch (error) {
			Logger.warn({error, guildId: guild.id.toString()}, 'Failed to queue boost vanity notice');
		}
	}
}

export function slotMoveAvailableAtIso(slot: BoostSlotRow, now: Date): string | null {
	return slotMoveAvailableAt(slot.last_moved_at, now)?.toISOString() ?? null;
}
