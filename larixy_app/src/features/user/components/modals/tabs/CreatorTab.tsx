// SPDX-License-Identifier: AGPL-3.0-or-later

import {SettingsSection} from '@app/features/app/components/dialogs/shared/SettingsSection';
import {SettingsTabContainer} from '@app/features/app/components/dialogs/shared/SettingsTabLayout';
import {COPIED_DESCRIPTOR, COPY_LINK_DESCRIPTOR} from '@app/features/i18n/utils/CommonMessageDescriptors';
import * as PolarCommands from '@app/features/premium/commands/PolarCommands';
import CreatorCodeState from '@app/features/premium/state/CreatorCodeState';
import {Button} from '@app/features/ui/button/Button';
import * as TextCopyCommands from '@app/features/ui/commands/TextCopyCommands';
import {Input} from '@app/features/ui/components/form/FormInput';
import styles from '@app/features/user/components/modals/tabs/CreatorTab.module.css';
import * as LocaleUtils from '@app/features/user/utils/LocaleUtils';
import {getFormattedLongDate} from '@larixy/date_utils/src/DateFormatting';
import type {CreatorPurchasesResponse} from '@larixy/schema/src/domains/premium/PremiumSchemas';
import {msg} from '@lingui/core/macro';
import {Trans, useLingui} from '@lingui/react/macro';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect, useState} from 'react';

const SECTION_TITLE_DESCRIPTOR = msg({
	message: 'Creator',
	comment: 'Heading of the Creator settings tab, only shown to accounts with an assigned creator code.',
});
const EARN_DESCRIPTOR = msg({
	message:
		'Share your code or your link. When someone buys Premium with it, you earn {percent}% of what they pay, and they get 10% off their first purchase.',
	comment: 'Intro of the Creator settings tab; percent is the commission percent of the creator code, for example 40.',
});
const PROCESSING_UNTIL_DESCRIPTOR = msg({
	message: 'Available from {date}.',
	comment: 'Note under the processing balance in the Creator tab; date is when that money becomes available.',
});
const PURCHASES_PAID_DESCRIPTOR = msg({
	message: '{purchases} attributed purchases · {paid} already paid out.',
	comment: 'Summary line in the Creator tab; purchases is a count and paid is a US dollar amount.',
});
const PAYPAL_PLACEHOLDER_DESCRIPTOR = msg({
	message: 'PayPal email',
	comment: 'Placeholder of the PayPal email field in the Creator tab payout method section.',
});
const SAVE_DESCRIPTOR = msg({
	message: 'Save',
	comment: 'Button that saves the PayPal email in the Creator tab payout method section.',
});
const SAVED_DESCRIPTOR = msg({
	message: 'Saved. Payouts will be sent to this PayPal email.',
	comment: 'Confirmation after saving the PayPal email in the Creator tab.',
});
const SAVE_ERROR_DESCRIPTOR = msg({
	message: 'That does not look like a valid email, or saving failed. Check it and try again.',
	comment: 'Error after trying to save an invalid PayPal email in the Creator tab.',
});

const PURCHASES_TITLE_DESCRIPTOR = msg({
	message: 'Attributed purchases',
	comment: 'Heading of the attributed purchases log in the Creator tab.',
});
const PURCHASES_EMPTY_DESCRIPTOR = msg({
	message: 'No attributed purchases yet. When someone buys Premium with your code, it will show up here.',
	comment: 'Empty state of the attributed purchases log in the Creator tab.',
});
const PURCHASES_LOADING_DESCRIPTOR = msg({
	message: 'Loading purchases…',
	comment: 'Loading state of the attributed purchases log in the Creator tab.',
});
const PURCHASES_ERROR_DESCRIPTOR = msg({
	message: 'Purchases could not be loaded. Try again.',
	comment: 'Error state of the attributed purchases log in the Creator tab.',
});
const STATUS_DESCRIPTORS = {
	processing: msg({
		message: 'Processing',
		comment: 'Status of an attributed purchase whose commission is not available yet, in the Creator tab log.',
	}),
	available: msg({
		message: 'Available',
		comment: 'Status of an attributed purchase whose commission can be withdrawn, in the Creator tab log.',
	}),
	paid: msg({
		message: 'Paid',
		comment: 'Status of an attributed purchase whose commission was already paid out, in the Creator tab log.',
	}),
} as const;
const WITHDRAWABLE_FROM_DESCRIPTOR = msg({
	message: 'Withdrawable from {date}',
	comment: 'Date an attributed purchase commission can be withdrawn, in the Creator tab log.',
});
const PREVIOUS_DESCRIPTOR = msg({
	message: 'Previous',
	comment: 'Previous page button of the attributed purchases log in the Creator tab.',
});
const NEXT_DESCRIPTOR = msg({
	message: 'Next',
	comment: 'Next page button of the attributed purchases log in the Creator tab.',
});
const PAGE_DESCRIPTOR = msg({
	message: 'Page {page} of {totalPages}',
	comment: 'Page indicator of the attributed purchases log in the Creator tab.',
});
const PURCHASES_PAGE_SIZE = 10;

