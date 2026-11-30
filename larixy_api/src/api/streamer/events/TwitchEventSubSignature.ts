// SPDX-License-Identifier: AGPL-3.0-or-later

import {createHmac, timingSafeEqual} from 'node:crypto';

/**
 * Hand-rolled verification for Twitch EventSub webhook messages
 * (https://dev.twitch.tv/docs/eventsub/handling-webhook-events/):
 *
 * - The signed content is the concatenation, with no separators, of the
 *   `Twitch-Eventsub-Message-Id` header, the `Twitch-Eventsub-Message-Timestamp`
 *   header and the raw request body.
 * - The key is the secret that was passed to Twitch when the subscription was
 *   created (10-100 ASCII characters); it lives in the instance integrations
 *   config next to the Twitch app credentials.
 * - The signature is the hex-encoded HMAC-SHA256 of the signed content and
 *   arrives in the `Twitch-Eventsub-Message-Signature` header with a
 *   `sha256=` prefix.
 * - Messages whose timestamp is further than the tolerance from now are
 *   rejected to bound replay attacks (Twitch recommends 10 minutes).
 *
 * These functions are pure so they can be unit tested without a server.
 */

const TWITCH_EVENTSUB_TOLERANCE_MS = 10 * 60 * 1000;

const SIGNATURE_PREFIX = 'sha256=';

export function computeTwitchEventSubSignature(secret: string, messageId: string, timestamp: string, body: string): string {
	return createHmac('sha256', secret).update(messageId + timestamp + body).digest('hex');
}

export function verifyTwitchEventSubSignature(params: {
	secret: string;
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
	const toleranceMs = params.toleranceMs ?? TWITCH_EVENTSUB_TOLERANCE_MS;
	if (Math.abs(nowMs - timestampMs) > toleranceMs) {
		return false;
	}
	if (!params.signatureHeader.startsWith(SIGNATURE_PREFIX)) {
		return false;
	}
	const expected = Buffer.from(
		computeTwitchEventSubSignature(params.secret, params.messageId, params.timestamp, params.body),
		'hex',
	);
	const candidate = Buffer.from(params.signatureHeader.slice(SIGNATURE_PREFIX.length), 'hex');
	return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}
