// SPDX-License-Identifier: AGPL-3.0-or-later

import DeveloperOptions from '@app/features/devtools/state/DeveloperOptions';
import type {CurrentSubscriptionPrice, PriceIds} from '@app/features/premium/commands/PremiumCommands';
import * as LocaleUtils from '@app/features/user/utils/LocaleUtils';
import {formatMinorUnitPrice} from '@larixy/number_utils/src/PriceFormatting';
import type {PremiumStateResponse} from '@larixy/schema/src/domains/premium/PremiumSchemas';
import {useMemo} from 'react';

const PRICE_PLACEHOLDER = '...';
const formatPriceLabel = (
	amountMinor: number | null | undefined,
	currency: string | null | undefined,
	locale: string,
	countryCode: string | null | undefined,
): string => {
	const formatted = formatMinorUnitPrice(amountMinor, currency, locale, countryCode);
	return formatted == null ? PRICE_PLACEHOLDER : formatted;
};
const formatOptionalPriceLabel = (
	amountMinor: number | null | undefined,
	currency: string | null | undefined,
	locale: string,
	countryCode: string | null | undefined,
): string | null => formatMinorUnitPrice(amountMinor, currency, locale, countryCode);
const hasDeveloperPremiumStateOverride = (): boolean =>
	DeveloperOptions.premiumScenarioOverride !== null ||
	DeveloperOptions.premiumTypeOverride !== null ||
	DeveloperOptions.premiumUntilOverride !== null ||
	DeveloperOptions.premiumBillingCycleOverride !== null ||
	DeveloperOptions.premiumWillCancelOverride !== null ||
	DeveloperOptions.hasEverPurchasedOverride !== null;

export interface PremiumData {
	priceIds: PriceIds | null;
	monthlyPrice: string;
	yearlyPrice: string;
	polarMonthlyPrice: string | null;
	polarYearlyPrice: string | null;
	polarPromoPrice: string | null;
	giftMonthlyPrice: string;
	giftYearlyPrice: string;
	polarGiftMonthlyPrice: string | null;
	polarGiftYearlyPrice: string | null;
	currentSubscriptionPrice: CurrentSubscriptionPrice | null;
	currentSubscriptionPriceLabel: string | null;
	currentSubscriptionListPriceLabel: string | null;
	isCurrentSubscriptionGrandfathered: boolean;
}

export const usePremiumData = ({
	premiumState = null,
}: {
	premiumState?: PremiumStateResponse | null;
} = {}): PremiumData => {
	const locale = LocaleUtils.getCurrentLocale();
	const priceIds = premiumState?.pricing.localized ?? null;
	const countryCode = premiumState?.pricing.country_code ?? null;
	const monthlyPrice = useMemo(() => {
		return formatPriceLabel(priceIds?.monthly_amount_minor, priceIds?.currency, locale, countryCode);
	}, [countryCode, locale, priceIds?.currency, priceIds?.monthly_amount_minor]);
	const yearlyPrice = useMemo(() => {
		return formatPriceLabel(priceIds?.yearly_amount_minor, priceIds?.currency, locale, countryCode);
	}, [countryCode, locale, priceIds?.currency, priceIds?.yearly_amount_minor]);
	const polarMonthlyPrice = useMemo(() => {
		return formatOptionalPriceLabel(
			premiumState?.polar?.monthly_price?.amount_minor,
			premiumState?.polar?.monthly_price?.currency,
			locale,
			countryCode,
		);
	}, [countryCode, locale, premiumState?.polar?.monthly_price]);
	const polarYearlyPrice = useMemo(() => {
		return formatOptionalPriceLabel(
			premiumState?.polar?.yearly_price?.amount_minor,
			premiumState?.polar?.yearly_price?.currency,
			locale,
			countryCode,
		);
	}, [countryCode, locale, premiumState?.polar?.yearly_price]);
	const polarPromoPrice = useMemo(() => {
		return formatOptionalPriceLabel(
			premiumState?.polar?.promo_price?.amount_minor,
			premiumState?.polar?.promo_price?.currency,
			locale,
			countryCode,
		);
	}, [countryCode, locale, premiumState?.polar?.promo_price]);
	const polarGiftMonthlyPrice = useMemo(() => {
		return formatOptionalPriceLabel(
			premiumState?.polar?.gift_1_month_price?.amount_minor,
			premiumState?.polar?.gift_1_month_price?.currency,
			locale,
			countryCode,
		);
	}, [countryCode, locale, premiumState?.polar?.gift_1_month_price]);
	const polarGiftYearlyPrice = useMemo(() => {
		return formatOptionalPriceLabel(
			premiumState?.polar?.gift_1_year_price?.amount_minor,
			premiumState?.polar?.gift_1_year_price?.currency,
			locale,
			countryCode,
		);
	}, [countryCode, locale, premiumState?.polar?.gift_1_year_price]);
	const giftMonthlyPrice = useMemo(() => {
		return formatPriceLabel(priceIds?.gift_1_month_amount_minor, priceIds?.gift_currency, locale, countryCode);
	}, [countryCode, locale, priceIds?.gift_1_month_amount_minor, priceIds?.gift_currency]);
	const giftYearlyPrice = useMemo(() => {
		return formatPriceLabel(priceIds?.gift_1_year_amount_minor, priceIds?.gift_currency, locale, countryCode);
	}, [countryCode, locale, priceIds?.gift_1_year_amount_minor, priceIds?.gift_currency]);
	const currentSubscriptionPrice: CurrentSubscriptionPrice | null = hasDeveloperPremiumStateOverride()
		? null
		: (premiumState?.billing.current_subscription_price ?? null);
	const currentSubscriptionPriceLabel = useMemo(() => {
		if (!currentSubscriptionPrice) return null;
		return formatOptionalPriceLabel(
			currentSubscriptionPrice.amount_minor,
			currentSubscriptionPrice.currency,
			locale,
			countryCode,
		);
	}, [countryCode, currentSubscriptionPrice, locale]);
	const currentSubscriptionListPriceLabel = useMemo(() => {
		if (!currentSubscriptionPrice || currentSubscriptionPrice.list_amount_minor == null) return null;
		return formatOptionalPriceLabel(
			currentSubscriptionPrice.list_amount_minor,
			currentSubscriptionPrice.currency,
			locale,
			countryCode,
		);
	}, [countryCode, currentSubscriptionPrice, locale]);
	return {
		priceIds,
		monthlyPrice,
		yearlyPrice,
		polarMonthlyPrice,
		polarYearlyPrice,
		polarPromoPrice,
		giftMonthlyPrice,
		giftYearlyPrice,
		polarGiftMonthlyPrice,
		polarGiftYearlyPrice,
		currentSubscriptionPrice,
		currentSubscriptionPriceLabel,
		currentSubscriptionListPriceLabel,
		isCurrentSubscriptionGrandfathered:
			currentSubscriptionPrice?.is_grandfathered === true &&
			(currentSubscriptionPrice.list_amount_minor == null ||
				currentSubscriptionPrice.list_amount_minor > currentSubscriptionPrice.amount_minor),
	};
};
