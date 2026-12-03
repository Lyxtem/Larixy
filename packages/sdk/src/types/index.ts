// SPDX-License-Identifier: Apache-2.0

/**
 * Shared types for the Larixy API and gateway.
 *
 * The REST surface (api.generated, operations.generated) is generated
 * by tools/sdk-codegen from the pinned OpenAPI snapshot; the gateway
 * types (gateway.ts) are handwritten from the gateway documentation.
 */

declare const snowflakeBrand: unique symbol;

/**
 * A Larixy snowflake identifier. Snowflakes exceed Number.MAX_SAFE_INTEGER,
 * so they are always transported and handled as strings; the brand keeps
 * them from being mixed up with arbitrary strings by accident.
 */
export type Snowflake = string & {readonly [snowflakeBrand]: true};

export * from './api.generated';
export * from './components';
export * from './gateway';
export * as Operations from './operations.generated';
