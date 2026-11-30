// SPDX-License-Identifier: AGPL-3.0-or-later

import type {RouteRateLimitConfig} from '@app/api/middleware/RateLimitMiddleware';
import {ms} from 'itty-time';

export const DeveloperDirectoryRateLimitConfigs = {
	DIRECTORY_LISTING_STATE: {
		bucket: 'developer_directory:state::id',
		config: {limit: 30, windowMs: ms('10 seconds')},
	} as RouteRateLimitConfig,
	DIRECTORY_LISTING_ACTION: {
		bucket: 'developer_directory:action::id',
		config: {limit: 10, windowMs: ms('1 minute')},
	} as RouteRateLimitConfig,
	DIRECTORY_PUBLIC_LIST: {
		bucket: 'developer_directory:public_list',
		config: {limit: 30, windowMs: ms('10 seconds')},
	} as RouteRateLimitConfig,
	DIRECTORY_ADMIN_LIST: {
		bucket: 'developer_directory:admin:list',
		config: {limit: 30, windowMs: ms('10 seconds')},
	} as RouteRateLimitConfig,
	DIRECTORY_ADMIN_ACTION: {
		bucket: 'developer_directory:admin:action',
		config: {limit: 20, windowMs: ms('10 seconds')},
	} as RouteRateLimitConfig,
} as const;
