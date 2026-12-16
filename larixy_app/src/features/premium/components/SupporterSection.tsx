// SPDX-License-Identifier: AGPL-3.0-or-later

import {showPremiumActionErrorModal} from '@app/features/app/components/dialogs/components/plutonium/utils/PremiumActionErrorModal';
import {SettingsSection} from '@app/features/app/components/dialogs/shared/SettingsSection';
import {formatNumber} from '@app/features/i18n/utils/IntlCache';
import {Logger} from '@app/features/platform/utils/AppLogger';
import * as SupporterCommands from '@app/features/premium/commands/SupporterCommands';
import {resolvePurchaseBlockedNote} from '@app/features/premium/components/plutonium_page/PlutoniumPagePurchases';
import styles from '@app/features/premium/components/SupporterSection.module.css';
import {usePurchaseAccountGate} from '@app/features/premium/hooks/usePurchaseAccountGate';
import PremiumState from '@app/features/premium/state/PremiumState';
import {loadedPremiumStateFor} from '@app/features/premium/utils/BillingTabVisibility';
import {Button} from '@app/features/ui/button/Button';
import {Input} from '@app/features/ui/components/form/FormInput';
import {reserveExternalNavigation} from '@app/features/ui/utils/NativeUtils';
import Users from '@app/features/user/state/Users';
import * as LocaleUtils from '@app/features/user/utils/LocaleUtils';
import {msg} from '@lingui/core/macro';
import {Trans, useLingui} from '@lingui/react/macro';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect, useState} from 'react';

const logger = new Logger('SupporterSection');

/** Minimum Supporter payment, in USD cents. The Polar product enforces it too. */
const MIN_AMOUNT_CENTS = 500;
/** Accumulated own payments that unlock the permanent Operator Pass. */
const OPERATOR_THRESHOLD_CENTS = 10000;
/** Accumulated own payments that unlock Visionary (lifetime Premium). */
const VISIONARY_THRESHOLD_CENTS = 25000;
/** Premium days credited per US$1 paid before tax. */
const DAYS_PER_DOLLAR = 6;
const PRESET_AMOUNTS_CENTS = [500, 1000, 2500, 5000];

