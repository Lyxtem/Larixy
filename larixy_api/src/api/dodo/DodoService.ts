// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import {createUserID} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import type {DodoSubscriptionRow} from '@app/api/database/types/DodoTypes';
import type {IGatewayService} from '@app/api/infrastructure/IGatewayService';
import type {InstanceConfigRepository} from '@app/api/instance/InstanceConfigRepository';
import {Logger} from '@app/api/Logger';
import type {User} from '@app/api/models/User';
import type {UserRepository} from '@app/api/user/repositories/UserRepository';
import {getPremiumPaymentRecoveryGraceMs} from '@app/api/user/UserHelpers';
import {DodoError} from '@larixy/errors/src/domains/payment/DodoError';
import {DodoNotAvailableError} from '@larixy/errors/src/domains/payment/DodoNotAvailableError';
import {DodoNoSubscriptionError} from '@larixy/errors/src/domains/payment/DodoNoSubscriptionError';
import {DodoWebhookSignatureInvalidError} from '@larixy/errors/src/domains/payment/DodoWebhookSignatureInvalidError';
import {DodoWebhookSignatureMissingError} from '@larixy/errors/src/domains/payment/DodoWebhookSignatureMissingError';
import {
	DodoClient,
	type DodoCheckoutCustomer,
	type DodoCheckoutSessionResponse,
	type DodoCustomerPortalSessionResponse,
	type DodoSubscriptionResponse,
} from './DodoClient';
import {DodoPremiumService} from './DodoPremiumService';
import type {DodoRepository} from './DodoRepository';
import {verifyDodoWebhookSignature} from './DodoWebhookSignature';

const DODO_USER_ID_METADATA_KEY = 'larixy_user_id';

interface ResolvedDodoConfig {
	apiKey: string;
	webhookSecret: string;
	productId: string;
	testMode: boolean;
}

interface DodoWebhookEvent {
	type: string;
	data?: Record<string, unknown>;
}

function readString(value: unknown): string | null {
	return typeof value === 'string' && value.length > 0 ? value : null;
}

