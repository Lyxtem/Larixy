// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import {createUserID} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import type {PolarSubscriptionRow} from '@app/api/database/types/PolarTypes';
import type {IGatewayService} from '@app/api/infrastructure/IGatewayService';
import type {InstanceConfigRepository} from '@app/api/instance/InstanceConfigRepository';
import {Logger} from '@app/api/Logger';
import type {User} from '@app/api/models/User';
import type {UserRepository} from '@app/api/user/repositories/UserRepository';
import {getPremiumPaymentRecoveryGraceMs} from '@app/api/user/UserHelpers';
import {PolarNoSubscriptionError} from '@larixy/errors/src/domains/payment/PolarNoSubscriptionError';
import {PolarNotAvailableError} from '@larixy/errors/src/domains/payment/PolarNotAvailableError';
import {PolarWebhookSignatureInvalidError} from '@larixy/errors/src/domains/payment/PolarWebhookSignatureInvalidError';
import {PolarWebhookSignatureMissingError} from '@larixy/errors/src/domains/payment/PolarWebhookSignatureMissingError';
import {
	type PolarCheckoutSessionResponse,
	PolarClient,
	type PolarCustomerSessionResponse,
	type PolarSubscriptionResponse,
} from './PolarClient';
import {PolarPremiumService} from './PolarPremiumService';
import type {PolarRepository} from './PolarRepository';
import {verifyPolarWebhookSignature} from './PolarWebhookSignature';

const POLAR_USER_ID_METADATA_KEY = 'larixy_user_id';

// The promo product is a one-time purchase that grants this many calendar
// months of premium from the moment the order is paid.
const POLAR_PROMO_TERM_MONTHS = 3;

interface PolarProductIds {
	monthlyProductId: string | null;
	yearlyProductId: string | null;
	promoProductId: string | null;
}

interface ResolvedPolarConfig extends PolarProductIds {
	accessToken: string;
	webhookSecret: string;
	testMode: boolean;
}

function addMonths(date: Date, months: number): Date {
	const next = new Date(date);
	next.setMonth(next.getMonth() + months);
	return next;
}

interface PolarWebhookEvent {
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
		return readString((customer as Record<string, unknown>).id);
	}
	return null;
}

function parseUserId(raw: string | null): UserID | null {
	if (!raw || !/^\d+$/.test(raw)) {
		return null;
	}
	try {
		return createUserID(BigInt(raw));
	} catch {
		return null;
	}
}

function extractMetadataUserId(data: Record<string, unknown>): UserID | null {
	const metadata = data.metadata;
	if (metadata === null || typeof metadata !== 'object') {
		return null;
	}
	return parseUserId(readString((metadata as Record<string, unknown>)[POLAR_USER_ID_METADATA_KEY]));
}

function extractExternalCustomerId(data: Record<string, unknown>): UserID | null {
	const direct = parseUserId(readString(data.customer_external_id));
	if (direct) {
		return direct;
	}
	const customer = data.customer;
	if (customer !== null && typeof customer === 'object') {
		return parseUserId(readString((customer as Record<string, unknown>).external_id));
	}
	return null;
}

export class PolarService {
	private readonly premiumService: PolarPremiumService;

	constructor(
		userRepository: UserRepository,
		gatewayService: IGatewayService,
		private instanceConfigRepository: InstanceConfigRepository,
		private polarRepository: PolarRepository,
	) {
		this.premiumService = new PolarPremiumService(userRepository, gatewayService);
	}

	async createCheckoutSession(user: User, billingCycle?: 'monthly' | 'yearly'): Promise<string> {
		const config = await this.requireAvailableConfig();
		// An explicit cycle checks out exactly that cycle's product and
		// fails when it is not configured. Without a cycle the default is
		// the monthly product, falling back to the yearly product so
		// instances that only configured the yearly plan keep selling.
		let productId: string | null;
		if (billingCycle === 'yearly') {
			productId = config.yearlyProductId;
		} else if (billingCycle === 'monthly') {
			productId = config.monthlyProductId;
		} else {
			productId = config.monthlyProductId ?? config.yearlyProductId;
		}
		if (!productId) {
			throw new PolarNotAvailableError();
		}
		const link = await this.polarRepository.findLinkByUser(user.id);
		const client = new PolarClient(config.accessToken, config.testMode);
		const session: PolarCheckoutSessionResponse = await client.createCheckoutSession({
			productId,
			customerId: link?.polar_customer_id ?? undefined,
			externalCustomerId: user.id.toString(),
			customerEmail: user.email ?? undefined,
			customerName: user.globalName ?? user.username,
			metadata: {[POLAR_USER_ID_METADATA_KEY]: user.id.toString()},
			successUrl: `${Config.endpoints.webApp}/premium-callback?status=success`,
		});
		return session.url;
	}

