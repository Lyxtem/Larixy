// SPDX-License-Identifier: AGPL-3.0-or-later

import {PolarError} from '@larixy/errors/src/domains/payment/PolarError';

/**
 * Minimal Polar API client over plain fetch, matching the codebase style
 * for outbound HTTP. Hosts verified against the Polar API reference:
 * production is api.polar.sh and the sandbox environment lives on its own
 * host, sandbox-api.polar.sh, with its own organizations and tokens.
 * Authentication is the organization access token as a Bearer token.
 */

const POLAR_SANDBOX_BASE_URL = 'https://sandbox-api.polar.sh';
const POLAR_PRODUCTION_BASE_URL = 'https://api.polar.sh';

export interface PolarSubscriptionResponse {
	id: string;
	customer_id?: string;
	customer?: {
		id: string;
		external_id?: string | null;
		email?: string;
		name?: string | null;
	};
	product_id?: string;
	status: string;
	current_period_start?: string | null;
	current_period_end?: string | null;
	cancel_at_period_end?: boolean;
	canceled_at?: string | null;
	ended_at?: string | null;
	metadata?: Record<string, string>;
	[key: string]: unknown;
}

export interface PolarCheckoutSessionResponse {
	id: string;
	url: string;
	/** open, expired, confirmed, succeeded or failed. */
	status?: string;
	expires_at?: string;
	[key: string]: unknown;
}

export interface PolarCustomerSessionResponse {
	id: string;
	customer_portal_url: string;
	[key: string]: unknown;
}

interface PolarProductPriceResponse {
	amount_type?: string;
	price_amount?: number | null;
	price_currency?: string | null;
	[key: string]: unknown;
}

export interface PolarProductResponse {
	id: string;
	prices?: Array<PolarProductPriceResponse>;
	[key: string]: unknown;
}

/**
 * Product reads sit on read paths that must stay responsive (the premium
 * state endpoint), so they get a hard timeout instead of hanging on a
 * slow Polar API.
 */
const POLAR_PRODUCT_REQUEST_TIMEOUT_MS = 10_000;

export class PolarClient {
	constructor(
		private readonly accessToken: string,
		private readonly testMode: boolean,
	) {}

	get baseUrl(): string {
		return this.testMode ? POLAR_SANDBOX_BASE_URL : POLAR_PRODUCTION_BASE_URL;
	}

	async createCheckoutSession(params: {
		productId: string;
		customerId?: string;
		externalCustomerId: string;
		customerEmail?: string;
		customerName?: string;
		metadata: Record<string, string>;
		successUrl: string;
		discountId?: string;
		/** Ad-hoc fixed price for this session only (multi-boost totals). */
		adHocPrice?: {amountMinor: number; currency: string};
	}): Promise<PolarCheckoutSessionResponse> {
		return this.request<PolarCheckoutSessionResponse>('POST', '/v1/checkouts/', {
			products: [params.productId],
			...(params.customerId ? {customer_id: params.customerId} : {external_customer_id: params.externalCustomerId}),
			...(params.customerEmail ? {customer_email: params.customerEmail} : {}),
			...(params.customerName ? {customer_name: params.customerName} : {}),
			metadata: params.metadata,
			success_url: params.successUrl,
			// A preset discount is applied automatically; locking code entry
			// keeps the buyer from replacing it and hides the empty field.
			...(params.discountId ? {discount_id: params.discountId, allow_discount_codes: false} : {}),
			...(params.adHocPrice
				? {
						prices: {
							[params.productId]: [
								{
									amount_type: 'fixed',
									price_amount: params.adHocPrice.amountMinor,
									price_currency: params.adHocPrice.currency,
								},
							],
						},
					}
				: {}),
		});
	}

	/** Reads one checkout session: status, payable URL and expiry. */
	async getCheckoutSession(checkoutId: string): Promise<PolarCheckoutSessionResponse> {
		return this.request<PolarCheckoutSessionResponse>('GET', `/v1/checkouts/${encodeURIComponent(checkoutId)}`);
	}

