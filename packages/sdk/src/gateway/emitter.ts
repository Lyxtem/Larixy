// SPDX-License-Identifier: Apache-2.0

type Handler<T> = (payload: T) => void;

/**
 * A tiny typed event emitter: the only events that exist are the keys
 * of the event map, and each handler receives that event's payload
 * type. Handler exceptions are isolated so one bad listener cannot
 * break the client's dispatch loop.
 */
export class TypedEmitter<EventMap> {
	private handlers = new Map<keyof EventMap, Set<Handler<never>>>();

	on<E extends keyof EventMap>(event: E, handler: Handler<EventMap[E]>): this {
		let set = this.handlers.get(event);
		if (!set) {
			set = new Set();
			this.handlers.set(event, set);
		}
		set.add(handler as Handler<never>);
		return this;
	}

	once<E extends keyof EventMap>(event: E, handler: Handler<EventMap[E]>): this {
		const wrapped = (payload: EventMap[E]) => {
			this.off(event, wrapped);
			handler(payload);
		};
		return this.on(event, wrapped);
	}

	off<E extends keyof EventMap>(event: E, handler: Handler<EventMap[E]>): this {
		this.handlers.get(event)?.delete(handler as Handler<never>);
		return this;
	}

	protected emit<E extends keyof EventMap>(event: E, payload: EventMap[E]): void {
		const set = this.handlers.get(event);
		if (!set) {
			return;
		}
		for (const handler of [...set]) {
			try {
				(handler as Handler<EventMap[E]>)(payload);
			} catch {
				// Listener errors never escape into the dispatch loop.
			}
		}
	}
}
