// SPDX-License-Identifier: AGPL-3.0-or-later

import {deriveBadgeTenure} from '@app/api/user/profile_badges/BadgeGrantRegistry';
import {describe, expect, test} from 'vitest';

const at = (iso: string) => new Date(iso);
const event = (
	type: 'granted' | 'revoked' | 'backfill',
	iso: string,
	kind = 'staff',
	custom: string | null = null,
) => ({
	kind,
	custom_badge_id: custom,
	type,
	effective_at: at(iso),
});

describe('deriveBadgeTenure', () => {
	test('a grant starts exact tenure', () => {
		const tenure = deriveBadgeTenure([event('granted', '2026-01-10T00:00:00Z')]);
		expect(tenure.get('staff')).toEqual({since: at('2026-01-10T00:00:00Z'), lowerBound: false});
	});

	test('backfill is a lower bound', () => {
		const tenure = deriveBadgeTenure([event('backfill', '2026-12-23T00:00:00Z')]);
		expect(tenure.get('staff')!.lowerBound).toBe(true);
	});

	test('revocation ends tenure and a later grant restarts it', () => {
		const tenure = deriveBadgeTenure([
			event('granted', '2026-01-10T00:00:00Z'),
			event('revoked', '2026-03-01T00:00:00Z'),
			event('granted', '2026-06-01T00:00:00Z'),
		]);
		expect(tenure.get('staff')).toEqual({since: at('2026-06-01T00:00:00Z'), lowerBound: false});
		expect(
			deriveBadgeTenure([event('granted', '2026-01-10T00:00:00Z'), event('revoked', '2026-03-01T00:00:00Z')]).size,
		).toBe(0);
	});

	test('custom badges key by custom id and unordered events sort by effective date', () => {
		const tenure = deriveBadgeTenure([
			event('revoked', '2026-03-01T00:00:00Z', 'custom', '42'),
			event('granted', '2026-01-10T00:00:00Z', 'custom', '42'),
		]);
		expect(tenure.size).toBe(0);
	});
});
