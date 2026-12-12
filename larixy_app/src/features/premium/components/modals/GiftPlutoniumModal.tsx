// SPDX-License-Identifier: AGPL-3.0-or-later

import {PurchaseDisclaimer} from '@app/features/app/components/dialogs/components/PurchaseDisclaimer';
import {useCheckoutActions} from '@app/features/app/components/dialogs/components/plutonium/hooks/useCheckoutActions';
import {usePremiumData} from '@app/features/app/components/dialogs/components/plutonium/hooks/usePremiumData';
import * as Modal from '@app/features/app/components/dialogs/Modal';
import GeoIP from '@app/features/app/state/GeoIP';
import {beginChatGiftSend, clearChatGiftSend} from '@app/features/gift/state/ChatGiftSend';
import {
	CANCEL_DESCRIPTOR,
	ONE_MONTH_DURATION_DESCRIPTOR as ONE_MONTH_DESCRIPTOR,
	SAVE_PERCENT_DESCRIPTOR,
} from '@app/features/i18n/utils/CommonMessageDescriptors';
import * as PremiumCommands from '@app/features/premium/commands/PremiumCommands';
import {
	BusinessPurchaseField,
	businessPurchaseCnpj,
	CNPJ_INVALID_DESCRIPTOR,
} from '@app/features/premium/components/BusinessPurchaseField';
import styles from '@app/features/premium/components/modals/GiftPlutoniumModal.module.css';
import {usePurchaseAccountGate} from '@app/features/premium/hooks/usePurchaseAccountGate';
import PremiumState from '@app/features/premium/state/PremiumState';
import {
	BUY_GIFT_DESCRIPTOR,
	GIFT_PREMIUM_DESCRIPTOR,
	PAYMENT_DISPUTE_OPEN_DESCRIPTOR,
} from '@app/features/premium/utils/PremiumMessageDescriptors';
import {yearlySavingsPercent} from '@app/features/premium/utils/PremiumSavings';
import {areGiftPurchasesAvailable, getPremiumProductName} from '@app/features/premium/utils/PremiumUtils';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import MobileLayout from '@app/features/ui/state/MobileLayout';
import Users from '@app/features/user/state/Users';
import LarixyLogoAsset from '@app/media/images/larixy-logo-color.svg?react';
import {type PurchaseBlockedReason, PurchaseBlockedReasons} from '@larixy/constants/src/AccountTierConstants';
import type {MessageDescriptor} from '@lingui/core';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {observer} from 'mobx-react-lite';
import {useEffect, useState} from 'react';

type GiftPlan = 'gift_1_month' | 'gift_1_year';

const GIFT_DESCRIPTION_DESCRIPTOR = msg({
	message: 'Pay once and get a gift link to share. Gifts never renew.',
	comment: 'Description at the top of the gift purchase dialog.',
});

