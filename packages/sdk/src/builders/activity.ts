// SPDX-License-Identifier: Apache-2.0

import {ActivityTypes, type ActivityType, type PresenceActivity} from '../types/gateway';

function checkText(field: string, value: string, max: number, allowEmpty = false): string {
	const trimmed = value.trim();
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

function toMs(when: Date | number): number {
	const ms = when instanceof Date ? when.getTime() : when;
	if (!Number.isInteger(ms)) {
		throw new RangeError('Activity timestamps must be integer Unix milliseconds');
	}
	return ms;
}

/**
 * A fluent builder for one Rich Presence activity. Optional: plain
 * `PresenceActivity` objects work everywhere a builder does. The
 * builder mirrors the gateway V1 limits (name 1-64, details/state
 * up to 128, no control characters) so mistakes fail locally
 * instead of coming back as PRESENCE_ERROR `invalid_activity`.
 */
export class ActivityBuilder {
	private data: PresenceActivity;

	constructor(type: ActivityType = ActivityTypes.PLAYING, name = '') {
		this.data = {type, name};
	}

	static playing(name: string): ActivityBuilder {
		return new ActivityBuilder(ActivityTypes.PLAYING, name);
	}

	static listening(name: string): ActivityBuilder {
		return new ActivityBuilder(ActivityTypes.LISTENING, name);
	}

	static watching(name: string): ActivityBuilder {
		return new ActivityBuilder(ActivityTypes.WATCHING, name);
	}

	static competing(name: string): ActivityBuilder {
		return new ActivityBuilder(ActivityTypes.COMPETING, name);
	}

	setType(type: ActivityType): this {
		this.data.type = type;
		return this;
	}

	setName(name: string): this {
		this.data.name = checkText('name', name, 64);
		return this;
	}

	setDetails(details: string | undefined): this {
		this.data.details = details === undefined ? undefined : checkText('details', details, 128, true);
		return this;
	}

	setState(state: string | undefined): this {
		this.data.state = state === undefined ? undefined : checkText('state', state, 128, true);
		return this;
	}

	/** Start of the activity (elapsed counter). Date or Unix ms. */
	setStartTimestamp(when: Date | number | null): this {
		this.data.timestamps = {...this.data.timestamps, start: when === null ? null : toMs(when)};
		return this;
	}

	/** End of the activity (remaining counter); null means no end. */
	setEndTimestamp(when: Date | number | null): this {
		this.data.timestamps = {...this.data.timestamps, end: when === null ? null : toMs(when)};
		return this;
	}

	/** The gateway payload. A copy: mutating it does not affect the builder. */
	toJSON(): PresenceActivity {
		const name = checkText('name', this.data.name, 64);
		const {start, end} = this.data.timestamps ?? {};
		if (typeof start === 'number' && typeof end === 'number' && end <= start) {
			throw new RangeError('Activity timestamps.end must be after timestamps.start');
		}
		return {
			type: this.data.type,
			name,
			...(this.data.details !== undefined ? {details: this.data.details} : {}),
			...(this.data.state !== undefined ? {state: this.data.state} : {}),
			...(this.data.timestamps !== undefined ? {timestamps: {...this.data.timestamps}} : {}),
		};
	}

	static from(data: PresenceActivity | ActivityBuilder): ActivityBuilder {
		if (data instanceof ActivityBuilder) {
			return data;
		}
		const builder = new ActivityBuilder(data.type, data.name);
		builder.data = {...data, timestamps: data.timestamps ? {...data.timestamps} : undefined};
		return builder;
	}
}

/** Normalize an activity given as data or builder into gateway data. */
export function activityToJSON(activity: PresenceActivity | ActivityBuilder): PresenceActivity {
	return activity instanceof ActivityBuilder ? activity.toJSON() : activity;
}
