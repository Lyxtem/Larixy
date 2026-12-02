// SPDX-License-Identifier: AGPL-3.0-or-later

import {createHmac, timingSafeEqual} from 'node:crypto';

/**
 * Hand-rolled verification for Polar webhooks, which follow the Standard
 * Webhooks specification (https://www.standardwebhooks.com), with one Polar
 * quirk documented at https://docs.polar.sh/integrate/webhooks/delivery:
 *
 * - The signed content is `{webhook-id}.{webhook-timestamp}.{raw body}`.
 * - The signature is the base64-encoded HMAC-SHA256 of the signed content.
 * - The `webhook-signature` header holds space-separated `v1,<signature>`
 *   entries (several during key rotation); any match validates the delivery.
 * - The HMAC key depends on when the endpoint secret was generated:
 *   secrets generated on or after 8 September 2026 use the Standard
 *   Webhooks derivation (the key bytes are the base64 decoding of the part
 *   after the `whsec_` prefix), while older secrets -- and any secret set by
 *   hand -- use Polar's original scheme (the key is the UTF-8 bytes of the
 *   full `whsec_...` string). Polar's own SDKs try both keys, so this
 *   verifier does the same.
 * - Timestamps further than the tolerance from now are rejected to bound
 *   replay attacks.
 *
 * Implemented by hand because the official `standardwebhooks` package is
 * not a dependency of this repo and adding one requires a lockfile
 * regeneration. These functions are pure so they can be unit tested
 * without a server.
 */

const POLAR_WEBHOOK_TOLERANCE_SECONDS = 5 * 60;

const WEBHOOK_SECRET_PREFIX = 'whsec_';

function decodeStandardWebhookSecret(secret: string): Buffer {
	const trimmed = secret.trim();
	const encoded = trimmed.startsWith(WEBHOOK_SECRET_PREFIX) ? trimmed.slice(WEBHOOK_SECRET_PREFIX.length) : trimmed;
	return Buffer.from(encoded, 'base64');
}

function candidateKeys(secret: string): Array<Buffer> {
	const keys: Array<Buffer> = [Buffer.from(secret.trim(), 'utf8')];
	const standardKey = decodeStandardWebhookSecret(secret);
	if (standardKey.length > 0 && !standardKey.equals(keys[0])) {
		keys.push(standardKey);
	}
	return keys;
}

function signWithKey(key: Buffer, webhookId: string, timestamp: string, body: string): string {
	return createHmac('sha256', key).update(`${webhookId}.${timestamp}.${body}`).digest('base64');
}

export function computePolarWebhookSignature(
	secret: string,
	webhookId: string,
	timestamp: string,
	body: string,
): string {
	return signWithKey(decodeStandardWebhookSecret(secret), webhookId, timestamp, body);
}

export function verifyPolarWebhookSignature(params: {
	secret: string;
	webhookId: string;
	timestamp: string;
	signatureHeader: string;
	body: string;
	nowSeconds?: number;
	toleranceSeconds?: number;
}): boolean {
	const timestampSeconds = Number(params.timestamp);
	if (!Number.isFinite(timestampSeconds)) {
		return false;
	}
	const nowSeconds = params.nowSeconds ?? Math.floor(Date.now() / 1000);
	const toleranceSeconds = params.toleranceSeconds ?? POLAR_WEBHOOK_TOLERANCE_SECONDS;
	if (Math.abs(nowSeconds - timestampSeconds) > toleranceSeconds) {
		return false;
	}
	const expectedSignatures = candidateKeys(params.secret).map((key) =>
		Buffer.from(signWithKey(key, params.webhookId, params.timestamp, params.body), 'base64'),
	);
	for (const entry of params.signatureHeader.split(' ')) {
		const separator = entry.indexOf(',');
		if (separator === -1 || entry.slice(0, separator) !== 'v1') {
			continue;
		}
		const candidate = Buffer.from(entry.slice(separator + 1), 'base64');
		for (const expected of expectedSignatures) {
			if (candidate.length === expected.length && timingSafeEqual(candidate, expected)) {
				return true;
			}
		}
	}
	return false;
}
