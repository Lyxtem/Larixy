// SPDX-License-Identifier: AGPL-3.0-or-later

import type {RouteRateLimitConfig} from '@app/api/middleware/RateLimitMiddleware';
import {ms} from 'itty-time';

export const VerificationRateLimitConfigs = {
	VERIFICATION_STATUS: {
		bucket: 'verification:status::guild_id',
		config: {limit: 30, windowMs: ms('10 seconds')},
	} as RouteRateLimitConfig,
	VERIFICATION_APPLY: {
		bucket: 'verification:apply::guild_id',
		config: {limit: 5, windowMs: ms('1 minute')},
	} as RouteRateLimitConfig,
	VERIFICATION_USER_STATUS: {
		bucket: 'verification:user:status',
		config: {limit: 30, windowMs: ms('10 seconds')},
	} as RouteRateLimitConfig,
	VERIFICATION_USER_APPLY: {
		bucket: 'verification:user:apply',
		config: {limit: 5, windowMs: ms('1 minute')},
	} as RouteRateLimitConfig,
	VERIFICATION_ADMIN_LIST: {
		bucket: 'verification:admin:list',
		config: {limit: 30, windowMs: ms('10 seconds')},
	} as RouteRateLimitConfig,
	VERIFICATION_ADMIN_ACTION: {
		bucket: 'verification:admin:action',
		config: {limit: 20, windowMs: ms('10 seconds')},
	} as RouteRateLimitConfig,
} as const;
