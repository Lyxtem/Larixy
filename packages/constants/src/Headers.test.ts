// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	getAliasedHeader,
	Headers as HttpHeaders,
	LEGACY_HEADER_ALIASES,
	LegacyHeaders,
} from '@larixy/constants/src/Headers';
import {describe, expect, it} from 'vitest';

const ALIAS_PAIRS: Array<[string, string]> = [
	[HttpHeaders.X_LARIXY_CAPABILITIES, LegacyHeaders.X_FLUXER_CAPABILITIES],
	[HttpHeaders.X_LARIXY_CLIENT_PROPERTIES, LegacyHeaders.X_FLUXER_CLIENT_PROPERTIES],
	[HttpHeaders.X_LARIXY_FEATURES, LegacyHeaders.X_FLUXER_FEATURES],
	[HttpHeaders.X_LARIXY_SUDO_MODE_JWT, LegacyHeaders.X_FLUXER_SUDO_MODE_JWT],
];

function getterFrom(entries: Record<string, string>) {
	// Header names are case-insensitive, like the real Headers class.
	const byLowerName = new Map(Object.entries(entries).map(([name, value]) => [name.toLowerCase(), value]));
	return (name: string) => byLowerName.get(name.toLowerCase()) ?? null;
}

describe('legacy header aliases', () => {
	it('maps each canonical header to its legacy Fluxer name', () => {
		for (const [canonical, legacy] of ALIAS_PAIRS) {
			expect(LEGACY_HEADER_ALIASES[canonical]).toBe(legacy);
		}
		expect(Object.keys(LEGACY_HEADER_ALIASES)).toHaveLength(ALIAS_PAIRS.length);
	});

	it('reads the canonical header when present', () => {
		for (const [canonical] of ALIAS_PAIRS) {
			expect(getAliasedHeader(getterFrom({[canonical]: 'canonical-value'}), canonical)).toBe('canonical-value');
		}
	});

	it('falls back to the legacy alias when the canonical header is absent', () => {
		for (const [canonical, legacy] of ALIAS_PAIRS) {
			expect(getAliasedHeader(getterFrom({[legacy]: 'legacy-value'}), canonical)).toBe('legacy-value');
			// Header names are case-insensitive; clients send mixed casing.
			expect(getAliasedHeader(getterFrom({[legacy.toLowerCase()]: 'legacy-value'}), canonical)).toBe('legacy-value');
		}
	});

	it('prefers the canonical header when both are sent', () => {
		for (const [canonical, legacy] of ALIAS_PAIRS) {
			const get = getterFrom({[canonical]: 'canonical-value', [legacy]: 'legacy-value'});
			expect(getAliasedHeader(get, canonical)).toBe('canonical-value');
		}
	});

	it('treats an empty canonical header as absent', () => {
		const get = getterFrom({[HttpHeaders.X_LARIXY_FEATURES]: '', [LegacyHeaders.X_FLUXER_FEATURES]: 'channel_threads'});
		expect(getAliasedHeader(get, HttpHeaders.X_LARIXY_FEATURES)).toBe('channel_threads');
	});

	it('returns undefined when neither header is sent or no alias exists', () => {
		expect(getAliasedHeader(getterFrom({}), HttpHeaders.X_LARIXY_FEATURES)).toBeUndefined();
		expect(
			getAliasedHeader(getterFrom({'X-Fluxer-Platform': 'android'}), HttpHeaders.X_LARIXY_PLATFORM),
		).toBeUndefined();
	});
});
