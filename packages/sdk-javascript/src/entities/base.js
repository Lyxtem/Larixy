// SPDX-License-Identifier: Apache-2.0

/**
 * Base class for the entity wrappers: every entity keeps the client
 * that produced it and the untouched API object in `.raw`, so nothing
 * the getters do not surface yet is ever out of reach.
 */
export class BaseEntity {
	client;
	raw;

	constructor(client, raw) {
		this.client = client;
		this.raw = raw;
	}
}
