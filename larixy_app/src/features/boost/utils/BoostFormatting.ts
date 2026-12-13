// SPDX-License-Identifier: AGPL-3.0-or-later

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from now until an ISO timestamp, rounded up, never negative. */
export function daysUntil(iso: string, now: Date = new Date()): number {
	return Math.max(0, Math.ceil((new Date(iso).getTime() - now.getTime()) / DAY_MS));
}

/** Whether a boost slot may move to a different guild right now. */
export function slotCanMove(canMoveAt: string | null, now: Date = new Date()): boolean {
	return canMoveAt == null || new Date(canMoveAt).getTime() <= now.getTime();
}
