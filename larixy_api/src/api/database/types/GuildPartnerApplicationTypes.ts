// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';

export interface PartnerSocialLink {
	platform: string;
	url: string;
}

export interface PartnerMetricsSnapshot {
	member_count: number;
	guild_age_days: number;
	weekly_joins: Array<number>;
	retention_percent: number | null;
	retention_cohort_size: number;
}

export interface GuildPartnerApplicationRow {
	guild_id: GuildID;
	status: string;
	community_type: number;
	about: string;
	website: string | null;
	social_links: Array<PartnerSocialLink> | null;
	why_partner: string;
	metrics_snapshot: PartnerMetricsSnapshot | null;
	applied_at: Date;
	reviewed_at: Date | null;
	reviewed_by: UserID | null;
	review_reason: string | null;
}

export const GUILD_PARTNER_APPLICATION_COLUMNS = [
	'guild_id',
	'status',
	'community_type',
	'about',
	'website',
	'social_links',
	'why_partner',
	'metrics_snapshot',
	'applied_at',
	'reviewed_at',
	'reviewed_by',
	'review_reason',
] as const satisfies ReadonlyArray<keyof GuildPartnerApplicationRow>;

export interface GuildPartnerApplicationByStatusRow {
	status: string;
	applied_at: Date;
	guild_id: GuildID;
}

export const GUILD_PARTNER_APPLICATION_BY_STATUS_COLUMNS = ['status', 'applied_at', 'guild_id'] as const satisfies ReadonlyArray<
	keyof GuildPartnerApplicationByStatusRow
>;
