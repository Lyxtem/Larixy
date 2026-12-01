// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import type {PartnerSocialLink} from '@app/api/database/types/GuildPartnerApplicationTypes';

export interface UserVerificationApplicationRow {
	user_id: UserID;
	status: string;
	entity_type: number;
	entity_name: string;
	about: string;
	audience: string;
	website: string | null;
	social_links: Array<PartnerSocialLink> | null;
	applied_at: Date;
	reviewed_at: Date | null;
	reviewed_by: UserID | null;
	review_reason: string | null;
}

export const USER_VERIFICATION_APPLICATION_COLUMNS = [
	'user_id',
	'status',
	'entity_type',
	'entity_name',
	'about',
	'audience',
	'website',
	'social_links',
	'applied_at',
	'reviewed_at',
	'reviewed_by',
	'review_reason',
] as const satisfies ReadonlyArray<keyof UserVerificationApplicationRow>;

export interface UserVerificationApplicationByStatusRow {
	status: string;
	applied_at: Date;
	user_id: UserID;
}

export const USER_VERIFICATION_APPLICATION_BY_STATUS_COLUMNS = [
	'status',
	'applied_at',
	'user_id',
] as const satisfies ReadonlyArray<keyof UserVerificationApplicationByStatusRow>;
