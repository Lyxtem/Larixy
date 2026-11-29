// SPDX-License-Identifier: Apache-2.0

import type {Snowflake} from '../../types/index';
import type {
	ApplyForDiscoveryRequest,
	ApplyForDiscoveryResponse,
	EditDiscoveryApplicationRequest,
	EditDiscoveryApplicationResponse,
	GetDiscoveryStatusResponse,
	ListDiscoveryCategoriesResponse,
	SearchDiscoveryGuildsQueryParams,
	SearchDiscoveryGuildsResponse,
	WithdrawDiscoveryApplicationResponse,
} from '../../types/operations.generated';
import type {RestTransport} from '../transport';

/** Server discovery: browse it, and manage a guild's application. */
export class DiscoveryResource {
	constructor(private readonly transport: RestTransport) {}

	async searchGuilds(query: SearchDiscoveryGuildsQueryParams = {}): Promise<SearchDiscoveryGuildsResponse> {
		return this.transport.request('GET', '/discovery/guilds', {query});
	}

	async listCategories(): Promise<ListDiscoveryCategoriesResponse> {
		return this.transport.request('GET', '/discovery/categories');
	}

	async getStatus(guildId: Snowflake): Promise<GetDiscoveryStatusResponse> {
		return this.transport.request('GET', `/guilds/${guildId}/discovery`);
	}

	async apply(guildId: Snowflake, body: ApplyForDiscoveryRequest): Promise<ApplyForDiscoveryResponse> {
		return this.transport.request('POST', `/guilds/${guildId}/discovery`, {json: body});
	}

	async editApplication(guildId: Snowflake, body: EditDiscoveryApplicationRequest): Promise<EditDiscoveryApplicationResponse> {
		return this.transport.request('PATCH', `/guilds/${guildId}/discovery`, {json: body});
	}

	async withdrawApplication(guildId: Snowflake): Promise<WithdrawDiscoveryApplicationResponse> {
		return this.transport.request('DELETE', `/guilds/${guildId}/discovery`);
	}
}
