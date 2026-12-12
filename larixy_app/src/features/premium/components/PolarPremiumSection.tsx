// SPDX-License-Identifier: AGPL-3.0-or-later

import {ConfirmModal} from '@app/features/app/components/dialogs/ConfirmModal';
import {SettingsSection} from '@app/features/app/components/dialogs/shared/SettingsSection';
import GeoIP from '@app/features/app/state/GeoIP';
import {failureCode} from '@app/features/platform/utils/ResponseInspection';
import * as PolarCommands from '@app/features/premium/commands/PolarCommands';
import styles from '@app/features/premium/components/PolarPremiumSection.module.css';
import {resolvePurchaseBlockedNote} from '@app/features/premium/components/plutonium_page/PlutoniumPagePurchases';
import {usePolarSubscriptionActions} from '@app/features/premium/hooks/usePolarSubscriptionActions';
import {usePurchaseAccountGate} from '@app/features/premium/hooks/usePurchaseAccountGate';
import PremiumState from '@app/features/premium/state/PremiumState';
import {loadedPremiumStateFor} from '@app/features/premium/utils/BillingTabVisibility';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import {Input} from '@app/features/ui/components/form/FormInput';
import Users from '@app/features/user/state/Users';
import * as LocaleUtils from '@app/features/user/utils/LocaleUtils';
import LarixyLogoAsset from '@app/media/images/larixy-logo-color.svg?react';
import {APIErrorCodes} from '@larixy/constants/src/ApiErrorCodes';
import {UserPremiumTypes} from '@larixy/constants/src/UserConstants';
import {getFormattedLongDate} from '@larixy/date_utils/src/DateFormatting';
import {msg} from '@lingui/core/macro';
import {Trans, useLingui} from '@lingui/react/macro';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect, useRef, useState} from 'react';

const SECTION_TITLE_DESCRIPTOR = msg({
	message: 'Polar billing',
	comment: 'Heading of the settings section that sells and manages the Premium subscription billed through Polar.',
});
const LIFETIME_NOTE_DESCRIPTOR = msg({
	message: 'You have lifetime Premium. There is nothing to pay or manage here.',
	comment: 'Note in the Polar billing section for lifetime Premium users, who never pay through Polar.',
});
const MONTHLY_PLAN_DESCRIPTOR = msg({
	message: 'Monthly plan',
	comment: 'Name of the monthly Premium plan in the Polar billing section.',
});
const YEARLY_PLAN_DESCRIPTOR = msg({
	message: 'Yearly plan',
	comment: 'Name of the yearly Premium plan in the Polar billing section.',
});
const PREMIUM_PLAN_DESCRIPTOR = msg({
	message: 'Premium plan',
	comment: 'Generic plan name in the Polar billing section when the billing cycle is not known.',
});
const RENEWS_ON_DESCRIPTOR = msg({
	message: 'Renews on {date}.',
	comment: 'Status line in the Polar billing section; date is the next renewal date of the subscription.',
});
const CANCELS_ON_DESCRIPTOR = msg({
	message: 'Cancels on {date}. You keep Premium until then.',
	comment: 'Status line in the Polar billing section for a subscription set to cancel; date is when Premium ends.',
});
const CANCELS_AT_PERIOD_END_DESCRIPTOR = msg({
	message: 'Set to cancel at the end of the current billing period.',
	comment: 'Status line in the Polar billing section for a subscription set to cancel when the end date is not known.',
});
const ACTIVE_UNTIL_DESCRIPTOR = msg({
	message: 'Premium is active until {date}.',
	comment:
		'Status line in the Polar billing section for premium that is not a Polar subscription; date is when it ends.',
});
const PER_MONTH_DESCRIPTOR = msg({
	message: '/month',
	comment: 'Price suffix for the monthly Premium plan in the Polar billing section.',
});
const PER_YEAR_DESCRIPTOR = msg({
	message: '/year',
	comment: 'Price suffix for the yearly Premium plan in the Polar billing section.',
});
const CREATOR_CODE_PLACEHOLDER_DESCRIPTOR = msg({
	message: 'Enter a creator code',
	comment: 'Placeholder of the creator code field in the Polar billing section.',
});
const CREATOR_CODE_CHECKING_DESCRIPTOR = msg({
	message: 'Checking code…',
	comment: 'Status under the creator code field while the code is being validated.',
});
const CREATOR_CODE_VALID_DESCRIPTOR = msg({
	message: 'Code applied. Your 10% discount will show at checkout.',
	comment: 'Confirmation under the creator code field when the code is valid.',
});
const CREATOR_CODE_VALID_NO_DISCOUNT_DESCRIPTOR = msg({
	message: 'Code applied. It supports the creator; the 10% discount is only for your first Premium purchase.',
	comment:
		'Confirmation under the creator code field when the code is valid but the buyer already purchased Premium before, so no discount applies.',
});
const CREATOR_CODE_INVALID_DESCRIPTOR = msg({
	message: 'That code is not valid.',
	comment: 'Error under the creator code field when the code does not exist or is inactive.',
});
const CREATOR_CODE_OWN_DESCRIPTOR = msg({
	message: 'That is your own code. It cannot be used on your own purchases.',
	comment: 'Error under the creator code field when the user typed their own creator code.',
});
const CREATOR_CODE_RATE_LIMITED_DESCRIPTOR = msg({
	message: 'Too many checks in a row. Wait a minute and try again.',
	comment: 'Error under the creator code field when validation is rate limited.',
});
const CREATOR_CODE_ERROR_DESCRIPTOR = msg({
	message: 'Could not check the code. Try again.',
	comment: 'Error under the creator code field when validation failed to reach the server.',
});