const ONE_YEAR_DESCRIPTOR = msg({
	message: '1 year',
	comment: 'Gift purchase dialog option for a one-year gift.',
});
const GIFT_PLAN_LABEL_DESCRIPTOR = msg({
	message: 'Gift length',
	comment: 'Accessible label of the gift length options in the gift purchase dialog.',
});
const GIFTS_UNAVAILABLE_DESCRIPTOR = msg({
	message: "Gifts aren't available right now.",
	comment: 'Message in the gift purchase dialog when gifts cannot be bought.',
});
const ONE_TIME_PAYMENT_DESCRIPTOR = msg({
	message: 'One-time payment',
	comment:
		'Gift purchase dialog price label for a gift bought through Polar. The exact price is set on the Polar product and shown at checkout, so the dialog shows this instead of an amount.',
});
const POPULAR_DESCRIPTOR = msg({
	message: 'Popular',
	comment: 'Badge on the one-year gift card in the gift purchase dialog.',
});
const GIFT_BENEFITS: ReadonlyArray<MessageDescriptor> = [
	msg({
		message: 'Larger file uploads, up to 1.5 GB',
		comment: 'Premium benefit listed on the gift cards in the gift purchase dialog.',
	}),
	msg({
		message: 'Animated avatar and profile banner',
		comment: 'Premium benefit listed on the gift cards in the gift purchase dialog.',
	}),
	msg({
		message: 'Custom profile colors',
		comment: 'Premium benefit listed on the gift cards in the gift purchase dialog.',
	}),
	msg({
		message: 'Premium badge on their profile',
		comment: 'Premium benefit listed on the gift cards in the gift purchase dialog.',
	}),
];
const CLAIM_TO_GIFT_DESCRIPTOR = msg({
	message: 'Claim your account to buy gifts.',
	comment: 'Note in the gift purchase dialog for unclaimed accounts.',
});
const VERIFY_TO_GIFT_DESCRIPTOR = msg({
	message: 'Confirm your email to buy gifts.',
	comment: 'Note in the gift purchase dialog for accounts without a verified email.',
});
const BLOCKED_NOTES: Readonly<Record<PurchaseBlockedReason, MessageDescriptor>> = {
	[PurchaseBlockedReasons.UNCLAIMED]: CLAIM_TO_GIFT_DESCRIPTOR,
	[PurchaseBlockedReasons.EMAIL_UNVERIFIED]: VERIFY_TO_GIFT_DESCRIPTOR,
};

const PRICE_PLACEHOLDER = '...';

