// SPDX-License-Identifier: AGPL-3.0-or-later

import {createHmac, timingSafeEqual} from 'node:crypto';

/**
 * Hand-rolled verification for Dodo Payments webhooks, which follow the
 * Standard Webhooks specification (https://www.standardwebhooks.com):
 *
 * - The signed content is `{webhook-id}.{webhook-timestamp}.{raw body}`.
 * - The secret is `whsec_` followed by the base64-encoded HMAC key; the key
 *   bytes are the base64 decoding of the part after the prefix.
 * - The signature is the base64-encoded HMAC-SHA256 of the signed content.
 * - The `webhook-signature` header holds space-separated `v1,<signature>`
 *   entries (several during key rotation); any match validates the delivery.
 * - Timestamps further than the tolerance from now are rejected to bound
 *   replay attacks.
 *
 * Implemented by hand because the official `standardwebhooks` package is not
 * a dependency of this repo and adding one requires a lockfile regeneration.
 * These functions are pure so they can be unit tested without a server.
 */

const DODO_WEBHOOK_TOLERANCE_SECONDS = 5 * 60;

const WEBHOOK_SECRET_PREFIX = 'whsec_';

export function decodeDodoWebhookSecret(secret: string): Buffer {
	const trimmed = secret.trim();
	const encoded = trimmed.startsWith(WEBHOOK_SECRET_PREFIX)
		? trimmed.slice(WEBHOOK_SECRET_PREFIX.length)
		: trimmed;
	return Buffer.from(encoded, 'base64');
}

export function computeDodoWebhookSignature(
	secret: string,
	webhookId: string,
	timestamp: string,
	body: string,
): string {
	return createHmac('sha256', decodeDodoWebhookSecret(secret))
		.update(`${webhookId}.${timestamp}.${body}`)
		.digest('base64');
}

export function verifyDodoWebhookSignature(params: {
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
	const toleranceSeconds = params.toleranceSeconds ?? DODO_WEBHOOK_TOLERANCE_SECONDS;
	if (Math.abs(nowSeconds - timestampSeconds) > toleranceSeconds) {
		return false;
	}
	const expected = Buffer.from(
		computeDodoWebhookSignature(params.secret, params.webhookId, params.timestamp, params.body),
		'base64',
	);
	for (const entry of params.signatureHeader.split(' ')) {
		const separator = entry.indexOf(',');
		if (separator === -1 || entry.slice(0, separator) !== 'v1') {
			continue;
		}
		const candidate = Buffer.from(entry.slice(separator + 1), 'base64');
		if (candidate.length === expected.length && timingSafeEqual(candidate, expected)) {
			return true;
		}
	}
	return false;
}