	async cancelSubscription(user: User): Promise<void> {
		const config = await this.requireAvailableConfig();
		const link = await this.polarRepository.findLinkByUser(user.id);
		if (!link?.polar_subscription_id) {
			throw new PolarNoSubscriptionError();
		}
		const client = new PolarClient(config.accessToken, config.testMode);
		const updated: PolarSubscriptionResponse = await client.updateSubscription(link.polar_subscription_id, {
			cancel_at_period_end: true,
		});
		const currentPeriodEnd = readDate(updated.current_period_end);
		await this.polarRepository.upsertLink(user.id, {
			polar_customer_id: extractCustomerId(updated) ?? undefined,
			cancel_at_period_end: true,
			status: updated.status,
			...(currentPeriodEnd ? {current_period_end: currentPeriodEnd} : {}),
		});
		await this.premiumService.setWillCancel(user.id, true);
		Logger.debug(
			{userId: user.id, subscriptionId: link.polar_subscription_id},
			'Polar subscription set to cancel at period end',
		);
	}

	async createCustomerPortalSession(user: User): Promise<string> {
		const config = await this.requireAvailableConfig();
		const link = await this.polarRepository.findLinkByUser(user.id);
		if (!link?.polar_customer_id) {
			throw new PolarNoSubscriptionError();
		}
		const client = new PolarClient(config.accessToken, config.testMode);
		const session: PolarCustomerSessionResponse = await client.createCustomerSession(
			link.polar_customer_id,
			`${Config.endpoints.webApp}/premium-callback?status=closed-billing-portal`,
		);
		return session.customer_portal_url;
	}

	async handleWebhook(params: {
		body: string;
		webhookId: string | null;
		timestamp: string | null;
		signature: string | null;
	}): Promise<void> {
		const effective = await this.instanceConfigRepository.getEffectivePolarConfig();
		if (!effective.available || !effective.webhook_secret) {
			throw new PolarNotAvailableError();
		}
		if (!params.webhookId || !params.timestamp || !params.signature) {
			throw new PolarWebhookSignatureMissingError();
		}
		const verified = verifyPolarWebhookSignature({
			secret: effective.webhook_secret,
			webhookId: params.webhookId,
			timestamp: params.timestamp,
			signatureHeader: params.signature,
			body: params.body,
		});
		if (!verified) {
			throw new PolarWebhookSignatureInvalidError();
		}
		let event: PolarWebhookEvent;
		try {
			event = JSON.parse(params.body) as PolarWebhookEvent;
		} catch (error) {
			Logger.error({error}, 'Polar webhook body was not valid JSON');
			return;
		}
		if (typeof event.type !== 'string') {
			Logger.error('Polar webhook body had no event type');
			return;
		}
		if (await this.polarRepository.hasProcessedEvent(params.webhookId)) {
			Logger.debug({webhookId: params.webhookId, type: event.type}, 'Polar webhook delivery already processed');
			return;
		}
		await this.processEvent(event, {
			monthlyProductId: effective.monthly_product_id,
			yearlyProductId: effective.yearly_product_id,
			promoProductId: effective.promo_product_id,
		});
		await this.polarRepository.recordProcessedEvent(params.webhookId, event.type);
	}

