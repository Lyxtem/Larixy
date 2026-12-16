// SPDX-License-Identifier: AGPL-3.0-or-later

import {viewerFromCtx} from '@app/api/experiment/ChannelThreadsGate';
import {LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {OpenAPI} from '@app/api/middleware/ResponseTypeMiddleware';
import {RateLimitConfigs} from '@app/api/RateLimitConfig';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {isLarixyIosAppRequest} from '@app/api/utils/SessionClientIdentity';
import {Validator} from '@app/api/Validator';
import {getAliasedHeader, Headers} from '@larixy/constants/src/Headers';
import {ValidationErrorCodes} from '@larixy/constants/src/ValidationErrorCodes';
import {InputValidationError} from '@larixy/errors/src/domains/core/InputValidationError';
import {GlobalSearchMessagesRequest} from '@larixy/schema/src/domains/message/MessageRequestSchemas';
import {MessageSearchResponse} from '@larixy/schema/src/domains/message/MessageResponseSchemas';

export function SearchController(app: HonoApp) {
	app.post(
		'/search/messages',
		RateLimitMiddleware(RateLimitConfigs.SEARCH_MESSAGES),
		LoginRequired,
		OpenAPI({
			operationId: 'search_messages',
			summary: 'Search messages',
			description:
				'Searches for messages across guilds and channels accessible to the authenticated user. Bots must supply a context guild or channel and may only use the current scope.',
			responseSchema: MessageSearchResponse,
			statusCode: 200,
			security: ['botToken', 'bearerToken', 'sessionToken'],
			tags: 'Search',
		}),
		Validator('json', GlobalSearchMessagesRequest),
		async (ctx) => {
			const params = ctx.req.valid('json');
			const user = ctx.get('user');
			if (user.isBot && (params.scope ?? 'current') !== 'current') {
				throw InputValidationError.fromCode('scope', ValidationErrorCodes.BOT_SEARCH_SCOPE_UNAVAILABLE);
			}
			const userId = user.id;
			const requestCache = ctx.get('requestCache');
			const iosApp = isLarixyIosAppRequest(
				ctx.req.header('user-agent') ?? null,
				getAliasedHeader((name) => ctx.req.header(name), Headers.X_LARIXY_CLIENT_PROPERTIES) ?? null,
			);
			const result = await ctx
				.get('searchService')
				.searchMessages({viewer: viewerFromCtx(ctx), userId, iosApp, requestCache, data: params});
			return ctx.json(result);
		},
	);
}
