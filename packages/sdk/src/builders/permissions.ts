// SPDX-License-Identifier: Apache-2.0

/**
 * Permission flags, mirroring Permissions in @larixy/constants.
 * Bit positions match Discord's, but the values are Larixy's own.
 * On the wire the masks travel as decimal strings; in code they are
 * bigint end to end, because VIEW_CHANNEL_MEMBERS is 1<<54 — already
 * beyond a safe JSON number.
 */
export const PermissionFlags = {
	CREATE_INSTANT_INVITE: 1n << 0n,
	KICK_MEMBERS: 1n << 1n,
	BAN_MEMBERS: 1n << 2n,
	ADMINISTRATOR: 1n << 3n,
	MANAGE_CHANNELS: 1n << 4n,
	MANAGE_GUILD: 1n << 5n,
	ADD_REACTIONS: 1n << 6n,
	VIEW_AUDIT_LOG: 1n << 7n,
	PRIORITY_SPEAKER: 1n << 8n,
	STREAM: 1n << 9n,
	VIEW_CHANNEL: 1n << 10n,
	SEND_MESSAGES: 1n << 11n,
	SEND_TTS_MESSAGES: 1n << 12n,
	MANAGE_MESSAGES: 1n << 13n,
	EMBED_LINKS: 1n << 14n,
	ATTACH_FILES: 1n << 15n,
	READ_MESSAGE_HISTORY: 1n << 16n,
	MENTION_EVERYONE: 1n << 17n,
	USE_EXTERNAL_EMOJIS: 1n << 18n,
	CONNECT: 1n << 20n,
	SPEAK: 1n << 21n,
	MUTE_MEMBERS: 1n << 22n,
	DEAFEN_MEMBERS: 1n << 23n,
	MOVE_MEMBERS: 1n << 24n,
	USE_VAD: 1n << 25n,
	CHANGE_NICKNAME: 1n << 26n,
	MANAGE_NICKNAMES: 1n << 27n,
	MANAGE_ROLES: 1n << 28n,
	MANAGE_WEBHOOKS: 1n << 29n,
	MANAGE_EXPRESSIONS: 1n << 30n,
	USE_EXTERNAL_STICKERS: 1n << 37n,
	MODERATE_MEMBERS: 1n << 40n,
	CREATE_EXPRESSIONS: 1n << 43n,
	PIN_MESSAGES: 1n << 51n,
	BYPASS_SLOWMODE: 1n << 52n,
	UPDATE_RTC_REGION: 1n << 53n,
	VIEW_CHANNEL_MEMBERS: 1n << 54n,
} as const;

export type PermissionFlag = keyof typeof PermissionFlags;

/** Every permission bit the API defines, OR-ed together. */
export const ALL_PERMISSIONS: bigint = Object.values(PermissionFlags).reduce((acc, flag) => acc | flag, 0n);

export type PermissionResolvable =
	| bigint
	| number
	| string
	| PermissionFlag
	| PermissionsBitField
	| PermissionResolvable[];

/** A permission bitfield with flag-name ergonomics over a bigint core. */
export class PermissionsBitField {
	bitfield: bigint;

	constructor(bits: PermissionResolvable = 0n) {
		this.bitfield = PermissionsBitField.resolve(bits);
	}

	static resolve(bits: PermissionResolvable): bigint {
		if (typeof bits === 'bigint') {
			return bits;
		}
		if (typeof bits === 'number') {
			if (!Number.isSafeInteger(bits)) {
				throw new RangeError('Permission numbers must be safe integers; use a decimal string or bigint for large masks');
			}
			return BigInt(bits);
		}
		if (typeof bits === 'string') {
			if (bits in PermissionFlags) {
				return PermissionFlags[bits as PermissionFlag];
			}
			// Wire format: a decimal string.
			return BigInt(bits);
		}
		if (bits instanceof PermissionsBitField) {
			return bits.bitfield;
		}
		if (Array.isArray(bits)) {
			return bits.reduce<bigint>((acc, bit) => acc | PermissionsBitField.resolve(bit), 0n);
		}
		throw new TypeError(`Cannot resolve permissions from ${String(bits)}`);
	}

	/** True when every given flag is present. Administrators pass unless checkAdmin is false. */
	has(flag: PermissionResolvable, checkAdmin?: boolean): boolean;
	has(...flags: PermissionResolvable[]): boolean;
	has(flags: PermissionResolvable[], checkAdmin?: boolean): boolean;
	has(...args: [PermissionResolvable, boolean?] | [PermissionResolvable[], boolean?] | PermissionResolvable[]): boolean {
		let checkAdmin = true;
		let flags: PermissionResolvable[];
		if (typeof args[args.length - 1] === 'boolean') {
			checkAdmin = args.pop() as boolean;
		}
		flags = args as PermissionResolvable[];
		if (checkAdmin && (this.bitfield & PermissionFlags.ADMINISTRATOR) !== 0n) {
			return true;
		}
		const wanted = PermissionsBitField.resolve(flags);
		return (this.bitfield & wanted) === wanted;
	}

	/** The given flags this bitfield lacks (empty when it has them all). */
	missing(flag: PermissionResolvable, checkAdmin?: boolean): PermissionFlag[];
	missing(...flags: PermissionResolvable[]): PermissionFlag[];
	missing(flags: PermissionResolvable[], checkAdmin?: boolean): PermissionFlag[];
	missing(...args: unknown[]): PermissionFlag[] {
		let checkAdmin = true;
		if (typeof args[args.length - 1] === 'boolean') {
			checkAdmin = args.pop() as boolean;
		}
		const wanted = PermissionsBitField.resolve(args as PermissionResolvable[]);
		if (checkAdmin && (this.bitfield & PermissionFlags.ADMINISTRATOR) !== 0n) {
			return [];
		}
		return (Object.entries(PermissionFlags) as Array<[PermissionFlag, bigint]>)
			.filter(([, bit]) => (wanted & bit) !== 0n && (this.bitfield & bit) === 0n)
			.map(([name]) => name);
	}

	add(...flags: PermissionResolvable[]): this {
		this.bitfield |= PermissionsBitField.resolve(flags);
		return this;
	}

	remove(...flags: PermissionResolvable[]): this {
		this.bitfield &= ~PermissionsBitField.resolve(flags);
		return this;
	}

	/** Flag names present in this bitfield. */
	toArray(): PermissionFlag[] {
		return (Object.entries(PermissionFlags) as Array<[PermissionFlag, bigint]>)
			.filter(([, bit]) => (this.bitfield & bit) !== 0n)
			.map(([name]) => name);
	}

	/** The wire format: a decimal string. */
	serialize(): string {
		return this.bitfield.toString();
	}

	toString(): string {
		return this.serialize();
	}

	toJSON(): string {
		return this.serialize();
	}
}