const SECTION_TITLE_DESCRIPTOR = msg({
	message: 'Larixy Supporter',
	comment: 'Heading of the settings section where users pay a chosen amount for prepaid Premium days.',
});
const AMOUNT_LABEL_DESCRIPTOR = msg({
	message: 'Amount (US$)',
	comment: 'Label of the free-amount field in the Supporter section; amounts are in US dollars.',
});
const AMOUNT_PLACEHOLDER_DESCRIPTOR = msg({
	message: 'e.g. 25',
	comment: 'Placeholder of the free-amount field in the Supporter section, an example amount in US dollars.',
});
const COMMENT_LABEL_DESCRIPTOR = msg({
	message: 'Comment (optional)',
	comment: 'Label of the optional comment field in the Supporter section.',
});
const COMMENT_PLACEHOLDER_DESCRIPTOR = msg({
	message: 'Say something nice…',
	comment: 'Placeholder of the optional comment field in the Supporter section.',
});
const DAYS_PREVIEW_DESCRIPTOR = msg({
	message: 'You get {days} days of Premium, credited as soon as the payment completes.',
	comment:
		'Live preview in the Supporter section; days is the Premium time the typed amount buys (6 days per US$1 before tax).',
});
const GIFT_DAYS_PREVIEW_DESCRIPTOR = msg({
	message: 'You get a gift code for {days} days of Premium, ready to share as soon as the payment completes.',
	comment:
		'Live preview in the Supporter section for lifetime Premium users buying a gift; days is the Premium time the typed amount buys.',
});
const MIN_AMOUNT_ERROR_DESCRIPTOR = msg({
	message: 'The minimum amount is US$5.',
	comment: 'Validation error in the Supporter section when the typed amount is below the US$5 minimum.',
});
const MAX_AMOUNT_ERROR_DESCRIPTOR = msg({
	message: 'The most you can pay right now is {max}.',
	comment:
		'Validation error in the Supporter section when the typed amount is above the allowed cap; max is a formatted US dollar amount.',
});
const INVALID_AMOUNT_ERROR_DESCRIPTOR = msg({
	message: 'Enter an amount in US dollars, like 25 or 12.50.',
	comment: 'Validation error in the Supporter section when the typed amount cannot be read as a number.',
});
const TOTAL_SO_FAR_DESCRIPTOR = msg({
	message: '{total} paid so far',
	comment: 'Progress caption in the Supporter section; total is the formatted US dollar amount paid so far.',
});
const OPERATOR_GOAL_DESCRIPTOR = msg({
	message: 'Operator Pass at US$100',
	comment: 'Progress goal label in the Supporter section for the permanent Operator Pass badge.',
});
const VISIONARY_GOAL_DESCRIPTOR = msg({
	message: 'Visionary at US$250',
	comment: 'Progress goal label in the Supporter section for Visionary, which grants lifetime Premium.',
});
const OPERATOR_REACHED_DESCRIPTOR = msg({
	message: 'Operator Pass unlocked',
	comment: 'Progress label in the Supporter section once the US$100 accumulated total is reached.',
});
const VISIONARY_REACHED_DESCRIPTOR = msg({
	message: 'Visionary unlocked',
	comment: 'Progress label in the Supporter section once the US$250 accumulated total is reached.',
});
const REACHES_OPERATOR_DESCRIPTOR = msg({
	message: 'This payment also unlocks the permanent Operator Pass.',
	comment: 'Note in the Supporter section when the typed amount crosses the US$100 accumulated threshold.',
});
const REACHES_VISIONARY_DESCRIPTOR = msg({
	message: 'This payment also unlocks Visionary: Premium for life.',
	comment: 'Note in the Supporter section when the typed amount crosses the US$250 accumulated threshold.',
});
const CAPPED_NOTE_DESCRIPTOR = msg({
	message:
		'Payments for yourself are capped at what is left to reach US$250, so this is the most you can add right now.',
	comment: 'Note in the Supporter section explaining why the amount for an own payment has a maximum.',
});
const GIFT_CAP_NOTE_DESCRIPTOR = msg({
	message: 'Each gift is capped at {max}.',
	comment: 'Note in the Supporter section for lifetime Premium users; max is the formatted per-gift cap.',
});
const OWN_UNAVAILABLE_DESCRIPTOR = msg({
	message: 'Supporter payments for yourself are not available on this account right now.',
	comment:
		'Note in the Supporter section when the API reports no own-payment cap for this account, so only the progress is shown.',
});
const CHECKOUT_FAILED_TITLE_DESCRIPTOR = msg({
	message: "Couldn't start checkout",
	comment: 'Title of the error modal shown when creating a Supporter checkout session fails.',
});
const CHECKOUT_FAILED_MESSAGE_DESCRIPTOR = msg({
	message: 'Something went wrong while starting checkout. Please try again in a moment.',
	comment: 'Body of the error modal shown when creating a Supporter checkout session fails.',
});

/** Formats USD cents the way the rest of the billing UI writes prices: US$25 or US$12.50. */
function formatUsd(cents: number, locale: string): string {
	const dollars = Math.floor(cents / 100);
	const remainder = cents % 100;
	if (remainder === 0) return `US$${formatNumber(dollars, locale)}`;
	return `US$${formatNumber(dollars, locale)}.${String(remainder).padStart(2, '0')}`;
}

/**
 * Parses a typed amount into USD cents, or null when it is not a plain
 * amount. Accepts both decimal separators ("12.50" and "12,50") because
 * much of the community writes decimals with a comma.
 */
function parseAmountCents(value: string): number | null {
	const normalized = value.trim().replace(/\s/g, '').replace(',', '.');
	if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
	const cents = Math.round(Number.parseFloat(normalized) * 100);
	return Number.isFinite(cents) ? cents : null;
}

