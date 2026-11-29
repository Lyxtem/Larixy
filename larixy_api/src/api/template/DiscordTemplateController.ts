// SPDX-License-Identifier: AGPL-3.0-or-later

import {LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {OpenAPI} from '@app/api/middleware/ResponseTypeMiddleware';
import {RateLimitConfigs} from '@app/api/RateLimitConfig';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {
	DiscordTemplateLookupRequest,
	DiscordTemplateLookupResponse,
} from '@larixy/schema/src/domains/guild/GuildTemplateLookupSchemas';

export function DiscordTemplateController(app: HonoApp) {
	app.post(
		'/templates/discord/lookup',
		RateLimitMiddleware(RateLimitConfigs.TEMPLATE_LOOKUP),
		LoginRequired,
		Validator('json', DiscordTemplateLookupRequest),
		OpenAPI({
			operationId: 'lookup_discord_template',
			summary: 'Look up a template of the other platform by code',
			description:
				'Fetches the template document for a template code from the other platform, server-side, so web and mobile clients can import a template from its link alone. Answers with the same success/failure contract the desktop app bridge uses; lookup failures are data, not HTTP errors.',
			responseSchema: DiscordTemplateLookupResponse,
			statusCode: 200,
			security: ['botToken', 'bearerToken', 'sessionToken'],
			tags: ['Guilds'],
		}),
		async (ctx) => ctx.json(await ctx.get('discordTemplateLookupService').lookup(ctx.req.valid('json').code)),
	);
}
