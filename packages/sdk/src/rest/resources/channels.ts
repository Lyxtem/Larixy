// SPDX-License-Identifier: Apache-2.0

import type {Snowflake} from '../../types/index';
import type {
	AddThreadMemberResponse,
	DeleteChannelPermissionOverwriteResponse,
	DeleteChannelResponse,
	GetChannelResponse,
	GetThreadMemberResponse,
	IndicateTypingResponse,
	JoinThreadResponse,
	LeaveThreadResponse,
	ListGuildActiveThreadsResponse,
	ListJoinedPrivateArchivedThreadsResponse,
	ListPrivateArchivedThreadsResponse,
	ListPublicArchivedThreadsResponse,
	ListThreadMembersResponse,
	RemoveThreadMemberResponse,
	SetChannelPermissionOverwriteRequest,
	SetChannelPermissionOverwriteResponse,
	StartThreadFromMessageRequest,
	StartThreadFromMessageResponse,
	StartThreadRequest,
	StartThreadResponse,
	UpdateChannelRequest,
	UpdateChannelResponse,
	UpdateGuildChannelPositionsRequest,
	UpdateGuildChannelPositionsResponse,
} from '../../types/operations.generated';
import type {RestTransport} from '../transport';

/** Channels, their permission overwrites, and threads. */
export class ChannelsResource {
	constructor(private readonly transport: RestTransport) {}

	async get(channelId: Snowflake): Promise<GetChannelResponse> {
		return this.transport.request('GET', `/channels/${channelId}`);
	}

	async update(channelId: Snowflake, body: UpdateChannelRequest, reason?: string): Promise<UpdateChannelResponse> {
		return this.transport.request('PATCH', `/channels/${channelId}`, {json: body, reason});
	}

	async delete(channelId: Snowflake, reason?: string): Promise<DeleteChannelResponse> {
		return this.transport.request('DELETE', `/channels/${channelId}`, {reason});
	}

	async updatePositions(
		guildId: Snowflake,
		body: UpdateGuildChannelPositionsRequest,
		reason?: string,
	): Promise<UpdateGuildChannelPositionsResponse> {
		return this.transport.request('PATCH', `/guilds/${guildId}/channels`, {json: body, reason});
	}

	async setPermissionOverwrite(
		channelId: Snowflake,
		overwriteId: Snowflake,
		body: SetChannelPermissionOverwriteRequest,
		reason?: string,
	): Promise<SetChannelPermissionOverwriteResponse> {
		return this.transport.request('PUT', `/channels/${channelId}/permissions/${overwriteId}`, {json: body, reason});
	}

	async deletePermissionOverwrite(
		channelId: Snowflake,
		overwriteId: Snowflake,
		reason?: string,
	): Promise<DeleteChannelPermissionOverwriteResponse> {
		return this.transport.request('DELETE', `/channels/${channelId}/permissions/${overwriteId}`, {reason});
	}

	/** Show the typing indicator in a channel (lasts a few seconds). */
	async indicateTyping(channelId: Snowflake): Promise<IndicateTypingResponse> {
		return this.transport.request('POST', `/channels/${channelId}/typing`);
	}

	// --- threads ---

	async startThread(channelId: Snowflake, body: StartThreadRequest, reason?: string): Promise<StartThreadResponse> {
		return this.transport.request('POST', `/channels/${channelId}/threads`, {json: body, reason});
	}

	async startThreadFromMessage(
		channelId: Snowflake,
		messageId: Snowflake,
		body: StartThreadFromMessageRequest,
		reason?: string,
	): Promise<StartThreadFromMessageResponse> {
		return this.transport.request('POST', `/channels/${channelId}/messages/${messageId}/threads`, {json: body, reason});
	}

	async joinThread(channelId: Snowflake): Promise<JoinThreadResponse> {
		return this.transport.request('PUT', `/channels/${channelId}/thread-members/@me`);
	}

	async leaveThread(channelId: Snowflake): Promise<LeaveThreadResponse> {
		return this.transport.request('DELETE', `/channels/${channelId}/thread-members/@me`);
	}

	async addThreadMember(channelId: Snowflake, userId: Snowflake): Promise<AddThreadMemberResponse> {
		return this.transport.request('PUT', `/channels/${channelId}/thread-members/${userId}`);
	}

	async removeThreadMember(channelId: Snowflake, userId: Snowflake): Promise<RemoveThreadMemberResponse> {
		return this.transport.request('DELETE', `/channels/${channelId}/thread-members/${userId}`);
	}

	async getThreadMember(channelId: Snowflake, userId: Snowflake): Promise<GetThreadMemberResponse> {
		return this.transport.request('GET', `/channels/${channelId}/thread-members/${userId}`);
	}

	async listThreadMembers(channelId: Snowflake): Promise<ListThreadMembersResponse> {
		return this.transport.request('GET', `/channels/${channelId}/thread-members`);
	}

	async listGuildActiveThreads(guildId: Snowflake): Promise<ListGuildActiveThreadsResponse> {
		return this.transport.request('GET', `/guilds/${guildId}/threads/active`);
	}

	async listPublicArchivedThreads(channelId: Snowflake): Promise<ListPublicArchivedThreadsResponse> {
		return this.transport.request('GET', `/channels/${channelId}/threads/archived/public`);
	}

	async listPrivateArchivedThreads(channelId: Snowflake): Promise<ListPrivateArchivedThreadsResponse> {
		return this.transport.request('GET', `/channels/${channelId}/threads/archived/private`);
	}

	async listJoinedPrivateArchivedThreads(channelId: Snowflake): Promise<ListJoinedPrivateArchivedThreadsResponse> {
		return this.transport.request('GET', `/channels/${channelId}/users/@me/threads/archived/private`);
	}
}
