// SPDX-License-Identifier: Apache-2.0

import type {Client} from '../client';

/**
 * Base class for the entity wrappers: every entity keeps the client
 * that produced it and the untouched API object in `.raw`, so nothing
 * the typed getters do not surface yet is ever out of reach.
 */
export abstract class BaseEntity<Raw> {
	readonly client: Client;
	readonly raw: Raw;

	constructor(client: Client, raw: Raw) {
		this.client = client;
		this.raw = raw;
	}
}
