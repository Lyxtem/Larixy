// SPDX-License-Identifier: AGPL-3.0-or-later

import {Endpoints} from '@app/features/app/constants/Endpoints';
import {http} from '@app/features/platform/transport/RestTransport';
import {Logger} from '@app/features/platform/utils/AppLogger';
import type {SupporterStateResponse, UrlResponse} from '@larixy/schema/src/domains/premium/PremiumSchemas';

const logger = new Logger('Supporter');

export type {SupporterStateResponse};

/**
 * Current Supporter totals and limits for the signed-in account.
 * Amounts are USD cents before tax; `max_payment_cents` is what is left
 * to reach the US$250 Visionary cap (null when buying for yourself is
 * not possible) and `gift_max_cents` caps a single gift payment.
 */
export async function fetchSupporterState(): Promise<SupporterStateResponse> {
	const response = await http.get<SupporterStateResponse>(Endpoints.SUPPORTER_STATE);
	return response.body;
}

/**
 * Creates a Polar checkout session for a Supporter payment of the chosen
 * amount and returns its URL. The API validates the amount against the
 * remaining cap (or the gift cap when `gift` is true) and rejects the
 * call when Supporter is not configured on the instance. A paid own
 * payment credits Premium days (6 per US$1 before tax) and counts toward
 * the Operator/Visionary totals; a paid gift mints a gift code instead.
 */
export async function createSupporterCheckoutSession(
	amountCents: number,
	gift: boolean,
	comment?: string,
): Promise<string> {
	try {
		const response = await http.post<UrlResponse>(Endpoints.SUPPORTER_POLAR_CHECKOUT, {
			body: {amount_cents: amountCents, gift, ...(comment ? {comment} : {})},
		});
		logger.debug('Supporter checkout session created', {amountCents, gift});
		return response.body.url;
	} catch (error) {
		logger.error('Supporter checkout session creation failed', error);
		throw error;
	}
}
