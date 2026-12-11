// SPDX-License-Identifier: Apache-2.0
// Offline smoke tests: the permissions bitfield.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {ALL_PERMISSIONS, PermissionFlags, PermissionsBitField} from '../src/index.js';

test('resolves from flags, names, strings, bigints and arrays', () => {
	const fromArray = new PermissionsBitField([PermissionFlags.SEND_MESSAGES, 'EMBED_LINKS']);
	assert.equal(fromArray.bitfield, (1n << 11n) | (1n << 14n));
	assert.equal(new PermissionsBitField('18432').bitfield, fromArray.bitfield);
	assert.equal(new PermissionsBitField(18432).bitfield, fromArray.bitfield);
	assert.equal(new PermissionsBitField(fromArray).bitfield, fromArray.bitfield);
	assert.equal(new PermissionsBitField().bitfield, 0n);
});

test('has() honors the administrator shortcut unless disabled', () => {
	const admin = new PermissionsBitField(PermissionFlags.ADMINISTRATOR);
	assert.equal(admin.has(PermissionFlags.BAN_MEMBERS), true);
	assert.equal(admin.has(PermissionFlags.BAN_MEMBERS, false), false);

	const sender = new PermissionsBitField(PermissionFlags.SEND_MESSAGES);
	assert.equal(sender.has(PermissionFlags.SEND_MESSAGES), true);
	assert.equal(sender.has([PermissionFlags.SEND_MESSAGES, PermissionFlags.EMBED_LINKS]), false);
	assert.equal(sender.has(PermissionFlags.EMBED_LINKS), false);
});

test('missing() lists the absent flag names', () => {
	const bits = new PermissionsBitField(PermissionFlags.SEND_MESSAGES);
	assert.deepEqual(bits.missing([PermissionFlags.SEND_MESSAGES, PermissionFlags.EMBED_LINKS]), ['EMBED_LINKS']);
	assert.deepEqual(new PermissionsBitField(PermissionFlags.ADMINISTRATOR).missing(PermissionFlags.BAN_MEMBERS), []);
});

test('add/remove/toArray round-trip', () => {
	const bits = new PermissionsBitField();
	bits.add('KICK_MEMBERS').add(PermissionFlags.BAN_MEMBERS);
	assert.deepEqual(bits.toArray(), ['KICK_MEMBERS', 'BAN_MEMBERS']);
	bits.remove('KICK_MEMBERS');
	assert.deepEqual(bits.toArray(), ['BAN_MEMBERS']);
	assert.equal(bits.toString(), String(1n << 2n));
	assert.equal(bits.toJSON(), bits.serialize());
});

test('bits beyond the safe-integer range survive as decimal strings', () => {
	// VIEW_CHANNEL_MEMBERS is 1<<54: not a safe JSON number.
	const bits = new PermissionsBitField(PermissionFlags.VIEW_CHANNEL_MEMBERS);
	assert.equal(bits.serialize(), (1n << 54n).toString());
	assert.equal(new PermissionsBitField(bits.serialize()).has('VIEW_CHANNEL_MEMBERS'), true);
	assert.throws(() => new PermissionsBitField(2 ** 54), RangeError);
	assert.throws(() => PermissionsBitField.resolve({}), TypeError);
});

test('ALL_PERMISSIONS is the OR of every flag', () => {
	let expected = 0n;
	for (const flag of Object.values(PermissionFlags)) {
		expected |= flag;
	}
	assert.equal(ALL_PERMISSIONS, expected);
	assert.equal(new PermissionsBitField(ALL_PERMISSIONS).missing(Object.keys(PermissionFlags)).length, 0);
});