	/**
	 * Updates an open checkout session in place: new ad-hoc fixed price
	 * and metadata on the same session, so the previously shared URL
	 * stays the only payable one instead of a second session existing
	 * alongside it.
	 */
	async updateCheckoutSession(
		checkoutId: string,
		params: {productId: string; amountMinor: number; currency: string; metadata: Record<string, string>},
	): Promise<PolarCheckoutSessionResponse> {
		return this.request<PolarCheckoutSessionResponse>('PATCH', `/v1/checkouts/${encodeURIComponent(checkoutId)}`, {
			prices: {
				[params.productId]: [
					{
						amount_type: 'fixed',
						price_amount: params.amountMinor,
						price_currency: params.currency,
					},
				],
			},
			metadata: params.metadata,
		});
	}

	/**
	 * Creates a percentage discount applied once (first invoice only),
	 * with no customer-facing code: it can only be attached through the
	 * API. Used for the creator-code first-purchase discount.
	 */
	async createPercentageDiscountOnce(params: {
		name: string;
		basisPoints: number;
		productIds: Array<string>;
	}): Promise<{id: string}> {
		return this.request<{id: string}>('POST', '/v1/discounts/', {
			name: params.name,
			type: 'percentage',
			basis_points: params.basisPoints,
			duration: 'once',
			max_redemptions_per_customer: 1,
			products: params.productIds,
		});
	}

	/**
	 * Widens an existing discount to a new product set. Creator discounts
	 * created before gift checkout carried the code only covered the
	 * subscription products; this brings them up to date in place.
	 */
	async updateDiscountProducts(discountId: string, productIds: Array<string>): Promise<{id: string}> {
		return this.request<{id: string}>('PATCH', `/v1/discounts/${encodeURIComponent(discountId)}`, {
			products: productIds,
		});
	}

	/** Refunds an order in full; used when a paid supporter order can no longer deliver its product. */
	async refundOrder(orderId: string): Promise<{id: string}> {
		return this.request<{id: string}>('POST', '/v1/refunds/', {order_id: orderId});
	}

	async getSubscription(subscriptionId: string): Promise<PolarSubscriptionResponse> {
		return this.request<PolarSubscriptionResponse>('GET', `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`);
	}

	async getProduct(productId: string): Promise<PolarProductResponse> {
		return this.request<PolarProductResponse>(
			'GET',
			`/v1/products/${encodeURIComponent(productId)}`,
			undefined,
			POLAR_PRODUCT_REQUEST_TIMEOUT_MS,
		);
	}

	async updateSubscription(
		subscriptionId: string,
		patch: {cancel_at_period_end?: boolean},
	): Promise<PolarSubscriptionResponse> {
		return this.request<PolarSubscriptionResponse>(
			'PATCH',
			`/v1/subscriptions/${encodeURIComponent(subscriptionId)}`,
			patch,
		);
	}

	async createCustomerSession(customerId: string, returnUrl?: string): Promise<PolarCustomerSessionResponse> {
		return this.request<PolarCustomerSessionResponse>('POST', '/v1/customer-sessions/', {
			customer_id: customerId,
			...(returnUrl ? {return_url: returnUrl} : {}),
		});
	}

	private async request<T>(method: string, path: string, body?: unknown, timeoutMs?: number): Promise<T> {
		let response: Response;
		try {
			response = await fetch(`${this.baseUrl}${path}`, {
				method,
				headers: {
					Authorization: `Bearer ${this.accessToken}`,
					'Content-Type': 'application/json',
				},
				body: body === undefined ? undefined : JSON.stringify(body),
				signal: timeoutMs != null ? AbortSignal.timeout(timeoutMs) : undefined,
			});
		} catch (error) {
			throw new PolarError(`Polar API ${method} ${path} could not be reached: ${String(error)}`);
		}
		if (!response.ok) {
			const detail = (await response.text().catch(() => '')).slice(0, 500);
			throw new PolarError(`Polar API ${method} ${path} failed with status ${response.status}: ${detail}`);
		}
		return (await response.json()) as T;
	}
}
