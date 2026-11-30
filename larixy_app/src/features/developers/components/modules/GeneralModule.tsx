// SPDX-License-Identifier: AGPL-3.0-or-later

import type {DeveloperApplication} from '@app/features/devtools/models/DeveloperApplication';
import {Button} from '@app/features/ui/button/Button';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {Input, Textarea} from '@app/features/ui/components/form/FormInput';
import styles from '@app/features/developers/components/DeveloperPortal.module.css';
import type {DeveloperModuleId} from '@app/features/developers/components/DeveloperSidebar';
import {
	AppAvatar,
	CopyField,
	Field,
	ModuleHeader,
	SAVED_DESCRIPTOR,
	SaveRow,
	SectionCard,
} from '@app/features/developers/components/DeveloperShared';
import DeveloperPortalState from '@app/features/developers/state/DeveloperPortalState';
import {canEditApplication} from '@app/features/developers/utils/DeveloperPortalUtils';
import {pushApiErrorModal} from '@app/lib/forms';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {PlusIcon, XIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useState} from 'react';

const TITLE_DESCRIPTOR = msg({
	message: 'General information',
	comment: 'Developer portal module title.',
});
const SUBTITLE_DESCRIPTOR = msg({
	message: 'The public identity of your application: how it looks in invites, the directory and authorization screens.',
	comment: 'Developer portal module subtitle.',
});
const APPLICATION_ID_DESCRIPTOR = msg({
	message: 'Application ID',
	comment: 'Field label in the developer portal.',
});
const ICON_DESCRIPTOR = msg({
	message: 'Icon',
	comment: 'Field label in the developer portal.',
});
const UPLOAD_ICON_DESCRIPTOR = msg({
	message: 'Upload icon',
	comment: 'Button label in the developer portal.',
});
const REMOVE_ICON_DESCRIPTOR = msg({
	message: 'Remove icon',
	comment: 'Button label in the developer portal.',
});
const ICON_HINT_DESCRIPTOR = msg({
	message: 'Shown next to your application name everywhere. Square images work best.',
	comment: 'Field hint in the developer portal.',
});
const NAME_DESCRIPTOR = msg({
	message: 'Name',
	comment: 'Field label in the developer portal.',
});
const DESCRIPTION_DESCRIPTOR = msg({
	message: 'Description',
	comment: 'Field label in the developer portal.',
});
const DESCRIPTION_PLACEHOLDER_DESCRIPTOR = msg({
	message: 'What does your application do?',
	comment: 'Placeholder in the developer portal.',
});
const TAGS_DESCRIPTOR = msg({
	message: 'Tags',
	comment: 'Field label in the developer portal.',
});
const TAG_PLACEHOLDER_DESCRIPTOR = msg({
	message: 'Add a tag and press Enter',
	comment: 'Placeholder in the developer portal.',
});
const TAGS_HINT_DESCRIPTOR = msg({
	message: 'Up to 5 tags. They help people find your application in the directory.',
	comment: 'Field hint in the developer portal.',
});
const TERMS_DESCRIPTOR = msg({
	message: 'Terms of Service URL',
	comment: 'Field label in the developer portal.',
});
const PRIVACY_DESCRIPTOR = msg({
	message: 'Privacy Policy URL',
	comment: 'Field label in the developer portal.',
});
const OWNER_DESCRIPTOR = msg({
	message: 'Owner',
	comment: 'Card title in the developer portal.',
});
const OWNER_PERSONAL_DESCRIPTOR = msg({
	message: 'This application belongs to your personal account. Transfer it to a team from the Teams module.',
	comment: 'Text in the developer portal.',
});
const OWNER_TEAM_DESCRIPTOR = msg({
	message: 'This application belongs to a team. Manage members and ownership from the Teams module.',
	comment: 'Text in the developer portal.',
});
const OPEN_TEAMS_DESCRIPTOR = msg({
	message: 'Open Teams module',
	comment: 'Button label in the developer portal.',
});
const READ_ONLY_DESCRIPTOR = msg({
	message: 'Your role in the owning team is read-only, so you cannot change these settings.',
	comment: 'Notice in the developer portal.',
});
const COULD_NOT_SAVE_DESCRIPTOR = msg({
	message: "Couldn't save changes",
	comment: 'Error modal title in the developer portal.',
});

