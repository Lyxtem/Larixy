// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, RoleID, UserID} from '@app/api/BrandedTypes';
import {createRoleID} from '@app/api/BrandedTypes';
import {
	boostLevelForCount,
	canMoveSlot,
	exceedsPerGuildCap,
	guildTagIsLive,
	isExtraSlotPeriodExpired,
	resolvePrimaryGuildTag,
	type ServerTag,
	slotCountsTowardGuild,
	slotMoveAvailableAt,
	validateServerTag,
	vanityGraceTransition,
} from '@app/api/boost/BoostLogic';
import type {BoostRepository} from '@app/api/boost/BoostRepository';
import {backfilledVanitySources, defaultGuildBoostState, syncGuildVanityFeature} from '@app/api/boost/VanitySources';
import type {BoostSlotRow, GuildBoostStateRow} from '@app/api/database/types/BoostTypes';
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
import {checkHasActivePaidPremium} from '@app/api/user/UserHelpers';
import {mapUserToPrivateResponse} from '@app/api/user/UserMappers';
import type {WorkerTaskName} from '@app/api/worker/WorkerLaneConfig';
import {APIErrorCodes} from '@larixy/constants/src/ApiErrorCodes';
import {
	BOOST_MAX_PER_USER_PER_GUILD,
	BOOST_TAG_REQUIRED_COUNT,
	BOOSTER_ROLE_COLOR,
	BOOSTER_ROLE_NAME,
	BoostSlotSources,
	BoostSlotStatuses,
	VanitySources,
} from '@larixy/constants/src/BoostConstants';
import {GuildFeatures} from '@larixy/constants/src/GuildConstants';
import {PremiumFlags} from '@larixy/constants/src/UserConstants';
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
	vanity_sources: Array<string>;
	tag: {text: string | null; icon: string | null; unlocked: boolean};
}

