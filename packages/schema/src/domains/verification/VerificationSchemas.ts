// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	VERIFICATION_ABOUT_MAX_LENGTH,
	VERIFICATION_ABOUT_MIN_LENGTH,
	VERIFICATION_AUDIENCE_MAX_LENGTH,
	VERIFICATION_AUDIENCE_MIN_LENGTH,
	VERIFICATION_ENTITY_NAME_MAX_LENGTH,
	VERIFICATION_MAX_SOCIAL_LINKS,
	VERIFICATION_MIN_SOCIAL_LINKS,
	VERIFICATION_WEBSITE_MAX_LENGTH,
	VerificationApplicationStatus,
	VerificationEntityTypes,
} from '@larixy/constants/src/VerificationConstants';
import {PartnerSocialLinkSchema} from '@larixy/schema/src/domains/guild/GuildPartnerProgramSchemas';
import {SnowflakeStringType, withOpenApiType} from '@larixy/schema/src/primitives/SchemaPrimitives';
import {z} from 'zod';

const VERIFICATION_ENTITY_TYPE_MAX = Math.max(...Object.values(VerificationEntityTypes));

export const VerificationApplicationRequest = z.object({
	entity_type: z
		.number()
		.int()
		.min(0)
		.max(VERIFICATION_ENTITY_TYPE_MAX)
		.describe('Type of public entity applying for verification'),
	entity_name: z
		.string()
		.min(1)
		.max(VERIFICATION_ENTITY_NAME_MAX_LENGTH)
		.describe('Public name of the person, project, organization, or community'),
	about: z
		.string()
		.min(VERIFICATION_ABOUT_MIN_LENGTH)
		.max(VERIFICATION_ABOUT_MAX_LENGTH)
		.describe('Who the applicant is and why they are publicly relevant'),
	audience: z
		.string()
		.min(VERIFICATION_AUDIENCE_MIN_LENGTH)
		.max(VERIFICATION_AUDIENCE_MAX_LENGTH)
		.describe('Verifiable audience size and where reviewers can confirm it'),
	website: z.string().max(VERIFICATION_WEBSITE_MAX_LENGTH).nullish().describe('Website of the person or project'),
	social_links: z
		.array(PartnerSocialLinkSchema)
		.min(VERIFICATION_MIN_SOCIAL_LINKS)
		.max(VERIFICATION_MAX_SOCIAL_LINKS)
		.describe('Links that prove the public audience; at least one is required'),
	confirm_accuracy: z
		.literal(true)
		.describe(
			'The applicant confirms they are the owner or an official representative and the information is accurate',
		),
});

export type VerificationApplicationRequest = z.infer<typeof VerificationApplicationRequest>;

const VerificationApplicationFields = {
	status: z.string().describe('Application status'),
	entity_type: z.number().describe('Type of public entity'),
	entity_name: z.string().describe('Public name of the person or project'),
	about: z.string().describe('Who the applicant is and why they are publicly relevant'),
	audience: z.string().describe('Verifiable audience information'),
	website: z.string().nullish().describe('Website of the person or project'),
	social_links: z.array(PartnerSocialLinkSchema).describe('Links proving the public audience'),
	applied_at: z.string().describe('Application timestamp'),
	reviewed_at: z.string().nullish().describe('Review timestamp'),
	review_reason: z.string().nullish().describe('Review reason (approval/rejection)'),
};

export const GuildVerificationApplicationResponse = z.object({
	guild_id: SnowflakeStringType.describe('Guild ID'),
	...VerificationApplicationFields,
});

export type GuildVerificationApplicationResponse = z.infer<typeof GuildVerificationApplicationResponse>;

export const UserVerificationApplicationResponse = z.object({
	user_id: SnowflakeStringType.describe('User ID'),
	...VerificationApplicationFields,
});

export type UserVerificationApplicationResponse = z.infer<typeof UserVerificationApplicationResponse>;

export const GuildVerificationStatusResponse = z.object({
	application: GuildVerificationApplicationResponse.nullish().describe('Current verification application, if any'),
	verified: z.boolean().describe('Whether the guild already has the VERIFIED feature'),
	can_apply: z.boolean().describe('Whether a new application can be submitted now'),
	reapply_available_at: z
		.string()
		.nullish()
		.describe('When a rejected applicant can apply again, or null when there is no active cooldown'),
	requirements: z.object({
		reapply_cooldown_days: z.number().describe('Days to wait before reapplying after a rejection'),
	}),
});

export type GuildVerificationStatusResponse = z.infer<typeof GuildVerificationStatusResponse>;

export const UserVerificationStatusResponse = z.object({
	application: UserVerificationApplicationResponse.nullish().describe('Current verification application, if any'),
	verified: z.boolean().describe('Whether the account already has the VERIFIED flag'),
	can_apply: z.boolean().describe('Whether a new application can be submitted now'),
	reapply_available_at: z
		.string()
		.nullish()
		.describe('When a rejected applicant can apply again, or null when there is no active cooldown'),
	requirements: z.object({
		reapply_cooldown_days: z.number().describe('Days to wait before reapplying after a rejection'),
	}),
});

export type UserVerificationStatusResponse = z.infer<typeof UserVerificationStatusResponse>;

export const VerificationAdminGuildApplicationResponse = GuildVerificationApplicationResponse.extend({
	guild_name: z.string().describe('Guild name'),
	guild_icon: z.string().nullable().describe('Guild icon hash'),
	guild_owner_id: SnowflakeStringType.describe('Guild owner user ID'),
	guild_owner_username: z.string().nullable().describe('Guild owner username'),
	guild_owner_global_name: z.string().nullable().describe('Guild owner display name'),
	guild_owner_discriminator: z.string().nullable().describe('Guild owner discriminator'),
	guild_member_count: z.number().describe('Approximate member count'),
});

export type VerificationAdminGuildApplicationResponse = z.infer<typeof VerificationAdminGuildApplicationResponse>;

export const VerificationAdminGuildApplicationListResponse = z.array(VerificationAdminGuildApplicationResponse);

export const VerificationAdminUserApplicationResponse = UserVerificationApplicationResponse.extend({
	user_username: z.string().nullable().describe('Account username'),
	user_global_name: z.string().nullable().describe('Account display name'),
	user_discriminator: z.string().nullable().describe('Account discriminator'),
	user_avatar: z.string().nullable().describe('Account avatar hash'),
});

export type VerificationAdminUserApplicationResponse = z.infer<typeof VerificationAdminUserApplicationResponse>;

export const VerificationAdminUserApplicationListResponse = z.array(VerificationAdminUserApplicationResponse);

const VerificationReviewReason = withOpenApiType(
	z.string().max(500).describe('Review reason'),
	'VerificationReviewReason',
);
const VerificationRejectionReason = withOpenApiType(
	z.string().min(1).max(500).describe('Rejection reason'),
	'VerificationRejectionReason',
);

export const VerificationAdminApplicationUpdateRequest = z.discriminatedUnion('status', [
	z.object({
		status: z.literal(VerificationApplicationStatus.APPROVED).describe('Approve the pending application'),
		reason: VerificationReviewReason.optional(),
	}),
	z.object({
		status: z.literal(VerificationApplicationStatus.REJECTED).describe('Reject the pending application'),
		reason: VerificationRejectionReason,
	}),
]);

export type VerificationAdminApplicationUpdateRequest = z.infer<typeof VerificationAdminApplicationUpdateRequest>;
