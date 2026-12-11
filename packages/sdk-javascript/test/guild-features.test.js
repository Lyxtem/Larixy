// SPDX-License-Identifier: Apache-2.0
// Offline tests: guild feature accessors (Verify / Partner / discovery).
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {Guild, GuildFeatures} from '../src/index.js';

function makeGuild(raw) {
	return new Guild(null, {id: '123', name: 'Test', ...raw});
}

test('verified / partnered / discoverable read the features array', () => {
	const guild = makeGuild({
		features: ['VERIFIED', 'PARTNERED', 'DISCOVERABLE', 'VANITY_URL'],
		vanity_url_code: 'test',
		badge_ids: ['456'],
	});
	assert.equal(guild.verified, true);
	assert.equal(guild.partnered, true);
	assert.equal(guild.discoverable, true);
	assert.equal(guild.hasFeature(GuildFeatures.VanityUrl), true);
	assert.equal(guild.hasFeature('VERIFIED'), true);
	assert.equal(guild.hasFeature(GuildFeatures.Banner), false);
	assert.equal(guild.vanityUrlCode, 'test');
	assert.deepEqual(guild.badgeIds, ['456']);
});

test('defaults when the fields are absent', () => {
	const guild = makeGuild({});
	assert.deepEqual(guild.features, []);
	assert.equal(guild.verified, false);
	assert.equal(guild.partnered, false);
	assert.equal(guild.discoverable, false);
	assert.equal(guild.vanityUrlCode, null);
	assert.deepEqual(guild.badgeIds, []);
});

test('features is a copy and keeps unknown values', () => {
	const guild = makeGuild({features: ['VERIFIED', 'SOME_FUTURE_FEATURE']});
	guild.features.push('PARTNERED');
	assert.deepEqual(guild.features, ['VERIFIED', 'SOME_FUTURE_FEATURE']);
	assert.equal(guild.partnered, false);
	// Catalog values are the exact wire strings.
	assert.equal(GuildFeatures.Verified, 'VERIFIED');
	assert.equal(Object.keys(GuildFeatures).length, 36);
});