interface GeneralModuleProps {
	application: DeveloperApplication;
	onGoModule: (module: DeveloperModuleId) => void;
}

export const GeneralModule: React.FC<GeneralModuleProps> = observer(({application, onGoModule}) => {
	const {i18n} = useLingui();
	const store = DeveloperPortalState;
	const editable = canEditApplication(application.my_role);
	const [name, setName] = useState(application.name);
	const [description, setDescription] = useState(application.description ?? '');
	const [tags, setTags] = useState<Array<string>>(application.tags);
	const [tagInput, setTagInput] = useState('');
	const [termsUrl, setTermsUrl] = useState(application.terms_of_service_url ?? '');
	const [privacyUrl, setPrivacyUrl] = useState(application.privacy_policy_url ?? '');
	const [pendingIcon, setPendingIcon] = useState<string | null>(null);
	const [iconCleared, setIconCleared] = useState(false);
	const [iconInputKey, setIconInputKey] = useState(0);
	const [saving, setSaving] = useState(false);

	const dirty =
		name !== application.name ||
		description !== (application.description ?? '') ||
		tags.join(',') !== application.tags.join(',') ||
		termsUrl !== (application.terms_of_service_url ?? '') ||
		privacyUrl !== (application.privacy_policy_url ?? '') ||
		pendingIcon !== null ||
		iconCleared;

	const handleDiscard = () => {
		setName(application.name);
		setDescription(application.description ?? '');
		setTags(application.tags);
		setTermsUrl(application.terms_of_service_url ?? '');
		setPrivacyUrl(application.privacy_policy_url ?? '');
		setPendingIcon(null);
		setIconCleared(false);
	};

	const handleIconFile = (event: React.ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];
		if (!file) return;
		const reader = new FileReader();
		reader.onload = () => {
			if (typeof reader.result === 'string') {
				setPendingIcon(reader.result);
				setIconCleared(false);
			}
		};
		reader.readAsDataURL(file);
		setIconInputKey((key) => key + 1);
	};

	const addTag = () => {
		const tag = tagInput.trim().toLowerCase();
		if (!tag || tags.includes(tag) || tags.length >= 5) {
			return;
		}
		setTags([...tags, tag]);
		setTagInput('');
	};

	const handleSave = async () => {
		setSaving(true);
		try {
			if (pendingIcon !== null || iconCleared) {
				await store.updateIcon(application.id, iconCleared ? null : pendingIcon);
				setPendingIcon(null);
				setIconCleared(false);
			}
			const patch: Record<string, unknown> = {};
			if (name.trim() !== application.name) patch.name = name.trim();
			if (description !== (application.description ?? '')) patch.description = description.trim() || null;
			if (tags.join(',') !== application.tags.join(',')) patch.tags = tags;
			if (termsUrl !== (application.terms_of_service_url ?? '')) patch.terms_of_service_url = termsUrl.trim() || null;
			if (privacyUrl !== (application.privacy_policy_url ?? '')) {
				patch.privacy_policy_url = privacyUrl.trim() || null;
			}
			if (Object.keys(patch).length > 0) {
				await store.updateApplication(application.id, patch);
			}
			ToastCommands.createToast({type: 'success', children: i18n._(SAVED_DESCRIPTOR)});
		} catch (err) {
			pushApiErrorModal(i18n, err, i18n._(COULD_NOT_SAVE_DESCRIPTOR));
		} finally {
			setSaving(false);
		}
	};

	return (
		<>
			<ModuleHeader title={i18n._(TITLE_DESCRIPTOR)} subtitle={i18n._(SUBTITLE_DESCRIPTOR)} />
			{!editable ? <div className={styles.errorText}>{i18n._(READ_ONLY_DESCRIPTOR)}</div> : null}
			<SectionCard title={application.name}>
				<div className={styles.fieldStack}>
					<CopyField label={i18n._(APPLICATION_ID_DESCRIPTOR)} value={application.id} />
					<Field label={i18n._(ICON_DESCRIPTOR)} hint={i18n._(ICON_HINT_DESCRIPTOR)}>
						<div className={styles.btnRow}>
							{pendingIcon && !iconCleared ? (
								<span className={styles.appCardIcon}>
									<img src={pendingIcon} alt="" />
								</span>
							) : iconCleared ? (
								<span className={styles.appCardIcon}>{application.name.charAt(0).toUpperCase()}</span>
							) : (
								<AppAvatar application={application} large />
							)}
							<label className={styles.sideNewButton} style={{width: 'auto', marginTop: 0}}>
								<PlusIcon size={15} />
								{i18n._(UPLOAD_ICON_DESCRIPTOR)}
								<input
									key={iconInputKey}
									type="file"
									accept="image/*"
									style={{display: 'none'}}
									disabled={!editable}
									onChange={handleIconFile}
								/>
							</label>
							{(application.icon || pendingIcon) && !iconCleared ? (
								<Button
									variant="secondary"
									compact
									disabled={!editable}
									onClick={() => {
										setIconCleared(true);
										setPendingIcon(null);
									}}
								>
									{i18n._(REMOVE_ICON_DESCRIPTOR)}
								</Button>
							) : null}
						</div>
					</Field>
					<Field label={i18n._(NAME_DESCRIPTOR)}>
						<Input value={name} onChange={(event) => setName(event.target.value)} maxLength={100} disabled={!editable} />
					</Field>
					<Textarea
						label={i18n._(DESCRIPTION_DESCRIPTOR)}
						value={description}
						onChange={(event) => setDescription(event.target.value)}
						placeholder={i18n._(DESCRIPTION_PLACEHOLDER_DESCRIPTOR)}
						minRows={3}
						maxRows={6}
						maxLength={1000}
						disabled={!editable}
					/>
					<Field label={i18n._(TAGS_DESCRIPTOR)} hint={i18n._(TAGS_HINT_DESCRIPTOR)}>
						<div className={styles.tagRow}>
							{tags.map((tag) => (
								<span key={tag} className={styles.tag}>
									{tag}{' '}
									{editable ? (
										<button
											type="button"
											aria-label={tag}
											style={{
												background: 'none',
												border: 'none',
												cursor: 'pointer',
												color: 'inherit',
												padding: 0,
												verticalAlign: 'middle',
											}}
											onClick={() => setTags(tags.filter((entry) => entry !== tag))}
										>
											<XIcon size={11} />
										</button>
									) : null}
								</span>
							))}
						</div>
						{editable && tags.length < 5 ? (
							<Input
								value={tagInput}
								onChange={(event) => setTagInput(event.target.value)}
								placeholder={i18n._(TAG_PLACEHOLDER_DESCRIPTOR)}
								maxLength={32}
								onKeyDown={(event) => {
									if (event.key === 'Enter') {
										event.preventDefault();
										addTag();
									}
								}}
								onBlur={addTag}
							/>
						) : null}
					</Field>
					<Field label={i18n._(TERMS_DESCRIPTOR)}>
						<Input
							value={termsUrl}
							onChange={(event) => setTermsUrl(event.target.value)}
							placeholder="https://example.com/terms"
							disabled={!editable}
						/>
					</Field>
					<Field label={i18n._(PRIVACY_DESCRIPTOR)}>
						<Input
							value={privacyUrl}
							onChange={(event) => setPrivacyUrl(event.target.value)}
							placeholder="https://example.com/privacy"
							disabled={!editable}
						/>
					</Field>
				</div>
				{editable ? <SaveRow dirty={dirty} saving={saving} onSave={handleSave} onDiscard={handleDiscard} /> : null}
			</SectionCard>
			<SectionCard title={i18n._(OWNER_DESCRIPTOR)}>
				<p className={styles.cardSub} style={{marginBottom: 12}}>
					{application.team_id ? i18n._(OWNER_TEAM_DESCRIPTOR) : i18n._(OWNER_PERSONAL_DESCRIPTOR)}
				</p>
				<Button variant="secondary" compact onClick={() => onGoModule('teams')}>
					{i18n._(OPEN_TEAMS_DESCRIPTOR)}
				</Button>
			</SectionCard>
		</>
	);
});
