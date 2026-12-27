// SPDX-License-Identifier: AGPL-3.0-or-later

import {PremiumPolarPrice} from '@larixy/schema/src/domains/premium/PremiumSchemas';
import {z} from 'zod';

export const BoostSlotSourceSchema = z.enum(['premium_included', 'extra_subscription']);

export type BoostSlotSourceSchema = z.infer<typeof BoostSlotSourceSchema>;

export const BoostSlotStatusSchema = z.enum(['active', 'past_due', 'cancel_at_period_end', 'expired']);

export type BoostSlotStatusSchema = z.infer<typeof BoostSlotStatusSchema>;

export const BoostSlotResponse = z.object({
	slot_id: z.string().describe('The unique identifier of this boost slot'),
	source: BoostSlotSourceSchema.describe(
		'premium_included for the boost included with Premium, extra_subscription for a separately purchased boost',
	),
	status: BoostSlotStatusSchema.describe(
		'Slot status; past_due still counts toward the guild level while the payment retries',
	),
	guild_id: z.string().nullable().describe('Guild the boost is applied to, or null when unapplied'),
	applied_at: z.string().nullable().describe('ISO timestamp when the boost was applied to its guild'),
	last_moved_at: z
		.string()
		.nullable()
		.describe('ISO timestamp of the last move; the 3-day move cooldown runs from here'),
	can_move_at: z
		.string()
		.nullable()
		.describe('ISO timestamp when the boost may move to another guild, or null when it may move now'),
	current_period_end: z
		.string()
		.nullable()
		.describe('ISO timestamp when the paid period of an extra boost ends, or null for the included boost'),
});

export type BoostSlotResponse = z.infer<typeof BoostSlotResponse>;

/**
 * The server tag a user currently shows next to their name, resolved
 * server-side: it is only present while the user is still a member of
 * that guild, the guild still reaches the tag level (3 boosts) and a
 * tag is configured. The stored choice (primary_guild_id) survives
 * dropping below the level, so the tag returns on its own.
 */
export const PrimaryGuildTagResponse = z.object({
	guild_id: z.string().describe('Guild whose server tag this is'),
	text: z.string().describe('Tag text, at most 4 characters'),
	icon: z.string().nullable().describe('Tag icon emoji, or null when the guild configured text only'),
});

export type PrimaryGuildTagResponse = z.infer<typeof PrimaryGuildTagResponse>;

export const UserBoostsResponse = z.object({
	boosts: z.array(BoostSlotResponse).describe('Every live boost slot the current user owns'),
	primary_guild_id: z
		.string()
		.nullable()
		.describe('Guild whose server tag the current user chose to show, or null when none is chosen'),
	primary_guild_tag: PrimaryGuildTagResponse.nullable().describe(
		'The chosen server tag resolved right now, or null when it is not currently valid (guild below the tag level, tag not configured, or no longer a member)',
	),
	boost_available: z
		.boolean()
		.describe('Whether extra boost subscriptions can be bought on this instance through Polar'),
	boost_price: PremiumPolarPrice.nullable().describe(
		'Current Polar price of one extra boost subscription, null when boosts are not available or the price could not be loaded',
	),
});

export const CreateBoostCheckoutRequest = z.object({
	quantity: z
		.number()
		.int()
		.min(1)
		.max(10)
		.default(1)
		.describe(
			'How many extra boosts to buy in this purchase; one recurring subscription carrying that many boost slots',
		),
	guild_id: z
		.string()
		.regex(/^\d+$/)
		.nullish()
		.describe(
			'Guild to apply the boost to once the purchase completes, when the buyer is a member; omit to leave the boost unapplied',
		),
});

export type CreateBoostCheckoutRequest = z.infer<typeof CreateBoostCheckoutRequest>;

export type UserBoostsResponse = z.infer<typeof UserBoostsResponse>;

export const BoostSlotParam = z.object({
	slot_id: z.string().min(1).max(64).describe('The boost slot to move'),
});

export const MoveBoostSlotRequest = z.object({
	guild_id: z
		.string()
		.regex(/^\d+$/)
		.nullable()
		.describe('Guild to apply the boost to, or null to remove it without cancelling payment'),
});

export type MoveBoostSlotRequest = z.infer<typeof MoveBoostSlotRequest>;

export const GuildBoostParam = z.object({
	guild_id: z.string().regex(/^\d+$/).describe('The guild to read boost state for'),
});

export const GuildBoosterResponse = z.object({
	user_id: z.string().describe('User who applied this boost'),
	applied_at: z.string().nullable().describe('ISO timestamp when this boost was applied'),
});

