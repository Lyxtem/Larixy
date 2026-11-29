// SPDX-License-Identifier: Apache-2.0

import type {Snowflake} from '../../types/index';
import type {
	AddGuildMemberRoleResponse,
	BanGuildMemberRequest,
	BanGuildMemberResponse,
	CreateGuildChannelRequest,
	CreateGuildChannelResponse,
	CreateGuildEmojiRequest,
	CreateGuildEmojiResponse,
	CreateGuildRequest,
	CreateGuildRoleRequest,
	CreateGuildRoleResponse,
	CreateGuildStickerRequest,
	CreateGuildStickerResponse,
	CreateGuildResponse,
	DeleteGuildEmojiResponse,
	DeleteGuildRequest,
	DeleteGuildResponse,
	DeleteGuildRoleResponse,
	DeleteGuildStickerResponse,
	GetGuildBanResponse,
	GetGuildMemberResponse,
	GetGuildResponse,
	GetGuildVanityUrlResponse,
	ListGuildAuditLogsQueryParams,
	ListGuildAuditLogsResponse,
	ListGuildBansResponse,
	ListGuildChannelsResponse,
	ListGuildEmojisResponse,
	ListGuildInvitesResponse,
	ListGuildMembersQueryParams,
	ListGuildMembersResponse,
	ListGuildRolesResponse,
	ListGuildStickersResponse,
	ListGuildWebhooksResponse,
	ListGuildsResponse,
	RemoveGuildMemberResponse,
	RemoveGuildMemberRoleResponse,
	SearchGuildMembersRequest,
	SearchGuildMembersResponse,
	UnbanGuildMemberResponse,
	UpdateCurrentGuildMemberRequest,
	UpdateCurrentGuildMemberResponse,
	UpdateGuildEmojiRequest,
	UpdateGuildEmojiResponse,
	UpdateGuildMemberRequest,
	UpdateGuildMemberResponse,
	UpdateGuildRequest,
	UpdateGuildResponse,
	UpdateGuildRolePositionsRequest,
	UpdateGuildRolePositionsResponse,
	UpdateGuildRoleRequest,
	UpdateGuildRoleResponse,
	UpdateGuildStickerRequest,
	UpdateGuildStickerResponse,
	UpdateGuildVanityUrlRequest,
	UpdateGuildVanityUrlResponse,
} from '../../types/operations.generated';
import type {RestTransport} from '../transport';

/** Guilds and everything scoped to them: members, bans, roles, emojis, stickers. */
export class GuildsResource {
	constructor(private readonly transport: RestTransport) {}

	async get(guildId: Snowflake): Promise<GetGuildResponse> {
		return this.transport.request('GET', `/guilds/${guildId}`);
	}

	/** Guilds the bot account belongs to. */
	async listMine(): Promise<ListGuildsResponse> {
		return this.transport.request('GET', '/users/@me/guilds');
	}

	async create(body: CreateGuildRequest): Promise<CreateGuildResponse> {
		return this.transport.request('POST', '/guilds', {json: body});
	}

	async update(guildId: Snowflake, body: UpdateGuildRequest, reason?: string): Promise<UpdateGuildResponse> {
		return this.transport.request('PATCH', `/guilds/${guildId}`, {json: body, reason});
	}

	async delete(guildId: Snowflake, body: DeleteGuildRequest): Promise<DeleteGuildResponse> {
		return this.transport.request('POST', `/guilds/${guildId}/delete`, {json: body});
	}

	async leave(guildId: Snowflake): Promise<void> {
		return this.transport.request('DELETE', `/users/@me/guilds/${guildId}`);
	}

	// --- channels (creation and listing; the rest lives in ChannelsResource) ---

	async listChannels(guildId: Snowflake): Promise<ListGuildChannelsResponse> {
		return this.transport.request('GET', `/guilds/${guildId}/channels`);
	}

