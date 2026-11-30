// SPDX-License-Identifier: AGPL-3.0-or-later

import type {DeveloperApplication} from '@app/features/devtools/models/DeveloperApplication';
import {Button} from '@app/features/ui/button/Button';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import styles from '@app/features/developers/components/DeveloperPortal.module.css';
import {
	AppAvatar,
	Chip,
	Field,
	ModuleHeader,
	SectionCard,
} from '@app/features/developers/components/DeveloperShared';
import DeveloperPortalState from '@app/features/developers/state/DeveloperPortalState';
import {canEditApplication} from '@app/features/developers/utils/DeveloperPortalUtils';
import {pushApiErrorModal} from '@app/lib/forms';
import {DirectoryListingStatuses} from '@larixy/constants/src/DeveloperConstants';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {CheckCircleIcon, XCircleIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect, useState} from 'react';

const TITLE_DESCRIPTOR = msg({
	message: 'Directory',
	comment: 'Developer portal module title.',
});
const SUBTITLE_DESCRIPTOR = msg({
	message: 'The public directory is where people discover bots. Listings are reviewed by the Larixy team before they go public.',
	comment: 'Developer portal module subtitle.',
});
const STATUS_DESCRIPTOR = msg({
	message: 'Listing status',
	comment: 'Card title in the developer portal.',
});
const STATUS_LABELS: Record<string, ReturnType<typeof msg>> = {
	draft: msg({message: 'Draft', comment: 'Directory listing status in the developer portal.'}),
	pending: msg({message: 'Pending review', comment: 'Directory listing status in the developer portal.'}),
	approved: msg({message: 'Approved', comment: 'Directory listing status in the developer portal.'}),
	rejected: msg({message: 'Rejected', comment: 'Directory listing status in the developer portal.'}),
	unlisted: msg({message: 'Unlisted', comment: 'Directory listing status in the developer portal.'}),
};
const STATUS_BODIES: Record<string, ReturnType<typeof msg>> = {
	draft: msg({
		message: 'Not submitted yet. Complete the checklist and submit when you are ready.',
		comment: 'Directory status text in the developer portal.',
	}),
	pending: msg({
		message: 'Under review by the Larixy team. You will see the decision here.',
		comment: 'Directory status text in the developer portal.',
	}),
	approved: msg({
		message: 'Your application is public in the directory.',
		comment: 'Directory status text in the developer portal.',
	}),
	rejected: msg({
		message: 'The review did not pass this time. Fix the feedback below and submit again.',
		comment: 'Directory status text in the developer portal.',
	}),
	unlisted: msg({
		message: 'You removed this application from the directory. Submit again to relist it.',
		comment: 'Directory status text in the developer portal.',
	}),
};
const REVIEW_REASON_DESCRIPTOR = msg({
	message: 'Reviewer feedback',
	comment: 'Label in the developer portal.',
});
const CHECKLIST_DESCRIPTOR = msg({
	message: 'Completeness checklist',
	comment: 'Card title in the developer portal.',
});
const CHECK_DESCRIPTION_DESCRIPTOR = msg({
	message: 'Description written',
	comment: 'Directory checklist item in the developer portal.',
});
const CHECK_TAGS_DESCRIPTOR = msg({
	message: 'At least one tag',
	comment: 'Directory checklist item in the developer portal.',
});
const CHECK_TERMS_DESCRIPTOR = msg({
	message: 'Terms of Service URL set',
	comment: 'Directory checklist item in the developer portal.',
});
const CHECK_PRIVACY_DESCRIPTOR = msg({
	message: 'Privacy Policy URL set',
	comment: 'Directory checklist item in the developer portal.',
});
const CHECK_PUBLIC_DESCRIPTOR = msg({
	message: 'Bot is public',
	comment: 'Directory checklist item in the developer portal.',
});
const SUBMIT_DESCRIPTOR = msg({
	message: 'Submit for review',
	comment: 'Button label in the developer portal.',
});
const RESUBMIT_DESCRIPTOR = msg({
	message: 'Submit again',
	comment: 'Button label in the developer portal.',
});
const UNLIST_DESCRIPTOR = msg({
	message: 'Remove from directory',
	comment: 'Button label in the developer portal.',
});
const SUBMITTED_DESCRIPTOR = msg({
	message: 'Submitted for review',
	comment: 'Toast in the developer portal.',
});
const UNLISTED_DESCRIPTOR = msg({
	message: 'Removed from the directory',
	comment: 'Toast in the developer portal.',
});
const PREVIEW_DESCRIPTOR = msg({
	message: 'Public preview',
	comment: 'Card title in the developer portal.',
});
const PREVIEW_SUBTITLE_DESCRIPTOR = msg({
	message: 'How your application appears in the directory once approved.',
	comment: 'Card subtitle in the developer portal.',
});
const COULD_NOT_SUBMIT_DESCRIPTOR = msg({
	message: "Couldn't submit the listing",
	comment: 'Error modal title in the developer portal.',
});
const COULD_NOT_UNLIST_DESCRIPTOR = msg({
	message: "Couldn't remove the listing",
	comment: 'Error modal title in the developer portal.',
});
const READ_ONLY_DESCRIPTOR = msg({
	message: 'Your role in the owning team is read-only, so you cannot change these settings.',
	comment: 'Notice in the developer portal.',
});
const VERIFIED_DESCRIPTOR = msg({
	message: 'Verified',
	comment: 'Badge label in the developer portal.',
});

interface DirectoryModuleProps {
	application: DeveloperApplication;
}

