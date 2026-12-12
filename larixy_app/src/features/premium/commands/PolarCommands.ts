// SPDX-License-Identifier: AGPL-3.0-or-later

import {Endpoints} from '@app/features/app/constants/Endpoints';
import {http} from '@app/features/platform/transport/RestTransport';
import {Logger} from '@app/features/platform/utils/AppLogger';
import type {
	CreatePolarCheckoutRequest,
	CreatorCodeSummaryResponse,
	CreatorCodeValidationResponse,
	CreatorPayoutMethodResponse,
	CreatorPurchasesResponse,
	PolarGiftDuration,
	SavedCreatorCodeResponse,
	UrlResponse,
} from '@larixy/schema/src/domains/premium/PremiumSchemas';

const logger = new Logger('PolarPremium');

export type PolarBillingCycle = NonNullable<CreatePolarCheckoutRequest['billing_cycle']>;

/**
 * Creates a Polar checkout session for a premium subscription and returns
 * its URL. The billing cycle selects the plan: the API checks out the
 * configured Polar product for that cycle and rejects the call when that
 * product is not configured on the instance.
 */
export async function createPolarCheckoutSession(
	billingCycle: PolarBillingCycle,
	creatorCode?: string,
): Promise<string> {
	try {
		const response = await http.post<UrlResponse>(Endpoints.POLAR_CHECKOUT, {
			body: {billing_cycle: billingCycle, ...(creatorCode ? {creator_code: creatorCode} : {})},
		});
		logger.debug('Polar checkout session created', {billingCycle});
		return response.body.url;
	} catch (error) {
		logger.error('Polar checkout session creation failed', error);
		throw error;
	}
}

/**
 * Creates a Polar checkout session for the one-time launch promo and
 * returns its URL. The session is bound to the current account, so the
 * paid order grants the promo term to that account through the Polar
 * webhook.
 */
export async function createPolarPromoCheckoutSession(): Promise<string> {
	try {
		const response = await http.post<UrlResponse>(Endpoints.POLAR_CHECKOUT, {
			body: {plan: 'promo'},
		});
		logger.debug('Polar promo checkout session created');
		return response.body.url;
	} catch (error) {
		logger.error('Polar promo checkout session creation failed', error);
		throw error;
	}
}

/**
 * Creates a Polar checkout session for a premium gift and returns its URL.
 * The duration selects the gift length: the API checks out the configured
 * gift product for that duration and rejects the call when that product is
 * not configured on the instance. The paid order mints a gift code for the
 * buyer through the Polar webhook.
 */
export async function createPolarGiftCheckoutSession(duration: PolarGiftDuration): Promise<string> {
	try {
		const response = await http.post<UrlResponse>(Endpoints.POLAR_GIFT_CHECKOUT, {
			body: {duration},
		});
		logger.debug('Polar gift checkout session created', {duration});
		return response.body.url;
	} catch (error) {
		logger.error('Polar gift checkout session creation failed', error);
		throw error;
	}
}

/**
 * Cancels the current user's Polar subscription at the end of the current
 * billing period. The API rejects the call when the user has no Polar
 * subscription linked to their account.
 */
export async function cancelPolarSubscription(): Promise<void> {
	try {
		await http.post(Endpoints.POLAR_CANCEL_SUBSCRIPTION);
		logger.debug('Polar subscription set to cancel at period end');
	} catch (error) {
		logger.error('Failed to cancel Polar subscription at period end', error);
		throw error;
	}
}

/**
 * Creates a Polar customer portal session for the current user and returns
 * its URL. The API rejects the call when the user has no Polar customer
 * linked to their account.
 */
export async function createPolarCustomerPortalSession(): Promise<string> {
	try {
		const response = await http.post<UrlResponse>(Endpoints.POLAR_CUSTOMER_PORTAL);
		logger.debug('Polar customer portal session created');
		return response.body.url;
	} catch (error) {
		logger.error('Polar customer portal session creation failed', error);
		throw error;
	}
}

/** Creator-code summary for the current account, or null when it has no code. */
export async function fetchCreatorCodeSummary(): Promise<CreatorCodeSummaryResponse | null> {
	const response = await http.get<CreatorCodeSummaryResponse | null>(Endpoints.CREATOR_CODE);
	return response.body;
}

/** Whether a typed creator code can attribute this account's purchase. */
/** One page of attributed purchases for the creator log, newest first. */
export async function fetchCreatorPurchases(page: number, limit = 10): Promise<CreatorPurchasesResponse> {
	const response = await http.get<CreatorPurchasesResponse>(
		`${Endpoints.CREATOR_CODE_PURCHASES}?page=${page}&limit=${limit}`,
	);
	return response.body;
}

export async function validateCreatorCode(code: string): Promise<CreatorCodeValidationResponse> {
	const response = await http.post<CreatorCodeValidationResponse>(Endpoints.CREATOR_CODE_VALIDATE, {
		body: {code},
	});
	return response.body;
}

/** Creator code saved on the account for the next purchase, or null. */
export async function fetchSavedCreatorCode(): Promise<string | null> {
	const response = await http.get<SavedCreatorCodeResponse>(Endpoints.CREATOR_CODE_SAVED);
	return response.body.code;
}

/** Remembers a creator code on the account; null clears it. */
export async function saveCreatorCode(code: string | null): Promise<void> {
	await http.put<SavedCreatorCodeResponse>(Endpoints.CREATOR_CODE_SAVED, {body: {code}});
}

/** Saves the PayPal email manual creator payouts should be sent to. */
export async function saveCreatorPayoutMethod(paypalEmail: string): Promise<CreatorPayoutMethodResponse> {
	const response = await http.put<CreatorPayoutMethodResponse>(Endpoints.CREATOR_CODE_PAYOUT_METHOD, {
		body: {method: 'paypal', paypal_email: paypalEmail},
	});
	return response.body;
}