interface PolarPremiumSectionProps {
	'data-flx'?: string;
}

/**
 * Purchase and management section for the Premium subscription billed
 * through Polar. The legacy subscription card keeps owning subscriptions
 * billed through Stripe or the app stores; this section only renders for
 * users whose subscription is not owned by one of those providers.
 *
 * Both plans can be bought from here: each card starts a Polar checkout
 * for its billing cycle through the API, which checks out the configured
 * product for the requested cycle.
 */
export const PolarPremiumSection: React.FC<PolarPremiumSectionProps> = observer(function PolarPremiumSection(props) {
	const {i18n} = useLingui();
	const currentUser = Users.currentUser;
	const countryCode = GeoIP.countryCode ?? undefined;
	const {
		loadingCheckout,
		loadingCancel,
		loadingPortal,
		handleStartPolarCheckout,
		handleCancelPolarSubscription,
		handleOpenPolarCustomerPortal,
	} = usePolarSubscriptionActions(countryCode);
	const accountGate = usePurchaseAccountGate();
	const [creatorCode, setCreatorCode] = useState<string>(() => {
		try {
			const fromLink = new URLSearchParams(window.location.search).get('creador');
			if (fromLink) {
				window.localStorage.setItem('larixy_creator_code', fromLink);
				return fromLink;
			}
			return window.localStorage.getItem('larixy_creator_code') ?? '';
		} catch {
			return '';
		}
	});
	// A code that already validated once (typed here, or saved on the
	// account after validating) shows as applied right away instead of
	// re-checking, and re-saving, on every entry to this section.
	const validatedCodeRef = useRef<string | null>(null);
	const [creatorCodeStatus, setCreatorCodeStatus] = useState<
		'idle' | 'checking' | 'valid' | 'invalid' | 'own' | 'error' | 'rate_limited'
	>(() => {
		try {
			const code = window.localStorage.getItem('larixy_creator_code')?.trim();
			if (code && window.localStorage.getItem('larixy_creator_code_validated') === code) {
				validatedCodeRef.current = code;
				return 'valid';
			}
		} catch {}
		return 'idle';
	});
	const validateCreatorCodeNow = useCallback(async (value: string) => {
		const code = value.trim();
		if (!code) {
			setCreatorCodeStatus('idle');
			return;
		}
		setCreatorCodeStatus('checking');
		try {
			const result = await PolarCommands.validateCreatorCode(code);
			if (result.own_code) {
				setCreatorCodeStatus('own');
			} else if (result.valid) {
				setCreatorCodeStatus('valid');
				validatedCodeRef.current = code;
				try {
					window.localStorage.setItem('larixy_creator_code_validated', code);
				} catch {}
				// Remember it on the account, not only in this browser, so
				// leaving and coming back (or switching device) keeps it.
				void PolarCommands.saveCreatorCode(code).catch(() => {});
			} else {
				setCreatorCodeStatus('invalid');
			}
		} catch (error) {
			setCreatorCodeStatus(failureCode(error) === APIErrorCodes.RATE_LIMITED ? 'rate_limited' : 'error');
		}
	}, []);
	useEffect(() => {
		if (!creatorCode.trim()) {
			setCreatorCodeStatus('idle');
			return;
		}
		if (creatorCode.trim() === validatedCodeRef.current) {
			setCreatorCodeStatus('valid');
			return;
		}
		const timer = window.setTimeout(() => {
			void validateCreatorCodeNow(creatorCode);
		}, 500);
		return () => window.clearTimeout(timer);
	}, [creatorCode, validateCreatorCodeNow]);
	const creatorCodeTouchedRef = useRef(false);
	useEffect(() => {
		let cancelled = false;
		void PolarCommands.fetchSavedCreatorCode()
			.then((saved) => {
				if (cancelled || !saved || creatorCodeTouchedRef.current) return;
				// It was validated before being saved on the account.
				validatedCodeRef.current = saved;
				setCreatorCodeStatus('valid');
				setCreatorCode((current) => current.trim() || saved);
				try {
					window.localStorage.setItem('larixy_creator_code', saved);
				} catch {}
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, []);
	const handleCreatorCodeChange = useCallback((value: string) => {
		creatorCodeTouchedRef.current = true;
		setCreatorCode(value);
		if (!value.trim()) {
			void PolarCommands.saveCreatorCode(null).catch(() => {});
		}
		try {
			if (value.trim()) {
				window.localStorage.setItem('larixy_creator_code', value.trim());
			} else {
				window.localStorage.removeItem('larixy_creator_code');
			}
		} catch {
			// Storage can be unavailable (private mode); the field still works for this session.
		}
	}, []);
	const handleCancelSubscriptionConfirmed = useCallback(() => {
		ModalCommands.push(
			modal(() => (
				<ConfirmModal
					title={<Trans>Cancel subscription?</Trans>}
					description={
						<Trans>
							Your subscription stays active until the end of the current billing period. After that, Premium ends and
							is not renewed.
						</Trans>
					}
					primaryText={<Trans>Cancel subscription</Trans>}
					primaryVariant="danger"
					secondaryText={<Trans>Keep subscription</Trans>}
					onPrimary={async () => {
						await handleCancelPolarSubscription();
					}}
					data-flx="user.subscriptions-tab.polar-premium.cancel-confirm-modal"
				/>
			)),
		);
	}, [handleCancelPolarSubscription]);
	if (!currentUser) return null;
	const premiumState = loadedPremiumStateFor(PremiumState, currentUser);
	// Self-hosted instances can still sell through Polar (the official
	// instance does), so the section hides only when Polar is not
	// available at all, never just for being self-hosted.
	if (premiumState?.effective.bot) return null;
	if (premiumState && !premiumState.polar.available) return null;
	const subscriptionProvider = premiumState?.subscription_provider ?? null;
	const premiumType = currentUser.premiumType;
	const isLifetime = premiumType === UserPremiumTypes.LIFETIME;
	const isSubscription = premiumType === UserPremiumTypes.SUBSCRIPTION;
	// A subscription owned by Stripe or an app store is managed by the legacy
	// subscription card, never by the Polar controls. A Polar subscription
	// reports provider 'polar' and is managed here; a subscription with no
	// recorded provider also falls through to this section.
	if (isSubscription && subscriptionProvider !== null && subscriptionProvider !== 'polar') return null;
	const billingCycle = currentUser.premiumBillingCycle ?? null;
	const premiumUntil = currentUser.premiumUntil ?? null;
	const premiumWillCancel = currentUser.premiumWillCancel ?? false;
	// Only a subscription with a recorded recurring cycle can be a Polar
	// subscription: Polar grants always record the cycle, while fixed-term
	// grants (the one-time promo, gifts) leave it unset and have no Polar
	// subscription to cancel or manage.
	const canManagePolarSubscription = isSubscription && (billingCycle === 'monthly' || billingCycle === 'yearly');
	const untilLabel = premiumUntil ? getFormattedLongDate(premiumUntil, LocaleUtils.getCurrentLocale()) : null;
	let planLabel = i18n._(PREMIUM_PLAN_DESCRIPTOR);
	if (billingCycle === 'yearly') {
		planLabel = i18n._(YEARLY_PLAN_DESCRIPTOR);
	} else if (billingCycle === 'monthly') {
		planLabel = i18n._(MONTHLY_PLAN_DESCRIPTOR);
	}
	let statusNote: string | null = null;
	if (premiumWillCancel) {
		statusNote = untilLabel
			? i18n._(CANCELS_ON_DESCRIPTOR, {date: untilLabel})
			: i18n._(CANCELS_AT_PERIOD_END_DESCRIPTOR);
	} else if (canManagePolarSubscription) {
		statusNote = untilLabel ? i18n._(RENEWS_ON_DESCRIPTOR, {date: untilLabel}) : null;
	} else if (untilLabel) {
		statusNote = i18n._(ACTIVE_UNTIL_DESCRIPTOR, {date: untilLabel});
	}
	const paymentDisputeOpen = premiumState?.effective.payment_dispute_open === true;
	const purchaseBlockedNote = resolvePurchaseBlockedNote(i18n, accountGate.blockedReason, paymentDisputeOpen);
	const subscribeDisabled =
		accountGate.blockedReason !== null ||
		paymentDisputeOpen ||
		premiumState?.effective.premium_purchase_disabled === true;
	// The creator code field is visible to every account type. Buyers use it
	// right away; lifetime and active subscribers have nothing to buy here, so
	// for them the code is saved and applied to their next purchase or gift.
	// It must use the shared Input: a bare <input> renders invisibly here
	// because the global preflight strips its border, padding and background.
	const creatorCodeInput = (
		<div className={styles.creatorCodeField}>
			<Input
				value={creatorCode}
				onChange={(event) => handleCreatorCodeChange(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === 'Enter') {
						event.preventDefault();
						void validateCreatorCodeNow(creatorCode);
					}
				}}
				maxLength={32}
				placeholder={i18n._(CREATOR_CODE_PLACEHOLDER_DESCRIPTOR)}
				autoComplete="off"
				error={
					creatorCodeStatus === 'invalid' ||
					creatorCodeStatus === 'own' ||
					creatorCodeStatus === 'error' ||
					creatorCodeStatus === 'rate_limited'
						? ' '
						: null
				}
				data-flx="user.subscriptions-tab.polar-premium.creator-code-input"
			/>
			{creatorCodeStatus !== 'idle' && (
				<p
					className={creatorCodeStatus === 'valid' ? styles.creatorCodeValid : styles.creatorCodeStatus}
					role="status"
					data-flx="user.subscriptions-tab.polar-premium.creator-code-status"
				>
					{creatorCodeStatus === 'checking' && i18n._(CREATOR_CODE_CHECKING_DESCRIPTOR)}
					{creatorCodeStatus === 'valid' &&
						i18n._(
							currentUser.hasEverPurchased ? CREATOR_CODE_VALID_NO_DISCOUNT_DESCRIPTOR : CREATOR_CODE_VALID_DESCRIPTOR,
						)}
					{creatorCodeStatus === 'invalid' && i18n._(CREATOR_CODE_INVALID_DESCRIPTOR)}
					{creatorCodeStatus === 'own' && i18n._(CREATOR_CODE_OWN_DESCRIPTOR)}
					{creatorCodeStatus === 'error' && i18n._(CREATOR_CODE_ERROR_DESCRIPTOR)}
					{creatorCodeStatus === 'rate_limited' && i18n._(CREATOR_CODE_RATE_LIMITED_DESCRIPTOR)}
				</p>
			)}
		</div>
	);
	const creatorCodeSavedField = (
		<div className={styles.creatorCodeBlock}>
			<p className={styles.creatorCodeLabel}>
				<Trans>Creator code (optional)</Trans>
			</p>
			<p className={styles.note}>
				<Trans>
					Save a code here and it will be filled in for you when you buy Premium. A valid code gives you 10% off your
					first Premium purchase.
				</Trans>
			</p>
			{creatorCodeInput}
		</div>
	);
	const purchaseContent = (
		<div data-flx="user.subscriptions-tab.polar-premium.purchase">
			<div className={styles.creatorCodeBlock}>
				<p className={styles.creatorCodeLabel}>
					<Trans>Creator code (optional)</Trans>
				</p>
				<p className={styles.note}>
					<Trans>A valid code gives you 10% off your first Premium purchase.</Trans>
				</p>
				{creatorCodeInput}
			</div>
			<div className={styles.plans}>
				<div className={styles.plan} data-flx="user.subscriptions-tab.polar-premium.plan.monthly">
					<div className={styles.planName}>
						<Trans>Monthly</Trans>
					</div>
					<div className={styles.planPrice}>
						<span>{'US$4.99'}</span> <span className={styles.planPeriod}>{i18n._(PER_MONTH_DESCRIPTOR)}</span>
					</div>
					<Button
						variant="primary"
						onClick={() => handleStartPolarCheckout('monthly', creatorCode.trim() || undefined)}
						submitting={loadingCheckout}
						disabled={subscribeDisabled}
						data-flx="user.subscriptions-tab.polar-premium.button.subscribe-monthly"
					>
						<Trans>Subscribe</Trans>
					</Button>
				</div>
				<div className={styles.plan} data-flx="user.subscriptions-tab.polar-premium.plan.yearly">
					<div className={styles.planName}>
						<Trans>Yearly</Trans>
					</div>
					<div className={styles.planPrice}>
						<span>{'US$40'}</span> <span className={styles.planPeriod}>{i18n._(PER_YEAR_DESCRIPTOR)}</span>
					</div>
					<div className={styles.planNote}>
						<Trans>About US$3.33 per month</Trans>
					</div>
					<Button
						variant="primary"
						onClick={() => handleStartPolarCheckout('yearly', creatorCode.trim() || undefined)}
						submitting={loadingCheckout}
						disabled={subscribeDisabled}
						data-flx="user.subscriptions-tab.polar-premium.button.subscribe-yearly"
					>
						<Trans>Subscribe</Trans>
					</Button>
				</div>
			</div>
			{purchaseBlockedNote && (
				<p className={styles.note} data-flx="user.subscriptions-tab.polar-premium.purchase-blocked-note">
					{purchaseBlockedNote}
				</p>
			)}
		</div>
	);
	let content: React.ReactNode;
	if (isLifetime) {
		content = (
			<div data-flx="user.subscriptions-tab.polar-premium.lifetime">
				<p className={styles.note} data-flx="user.subscriptions-tab.polar-premium.lifetime-note">
					{i18n._(LIFETIME_NOTE_DESCRIPTOR)}
				</p>
				{creatorCodeSavedField}
			</div>
		);
	} else if (canManagePolarSubscription) {
		// A real Polar subscription: manage it here, never sell a second one.
		content = (
			<div data-flx="user.subscriptions-tab.polar-premium.status">
				<div className={styles.actions} data-flx="user.subscriptions-tab.polar-premium.actions">
					<Button
						small
						variant="secondary"
						fitContent
						onClick={handleOpenPolarCustomerPortal}
						submitting={loadingPortal}
						data-flx="user.subscriptions-tab.polar-premium.button.open-portal"
					>
						<Trans>Manage subscription</Trans>
					</Button>
					{!premiumWillCancel && (
						<Button
							small
							variant="danger"
							fitContent
							onClick={handleCancelSubscriptionConfirmed}
							submitting={loadingCancel}
							data-flx="user.subscriptions-tab.polar-premium.button.cancel-subscription"
						>
							<Trans>Cancel subscription</Trans>
						</Button>
					)}
				</div>
				{creatorCodeSavedField}
			</div>
		);
	} else if (isSubscription) {
		// Premium without a Polar subscription behind it (gift codes, fixed-term
		// grants): no recurring cycle is recorded, so there is nothing to manage
		// and buying a subscription is still open. Gift time is preserved past
		// the subscription period by the backend grant logic.
		content = (
			<div data-flx="user.subscriptions-tab.polar-premium.gift-status">
				<p className={styles.note}>
					<Trans>
						Your current Premium time is kept: if you subscribe, your remaining gift time is added after the
						subscription period instead of being lost.
					</Trans>
				</p>
				{purchaseContent}
			</div>
		);
	} else {
		content = purchaseContent;
	}
	return (
		<SettingsSection
			id="polar-premium"
			title={i18n._(SECTION_TITLE_DESCRIPTOR)}
			data-flx={props['data-flx'] ?? 'user.subscriptions-tab.polar-premium-section'}
		>
			<div className={styles.hero} data-flx="user.subscriptions-tab.polar-premium.hero">
				<div className={styles.heroText}>
					<p className={styles.heroEyebrow}>
						<Trans>Larixy Premium</Trans>
					</p>
					<p className={styles.heroPlan}>{planLabel}</p>
					{statusNote && <p className={styles.heroStatus}>{statusNote}</p>}
					{isLifetime && <p className={styles.heroStatus}>{i18n._(LIFETIME_NOTE_DESCRIPTOR)}</p>}
				</div>
				<LarixyLogoAsset className={styles.heroLogo} aria-hidden="true" />
			</div>
			{content}
			<div className={styles.paymentGrid} data-flx="user.subscriptions-tab.polar-premium.payment">
				<div className={styles.paymentCard}>
					<p className={styles.paymentTitle}>
						<Trans>Billing information</Trans>
					</p>
					<p className={styles.note}>
						<Trans>Premium is billed through Polar. You finish your purchase on Polar's secure checkout page.</Trans>
					</p>
				</div>
				<div className={styles.paymentCard}>
					<p className={styles.paymentTitle}>
						<Trans>Payment method</Trans>
					</p>
					{canManagePolarSubscription ? (
						<>
							<p className={styles.note}>
								<Trans>Your payment method is stored and managed securely by Polar.</Trans>
							</p>
							<div className={styles.actions}>
								<Button
									small
									variant="secondary"
									fitContent
									onClick={handleOpenPolarCustomerPortal}
									submitting={loadingPortal}
									data-flx="user.subscriptions-tab.polar-premium.button.open-portal-payment"
								>
									<Trans>Manage subscription</Trans>
								</Button>
							</div>
						</>
					) : (
						<p className={styles.note}>
							<Trans>No payment method is charged here. You add it on Polar's secure checkout page.</Trans>
						</p>
					)}
				</div>
			</div>
		</SettingsSection>
	);
});
