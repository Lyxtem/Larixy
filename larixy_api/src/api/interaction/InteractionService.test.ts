// SPDX-License-Identifier: AGPL-3.0-or-later

import {createChannelID, createMessageID, createUserID, type UserID} from '@app/api/BrandedTypes';
import type {ChannelRepository} from '@app/api/channel/ChannelRepository';
import type {MessageRequestService} from '@app/api/channel/services/message/MessageRequestService';
import type {ThreadViewer} from '@app/api/experiment/ChannelThreadsGate';
import type {GuildRepository} from '@app/api/guild/repositories/GuildRepository';
import type {IGatewayService} from '@app/api/infrastructure/IGatewayService';
import type {ISnowflakeService} from '@app/api/infrastructure/ISnowflakeService';
import type {UserCacheService} from '@app/api/infrastructure/UserCacheService';
import {InstanceConfigRepository} from '@app/api/instance/InstanceConfigRepository';
import {InteractionService} from '@app/api/interaction/InteractionService';
import {
	clearNativeInteractionHandlersForTests,
	registerNativeInteractionHandler,
} from '@app/api/interaction/NativeInteractionHandlers';
import {LimitConfigService, resetGlobalLimitConfigServiceForTesting} from '@app/api/limits/LimitConfigService';
import type {RequestCache} from '@app/api/middleware/RequestCacheMiddleware';
import type {User} from '@app/api/models/User';
import type {UserRepository} from '@app/api/user/repositories/UserRepository';
import type {WebhookRepository} from '@app/api/webhook/WebhookRepository';
import type {WebhookRequestService} from '@app/api/webhook/WebhookRequestService';
import {MessageFlags} from '@larixy/constants/src/ChannelConstants';
import {InteractionCallbackTypes} from '@larixy/constants/src/InteractionConstants';
import {InputValidationError} from '@larixy/errors/src/domains/core/InputValidationError';
import {BotsCannotCreateInteractionsError} from '@larixy/errors/src/domains/interaction/BotsCannotCreateInteractionsError';
import {InteractionAlreadyRespondedError} from '@larixy/errors/src/domains/interaction/InteractionAlreadyRespondedError';
import {InteractionComponentNotFoundError} from '@larixy/errors/src/domains/interaction/InteractionComponentNotFoundError';
import {InteractionNotRespondedError} from '@larixy/errors/src/domains/interaction/InteractionNotRespondedError';
import {InteractionTypeNotImplementedError} from '@larixy/errors/src/domains/interaction/InteractionTypeNotImplementedError';
import {MessageNotInteractiveError} from '@larixy/errors/src/domains/interaction/MessageNotInteractiveError';
import {UnknownInteractionError} from '@larixy/errors/src/domains/interaction/UnknownInteractionError';
import type {MessageResponse} from '@larixy/schema/src/domains/message/MessageResponseSchemas';
import type {ICacheService} from '@pkgs/cache/src/ICacheService';
import {KVCacheProvider} from '@pkgs/cache/src/providers/KVCacheProvider';
import {MockKVProvider} from '@pkgs/kv_client/src/testing/MockKVProvider';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';

const HUMAN_ID = createUserID(100n);
const BOT_ID = createUserID(4000n);
const CHANNEL_ID = createChannelID(3000n);
const MESSAGE_ID = createMessageID(2000n);

const requestCache = {} as RequestCache;
const humanViewer: ThreadViewer = {kind: 'user', userId: HUMAN_ID, bot: false, capable: true};

class FakeCache {
	private readonly entries = new Map<string, {value: unknown; expiresAt: number}>();
	readonly setCalls: Array<{key: string; ttlSeconds?: number}> = [];

	async get<T>(key: string): Promise<T | null> {
		const entry = this.entries.get(key);
		if (!entry || entry.expiresAt <= Date.now()) return null;
		return entry.value as T;
	}

	async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
		this.setCalls.push({key, ttlSeconds});
		this.entries.set(key, {value, expiresAt: Date.now() + (ttlSeconds ?? 60) * 1000});
	}

	async ttl(key: string): Promise<number> {
		const entry = this.entries.get(key);
		if (!entry) return -2;
		return Math.max(0, Math.floor((entry.expiresAt - Date.now()) / 1000));
	}

	expireNow(key: string): void {
		const entry = this.entries.get(key);
		if (entry) entry.expiresAt = Date.now() - 1;
	}

	peek<T>(key: string): T | null {
		const entry = this.entries.get(key);
		return entry ? (entry.value as T) : null;
	}
}

