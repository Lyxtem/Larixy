// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	PARTNER_ABOUT_MAX_LENGTH,
	PARTNER_ABOUT_MIN_LENGTH,
	PARTNER_MAX_SOCIAL_LINKS,
	PARTNER_SOCIAL_PLATFORM_MAX_LENGTH,
	PARTNER_SOCIAL_URL_MAX_LENGTH,
	PARTNER_WEBSITE_MAX_LENGTH,
	PARTNER_WHY_MAX_LENGTH,
	PARTNER_WHY_MIN_LENGTH,
	PartnerApplicationStatus,
	PartnerChecklistStatus,
	PartnerCommunityTypes,
} from '@larixy/constants/src/PartnerProgramConstants';
import {SnowflakeStringType, withOpenApiType} from '@larixy/schema/src/primitives/SchemaPrimitives';
import {z} from 'zod';

const PARTNER_COMMUNITY_TYPE_MAX = Math.max(...Object.values(PartnerCommunityTypes));

export const PartnerSocialLinkSchema = z.object({
	platform: z.string().min(1).max(PARTNER_SOCIAL_PLATFORM_MAX_LENGTH).describe('Platform name (e.g. YouTube, Twitch, Kick, X, GitHub)'),
	url: z
		.string()
		.max(PARTNER_SOCIAL_URL_MAX_LENGTH)
		.refine((value) => value.startsWith('https://') || value.startsWith('http://'), {
			error: 'Social link must be an http(s) URL',
		})
		.describe('Link to the profile or channel on that platform'),
});

export type PartnerSocialLinkSchema = z.infer<typeof PartnerSocialLinkSchema>;

export const PartnerProgramApplicationRequest = z.object({
	community_type: z
		.number()
		.int()
		.min(0)
		.max(PARTNER_COMMUNITY_TYPE_MAX)
		.describe('Type of community applying for the Partner program'),
	about: z
		.string()
		.min(PARTNER_ABOUT_MIN_LENGTH)
		.max(PARTNER_ABOUT_MAX_LENGTH)
		.describe('What the community is about'),
	website: z.string().max(PARTNER_WEBSITE_MAX_LENGTH).nullish().describe('Website of the community or project'),
	social_links: z
		.array(PartnerSocialLinkSchema)
		.max(PARTNER_MAX_SOCIAL_LINKS)
		.optional()
		.describe('Links to the community or creator profiles on other platforms'),
	why_partner: z
		.string()
		.min(PARTNER_WHY_MIN_LENGTH)
		.max(PARTNER_WHY_MAX_LENGTH)
		.describe('Why the community wants to become a Partner'),
	confirm_accuracy: z
		.literal(true)
		.describe('The applicant confirms they are the server owner or an official representative and the information is accurate'),
});

export type PartnerProgramApplicationRequest = z.infer<typeof PartnerProgramApplicationRequest>;

export const PartnerMetricsSnapshotSchema = z.object({
	member_count: z.number().describe('Member count when the snapshot was taken'),
	guild_age_days: z.number().describe('Server age in days when the snapshot was taken'),
	weekly_joins: z.array(z.number()).describe('New members per week, most recent week first'),
	retention_percent: z.number().nullable().describe('Week 1 retention percentage, or null when there is not enough data'),
	retention_cohort_size: z.number().describe('Number of members in the retention cohort'),
});

export type PartnerMetricsSnapshotSchema = z.infer<typeof PartnerMetricsSnapshotSchema>;

export const PartnerProgramApplicationResponse = z.object({
	guild_id: SnowflakeStringType.describe('Guild ID'),
	status: z.string().describe('Application status'),
	community_type: z.number().describe('Type of community'),
	about: z.string().describe('What the community is about'),
	website: z.string().nullish().describe('Website of the community or project'),
	social_links: z.array(PartnerSocialLinkSchema).describe('Links to profiles on other platforms'),
	why_partner: z.string().describe('Why the community wants to become a Partner'),
	metrics_snapshot: PartnerMetricsSnapshotSchema.nullish().describe('Server metrics captured when the application was submitted'),
	applied_at: z.string().describe('Application timestamp'),
	reviewed_at: z.string().nullish().describe('Review timestamp'),
	review_reason: z.string().nullish().describe('Review reason (approval/rejection)'),
});

export type PartnerProgramApplicationResponse = z.infer<typeof PartnerProgramApplicationResponse>;

export const PartnerChecklistItemResponse = z.object({
	key: z.string().describe('Checklist requirement key'),
	status: z
		.enum([PartnerChecklistStatus.MET, PartnerChecklistStatus.UNMET, PartnerChecklistStatus.INSUFFICIENT_DATA])
		.describe('Whether the requirement is met, unmet, or cannot be measured yet'),
	current: z.union([z.number(), z.boolean()]).nullable().describe('Current measured value'),
	required: z.union([z.number(), z.boolean()]).nullable().describe('Required value'),
});

export type PartnerChecklistItemResponse = z.infer<typeof PartnerChecklistItemResponse>;

export const PartnerProgramOverviewResponse = z.object({
	application: PartnerProgramApplicationResponse.nullish().describe('Current Partner application, if any'),
	eligible: z.boolean().describe('Whether every measurable checklist requirement is met and the server can apply'),
	checklist: z.array(PartnerChecklistItemResponse).describe('Eligibility checklist with live measurements'),
	metrics: PartnerMetricsSnapshotSchema.describe('Current server metrics'),
	requirements: z.object({
		min_member_count: z.number().describe('Minimum member count required'),
		min_age_weeks: z.number().describe('Minimum server age in weeks required'),
		min_retention_percent: z.number().describe('Minimum week 1 retention percentage required'),
		reapply_cooldown_days: z.number().describe('Days to wait before reapplying after a rejection'),
	}),
});

export type PartnerProgramOverviewResponse = z.infer<typeof PartnerProgramOverviewResponse>;

export const PartnerAdminApplicationResponse = PartnerProgramApplicationResponse.extend({
	guild_name: z.string().describe('Guild name'),
	guild_icon: z.string().nullable().describe('Guild icon hash'),
	guild_owner_id: SnowflakeStringType.describe('Guild owner user ID'),
	guild_owner_username: z.string().nullable().describe('Guild owner username'),
	guild_owner_global_name: z.string().nullable().describe('Guild owner display name'),
	guild_owner_discriminator: z.string().nullable().describe('Guild owner discriminator'),
	guild_member_count: z.number().describe('Approximate member count'),
});

export type PartnerAdminApplicationResponse = z.infer<typeof PartnerAdminApplicationResponse>;

export const PartnerAdminApplicationListResponse = z.array(PartnerAdminApplicationResponse);

const PartnerReviewReason = withOpenApiType(z.string().max(500).describe('Review reason'), 'PartnerReviewReason');
const PartnerRejectionReason = withOpenApiType(
	z.string().min(1).max(500).describe('Rejection reason'),
	'PartnerRejectionReason',
);

export const PartnerAdminApplicationUpdateRequest = z.discriminatedUnion('status', [
	z.object({
		status: z.literal(PartnerApplicationStatus.APPROVED).describe('Approve the pending application'),
		reason: PartnerReviewReason.optional(),
	}),
	z.object({
		status: z.literal(PartnerApplicationStatus.REJECTED).describe('Reject the pending application'),
		reason: PartnerRejectionReason,
	}),
]);

export type PartnerAdminApplicationUpdateRequest = z.infer<typeof PartnerAdminApplicationUpdateRequest>;
