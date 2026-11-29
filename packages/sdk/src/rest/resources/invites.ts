// SPDX-License-Identifier: Apache-2.0

import type {Snowflake} from '../../types/index';
import type {
	AcceptInviteResponse,
	CreateChannelInviteRequest,
	CreateChannelInviteResponse,
	DeleteInviteResponse,
	GetInviteResponse,
	ListChannelInvitesResponse,
} from '../../types/operations.generated';
import type {RestTransport} from '../transport';

/** Invites. */
export class InvitesResource {
	constructor(private readonly transport: RestTransport) {}

	async get(code: string): Promise<GetInviteResponse> {
		return this.transport.request('GET', `/invites/${code}`);
	}

	async delete(code: string, reason?: string): Promise<DeleteInviteResponse> {
		return this.transport.request('DELETE', `/invites/${code}`, {reason});
	}

	async accept(code: string): Promise<AcceptInviteResponse> {
		return this.transport.request('POST', `/invites/${code}`);
	}

	async createForChannel(
		channelId: Snowflake,
		body: CreateChannelInviteRequest = {},
		reason?: string,
	): Promise<CreateChannelInviteResponse> {
		return this.transport.request('POST', `/channels/${channelId}/invites`, {json: body, reason});
	}

	async listForChannel(channelId: Snowflake): Promise<ListChannelInvitesResponse> {
		return this.transport.request('GET', `/channels/${channelId}/invites`);
	}
}
