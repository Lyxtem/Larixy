// SPDX-License-Identifier: AGPL-3.0-or-later

import type {Client} from '@larixy/sdk';
import type {SendMessageBody} from '@larixy/sdk/rest';

/**
 * Every outbound write the bot performs goes through Effects, so the
 * canary (shadow) deployment can run the full logic against the live
 * instance without touching it: ShadowEffects logs what the bot
 * WOULD do and returns plausible fakes, LiveEffects executes through
 * the SDK. Reads are not effects — they go through the SDK directly
 * and are safe in both modes.
 */
export interface Effects {
	sendMessage(channelId: string, body: SendMessageBody): Promise<{id: string} | null>;
	deleteMessage(channelId: string, messageId: string): Promise<boolean>;
	bulkDelete(channelId: string, messageIds: string[]): Promise<boolean>;
	addReaction(channelId: string, messageId: string, emoji: string): Promise<boolean>;
	removeReaction(channelId: string, messageId: string, emoji: string): Promise<boolean>;
	addRole(guildId: string, userId: string, roleId: string, reason?: string): Promise<boolean>;
	removeRole(guildId: string, userId: string, roleId: string, reason?: string): Promise<boolean>;
	kick(guildId: string, userId: string, reason?: string): Promise<boolean>;
	ban(guildId: string, userId: string, reason?: string): Promise<boolean>;
	unban(guildId: string, userId: string, reason?: string): Promise<boolean>;
	setTimeout(guildId: string, userId: string, untilIso: string | null, reason?: string): Promise<boolean>;
}

export class LiveEffects implements Effects {
	private readonly client: Client;

	constructor(client: Client) {
		this.client = client;
	}

	async sendMessage(channelId: string, body: SendMessageBody): Promise<{id: string} | null> {
		try {
			const message = await this.client.rest.messages.send(channelId as never, body);
			return {id: String(message.id)};
		} catch {
			return null;
		}
	}

	async deleteMessage(channelId: string, messageId: string): Promise<boolean> {
		try {
			await this.client.rest.messages.delete(channelId as never, messageId as never);
			return true;
		} catch {
			return false;
		}
	}

	async bulkDelete(channelId: string, messageIds: string[]): Promise<boolean> {
		if (messageIds.length === 0) {
			return true;
		}
		try {
			await this.client.rest.messages.bulkDelete(channelId as never, messageIds as never);
			return true;
		} catch {
			return false;
		}
	}

	async addReaction(channelId: string, messageId: string, emoji: string): Promise<boolean> {
		try {
			await this.client.rest.messages.addReaction(channelId as never, messageId as never, emoji);
			return true;
		} catch {
			return false;
		}
	}

	async removeReaction(channelId: string, messageId: string, emoji: string): Promise<boolean> {
		try {
			await this.client.rest.messages.removeOwnReaction(channelId as never, messageId as never, emoji);
			return true;
		} catch {
			return false;
		}
	}

	async addRole(guildId: string, userId: string, roleId: string, reason?: string): Promise<boolean> {
		try {
			await this.client.rest.guilds.addMemberRole(guildId as never, userId as never, roleId as never, reason);
			return true;
		} catch {
			return false;
		}
	}

	async removeRole(guildId: string, userId: string, roleId: string, reason?: string): Promise<boolean> {
		try {
			await this.client.rest.guilds.removeMemberRole(guildId as never, userId as never, roleId as never, reason);
			return true;
		} catch {
			return false;
		}
	}

	async kick(guildId: string, userId: string, reason?: string): Promise<boolean> {
		try {
			await this.client.rest.guilds.kick(guildId as never, userId as never, reason);
			return true;
		} catch {
			return false;
		}
	}

	async ban(guildId: string, userId: string, reason?: string): Promise<boolean> {
		try {
			await this.client.rest.guilds.ban(guildId as never, userId as never, {}, reason);
			return true;
		} catch {
			return false;
		}
	}

	async unban(guildId: string, userId: string, reason?: string): Promise<boolean> {
		try {
			await this.client.rest.guilds.unban(guildId as never, userId as never, reason);
			return true;
		} catch {
			return false;
		}
	}

	async setTimeout(guildId: string, userId: string, untilIso: string | null, reason?: string): Promise<boolean> {
		try {
			await this.client.rest.guilds.updateMember(
				guildId as never,
				userId as never,
				{communication_disabled_until: untilIso},
				reason,
			);
			return true;
		} catch {
			return false;
		}
	}
}

export interface ShadowCall {
	kind: string;
	args: unknown[];
}

/** Shadow mode: record and log every effect, execute none of them. */
export class ShadowEffects implements Effects {
	readonly calls: ShadowCall[] = [];
	private counter = 0;

	private record(kind: string, args: unknown[]): void {
		this.calls.push({kind, args});
		console.log(`[shadow] would ${kind} ${args.map((arg) => JSON.stringify(arg)).join(' ')}`);
	}

	async sendMessage(channelId: string, body: SendMessageBody): Promise<{id: string} | null> {
		this.record('sendMessage', [channelId, body]);
		this.counter += 1;
		return {id: `shadow-${this.counter}`};
	}

	async deleteMessage(channelId: string, messageId: string): Promise<boolean> {
		this.record('deleteMessage', [channelId, messageId]);
		return true;
	}

	async bulkDelete(channelId: string, messageIds: string[]): Promise<boolean> {
		this.record('bulkDelete', [channelId, messageIds]);
		return true;
	}

	async addReaction(channelId: string, messageId: string, emoji: string): Promise<boolean> {
		this.record('addReaction', [channelId, messageId, emoji]);
		return true;
	}

	async removeReaction(channelId: string, messageId: string, emoji: string): Promise<boolean> {
		this.record('removeReaction', [channelId, messageId, emoji]);
		return true;
	}

	async addRole(guildId: string, userId: string, roleId: string, reason?: string): Promise<boolean> {
		this.record('addRole', [guildId, userId, roleId, reason]);
		return true;
	}

	async removeRole(guildId: string, userId: string, roleId: string, reason?: string): Promise<boolean> {
		this.record('removeRole', [guildId, userId, roleId, reason]);
		return true;
	}

	async kick(guildId: string, userId: string, reason?: string): Promise<boolean> {
		this.record('kick', [guildId, userId, reason]);
		return true;
	}

	async ban(guildId: string, userId: string, reason?: string): Promise<boolean> {
		this.record('ban', [guildId, userId, reason]);
		return true;
	}

	async unban(guildId: string, userId: string, reason?: string): Promise<boolean> {
		this.record('unban', [guildId, userId, reason]);
		return true;
	}

	async setTimeout(guildId: string, userId: string, untilIso: string | null, reason?: string): Promise<boolean> {
		this.record('setTimeout', [guildId, userId, untilIso, reason]);
		return true;
	}
}