	private async processEvent(event: PolarWebhookEvent, products: PolarProductIds): Promise<void> {
		const data = event.data ?? {};
		if (event.type.startsWith('order.')) {
			if (event.type === 'order.paid') {
				await this.handlePaidOrder(data, products.promoProductId);
			} else {
				Logger.info(
					{subscriptionId: readString(data.subscription_id), orderId: readString(data.id)},
					`Polar order event recorded: ${event.type}`,
				);
			}
			return;
		}
		if (!event.type.startsWith('subscription.')) {
			Logger.info({type: event.type}, 'Polar webhook event ignored');
			return;
		}

		const billingCycle = this.subscriptionBillingCycle(data, products);
		if (!billingCycle) {
			Logger.info(
				{type: event.type, productId: readString(data.product_id)},
				'Polar subscription event ignored: product is not a configured premium product',
			);
			return;
		}

		const subscriptionId = readString(data.id);
		const resolved = await this.resolveLinkedUser(data, subscriptionId);
		if (!resolved) {
			Logger.info(
				{type: event.type, subscriptionId, customerId: extractCustomerId(data)},
				'Polar webhook event could not be linked to a user',
			);
			return;
		}
		const {userId} = resolved;

		const patch = this.subscriptionPatch(data);
		const periodEnd = readDate(data.current_period_end);
		const periodStart = readDate(data.current_period_start);
		const status = readString(data.status);
		const willCancel = data.cancel_at_period_end === true;

		switch (event.type) {
			case 'subscription.created': {
				// A created subscription has not necessarily been paid for
				// yet; it only turns into premium if it is already active.
				await this.polarRepository.upsertLink(userId, patch);
				if (status === 'active' && periodEnd) {
					await this.premiumService.grantFromSubscriptionPeriod(
						userId,
						periodEnd,
						periodStart,
						willCancel,
						billingCycle,
					);
				}
				break;
			}
			case 'subscription.active': {
				await this.polarRepository.upsertLink(userId, {...patch, status: status ?? 'active'});
				if (periodEnd) {
					await this.premiumService.grantFromSubscriptionPeriod(
						userId,
						periodEnd,
						periodStart,
						willCancel,
						billingCycle,
					);
				} else {
					Logger.warn({userId, type: event.type}, 'Polar subscription event had no current_period_end to grant from');
				}
				break;
			}
			case 'subscription.cycled': {
				// Renewal: a new billing period started, so premium extends
				// to the new period end while the subscription is active.
				await this.polarRepository.upsertLink(userId, patch);
				if (status === 'active' && periodEnd) {
					await this.premiumService.grantFromSubscriptionPeriod(
						userId,
						periodEnd,
						periodStart,
						willCancel,
						billingCycle,
					);
				}
				break;
			}
			case 'subscription.updated': {
				await this.polarRepository.upsertLink(userId, patch);
				if (typeof data.cancel_at_period_end === 'boolean') {
					await this.premiumService.setWillCancel(userId, data.cancel_at_period_end);
				}
				if (status === 'past_due') {
					const graceEndsAt = new Date(Date.now() + getPremiumPaymentRecoveryGraceMs(billingCycle));
					await this.premiumService.startGracePeriod(userId, graceEndsAt);
				}
				break;
			}
			case 'subscription.canceled': {
				if (willCancel && periodEnd && periodEnd.getTime() > Date.now()) {
					await this.polarRepository.upsertLink(userId, {...patch, cancel_at_period_end: true});
					await this.premiumService.setWillCancel(userId, true);
				} else {
					await this.polarRepository.upsertLink(userId, {...patch, status: status ?? 'canceled'});
					await this.premiumService.revokePremium(userId);
				}
				break;
			}
			case 'subscription.revoked': {
				await this.polarRepository.upsertLink(userId, {...patch, status: status ?? 'canceled'});
				await this.premiumService.revokePremium(userId);
				break;
			}
			case 'subscription.paused': {
				// Polar stops billing and revokes benefits when a pause takes
				// effect, so premium ends with it; a later resume re-grants.
				await this.polarRepository.upsertLink(userId, {...patch, status: status ?? 'paused'});
				await this.premiumService.revokePremium(userId);
				break;
			}
			case 'subscription.resumed': {
				await this.polarRepository.upsertLink(userId, patch);
				if (status === 'active' && periodEnd) {
					await this.premiumService.grantFromSubscriptionPeriod(
						userId,
						periodEnd,
						periodStart,
						willCancel,
						billingCycle,
					);
				}
				break;
			}
			case 'subscription.uncanceled': {
				await this.polarRepository.upsertLink(userId, {...patch, cancel_at_period_end: false});
				await this.premiumService.setWillCancel(userId, false);
				break;
			}
			default: {
				Logger.info({type: event.type, userId}, 'Polar subscription event recorded without premium action');
				await this.polarRepository.upsertLink(userId, patch);
				break;
			}
		}
	}

