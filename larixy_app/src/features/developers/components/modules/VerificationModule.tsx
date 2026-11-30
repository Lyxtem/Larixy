// SPDX-License-Identifier: AGPL-3.0-or-later

import type {DeveloperApplication} from '@app/features/devtools/models/DeveloperApplication';
import styles from '@app/features/developers/components/DeveloperPortal.module.css';
import {Chip, ModuleHeader, SectionCard} from '@app/features/developers/components/DeveloperShared';
import DeveloperPortalState from '@app/features/developers/state/DeveloperPortalState';
import {formatCount, formatDate} from '@app/features/developers/utils/DeveloperPortalUtils';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {CheckCircleIcon, ShieldCheckIcon, XCircleIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect} from 'react';

const TITLE_DESCRIPTOR = msg({
	message: 'Verification',
	comment: 'Developer portal module title.',
});
const SUBTITLE_DESCRIPTOR = msg({
	message: 'Verification by activity, not by documents. Grow your bot and the badge follows.',
	comment: 'Developer portal module subtitle.',
});
const VERIFIED_DESCRIPTOR = msg({
	message: 'Verified',
	comment: 'Badge label in the developer portal.',
});
const VERIFIED_ON_DESCRIPTOR = msg({
	message: 'Verified on',
	comment: 'Label in the developer portal. The date follows this text.',
});
const VERIFIED_BODY_DESCRIPTOR = msg({
	message:
		'This application is verified. The verified badge shows next to it in the directory, and the owner holds the developer badge.',
	comment: 'Text in the developer portal.',
});
const PROGRESS_DESCRIPTOR = msg({
	message: 'Progress',
	comment: 'Card title in the developer portal.',
});
const SERVERS_SUFFIX_DESCRIPTOR = msg({
	message: 'servers',
	comment: 'Suffix for a server count in the developer portal. The count is shown before this word.',
});
const REMAINING_DESCRIPTOR = msg({
	message: 'servers to go',
	comment: 'Suffix in the developer portal. The remaining count is shown before this text.',
});
const CHECK_REACH_DESCRIPTOR = msg({
	message: 'Reach the server threshold',
	comment: 'Checklist item in the developer portal.',
});
const CHECK_BADGE_DESCRIPTOR = msg({
	message: 'Developer badge granted to the owner',
	comment: 'Checklist item in the developer portal.',
});
const CHECK_BADGE_PENDING_DESCRIPTOR = msg({
	message: 'The developer badge is granted to the owner when the application verifies.',
	comment: 'Checklist item in the developer portal.',
});
const HOW_DESCRIPTOR = msg({
	message: 'How it works',
	comment: 'Card title in the developer portal.',
});
const HOW_BODY_DESCRIPTOR = msg({
	message:
		'No forms, no ID documents, no review queue. When your bot is a member of enough real servers, verification is granted automatically and stays even if the count later dips.',
	comment: 'Text in the developer portal.',
});

interface VerificationModuleProps {
	application: DeveloperApplication;
}

export const VerificationModule: React.FC<VerificationModuleProps> = observer(({application}) => {
	const {i18n} = useLingui();
	const store = DeveloperPortalState;
	const verification = store.verificationByAppId[application.id];

	useEffect(() => {
		void store.fetchVerification(application.id);
	}, [application.id, store]);

	const percent = verification
		? Math.min(100, Math.round((verification.guild_count / Math.max(verification.threshold, 1)) * 100))
		: 0;
	const remaining = verification ? Math.max(0, verification.threshold - verification.guild_count) : 0;

	return (
		<>
			<ModuleHeader title={i18n._(TITLE_DESCRIPTOR)} subtitle={i18n._(SUBTITLE_DESCRIPTOR)} />
			{!verification ? (
				<div className={styles.emptyState}>…</div>
			) : verification.verified ? (
				<SectionCard
					title={
						<>
							<ShieldCheckIcon size={18} /> {application.name}
						</>
					}
				>
					<div className={styles.fieldStack}>
						<div className={styles.btnRow}>
							<Chip tone="green">{i18n._(VERIFIED_DESCRIPTOR)}</Chip>
							{verification.verified_at ? (
								<span className={styles.fieldHint}>
									{i18n._(VERIFIED_ON_DESCRIPTOR)} {formatDate(verification.verified_at)}
								</span>
							) : null}
						</div>
						<p className={styles.fieldHint}>{i18n._(VERIFIED_BODY_DESCRIPTOR)}</p>
						<div className={styles.checklist}>
							<div className={styles.checkRow}>
								<CheckCircleIcon size={18} style={{color: 'var(--status-online)', flexShrink: 0}} />
								<span>
									{formatCount(verification.guild_count)} {i18n._(SERVERS_SUFFIX_DESCRIPTOR)}
								</span>
							</div>
							<div className={styles.checkRow}>
								{verification.badge_granted ? (
									<CheckCircleIcon size={18} style={{color: 'var(--status-online)', flexShrink: 0}} />
								) : (
									<XCircleIcon size={18} style={{color: 'var(--status-danger)', flexShrink: 0}} />
								)}
								<span>{i18n._(CHECK_BADGE_DESCRIPTOR)}</span>
							</div>
						</div>
					</div>
				</SectionCard>
			) : (
				<SectionCard title={i18n._(PROGRESS_DESCRIPTOR)}>
					<div className={styles.fieldStack}>
						<div className={styles.btnRow} style={{justifyContent: 'space-between'}}>
							<strong style={{fontSize: 20}}>
								{formatCount(verification.guild_count)} / {formatCount(verification.threshold)}{' '}
								{i18n._(SERVERS_SUFFIX_DESCRIPTOR)}
							</strong>
							<Chip>
								{formatCount(remaining)} {i18n._(REMAINING_DESCRIPTOR)}
							</Chip>
						</div>
						<div className={styles.progressTrack}>
							<div className={styles.progressFill} style={{width: `${percent}%`}} />
						</div>
						<div className={styles.checklist}>
							<div className={styles.checkRow}>
								{verification.guild_count >= verification.threshold ? (
									<CheckCircleIcon size={18} style={{color: 'var(--status-online)', flexShrink: 0}} />
								) : (
									<XCircleIcon size={18} style={{color: 'var(--text-primary-muted)', flexShrink: 0}} />
								)}
								<span>
									{i18n._(CHECK_REACH_DESCRIPTOR)} ({formatCount(verification.threshold)})
								</span>
							</div>
							<div className={`${styles.checkRow} ${styles.checkRowMuted}`}>
								<XCircleIcon size={18} style={{flexShrink: 0}} />
								<span>{i18n._(CHECK_BADGE_PENDING_DESCRIPTOR)}</span>
							</div>
						</div>
					</div>
				</SectionCard>
			)}
			<SectionCard title={i18n._(HOW_DESCRIPTOR)}>
				<p className={styles.fieldHint}>{i18n._(HOW_BODY_DESCRIPTOR)}</p>
			</SectionCard>
		</>
	);
});
