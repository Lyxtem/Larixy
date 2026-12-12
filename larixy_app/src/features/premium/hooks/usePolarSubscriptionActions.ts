// SPDX-License-Identifier: AGPL-3.0-or-later

import {showPremiumActionErrorModal} from '@app/features/app/components/dialogs/components/plutonium/utils/PremiumActionErrorModal';
import {Logger} from '@app/features/platform/utils/AppLogger';
import * as PolarCommands from '@app/features/premium/commands/PolarCommands';
import * as PremiumCommands from '@app/features/premium/commands/PremiumCommands';
import {
	CUSTOMER_PORTAL_FAILED_MESSAGE_DESCRIPTOR,
	CUSTOMER_PORTAL_FAILED_TITLE_DESCRIPTOR,
} from '@app/features/premium/utils/PremiumMessageDescriptors';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {reserveExternalNavigation} from '@app/features/ui/utils/NativeUtils';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {useCallback, useState} from 'react';

const logger = new Logger('PolarSubscriptionActions');

const CHECKOUT_FAILED_TITLE_DESCRIPTOR = msg({
	message: "Couldn't start checkout",
	comment: 'Title of the error modal shown when creating a Polar checkout session fails.',
});
const CHECKOUT_FAILED_MESSAGE_DESCRIPTOR = msg({
	message: 'Something went wrong while starting checkout. Please try again in a moment.',
	comment: 'Body of the error modal shown when creating a Polar checkout session fails.',
});
const CANCEL_SUCCEEDED_DESCRIPTOR = msg({
	message: 'Your subscription has been set to cancel at the end of your billing period.',
	comment: 'Toast success shown after a Polar subscription is set to cancel at the end of the billing period.',
});
const CANCEL_FAILED_TITLE_DESCRIPTOR = msg({
	message: "Couldn't cancel your subscription",
	comment: 'Title of the error modal shown when cancelling a Polar subscription fails.',
});
const CANCEL_FAILED_MESSAGE_DESCRIPTOR = msg({
	message: 'Something went wrong while canceling your subscription. Please try again in a moment.',
	comment: 'Body of the error modal shown when cancelling a Polar subscription fails.',
});

export function usePolarSubscriptionActions(countryCode?: string) {
	const {i18n} = useLingui();
	const [loadingCheckout, setLoadingCheckout] = useState(false);
	const [loadingCancel, setLoadingCancel] = useState(false);
	const [loadingPortal, setLoadingPortal] = useState(false);

	const handleStartPolarCheckout = useCallback(
		async (billingCycle: 'monthly' | 'yearly', creatorCode?: string) => {
			if (loadingCheckout) return;
			// Reserve the checkout tab synchronously, inside the click
			// gesture: opening it after the session request resolves gets
			// popup-blocked by strict browsers and nothing happens.
			const pendingCheckout = reserveExternalNavigation();
			setLoadingCheckout(true);
			try {
				const url = await PolarCommands.createPolarCheckoutSession(billingCycle, creatorCode);
				await pendingCheckout.open(url);
			} catch (error) {
				pendingCheckout.cancel();
				logger.error('Failed to start Polar checkout', error);
				showPremiumActionErrorModal(
					error,
					{
						fallbackTitle: CHECKOUT_FAILED_TITLE_DESCRIPTOR,
						fallbackMessage: CHECKOUT_FAILED_MESSAGE_DESCRIPTOR,
					},
					'user.subscriptions-tab.polar-premium.checkout-error-modal',
				);
			} finally {
				setLoadingCheckout(false);
			}
		},
		[loadingCheckout],
	);

	const handleCancelPolarSubscription = useCallback(async () => {
		if (loadingCancel) return;
		setLoadingCancel(true);
		try {
			await PolarCommands.cancelPolarSubscription();
			await PremiumCommands.refreshPremiumState(countryCode);
			ToastCommands.success(i18n._(CANCEL_SUCCEEDED_DESCRIPTOR));
		} catch (error) {
			logger.error('Failed to cancel Polar subscription', error);
			showPremiumActionErrorModal(
				error,
				{
					fallbackTitle: CANCEL_FAILED_TITLE_DESCRIPTOR,
					fallbackMessage: CANCEL_FAILED_MESSAGE_DESCRIPTOR,
				},
				'user.subscriptions-tab.polar-premium.cancel-error-modal',
			);
		} finally {
			setLoadingCancel(false);
		}
	}, [countryCode, i18n, loadingCancel]);

	const handleOpenPolarCustomerPortal = useCallback(async () => {
		if (loadingPortal) return;
		const pendingPortal = reserveExternalNavigation();
		setLoadingPortal(true);
		try {
			const url = await PolarCommands.createPolarCustomerPortalSession();
			await pendingPortal.open(url);
		} catch (error) {
			pendingPortal.cancel();
			logger.error('Failed to open Polar customer portal', error);
			showPremiumActionErrorModal(
				error,
				{
					fallbackTitle: CUSTOMER_PORTAL_FAILED_TITLE_DESCRIPTOR,
					fallbackMessage: CUSTOMER_PORTAL_FAILED_MESSAGE_DESCRIPTOR,
				},
				'user.subscriptions-tab.polar-premium.portal-error-modal',
			);
		} finally {
			setLoadingPortal(false);
		}
	}, [loadingPortal]);

	return {
		loadingCheckout,
		loadingCancel,
		loadingPortal,
		handleStartPolarCheckout,
		handleCancelPolarSubscription,
		handleOpenPolarCustomerPortal,
	};
}
