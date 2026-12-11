// SPDX-License-Identifier: Apache-2.0

import {RestTransport} from './transport.js';
import {ChannelsResource} from './resources/channels.js';
import {DiscoveryResource} from './resources/discovery.js';
import {GuildsResource} from './resources/guilds.js';
import {InteractionsResource} from './resources/interactions.js';
import {InvitesResource} from './resources/invites.js';
import {MessagesResource} from './resources/messages.js';
import {UsersResource} from './resources/users.js';
import {WebhooksResource} from './resources/webhooks.js';

/**
 * The REST client: one resource namespace per area, a rate-limit-aware
 * transport underneath, and a `request` escape hatch for routes
 * without a dedicated method yet.
 */
export class RESTClient {
	/** The underlying transport (queues, discovery, raw fetch). */
	transport;
	users;
	guilds;
	channels;
	messages;
	invites;
	webhooks;
	discovery;
	/** Interaction responses (Components V2); token-authenticated. */
	interactions;

	/** @param {import('./transport.js').RestTransportOptions} options */
	constructor(options) {
		this.transport = new RestTransport(options);
		this.users = new UsersResource(this.transport);
		this.guilds = new GuildsResource(this.transport);
		this.channels = new ChannelsResource(this.transport);
		this.messages = new MessagesResource(this.transport);
		this.invites = new InvitesResource(this.transport);
		this.webhooks = new WebhooksResource(this.transport);
		this.discovery = new DiscoveryResource(this.transport);
		this.interactions = new InteractionsResource(this.transport);
	}

	/** Escape hatch: any route, with the transport's full behavior. */
	async request(method, path, options = {}) {
		return this.transport.request(method, path, options);
	}

	/** Gateway connection info for bots (URL plus session limits). */
	async getGatewayBot() {
		return this.transport.request('GET', '/gateway/bot');
	}
}