function botAuthoredMessage(): MessageResponse {
	return {
		id: MESSAGE_ID.toString(),
		channel_id: CHANNEL_ID.toString(),
		author: {
			id: BOT_ID.toString(),
			username: 'testbot',
			discriminator: '0001',
			global_name: null,
			avatar: null,
			avatar_color: null,
			bot: true,
			flags: 0,
		},
		type: 0,
		flags: 0,
		pinned: false,
		tts: false,
		mention_everyone: false,
		content: 'Pick one',
		timestamp: '2026-12-02T00:00:00.000Z',
		mentions: [],
		mention_roles: [],
		components: [
			{type: 1, components: [{type: 2, style: 1, label: 'Confirm', custom_id: 'confirm'}]},
			{
				type: 1,
				components: [
					{
						type: 3,
						custom_id: 'choice',
						options: [
							{label: 'Alpha', value: 'a'},
							{label: 'Beta', value: 'b'},
						],
					},
				],
			},
			{type: 1, components: [{type: 2, style: 2, label: 'Native', custom_id: 'larixy:test:ping'}]},
		],
	} as unknown as MessageResponse;
}

function humanUser(overrides: Partial<User> = {}): User {
	return {
		id: HUMAN_ID,
		username: 'human',
		discriminator: 1,
		globalName: null,
		isBot: false,
		isSystem: false,
		avatarHash: null,
		avatarColor: null,
		flags: 0n,
		premiumType: null,
		pendingDeletionAt: null,
		badgeIds: new Set(),
		hiddenProfileBadges: new Set(),
		acls: new Set(),
		authenticatorTypes: new Set(),
		...overrides,
	} as unknown as User;
}

interface DispatchCall {
	userId: UserID;
	event: string;
	data: unknown;
}

function createDispatchMock() {
	return vi.fn(async (_params: DispatchCall) => {});
}

interface Harness {
	service: InteractionService;
	cache: FakeCache;
	dispatchPresence: ReturnType<typeof createDispatchMock>;
	sendMessage: ReturnType<typeof vi.fn>;
	editMessage: ReturnType<typeof vi.fn>;
	getMessage: ReturnType<typeof vi.fn>;
	lastInteractionId: () => bigint;
	lastToken: () => string;
}

function createHarness(message: MessageResponse = botAuthoredMessage()): Harness {
	const cache = new FakeCache();
	const dispatchPresence = createDispatchMock();
	let snowflake = 9000n;
	const snowflakeService = {
		generate: async () => {
			snowflake += 1n;
			return snowflake;
		},
	} as unknown as ISnowflakeService;
	const getMessage = vi.fn(async () => message);
	const sendMessage = vi.fn(
		async (params: {channelId: unknown; data: {content?: string | null}}): Promise<MessageResponse> => ({
			...message,
			id: '555000',
			content: params.data.content ?? '',
			author: {...message.author},
		}),
	);
	const editMessage = vi.fn(
		async (params: {messageId: {toString(): string}; data: {content?: string | null}}): Promise<MessageResponse> => ({
			...message,
			id: params.messageId.toString(),
			content: params.data.content ?? message.content,
		}),
	);
	const messageRequestService = {getMessage, sendMessage, editMessage} as unknown as Pick<
		MessageRequestService,
		'getMessage' | 'sendMessage' | 'editMessage'
	>;
	const botUser = {id: BOT_ID, isBot: true} as unknown as User;
	const service = new InteractionService({
		cacheService: cache as unknown as ICacheService,
		gatewayService: {dispatchPresence} as unknown as IGatewayService,
		snowflakeService,
		userRepository: {findUnique: async () => botUser} as unknown as UserRepository,
		guildRepository: {getMember: async () => null} as unknown as GuildRepository,
		userCacheService: {
			getUserPartialResponse: async () => message.author,
		} as unknown as UserCacheService,
		channelRepository: {
			channelData: {findUnique: async () => ({guildId: null})},
		} as unknown as ChannelRepository,
		messageRequestService,
		webhookRepository: {findUnique: async () => null} as unknown as WebhookRepository,
		webhookRequestService: {
			executeWebhook: vi.fn(async () => null),
			editWebhookMessage: vi.fn(async () => message),
		} as unknown as Pick<WebhookRequestService, 'executeWebhook' | 'editWebhookMessage'>,
	});
	return {
		service,
		cache,
		dispatchPresence,
		sendMessage,
		editMessage,
		getMessage,
		lastInteractionId: () => snowflake,
		lastToken: () => {
			const call = dispatchPresence.mock.calls.find((args) => args[0]?.event === 'INTERACTION_CREATE');
			if (!call) throw new Error('INTERACTION_CREATE was not dispatched');
			return (call[0].data as {token: string}).token;
		},
	};
}

