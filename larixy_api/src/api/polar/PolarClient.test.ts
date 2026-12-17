// SPDX-License-Identifier: AGPL-3.0-or-later

import {POLAR_API_VERSION, PolarClient} from '@app/api/polar/PolarClient';
import {afterEach, describe, expect, test, vi} from 'vitest';

describe('PolarClient', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	test('pins every request to the Polar API version', async () => {
		const fetchMock = vi.fn(async () => new Response(JSON.stringify({id: 'prod_test'}), {status: 200}));
		vi.stubGlobal('fetch', fetchMock);

		const client = new PolarClient('polar_oat_test', true);
		await client.getProduct('prod_test');

		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		expect(init.headers).toMatchObject({'Polar-Version': POLAR_API_VERSION});
		expect(POLAR_API_VERSION).toBe('2026-10');
	});
});
