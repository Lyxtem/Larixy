// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ValueOf} from '@larixy/constants/src/ValueOf';

export const PartnerApplicationStatus = {
	PENDING: 'pending',
	APPROVED: 'approved',
	REJECTED: 'rejected',
} as const;

export type PartnerApplicationStatus = ValueOf<typeof PartnerApplicationStatus>;

export const PartnerCommunityTypes = {
	CONTENT_CREATOR: 0,
	GAMING_COMMUNITY: 1,
	OPEN_SOURCE_PROJECT: 2,
	GAME_STUDIO: 3,
	THEMED_COMMUNITY: 4,
	OTHER: 5,
} as const;

export type PartnerCommunityType = ValueOf<typeof PartnerCommunityTypes>;

export const PartnerChecklistKeys = {
	MEMBERS: 'members',
	SERVER_AGE: 'server_age',
	REGULAR_ACTIVITY: 'regular_activity',
	RETENTION: 'retention',
	RULES_CHANNEL: 'rules_channel',
	MODERATION_2FA: 'moderation_2fa',
	OWNER_STANDING: 'owner_standing',
} as const;

export type PartnerChecklistKey = ValueOf<typeof PartnerChecklistKeys>;

export const PartnerChecklistStatus = {
	MET: 'met',
	UNMET: 'unmet',
	INSUFFICIENT_DATA: 'insufficient_data',
} as const;

export type PartnerChecklistStatus = ValueOf<typeof PartnerChecklistStatus>;

export const PARTNER_ABOUT_MIN_LENGTH = 10;
export const PARTNER_ABOUT_MAX_LENGTH = 1000;
export const PARTNER_WHY_MIN_LENGTH = 10;
export const PARTNER_WHY_MAX_LENGTH = 1000;
export const PARTNER_WEBSITE_MAX_LENGTH = 200;
export const PARTNER_MAX_SOCIAL_LINKS = 5;
export const PARTNER_SOCIAL_PLATFORM_MAX_LENGTH = 30;
export const PARTNER_SOCIAL_URL_MAX_LENGTH = 200;
export const PARTNER_RETENTION_WINDOW_WEEKS = 8;
export const PARTNER_ACTIVITY_WINDOW_WEEKS = 4;
export const PARTNER_ACTIVITY_MIN_ACTIVE_WEEKS = 3;
export const PARTNER_RETENTION_MIN_COHORT = 5;