	async createChannel(
		guildId: Snowflake,
		body: CreateGuildChannelRequest,
		reason?: string,
	): Promise<CreateGuildChannelResponse> {
		return this.transport.request('POST', `/guilds/${guildId}/channels`, {json: body, reason});
	}

	// --- members ---

	async getMember(guildId: Snowflake, userId: Snowflake): Promise<GetGuildMemberResponse> {
		return this.transport.request('GET', `/guilds/${guildId}/members/${userId}`);
	}

	async listMembers(guildId: Snowflake, query: ListGuildMembersQueryParams = {}): Promise<ListGuildMembersResponse> {
		return this.transport.request('GET', `/guilds/${guildId}/members`, {query});
	}

	async searchMembers(guildId: Snowflake, body: SearchGuildMembersRequest): Promise<SearchGuildMembersResponse> {
		return this.transport.request('POST', `/guilds/${guildId}/members-search`, {json: body});
	}

	async updateMember(
		guildId: Snowflake,
		userId: Snowflake,
		body: UpdateGuildMemberRequest,
		reason?: string,
	): Promise<UpdateGuildMemberResponse> {
		return this.transport.request('PATCH', `/guilds/${guildId}/members/${userId}`, {json: body, reason});
	}

	async updateCurrentMember(
		guildId: Snowflake,
		body: UpdateCurrentGuildMemberRequest,
	): Promise<UpdateCurrentGuildMemberResponse> {
		return this.transport.request('PATCH', `/guilds/${guildId}/members/@me`, {json: body});
	}

	/** Kick a member from the guild. */
	async kick(guildId: Snowflake, userId: Snowflake, reason?: string): Promise<RemoveGuildMemberResponse> {
		return this.transport.request('DELETE', `/guilds/${guildId}/members/${userId}`, {reason});
	}

	async addMemberRole(
		guildId: Snowflake,
		userId: Snowflake,
		roleId: Snowflake,
		reason?: string,
	): Promise<AddGuildMemberRoleResponse> {
		return this.transport.request('PUT', `/guilds/${guildId}/members/${userId}/roles/${roleId}`, {reason});
	}

	async removeMemberRole(
		guildId: Snowflake,
		userId: Snowflake,
		roleId: Snowflake,
		reason?: string,
	): Promise<RemoveGuildMemberRoleResponse> {
		return this.transport.request('DELETE', `/guilds/${guildId}/members/${userId}/roles/${roleId}`, {reason});
	}

	// --- bans ---

	async listBans(guildId: Snowflake): Promise<ListGuildBansResponse> {
		return this.transport.request('GET', `/guilds/${guildId}/bans`);
	}

	async getBan(guildId: Snowflake, userId: Snowflake): Promise<GetGuildBanResponse> {
		return this.transport.request('GET', `/guilds/${guildId}/bans/${userId}`);
	}

	async ban(
		guildId: Snowflake,
		userId: Snowflake,
		body: BanGuildMemberRequest = {},
		reason?: string,
	): Promise<BanGuildMemberResponse> {
		return this.transport.request('PUT', `/guilds/${guildId}/bans/${userId}`, {json: body, reason});
	}

	async unban(guildId: Snowflake, userId: Snowflake, reason?: string): Promise<UnbanGuildMemberResponse> {
		return this.transport.request('DELETE', `/guilds/${guildId}/bans/${userId}`, {reason});
	}

	// --- roles ---

	async listRoles(guildId: Snowflake): Promise<ListGuildRolesResponse> {
		return this.transport.request('GET', `/guilds/${guildId}/roles`);
	}

	async createRole(guildId: Snowflake, body: CreateGuildRoleRequest, reason?: string): Promise<CreateGuildRoleResponse> {
		return this.transport.request('POST', `/guilds/${guildId}/roles`, {json: body, reason});
	}

	async updateRole(
		guildId: Snowflake,
		roleId: Snowflake,
		body: UpdateGuildRoleRequest,
		reason?: string,
	): Promise<UpdateGuildRoleResponse> {
		return this.transport.request('PATCH', `/guilds/${guildId}/roles/${roleId}`, {json: body, reason});
	}