interface SupporterSectionProps {
	'data-flx'?: string;
}

/**
 * Supporter purchase section: pay a chosen amount (minimum US$5) and get
 * prepaid Premium days at once, 6 days per US$1 before tax. Own payments
 * accumulate toward the Operator Pass (US$100) and Visionary (US$250,
 * lifetime Premium) and are capped at what is left to reach US$250.
 * Lifetime Premium users cannot buy for themselves, so for them the form
 * switches to gift mode: the payment mints a gift code, capped per gift.
 *
 * The section hides itself when the API reports Supporter as unavailable
 * on this instance, the same way the Polar section hides without Polar.
 */
export const SupporterSection: React.FC<SupporterSectionProps> = observer(function SupporterSection(props) {
	const {i18n} = useLingui();
	const locale = LocaleUtils.getCurrentLocale();
	const currentUser = Users.currentUser;
	const accountGate = usePurchaseAccountGate();
	const [state, setState] = useState<SupporterCommands.SupporterStateResponse | null>(null);
	const [amount, setAmount] = useState('');
	const [comment, setComment] = useState('');
	const [loadingCheckout, setLoadingCheckout] = useState(false);
	useEffect(() => {
		let cancelled = false;
		void SupporterCommands.fetchSupporterState()
			.then((fetched) => {
				if (!cancelled) setState(fetched);
			})
			.catch((error) => {
				// An instance without Supporter configured answers with an
				// error; the section simply stays hidden.
				logger.debug('Supporter state unavailable, hiding section', error);
			});
		return () => {
			cancelled = true;
		};
	}, []);
	const handleCheckout = useCallback(
		async (amountCents: number, gift: boolean, trimmedComment: string) => {
			if (loadingCheckout) return;
			// Reserve the checkout tab synchronously, inside the click
			// gesture: opening it after the session request resolves gets
			// popup-blocked by strict browsers and nothing happens.
			const pendingCheckout = reserveExternalNavigation();
			setLoadingCheckout(true);
			try {
				const url = await SupporterCommands.createSupporterCheckoutSession(
					amountCents,
					gift,
					trimmedComment || undefined,
				);
				await pendingCheckout.open(url);
			} catch (error) {
				pendingCheckout.cancel();
				logger.error('Failed to start Supporter checkout', error);
				showPremiumActionErrorModal(
					error,
					{
						fallbackTitle: CHECKOUT_FAILED_TITLE_DESCRIPTOR,
						fallbackMessage: CHECKOUT_FAILED_MESSAGE_DESCRIPTOR,
					},
					'user.subscriptions-tab.supporter.checkout-error-modal',
				);
			} finally {
				setLoadingCheckout(false);
			}
		},
		[loadingCheckout],
	);
	if (!currentUser || !state?.available) return null;
	const premiumState = loadedPremiumStateFor(PremiumState, currentUser);
	if (premiumState?.effective.bot) return null;
	const gift = state.lifetime;
	// A null own-payment cap means buying for yourself is not possible on
	// this account (for example lifetime Premium, which uses gift mode).
	const ownUnavailable = !gift && state.max_payment_cents === null;
	const maxCents = gift ? state.gift_max_cents : (state.max_payment_cents ?? 0);
	const amountCents = amount.trim() ? parseAmountCents(amount) : null;
	let amountError: string | null = null;
	if (amount.trim() && amountCents === null) {
		amountError = i18n._(INVALID_AMOUNT_ERROR_DESCRIPTOR);
	} else if (amountCents !== null && amountCents < MIN_AMOUNT_CENTS && amountCents !== maxCents) {
		amountError = i18n._(MIN_AMOUNT_ERROR_DESCRIPTOR);
	} else if (amountCents !== null && amountCents > maxCents) {
		amountError = i18n._(MAX_AMOUNT_ERROR_DESCRIPTOR, {max: formatUsd(maxCents, locale)});
	}
	const validAmountCents = amountCents !== null && amountError === null ? amountCents : null;
	const days = validAmountCents !== null ? (validAmountCents / 100) * DAYS_PER_DOLLAR : null;
	const projectedTotalCents = state.total_cents + (validAmountCents ?? 0);
	const reachesOperator =
		!gift && !state.operator && validAmountCents !== null && projectedTotalCents >= OPERATOR_THRESHOLD_CENTS;
	const reachesVisionary =
		!gift && !state.visionary && validAmountCents !== null && projectedTotalCents >= VISIONARY_THRESHOLD_CENTS;
	const progressPercent = Math.min(100, (state.total_cents / VISIONARY_THRESHOLD_CENTS) * 100);
	const projectedPercent = Math.min(100, (projectedTotalCents / VISIONARY_THRESHOLD_CENTS) * 100);
	const operatorMarkerPercent = (OPERATOR_THRESHOLD_CENTS / VISIONARY_THRESHOLD_CENTS) * 100;
	const paymentDisputeOpen = premiumState?.effective.payment_dispute_open === true;
	const purchaseBlockedNote = resolvePurchaseBlockedNote(i18n, accountGate.blockedReason, paymentDisputeOpen);
	let milestoneDescriptor = null;
	if (reachesVisionary) {
		milestoneDescriptor = REACHES_VISIONARY_DESCRIPTOR;
	} else if (reachesOperator) {
		milestoneDescriptor = REACHES_OPERATOR_DESCRIPTOR;
	}
	const checkoutDisabled =
		validAmountCents === null ||
		accountGate.blockedReason !== null ||
		paymentDisputeOpen ||
		premiumState?.effective.premium_purchase_disabled === true;
	return (
		<SettingsSection
			id="supporter"
			title={i18n._(SECTION_TITLE_DESCRIPTOR)}
			data-flx={props['data-flx'] ?? 'user.subscriptions-tab.supporter-section'}
		>
			<div className={styles.card} data-flx="user.subscriptions-tab.supporter.card">
				<p className={styles.intro}>
					{gift ? (
						<Trans>
							You already have Premium for life, so Supporter payments from you become a gift: pay any amount from US$5
							and you get a gift code worth 6 days of Premium per US$1, ready to give to someone else.
						</Trans>
					) : (
						<Trans>
							Pay any amount from US$5 and get Premium days right away: 6 days per US$1. Your payments add up, at US$100
							accumulated you unlock the permanent Operator Pass, and at US$250 you become Visionary, with Premium for
							life.
						</Trans>
					)}
				</p>
				{!gift && (
					<div className={styles.progress} data-flx="user.subscriptions-tab.supporter.progress">
						<div
							className={styles.progressTrack}
							role="progressbar"
							aria-valuemin={0}
							aria-valuemax={VISIONARY_THRESHOLD_CENTS / 100}
							aria-valuenow={Math.min(state.total_cents, VISIONARY_THRESHOLD_CENTS) / 100}
							aria-label={i18n._(TOTAL_SO_FAR_DESCRIPTOR, {total: formatUsd(state.total_cents, locale)})}
							data-flx="user.subscriptions-tab.supporter.progress-track"
						>
							<div className={styles.progressProjected} style={{width: `${projectedPercent}%`}} />
							<div className={styles.progressFill} style={{width: `${progressPercent}%`}} />
							<div className={styles.progressMarker} style={{left: `${operatorMarkerPercent}%`}} />
						</div>
						<div className={styles.progressLabels}>
							<span>{i18n._(TOTAL_SO_FAR_DESCRIPTOR, {total: formatUsd(state.total_cents, locale)})}</span>
							<span className={state.operator ? styles.goalReached : undefined}>
								{state.operator ? i18n._(OPERATOR_REACHED_DESCRIPTOR) : i18n._(OPERATOR_GOAL_DESCRIPTOR)}
							</span>
							<span className={state.visionary ? styles.goalReached : undefined}>
								{state.visionary ? i18n._(VISIONARY_REACHED_DESCRIPTOR) : i18n._(VISIONARY_GOAL_DESCRIPTOR)}
							</span>
						</div>
					</div>
				)}
				{ownUnavailable && (
					<p className={styles.note} role="status" data-flx="user.subscriptions-tab.supporter.own-unavailable-note">
						{i18n._(OWN_UNAVAILABLE_DESCRIPTOR)}
					</p>
				)}
				{!ownUnavailable && (
					<>
						<div className={styles.presets} data-flx="user.subscriptions-tab.supporter.presets">
							{PRESET_AMOUNTS_CENTS.filter((preset) => preset <= maxCents).map((preset) => (
								<Button
									key={preset}
									small
									variant={amountCents === preset ? 'primary' : 'secondary'}
									fitContent
									onClick={() => setAmount(String(preset / 100))}
									data-flx={`user.subscriptions-tab.supporter.preset-${preset / 100}`}
								>
									{formatUsd(preset, locale)}
								</Button>
							))}
						</div>
						<div className={styles.fields}>
							<div className={styles.amountField}>
								<Input
									label={i18n._(AMOUNT_LABEL_DESCRIPTOR)}
									value={amount}
									onChange={(event) => setAmount(event.target.value)}
									inputMode="decimal"
									autoComplete="off"
									placeholder={i18n._(AMOUNT_PLACEHOLDER_DESCRIPTOR)}
									error={amountError}
									data-flx="user.subscriptions-tab.supporter.amount-input"
								/>
							</div>
							<div className={styles.commentField}>
								<Input
									label={i18n._(COMMENT_LABEL_DESCRIPTOR)}
									value={comment}
									onChange={(event) => setComment(event.target.value)}
									maxLength={500}
									autoComplete="off"
									placeholder={i18n._(COMMENT_PLACEHOLDER_DESCRIPTOR)}
									data-flx="user.subscriptions-tab.supporter.comment-input"
								/>
							</div>
						</div>
						{days !== null && (
							<p className={styles.daysPreview} role="status" data-flx="user.subscriptions-tab.supporter.days-preview">
								{i18n._(gift ? GIFT_DAYS_PREVIEW_DESCRIPTOR : DAYS_PREVIEW_DESCRIPTOR, {
									days: formatNumber(days, locale),
								})}
							</p>
						)}
						{milestoneDescriptor && (
							<p className={styles.milestone} role="status" data-flx="user.subscriptions-tab.supporter.milestone">
								{i18n._(milestoneDescriptor)}
							</p>
						)}
						<div className={styles.actions}>
							<Button
								variant="primary"
								fitContent
								disabled={checkoutDisabled}
								submitting={loadingCheckout}
								onClick={() => {
									if (validAmountCents !== null) {
										void handleCheckout(validAmountCents, gift, comment.trim());
									}
								}}
								data-flx="user.subscriptions-tab.supporter.button.checkout"
							>
								{gift ? <Trans>Buy gift days</Trans> : <Trans>Become a Supporter</Trans>}
							</Button>
						</div>
						{purchaseBlockedNote && (
							<p className={styles.note} data-flx="user.subscriptions-tab.supporter.purchase-blocked-note">
								{purchaseBlockedNote}
							</p>
						)}
					</>
				)}
				<p className={styles.finePrint}>
					{gift ? (
						<Trans>
							Days are calculated on the amount before tax. Gift codes do not expire, but a refunded or disputed payment
							cancels its code. You finish your purchase on Polar's secure checkout page.
						</Trans>
					) : (
						<Trans>
							Days and totals are calculated on the amount before tax. If a payment is refunded, its days and total are
							removed again. You finish your purchase on Polar's secure checkout page.
						</Trans>
					)}
				</p>
				{gift ? (
					<p className={styles.finePrint}>{i18n._(GIFT_CAP_NOTE_DESCRIPTOR, {max: formatUsd(maxCents, locale)})}</p>
				) : (
					!ownUnavailable && <p className={styles.finePrint}>{i18n._(CAPPED_NOTE_DESCRIPTOR)}</p>
				)}
			</div>
		</SettingsSection>
	);
});
