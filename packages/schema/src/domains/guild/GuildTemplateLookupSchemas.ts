// SPDX-License-Identifier: AGPL-3.0-or-later

import {z} from 'zod';

export const DiscordTemplateLookupRequest = z.object({
	code: z
		.string()
		.min(1)
		.max(64)
		.describe('Template code of the other platform, as it appears at the end of a template URL'),
});

export type DiscordTemplateLookupRequest = z.infer<typeof DiscordTemplateLookupRequest>;

export const DiscordTemplateLookupFailureSchema = z
	.enum(['invalid_code', 'not_found', 'rate_limited', 'network', 'invalid_response'])
	.describe('Why a template lookup failed, mirroring the desktop template fetch contract');

export type DiscordTemplateLookupFailure = z.infer<typeof DiscordTemplateLookupFailureSchema>;

export const DiscordTemplateLookupResponse = z.discriminatedUnion('ok', [
	z.object({
		ok: z.literal(true),
		template: z
			.record(z.string(), z.unknown())
			.describe('The template document exactly as the other platform returned it'),
	}),
	z.object({
		ok: z.literal(false),
		failure: DiscordTemplateLookupFailureSchema,
	}),
]);

export type DiscordTemplateLookupResponse = z.infer<typeof DiscordTemplateLookupResponse>;
