// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	computeTwitchEventSubSignature,
	verifyTwitchEventSubSignature,
} from '@app/api/streamer/events/TwitchEventSubSignature';
import {describe, expect, test} from 'vitest';

// Test vector computed with an independent HMAC-SHA256 implementation
// (Python hmac) over `messageId + timestamp + body`, per the Twitch EventSub
// documentation.
const SECRET = 'larixy-test-secret-0123456789';
const MESSAGE_ID = 'b7f2c1d4-1234-4abc-9def-0123456789ab';
const TIMESTAMP = '2026-11-29T20:00:00.000Z';
const TIMESTAMP_MS = Date.parse(TIMESTAMP);
const BODY =
	'{"subscription":{"type":"stream.online","status":"enabled","condition":{"broadcaster_user_id":"1234"}},"event":{"broadcaster_user_id":"1234","broadcaster_user_login":"pilot","started_at":"2026-11-29T19:58:00Z"}}';
const EXPECTED_SIGNATURE = '7d73944a987dcdf5c8f5e4fd9c47b3c3c072d7fd3a10aeb9a90b6ab75b36fae6';

describe('computeTwitchEventSubSignature', () => {
	test('matches the independent test vector', () => {
		expect(computeTwitchEventSubSignature(SECRET, MESSAGE_ID, TIMESTAMP, BODY)).toBe(EXPECTED_SIGNATURE);
	});
});

describe('verifyTwitchEventSubSignature', () => {
	test('accepts the test vector signature', () => {
		expect(
			verifyTwitchEventSubSignature({
				secret: SECRET,
				messageId: MESSAGE_ID,
				timestamp: TIMESTAMP,
				signatureHeader: `sha256=${EXPECTED_SIGNATURE}`,
				body: BODY,
				nowMs: TIMESTAMP_MS,
			}),
		).toBe(true);
	});

	test('rejects a tampered body', () => {
		expect(
			verifyTwitchEventSubSignature({
				secret: SECRET,
				messageId: MESSAGE_ID,
				timestamp: TIMESTAMP,
				signatureHeader: `sha256=${EXPECTED_SIGNATURE}`,
				body: `${BODY} `,
				nowMs: TIMESTAMP_MS,
			}),
		).toBe(false);
	});

	test('rejects a signature without the sha256= prefix', () => {
		expect(
			verifyTwitchEventSubSignature({
				secret: SECRET,
				messageId: MESSAGE_ID,
				timestamp: TIMESTAMP,
				signatureHeader: EXPECTED_SIGNATURE,
				body: BODY,
				nowMs: TIMESTAMP_MS,
			}),
		).toBe(false);
	});

	test('rejects a message older than the tolerance window', () => {
		expect(
			verifyTwitchEventSubSignature({
				secret: SECRET,
				messageId: MESSAGE_ID,
				timestamp: TIMESTAMP,
				signatureHeader: `sha256=${EXPECTED_SIGNATURE}`,
				body: BODY,
				nowMs: TIMESTAMP_MS + 11 * 60 * 1000,
			}),
		).toBe(false);
	});
});
