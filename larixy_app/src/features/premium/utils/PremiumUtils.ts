// SPDX-License-Identifier: AGPL-3.0-or-later

import {APP_STORE_NAME, GOOGLE_PLAY_NAME} from '@app/features/app/config/I18nDisplayConstants';
import {DEFAULT_PREMIUM_PRODUCT_NAME, PRODUCT_NAME} from '@app/features/app/config/ProductConstants';
import RuntimeConfig from '@app/features/app/state/RuntimeConfig';
import DeveloperOptions from '@app/features/devtools/state/DeveloperOptions';
import type {
	PremiumPolarState,
	PremiumStateResponse,
	PriceIdsResponse,
} from '@larixy/schema/src/domains/premium/PremiumSchemas';
import type {PremiumStoreSubscriptionState} from '@larixy/schema/src/domains/premium/StoreBillingSchemas';

export function getPremiumProductName(): string {
	return (
		RuntimeConfig.getSnapshotOrNull()?.appPublic.branding.premium_product_name?.trim() || DEFAULT_PREMIUM_PRODUCT_NAME
	);
}

export function getPremiumProductFullName(): string {
	const productName = RuntimeConfig.getSnapshotOrNull()?.appPublic.branding.product_name?.trim() || PRODUCT_NAME;
	return `${productName} ${getPremiumProductName()}`;
}

export function shouldShowPremiumFeatures(): boolean {
	if (DeveloperOptions.selfHostedModeOverride) {
		return false;
	}
	return !RuntimeConfig.isSelfHosted() || RuntimeConfig.premiumEnabled;
}

export function shouldShowLarixyPremiumIcon(): boolean {
	if (DeveloperOptions.selfHostedModeOverride) {
		return false;
	}
	return !RuntimeConfig.isSelfHosted();
}

export function arePremiumPurchasesAvailable(purchaseDisabled = false): boolean {
	if (!shouldShowPremiumFeatures()) {
		return false;
	}
	if (!RuntimeConfig.isSelfHosted()) {
		return true;
	}
	return RuntimeConfig.stripeEnabled && !purchaseDisabled;
}

export function canServiceStripeSubscriptions(): boolean {
	if (!shouldShowPremiumFeatures()) {
		return false;
	}
	return !RuntimeConfig.isSelfHosted() || RuntimeConfig.stripeServiceable;
}

export function arePolarGiftPurchasesAvailable(
	polar: PremiumPolarState | null | undefined,
	purchaseDisabled = false,
): boolean {
	if (!shouldShowPremiumFeatures() || purchaseDisabled) {
		return false;
	}
	return polar?.available === true && (polar.gift_1_month || polar.gift_1_year);
}

export function isPolarPlanAvailable(
	polar: PremiumPolarState | null | undefined,
	cycle: 'monthly' | 'yearly',
): boolean {
	return polar?.available === true && polar[cycle];
}

export function arePolarPurchasesAvailable(
	polar: PremiumPolarState | null | undefined,
	purchaseDisabled = false,
): boolean {
	if (!shouldShowPremiumFeatures() || purchaseDisabled) {
		return false;
	}
	return polar?.available === true && (polar.monthly || polar.yearly);
}

export function isPolarPromoAvailable(polar: PremiumPolarState | null | undefined): boolean {
	return polar?.available === true && polar.promo;
}

/** Length of premium the launch promo grants, in calendar months. */
export const POLAR_PROMO_TERM_MONTHS = 3;

/**
 * Who the launch promo banner is for: accounts the fixed promo term
 * would actually extend — no premium at all, or a fixed term that ends
 * sooner than the promo term would. Recurring subscribers (any
 * provider) and lifetime members gain nothing from it and never see it.
 */
export function shouldShowPolarPromoOffer({
	polar,
	isVisionary,
	hasRecurringSubscription,
	premiumUntil,
	now = new Date(),
}: {
	polar: PremiumPolarState | null | undefined;
	isVisionary: boolean;
	hasRecurringSubscription: boolean;
	premiumUntil: Date | null;
	now?: Date;
}): boolean {
	if (!isPolarPromoAvailable(polar) || isVisionary || hasRecurringSubscription) {
		return false;
	}
	if (premiumUntil === null) {
		return true;
	}
	const promoTermEnd = new Date(now);
	promoTermEnd.setMonth(promoTermEnd.getMonth() + POLAR_PROMO_TERM_MONTHS);
	return premiumUntil.getTime() < promoTermEnd.getTime();
}

export function areGiftPurchasesAvailable(
	priceIds: PriceIdsResponse | null | undefined,
	purchaseDisabled = false,
	polar?: PremiumPolarState | null,
): boolean {
	if (arePolarGiftPurchasesAvailable(polar, purchaseDisabled)) {
		return true;
	}
	if (!arePremiumPurchasesAvailable(purchaseDisabled)) {
		return false;
	}
	if (!RuntimeConfig.isSelfHosted()) {
		return true;
	}
	return priceIds?.gift_1_month != null || priceIds?.gift_1_year != null;
}

export function getStoreOwnedSubscription(
	premiumState: PremiumStateResponse | null | undefined,
): PremiumStoreSubscriptionState | null {
	const store = premiumState?.store ?? null;
	return store && premiumState?.subscription_provider === store.provider ? store : null;
}

export function getStoreName(provider: PremiumStoreSubscriptionState['provider']): string {
	return provider === 'app_store' ? APP_STORE_NAME : GOOGLE_PLAY_NAME;
}
