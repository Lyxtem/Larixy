// SPDX-License-Identifier: Apache-2.0

/**
 * Per-bucket request queues with rate-limit prevention.
 *
 * One request per bucket flies at a time. Response headers teach the
 * manager the real bucket id behind a route (X-RateLimit-Bucket) and
 * when a bucket refills (X-RateLimit-Remaining / X-RateLimit-Reset-After),
 * so later requests wait *before* firing instead of eating a 429.
 * A global 429 pauses every queue.
 */
export class BucketQueue {
	private tails = new Map<string, Promise<void>>();
	private blockedUntil = new Map<string, number>();
	private aliases = new Map<string, string>();
	private globalBlockedUntil = 0;

	private resolve(key: string): string {
		return this.aliases.get(key) ?? key;
	}

	/**
	 * Wait for this bucket's turn and for any active pause, then run
	 * `fn` exclusively for the bucket. Returns fn's result.
	 */
	async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
		const resolved = this.resolve(key);
		const previous = this.tails.get(resolved) ?? Promise.resolve();
		let release!: () => void;
		const mine = new Promise<void>((resolvePromise) => {
			release = resolvePromise;
		});
		this.tails.set(resolved, previous.then(() => mine));
		await previous;
		try {
			const waitMs = Math.max(this.blockedUntil.get(resolved) ?? 0, this.globalBlockedUntil) - Date.now();
			if (waitMs > 0) {
				await sleep(waitMs);
			}
			return await fn();
		} finally {
			release();
		}
	}

	/** Learn bucket identity and refill timing from response headers. */
	updateFromHeaders(key: string, headers: Headers): void {
		const bucket = headers.get('x-ratelimit-bucket');
		let resolved = this.resolve(key);
		if (bucket && bucket !== resolved) {
			this.aliases.set(key, bucket);
			resolved = bucket;
		}
		const remaining = headers.get('x-ratelimit-remaining');
		const resetAfter = headers.get('x-ratelimit-reset-after');
		if (remaining !== null && Number(remaining) <= 0 && resetAfter !== null) {
			const seconds = Number(resetAfter);
			if (Number.isFinite(seconds) && seconds > 0) {
				this.blockedUntil.set(resolved, Date.now() + seconds * 1000);
			}
		}
	}

	/** Pause one bucket (or, with global, every bucket) for `ms`. */
	pause(key: string, ms: number, global = false): void {
		const until = Date.now() + ms;
		if (global) {
			this.globalBlockedUntil = Math.max(this.globalBlockedUntil, until);
		} else {
			const resolved = this.resolve(key);
			this.blockedUntil.set(resolved, Math.max(this.blockedUntil.get(resolved) ?? 0, until));
		}
	}
}

export function sleep(ms: number): Promise<void> {
	return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

/** Small random jitter so throttled clients do not retry in lockstep. */
export function jitter(baseMs: number): number {
	return baseMs + Math.floor(Math.random() * 250);
}
