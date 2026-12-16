// SPDX-License-Identifier: AGPL-3.0-or-later

import {ClientFeaturesMiddleware} from '@app/api/middleware/ClientFeaturesMiddleware';
import {readSudoModeHeader} from '@app/api/middleware/SudoModeMiddleware';
import type {HonoEnv} from '@app/api/types/HonoEnv';
import {GUILD_VISITS_CAPABILITY, tierContextFromRequest} from '@app/api/user/AccountTier';
import {Headers, LegacyHeaders} from '@larixy/constants/src/Headers';
import {Hono} from 'hono';
import {describe, expect, it} from 'vitest';

function createApp() {
	const app = new Hono<HonoEnv>();
	app.use(ClientFeaturesMiddleware);
	app.get('/probe', (ctx) =>
		ctx.json({
			clientFeatures: [...ctx.get('clientFeatures')].sort(),
			sudoModeHeader: readSudoModeHeader(ctx) ?? null,
		}),
	);
	return app;
}

async function probe(headers: Record<string, string>) {
	const response = await createApp().request('http://localhost/probe', {headers});
	expect(response.status).toBe(200);
	return (await response.json()) as {clientFeatures: Array<string>; sudoModeHeader: string | null};
}

describe('legacy Fluxer header aliases', () => {
	it('reads client features from X-Fluxer-Features', async () => {
		const result = await probe({[LegacyHeaders.X_FLUXER_FEATURES]: 'channel_threads,view_channel_members_permission'});
		expect(result.clientFeatures).toEqual(['channel_threads', 'view_channel_members_permission']);
	});

	it('still reads client features from the canonical header, which wins over the alias', async () => {
		const result = await probe({
			[Headers.X_LARIXY_FEATURES]: 'channel_threads',
			[LegacyHeaders.X_FLUXER_FEATURES]: 'view_channel_members_permission',
		});
		expect(result.clientFeatures).toEqual(['channel_threads']);
	});

	it('applies the same feature validation to the legacy header', async () => {
		const result = await probe({[LegacyHeaders.X_FLUXER_FEATURES]: 'channel_threads,NOT VALID!,../etc'});
		expect(result.clientFeatures).toEqual(['channel_threads']);
	});

	it('reads the sudo token from x-fluxer-sudo-mode-jwt', async () => {
		const result = await probe({'x-fluxer-sudo-mode-jwt': 'legacy-token'});
		expect(result.sudoModeHeader).toBe('legacy-token');
	});

	it('prefers the canonical sudo header when both are sent', async () => {
		const result = await probe({
			[Headers.X_LARIXY_SUDO_MODE_JWT]: 'canonical-token',
			[LegacyHeaders.X_FLUXER_SUDO_MODE_JWT]: 'legacy-token',
		});
		expect(result.sudoModeHeader).toBe('canonical-token');
	});

	it('reads tier capabilities from x-fluxer-capabilities', () => {
		const request = new Request('http://localhost/gifts', {
			headers: {'x-fluxer-capabilities': GUILD_VISITS_CAPABILITY},
		});
		expect(tierContextFromRequest(request).capabilities).toEqual(new Set([GUILD_VISITS_CAPABILITY]));
	});

	it('prefers canonical capabilities and ignores unknown legacy ones', () => {
		const both = new Request('http://localhost/gifts', {
			headers: {
				[Headers.X_LARIXY_CAPABILITIES]: 'unknown_capability',
				[LegacyHeaders.X_FLUXER_CAPABILITIES]: GUILD_VISITS_CAPABILITY,
			},
		});
		expect(tierContextFromRequest(both).capabilities).toEqual(new Set());

		const legacyOnly = new Request('http://localhost/gifts', {
			headers: {[LegacyHeaders.X_FLUXER_CAPABILITIES]: 'unknown_capability'},
		});
		expect(tierContextFromRequest(legacyOnly).capabilities).toEqual(new Set());
	});
});