export interface BoostSweepResult {
	expired_extra_slots: number;
	expired_included_slots: number;
	recalculated_guilds: number;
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

export class BoostService {
	constructor(private readonly deps: BoostServiceDeps) {}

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
				await this.expireSlot(existing, now);
			}
			return null;
		}
		if (!existing) {
			const row: BoostSlotRow = {
				slot_id: slotId,
				user_id: user.id,
				source: BoostSlotSources.PREMIUM_INCLUDED,
				polar_subscription_id: null,
				status: BoostSlotStatuses.ACTIVE,
				current_period_end: null,
				guild_id: null,
				applied_at: null,
				last_moved_at: null,
				created_at: now,
				updated_at: now,
			};
			await this.deps.boostRepository.upsertSlot(row);
			return row;
		}
		if (existing.status === BoostSlotStatuses.EXPIRED) {
			const row: BoostSlotRow = {
				...existing,
				status: BoostSlotStatuses.ACTIVE,
				guild_id: null,
				applied_at: null,
				updated_at: now,
			};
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
	 * Enforces membership in the target guild, the per-user-per-guild
	 * cap and the 3-day move cooldown counted from last_moved_at even
	 * while the slot is unapplied. Removing never touches
	 * last_moved_at.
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
			const guildSlots = await this.deps.boostRepository.listSlotsByGuild(guildId);
			if (exceedsPerGuildCap({guildSlots, userId: user.id.toString(), movingSlotId: slot.slot_id, now})) {
				throw new BadRequestError({
					code: APIErrorCodes.BAD_REQUEST,
					message: `You can apply at most ${BOOST_MAX_PER_USER_PER_GUILD} of your boosts to the same server`,
					data: {reason: 'boost_per_guild_cap', limit: BOOST_MAX_PER_USER_PER_GUILD},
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
	 * guild at checkout): it applies only if the user is a member and
	 * the per-user-per-guild cap allows it, otherwise the slot is left
	 * unapplied for the user to place themselves.
	 */
	async syncExtraSlot(params: {
		userId: UserID;
		polarSubscriptionId: string;
		status: string;
		currentPeriodEnd: Date | null;
		applyGuildId?: GuildID | null;
		/** 0-based index inside a multi-boost purchase; 0 keeps the legacy slot id. */
		slotIndex?: number;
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
				await this.expireSlot(existing, now);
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
				guildId = await this.resolveCheckoutGuild(params.userId, slotId, params.applyGuildId, now);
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
	 * slot, so the per-user-per-guild cap leaves extras unapplied.
	 */
	async syncExtraSlots(params: {
		userId: UserID;
		polarSubscriptionId: string;
		status: string;
		currentPeriodEnd: Date | null;
		applyGuildId?: GuildID | null;
		quantity: number;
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
	 * buyer is not a member (or the guild is gone) or already counts the
	 * per-user-per-guild cap there.
	 */
	private async resolveCheckoutGuild(
		userId: UserID,
		slotId: string,
		guildId: GuildID,
		now: Date,
	): Promise<GuildID | null> {
		const guild = await this.deps.guildRepository.findUnique(guildId);
		if (!guild) return null;
		const member = await this.deps.guildRepository.getMember(guildId, userId);
		if (!member && guild.ownerId !== userId) return null;
		const guildSlots = await this.deps.boostRepository.listSlotsByGuild(guildId);
		if (exceedsPerGuildCap({guildSlots, userId: userId.toString(), movingSlotId: slotId, now})) {
			return null;
		}
		return guildId;
	}

	/** Expires a slot, unapplying it and recalculating its guild. */
	async expireSlot(slot: BoostSlotRow, now: Date = new Date()): Promise<void> {
		const previousGuildId = slot.guild_id;
		const updated: BoostSlotRow = {
			...slot,
			status: BoostSlotStatuses.EXPIRED,
			guild_id: null,
			applied_at: null,
			updated_at: now,
		};
		await this.deps.boostRepository.upsertSlot(updated, slot);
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
	async recalculateGuild(
		guildId: GuildID,
		options: {now?: Date; dispatch?: boolean} = {},
	): Promise<GuildBoostStateRow | null> {
		const now = options.now ?? new Date();
		const guild = await this.deps.guildRepository.findUnique(guildId);
		if (!guild) return null;
		const slots = await this.deps.boostRepository.listSlotsByGuild(guildId);
		const count = slots.filter((slot) => slotCountsTowardGuild(slot, now)).length;
		const existing = await this.deps.boostRepository.findGuildState(guildId);
		const state = existing ?? defaultGuildBoostState(guildId, now);
		const sourcesBefore = backfilledVanitySources(existing, guild);
		const transition = vanityGraceTransition({
			boostCount: count,
			sources: sourcesBefore,
			graceUntil: state.vanity_grace_until,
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
			updated_at: now,
		};
		await this.deps.boostRepository.upsertGuildState(nextState);

		let updatedGuild: Guild = await syncGuildVanityFeature(this.deps, guild, transition.sources);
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
		} else if (transition.action === 'expire_grace') {
			await this.notifyOwner(
				updatedGuild,
				transition.sources.length > 0
					? `La gracia de mejoras de «${updatedGuild.name}» venció, pero el servidor conserva su enlace personalizado por otra vía.`
					: `La gracia de mejoras de «${updatedGuild.name}» venció y su enlace personalizado quedó liberado. ` +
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
		const counting = slots
			.filter((slot) => slotCountsTowardGuild(slot, now))
			.sort((a, b) => (a.applied_at?.getTime() ?? 0) - (b.applied_at?.getTime() ?? 0));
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
			vanity_sources: state?.vanity_sources ? Array.from(state.vanity_sources) : [],
			tag: {
				text: state?.tag_text ?? null,
				icon: state?.tag_icon ?? null,
				unlocked: count >= BOOST_TAG_REQUIRED_COUNT,
			},
		};
	}

	/**
	 * Hourly safety net for lost events: expires extra slots whose paid
	 * period ended, included slots whose Premium lapsed, and guilds
	 * whose vanity grace ran out. Webhooks remain the primary path.
	 */
	async sweep(now: Date = new Date()): Promise<BoostSweepResult> {
		const result: BoostSweepResult = {
			expired_extra_slots: 0,
			expired_included_slots: 0,
			recalculated_guilds: 0,
		};
		const slots = await this.deps.boostRepository.listAllSlots();
		for (const slot of slots) {
			if (slot.status === BoostSlotStatuses.EXPIRED) continue;
			if (slot.source === BoostSlotSources.EXTRA_SUBSCRIPTION && isExtraSlotPeriodExpired(slot, now)) {
				await this.expireSlot(slot, now);
				result.expired_extra_slots += 1;
			} else if (slot.source === BoostSlotSources.PREMIUM_INCLUDED) {
				const owner = await this.deps.userRepository.findUnique(slot.user_id);
				if (!owner || !hasPremiumForBoost(owner)) {
					await this.expireSlot(slot, now);
					result.expired_included_slots += 1;
				}
			}
		}
		const states = await this.deps.boostRepository.listAllGuildStates();
		for (const state of states) {
			if (state.vanity_grace_until != null && state.vanity_grace_until.getTime() <= now.getTime()) {
				await this.recalculateGuild(state.guild_id, {now, dispatch: true});
				result.recalculated_guilds += 1;
			}
		}
		return result;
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
