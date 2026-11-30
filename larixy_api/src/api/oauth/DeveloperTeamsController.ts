// SPDX-License-Identifier: AGPL-3.0-or-later

import {DefaultUserOnly, LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {OpenAPI} from '@app/api/middleware/ResponseTypeMiddleware';
import {RateLimitConfigs} from '@app/api/RateLimitConfig';
import type {HonoApp, HonoEnv} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {TeamIdParam, TeamMemberParam} from '@larixy/schema/src/domains/common/CommonParamSchemas';
import {
	TeamCreateRequest,
	TeamListResponse,
	TeamMemberAddRequest,
	TeamMemberUpdateRequest,
	TeamResponse,
	TeamUpdateRequest,
} from '@larixy/schema/src/domains/developer/DeveloperTeamSchemas';
import type {Context} from 'hono';

export function DeveloperTeamsController(app: HonoApp) {
	app.post(
		'/oauth2/teams',
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENT_CREATE),
		LoginRequired,
		DefaultUserOnly,
		Validator('json', TeamCreateRequest),
		OpenAPI({
			operationId: 'create_developer_team',
			summary: 'Create a developer team',
			responseSchema: TeamResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description:
				'Creates a developer team owned by the authenticated user. Teams can own applications and share access to them with role-based permissions.',
		}),
		async (ctx: Context<HonoEnv>) => {
			const userId = ctx.get('user').id;
			const body = ctx.req.valid('json');
			const response = await ctx.get('developerTeamsRequestService').createTeam(userId, body.name);
			return ctx.json(response);
		},
	);
	app.get(
		'/oauth2/teams',
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENTS_LIST),
		LoginRequired,
		DefaultUserOnly,
		OpenAPI({
			operationId: 'list_developer_teams',
			summary: 'List developer teams',
			responseSchema: TeamListResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description: 'Lists the developer teams the authenticated user belongs to, with their role in each.',
		}),
		async (ctx: Context<HonoEnv>) => {
			const userId = ctx.get('user').id;
			const response = await ctx.get('developerTeamsRequestService').listTeams(userId);
			return ctx.json(response);
		},
	);
	app.get(
		'/oauth2/teams/:id',
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENTS_LIST),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', TeamIdParam),
		OpenAPI({
			operationId: 'get_developer_team',
			summary: 'Get a developer team',
			responseSchema: TeamResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description: 'Retrieves a developer team and its members. Only team members can read a team.',
		}),
		async (ctx: Context<HonoEnv>) => {
			const userId = ctx.get('user').id;
			const response = await ctx.get('developerTeamsRequestService').getTeam(userId, ctx.req.valid('param').id);
			return ctx.json(response);
		},
	);
	app.patch(
		'/oauth2/teams/:id',
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENT_UPDATE),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', TeamIdParam),
		Validator('json', TeamUpdateRequest),
		OpenAPI({
			operationId: 'update_developer_team',
			summary: 'Update a developer team',
			responseSchema: TeamResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description: 'Renames a developer team. Requires the admin or owner role in the team.',
		}),
		async (ctx: Context<HonoEnv>) => {
			const userId = ctx.get('user').id;
			const body = ctx.req.valid('json');
			const response = await ctx
				.get('developerTeamsRequestService')
				.updateTeam(userId, ctx.req.valid('param').id, body.name);
			return ctx.json(response);
		},
	);
	app.delete(
		'/oauth2/teams/:id',
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENT_DELETE),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', TeamIdParam),
		OpenAPI({
			operationId: 'delete_developer_team',
			summary: 'Delete a developer team',
			responseSchema: null,
			statusCode: 204,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description:
				'Deletes a developer team. Only the team owner can delete it. Applications owned by the team move to the personal account of the team owner.',
		}),
		async (ctx: Context<HonoEnv>) => {
			const userId = ctx.get('user').id;
			await ctx.get('developerTeamsRequestService').deleteTeam(userId, ctx.req.valid('param').id);
			return ctx.body(null, 204);
		},
	);
	app.post(
		'/oauth2/teams/:id/members',
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENT_UPDATE),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', TeamIdParam),
		Validator('json', TeamMemberAddRequest),
		OpenAPI({
			operationId: 'add_developer_team_member',
			summary: 'Add a developer team member',
			responseSchema: TeamResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description: 'Adds a user to a developer team with a role. Requires the admin or owner role in the team.',
		}),
		async (ctx: Context<HonoEnv>) => {
			const userId = ctx.get('user').id;
			const body = ctx.req.valid('json');
			const response = await ctx
				.get('developerTeamsRequestService')
				.addMember(userId, ctx.req.valid('param').id, body);
			return ctx.json(response);
		},
	);
	app.patch(
		'/oauth2/teams/:id/members/:user_id',
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENT_UPDATE),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', TeamMemberParam),
		Validator('json', TeamMemberUpdateRequest),
		OpenAPI({
			operationId: 'update_developer_team_member_role',
			summary: 'Change a developer team member role',
			responseSchema: TeamResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description:
				'Changes the role of a team member. Only the team owner can grant or revoke the admin role; the owner role can never be reassigned.',
		}),
		async (ctx: Context<HonoEnv>) => {
			const userId = ctx.get('user').id;
			const body = ctx.req.valid('json');
			const params = ctx.req.valid('param');
			const response = await ctx
				.get('developerTeamsRequestService')
				.updateMemberRole(userId, params.id, params.user_id, body.role);
			return ctx.json(response);
		},
	);
	app.delete(
		'/oauth2/teams/:id/members/:user_id',
		RateLimitMiddleware(RateLimitConfigs.OAUTH_DEV_CLIENT_DELETE),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', TeamMemberParam),
		OpenAPI({
			operationId: 'remove_developer_team_member',
			summary: 'Remove a developer team member',
			responseSchema: TeamResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['OAuth2'],
			description:
				'Removes a member from a developer team. Members can remove themselves; removing others requires the admin or owner role. The team owner cannot be removed.',
		}),
		async (ctx: Context<HonoEnv>) => {
			const userId = ctx.get('user').id;
			const params = ctx.req.valid('param');
			const response = await ctx
				.get('developerTeamsRequestService')
				.removeMember(userId, params.id, params.user_id);
			return ctx.json(response);
		},
	);
}
