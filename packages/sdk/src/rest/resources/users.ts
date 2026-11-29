// SPDX-License-Identifier: Apache-2.0

import type {Snowflake} from '../../types/index';
import type {
	CreatePrivateChannelRequest,
	CreatePrivateChannelResponse,
	GetCurrentUserApplicationsResponse,
	GetCurrentUserResponse,
	GetUserByIdResponse,
	GetUserProfileResponse,
	ListPrivateChannelsResponse,
	UpdateCurrentUserRequest,
	UpdateCurrentUserResponse,
} from '../../types/operations.generated';
import type {RestTransport} from '../transport';

/** Users and the bot account's own surface. */
export class UsersResource {
	constructor(private readonly transport: RestTransport) {}

	/** The bot's own user object. */
	async getCurrentUser(): Promise<GetCurrentUserResponse> {
		return this.transport.request('GET', '/users/@me');
	}

	async getUser(userId: Snowflake): Promise<GetUserByIdResponse> {
		return this.transport.request('GET', `/users/${userId}`);
	}

	async getUserProfile(userId: Snowflake): Promise<GetUserProfileResponse> {
		return this.transport.request('GET', `/users/${userId}/profile`);
	}

	async updateCurrentUser(body: UpdateCurrentUserRequest): Promise<UpdateCurrentUserResponse> {
		return this.transport.request('PATCH', '/users/@me', {json: body});
	}

	/** Open (or fetch) the DM channel with a user. */
	async createDM(body: CreatePrivateChannelRequest): Promise<CreatePrivateChannelResponse> {
		return this.transport.request('POST', '/users/@me/channels', {json: body});
	}

	async listDMs(): Promise<ListPrivateChannelsResponse> {
		return this.transport.request('GET', '/users/@me/channels');
	}

	/** Applications owned by the bot account (its developer apps). */
	async listApplications(): Promise<GetCurrentUserApplicationsResponse> {
		return this.transport.request('GET', '/applications/@me');
	}
}
