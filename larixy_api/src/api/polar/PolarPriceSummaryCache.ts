// SPDX-License-Identifier: AGPL-3.0-or-later

import {Logger} from '@app/api/Logger';
import type {PolarClient, PolarProductResponse} from '@app/api/polar/PolarClient';
import type {PremiumPolarPrice} from '@larixy/schema/src/domains/premium/PremiumSchemas';
import type {ICacheService} from '@pkgs/cache/src/ICacheService';
import {seconds} from 'itty-time';

const PRICE_CACHE_TTL_SECONDS = seconds('1 hour');
const PRICE_CACHE_PRODUCE_TIMEOUT_MS = 15_000;

/**
 * The display price of a Polar product: its fixed price entry. Products
 * sold by this integration always carry exactly one fixed price; the
 * first entry is the fallback when Polar omits the amount type.
 */
export function extractPolarProductPrice(product: PolarProductResponse): PremiumPolarPrice | null {
	const prices = product.prices ?? [];
	const fixed = prices.find((price) => price.amount_type === 'fixed') ?? prices[0];
	if (!fixed || typeof fixed.price_amount !== 'number' || !fixed.price_currency) {
		return null;
	}
	return {amount_minor: fixed.price_amount, currency: fixed.price_currency.toLowerCase()};
}

/**
 * Best-effort price lookup for display surfaces (the premium state). A
 * Polar outage must never break the state response, so every failure —
 * unreachable API, error status, timeout — resolves to null and the
 * client falls back to showing no price. Resolved prices are cached;
 * failures are not, so the next state load retries.
 */
export async function getCachedPolarPriceSummary({
	client,
	cacheService,
	productId,
}: {
	client: PolarClient;
	cacheService: ICacheService | null;
	productId: string | null;
}): Promise<PremiumPolarPrice | null> {
	if (!productId) {
		return null;
	}
	try {
		if (!cacheService) {
			return extractPolarProductPrice(await client.getProduct(productId));
		}
		return await cacheService.getOrSet<PremiumPolarPrice | null>(
			`polar_price_summary:${client.baseUrl}:${productId}`,
			async () => extractPolarProductPrice(await client.getProduct(productId)),
			PRICE_CACHE_TTL_SECONDS,
			PRICE_CACHE_PRODUCE_TIMEOUT_MS,
		);
	} catch (error: unknown) {
		Logger.warn({error, productId}, 'Failed to retrieve Polar price summary');
		return null;
	}
}