const TERMS_URL = 'https://larixy.xyz/creadores/terminos';

function formatUsd(cents: number): string {
	return `US$${(cents / 100).toFixed(2)}`;
}

/**
 * Log of purchases attributed to the code, newest first, ten per page:
 * purchase date, commission, status and the date it can be withdrawn.
 */
function CreatorPurchasesLog() {
	const {i18n} = useLingui();
	const [page, setPage] = useState(1);
	const [purchases, setPurchases] = useState<CreatorPurchasesResponse | null>(null);
	const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
	const load = useCallback(async (nextPage: number) => {
		setStatus('loading');
		try {
			const result = await PolarCommands.fetchCreatorPurchases(nextPage, PURCHASES_PAGE_SIZE);
			setPurchases(result);
			setPage(result.page);
			setStatus('ready');
		} catch {
			setStatus('error');
		}
	}, []);
	useEffect(() => {
		void load(1);
	}, [load]);
	let body: React.ReactNode;
	if (status === 'loading' && !purchases) {
		body = (
			<p className={styles.note} data-flx="user.creator-tab.purchases-loading">
				{i18n._(PURCHASES_LOADING_DESCRIPTOR)}
			</p>
		);
	} else if (status === 'error' && !purchases) {
		body = (
			<p className={styles.note} role="status" data-flx="user.creator-tab.purchases-error">
				{i18n._(PURCHASES_ERROR_DESCRIPTOR)}
			</p>
		);
	} else if (!purchases || purchases.total === 0) {
		body = (
			<p className={styles.note} data-flx="user.creator-tab.purchases-empty">
				{i18n._(PURCHASES_EMPTY_DESCRIPTOR)}
			</p>
		);
	} else {
		body = (
			<>
				<ul className={styles.purchaseList} data-flx="user.creator-tab.purchase-list">
					{purchases.purchases.map((purchase, index) => (
						<li
							key={`${purchase.purchased_at}-${purchase.commission_cents}-${index}`}
							className={styles.purchaseRow}
							data-flx="user.creator-tab.purchase-row"
						>
							<span className={styles.purchaseMain} data-flx="user.creator-tab.purchase-main">
								<span className={styles.purchaseAmount} data-flx="user.creator-tab.purchase-amount">
									{formatUsd(purchase.commission_cents)}
								</span>
								<span className={styles.purchaseDate} data-flx="user.creator-tab.purchase-date">
									{getFormattedLongDate(new Date(purchase.purchased_at), LocaleUtils.getCurrentLocale())}
								</span>
							</span>
							<span className={styles.purchaseMeta} data-flx="user.creator-tab.purchase-meta">
								<span
									className={`${styles.statusBadge} ${styles[`status-${purchase.status}`]}`}
									data-flx="user.creator-tab.purchase-status"
								>
									{i18n._(STATUS_DESCRIPTORS[purchase.status])}
								</span>
								<span className={styles.purchaseWithdrawable} data-flx="user.creator-tab.purchase-withdrawable">
									{i18n._(WITHDRAWABLE_FROM_DESCRIPTOR, {
										date: getFormattedLongDate(new Date(purchase.available_at), LocaleUtils.getCurrentLocale()),
									})}
								</span>
							</span>
						</li>
					))}
				</ul>
				{purchases.total_pages > 1 && (
					<div className={styles.pagination} data-flx="user.creator-tab.purchases-pagination">
						<Button
							small
							variant="secondary"
							fitContent
							disabled={purchases.page <= 1 || status === 'loading'}
							onClick={() => void load(purchases.page - 1)}
							data-flx="user.creator-tab.button.purchases-previous"
						>
							{i18n._(PREVIOUS_DESCRIPTOR)}
						</Button>
						<span className={styles.pageLabel} data-flx="user.creator-tab.purchases-page">
							{i18n._(PAGE_DESCRIPTOR, {page, totalPages: purchases.total_pages})}
						</span>
						<Button
							small
							variant="secondary"
							fitContent
							disabled={purchases.page >= purchases.total_pages || status === 'loading'}
							onClick={() => void load(purchases.page + 1)}
							data-flx="user.creator-tab.button.purchases-next"
						>
							{i18n._(NEXT_DESCRIPTOR)}
						</Button>
					</div>
				)}
			</>
		);
	}
	return (
		<div className={styles.purchasesLog} data-flx="user.creator-tab.purchases-log">
			<p className={styles.codeLabel} data-flx="user.creator-tab.purchases-title">
				{i18n._(PURCHASES_TITLE_DESCRIPTOR)}
			</p>
			{body}
		</div>
	);
}