	async deleteRole(guildId: Snowflake, roleId: Snowflake, reason?: string): Promise<DeleteGuildRoleResponse> {
		return this.transport.request('DELETE', `/guilds/${guildId}/roles/${roleId}`, {reason});
	}

	async updateRolePositions(
		guildId: Snowflake,
		body: UpdateGuildRolePositionsRequest,
		reason?: string,
	): Promise<UpdateGuildRolePositionsResponse> {
		return this.transport.request('PATCH', `/guilds/${guildId}/roles`, {json: body, reason});
	}

	// --- emojis and stickers ---

	async listEmojis(guildId: Snowflake): Promise<ListGuildEmojisResponse> {
		return this.transport.request('GET', `/guilds/${guildId}/emojis`);
	}

	async createEmoji(guildId: Snowflake, body: CreateGuildEmojiRequest, reason?: string): Promise<CreateGuildEmojiResponse> {
		return this.transport.request('POST', `/guilds/${guildId}/emojis`, {json: body, reason});
	}

	async updateEmoji(
		guildId: Snowflake,
		emojiId: Snowflake,
		body: UpdateGuildEmojiRequest,
		reason?: string,
	): Promise<UpdateGuildEmojiResponse> {
		return this.transport.request('PATCH', `/guilds/${guildId}/emojis/${emojiId}`, {json: body, reason});
	}

	async deleteEmoji(guildId: Snowflake, emojiId: Snowflake, reason?: string): Promise<DeleteGuildEmojiResponse> {
		return this.transport.request('DELETE', `/guilds/${guildId}/emojis/${emojiId}`, {reason});
	}

	async listStickers(guildId: Snowflake): Promise<ListGuildStickersResponse> {
		return this.transport.request('GET', `/guilds/${guildId}/stickers`);
	}

	async createSticker(
		guildId: Snowflake,
		body: CreateGuildStickerRequest,
		reason?: string,
	): Promise<CreateGuildStickerResponse> {
		return this.transport.request('POST', `/guilds/${guildId}/stickers`, {json: body, reason});
	}

	async updateSticker(
		guildId: Snowflake,
		stickerId: Snowflake,
		body: UpdateGuildStickerRequest,
		reason?: string,
	): Promise<UpdateGuildStickerResponse> {
		return this.transport.request('PATCH', `/guilds/${guildId}/stickers/${stickerId}`, {json: body, reason});
	}

	async deleteSticker(guildId: Snowflake, stickerId: Snowflake, reason?: string): Promise<DeleteGuildStickerResponse> {
		return this.transport.request('DELETE', `/guilds/${guildId}/stickers/${stickerId}`, {reason});
	}

	// --- invites, webhooks, audit log, vanity ---

	async listInvites(guildId: Snowflake): Promise<ListGuildInvitesResponse> {
		return this.transport.request('GET', `/guilds/${guildId}/invites`);
	}

	async listWebhooks(guildId: Snowflake): Promise<ListGuildWebhooksResponse> {
		return this.transport.request('GET', `/guilds/${guildId}/webhooks`);
	}

	async listAuditLogs(
		guildId: Snowflake,
		query: ListGuildAuditLogsQueryParams = {},
	): Promise<ListGuildAuditLogsResponse> {
		return this.transport.request('GET', `/guilds/${guildId}/audit-logs`, {query});
	}

	async getVanityUrl(guildId: Snowflake): Promise<GetGuildVanityUrlResponse> {
		return this.transport.request('GET', `/guilds/${guildId}/vanity-url`);
	}

	async updateVanityUrl(guildId: Snowflake, body: UpdateGuildVanityUrlRequest): Promise<UpdateGuildVanityUrlResponse> {
		return this.transport.request('PATCH', `/guilds/${guildId}/vanity-url`, {json: body});
	}
}
