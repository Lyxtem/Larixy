// SPDX-License-Identifier: Apache-2.0

/**
 * @larixy/sdk — the official TypeScript SDK for the Larixy API and gateway.
 *
 * One package, with submodules by import path:
 * - `@larixy/sdk` — the high-level client (lands in phases 2–4).
 * - `@larixy/sdk/rest` — the rate-limit-aware REST client (phase 2).
 * - `@larixy/sdk/gateway` — the gateway client (phase 3).
 * - `@larixy/sdk/types` — API and gateway types (phase 1).
 * - `@larixy/sdk/builders` — payload builders (phase 4).
 *
 * This entry point currently exposes only the package constants; the
 * client surface arrives with the phases above.
 */

/** The SDK's own version (SemVer, independent of the instance version). */
export const VERSION = '0.1.0';

/** The gateway protocol version this SDK speaks; checked again at login. */
export const GATEWAY_VERSION = 1;
