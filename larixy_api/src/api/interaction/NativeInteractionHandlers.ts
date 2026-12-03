// SPDX-License-Identifier: AGPL-3.0-or-later

import type {InteractionCallbackRequest} from '@larixy/schema/src/domains/interaction/InteractionSchemas';

// Native interaction handlers
// ----------------------------
// Messages authored by the system user can carry components whose custom_id
// starts with the reserved `larixy:` prefix (see NATIVE_CUSTOM_ID_PREFIX in
// ComponentConstants). Those interactions are never dispatched to a bot over
// the gateway: they are resolved in-process against this registry instead.
//
// Native features register a handler for their custom_id prefix at startup:
//
//   registerNativeInteractionHandler('larixy:streamer:', async (context) => {
//       await context.respond({type: 4, data: {content: '...', flags: 64}});
//   });
//
// Resolution picks the LONGEST registered prefix the custom_id starts with,
// so a feature can register a broad prefix and a more specific one for a
// sub-flow. Handlers answer through `context.respond`, which runs the exact
// same callback pipeline a bot uses (one initial response, ephemeral
// support, follow-ups), so native features and bots behave identically from
// the user's point of view.
//
// No native feature ships handlers yet -- the streamer mode integration is
// the planned first consumer. An interaction whose custom_id resolves to no
// handler is logged and left to expire with its record.

export interface NativeInteractionContext {
	readonly interactionId: string;
	readonly token: string;
	readonly applicationId: string;
	readonly userId: string;
	readonly channelId: string;
	readonly guildId: string | null;
	readonly messageId: string;
	readonly customId: string;
	readonly componentType: number | null;
	readonly values: Array<string> | null;
	readonly modalValues: Record<string, string> | null;
	respond(callback: InteractionCallbackRequest): Promise<void>;
}

export type NativeInteractionHandler = (context: NativeInteractionContext) => Promise<void>;

const nativeInteractionHandlers = new Map<string, NativeInteractionHandler>();

export function registerNativeInteractionHandler(prefix: string, handler: NativeInteractionHandler): void {
	nativeInteractionHandlers.set(prefix, handler);
}

export function resolveNativeInteractionHandler(customId: string): NativeInteractionHandler | null {
	let resolved: NativeInteractionHandler | null = null;
	let resolvedPrefixLength = -1;
	for (const [prefix, handler] of nativeInteractionHandlers) {
		if (customId.startsWith(prefix) && prefix.length > resolvedPrefixLength) {
			resolved = handler;
			resolvedPrefixLength = prefix.length;
		}
	}
	return resolved;
}

// Test-only escape hatch: the registry is process-global, so tests that
// register handlers must be able to restore the empty initial state.
export function clearNativeInteractionHandlersForTests(): void {
	nativeInteractionHandlers.clear();
}