export const GiftPlutoniumModal = observer(({chatChannelId}: {chatChannelId?: string}) => {
	const {i18n} = useLingui();
	const currentUser = Users.currentUser;
	const premiumState = PremiumState.loadedForUserId === currentUser?.id ? PremiumState.state : null;
	const countryCode = GeoIP.countryCode;
	const {priceIds, giftMonthlyPrice, giftYearlyPrice, polarGiftMonthlyPrice, polarGiftYearlyPrice} = usePremiumData({
		premiumState,
	});
	const {loadingCheckout, handleSelectPlan} = useCheckoutActions(priceIds, countryCode, MobileLayout.enabled);
	const [plan, setPlan] = useState<GiftPlan>('gift_1_year');
	const [isBusiness, setIsBusiness] = useState(false);
	const [cnpj, setCnpj] = useState('');
	const [cnpjError, setCnpjError] = useState<string | null>(null);
	const brazil = countryCode?.toUpperCase() === 'BR' || priceIds?.currency === 'BRL';
	useEffect(() => {
		if (!currentUser?.id) return;
		void PremiumCommands.refreshPremiumState(countryCode ?? undefined);
	}, [countryCode, currentUser?.id]);
	const accountGate = usePurchaseAccountGate();
	const userPurchaseDisabled = premiumState?.effective.premium_purchase_disabled === true;
	const giftsAvailable = areGiftPurchasesAvailable(priceIds, userPurchaseDisabled, premiumState?.polar);
	// A plan is buyable through Stripe when its price is configured, or
	// through Polar when the matching gift product is configured. Polar
	// prices live on the Polar product, so those plans show a one-time
	// payment label instead of an amount.
	const polarState = premiumState?.polar;
	const planAvailable: Readonly<Record<GiftPlan, boolean>> = {
		gift_1_month: priceIds?.gift_1_month != null || polarState?.gift_1_month === true,
		gift_1_year: priceIds?.gift_1_year != null || polarState?.gift_1_year === true,
	};
	let effectivePlan: GiftPlan = 'gift_1_month';
	if (planAvailable[plan]) {
		effectivePlan = plan;
	} else if (planAvailable.gift_1_year) {
		effectivePlan = 'gift_1_year';
	}
	const effectivePlanUsesPolar =
		priceIds?.[effectivePlan] == null &&
		(effectivePlan === 'gift_1_month' ? polarState?.gift_1_month === true : polarState?.gift_1_year === true);
	const planPriceLabel = (giftPlan: GiftPlan, stripePrice: string): string => {
		if (priceIds?.[giftPlan] != null) return stripePrice;
		const polarPrice = giftPlan === 'gift_1_month' ? polarGiftMonthlyPrice : polarGiftYearlyPrice;
		if (polarPrice) return polarPrice;
		const polarConfigured = giftPlan === 'gift_1_month' ? polarState?.gift_1_month : polarState?.gift_1_year;
		return polarConfigured ? i18n._(ONE_TIME_PAYMENT_DESCRIPTOR) : stripePrice;
	};
	const planReady = (giftPlan: GiftPlan): boolean => {
		if (!planAvailable[giftPlan]) return false;
		if (priceIds?.[giftPlan] == null) return true;
		return (giftPlan === 'gift_1_month' ? giftMonthlyPrice : giftYearlyPrice) !== PRICE_PLACEHOLDER;
	};
	const buy = () => {
		const companyCnpj = effectivePlanUsesPolar ? undefined : businessPurchaseCnpj(isBusiness, brazil, cnpj);
		if (companyCnpj === null) {
			setCnpjError(i18n._(CNPJ_INVALID_DESCRIPTOR));
			return;
		}
		accountGate.start(() => {
			if (chatChannelId) beginChatGiftSend(chatChannelId);
			else clearChatGiftSend();
			void handleSelectPlan(effectivePlan, {
				isBusiness: effectivePlanUsesPolar ? false : isBusiness,
				cnpj: companyCnpj,
			});
		});
	};
	const accountBlockedNote =
		accountGate.blockedReason !== null ? i18n._(BLOCKED_NOTES[accountGate.blockedReason]) : null;
	const blockedNote =
		accountBlockedNote ??
		(premiumState?.effective.payment_dispute_open === true ? i18n._(PAYMENT_DISPUTE_OPEN_DESCRIPTOR) : null);
	const percent = yearlySavingsPercent(priceIds?.gift_1_month_amount_minor, priceIds?.gift_1_year_amount_minor);
	const giftYearlyPriceLabel = planPriceLabel('gift_1_year', giftYearlyPrice);
	const giftMonthlyPriceLabel = planPriceLabel('gift_1_month', giftMonthlyPrice);
	const cards: ReadonlyArray<{plan: GiftPlan; name: string; price: string; popular: boolean}> = [
		{plan: 'gift_1_year', name: i18n._(ONE_YEAR_DESCRIPTOR), price: giftYearlyPriceLabel, popular: true},
		{plan: 'gift_1_month', name: i18n._(ONE_MONTH_DESCRIPTOR), price: giftMonthlyPriceLabel, popular: false},
	];
	const title = i18n._(GIFT_PREMIUM_DESCRIPTOR, {premiumProductName: getPremiumProductName()});
	return (
		<Modal.Root size="medium" centered data-flx="premium.gift-plutonium-modal.modal-root">
			<Modal.Header title={title} data-flx="premium.gift-plutonium-modal.modal-header" />
			<Modal.Content data-flx="premium.gift-plutonium-modal.modal-content">
				<Modal.ContentLayout data-flx="premium.gift-plutonium-modal.content-layout">
					{giftsAvailable ? (
						<>
							<Modal.Description data-flx="premium.gift-plutonium-modal.description">
								{i18n._(GIFT_DESCRIPTION_DESCRIPTOR)}
							</Modal.Description>
							<div
								className={styles.cards}
								role="radiogroup"
								aria-label={i18n._(GIFT_PLAN_LABEL_DESCRIPTOR)}
								data-flx="premium.gift-plutonium-modal.cards"
							>
								{cards.map((card) => {
									const selected = effectivePlan === card.plan;
									const available = planAvailable[card.plan];
									return (
										<button
											key={card.plan}
											type="button"
											role="radio"
											aria-checked={selected}
											disabled={!available || loadingCheckout}
											onClick={() => setPlan(card.plan)}
											className={`${styles.card} ${selected ? styles.cardSelected : ''} ${card.popular ? styles.cardPopular : ''}`}
											data-flx={`premium.gift-plutonium-modal.card.${card.plan}`}
										>
											{card.popular && (
												<span className={styles.popularBadge} data-flx="premium.gift-plutonium-modal.popular-badge">
													{i18n._(POPULAR_DESCRIPTOR)}
												</span>
											)}
											<span className={styles.cardHeader} data-flx="premium.gift-plutonium-modal.card-header">
												<LarixyLogoAsset className={styles.cardLogo} aria-hidden="true" />
												<span className={styles.cardName} data-flx="premium.gift-plutonium-modal.card-name">
													{getPremiumProductName()}
												</span>
											</span>
											<span className={styles.cardDuration} data-flx="premium.gift-plutonium-modal.card-duration">
												{card.name}
												{card.plan === 'gift_1_year' && percent != null && (
													<span className={styles.saving} data-flx="premium.gift-plutonium-modal.saving">
														{i18n._(SAVE_PERCENT_DESCRIPTOR, {percent})}
													</span>
												)}
											</span>
											<span className={styles.cardPrice} data-flx="premium.gift-plutonium-modal.card-price">
												{card.price}
											</span>
											<span className={styles.cardNote} data-flx="premium.gift-plutonium-modal.card-note">
												{i18n._(ONE_TIME_PAYMENT_DESCRIPTOR)}
											</span>
											<ul className={styles.benefits} data-flx="premium.gift-plutonium-modal.benefits">
												{GIFT_BENEFITS.map((benefit) => (
													<li key={benefit.id ?? benefit.message} data-flx="premium.gift-plutonium-modal.benefit">
														{i18n._(benefit)}
													</li>
												))}
											</ul>
										</button>
									);
								})}
							</div>
							{!effectivePlanUsesPolar && (
								<BusinessPurchaseField
									checked={isBusiness}
									disabled={loadingCheckout}
									onChange={setIsBusiness}
									cnpj={
										brazil
											? {
													value: cnpj,
													error: cnpjError,
													onChange: (value) => {
														setCnpj(value);
														setCnpjError(null);
													},
												}
											: undefined
									}
									data-flx="premium.gift-plutonium-modal.business-purchase-field"
								/>
							)}
							{blockedNote && (
								<p className={styles.note} role="note" data-flx="premium.gift-plutonium-modal.blocked-note">
									{blockedNote}
								</p>
							)}
							<PurchaseDisclaimer
								align="left"
								paymentProviderName={effectivePlanUsesPolar ? 'Polar' : undefined}
								data-flx="premium.gift-plutonium-modal.disclaimer"
							/>
						</>
					) : (
						<Modal.Description data-flx="premium.gift-plutonium-modal.unavailable">
							{i18n._(GIFTS_UNAVAILABLE_DESCRIPTOR)}
						</Modal.Description>
					)}
				</Modal.ContentLayout>
			</Modal.Content>
			{giftsAvailable ? (
				<Modal.Footer data-flx="premium.gift-plutonium-modal.modal-footer">
					<Button onClick={ModalCommands.pop} variant="secondary" data-flx="premium.gift-plutonium-modal.button.cancel">
						{i18n._(CANCEL_DESCRIPTOR)}
					</Button>
					<Button
						onClick={buy}
						submitting={loadingCheckout}
						disabled={blockedNote != null || !planReady(effectivePlan)}
						variant="primary"
						data-flx="premium.gift-plutonium-modal.button.buy"
					>
						{i18n._(BUY_GIFT_DESCRIPTOR)}
					</Button>
				</Modal.Footer>
			) : (
				<Modal.DismissFooter data-flx="premium.gift-plutonium-modal.dismiss-footer" />
			)}
		</Modal.Root>
	);
});
