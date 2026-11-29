// SPDX-License-Identifier: Apache-2.0

/**
 * The gateway client lands here in phase 3: an explicit connection state
 * machine (identify, heartbeat, resume, reconnect with backoff), the
 * typed event dispatcher and the optional entity cache. Larixy has no
 * gateway intents; event filtering is done with `ignoredEvents` and lazy
 * requests, and the client mirrors that.
 */

export {};
