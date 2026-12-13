// SPDX-License-Identifier: AGPL-3.0-or-later

import {createGuildID} from '@app/api/BrandedTypes';
import {slotMoveAvailableAtIso} from '@app/api/boost/BoostService';
import type {BoostSlotRow} from '@app/api/database/types/BoostTypes';
import {DefaultUserOnly, LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {OpenAPI} from '@app/api/middleware/ResponseTypeMiddleware';
import {RateLimitConfigs} from '@app/api/RateLimitConfig';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {
	BoostSlotParam,
	BoostSlotResponse,
	GuildBoostParam,
	GuildBoostsResponse,
	MoveBoostSlotRequest,
	UserBoostsResponse,
} from '@larixy/schema/src/domains/premium/BoostSchemas';

function mapSlot(slot: BoostSlotRow, now: Date) {
	return {
		slot_id: slot.slot_id,
		source: slot.source as BoostSlotResponse['source'],
		status: slot.status as BoostSlotResponse['status'],
		guild_id: slot.guild_id?.toString() ?? null,
		applied_at: slot.applied_at?.toISOString() ?? null,
		last_moved_at: slot.last_moved_at?.toISOString() ?? null,
		can_move_at: slotMoveAvailableAtIso(slot, now),
		current_period_end: slot.current_period_end?.toISOString() ?? null,
	};
}

export function BoostController(app: HonoApp) {
	app.get(
		'/users/@me/boosts',
		RateLimitMiddleware(RateLimitConfigs.BOOST_READ),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'list_own_boosts',
			summary: 'List own boost slots',
			description:
				'Returns every live boost slot the current user owns, ensuring the Premium-included slot exists while Premium is active. A boost counts toward one guild at a time; 3 boosts unlock a server tag and 7 a vanity URL.',
			responseSchema: UserBoostsResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		async (ctx) => {
			const now = new Date();
			const slots = await ctx.get('boostService').listUserBoosts(ctx.get('user'), now);
			return ctx.json({boosts: slots.map((slot) => mapSlot(slot, now))});
		},
	);

	app.put(
		'/users/@me/boosts/:slot_id/guild',
		RateLimitMiddleware(RateLimitConfigs.BOOST_WRITE),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'move_boost_slot',
			summary: 'Apply, move or remove a boost slot',
			description:
				'Applies the boost to the given guild, moves it there, or removes it when guild_id is null (payment keeps running). Moving to a different guild is allowed once every 3 days, counted from the last move even while the slot is unapplied, and at most 2 boosts from the same user count in one guild.',
			responseSchema: BoostSlotResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		Validator('param', BoostSlotParam),
		Validator('json', MoveBoostSlotRequest),
		async (ctx) => {
			const now = new Date();
			const {slot_id: slotId} = ctx.req.valid('param');
			const {guild_id: guildId} = ctx.req.valid('json');
			const slot = await ctx.get('boostService').moveSlot({
				user: ctx.get('user'),
				slotId,
				guildId: guildId == null ? null : createGuildID(BigInt(guildId)),
				now,
			});
			return ctx.json(mapSlot(slot, now));
		},
	);

	app.get(
		'/guilds/:guild_id/boosts',
		RateLimitMiddleware(RateLimitConfigs.BOOST_READ),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'get_guild_boosts',
			summary: 'Get guild boost state',
			description:
				'Returns the guild boost count, level (1 server tag at 3 boosts, 2 vanity at 7), current boosters, vanity grace deadline and sources, and the configured server tag. Members only.',
			responseSchema: GuildBoostsResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		Validator('param', GuildBoostParam),
		async (ctx) => {
			const {guild_id: guildId} = ctx.req.valid('param');
			const summary = await ctx.get('boostService').getGuildBoosts({
				user: ctx.get('user'),
				guildId: createGuildID(BigInt(guildId)),
			});
			return ctx.json(summary);
		},
	);
}
