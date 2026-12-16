// SPDX-License-Identifier: AGPL-3.0-or-later

import {createAuthHarness} from '@app/api/auth/tests/AuthTestUtils';
import {Config} from '@app/api/Config';
import type {InstanceConfigRepository} from '@app/api/instance/InstanceConfigRepository';
import {getInstanceStatsService} from '@app/api/instance/InstanceStatsService';
import {getInstanceConfigRepository} from '@app/api/middleware/ServiceSingletons';
import type {ApiTestHarness} from '@app/api/test/ApiTestHarness';
import {createBuilderWithoutAuth} from '@app/api/test/TestRequestBuilder';
import {DEFAULT_DOMAIN_MIGRATION_CONFIG} from '@larixy/schema/src/domains/admin/DomainMigrationSchemas';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it} from 'vitest';

interface DiscoveryResponse {
	captcha: {provider: string};
	features: {discovery_enabled?: boolean};
	domain_migration: unknown;
}

describe('InstanceController discovery', () => {
	let harness: ApiTestHarness;
	let repository: InstanceConfigRepository;
	const previousDiscoveryEnabled = Config.discovery.enabled;
	const previousPublicStatsEnabled = Config.publicStats?.enabled ?? false;

	beforeAll(async () => {
		harness = await createAuthHarness();
	});
	beforeEach(async () => {
		await harness.reset();
		repository = getInstanceConfigRepository();
	});
	afterEach(() => {
		Config.discovery.enabled = previousDiscoveryEnabled;
		setPublicStatsEnabled(previousPublicStatsEnabled);
		repository.clearCacheForTesting();
		getInstanceStatsService().clearCacheForTesting();
	});
	afterAll(async () => {
		await harness?.shutdown();
	});

	function setPublicStatsEnabled(enabled: boolean) {
		if (!Config.publicStats) {
			throw new Error('Public stats config is missing from the test config');
		}
		Config.publicStats.enabled = enabled;
	}

	async function fetchDiscovery() {
		const result = await createBuilderWithoutAuth<DiscoveryResponse>(harness).get('/.well-known/larixy').executeRaw();
		expect(result.response.status).toBe(200);
		return result;
	}

	it('advertises altcha by default', async () => {
		expect((await fetchDiscovery()).json.captcha).toEqual({provider: 'altcha'});
	});

	it('serves the same discovery document on the legacy Fluxer path', async () => {
		const canonical = await fetchDiscovery();
		const legacy = await createBuilderWithoutAuth<DiscoveryResponse>(harness).get('/.well-known/fluxer').executeRaw();
		expect(legacy.response.status).toBe(200);
		expect(legacy.response.headers.get('access-control-allow-origin')).toBe('*');
		expect(legacy.json).toEqual(canonical.json);
	});

	it('advertises no provider once an admin turns the captcha off', async () => {
		await repository.updateCaptchaConfig({enabled: false});

		expect((await fetchDiscovery()).json.captcha).toEqual({provider: 'none'});
	});

	it('publishes whether discovery is enabled', async () => {
		Config.discovery.enabled = false;
		expect((await fetchDiscovery()).json.features.discovery_enabled).toBe(false);

		Config.discovery.enabled = true;
		expect((await fetchDiscovery()).json.features.discovery_enabled).toBe(true);
	});

	it('hides public stats while the operator has them off', async () => {
		setPublicStatsEnabled(false);
		const stats = await createBuilderWithoutAuth(harness).get('/.well-known/larixy-stats').executeRaw();
		expect(stats.response.status).toBe(404);
		const history = await createBuilderWithoutAuth(harness)
			.get('/.well-known/larixy-stats/history?range=month')
			.executeRaw();
		expect(history.response.status).toBe(404);
	});

	it('publishes user and guild totals and daily history when public stats are on', async () => {
		setPublicStatsEnabled(true);
		const stats = await createBuilderWithoutAuth<{
			users: number;
			guilds: number;
			generated_at: string;
		}>(harness)
			.get('/.well-known/larixy-stats')
			.executeRaw();
		expect(stats.response.status).toBe(200);
		expect(stats.response.headers.get('access-control-allow-origin')).toBe('*');
		expect(stats.response.headers.get('cache-control')).toContain('max-age=300');
		expect(stats.json.users).toBeGreaterThanOrEqual(0);
		expect(stats.json.guilds).toBeGreaterThanOrEqual(0);
		expect(Number.isNaN(Date.parse(stats.json.generated_at))).toBe(false);

		const history = await createBuilderWithoutAuth<{
			range: string;
			granularity: string;
			points: Array<{date: string; users: number; guilds: number; reconstructed: boolean}>;
		}>(harness)
			.get('/.well-known/larixy-stats/history?range=month')
			.executeRaw();
		expect(history.response.status).toBe(200);
		expect(history.json.range).toBe('month');
		expect(history.json.granularity).toBe('day');
		expect(Array.isArray(history.json.points)).toBe(true);
		for (const point of history.json.points) {
			expect(point.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
			expect(typeof point.reconstructed).toBe('boolean');
		}
	});

	it('publishes the domain migration kill switch and anonymous rollout without the targeting lists', async () => {
		const initial = await fetchDiscovery();
		expect(initial.json.domain_migration).toEqual({
			enabled: false,
			anonymous_rollout_basis_points: 0,
			rollout_salt: 'domain-migration-v1',
			standalone_forwarding: false,
		});

		await repository.setDomainMigrationConfig({
			...DEFAULT_DOMAIN_MIGRATION_CONFIG,
			enabled: true,
			config_version: 2,
			rollout_basis_points: 100,
			anonymous_rollout_basis_points: 1500,
			included_user_ids: ['1400000000000000001'],
			standalone_forwarding: true,
		});

		const updated = await fetchDiscovery();
		expect(updated.response.headers.get('etag')).not.toBe(initial.response.headers.get('etag'));
		expect(updated.json.domain_migration).toEqual({
			enabled: true,
			anonymous_rollout_basis_points: 1500,
			rollout_salt: 'domain-migration-v1',
			standalone_forwarding: true,
		});
	});
});
