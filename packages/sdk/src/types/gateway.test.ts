// SPDX-License-Identifier: Apache-2.0

import {describe, expect, it} from 'vitest';
import {GATEWAY_EVENTS} from './gateway';
import type {GatewayEvent, GatewayEventMap} from './gateway';

/**
 * The event catalog documented in gateway/events.md and
 * gateway/threads.md, transcribed as the conformance fixture. If the
 * docs gain or lose an event, this list is updated in the same change
 * as GATEWAY_EVENTS — that friction is the point of the test.
 */
const DOCUMENTED_EVENTS = [
	'AUTH_SESSION_CHANGE',
	'CALL_CREATE',
	'CALL_DELETE',
	'CALL_UPDATE',
	'CHANNEL_CREATE',
	'CHANNEL_DELETE',
	'CHANNEL_MEMBER_COUNTS_UPDATE',
	'CHANNEL_PINS_ACK',
	'CHANNEL_PINS_UPDATE',
	'CHANNEL_RECIPIENT_ADD',
	'CHANNEL_RECIPIENT_REMOVE',
	'CHANNEL_UPDATE',
	'CHANNEL_UPDATE_BULK',
	'ENTRANCE_SOUND_PLAY',
	'FAVORITE_MEME_CREATE',
	'FAVORITE_MEME_DELETE',
	'FAVORITE_MEME_UPDATE',
	'FORUM_UNREADS',
	'GUILD_AUDIT_LOG_ENTRY_CREATE',
	'GUILD_BAN_ADD',
	'GUILD_BAN_REMOVE',
	'GUILD_COUNTS_UPDATE',
	'GUILD_CREATE',
	'GUILD_DELETE',
	'GUILD_EMOJIS_UPDATE',
	'GUILD_MEMBER_ADD',
	'GUILD_MEMBER_LIST_UPDATE',
	'GUILD_MEMBER_REMOVE',
	'GUILD_MEMBER_UPDATE',
	'GUILD_MEMBERS_CHUNK',
	'GUILD_ROLE_CREATE',
	'GUILD_ROLE_DELETE',
	'GUILD_ROLE_UPDATE',
	'GUILD_ROLE_UPDATE_BULK',
	'GUILD_STICKERS_UPDATE',
	'GUILD_SYNC',
	'GUILD_UPDATE',
	'INVITE_CREATE',
	'INVITE_DELETE',
	'MESSAGE_ACK',
	'MESSAGE_CREATE',
	'MESSAGE_DELETE',
	'MESSAGE_DELETE_BULK',
	'MESSAGE_REACTION_ADD',
	'MESSAGE_REACTION_ADD_MANY',
	'MESSAGE_REACTION_REMOVE',
	'MESSAGE_REACTION_REMOVE_ALL',
	'MESSAGE_REACTION_REMOVE_EMOJI',
	'MESSAGE_UPDATE',
	'PASSIVE_UPDATES',
	'PRESENCE_UPDATE',
	'PRESENCE_UPDATE_BULK',
	'RATE_LIMITED',
	'READY',
	'RECENT_MENTION_DELETE',
	'RELATIONSHIP_ADD',
	'RELATIONSHIP_REMOVE',
	'RELATIONSHIP_UPDATE',
	'RESUMED',
	'SAVED_MESSAGE_CREATE',
	'SAVED_MESSAGE_DELETE',
	'SESSIONS_REPLACE',
	'THREAD_CREATE',
	'THREAD_DELETE',
	'THREAD_LIST_SYNC',
	'THREAD_MEMBER_LIST_UPDATE',
	'THREAD_MEMBER_UPDATE',
	'THREAD_MEMBERS_UPDATE',
	'THREAD_UPDATE',
	'TYPING_START',
	'USER_CONNECTIONS_UPDATE',
	'USER_GUILD_SETTINGS_UPDATE',
	'USER_NOTE_UPDATE',
	'USER_PINNED_DMS_UPDATE',
	'USER_SETTINGS_UPDATE',
	'USER_UPDATE',
	'VOICE_SERVER_UPDATE',
	'VOICE_SIGNAL',
	'VOICE_STATE_UPDATE',
	'WEBAUTHN_CREDENTIALS_UPDATE',
	'WEBHOOKS_UPDATE',
] as const;

/** Real events the app consumes that the docs do not list yet. */
const KNOWN_UNDOCUMENTED_EVENTS = ['GUILD_HEALTH_UPDATE', 'INTERACTION_CREATE', 'OPERATOR_PASS_UPDATE', 'PRESENCE_ERROR'] as const;

type AssertEqual<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

// Compile-time: the event map covers exactly the known catalog.
const mapCoversCatalog: AssertEqual<keyof GatewayEventMap, GatewayEvent> = true;

describe('gateway event catalog conformance', () => {
	it('covers every documented event', () => {
		for (const event of DOCUMENTED_EVENTS) {
			expect(GATEWAY_EVENTS).toContain(event);
		}
	});

	it('knows no event beyond the documented ones and the known undocumented set', () => {
		const allowed = new Set<string>([...DOCUMENTED_EVENTS, ...KNOWN_UNDOCUMENTED_EVENTS]);
		for (const event of GATEWAY_EVENTS) {
			expect(allowed.has(event)).toBe(true);
		}
		expect(GATEWAY_EVENTS.length).toBe(allowed.size);
	});

	it('has no duplicates', () => {
		expect(new Set(GATEWAY_EVENTS).size).toBe(GATEWAY_EVENTS.length);
	});

	it('keeps the event map aligned with the catalog', () => {
		expect(mapCoversCatalog).toBe(true);
	});
});
