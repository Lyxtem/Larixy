// SPDX-License-Identifier: AGPL-3.0-or-later

import type {DeveloperApplication} from '@app/features/devtools/models/DeveloperApplication';
import {Button} from '@app/features/ui/button/Button';
import {writeClipboardText} from '@app/features/ui/commands/TextCopyCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {Input} from '@app/features/ui/components/form/FormInput';
import styles from '@app/features/developers/components/DeveloperPortal.module.css';
import {getApplicationIconUrl, getBotAvatarUrl} from '@app/features/developers/utils/DeveloperPortalUtils';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {CheckIcon, CopyIcon} from '@phosphor-icons/react';
import type React from 'react';
import {useState} from 'react';

export const COPIED_DESCRIPTOR = msg({
	message: 'Copied to clipboard',
	comment: 'Toast shown after copying a value in the developer portal.',
});
export const SAVE_CHANGES_DESCRIPTOR = msg({
	message: 'Save changes',
	comment: 'Button label in the developer portal.',
});
export const DISCARD_DESCRIPTOR = msg({
	message: 'Discard',
	comment: 'Button label that discards unsaved changes in the developer portal.',
});
export const SAVED_DESCRIPTOR = msg({
	message: 'Changes saved',
	comment: 'Toast shown after saving in the developer portal.',
});

export const SectionCard: React.FC<{
	title: React.ReactNode;
	subtitle?: React.ReactNode;
	danger?: boolean;
	children: React.ReactNode;
}> = ({title, subtitle, danger, children}) => (
	<section className={danger ? `${styles.card} ${styles.cardDanger}` : styles.card}>
		<div className={styles.cardTitle}>{title}</div>
		{subtitle ? <div className={styles.cardSub}>{subtitle}</div> : null}
		{children}
	</section>
);

export const ModuleHeader: React.FC<{title: React.ReactNode; subtitle?: React.ReactNode}> = ({title, subtitle}) => (
	<div className={styles.moduleHead}>
		<h1 className={styles.moduleTitle}>{title}</h1>
		{subtitle ? <p className={styles.moduleSub}>{subtitle}</p> : null}
	</div>
);

export const Field: React.FC<{label: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode}> = ({
	label,
	hint,
	children,
}) => (
	<div className={styles.field}>
		<div className={styles.fieldLabel}>{label}</div>
		{children}
		{hint ? <div className={styles.fieldHint}>{hint}</div> : null}
	</div>
);

export const Chip: React.FC<{tone?: 'green' | 'amber' | 'red' | 'gray'; children: React.ReactNode}> = ({
	tone = 'gray',
	children,
}) => {
	const toneClass =
		tone === 'green' ? styles.chipGreen : tone === 'amber' ? styles.chipAmber : tone === 'red' ? styles.chipRed : '';
	return <span className={`${styles.chip} ${toneClass}`}>{children}</span>;
};

export const AppAvatar: React.FC<{application: DeveloperApplication; large?: boolean; medium?: boolean}> = ({
	application,
	large,
	medium,
}) => {
	const iconUrl = getApplicationIconUrl(application);
	const botAvatarUrl = getBotAvatarUrl(application);
	const src = iconUrl || botAvatarUrl;
	const className = large ? styles.appCardIcon : medium ? styles.appHeadIcon : styles.appDot;
	if (src) {
		return (
			<span className={className}>
				<img src={src} alt="" />
			</span>
		);
	}
	return <span className={className}>{application.name.charAt(0).toUpperCase() || '?'}</span>;
};

export const CopyField: React.FC<{
	label: string;
	value: string;
	sensitive?: boolean;
	placeholder?: string;
}> = ({label, value, sensitive, placeholder}) => {
	const {i18n} = useLingui();
	const [copied, setCopied] = useState(false);
	const handleCopy = async () => {
		if (!value) return;
		await writeClipboardText(value);
		setCopied(true);
		ToastCommands.createToast({type: 'success', children: i18n._(COPIED_DESCRIPTOR)});
		setTimeout(() => setCopied(false), 2000);
	};
	return (
		<div className={styles.inputRow}>
			<div className={styles.inputRowGrow}>
				<Input label={label} value={value} readOnly sensitive={sensitive} placeholder={placeholder ?? ''} />
			</div>
			<Button variant="secondary" compact onClick={handleCopy} disabled={!value}>
				{copied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
			</Button>
		</div>
	);
};

export const SaveRow: React.FC<{
	dirty: boolean;
	saving: boolean;
	onSave: () => void;
	onDiscard: () => void;
}> = ({dirty, saving, onSave, onDiscard}) => {
	const {i18n} = useLingui();
	if (!dirty) {
		return null;
	}
	return (
		<div className={styles.saveRow}>
			<Button variant="secondary" compact onClick={onDiscard} disabled={saving}>
				{i18n._(DISCARD_DESCRIPTOR)}
			</Button>
			<Button variant="primary" compact onClick={onSave} submitting={saving}>
				{i18n._(SAVE_CHANGES_DESCRIPTOR)}
			</Button>
		</div>
	);
};
