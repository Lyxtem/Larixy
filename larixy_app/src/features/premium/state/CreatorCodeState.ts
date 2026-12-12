// SPDX-License-Identifier: AGPL-3.0-or-later

import {AccountScopedWork} from '@app/features/platform/state/AccountScopedWork';
import * as PolarCommands from '@app/features/premium/commands/PolarCommands';
import type {CreatorCodeSummaryResponse} from '@larixy/schema/src/domains/premium/PremiumSchemas';
import {makeAutoObservable} from 'mobx';

/**
 * The current account's own creator code, if it has one. Loaded lazily the
 * first time settings asks, so the Creator tab only appears for accounts
 * with an assigned code and other accounts pay one small request.
 */
class CreatorCodeState {
	summary: CreatorCodeSummaryResponse | null = null;
	private loaded = false;
	private loading: Promise<void> | null = null;

	constructor() {
		makeAutoObservable(this, {}, {autoBind: true});
	}

	get hasCode(): boolean {
		return this.summary !== null;
	}

	ensureLoaded(): void {
		if (this.loaded || this.loading) return;
		this.loading = PolarCommands.fetchCreatorCodeSummary()
			.then((summary) => {
				this.summary = summary;
				this.loaded = true;
			})
			.catch(() => undefined)
			.finally(() => {
				this.loading = null;
			});
	}

	async refresh(): Promise<void> {
		try {
			this.summary = await PolarCommands.fetchCreatorCodeSummary();
			this.loaded = true;
		} catch {
			// Keep the last known summary; the tab stays as it was.
		}
	}

	clear(): void {
		this.summary = null;
		this.loaded = false;
		this.loading = null;
	}
}

const creatorCodeState = new CreatorCodeState();

AccountScopedWork.registerCancellation(() => creatorCodeState.clear());

export default creatorCodeState;
