// SPDX-License-Identifier: Apache-2.0

/**
 * Shared types for the Larixy API and gateway.
 *
 * The full REST surface is generated in phase 1 from `@larixy/schema` and
 * the served OpenAPI document, and the gateway payloads are handwritten
 * from the gateway docs; this module starts with the one type everything
 * else builds on.
 */

declare const snowflakeBrand: unique symbol;

/**
 * A Larixy snowflake identifier. Snowflakes exceed Number.MAX_SAFE_INTEGER,
 * so they are always transported and handled as strings; the brand keeps
 * them from being mixed up with arbitrary strings by accident.
 */
export type Snowflake = string & {readonly [snowflakeBrand]: true};
