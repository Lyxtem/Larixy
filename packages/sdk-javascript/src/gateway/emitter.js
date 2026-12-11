// SPDX-License-Identifier: Apache-2.0

/**
 * A tiny event emitter. Handler exceptions are isolated so one bad
 * listener cannot break the client's dispatch loop.
 */
export class Emitter {
	#handlers = new Map();

	on(event, handler) {
		let set = this.#handlers.get(event);
		if (!set) {
			set = new Set();
			this.#handlers.set(event, set);
		}
		set.add(handler);
		return this;
	}

	once(event, handler) {
		const wrapped = (payload) => {
			this.off(event, wrapped);
			handler(payload);
		};
		return this.on(event, wrapped);
	}

	off(event, handler) {
		this.#handlers.get(event)?.delete(handler);
		return this;
	}

	emit(event, payload) {
		const set = this.#handlers.get(event);
		if (!set) {
			return;
		}
		for (const handler of [...set]) {
			try {
				handler(payload);
			} catch {
				// Listener errors never escape into the dispatch loop.
			}
		}
	}
}
