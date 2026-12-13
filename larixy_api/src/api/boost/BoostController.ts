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
	CreateBoostCheckoutRequest,
	GuildBoostParam,
	GuildBoostsResponse,
	MoveBoostSlotRequest,
	UserBoostsResponse,
} from '@larixy/schema/src/domains/premium/BoostSchemas';
import {UrlResponse} from '@larixy/schema/src/domains/premium/PremiumSchemas';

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
				'Returns every live boost slot the current user owns, ensuring the Premium-included slot exists while Premium is active, plus whether extra boosts can be bought and their current price. A boost counts toward one guild at a time; 3 boosts unlock a server tag and 7 a vanity URL.',
			responseSchema: UserBoostsResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		async (ctx) => {
			const now = new Date();
			const [slots, offer] = await Promise.all([
				ctx.get('boostService').listUserBoosts(ctx.get('user'), now),
				ctx.get('polarService').getBoostOffer(ctx.get('cacheService')),
			]);
			return ctx.json({
				boosts: slots.map((slot) => mapSlot(slot, now)),
				boost_available: offer.available,
				boost_price: offer.price,
			});
		},
	);

	app.post(
		'/users/@me/boosts/polar/checkout',
		RateLimitMiddleware(RateLimitConfigs.POLAR_CHECKOUT),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'create_boost_checkout_session',
			summary: 'Create extra boost checkout session',
			description:
				'Creates a Polar checkout session for one extra server boost subscription. Each purchase is its own recurring subscription and becomes one boost slot once paid; creator codes do not apply to boosts. The optional guild_id names the guild the boost applies to on payment, when the buyer is a member and under the per-guild cap.',
			responseSchema: UrlResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		Validator('json', CreateBoostCheckoutRequest),
		async (ctx) => {
			const {guild_id: guildId} = ctx.req.valid('json');
			const url = await ctx
				.get('polarService')
				.createBoostCheckoutSession(ctx.get('user'), guildId == null ? null : createGuildID(BigInt(guildId)));
			return ctx.json({url});
		},
	);

	app.post(
		'/users/@me/boosts/:slot_id/cancel',
		RateLimitMiddleware(RateLimitConfigs.POLAR_CANCEL),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'cancel_boost_subscription',
			summary: 'Cancel an extra boost subscription',
			description:
				'Cancels the Polar subscription behind one of the current user extra boost slots at the end of its paid period. The boost keeps counting toward its guild until then. The Premium-included boost cannot be cancelled here; it ends with Premium.',
			responseSchema: BoostSlotResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		Validator('param', BoostSlotParam),
		async (ctx) => {
			const {slot_id: slotId} = ctx.req.valid('param');
			const slot = await ctx.get('polarService').cancelBoostSubscription(ctx.get('user'), slotId);
			return ctx.json(mapSlot(slot, new Date()));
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
