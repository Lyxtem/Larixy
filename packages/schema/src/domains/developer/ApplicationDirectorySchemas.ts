// SPDX-License-Identifier: AGPL-3.0-or-later

import {SnowflakeStringType} from '@larixy/schema/src/primitives/SchemaPrimitives';
import {z} from 'zod';

export const DirectoryListingStatusSchema = z
	.enum(['draft', 'pending', 'approved', 'rejected', 'unlisted'])
	.describe('The state of an application directory listing');

export type DirectoryListingStatusSchema = z.infer<typeof DirectoryListingStatusSchema>;

export const DirectoryChecklist = z
	.object({
		description: z.boolean().describe('Whether the application has a description'),
		tags: z.boolean().describe('Whether the application has at least one tag'),
		terms_of_service_url: z.boolean().describe('Whether the application has a terms of service URL'),
		privacy_policy_url: z.boolean().describe('Whether the application has a privacy policy URL'),
		bot_public: z.boolean().describe('Whether the bot is public'),
	})
	.describe('The completeness checklist of an application directory listing');

export type DirectoryChecklist = z.infer<typeof DirectoryChecklist>;

export const DirectoryListingResponse = z.object({
	application_id: SnowflakeStringType.describe('The unique identifier of the application'),
	status: DirectoryListingStatusSchema,
	submitted_at: z
		.string()
		.nullable()
		.describe('When the listing was last submitted for review, as an ISO timestamp'),
	reviewed_at: z.string().nullable().describe('When the listing was last reviewed, as an ISO timestamp'),
	reviewed_by: SnowflakeStringType.nullable().describe('The administrator who last reviewed the listing'),
	review_reason: z.string().nullable().describe('The reason given for the last review decision'),
	checklist: DirectoryChecklist,
	complete: z.boolean().describe('Whether every checklist item passes and the listing can be submitted'),
});

export type DirectoryListingResponse = z.infer<typeof DirectoryListingResponse>;

export const DirectoryListingListResponse = z.array(DirectoryListingResponse);

export type DirectoryListingListResponse = z.infer<typeof DirectoryListingListResponse>;

export const DirectoryReviewQuery = z.object({
	status: z.enum(['draft', 'pending', 'approved', 'rejected', 'unlisted']).default('pending'),
});

export type DirectoryReviewQuery = z.infer<typeof DirectoryReviewQuery>;

export const DirectoryReviewRequest = z.object({
	decision: z.enum(['approved', 'rejected']).describe('The review decision'),
	reason: z
		.string()
		.max(500)
		.optional()
		.describe('An optional reason for the decision, shown to the application owner'),
});

export type DirectoryReviewRequest = z.infer<typeof DirectoryReviewRequest>;

export const PublicDirectoryEntry = z
	.object({
		id: SnowflakeStringType.describe('The unique identifier of the application'),
		name: z.string().describe('The name of the application'),
		description: z.string().nullable().describe('The description of the application'),
		icon: z.string().nullable().describe('The icon hash of the application'),
		tags: z.array(z.string()).describe('The tags of the application'),
		verified: z.boolean().describe('Whether the application is verified by activity'),
		guild_count: z.number().int().describe('The number of guilds the bot is a member of'),
	})
	.describe('A public directory entry for an approved application');

export type PublicDirectoryEntry = z.infer<typeof PublicDirectoryEntry>;

export const PublicDirectoryListResponse = z.array(PublicDirectoryEntry);

export type PublicDirectoryListResponse = z.infer<typeof PublicDirectoryListResponse>;
