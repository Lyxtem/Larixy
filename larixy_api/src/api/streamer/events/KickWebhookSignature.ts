// SPDX-License-Identifier: AGPL-3.0-or-later

import {createVerify} from 'node:crypto';

import {streamerPlatformFetch, StreamerPlatformError} from '@app/api/streamer/platforms/StreamerPlatformClient';

/**
 * Verification for Kick webhook deliveries
 * (https://docs.kick.com/events/webhook-security):
 *
 * - The signed content is the concatenation, separated by `.`, of the
 *   `Kick-Event-Message-Id` header, the `Kick-Event-Message-Timestamp` header
 *   and the raw request body.
 * - Kick signs that string with its RSA private key using PKCS#1 v1.5 padding
 *   and SHA-256; the base64-encoded signature arrives in the
 *   `Kick-Event-Signature` header.
 * - The matching public key is a PEM document served by
 *   `GET https://api.kick.com/public/v1/public-key`. Kick can rotate it at any
 *   time, so it must never be hardcoded: it is fetched, cached, and refetched
 *   once whenever a verification fails against the cached copy.
 * - The message timestamp is checked against a tolerance window to bound
 *   replay attacks; the message id is the delivery's idempotency key.
 *
 * The verify function is pure so it can be unit tested without a server.
 */

const KICK_PUBLIC_KEY_URL = 'https://api.kick.com/public/v1/public-key';

const KICK_WEBHOOK_TOLERANCE_MS = 10 * 60 * 1000;

export function verifyKickWebhookSignature(params: {
	publicKeyPem: string;
	messageId: string;
	timestamp: string;
	signatureHeader: string;
	body: string;
	nowMs?: number;
	toleranceMs?: number;
}): boolean {
	const timestampMs = Date.parse(params.timestamp);
	if (!Number.isFinite(timestampMs)) {
		return false;
	}
	const nowMs = params.nowMs ?? Date.now();
	const toleranceMs = params.toleranceMs ?? KICK_WEBHOOK_TOLERANCE_MS;
	if (Math.abs(nowMs - timestampMs) > toleranceMs) {
		return false;
	}
	try {
		const verifier = createVerify('RSA-SHA256');
		verifier.update(`${params.messageId}.${params.timestamp}.${params.body}`);
		verifier.end();
		return verifier.verify(params.publicKeyPem, params.signatureHeader, 'base64');
	} catch {
		return false;
	}
}

let cachedPublicKeyPem: string | null = null;

/**
 * Fetches Kick's current webhook public key, preferring the cached copy.
 * `forceRefresh` bypasses the cache (used after a verification failure, which
 * is how a key rotation shows up). The endpoint answers without credentials;
 * if that ever changes, an app access token can be supplied as a fallback.
 */
export async function fetchKickWebhookPublicKey(options?: {
	forceRefresh?: boolean;
	appToken?: string | null;
}): Promise<string> {
	if (cachedPublicKeyPem !== null && !options?.forceRefresh) {
		return cachedPublicKeyPem;
	}
	const attempts: Array<Record<string, string>> = [{}];
	if (options?.appToken) {
		attempts.push({Authorization: `Bearer ${options.appToken}`});
	}
	for (const headers of attempts) {
		const response = await streamerPlatformFetch(KICK_PUBLIC_KEY_URL, {headers});
		if (!response.ok) continue;
		const body = (await response.json()) as {data?: {public_key?: string}};
		const pem = body.data?.public_key;
		if (typeof pem === 'string' && pem.includes('BEGIN PUBLIC KEY')) {
			cachedPublicKeyPem = pem;
			return pem;
		}
	}
	throw new StreamerPlatformError('unavailable', 'Kick answered without a webhook public key');
}

/**
 * Verifies a delivery against the cached key, refetching the key once on
 * failure so a rotation does not drop legitimate events.
 */
export async function verifyKickWebhookDelivery(params: {
	messageId: string;
	timestamp: string;
	signatureHeader: string;
	body: string;
	appToken?: string | null;
}): Promise<boolean> {
	const cached = await fetchKickWebhookPublicKey({appToken: params.appToken});
	if (verifyKickWebhookSignature({publicKeyPem: cached, ...params})) {
		return true;
	}
	const refreshed = await fetchKickWebhookPublicKey({forceRefresh: true, appToken: params.appToken});
	if (refreshed === cached) {
		return false;
	}
	return verifyKickWebhookSignature({publicKeyPem: refreshed, ...params});
}
