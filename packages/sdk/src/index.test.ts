// SPDX-License-Identifier: Apache-2.0

import {describe, expect, it} from 'vitest';
import {GATEWAY_VERSION, VERSION} from './index';

describe('@larixy/sdk scaffold', () => {
	it('exposes a semver version', () => {
		expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/);
	});

	it('targets gateway version 1', () => {
		expect(GATEWAY_VERSION).toBe(1);
	});
});
