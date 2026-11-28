// SPDX-License-Identifier: AGPL-3.0-or-later

import {computeDodoWebhookSignature, verifyDodoWebhookSignature} from '@app/api/dodo/DodoWebhookSignature';
import {describe, expect, test} from 'vitest';

// Public test vector from the Standard Webhooks specification examples.
const SECRET = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw';
const WEBHOOK_ID = 'msg_p5jXN8AQM9LWM0D4loKWxJek';
const TIMESTAMP = '1614265330';
const TIMESTAMP_SECONDS = 1614265330;
const BODY = '{"test": 2432232314}';
const EXPECTED_SIGNATURE = 'g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=';

describe('computeDodoWebhookSignature', () => {
	test('matches the Standard Webhooks test vector', () => {
		expect(computeDodoWebhookSignature(SECRET, WEBHOOK_ID, TIMESTAMP, BODY)).toBe(EXPECTED_SIGNATURE);
	});
});

describe('verifyDodoWebhookSignature', () => {
	test('accepts the test vector signature', () => {
		expect(
			verifyDodoWebhookSignature({
				secret: SECRET,
				webhookId: WEBHOOK_ID,
				timestamp: TIMESTAMP,
				signatureHeader: `v1,${EXPECTED_SIGNATURE}`,
				body: BODY,
				nowSeconds: TIMESTAMP_SECONDS,
			}),
		).toBe(true);
	});

	test('accepts when any of several signatures matches', () => {
		expect(
			verifyDodoWebhookSignature({
				secret: SECRET,
				webhookId: WEBHOOK_ID,
				timestamp: TIMESTAMP,
				signatureHeader: `v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA= v1,${EXPECTED_SIGNATURE}`,
				body: BODY,
				nowSeconds: TIMESTAMP_SECONDS,
			}),
		).toBe(true);
	});

	test('rejects a signature computed over a tampered body', () => {
		expect(
			verifyDodoWebhookSignature({
				secret: SECRET,
				webhookId: WEBHOOK_ID,
				timestamp: TIMESTAMP,
				signatureHeader: `v1,${EXPECTED_SIGNATURE}`,
				body: '{"test": 1}',
				nowSeconds: TIMESTAMP_SECONDS,
			}),
		).toBe(false);
	});

	test('rejects a timestamp outside the tolerance window', () => {
		expect(
			verifyDodoWebhookSignature({
				secret: SECRET,
				webhookId: WEBHOOK_ID,
				timestamp: TIMESTAMP,
				signatureHeader: `v1,${EXPECTED_SIGNATURE}`,
				body: BODY,
				nowSeconds: TIMESTAMP_SECONDS + 301,
			}),
		).toBe(false);
	});

	test('rejects a non-numeric timestamp', () => {
		expect(
			verifyDodoWebhookSignature({
				secret: SECRET,
				webhookId: WEBHOOK_ID,
				timestamp: 'not-a-timestamp',
				signatureHeader: `v1,${EXPECTED_SIGNATURE}`,
				body: BODY,
				nowSeconds: TIMESTAMP_SECONDS,
			}),
		).toBe(false);
	});
});
