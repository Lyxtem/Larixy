// SPDX-License-Identifier: AGPL-3.0-or-later

import type {RouteRateLimitConfig} from '@app/api/middleware/RateLimitMiddleware';
import {ms} from 'itty-time';

export const TemplateRateLimitConfigs = {
	TEMPLATE_LOOKUP: {
		bucket: 'templates:lookup',
		config: {limit: 10, windowMs: ms('10 seconds')},
	} as RouteRateLimitConfig,
} as const;
