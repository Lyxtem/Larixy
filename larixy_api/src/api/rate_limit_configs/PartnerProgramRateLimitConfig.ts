// SPDX-License-Identifier: AGPL-3.0-or-later

import type {RouteRateLimitConfig} from '@app/api/middleware/RateLimitMiddleware';
import {ms} from 'itty-time';

export const PartnerProgramRateLimitConfigs = {
	PARTNER_PROGRAM_STATUS: {
		bucket: 'partner_program:status::guild_id',
		config: {limit: 30, windowMs: ms('10 seconds')},
	} as RouteRateLimitConfig,
	PARTNER_PROGRAM_APPLY: {
		bucket: 'partner_program:apply::guild_id',
		config: {limit: 5, windowMs: ms('1 minute')},
	} as RouteRateLimitConfig,
	PARTNER_PROGRAM_ADMIN_LIST: {
		bucket: 'partner_program:admin:list',
		config: {limit: 30, windowMs: ms('10 seconds')},
	} as RouteRateLimitConfig,
	PARTNER_PROGRAM_ADMIN_ACTION: {
		bucket: 'partner_program:admin:action',
		config: {limit: 20, windowMs: ms('10 seconds')},
	} as RouteRateLimitConfig,
} as const;