function readDate(value: unknown): Date | null {
	const raw = readString(value);
	if (!raw) {
		return null;
	}
	const parsed = new Date(raw);
	return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function extractCustomerId(data: Record<string, unknown>): string | null {
	const direct = readString(data.customer_id);
	if (direct) {
		return direct;
	}
	const customer = data.customer;
	if (customer !== null && typeof customer === 'object') {
		return readString((customer as Record<string, unknown>).customer_id);
	}
	return null;
}

function extractMetadataUserId(data: Record<string, unknown>): UserID | null {
	const metadata = data.metadata;
	if (metadata === null || typeof metadata !== 'object') {
		return null;
	}
	const raw = readString((metadata as Record<string, unknown>)[DODO_USER_ID_METADATA_KEY]);
	if (!raw || !/^\d+$/.test(raw)) {
		return null;
	}
	try {
		return createUserID(BigInt(raw));
	} catch {
		return null;
	}
}

export class DodoService {
	private readonly premiumService: DodoPremiumService;

	constructor(
		userRepository: UserRepository,
		gatewayService: IGatewayService,
		private instanceConfigRepository: InstanceConfigRepository,
		private dodoRepository: DodoRepository,
	) {
		this.premiumService = new DodoPremiumService(userRepository, gatewayService);
	}

	async createCheckoutSession(user: User): Promise<string> {
		const config = await this.requireAvailableConfig();
		const link = await this.dodoRepository.findLinkByUser(user.id);
		const customer: DodoCheckoutCustomer | null = link?.dodo_customer_id
			? {customer_id: link.dodo_customer_id}
			: user.email
				? {email: user.email, name: user.globalName ?? user.username}
				: null;
		if (!customer) {
			throw new DodoError('User has no email address to start a Dodo checkout');
		}
		const client = new DodoClient(config.apiKey, config.testMode);
		const session: DodoCheckoutSessionResponse = await client.createCheckoutSession({
			productId: config.productId,
			customer,
			metadata: {[DODO_USER_ID_METADATA_KEY]: user.id.toString()},
			returnUrl: `${Config.endpoints.webApp}/premium-callback?status=success`,
		});
		return session.checkout_url;
	}

	async cancelSubscription(user: User): Promise<void> {
		const config = await this.requireAvailableConfig();
		const link = await this.dodoRepository.findLinkByUser(user.id);
		if (!link?.dodo_subscription_id) {
			throw new DodoNoSubscriptionError();
		}
		const client = new DodoClient(config.apiKey, config.testMode);
		const updated: DodoSubscriptionResponse = await client.updateSubscription(link.dodo_subscription_id, {
			cancel_at_next_billing_date: true,
		});
		const nextBillingDate = readDate(updated.next_billing_date);
		await this.dodoRepository.upsertLink(user.id, {
			dodo_customer_id: extractCustomerId(updated) ?? undefined,
			cancel_at_next_billing_date: true,
			status: updated.status,
			...(nextBillingDate ? {next_billing_date: nextBillingDate} : {}),
		});
		await this.premiumService.setWillCancel(user.id, true);
		Logger.debug({userId: user.id, subscriptionId: link.dodo_subscription_id}, 'Dodo subscription set to cancel at period end');
	}

	async createCustomerPortalSession(user: User): Promise<string> {
		const config = await this.requireAvailableConfig();
		const link = await this.dodoRepository.findLinkByUser(user.id);
		if (!link?.dodo_customer_id) {
			throw new DodoNoSubscriptionError();
		}
		const client = new DodoClient(config.apiKey, config.testMode);
		const session: DodoCustomerPortalSessionResponse = await client.createCustomerPortalSession(
			link.dodo_customer_id,
			`${Config.endpoints.webApp}/premium-callback?status=closed-billing-portal`,
		);
		return session.link;
	}

	async handleWebhook(params: {
		body: string;
		webhookId: string | null;
		timestamp: string | null;
		signature: string | null;
	}): Promise<void> {
		const effective = await this.instanceConfigRepository.getEffectiveDodoConfig();
		if (!effective.available || !effective.webhook_secret) {
			throw new DodoNotAvailableError();
		}
		if (!params.webhookId || !params.timestamp || !params.signature) {
			throw new DodoWebhookSignatureMissingError();
		}
		const verified = verifyDodoWebhookSignature({
			secret: effective.webhook_secret,
			webhookId: params.webhookId,
			timestamp: params.timestamp,
			signatureHeader: params.signature,
			body: params.body,
		});
		if (!verified) {
			throw new DodoWebhookSignatureInvalidError();
		}
		let event: DodoWebhookEvent;
		try {
			event = JSON.parse(params.body) as DodoWebhookEvent;
		} catch (error) {
			Logger.error({error}, 'Dodo webhook body was not valid JSON');
			return;
		}
		if (typeof event.type !== 'string') {
			Logger.error('Dodo webhook body had no event type');
			return;
		}
		if (await this.dodoRepository.hasProcessedEvent(params.webhookId)) {
			Logger.debug({webhookId: params.webhookId, type: event.type}, 'Dodo webhook delivery already processed');
			return;
		}
		await this.processEvent(event);
		await this.dodoRepository.recordProcessedEvent(params.webhookId, event.type);
	}

	private async processEvent(event: DodoWebhookEvent): Promise<void> {
		const data = event.data ?? {};
		if (event.type.startsWith('payment.')) {
			Logger.info(
				{subscriptionId: readString(data.subscription_id), paymentId: readString(data.payment_id)},
				`Dodo payment event recorded: ${event.type}`,
			);
			return;
		}
		if (!event.type.startsWith('subscription.')) {
			Logger.info({type: event.type}, 'Dodo webhook event ignored');
			return;
		}

		const subscriptionId = readString(data.subscription_id);
		const customerId = extractCustomerId(data);
		let link: DodoSubscriptionRow | null = null;
		let userId: UserID | null = extractMetadataUserId(data);
		if (!userId && subscriptionId) {
			link = await this.dodoRepository.findLinkBySubscriptionId(subscriptionId);
			userId = link?.user_id ?? null;
		}
		if (!userId && customerId) {
			link = await this.dodoRepository.findLinkByCustomerId(customerId);
			userId = link?.user_id ?? null;
		}
		if (!userId) {
			Logger.info(
				{type: event.type, subscriptionId, customerId},
				'Dodo webhook event could not be linked to a user',
			);
			return;
		}
		if (!link) {
			link = await this.dodoRepository.findLinkByUser(userId);
		}

		const patch = this.subscriptionPatch(data);
		const periodEnd = readDate(data.next_billing_date);
		const periodStart = readDate(data.previous_billing_date);
		const willCancel = data.cancel_at_next_billing_date === true;

		switch (event.type) {
			case 'subscription.active':
			case 'subscription.renewed': {
				await this.dodoRepository.upsertLink(userId, {...patch, status: readString(data.status) ?? 'active'});
				if (periodEnd) {
					await this.premiumService.grantFromSubscriptionPeriod(userId, periodEnd, periodStart, willCancel);
				} else {
					Logger.warn({userId, type: event.type}, 'Dodo subscription event had no next_billing_date to grant from');
				}
				break;
			}
			case 'subscription.plan_changed': {
				await this.dodoRepository.upsertLink(userId, patch);
				if (readString(data.status) === 'active' && periodEnd) {
					await this.premiumService.grantFromSubscriptionPeriod(userId, periodEnd, periodStart, willCancel);
				}
				break;
			}
			case 'subscription.updated': {
				await this.dodoRepository.upsertLink(userId, patch);
				if (typeof data.cancel_at_next_billing_date === 'boolean') {
					await this.premiumService.setWillCancel(userId, data.cancel_at_next_billing_date);
				}
				break;
			}
			case 'subscription.past_due': {
				await this.dodoRepository.upsertLink(userId, {...patch, status: readString(data.status) ?? 'past_due'});
				const graceEndsAt =
					readDate(data.past_due_ends_at) ??
					new Date(Date.now() + getPremiumPaymentRecoveryGraceMs('monthly'));
				await this.premiumService.startGracePeriod(userId, graceEndsAt);
				break;
			}
			case 'subscription.on_hold': {
				await this.dodoRepository.upsertLink(userId, {...patch, status: readString(data.status) ?? 'on_hold'});
				const graceEndsAt = readDate(data.past_due_ends_at);
				if (graceEndsAt && graceEndsAt.getTime() > Date.now()) {
					await this.premiumService.startGracePeriod(userId, graceEndsAt);
				} else {
					await this.premiumService.revokePremium(userId);
				}
				break;
			}
			case 'subscription.cancelled': {
				if (willCancel && periodEnd && periodEnd.getTime() > Date.now()) {
					await this.dodoRepository.upsertLink(userId, {...patch, cancel_at_next_billing_date: true});
					await this.premiumService.setWillCancel(userId, true);
				} else {
					await this.dodoRepository.upsertLink(userId, {...patch, status: readString(data.status) ?? 'cancelled'});
					await this.premiumService.revokePremium(userId);
				}
				break;
			}
			case 'subscription.expired': {
				await this.dodoRepository.upsertLink(userId, {...patch, status: readString(data.status) ?? 'expired'});
				await this.premiumService.revokePremium(userId);
				break;
			}
			case 'subscription.failed': {
				// A failed subscription never charged, so it must not touch
				// premium the user may hold from another rail.
				await this.dodoRepository.upsertLink(userId, {...patch, status: readString(data.status) ?? 'failed'});
				break;
			}
			default: {
				Logger.info({type: event.type, userId}, 'Dodo subscription event recorded without premium action');
				await this.dodoRepository.upsertLink(userId, patch);
				break;
			}
		}
	}

	private subscriptionPatch(data: Record<string, unknown>): Partial<Omit<DodoSubscriptionRow, 'user_id'>> {
		const patch: Partial<Omit<DodoSubscriptionRow, 'user_id'>> = {};
		const customerId = extractCustomerId(data);
		if (customerId) {
			patch.dodo_customer_id = customerId;
		}
		const subscriptionId = readString(data.subscription_id);
		if (subscriptionId) {
			patch.dodo_subscription_id = subscriptionId;
		}
		const status = readString(data.status);
		if (status) {
			patch.status = status;
		}
		if (typeof data.cancel_at_next_billing_date === 'boolean') {
			patch.cancel_at_next_billing_date = data.cancel_at_next_billing_date;
		}
		const nextBillingDate = readDate(data.next_billing_date);
		if (nextBillingDate) {
			patch.next_billing_date = nextBillingDate;
		}
		return patch;
	}

	private async requireAvailableConfig(): Promise<ResolvedDodoConfig> {
		const effective = await this.instanceConfigRepository.getEffectiveDodoConfig();
		if (!effective.available || !effective.api_key || !effective.webhook_secret || !effective.product_id) {
			throw new DodoNotAvailableError();
		}
		return {
			apiKey: effective.api_key,
			webhookSecret: effective.webhook_secret,
			productId: effective.product_id,
			testMode: effective.test_mode,
		};
	}
}
