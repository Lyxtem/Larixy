// SPDX-License-Identifier: AGPL-3.0-or-later

import {AdminRateLimitConfigs} from '@app/api/rate_limit_configs/AdminRateLimitConfig';
import {AuthRateLimitConfigs} from '@app/api/rate_limit_configs/AuthRateLimitConfig';
import {ChannelRateLimitConfigs} from '@app/api/rate_limit_configs/ChannelRateLimitConfig';
import {DeveloperDirectoryRateLimitConfigs} from '@app/api/rate_limit_configs/DeveloperDirectoryRateLimitConfig';
import {DiscoveryRateLimitConfigs} from '@app/api/rate_limit_configs/DiscoveryRateLimitConfig';
import {DonationRateLimitConfigs} from '@app/api/rate_limit_configs/DonationRateLimitConfig';
import {GuildRateLimitConfigs} from '@app/api/rate_limit_configs/GuildRateLimitConfig';
import {GuildVisitRateLimitConfigs} from '@app/api/rate_limit_configs/GuildVisitRateLimitConfig';
import {IntegrationRateLimitConfigs} from '@app/api/rate_limit_configs/IntegrationRateLimitConfig';
import {InteractionRateLimitConfigs} from '@app/api/rate_limit_configs/InteractionRateLimitConfig';
import {InviteRateLimitConfigs} from '@app/api/rate_limit_configs/InviteRateLimitConfig';
import {MiscRateLimitConfigs} from '@app/api/rate_limit_configs/MiscRateLimitConfig';
import {OAuthRateLimitConfigs} from '@app/api/rate_limit_configs/OAuthRateLimitConfig';
import {OperatorPassRateLimitConfigs} from '@app/api/rate_limit_configs/OperatorPassRateLimitConfig';
import {PartnerProgramRateLimitConfigs} from '@app/api/rate_limit_configs/PartnerProgramRateLimitConfig';
import type {RateLimitSection} from '@app/api/rate_limit_configs/RateLimitHelpers';
import {mergeRateLimitSections} from '@app/api/rate_limit_configs/RateLimitHelpers';
import {StoreBillingRateLimitConfigs} from '@app/api/rate_limit_configs/StoreBillingRateLimitConfig';
import {StreamerRateLimitConfigs} from '@app/api/rate_limit_configs/StreamerRateLimitConfig';
import {TemplateRateLimitConfigs} from '@app/api/rate_limit_configs/TemplateRateLimitConfig';
import {UserRateLimitConfigs} from '@app/api/rate_limit_configs/UserRateLimitConfig';
import {VerificationRateLimitConfigs} from '@app/api/rate_limit_configs/VerificationRateLimitConfig';
import {WebhookRateLimitConfigs} from '@app/api/rate_limit_configs/WebhookRateLimitConfig';

const rateLimitSections = [
	AuthRateLimitConfigs,
	OAuthRateLimitConfigs,
	UserRateLimitConfigs,
	ChannelRateLimitConfigs,
	DiscoveryRateLimitConfigs,
	PartnerProgramRateLimitConfigs,
	VerificationRateLimitConfigs,
	DeveloperDirectoryRateLimitConfigs,
	DonationRateLimitConfigs,
	OperatorPassRateLimitConfigs,
	GuildRateLimitConfigs,
	GuildVisitRateLimitConfigs,
	StreamerRateLimitConfigs,
	TemplateRateLimitConfigs,
	InviteRateLimitConfigs,
	InteractionRateLimitConfigs,
	WebhookRateLimitConfigs,
	IntegrationRateLimitConfigs,
	StoreBillingRateLimitConfigs,
	AdminRateLimitConfigs,
	MiscRateLimitConfigs,
] satisfies ReadonlyArray<RateLimitSection>;
export const RateLimitConfigs = mergeRateLimitSections(...rateLimitSections);
