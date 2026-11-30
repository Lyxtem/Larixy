// SPDX-License-Identifier: AGPL-3.0-or-later

import {verifyKickWebhookSignature} from '@app/api/streamer/events/KickWebhookSignature';
import {describe, expect, test} from 'vitest';

// Test vector produced with OpenSSL: an RSA key pair generated for this
// test, signing `messageId + '.' + timestamp + '.' + body` with
// RSA PKCS#1 v1.5 + SHA-256, per the Kick webhook security documentation.
// The public key below belongs to the test key pair only; production reads
// Kick's real key from https://api.kick.com/public/v1/public-key.
const PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEApawhZY0Osgefs1WAWeZK
iiBT1LkyWYRAg1n18uoUiQxA5BOyzzqeBJkpbDyfldJoPOxMjuCAcB1HXrTZXIFw
ANSixHN8AzlEX3y52wEyHKtFgeDRhBZw0VCv3rSLNGasQJL2iLmQABXvG2jPZFuF
S1vinwwCHWzpUpToJ6zzbS+0ZK9ZqeTSpqD14drOw5dtAuqYo9a0du/HwwNeMkCm
nnkcVM4lxXvNbqkasASd5te3DlLoyBWdCqzIDpCY9RJVUz7cHVyH3OVnKw7HwzBz
+6Ia7mefOpGqdZ67dDiLwkntY5nKhOuwOJvRYpVPpx8oC5N7tltSB+1oj3ktBhOa
kQIDAQAB
-----END PUBLIC KEY-----`;
const MESSAGE_ID = '01JTESTULID00000000000000';
const TIMESTAMP = '2026-11-29T20:00:00Z';
const TIMESTAMP_MS = Date.parse(TIMESTAMP);
const BODY =
	'{"broadcaster":{"user_id":44088460,"username":"pilot"},"is_live":true,"title":"Test","started_at":"2026-11-29T19:58:00Z","ended_at":null}';
const EXPECTED_SIGNATURE =
	'AV9Fr8YMNF/o2JFfp6XklyHPz8QgX7KVawpu8/X00FXLasmP+a19TiA0b++N+LurpYWNoA4SOp7XudpEtWyw+UcUM/RN2x2RE9J6lopnkqUk1OFUakLwpL/IiYm2IUm8QF9QrNBOZf67w3eSUEIQqC3YwhsqK24aRqvUyypHrhXH30Jq38AXNB5hrHpyVpB8sbs2AlHYZ2m2TgNZzl1Pl+jGyysoU317zql2D8IlaOmK/BsKCYB2EBsJ9Ly+LCWrbynh2RgjPcGSZmqFSCmAytkxsJwcKr8yL52Y7i9M8uIXJ04ljQk0Y1UoRGVXRYi00BcnuWu90axW9gJ2ObvhTg==';

describe('verifyKickWebhookSignature', () => {
	test('accepts the OpenSSL test vector signature', () => {
		expect(
			verifyKickWebhookSignature({
				publicKeyPem: PUBLIC_KEY_PEM,
				messageId: MESSAGE_ID,
				timestamp: TIMESTAMP,
				signatureHeader: EXPECTED_SIGNATURE,
				body: BODY,
				nowMs: TIMESTAMP_MS,
			}),
		).toBe(true);
	});

	test('rejects a tampered body', () => {
		expect(
			verifyKickWebhookSignature({
				publicKeyPem: PUBLIC_KEY_PEM,
				messageId: MESSAGE_ID,
				timestamp: TIMESTAMP,
				signatureHeader: EXPECTED_SIGNATURE,
				body: BODY.replace('44088460', '44088461'),
				nowMs: TIMESTAMP_MS,
			}),
		).toBe(false);
	});

	test('rejects a message older than the tolerance window', () => {
		expect(
			verifyKickWebhookSignature({
				publicKeyPem: PUBLIC_KEY_PEM,
				messageId: MESSAGE_ID,
				timestamp: TIMESTAMP,
				signatureHeader: EXPECTED_SIGNATURE,
				body: BODY,
				nowMs: TIMESTAMP_MS + 11 * 60 * 1000,
			}),
		).toBe(false);
	});

	test('rejects a garbage signature', () => {
		expect(
			verifyKickWebhookSignature({
				publicKeyPem: PUBLIC_KEY_PEM,
				messageId: MESSAGE_ID,
				timestamp: TIMESTAMP,
				signatureHeader: 'AAAA',
				body: BODY,
				nowMs: TIMESTAMP_MS,
			}),
		).toBe(false);
	});
});
