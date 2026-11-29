// SPDX-License-Identifier: Apache-2.0

import type {Snowflake} from '../../types/index';
import type {
	CreateWebhookRequest,
	CreateWebhookResponse,
	DeleteWebhookMessageResponse,
	DeleteWebhookResponse,
	EditWebhookMessageRequest,
	EditWebhookMessageResponse,
	ExecuteWebhookQueryParams,
	ExecuteWebhookRequest,
	ExecuteWebhookResponse,
	GetWebhookMessageResponse,
	GetWebhookResponse,
	ListChannelWebhooksResponse,
	UpdateWebhookRequest,
	UpdateWebhookResponse,
} from '../../types/operations.generated';
import type {RestTransport} from '../transport';

/** Webhooks, including executing them with id + token (no bot auth). */
export class WebhooksResource {
	constructor(private readonly transport: RestTransport) {}

	async create(channelId: Snowflake, body: CreateWebhookRequest, reason?: string): Promise<CreateWebhookResponse> {
		return this.transport.request('POST', `/channels/${channelId}/webhooks`, {json: body, reason});
	}

	async get(webhookId: Snowflake): Promise<GetWebhookResponse> {
		return this.transport.request('GET', `/webhooks/${webhookId}`);
	}

	async update(webhookId: Snowflake, body: UpdateWebhookRequest, reason?: string): Promise<UpdateWebhookResponse> {
		return this.transport.request('PATCH', `/webhooks/${webhookId}`, {json: body, reason});
	}

	async delete(webhookId: Snowflake, reason?: string): Promise<DeleteWebhookResponse> {
		return this.transport.request('DELETE', `/webhooks/${webhookId}`, {reason});
	}

	async listForChannel(channelId: Snowflake): Promise<ListChannelWebhooksResponse> {
		return this.transport.request('GET', `/channels/${channelId}/webhooks`);
	}

	/** Post a message through a webhook. The token is the credential; no bot auth is sent. */
	async execute(
		webhookId: Snowflake,
		token: string,
		body: ExecuteWebhookRequest,
		query: ExecuteWebhookQueryParams = {},
	): Promise<ExecuteWebhookResponse> {
		return this.transport.request('POST', `/webhooks/${webhookId}/${token}`, {json: body, query, auth: false});
	}

	async getMessage(webhookId: Snowflake, token: string, messageId: Snowflake): Promise<GetWebhookMessageResponse> {
		return this.transport.request('GET', `/webhooks/${webhookId}/${token}/messages/${messageId}`, {auth: false});
	}

	async editMessage(
		webhookId: Snowflake,
		token: string,
		messageId: Snowflake,
		body: EditWebhookMessageRequest,
	): Promise<EditWebhookMessageResponse> {
		return this.transport.request('PATCH', `/webhooks/${webhookId}/${token}/messages/${messageId}`, {json: body, auth: false});
	}

	async deleteMessage(webhookId: Snowflake, token: string, messageId: Snowflake): Promise<DeleteWebhookMessageResponse> {
		return this.transport.request('DELETE', `/webhooks/${webhookId}/${token}/messages/${messageId}`, {auth: false});
	}
}