export const GuildBoostsResponse = z.object({
	guild_id: z.string().describe('The guild these boosts belong to'),
	boost_count: z.number().describe('Boosts currently counting toward the guild level'),
	level: z.number().describe('Boost level: 0 below 3 boosts, 1 (server tag) at 3, 2 (vanity) at 7'),
	boosters: z.array(GuildBoosterResponse).describe('Members whose boosts currently count, oldest first'),
	vanity_grace_until: z
		.string()
		.nullable()
		.describe('ISO timestamp when the vanity grace period ends, or null when not in grace'),
	grace_available_at: z
		.string()
		.nullable()
		.describe(
			'ISO timestamp when the next boost grace may start (one grace every 30 days per guild), or null when a grace is available now',
		),
	vanity_reserved_until: z
		.string()
		.nullable()
		.describe(
			'ISO timestamp until which the vanity code stays reserved for this guild while the link is closed, or null',
		),
	vanity_sources: z
		.array(z.string())
		.describe('Paths currently granting the vanity URL: boost, partner, manual or verified'),
	tag: z.object({
		text: z.string().nullable().describe('Configured server tag text, kept while below the tag level'),
		icon: z.string().nullable().describe('Configured server tag icon, kept while below the tag level'),
		unlocked: z.boolean().describe('Whether the guild currently reaches the server tag level'),
	}),
});

export type GuildBoostsResponse = z.infer<typeof GuildBoostsResponse>;

export const UpdateGuildTagRequest = z.object({
	text: z
		.string()
		.min(1)
		.max(16)
		.describe('Server tag text: 1 to 4 characters, letters and numbers only. Requires the guild to reach 3 boosts.'),
	icon: z.string().max(16).nullish().describe('Server tag icon: a single emoji, or null/omitted for a text-only tag'),
});

export type UpdateGuildTagRequest = z.infer<typeof UpdateGuildTagRequest>;

export const GuildTagResponse = z.object({
	guild_id: z.string().describe('The guild whose tag was configured'),
	text: z.string().nullable().describe('Configured server tag text'),
	icon: z.string().nullable().describe('Configured server tag icon emoji'),
	unlocked: z.boolean().describe('Whether the guild currently reaches the server tag level'),
});

export type GuildTagResponse = z.infer<typeof GuildTagResponse>;

export const SetPrimaryGuildRequest = z.object({
	guild_id: z
		.string()
		.regex(/^\d+$/)
		.nullable()
		.describe(
			'Guild whose server tag to show next to your name, or null to stop showing one. You must be a member and the guild must have its tag unlocked and configured.',
		),
});

export type SetPrimaryGuildRequest = z.infer<typeof SetPrimaryGuildRequest>;

export const PrimaryGuildResponse = z.object({
	primary_guild_id: z.string().nullable().describe('Guild whose server tag is now chosen, or null when cleared'),
	primary_guild_tag: PrimaryGuildTagResponse.nullable().describe('The chosen tag resolved right now, or null'),
});

export type PrimaryGuildResponse = z.infer<typeof PrimaryGuildResponse>;

export const EligibleGuildTagResponse = z.object({
	guild_id: z.string().describe('Guild whose tag can be worn'),
	guild_name: z.string().describe('Guild name, for the profile selector label'),
	tag: PrimaryGuildTagResponse.describe('The live configured tag of this guild'),
	selected: z.boolean().describe('Whether this is the guild whose tag the user currently chose'),
});

export type EligibleGuildTagResponse = z.infer<typeof EligibleGuildTagResponse>;

export const EligibleGuildTagsResponse = z.object({
	primary_guild_id: z
		.string()
		.nullable()
		.describe('Guild whose server tag the current user chose to show, or null when none is chosen'),
	primary_guild_tag: PrimaryGuildTagResponse.nullable().describe('The chosen server tag resolved right now, or null'),
	guilds: z
		.array(EligibleGuildTagResponse)
		.describe('Guilds the user belongs to whose server tag is unlocked and configured, sorted by guild name'),
});

export type EligibleGuildTagsResponse = z.infer<typeof EligibleGuildTagsResponse>;

export const GuildTagReviewEntryResponse = z.object({
	guild_id: z.string().describe('Guild whose configured tag matches the moderation filter'),
	text: z.string().describe('Configured tag text awaiting manual staff review'),
	icon: z.string().nullable().describe('Configured tag icon emoji, or null'),
	boost_count: z.number().describe('Boosts currently counting toward the guild level'),
	tag_updated_at: z.string().nullable().describe('ISO timestamp of the last tag change, or null'),
});

export type GuildTagReviewEntryResponse = z.infer<typeof GuildTagReviewEntryResponse>;

export const GuildTagReviewResponse = z.object({
	guilds: z
		.array(GuildTagReviewEntryResponse)
		.describe('Existing tags matching the moderation filter, flagged for manual review and never auto-deleted'),
});

export type GuildTagReviewResponse = z.infer<typeof GuildTagReviewResponse>;

export const RemoveGuildTagResponse = z.object({
	guild_id: z.string().describe('Guild whose tag staff removed'),
	removed_text: z.string().nullable().describe('Tag text that was removed, or null when none was configured'),
	removed_icon: z.string().nullable().describe('Tag icon that was removed, or null'),
	tag_edit_locked_until: z
		.string()
		.describe('ISO timestamp until which the guild cannot edit its server tag after the staff removal'),
});

export type RemoveGuildTagResponse = z.infer<typeof RemoveGuildTagResponse>;
