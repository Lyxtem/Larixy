// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ValueOf} from '@larixy/constants/src/ValueOf';

export const VerificationApplicationStatus = {
	PENDING: 'pending',
	APPROVED: 'approved',
	REJECTED: 'rejected',
} as const;

export type VerificationApplicationStatus = ValueOf<typeof VerificationApplicationStatus>;

export const VerificationEntityTypes = {
	CREATOR: 0,
	PROJECT: 1,
	ORGANIZATION: 2,
	OTHER: 3,
} as const;

export type VerificationEntityType = ValueOf<typeof VerificationEntityTypes>;

export const VERIFICATION_ABOUT_MIN_LENGTH = 10;
export const VERIFICATION_ABOUT_MAX_LENGTH = 1000;
export const VERIFICATION_AUDIENCE_MIN_LENGTH = 10;
export const VERIFICATION_AUDIENCE_MAX_LENGTH = 1000;
export const VERIFICATION_ENTITY_NAME_MAX_LENGTH = 100;
export const VERIFICATION_WEBSITE_MAX_LENGTH = 200;
export const VERIFICATION_MAX_SOCIAL_LINKS = 5;
export const VERIFICATION_MIN_SOCIAL_LINKS = 1;
