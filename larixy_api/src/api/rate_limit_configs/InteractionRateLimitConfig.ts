// SPDX-License-Identifier: AGPL-3.0-or-later

import type {RouteRateLimitConfig} from '@app/api/middleware/RateLimitMiddleware';
import {ms} from 'itty-time';

export const InteractionRateLimitConfigs = {
	// Creating interactions is a user action (clicking a component), keyed
	// per user by the default bucket identity.
	INTERACTION_CREATE: {
		bucket: 'interaction:create',
		config: {limit: 30, windowMs: ms('10 seconds')},
	} as RouteRateLimitConfig,
	// Callbacks and follow-ups are authenticated by the interaction token;
	// bucket them per interaction so one leaked token cannot flood globally.
	INTERACTION_CALLBACK: {
		bucket: 'interaction:callback::interaction_id',
		config: {limit: 30, windowMs: ms('10 seconds')},
	} as RouteRateLimitConfig,
	INTERACTION_FOLLOWUP: {
		bucket: 'interaction:followup::interaction_id',
		config: {limit: 30, windowMs: ms('10 seconds')},
	} as RouteRateLimitConfig,
} as const;
