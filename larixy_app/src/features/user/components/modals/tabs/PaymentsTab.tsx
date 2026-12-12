// SPDX-License-Identifier: AGPL-3.0-or-later

import {PurchaseDisclaimer} from '@app/features/app/components/dialogs/components/PurchaseDisclaimer';
import {useSubscriptionActions} from '@app/features/app/components/dialogs/components/plutonium/hooks/useSubscriptionActions';
import {InvoiceList} from '@app/features/app/components/dialogs/components/plutonium/InvoiceList';
import {RefundsSection} from '@app/features/app/components/dialogs/components/plutonium/RefundsSection';
import {SettingsSection} from '@app/features/app/components/dialogs/shared/SettingsSection';
import {SettingsTabContainer} from '@app/features/app/components/dialogs/shared/SettingsTabLayout';
import GeoIP from '@app/features/app/state/GeoIP';
import RuntimeConfig from '@app/features/app/state/RuntimeConfig';
import * as PremiumCommands from '@app/features/premium/commands/PremiumCommands';
import {usePolarSubscriptionActions} from '@app/features/premium/hooks/usePolarSubscriptionActions';
import PremiumState from '@app/features/premium/state/PremiumState';
import {loadedPremiumStateFor} from '@app/features/premium/utils/BillingTabVisibility';
import {
	PAYMENT_METHODS_SECTION_DESCRIPTOR,
	RECEIPTS_SECTION_DESCRIPTOR,
	REFUNDS_SECTION_DESCRIPTOR,
} from '@app/features/premium/utils/PremiumMessageDescriptors';
import {arePremiumPurchasesAvailable, canServiceStripeSubscriptions} from '@app/features/premium/utils/PremiumUtils';
import {Button} from '@app/features/ui/button/Button';
import Users from '@app/features/user/state/Users';
import {Trans, useLingui} from '@lingui/react/macro';
import {observer} from 'mobx-react-lite';
import {useCallback, useEffect} from 'react';

const PaymentsTab = observer(function PaymentsTab() {
	const {i18n} = useLingui();
	const currentUser = Users.currentUser;
	const premiumState = loadedPremiumStateFor(PremiumState, currentUser);
	const countryCode = GeoIP.countryCode;
	const {loadingPortal, handleOpenCustomerPortal} = useSubscriptionActions(countryCode);
	const {loadingPortal: loadingPolarPortal, handleOpenPolarCustomerPortal} = usePolarSubscriptionActions(
		countryCode ?? undefined,
	);
	const refreshPremiumState = useCallback(
		() => PremiumCommands.refreshPremiumState(countryCode ?? undefined),
		[countryCode],
	);
	useEffect(() => {
		if (!currentUser?.id) return;
		void refreshPremiumState();
	}, [currentUser?.id, refreshPremiumState]);
	if (!premiumState) return null;
	const showPaymentMethods =
		premiumState.billing.stripe_customer_id != null &&
		(arePremiumPurchasesAvailable() || canServiceStripeSubscriptions());
	const showRefunds = !RuntimeConfig.isSelfHosted();
	// On Polar instances the Stripe sections above never render (no Stripe
	// customer, self-hosted refunds hidden, no documents), which left this
	// tab with dead subnav entries and only a Stripe disclaimer. Polar
	// buyers manage payment methods, refunds and receipts in the Polar
	// customer portal, so each section gets that real destination.
	const showPolarPayments = premiumState.polar?.available === true && !showPaymentMethods;
	const documents = premiumState.billing.documents;
	return (
		<SettingsTabContainer data-flx="user.payments-tab.settings-tab-container">
			{showPaymentMethods && (
				<SettingsSection
					id="payment-methods"
					title={i18n._(PAYMENT_METHODS_SECTION_DESCRIPTOR)}
					data-flx="user.payments-tab.payment-methods"
				>
					<div data-flx="user.payments-tab.payment-methods.actions">
						<Button
							small
							variant="secondary"
							onClick={handleOpenCustomerPortal}
							submitting={loadingPortal}
							fitContent
							data-flx="user.payments-tab.button.open-customer-portal"
						>
							<Trans comment="Billing button that opens Stripe customer portal for payment-method management only.">
								Manage payment methods
							</Trans>
						</Button>
					</div>
				</SettingsSection>
			)}
			{showRefunds && (
				<RefundsSection
					eligibility={
						premiumState.subscription_provider === 'app_store' ? null : premiumState.billing.refund_eligibility
					}
					countryCode={premiumState.pricing.country_code}
					refreshPremiumState={refreshPremiumState}
					data-flx="user.payments-tab.refunds-section"
				/>
			)}
			{documents.length > 0 && (
				<SettingsSection
					id="receipts"
					title={i18n._(RECEIPTS_SECTION_DESCRIPTOR)}
					data-flx="user.payments-tab.receipts"
				>
					<InvoiceList documents={documents} data-flx="user.payments-tab.invoice-list" />
				</SettingsSection>
			)}
			{showPolarPayments && (
				<>
					<SettingsSection
						id="payment-methods"
						title={i18n._(PAYMENT_METHODS_SECTION_DESCRIPTOR)}
						data-flx="user.payments-tab.polar-payment-methods"
					>
						<p data-flx="user.payments-tab.polar-payment-methods.note">
							<Trans>Your payment method is stored and managed securely by Polar.</Trans>
						</p>
						<div data-flx="user.payments-tab.polar-payment-methods.actions">
							<Button
								small
								variant="secondary"
								onClick={handleOpenPolarCustomerPortal}
								submitting={loadingPolarPortal}
								fitContent
								data-flx="user.payments-tab.button.open-polar-portal--payment-methods"
							>
								<Trans>Manage payment methods</Trans>
							</Button>
						</div>
					</SettingsSection>
					<SettingsSection
						id="refunds"
						title={i18n._(REFUNDS_SECTION_DESCRIPTOR)}
						data-flx="user.payments-tab.polar-refunds"
					>
						<p data-flx="user.payments-tab.polar-refunds.note">
							<Trans>
								Polar is the seller of record for Premium, so refunds are handled through Polar. Open your Polar billing
								portal to review a purchase, or contact support if something looks wrong.
							</Trans>
						</p>
						<div data-flx="user.payments-tab.polar-refunds.actions">
							<Button
								small
								variant="secondary"
								onClick={handleOpenPolarCustomerPortal}
								submitting={loadingPolarPortal}
								fitContent
								data-flx="user.payments-tab.button.open-polar-portal--refunds"
							>
								<Trans>Open Polar billing portal</Trans>
							</Button>
						</div>
					</SettingsSection>
					<SettingsSection
						id="receipts"
						title={i18n._(RECEIPTS_SECTION_DESCRIPTOR)}
						data-flx="user.payments-tab.polar-receipts"
					>
						<p data-flx="user.payments-tab.polar-receipts.note">
							<Trans>Receipts and invoices for your Polar purchases live in your Polar billing portal.</Trans>
						</p>
						<div data-flx="user.payments-tab.polar-receipts.actions">
							<Button
								small
								variant="secondary"
								onClick={handleOpenPolarCustomerPortal}
								submitting={loadingPolarPortal}
								fitContent
								data-flx="user.payments-tab.button.open-polar-portal--receipts"
							>
								<Trans>Open Polar billing portal</Trans>
							</Button>
						</div>
					</SettingsSection>
				</>
			)}
			<PurchaseDisclaimer
				align="left"
				isPremium
				paymentProviderName={showPolarPayments ? 'Polar' : undefined}
				data-flx="user.payments-tab.purchase-disclaimer"
			/>
		</SettingsTabContainer>
	);
});

export default PaymentsTab;
