// SPDX-License-Identifier: AGPL-3.0-or-later

import modalI18n from '@app/app/I18n';
import {Logger} from '@app/features/platform/utils/AppLogger';
import Toast from '@app/features/ui/state/Toast';
import {msg} from '@lingui/core/macro';
import {action, makeObservable, observable, runInAction} from 'mobx';

const logger = new Logger('InteractionState');

/**
 * How long the app waits for a visible effect of an interaction (a new
 * message, an update of the source message, an ephemeral response or a
 * modal opening) before telling the user the interaction seems to have
 * failed. The interaction token itself stays valid for much longer; this
 * is only a UX courtesy.
 */
export const INTERACTION_EFFECT_TIMEOUT_MS = 5000;

const INTERACTION_FAILED_DESCRIPTOR = msg({
	message: 'This interaction failed',
	comment: 'Error message shown when a message component interaction produces no visible response in time.',
});

interface PendingInteraction {
	key: string;
	channelId: string;
	messageId: string;
	timer: ReturnType<typeof setTimeout>;
}

/**
 * Tracks message-component interactions that were sent to the API and are
 * still waiting for a visible effect, so the clicked component can show a
 * loading state and the user gets feedback when nothing comes back.
 *
 * Effects are reported by the gateway event handlers: a message created in
 * the same channel, an update of the source message, an ephemeral
 * response addressed to this user, or a modal opened for this user.
 */
class InteractionState {
	pendingKeys = observable.set<string>();
	private readonly pendingByKey = new Map<string, PendingInteraction>();

	constructor() {
		makeObservable(this, {
			pendingKeys: observable,
			begin: action,
			fail: action,
			noteMessageCreated: action,
			noteEphemeralReceived: action,
			noteModalReceived: action,
			noteMessageUpdated: action,
		});
	}

	private keyFor(messageId: string, customId: string): string {
		return `${messageId}:${customId}`;
	}

	isPending(messageId: string, customId: string | undefined): boolean {
		if (!customId) return false;
		return this.pendingKeys.has(this.keyFor(messageId, customId));
	}

	begin(channelId: string, messageId: string, customId: string): void {
		const key = this.keyFor(messageId, customId);
		this.clearPending(key);
		const timer = setTimeout(() => {
			runInAction(() => {
				if (!this.pendingByKey.has(key)) return;
				this.clearPending(key);
				logger.debug(`Interaction ${key} produced no visible effect in time`);
				Toast.error(modalI18n._(INTERACTION_FAILED_DESCRIPTOR));
			});
		}, INTERACTION_EFFECT_TIMEOUT_MS);
		this.pendingByKey.set(key, {key, channelId, messageId, timer});
		runInAction(() => {
			this.pendingKeys.add(key);
		});
	}

	/** The interaction request itself failed: stop waiting and tell the user right away. */
	fail(messageId: string, customId: string): void {
		const key = this.keyFor(messageId, customId);
		if (!this.pendingByKey.has(key)) return;
		this.clearPending(key);
		Toast.error(modalI18n._(INTERACTION_FAILED_DESCRIPTOR));
	}

	noteMessageCreated(channelId: string): void {
		this.clearChannelPending(channelId);
	}

	noteEphemeralReceived(channelId: string): void {
		this.clearChannelPending(channelId);
	}

	/** A modal opened for this user is the interaction's visible effect, just like an ephemeral response. */
	noteModalReceived(channelId: string): void {
		this.clearChannelPending(channelId);
	}

	noteMessageUpdated(channelId: string, messageId: string): void {
		for (const pending of [...this.pendingByKey.values()]) {
			if (pending.channelId === channelId && pending.messageId === messageId) {
				this.clearPending(pending.key);
			}
		}
	}

	private clearChannelPending(channelId: string): void {
		for (const pending of [...this.pendingByKey.values()]) {
			if (pending.channelId === channelId) {
				this.clearPending(pending.key);
			}
		}
	}

	private clearPending(key: string): void {
		const pending = this.pendingByKey.get(key);
		if (pending) {
			clearTimeout(pending.timer);
			this.pendingByKey.delete(key);
		}
		runInAction(() => {
			this.pendingKeys.delete(key);
		});
	}
}

export default new InteractionState();
