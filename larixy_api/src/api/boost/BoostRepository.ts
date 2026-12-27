// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {BatchBuilder, fetchMany, fetchOne} from '@app/api/database/CassandraQueryExecution';
import type {
	BoostEventRow,
	BoostSlotByGuildRow,
	BoostSlotRow,
	GuildBoostStateRow,
} from '@app/api/database/types/BoostTypes';
import {
	BoostEventsByGuild,
	BoostEventsByUser,
	BoostSlots,
	BoostSlotsByGuild,
	BoostSlotsByPolarSubscription,
	BoostSlotsByUser,
	GuildBoostStates,
} from '@app/api/Tables';

const FETCH_SLOT_QUERY = BoostSlots.selectCql({where: BoostSlots.where.eq('slot_id'), limit: 1});
const LIST_SLOTS_BY_USER_QUERY = BoostSlotsByUser.selectCql({
	where: BoostSlotsByUser.where.eq('user_id'),
});
const LIST_SLOTS_BY_GUILD_QUERY = BoostSlotsByGuild.selectCql({
	where: BoostSlotsByGuild.where.eq('guild_id'),
});
const FETCH_SLOT_BY_POLAR_QUERY = BoostSlotsByPolarSubscription.selectCql({
	where: BoostSlotsByPolarSubscription.where.eq('polar_subscription_id'),
	limit: 1,
});
// The hourly sweep scans both tables whole: boost volume is bounded by
// paying users, and the scan is the safety net for lost webhooks. If
// this ever grows past a comfortable scan, add a by-status mirror.
const LIST_ALL_SLOTS_QUERY = BoostSlots.selectCql({});
const FETCH_GUILD_STATE_QUERY = GuildBoostStates.selectCql({
	where: GuildBoostStates.where.eq('guild_id'),
	limit: 1,
});
const LIST_ALL_GUILD_STATES_QUERY = GuildBoostStates.selectCql({});
const LIST_EVENTS_BY_USER_QUERY = BoostEventsByUser.selectCql({
	where: BoostEventsByUser.where.eq('user_id'),
});

export class BoostRepository {
	async findSlot(slotId: string): Promise<BoostSlotRow | null> {
		return fetchOne<BoostSlotRow>(FETCH_SLOT_QUERY, {slot_id: slotId});
	}

	async listSlotsByUser(userId: UserID): Promise<Array<BoostSlotRow>> {
		return fetchMany<BoostSlotRow>(LIST_SLOTS_BY_USER_QUERY, {user_id: userId});
	}

	async listSlotsByGuild(guildId: GuildID): Promise<Array<BoostSlotRow>> {
		return fetchMany<BoostSlotRow>(LIST_SLOTS_BY_GUILD_QUERY, {guild_id: guildId});
	}

	async findSlotByPolarSubscription(polarSubscriptionId: string): Promise<BoostSlotRow | null> {
		return fetchOne<BoostSlotRow>(FETCH_SLOT_BY_POLAR_QUERY, {polar_subscription_id: polarSubscriptionId});
	}

	async listAllSlots(): Promise<Array<BoostSlotRow>> {
		return fetchMany<BoostSlotRow>(LIST_ALL_SLOTS_QUERY, {});
	}

	/**
	 * Writes the slot and its mirrors in one batch. Pass the previous
	 * row when the slot may have moved guilds or changed Polar
	 * subscription so stale mirror rows are deleted in the same batch;
	 * without it, a moved slot would keep counting in the old guild.
	 */
	async upsertSlot(row: BoostSlotRow, previous?: BoostSlotRow | null): Promise<void> {
		const batch = new BatchBuilder();
		batch.addPrepared(BoostSlots.insert(row));
		batch.addPrepared(BoostSlotsByUser.insert(row));
		if (row.guild_id != null) {
			batch.addPrepared(BoostSlotsByGuild.insert(row as BoostSlotByGuildRow));
		}
		if (previous?.guild_id != null && previous.guild_id !== row.guild_id) {
			batch.addPrepared(BoostSlotsByGuild.deleteByPk({guild_id: previous.guild_id, slot_id: row.slot_id}));
		}
		if (row.polar_subscription_id != null) {
			batch.addPrepared(
				BoostSlotsByPolarSubscription.insert({...row, polar_subscription_id: row.polar_subscription_id}),
			);
		}
		if (previous?.polar_subscription_id != null && previous.polar_subscription_id !== row.polar_subscription_id) {
			batch.addPrepared(
				BoostSlotsByPolarSubscription.deleteByPk({
					polar_subscription_id: previous.polar_subscription_id,
				}),
			);
		}
		await batch.execute();
	}

	async findGuildState(guildId: GuildID): Promise<GuildBoostStateRow | null> {
		return fetchOne<GuildBoostStateRow>(FETCH_GUILD_STATE_QUERY, {guild_id: guildId});
	}

	async listAllGuildStates(): Promise<Array<GuildBoostStateRow>> {
		return fetchMany<GuildBoostStateRow>(LIST_ALL_GUILD_STATES_QUERY, {});
	}

	async upsertGuildState(row: GuildBoostStateRow): Promise<void> {
		const batch = new BatchBuilder();
		// Rows written before a column existed lack it; fill nulls so
		// every write carries the full current shape.
		batch.addPrepared(
			GuildBoostStates.insert({
				...row,
				booster_role_id: row.booster_role_id ?? null,
				grace_last_used_at: row.grace_last_used_at ?? null,
				vanity_reserved_until: row.vanity_reserved_until ?? null,
				tag_removed_text: row.tag_removed_text ?? null,
				tag_removed_icon: row.tag_removed_icon ?? null,
				tag_edit_locked_until: row.tag_edit_locked_until ?? null,
			}),
		);
		await batch.execute();
	}

	/**
	 * Appends slot events (by owner, plus a mirror per guild involved).
	 * Append-only: events are never updated or deleted, so a streak
	 * derived from them can be re-derived and audited.
	 */
	async appendBoostEvents(events: Array<BoostEventRow>): Promise<void> {
		if (events.length === 0) return;
		const batch = new BatchBuilder();
		for (const event of events) {
			batch.addPrepared(BoostEventsByUser.insert(event));
			const guildIds = new Set([event.from_guild_id, event.to_guild_id].filter((id) => id != null));
			for (const guildId of guildIds) {
				batch.addPrepared(BoostEventsByGuild.insert({...event, guild_id: guildId}));
			}
		}
		await batch.execute();
	}

	async listBoostEventsByUser(userId: UserID): Promise<Array<BoostEventRow>> {
		return fetchMany<BoostEventRow>(LIST_EVENTS_BY_USER_QUERY, {user_id: userId});
	}
}