/**
 * The creator's own code and earnings. This tab only appears in settings
 * when the account has a creator code (see CreatorCodeState); the field
 * for using someone else's code stays in Subscriptions.
 *
 * Balances mirror the program terms: commission becomes available 20 days
 * after each purchase, and manual payouts go to the saved PayPal email
 * once the available balance reaches US$20, with no fixed payout date.
 */
const CreatorTab = observer(function CreatorTab() {
	const {i18n} = useLingui();
	const summary = CreatorCodeState.summary;
	const [copied, setCopied] = useState(false);
	const [paypalEmail, setPaypalEmail] = useState('');
	const [emailTouched, setEmailTouched] = useState(false);
	const [saving, setSaving] = useState(false);
	const [saveStatus, setSaveStatus] = useState<'idle' | 'saved' | 'error'>('idle');
	useEffect(() => {
		CreatorCodeState.ensureLoaded();
		void CreatorCodeState.refresh();
	}, []);
	useEffect(() => {
		if (!emailTouched && summary?.paypal_email) {
			setPaypalEmail(summary.paypal_email);
		}
	}, [summary?.paypal_email, emailTouched]);
	if (!summary) {
		return (
			<SettingsTabContainer data-flx="user.creator-tab.settings-tab-container">
				<SettingsSection
					id="creator-code"
					title={i18n._(SECTION_TITLE_DESCRIPTOR)}
					data-flx="user.creator-tab.creator-code"
				>
					<p className={styles.note} data-flx="user.creator-tab.note">
						<Trans>Loading your creator code…</Trans>
					</p>
				</SettingsSection>
			</SettingsTabContainer>
		);
	}
	const shareLink = `https://larixy.xyz/app?creador=${summary.code}`;
	const handleCopyLink = async () => {
		const success = await TextCopyCommands.copy(i18n, shareLink);
		if (success) {
			setCopied(true);
			window.setTimeout(() => setCopied(false), 2000);
		}
	};
	const handleSavePayoutMethod = async () => {
		setSaving(true);
		setSaveStatus('idle');
		try {
			const saved = await PolarCommands.saveCreatorPayoutMethod(paypalEmail.trim());
			if (!saved.paypal_email) {
				setSaveStatus('error');
				return;
			}
			setPaypalEmail(saved.paypal_email);
			setEmailTouched(false);
			setSaveStatus('saved');
			await CreatorCodeState.refresh();
		} catch {
			setSaveStatus('error');
		} finally {
			setSaving(false);
		}
	};
	const nextAvailableLabel = summary.next_available_at
		? getFormattedLongDate(new Date(summary.next_available_at), LocaleUtils.getCurrentLocale())
		: null;
	const needsPaypalReminder = summary.payout_eligible && !summary.paypal_email;
	return (
		<SettingsTabContainer data-flx="user.creator-tab.settings-tab-container">
			<SettingsSection
				id="creator-code"
				title={i18n._(SECTION_TITLE_DESCRIPTOR)}
				data-flx="user.creator-tab.creator-code--2"
			>
				<p className={styles.note} data-flx="user.creator-tab.note--2">
					{i18n._(EARN_DESCRIPTOR, {percent: summary.commission_percent})}
				</p>
				{!summary.active && (
					<p className={styles.inactiveNote} data-flx="user.creator-tab.inactive-note">
						<Trans>Your code is currently deactivated, so new purchases are not attributed to you.</Trans>
					</p>
				)}
				<div className={styles.codeCard} data-flx="user.creator-tab.code-card">
					<p className={styles.codeLabel} data-flx="user.creator-tab.code-label">
						<Trans>Your creator code</Trans>
					</p>
					<p className={styles.code} data-flx="user.creator-tab.code">
						{summary.code}
					</p>
					<div className={styles.linkRow} data-flx="user.creator-tab.link-row">
						<span className={styles.link} data-flx="user.creator-tab.link">
							{shareLink}
						</span>
						<Button
							small
							variant="secondary"
							fitContent
							onClick={() => void handleCopyLink()}
							data-flx="user.creator-tab.button.copy-link"
						>
							{copied ? i18n._(COPIED_DESCRIPTOR) : i18n._(COPY_LINK_DESCRIPTOR)}
						</Button>
					</div>
				</div>
				<div className={styles.statsGrid} data-flx="user.creator-tab.stats">
					<div className={styles.statCard} data-flx="user.creator-tab.stat-card">
						<p className={styles.statLabel} data-flx="user.creator-tab.stat-label">
							<Trans>Total earned</Trans>
						</p>
						<p className={styles.statValue} data-flx="user.creator-tab.stat-value">
							{formatUsd(summary.total_cents)}
						</p>
					</div>
					<div className={styles.statCard} data-flx="user.creator-tab.stat-card--2">
						<p className={styles.statLabel} data-flx="user.creator-tab.stat-label--2">
							<Trans>Available to withdraw</Trans>
						</p>
						<p className={styles.statValue} data-flx="user.creator-tab.stat-value--2">
							{formatUsd(summary.available_cents)}
						</p>
					</div>
					<div className={styles.statCard} data-flx="user.creator-tab.stat-card--3">
						<p className={styles.statLabel} data-flx="user.creator-tab.stat-label--3">
							<Trans>Processing</Trans>
						</p>
						<p className={styles.statValue} data-flx="user.creator-tab.stat-value--3">
							{formatUsd(summary.processing_cents)}
						</p>
						{nextAvailableLabel && summary.processing_cents > 0 && (
							<p className={styles.statNote} data-flx="user.creator-tab.stat-note">
								{i18n._(PROCESSING_UNTIL_DESCRIPTOR, {date: nextAvailableLabel})}
							</p>
						)}
					</div>
				</div>
				<p className={styles.note} data-flx="user.creator-tab.note--3">
					{i18n._(PURCHASES_PAID_DESCRIPTOR, {
						purchases: summary.attributed_purchases,
						paid: formatUsd(summary.paid_cents),
					})}
				</p>
				<p className={styles.note} data-flx="user.creator-tab.note--4">
					{summary.payout_eligible ? (
						<Trans>
							Your available balance has reached US$20, so it is ready to be paid out to your PayPal. Payouts are made
							manually and there is no fixed payout date.
						</Trans>
					) : (
						<Trans>
							Commission becomes available 20 days after each purchase. Payouts are made manually to your PayPal once
							your available balance reaches US$20, with no fixed payout date.
						</Trans>
					)}
				</p>
				{needsPaypalReminder && (
					<p className={styles.inactiveNote} data-flx="user.creator-tab.paypal-reminder">
						<Trans>
							You have US$20 or more available, but no PayPal email saved yet. Add it below so we can pay you.
						</Trans>
					</p>
				)}
				<div className={styles.codeCard} data-flx="user.creator-tab.payout-method">
					<p className={styles.codeLabel} data-flx="user.creator-tab.payout-method-label">
						<Trans>Payout method</Trans>
					</p>
					<p className={styles.note} data-flx="user.creator-tab.payout-method-note">
						<Trans>PayPal is the payout method. Tell us the email where you want to receive your money.</Trans>
					</p>
					<div className={styles.linkRow} data-flx="user.creator-tab.payout-method-row">
						<Input
							value={paypalEmail}
							onChange={(event) => {
								setPaypalEmail(event.target.value);
								setEmailTouched(true);
								setSaveStatus('idle');
							}}
							maxLength={254}
							placeholder={i18n._(PAYPAL_PLACEHOLDER_DESCRIPTOR)}
							autoComplete="email"
							error={saveStatus === 'error' ? ' ' : null}
							data-flx="user.creator-tab.paypal-email-input"
						/>
						<Button
							small
							variant="primary"
							fitContent
							disabled={saving || paypalEmail.trim().length === 0}
							submitting={saving}
							onClick={() => void handleSavePayoutMethod()}
							data-flx="user.creator-tab.button.save-payout-method"
						>
							{i18n._(SAVE_DESCRIPTOR)}
						</Button>
					</div>
					{saveStatus === 'saved' && (
						<p className={styles.statNote} role="status" data-flx="user.creator-tab.payout-method-saved">
							{i18n._(SAVED_DESCRIPTOR)}
						</p>
					)}
					{saveStatus === 'error' && (
						<p className={styles.statNote} role="status" data-flx="user.creator-tab.payout-method-error">
							{i18n._(SAVE_ERROR_DESCRIPTOR)}
						</p>
					)}
				</div>
				<p className={styles.note} data-flx="user.creator-tab.note--5">
					<a
						href={TERMS_URL}
						target="_blank"
						rel="noreferrer"
						className={styles.termsLink}
						data-flx="user.creator-tab.terms-link"
					>
						<Trans>Creator program terms</Trans>
					</a>
				</p>
				<CreatorPurchasesLog />
			</SettingsSection>
		</SettingsTabContainer>
	);
});

export default CreatorTab;
