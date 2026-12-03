// SPDX-License-Identifier: Apache-2.0

import type {GetGatewayBotResponse} from '../types/operations.generated';
import type {RequestOptions, RestTransportOptions} from './transport';
import {RestTransport} from './transport';
import {ChannelsResource} from './resources/channels';
import {DiscoveryResource} from './resources/discovery';
import {GuildsResource} from './resources/guilds';
import {InteractionsResource} from './resources/interactions';
import {InvitesResource} from './resources/invites';
import {MessagesResource} from './resources/messages';
import {UsersResource} from './resources/users';
import {WebhooksResource} from './resources/webhooks';

export type RESTClientOptions = RestTransportOptions;

/**
 * The REST client: one resource namespace per area, a rate-limit-aware
 * transport underneath, and a typed `request` escape hatch for routes
 * without a dedicated method yet.
 */
export class RESTClient {
	readonly transport: RestTransport;
	readonly users: UsersResource;
	readonly guilds: GuildsResource;
	readonly channels: ChannelsResource;
	readonly messages: MessagesResource;
	readonly interactions: InteractionsResource;
	readonly invites: InvitesResource;
	readonly webhooks: WebhooksResource;
	readonly discovery: DiscoveryResource;

	constructor(options: RESTClientOptions) {
		this.transport = new RestTransport(options);
		this.users = new UsersResource(this.transport);
		this.guilds = new GuildsResource(this.transport);
		this.channels = new ChannelsResource(this.transport);
		this.messages = new MessagesResource(this.transport);
		this.interactions = new InteractionsResource(this.transport);
		this.invites = new InvitesResource(this.transport);
		this.webhooks = new WebhooksResource(this.transport);
		this.discovery = new DiscoveryResource(this.transport);
	}

	/** Typed escape hatch: any route, with the transport's full behavior. */
	async request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
		return this.transport.request<T>(method, path, options);
	}

	/** Gateway connection info for bots (URL plus session limits). */
	async getGatewayBot(): Promise<GetGatewayBotResponse> {
		return this.transport.request('GET', '/gateway/bot');
	}
}
