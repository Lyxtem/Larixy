// SPDX-License-Identifier: Apache-2.0

import {ActivityTypes} from '../types/index.js';

function checkText(field, value, max, allowEmpty = false) {
	const trimmed = String(value).trim();
	const length = [...trimmed].length;
	if ((!allowEmpty && length === 0) || length > max) {
		throw new RangeError(`Activity ${field} must be ${allowEmpty ? 'at most' : '1 to'} ${max} characters`);
	}
	// eslint-disable-next-line no-control-regex
	if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
		throw new RangeError(`Activity ${field} must not contain control characters or newlines`);
	}
	return trimmed;
}

function toMs(when) {
	const ms = when instanceof Date ? when.getTime() : when;
	if (!Number.isInteger(ms)) {
		throw new RangeError('Activity timestamps must be integer Unix milliseconds');
	}
	return ms;
}

/**
 * A fluent builder for one Rich Presence activity (V1: text only,
 * bots only, at most one). Optional: plain activity objects work
 * everywhere a builder does. Mirrors the gateway V1 limits (name
 * 1-64, details/state up to 128, no control characters) so mistakes
 * fail locally instead of coming back as PRESENCE_ERROR
 * `invalid_activity`.
 */
export class ActivityBuilder {
	#data;

	constructor(type = ActivityTypes.Playing, name = '') {
		this.#data = {type, name};
	}

	static playing(name) {
		return new ActivityBuilder(ActivityTypes.Playing, name);
	}

	static listening(name) {
		return new ActivityBuilder(ActivityTypes.Listening, name);
	}

	static watching(name) {
		return new ActivityBuilder(ActivityTypes.Watching, name);
	}

	static competing(name) {
		return new ActivityBuilder(ActivityTypes.Competing, name);
	}

	setType(type) {
		this.#data.type = type;
		return this;
	}

	setName(name) {
		this.#data.name = checkText('name', name, 64);
		return this;
	}

	setDetails(details) {
		this.#data.details = details === undefined ? undefined : checkText('details', details, 128, true);
		return this;
	}

	setState(state) {
		this.#data.state = state === undefined ? undefined : checkText('state', state, 128, true);
		return this;
	}

	/** Start of the activity (elapsed counter). Date or Unix ms. */
	setStartTimestamp(when) {
		this.#data.timestamps = {...this.#data.timestamps, start: when === null ? null : toMs(when)};
		return this;
	}

	/** End of the activity (remaining counter); null means no end. */
	setEndTimestamp(when) {
		this.#data.timestamps = {...this.#data.timestamps, end: when === null ? null : toMs(when)};
		return this;
	}

	/** The gateway payload. A copy: mutating it does not affect the builder. */
	toJSON() {
		const name = checkText('name', this.#data.name, 64);
		const {start, end} = this.#data.timestamps ?? {};
		if (typeof start === 'number' && typeof end === 'number' && end <= start) {
			throw new RangeError('Activity timestamps.end must be after timestamps.start');
		}
		return {
			type: this.#data.type,
			name,
			...(this.#data.details !== undefined ? {details: this.#data.details} : {}),
			...(this.#data.state !== undefined ? {state: this.#data.state} : {}),
			...(this.#data.timestamps !== undefined ? {timestamps: {...this.#data.timestamps}} : {}),
		};
	}

	static from(data) {
		if (data instanceof ActivityBuilder) {
			return data;
		}
		const builder = new ActivityBuilder(data.type, data.name);
		builder.#data = {...data, timestamps: data.timestamps ? {...data.timestamps} : undefined};
		return builder;
	}
}

/** Normalize an activity given as data or builder into gateway data. */
export function activityToJSON(activity) {
	return activity instanceof ActivityBuilder ? activity.toJSON() : activity;
}
