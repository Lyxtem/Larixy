// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
	AdminAuditCoverageCase,
	AdminAuditCoverageContext,
} from '@app/api/admin/tests/audit_coverage/AdminAuditCoverage';
import {createTestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createGuildID, createUserID} from '@app/api/BrandedTypes';
import type {GuildVerificationApplicationRow} from '@app/api/database/types/GuildVerificationApplicationTypes';
import type {UserVerificationApplicationRow} from '@app/api/database/types/UserVerificationApplicationTypes';
import {GuildVerificationApplicationRepository} from '@app/api/guild/repositories/GuildVerificationApplicationRepository';
import {createGuild} from '@app/api/guild/tests/GuildTestUtils';
import {UserVerificationApplicationRepository} from '@app/api/user/repositories/UserVerificationApplicationRepository';
import {VerificationApplicationStatus} from '@larixy/constants/src/VerificationConstants';

function applicationFields() {
	return {
		entity_type: 0,
		entity_name: 'Audit Verification Applicant',
		about: 'A public creator with an established audience outside Larixy.',
		audience: 'The audience is public and can be verified from the linked profiles.',
		website: null,
		social_links: [{platform: 'YouTube', url: 'https://example.com/audit-verification'}],
		applied_at: new Date(),
		reviewed_at: null,
		reviewed_by: null,
		review_reason: null,
	};
}

async function seedGuildApplication({harness}: AdminAuditCoverageContext, status: string): Promise<string> {
	const owner = await createTestAccount(harness);
	const guild = await createGuild(harness, owner.token, 'Audit Verification Guild');
	const row: GuildVerificationApplicationRow = {
		guild_id: createGuildID(BigInt(guild.id)),
		status,
		...applicationFields(),
	};
	await new GuildVerificationApplicationRepository().upsert(row);
	return guild.id;
}

async function seedUserApplication({harness}: AdminAuditCoverageContext, status: string): Promise<string> {
	const account = await createTestAccount(harness);
	const row: UserVerificationApplicationRow = {
		user_id: createUserID(BigInt(account.userId)),
		status,
		...applicationFields(),
	};
	await new UserVerificationApplicationRepository().upsert(row);
	return account.userId;
}

export const VerificationAdminAuditCases: ReadonlyArray<AdminAuditCoverageCase> = [
	{
		method: 'GET',
		route: '/admin/verification/applications',
		async prepare(context) {
			await seedGuildApplication(context, VerificationApplicationStatus.PENDING);
			await seedGuildApplication(context, VerificationApplicationStatus.APPROVED);
			return {
				request: {path: '/admin/verification/applications'},
				expected: {
					action: 'list_verification_applications',
					targetType: 'guild',
					targetId: '0',
					metadata: {result_count: '1'},
				},
			};
		},
	},
	{
		method: 'PATCH',
		route: '/admin/verification/applications/:guild_id',
		name: 'approve',
		async prepare(context) {
			const guildId = await seedGuildApplication(context, VerificationApplicationStatus.PENDING);
			return {
				request: {
					path: `/admin/verification/applications/${guildId}`,
					body: {status: 'approved', reason: 'Audience verified'},
				},
				expected: {
					action: 'approve_verification_application',
					targetType: 'guild',
					targetId: guildId,
					metadata: {status: 'approved'},
				},
			};
		},
	},
	{
		method: 'PATCH',
		route: '/admin/verification/applications/:guild_id',
		name: 'reject',
		async prepare(context) {
			const guildId = await seedGuildApplication(context, VerificationApplicationStatus.PENDING);
			return {
				request: {
					path: `/admin/verification/applications/${guildId}`,
					body: {status: 'rejected', reason: 'Audience cannot be verified'},
				},
				expected: {
					action: 'reject_verification_application',
					targetType: 'guild',
					targetId: guildId,
					metadata: {status: 'rejected'},
				},
			};
		},
	},
	{
		method: 'GET',
		route: '/admin/verification/user-applications',
		async prepare(context) {
			await seedUserApplication(context, VerificationApplicationStatus.PENDING);
			await seedUserApplication(context, VerificationApplicationStatus.APPROVED);
			return {
				request: {path: '/admin/verification/user-applications'},
				expected: {
					action: 'list_verification_user_applications',
					targetType: 'user',
					targetId: '0',
					metadata: {result_count: '1'},
				},
			};
		},
	},
	{
		method: 'PATCH',
		route: '/admin/verification/user-applications/:user_id',
		name: 'approve',
		async prepare(context) {
			const userId = await seedUserApplication(context, VerificationApplicationStatus.PENDING);
			return {
				request: {
					path: `/admin/verification/user-applications/${userId}`,
					body: {status: 'approved', reason: 'Audience verified'},
				},
				expected: {
					action: 'approve_verification_user_application',
					targetType: 'user',
					targetId: userId,
					metadata: {status: 'approved'},
				},
			};
		},
	},
	{
		method: 'PATCH',
		route: '/admin/verification/user-applications/:user_id',
		name: 'reject',
		async prepare(context) {
			const userId = await seedUserApplication(context, VerificationApplicationStatus.PENDING);
			return {
				request: {
					path: `/admin/verification/user-applications/${userId}`,
					body: {status: 'rejected', reason: 'Audience cannot be verified'},
				},
				expected: {
					action: 'reject_verification_user_application',
					targetType: 'user',
					targetId: userId,
					metadata: {status: 'rejected'},
				},
			};
		},
	},
];
