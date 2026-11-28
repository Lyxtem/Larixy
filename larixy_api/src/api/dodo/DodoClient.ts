// SPDX-License-Identifier: AGPL-3.0-or-later

import {DodoError} from '@larixy/errors/src/domains/payment/DodoError';

/**
 * Minimal Dodo Payments API client over plain fetch, matching the codebase
 * style for outbound HTTP. Hosts verified against the Dodo API reference:
 * test mode keys (`dodo_test_…`) go to test.dodopayments.com and live keys
 * (`dodo_live_…`) go to live.dodopayments.com.
 */

const DODO_TEST_BASE_URL = 'https://test.dodopayments.com';
const DODO_LIVE_BASE_URL = 'https://live.dodopayments.com';

export interface DodoSubscriptionResponse {
	subscription_id: string;
	customer_id?: string;
	customer?: {
		customer_id: string;
		email?: string;
		name?: string;
	};
	status: string;
	cancel_at_next_billing_date?: boolean;
	next_billing_date?: string | null;
	previous_billing_date?: string | null;
	cancelled_at?: string | null;
	metadata?: Record<string, string>;
	[key: string]: unknown;
}

export interface DodoCheckoutSessionResponse {
	session_id: string;
	checkout_url: string;
	[key: string]: unknown;
}

export interface DodoCustomerPortalSessionResponse {
	link: string;
	[key: string]: unknown;
}

export type DodoCheckoutCustomer = {customer_id: string} | {email: string; name: string};

export class DodoClient {
	constructor(
		private readonly apiKey: string,
		private readonly testMode: boolean,
	) {}

	get baseUrl(): string {
		return this.testMode ? DODO_TEST_BASE_URL : DODO_LIVE_BASE_URL;
	}

	async createCheckoutSession(params: {
		productId: string;
		customer: DodoCheckoutCustomer;
		metadata: Record<string, string>;
		returnUrl: string;
	}): Promise<DodoCheckoutSessionResponse> {
		return this.request<DodoCheckoutSessionResponse>('POST', '/checkouts', {
			product_cart: [{product_id: params.productId, quantity: 1}],
			customer: params.customer,
			metadata: params.metadata,
			return_url: params.returnUrl,
		});
	}

	async getSubscription(subscriptionId: string): Promise<DodoSubscriptionResponse> {
		return this.request<DodoSubscriptionResponse>('GET', `/subscriptions/${encodeURIComponent(subscriptionId)}`);
	}

	async updateSubscription(
		subscriptionId: string,
		patch: {cancel_at_next_billing_date?: boolean; status?: 'cancelled'},
	): Promise<DodoSubscriptionResponse> {
		return this.request<DodoSubscriptionResponse>(
			'PATCH',
			`/subscriptions/${encodeURIComponent(subscriptionId)}`,
			patch,
		);
	}

	async createCustomerPortalSession(
		customerId: string,
		returnUrl?: string,
	): Promise<DodoCustomerPortalSessionResponse> {
		return this.request<DodoCustomerPortalSessionResponse>(
			'POST',
			`/customers/${encodeURIComponent(customerId)}/customer-portal/session`,
			returnUrl ? {return_url: returnUrl} : {},
		);
	}

	private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
		let response: Response;
		try {
			response = await fetch(`${this.baseUrl}${path}`, {
				method,
				headers: {
					Authorization: `Bearer ${this.apiKey}`,
					'Content-Type': 'application/json',
				},
				body: body === undefined ? undefined : JSON.stringify(body),
			});
		} catch (error) {
			throw new DodoError(`Dodo API ${method} ${path} could not be reached: ${String(error)}`);
		}
		if (!response.ok) {
			const detail = (await response.text().catch(() => '')).slice(0, 500);
			throw new DodoError(`Dodo API ${method} ${path} failed with status ${response.status}: ${detail}`);
		}
		return (await response.json()) as T;
	}
}
