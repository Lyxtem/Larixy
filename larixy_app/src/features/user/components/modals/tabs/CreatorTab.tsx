// SPDX-License-Identifier: AGPL-3.0-or-later

import {SettingsSection} from '@app/features/app/components/dialogs/shared/SettingsSection';
import {SettingsTabContainer} from '@app/features/app/components/dialogs/shared/SettingsTabLayout';
import {COPIED_DESCRIPTOR, COPY_LINK_DESCRIPTOR} from '@app/features/i18n/utils/CommonMessageDescriptors';
import CreatorCodeState from '@app/features/premium/state/CreatorCodeState';
import {Button} from '@app/features/ui/button/Button';
import * as TextCopyCommands from '@app/features/ui/commands/TextCopyCommands';
import styles from '@app/features/user/components/modals/tabs/CreatorTab.module.css';
import {msg} from '@lingui/core/macro';
import {Trans, useLingui} from '@lingui/react/macro';
import {observer} from 'mobx-react-lite';
import {useEffect, useState} from 'react';

const SECTION_TITLE_DESCRIPTOR = msg({
	message: 'Creator',
	comment: 'Heading of the Creator settings tab, only shown to accounts with an assigned creator code.',
});

function formatUsd(cents: number): string {
	return `US$${(cents / 100).toFixed(2)}`;
}

/**
 * The creator's own code and earnings. This tab only appears in settings
 * when the account has a creator code (see CreatorCodeState); the field
 * for using someone else's code stays in Subscriptions.
 */
const CreatorTab = observer(function CreatorTab() {
	const {i18n} = useLingui();
	const summary = CreatorCodeState.summary;
	const [copied, setCopied] = useState(false);
	useEffect(() => {
		CreatorCodeState.ensureLoaded();
		void CreatorCodeState.refresh();
	}, []);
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
	return (
		<SettingsTabContainer data-flx="user.creator-tab.settings-tab-container">
			<SettingsSection
				id="creator-code"
				title={i18n._(SECTION_TITLE_DESCRIPTOR)}
				data-flx="user.creator-tab.creator-code--2"
			>
				<p className={styles.note} data-flx="user.creator-tab.note--2">
					<Trans>
						Share your code or your link. When someone buys Premium with it, you earn {summary.commission_percent}% of
						what they pay, and they get 10% off their first purchase.
					</Trans>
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
							<Trans>Attributed purchases</Trans>
						</p>
						<p className={styles.statValue} data-flx="user.creator-tab.stat-value">
							{summary.attributed_purchases}
						</p>
					</div>
					<div className={styles.statCard} data-flx="user.creator-tab.stat-card--2">
						<p className={styles.statLabel} data-flx="user.creator-tab.stat-label--2">
							<Trans>Total earned</Trans>
						</p>
						<p className={styles.statValue} data-flx="user.creator-tab.stat-value--2">
							{formatUsd(summary.total_cents)}
						</p>
					</div>
					<div className={styles.statCard} data-flx="user.creator-tab.stat-card--3">
						<p className={styles.statLabel} data-flx="user.creator-tab.stat-label--3">
							<Trans>Pending payout</Trans>
						</p>
						<p className={styles.statValue} data-flx="user.creator-tab.stat-value--3">
							{formatUsd(summary.pending_cents)}
						</p>
					</div>
					<div className={styles.statCard} data-flx="user.creator-tab.stat-card--4">
						<p className={styles.statLabel} data-flx="user.creator-tab.stat-label--4">
							<Trans>Already paid</Trans>
						</p>
						<p className={styles.statValue} data-flx="user.creator-tab.stat-value--4">
							{formatUsd(summary.paid_cents)}
						</p>
					</div>
				</div>
				<p className={styles.note} data-flx="user.creator-tab.note--3">
					{summary.payout_eligible ? (
						<Trans>
							Your pending balance has reached US$20, so it is ready to be paid out. Payouts are made manually; we will
							contact you to arrange yours.
						</Trans>
					) : (
						<Trans>Payouts are made manually once your pending balance reaches US$20.</Trans>
					)}
				</p>
			</SettingsSection>
		</SettingsTabContainer>
	);
});

export default CreatorTab;