async function createButtonInteraction(harness: Harness): Promise<{interactionId: bigint; token: string}> {
	await harness.service.createInteraction({
		user: humanUser(),
		viewer: humanViewer,
		data: {
			type: 3,
			message_id: MESSAGE_ID.toString(),
			channel_id: CHANNEL_ID.toString(),
			custom_id: 'confirm',
			component_type: 2,
		},
		requestCache,
	});
	return {interactionId: harness.lastInteractionId(), token: harness.lastToken()};
}

describe('InteractionService lifecycle', () => {
	// mapUserToPartialResponse (used for the interaction payload) consults
	// the global limit config snapshot for avatar entitlements.
	beforeAll(() => {
		new LimitConfigService(
			new InstanceConfigRepository(),
			new KVCacheProvider({client: new MockKVProvider()}),
		).setAsGlobalInstance();
	});
	afterAll(() => {
		resetGlobalLimitConfigServiceForTesting();
	});
	beforeEach(() => {
		clearNativeInteractionHandlersForTests();
	});
	afterEach(() => {
		clearNativeInteractionHandlersForTests();
	});

	it('creates an interaction, stores only the token hash, and dispatches INTERACTION_CREATE to the bot', async () => {
		const harness = createHarness();
		const {interactionId, token} = await createButtonInteraction(harness);
		expect(token.length).toBeGreaterThan(20);
		const stored = harness.cache.peek<{token_hash: string; responded: boolean}>(`interaction:${interactionId}`);
		expect(stored).not.toBeNull();
		expect(stored?.token_hash).not.toBe(token);
		expect(stored?.token_hash).toMatch(/^[a-f0-9]{64}$/);
		expect(stored?.responded).toBe(false);
		expect(harness.cache.setCalls[0]?.ttlSeconds).toBe(900);
		const dispatch = harness.dispatchPresence.mock.calls[0]?.[0] as {
			userId: UserID;
			event: string;
			data: {id: string; token: string; type: number; data: {custom_id: string}};
		};
		expect(dispatch.event).toBe('INTERACTION_CREATE');
		expect(dispatch.userId).toBe(BOT_ID);
		expect(dispatch.data.token).toBe(token);
		expect(dispatch.data.type).toBe(3);
		expect(dispatch.data.data.custom_id).toBe('confirm');
	});

	it('answers with a persisted message once; a second callback is rejected', async () => {
		const harness = createHarness();
		const {interactionId, token} = await createButtonInteraction(harness);
		await harness.service.handleCallback({
			interactionId,
			token,
			body: {type: InteractionCallbackTypes.CHANNEL_MESSAGE_WITH_SOURCE, data: {content: 'Done'}},
			requestCache,
		});
		expect(harness.sendMessage).toHaveBeenCalledTimes(1);
		await expect(
			harness.service.handleCallback({
				interactionId,
				token,
				body: {type: InteractionCallbackTypes.CHANNEL_MESSAGE_WITH_SOURCE, data: {content: 'Again'}},
				requestCache,
			}),
		).rejects.toBeInstanceOf(InteractionAlreadyRespondedError);
		expect(harness.sendMessage).toHaveBeenCalledTimes(1);
	});

	it('rejects a wrong token as an unknown interaction', async () => {
		const harness = createHarness();
		const {interactionId} = await createButtonInteraction(harness);
		await expect(
			harness.service.handleCallback({
				interactionId,
				token: 'definitely-wrong',
				body: {type: InteractionCallbackTypes.CHANNEL_MESSAGE_WITH_SOURCE, data: {content: 'Hi'}},
				requestCache,
			}),
		).rejects.toBeInstanceOf(UnknownInteractionError);
	});

	it('rejects callbacks after the interaction expires', async () => {
		const harness = createHarness();
		const {interactionId, token} = await createButtonInteraction(harness);
		harness.cache.expireNow(`interaction:${interactionId}`);
		await expect(
			harness.service.handleCallback({
				interactionId,
				token,
				body: {type: InteractionCallbackTypes.CHANNEL_MESSAGE_WITH_SOURCE, data: {content: 'Late'}},
				requestCache,
			}),
		).rejects.toBeInstanceOf(UnknownInteractionError);
	});

	it('rejects select values that are not in the component tree options', async () => {
		const harness = createHarness();
		await expect(
			harness.service.createInteraction({
				user: humanUser(),
				viewer: humanViewer,
				data: {
					type: 3,
					message_id: MESSAGE_ID.toString(),
					channel_id: CHANNEL_ID.toString(),
					custom_id: 'choice',
					component_type: 3,
					values: ['not-an-option'],
				},
				requestCache,
			}),
		).rejects.toBeInstanceOf(InputValidationError);
		expect(harness.dispatchPresence).not.toHaveBeenCalled();
	});

	it('rejects a custom_id that does not exist in the component tree', async () => {
		const harness = createHarness();
		await expect(
			harness.service.createInteraction({
				user: humanUser(),
				viewer: humanViewer,
				data: {
					type: 3,
					message_id: MESSAGE_ID.toString(),
					channel_id: CHANNEL_ID.toString(),
					custom_id: 'missing',
					component_type: 2,
				},
				requestCache,
			}),
		).rejects.toBeInstanceOf(InteractionComponentNotFoundError);
	});

	it('accepts select values that exist in the tree and forwards them in the payload', async () => {
		const harness = createHarness();
		await harness.service.createInteraction({
			user: humanUser(),
			viewer: humanViewer,
			data: {
				type: 3,
				message_id: MESSAGE_ID.toString(),
				channel_id: CHANNEL_ID.toString(),
				custom_id: 'choice',
				component_type: 3,
				values: ['b'],
			},
			requestCache,
		});
		const dispatch = harness.dispatchPresence.mock.calls[0]?.[0] as {data: {data: {values?: Array<string>}}};
		expect(dispatch.data.data.values).toEqual(['b']);
	});

	it('delivers ephemeral responses only to the interacting user and never persists them', async () => {
		const harness = createHarness();
		const {interactionId, token} = await createButtonInteraction(harness);
		await harness.service.handleCallback({
			interactionId,
			token,
			body: {
				type: InteractionCallbackTypes.CHANNEL_MESSAGE_WITH_SOURCE,
				data: {content: 'Secret', flags: MessageFlags.EPHEMERAL},
			},
			requestCache,
		});
		expect(harness.sendMessage).not.toHaveBeenCalled();
		const ephemeralDispatch = harness.dispatchPresence.mock.calls.find(
			(args) => args[0]?.event === 'INTERACTION_EPHEMERAL_MESSAGE',
		)?.[0] as {userId: UserID; data: {interaction_id: string; message: MessageResponse}};
		expect(ephemeralDispatch.userId).toBe(HUMAN_ID);
		expect(ephemeralDispatch.data.interaction_id).toBe(interactionId.toString());
		expect(ephemeralDispatch.data.message.content).toBe('Secret');
		expect(ephemeralDispatch.data.message.flags & MessageFlags.EPHEMERAL).toBe(MessageFlags.EPHEMERAL);
		// The ephemeral response can be edited through @original.
		const edited = await harness.service.editOriginalMessage({
			interactionId,
			token,
			data: {content: 'Secret v2'},
			requestCache,
		});
		expect(edited.content).toBe('Secret v2');
		expect(edited.flags & MessageFlags.EPHEMERAL).toBe(MessageFlags.EPHEMERAL);
		expect(harness.sendMessage).not.toHaveBeenCalled();
	});

	it('edits the original message on a type 7 callback', async () => {
		const harness = createHarness();
		const {interactionId, token} = await createButtonInteraction(harness);
		await harness.service.handleCallback({
			interactionId,
			token,
			body: {type: InteractionCallbackTypes.UPDATE_MESSAGE, data: {content: 'Updated', components: []}},
			requestCache,
		});
		expect(harness.editMessage).toHaveBeenCalledTimes(1);
		const editParams = harness.editMessage.mock.calls[0]?.[0] as {messageId: unknown; userId: UserID};
		expect(editParams.messageId).toBe(MESSAGE_ID);
		expect(editParams.userId).toBe(BOT_ID);
	});

	it('completes a deferred response through @original and then edits it', async () => {
		const harness = createHarness();
		const {interactionId, token} = await createButtonInteraction(harness);
		await harness.service.handleCallback({
			interactionId,
			token,
			body: {type: InteractionCallbackTypes.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE},
			requestCache,
		});
		expect(harness.sendMessage).not.toHaveBeenCalled();
		const created = await harness.service.editOriginalMessage({
			interactionId,
			token,
			data: {content: 'Deferred result'},
			requestCache,
		});
		expect(harness.sendMessage).toHaveBeenCalledTimes(1);
		expect(created.content).toBe('Deferred result');
		await harness.service.editOriginalMessage({interactionId, token, data: {content: 'Edited'}, requestCache});
		expect(harness.editMessage).toHaveBeenCalledTimes(1);
	});

	it('rejects the reserved modal callback type without consuming the interaction', async () => {
		const harness = createHarness();
		const {interactionId, token} = await createButtonInteraction(harness);
		await expect(
			harness.service.handleCallback({
				interactionId,
				token,
				body: {type: InteractionCallbackTypes.MODAL, data: {}},
				requestCache,
			}),
		).rejects.toBeInstanceOf(InteractionTypeNotImplementedError);
		await harness.service.handleCallback({
			interactionId,
			token,
			body: {type: InteractionCallbackTypes.DEFERRED_UPDATE_MESSAGE},
			requestCache,
		});
	});

	it('requires an initial response before follow-ups, then sends them as the application', async () => {
		const harness = createHarness();
		const {interactionId, token} = await createButtonInteraction(harness);
		await expect(
			harness.service.createFollowup({interactionId, token, data: {content: 'Too soon'}, requestCache}),
		).rejects.toBeInstanceOf(InteractionNotRespondedError);
		await harness.service.handleCallback({
			interactionId,
			token,
			body: {type: InteractionCallbackTypes.CHANNEL_MESSAGE_WITH_SOURCE, data: {content: 'First'}},
			requestCache,
		});
		const followup = await harness.service.createFollowup({
			interactionId,
			token,
			data: {content: 'Follow-up'},
			requestCache,
		});
		expect(followup.content).toBe('Follow-up');
		expect(harness.sendMessage).toHaveBeenCalledTimes(2);
	});

	it('rejects interactions created by bot accounts', async () => {
		const harness = createHarness();
		await expect(
			harness.service.createInteraction({
				user: humanUser({isBot: true}),
				viewer: humanViewer,
				data: {
					type: 3,
					message_id: MESSAGE_ID.toString(),
					channel_id: CHANNEL_ID.toString(),
					custom_id: 'confirm',
					component_type: 2,
				},
				requestCache,
			}),
		).rejects.toBeInstanceOf(BotsCannotCreateInteractionsError);
	});

	it('rejects interactions on messages authored by human users', async () => {
		const humanMessage = botAuthoredMessage();
		humanMessage.author = {...humanMessage.author, bot: false, system: false};
		const harness = createHarness(humanMessage);
		await expect(
			harness.service.createInteraction({
				user: humanUser(),
				viewer: humanViewer,
				data: {
					type: 3,
					message_id: MESSAGE_ID.toString(),
					channel_id: CHANNEL_ID.toString(),
					custom_id: 'confirm',
					component_type: 2,
				},
				requestCache,
			}),
		).rejects.toBeInstanceOf(MessageNotInteractiveError);
	});

	it('routes system interactions with the larixy: prefix to the native handler registry', async () => {
		const systemMessage = botAuthoredMessage();
		systemMessage.author = {...systemMessage.author, id: '0', bot: false, system: true};
		const harness = createHarness(systemMessage);
		const seen: Array<{customId: string}> = [];
		registerNativeInteractionHandler('larixy:test:', async (context) => {
			seen.push({customId: context.customId});
			await context.respond({type: InteractionCallbackTypes.DEFERRED_UPDATE_MESSAGE});
		});
		await harness.service.createInteraction({
			user: humanUser(),
			viewer: humanViewer,
			data: {
				type: 3,
				message_id: MESSAGE_ID.toString(),
				channel_id: CHANNEL_ID.toString(),
				custom_id: 'larixy:test:ping',
				component_type: 2,
			},
			requestCache,
		});
		expect(seen).toEqual([{customId: 'larixy:test:ping'}]);
		// Native interactions are resolved in-process, never dispatched.
		expect(harness.dispatchPresence).not.toHaveBeenCalled();
		const stored = harness.cache.peek<{responded: boolean}>(`interaction:${harness.lastInteractionId()}`);
		expect(stored?.responded).toBe(true);
	});
});
