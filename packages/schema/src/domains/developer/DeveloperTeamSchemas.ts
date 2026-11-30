// SPDX-License-Identifier: AGPL-3.0-or-later

import {TeamRoles} from '@larixy/constants/src/DeveloperConstants';
import {UserPartialResponse} from '@larixy/schema/src/domains/user/UserResponseSchemas';
import {
	createStringType,
	SnowflakeStringType,
	SnowflakeType,
} from '@larixy/schema/src/primitives/SchemaPrimitives';
import {z} from 'zod';

export const TeamRoleSchema = z
	.enum([TeamRoles.OWNER, TeamRoles.ADMIN, TeamRoles.DEVELOPER, TeamRoles.READ_ONLY])
	.describe('The role of a team member');

export type TeamRoleSchema = z.infer<typeof TeamRoleSchema>;

const AssignableTeamRoleSchema = z
	.enum([TeamRoles.ADMIN, TeamRoles.DEVELOPER, TeamRoles.READ_ONLY])
	.describe('A team role that can be assigned to a member');

export const TeamMemberResponse = z
	.object({
		user: UserPartialResponse.describe('The team member'),
		role: TeamRoleSchema,
		joined_at: z.string().describe('The timestamp when the user joined the team'),
	})
	.describe('A member of a developer team');

export type TeamMemberResponse = z.infer<typeof TeamMemberResponse>;

export const TeamResponse = z
	.object({
		id: SnowflakeStringType.describe('The unique identifier of the team'),
		name: z.string().describe('The name of the team'),
		owner_id: SnowflakeStringType.describe('The user ID of the team owner'),
		my_role: TeamRoleSchema.describe('The role of the requesting user in this team'),
		member_count: z.number().int().describe('The number of members in the team'),
		members: z.array(TeamMemberResponse).optional().describe('The members of the team'),
		created_at: z.string().describe('The timestamp when the team was created'),
	})
	.describe('A developer team');

export type TeamResponse = z.infer<typeof TeamResponse>;

export const TeamListResponse = z.array(TeamResponse);

export type TeamListResponse = z.infer<typeof TeamListResponse>;

export const TeamCreateRequest = z.object({
	name: createStringType(1, 100).describe('The name of the team'),
});

export type TeamCreateRequest = z.infer<typeof TeamCreateRequest>;

export const TeamUpdateRequest = z.object({
	name: createStringType(1, 100).describe('The name of the team'),
});

export type TeamUpdateRequest = z.infer<typeof TeamUpdateRequest>;

export const TeamMemberAddRequest = z.object({
	user_id: SnowflakeType.describe('The ID of the user to add to the team'),
	role: AssignableTeamRoleSchema,
});

export type TeamMemberAddRequest = z.infer<typeof TeamMemberAddRequest>;

export const TeamMemberUpdateRequest = z.object({
	role: AssignableTeamRoleSchema,
});

export type TeamMemberUpdateRequest = z.infer<typeof TeamMemberUpdateRequest>;

export const ApplicationTransferRequest = z.object({
	team_id: SnowflakeType.nullable().describe(
		'The team to transfer the application to, or null to move it back to a personal account',
	),
});

export type ApplicationTransferRequest = z.infer<typeof ApplicationTransferRequest>;