	/**
	 * Maps a subscription payload to the billing cycle of the configured
	 * product it belongs to. Returns null for any other product: events for
	 * products that are not a configured premium plan never touch premium.
	 */
	private subscriptionBillingCycle(
		data: Record<string, unknown>,
		products: PolarProductIds,
	): 'monthly' | 'yearly' | null {
		const productId = readString(data.product_id);
		if (!productId) {
			return null;
		}
		if (products.monthlyProductId && productId === products.monthlyProductId) {
			return 'monthly';
		}
		if (products.yearlyProductId && productId === products.yearlyProductId) {
			return 'yearly';
		}
		return null;
	}

	/**
	 * Resolves the Larixy user a Polar payload belongs to, in the house
	 * order: checkout metadata, the customer's external id, the link stored
	 * for the subscription, then the link stored for the customer.
	 */
	private async resolveLinkedUser(
		data: Record<string, unknown>,
		subscriptionId: string | null,
	): Promise<{userId: UserID; link: PolarSubscriptionRow | null} | null> {
		const customerId = extractCustomerId(data);
		let link: PolarSubscriptionRow | null = null;
		let userId: UserID | null = extractMetadataUserId(data) ?? extractExternalCustomerId(data);
		if (!userId && subscriptionId) {
			link = await this.polarRepository.findLinkBySubscriptionId(subscriptionId);
			userId = link?.user_id ?? null;
		}
		if (!userId && customerId) {
			link = await this.polarRepository.findLinkByCustomerId(customerId);
			userId = link?.user_id ?? null;
		}
		if (!userId) {
			return null;
		}
		if (!link) {
			link = await this.polarRepository.findLinkByUser(userId);
		}
		return {userId, link};
	}

	/**
	 * Handles a paid order. Only the configured promo product acts: it is a
	 * one-time purchase, so it grants a fixed term of premium from the
	 * payment. Paid orders for the subscription products are recorded only;
	 * their premium flows through the subscription events.
	 */
	private async handlePaidOrder(data: Record<string, unknown>, promoProductId: string | null): Promise<void> {
		const orderId = readString(data.id);
		const productId = readString(data.product_id);
		if (!promoProductId || productId !== promoProductId) {
			Logger.info(
				{subscriptionId: readString(data.subscription_id), orderId},
				'Polar order event recorded: order.paid',
			);
			return;
		}
		const resolved = await this.resolveLinkedUser(data, readString(data.subscription_id));
		if (!resolved) {
			Logger.info(
				{type: 'order.paid', orderId, customerId: extractCustomerId(data)},
				'Polar webhook event could not be linked to a user',
			);
			return;
		}
		const customerId = extractCustomerId(data);
		if (customerId) {
			await this.polarRepository.upsertLink(resolved.userId, {polar_customer_id: customerId});
		}
		const termEnd = addMonths(new Date(), POLAR_PROMO_TERM_MONTHS);
		await this.premiumService.grantFixedTerm(resolved.userId, termEnd);
		Logger.info({userId: resolved.userId, orderId, termEnd}, 'Polar promo order granted fixed-term premium');
	}

	private subscriptionPatch(data: Record<string, unknown>): Partial<Omit<PolarSubscriptionRow, 'user_id'>> {
		const patch: Partial<Omit<PolarSubscriptionRow, 'user_id'>> = {};
		const customerId = extractCustomerId(data);
		if (customerId) {
			patch.polar_customer_id = customerId;
		}
		const subscriptionId = readString(data.id);
		if (subscriptionId) {
			patch.polar_subscription_id = subscriptionId;
		}
		const status = readString(data.status);
		if (status) {
			patch.status = status;
		}
		if (typeof data.cancel_at_period_end === 'boolean') {
			patch.cancel_at_period_end = data.cancel_at_period_end;
		}
		const currentPeriodEnd = readDate(data.current_period_end);
		if (currentPeriodEnd) {
			patch.current_period_end = currentPeriodEnd;
		}
		return patch;
	}

	private async requireAvailableConfig(): Promise<ResolvedPolarConfig> {
		const effective = await this.instanceConfigRepository.getEffectivePolarConfig();
		if (
			!effective.available ||
			!effective.access_token ||
			!effective.webhook_secret ||
			(!effective.monthly_product_id && !effective.yearly_product_id)
		) {
			throw new PolarNotAvailableError();
		}
		return {
			accessToken: effective.access_token,
			webhookSecret: effective.webhook_secret,
			monthlyProductId: effective.monthly_product_id,
			yearlyProductId: effective.yearly_product_id,
			promoProductId: effective.promo_product_id,
			testMode: effective.test_mode,
		};
	}
}
