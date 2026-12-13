// SPDX-License-Identifier: AGPL-3.0-or-later

import {AccountScopedWork} from '@app/features/platform/state/AccountScopedWork';
import type {GuildBoostsResponse, UserBoostsResponse} from '@larixy/schema/src/domains/premium/BoostSchemas';
import {makeAutoObservable} from 'mobx';

/**
 * Cached boost state: the current user's slots and per-guild boost
 * summaries (the pill under the banner, the levels modal). Fetched on
 * demand and refreshed after every boost action; nothing here is
 * authoritative, the API recounts from slots on every read.
 */
class BoostState {
	userBoosts: UserBoostsResponse | null = null;
	guildBoosts: Record<string, GuildBoostsResponse> = {};

	constructor() {
		makeAutoObservable(this, {}, {autoBind: true});
	}

	setUserBoosts(boosts: UserBoostsResponse): void {
		this.userBoosts = boosts;
	}

	setGuildBoosts(boosts: GuildBoostsResponse): void {
		this.guildBoosts = {...this.guildBoosts, [boosts.guild_id]: boosts};
	}

	clear(): void {
		this.userBoosts = null;
		this.guildBoosts = {};
	}
}

const boostState = new BoostState();

AccountScopedWork.registerCancellation(() => boostState.clear());

export default boostState;
