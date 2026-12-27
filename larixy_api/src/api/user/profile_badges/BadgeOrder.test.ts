// SPDX-License-Identifier: AGPL-3.0-or-later

import {badgeOrderCustomIds, resolveBadgeOrder, sameBadgeOrder} from '@app/api/user/profile_badges/BadgeOrder';
import {describe, expect, test} from 'vitest';

describe('resolveBadgeOrder', () => {
	test('keeps built-in kinds even when not held, drops dead custom keys', () => {
		expect(resolveBadgeOrder(['plutonium', 'custom:42', 'custom:99', 'staff'], new Set(['42']))).toEqual([
			'plutonium',
			'custom:42',
			'staff',
		]);
	});

	test('duplicates keep their first position and unknown keys drop', () => {
		expect(resolveBadgeOrder(['staff', 'nope', 'partner', 'staff'], new Set())).toEqual(['staff', 'partner']);
	});

	test('custom ids are collected for the catalog lookup', () => {
		expect(badgeOrderCustomIds(['staff', 'custom:7', 'custom:8'])).toEqual(['7', '8']);
	});

	test('sameBadgeOrder is order sensitive', () => {
		expect(sameBadgeOrder(['staff', 'partner'], ['staff', 'partner'])).toBe(true);
		expect(sameBadgeOrder(['staff', 'partner'], ['partner', 'staff'])).toBe(false);
		expect(sameBadgeOrder([], [])).toBe(true);
	});
});