export const DirectoryModule: React.FC<DirectoryModuleProps> = observer(({application}) => {
	const {i18n} = useLingui();
	const store = DeveloperPortalState;
	const listing = store.directoryByAppId[application.id];
	const verification = store.verificationByAppId[application.id];
	const editable = canEditApplication(application.my_role);
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		void store.fetchDirectory(application.id);
		void store.fetchVerification(application.id);
	}, [application.id, store]);

	if (!listing) {
		return (
			<>
				<ModuleHeader title={i18n._(TITLE_DESCRIPTOR)} subtitle={i18n._(SUBTITLE_DESCRIPTOR)} />
				<div className={styles.emptyState}>…</div>
			</>
		);
	}

	const status = listing.status;
	const statusTone =
		status === DirectoryListingStatuses.APPROVED
			? 'green'
			: status === DirectoryListingStatuses.PENDING
				? 'amber'
				: status === DirectoryListingStatuses.REJECTED
					? 'red'
					: 'gray';
	const canSubmit =
		editable &&
		listing.complete &&
		(status === DirectoryListingStatuses.DRAFT ||
			status === DirectoryListingStatuses.REJECTED ||
			status === DirectoryListingStatuses.UNLISTED);
	const checklistItems: Array<{ok: boolean; label: string}> = [
		{ok: listing.checklist.description, label: i18n._(CHECK_DESCRIPTION_DESCRIPTOR)},
		{ok: listing.checklist.tags, label: i18n._(CHECK_TAGS_DESCRIPTOR)},
		{ok: listing.checklist.terms_of_service_url, label: i18n._(CHECK_TERMS_DESCRIPTOR)},
		{ok: listing.checklist.privacy_policy_url, label: i18n._(CHECK_PRIVACY_DESCRIPTOR)},
		{ok: listing.checklist.bot_public, label: i18n._(CHECK_PUBLIC_DESCRIPTOR)},
	];

	const handleSubmit = async () => {
		setBusy(true);
		try {
			await store.submitDirectory(application.id);
			ToastCommands.createToast({type: 'success', children: i18n._(SUBMITTED_DESCRIPTOR)});
		} catch (err) {
			pushApiErrorModal(i18n, err, i18n._(COULD_NOT_SUBMIT_DESCRIPTOR));
		} finally {
			setBusy(false);
		}
	};

	const handleUnlist = async () => {
		setBusy(true);
		try {
			await store.unlistDirectory(application.id);
			ToastCommands.createToast({type: 'success', children: i18n._(UNLISTED_DESCRIPTOR)});
		} catch (err) {
			pushApiErrorModal(i18n, err, i18n._(COULD_NOT_UNLIST_DESCRIPTOR));
		} finally {
			setBusy(false);
		}
	};

	return (
		<>
			<ModuleHeader title={i18n._(TITLE_DESCRIPTOR)} subtitle={i18n._(SUBTITLE_DESCRIPTOR)} />
			{!editable ? <div className={styles.errorText}>{i18n._(READ_ONLY_DESCRIPTOR)}</div> : null}
			<SectionCard title={i18n._(STATUS_DESCRIPTOR)}>
				<div className={styles.fieldStack}>
					<div className={styles.btnRow}>
						<Chip tone={statusTone}>{i18n._(STATUS_LABELS[status])}</Chip>
					</div>
					<p className={styles.fieldHint}>{i18n._(STATUS_BODIES[status])}</p>
					{status === DirectoryListingStatuses.REJECTED && listing.review_reason ? (
						<Field label={i18n._(REVIEW_REASON_DESCRIPTOR)}>
							<div className={styles.urlBox}>{listing.review_reason}</div>
						</Field>
					) : null}
					<div className={styles.btnRow}>
						{canSubmit ? (
							<Button variant="primary" compact submitting={busy} onClick={handleSubmit}>
								{status === DirectoryListingStatuses.DRAFT
									? i18n._(SUBMIT_DESCRIPTOR)
									: i18n._(RESUBMIT_DESCRIPTOR)}
							</Button>
						) : null}
						{editable && status === DirectoryListingStatuses.APPROVED ? (
							<Button variant="secondary" compact submitting={busy} onClick={handleUnlist}>
								{i18n._(UNLIST_DESCRIPTOR)}
							</Button>
						) : null}
					</div>
				</div>
			</SectionCard>
			<SectionCard title={i18n._(CHECKLIST_DESCRIPTOR)}>
				<div className={styles.checklist}>
					{checklistItems.map((item) => (
						<div key={item.label} className={item.ok ? styles.checkRow : `${styles.checkRow} ${styles.checkRowMuted}`}>
							{item.ok ? (
								<CheckCircleIcon size={18} style={{color: 'var(--status-online)', flexShrink: 0}} />
							) : (
								<XCircleIcon size={18} style={{flexShrink: 0}} />
							)}
							<span>{item.label}</span>
						</div>
					))}
				</div>
			</SectionCard>
			<SectionCard title={i18n._(PREVIEW_DESCRIPTOR)} subtitle={i18n._(PREVIEW_SUBTITLE_DESCRIPTOR)}>
				<div className={styles.previewCard}>
					<AppAvatar application={application} large />
					<div className={styles.appCardName}>
						{application.name}{' '}
						{verification?.verified ? <Chip tone="green">{i18n._(VERIFIED_DESCRIPTOR)}</Chip> : null}
					</div>
					{application.description ? <p className={styles.fieldHint}>{application.description}</p> : null}
					{application.tags.length > 0 ? (
						<div className={styles.tagRow}>
							{application.tags.map((tag) => (
								<span key={tag} className={styles.tag}>
									{tag}
								</span>
							))}
						</div>
					) : null}
				</div>
			</SectionCard>
		</>
	);
});
