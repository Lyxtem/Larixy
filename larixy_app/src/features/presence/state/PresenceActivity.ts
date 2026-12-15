// SPDX-License-Identifier: AGPL-3.0-or-later

export type PresenceActivityType = 0 | 2 | 3 | 5;

export interface GatewayPresenceActivityPayload {
	readonly type: number;
	readonly name: string;
	readonly details?: string | null;
	readonly state?: string | null;
	readonly timestamps?: {
		readonly start?: number | null;
		readonly end?: number | null;
	} | null;
}

export interface PresenceActivity {
	readonly type: PresenceActivityType;
	readonly name: string;
	readonly details: string | null;
	readonly state: string | null;
	readonly start: number | null;
	readonly end: number | null;
}

function trimToNonEmpty(value: string | null | undefined): string | null {
	if (value == null) return null;
	const trimmed = value.trim();
	return trimmed.length === 0 ? null : trimmed;
}

function normalizeTimestamp(value: number | null | undefined): number | null {
	if (value == null || !Number.isFinite(value)) return null;
	return Math.trunc(value);
}

function isPresenceActivityType(value: number): value is PresenceActivityType {
	return value === 0 || value === 2 || value === 3 || value === 5;
}

/**
 * The gateway validates activities before broadcasting them, so this only
 * guards against older or foreign servers: an absent field, an empty list or
 * a malformed entry all mean "no activity" instead of breaking presence.
 * Only the first entry is the primary activity; V1 allows at most one.
 */
export function fromGatewayActivities(
	payload: ReadonlyArray<GatewayPresenceActivityPayload> | null | undefined,
): PresenceActivity | null {
	if (!Array.isArray(payload) || payload.length === 0) return null;
	const activity = payload[0];
	if (activity == null || typeof activity !== 'object') return null;
	if (!isPresenceActivityType(activity.type)) return null;
	const name = trimToNonEmpty(typeof activity.name === 'string' ? activity.name : null);
	if (name == null) return null;
	return {
		type: activity.type,
		name,
		details: trimToNonEmpty(activity.details),
		state: trimToNonEmpty(activity.state),
		start: normalizeTimestamp(activity.timestamps?.start),
		end: normalizeTimestamp(activity.timestamps?.end),
	};
}

export function arePresenceActivitiesEqual(
	left: PresenceActivity | null | undefined,
	right: PresenceActivity | null | undefined,
): boolean {
	if (left == null || right == null) {
		return left == null && right == null;
	}
	return (
		left.type === right.type &&
		left.name === right.name &&
		left.details === right.details &&
		left.state === right.state &&
		left.start === right.start &&
		left.end === right.end
	);
}
