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
import {Permissions} from '@larixy/constants/src/ChannelConstants';
import {
	BoostSlotParam,
	BoostSlotResponse,
	CreateBoostCheckoutRequest,
	EligibleGuildTagsResponse,
	GuildBoostParam,
	GuildBoostsResponse,
	GuildTagResponse,
	MoveBoostSlotRequest,
	PrimaryGuildResponse,
	SetPrimaryGuildRequest,
	UpdateGuildTagRequest,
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
			const user = ctx.get('user');
			const [slots, offer, primaryTag] = await Promise.all([
				ctx.get('boostService').listUserBoosts(user, now),
				ctx.get('polarService').getBoostOffer(ctx.get('cacheService')),
				ctx.get('boostService').resolveUserPrimaryTag(user),
			]);
			return ctx.json({
				boosts: slots.map((slot) => mapSlot(slot, now)),
				primary_guild_id: user.primaryGuildId?.toString() ?? null,
				primary_guild_tag: primaryTag,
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
				'Creates a Polar checkout session for extra server boosts. Each purchase is its own recurring subscription carrying quantity boost slots (default 1) once paid; creator codes do not apply to boosts. The optional guild_id names the guild the boosts apply to on payment, when the buyer is a member.',
			responseSchema: UrlResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		Validator('json', CreateBoostCheckoutRequest),
		async (ctx) => {
			const {guild_id: guildId, quantity} = ctx.req.valid('json');
			const url = await ctx
				.get('polarService')
				.createBoostCheckoutSession(
					ctx.get('user'),
					guildId == null ? null : createGuildID(BigInt(guildId)),
					quantity ?? 1,
				);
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
				'Applies the boost to the given guild, moves it there, or removes it when guild_id is null (payment keeps running). Moving to a different guild is allowed once every 3 days, counted from the last move even while the slot is unapplied. There is no per-user-per-guild cap.',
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

	app.put(
		'/guilds/:guild_id/boosts/tag',
		RateLimitMiddleware(RateLimitConfigs.BOOST_WRITE),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'configure_guild_server_tag',
			summary: 'Configure the guild server tag',
			description:
				'Sets the server tag (text of 1 to 4 letters or numbers, plus an optional single-emoji icon) members can show next to their name. Requires MANAGE_GUILD and the guild reaching 3 boosts. Offensive or impersonating text and icons are rejected, the tag can change once per hour, and after a staff removal editing stays locked for 30 days. The configuration is kept if the guild later drops below 3; it just stops painting until the level returns.',
			responseSchema: GuildTagResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		Validator('param', GuildBoostParam),
		Validator('json', UpdateGuildTagRequest),
		async (ctx) => {
			const {guild_id: guildIdParam} = ctx.req.valid('param');
			const guildId = createGuildID(BigInt(guildIdParam));
			const {checkPermission} = await ctx
				.get('guildService')
				.getGuildAuthenticated({userId: ctx.get('user').id, guildId});
			await checkPermission(Permissions.MANAGE_GUILD);
			const {text, icon} = ctx.req.valid('json');
			const tag = await ctx.get('boostService').configureGuildTag({guildId, text, icon: icon ?? null});
			return ctx.json(tag);
		},
	);

	app.get(
		'/users/@me/guild-tags/eligible',
		RateLimitMiddleware(RateLimitConfigs.BOOST_READ),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'list_eligible_guild_tags',
			summary: 'List server tags you can wear',
			description:
				'Returns every guild you belong to whose server tag is unlocked (3 boosts) and configured, with the tag preview and whether it is the one you currently chose, plus your current choice resolved right now. Powers the profile server tag selector; choosing still goes through PUT /users/@me/primary-guild.',
			responseSchema: EligibleGuildTagsResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		async (ctx) => {
			const result = await ctx.get('boostService').listEligibleGuildTags(ctx.get('user'));
			return ctx.json(result);
		},
	);

	app.put(
		'/users/@me/primary-guild',
		RateLimitMiddleware(RateLimitConfigs.BOOST_WRITE),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'set_primary_guild',
			summary: 'Choose the server tag to show',
			description:
				'Chooses the guild whose server tag shows next to your name, or clears it with guild_id null. You must be a member of the guild and its tag must be unlocked (3 boosts) and configured. The choice is kept if the guild later drops below the level; the tag simply stops painting until it returns.',
			responseSchema: PrimaryGuildResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: 'Premium',
		}),
		Validator('json', SetPrimaryGuildRequest),
		async (ctx) => {
			const {guild_id: guildId} = ctx.req.valid('json');
			const result = await ctx.get('boostService').setPrimaryGuild({
				user: ctx.get('user'),
				guildId: guildId == null ? null : createGuildID(BigInt(guildId)),
			});
			return ctx.json(result);
		},
	);
}
