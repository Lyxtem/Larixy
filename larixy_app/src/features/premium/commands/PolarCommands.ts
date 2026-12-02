// SPDX-License-Identifier: AGPL-3.0-or-later

import {Endpoints} from '@app/features/app/constants/Endpoints';
import {http} from '@app/features/platform/transport/RestTransport';
import {Logger} from '@app/features/platform/utils/AppLogger';
import type {PolarGiftDuration, UrlResponse} from '@larixy/schema/src/domains/premium/PremiumSchemas';

const logger = new Logger('PolarPremium');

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
