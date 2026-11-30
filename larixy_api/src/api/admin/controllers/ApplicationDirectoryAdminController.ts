// SPDX-License-Identifier: AGPL-3.0-or-later

import {createApplicationID} from '@app/api/BrandedTypes';
import {requireAdminACL} from '@app/api/middleware/AdminMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {OpenAPI} from '@app/api/middleware/ResponseTypeMiddleware';
import {RateLimitConfigs} from '@app/api/RateLimitConfig';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {AdminACLs} from '@larixy/constants/src/AdminACLs';
import {ApplicationIdParam} from '@larixy/schema/src/domains/common/CommonParamSchemas';
import {
	DirectoryListingListResponse,
	DirectoryListingResponse,
	DirectoryReviewRequest,
} from '@larixy/schema/src/domains/developer/ApplicationDirectorySchemas';
import {z} from 'zod';

const DirectoryReviewQuery = z.object({
	status: z.enum(['draft', 'pending', 'approved', 'rejected', 'unlisted']).default('pending'),
});

export function ApplicationDirectoryAdminController(app: HonoApp) {
	app.get(
		'/admin/application-directory',
		RateLimitMiddleware(RateLimitConfigs.DIRECTORY_ADMIN_LIST),
		requireAdminACL(AdminACLs.DISCOVERY_REVIEW),
		Validator('query', DirectoryReviewQuery),
		OpenAPI({
			operationId: 'list_admin_application_directory',
			summary: 'List application directory listings by status',
			responseSchema: DirectoryListingListResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['Admin'],
			description:
				'Returns every directory listing in the requested status (pending by default). Requires DISCOVERY_REVIEW permission.',
		}),
		async (ctx) => {
			const {status} = ctx.req.valid('query');
			const response = await ctx.get('applicationDirectoryService').listForReview(status);
			return ctx.json(response);
		},
	);
	app.patch(
		'/admin/application-directory/:id',
		RateLimitMiddleware(RateLimitConfigs.DIRECTORY_ADMIN_ACTION),
		requireAdminACL(AdminACLs.DISCOVERY_REVIEW),
		Validator('param', ApplicationIdParam),
		Validator('json', DirectoryReviewRequest),
		OpenAPI({
			operationId: 'review_admin_application_directory',
			summary: 'Review an application directory listing',
			responseSchema: DirectoryListingResponse,
			statusCode: 200,
			security: ['bearerToken', 'sessionToken'],
			tags: ['Admin'],
			description:
				'Approves or rejects a pending directory listing. Requires DISCOVERY_REVIEW permission.',
		}),
		async (ctx) => {
			const reviewer = ctx.get('user');
			const body = ctx.req.valid('json');
			const response = await ctx
				.get('applicationDirectoryService')
				.reviewListing(
					createApplicationID(ctx.req.valid('param').id),
					reviewer.id,
					body.decision,
					body.reason ?? null,
				);
			return ctx.json(response);
		},
	);
}
