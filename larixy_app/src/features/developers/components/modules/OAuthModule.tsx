// SPDX-License-Identifier: AGPL-3.0-or-later

import {ConfirmModal} from '@app/features/app/components/dialogs/ConfirmModal';
import type {DeveloperApplication} from '@app/features/devtools/models/DeveloperApplication';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import {writeClipboardText} from '@app/features/ui/commands/TextCopyCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {Checkbox} from '@app/features/ui/checkbox/Checkbox';
import {Combobox, type ComboboxOption} from '@app/features/ui/components/form/FormCombobox';
import {Input} from '@app/features/ui/components/form/FormInput';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import styles from '@app/features/developers/components/DeveloperPortal.module.css';
import {
	COPIED_DESCRIPTOR,
	CopyField,
	Field,
	ModuleHeader,
	SAVED_DESCRIPTOR,
	SaveRow,
	SectionCard,
} from '@app/features/developers/components/DeveloperShared';
import DeveloperPortalState from '@app/features/developers/state/DeveloperPortalState';
import {canEditApplication, permissionDecimalFromKeys} from '@app/features/developers/utils/DeveloperPortalUtils';
import {getAllBotPermissions} from '@app/features/permissions/utils/PermissionUtils';
import ThreadGuilds from '@app/features/threads/state/ThreadGuilds';
import {REGENERATE_DESCRIPTOR} from '@app/features/user/utils/UserMessageDescriptors';
import {pushApiErrorModal} from '@app/lib/forms';
import {OAuth2Scopes} from '@larixy/constants/src/OAuth2Constants';
import {msg} from '@lingui/core/macro';
import {Trans, useLingui} from '@lingui/react/macro';
import {CopyIcon, PlusIcon, TrashIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useMemo, useState} from 'react';

const TITLE_DESCRIPTOR = msg({
	message: 'OAuth2',
	comment: 'Developer portal module title.',
});
const SUBTITLE_DESCRIPTOR = msg({
	message: 'Credentials, redirect URIs and the authorization URL generator for user flows.',
	comment: 'Developer portal module subtitle.',
});
const CLIENT_ID_DESCRIPTOR = msg({
	message: 'Client ID',
	comment: 'Field label in the developer portal.',
});
const CLIENT_SECRET_DESCRIPTOR = msg({
	message: 'Client secret',
	comment: 'Field label in the developer portal.',
});
const SECRET_SUBTITLE_DESCRIPTOR = msg({
	message: 'Used by your server-side code to exchange authorization codes. Never ship it in a client.',
	comment: 'Card subtitle in the developer portal.',
});
const REGENERATE_SECRET_DESCRIPTOR = msg({
	message: 'Regenerate client secret?',
	comment: 'Confirmation prompt in the developer portal.',
});
const SECRET_REGENERATED_DESCRIPTOR = msg({
	message: 'Client secret regenerated. Update any code that uses the old secret.',
	comment: 'Toast in the developer portal.',
});
const COULD_NOT_REGENERATE_DESCRIPTOR = msg({
	message: "Couldn't regenerate secret",
	comment: 'Error modal title in the developer portal.',
});
const REDIRECTS_DESCRIPTOR = msg({
	message: 'Redirect URIs',
	comment: 'Card title in the developer portal.',
});
const REDIRECTS_SUBTITLE_DESCRIPTOR = msg({
	message: 'Where users land after authorizing. HTTPS is required, except for loopback addresses during development.',
	comment: 'Card subtitle in the developer portal.',
});
const ADD_REDIRECT_DESCRIPTOR = msg({
	message: 'Add redirect URI',
	comment: 'Button label in the developer portal.',
});
const CODE_GRANT_DESCRIPTOR = msg({
	message: 'Require code grant for the bot',
	comment: 'Toggle label in the developer portal.',
});
const CODE_GRANT_DESCRIPTION_DESCRIPTOR = msg({
	message: 'The bot scope must go through the full authorization code flow instead of a simplified invite.',
	comment: 'Toggle description in the developer portal.',
});
const GENERATOR_DESCRIPTOR = msg({
	message: 'Authorization URL generator',
	comment: 'Card title in the developer portal.',
});
const GENERATOR_SUBTITLE_DESCRIPTOR = msg({
	message: 'Build a link that starts the authorization flow with the scopes and permissions you pick.',
	comment: 'Card subtitle in the developer portal.',
});
const SCOPES_DESCRIPTOR = msg({
	message: 'Scopes',
	comment: 'Field label in the developer portal.',
});
const PERMISSIONS_DESCRIPTOR = msg({
	message: 'Bot permissions',
	comment: 'Field label in the developer portal.',
});
const REDIRECT_SELECT_DESCRIPTOR = msg({
	message: 'Redirect URI',
	comment: 'Field label in the developer portal.',
});
const GENERATE_DESCRIPTOR = msg({
	message: 'Generate URL',
	comment: 'Button label in the developer portal.',
});
const COPY_URL_DESCRIPTOR = msg({
	message: 'Copy URL',
	comment: 'Button label in the developer portal.',
});
const COULD_NOT_SAVE_DESCRIPTOR = msg({
	message: "Couldn't save changes",
	comment: 'Error modal title in the developer portal.',
});
const COULD_NOT_GENERATE_DESCRIPTOR = msg({
	message: "Couldn't generate the URL",
	comment: 'Error modal title in the developer portal.',
});
const READ_ONLY_DESCRIPTOR = msg({
	message: 'Your role in the owning team is read-only, so you cannot change these settings.',
	comment: 'Notice in the developer portal.',
});

interface OAuthModuleProps {
	application: DeveloperApplication;
}

export const OAuthModule: React.FC<OAuthModuleProps> = observer(({application}) => {
	const {i18n} = useLingui();
	const store = DeveloperPortalState;
	const editable = canEditApplication(application.my_role);
	const [clientSecret, setClientSecret] = useState<string | null>(application.client_secret ?? null);
	const [rotating, setRotating] = useState(false);
	const [redirects, setRedirects] = useState<Array<string>>(
		application.redirect_uris.length > 0 ? [...application.redirect_uris] : [''],
	);
	const [codeGrant, setCodeGrant] = useState(application.bot_require_code_grant);
	const [saving, setSaving] = useState(false);
	const [genScopes, setGenScopes] = useState<Record<string, boolean>>({identify: true});
	const [genPermissions, setGenPermissions] = useState<Record<string, boolean>>({});
	const [genRedirect, setGenRedirect] = useState<string>('');
	const [generatedUrl, setGeneratedUrl] = useState('');
	const [generating, setGenerating] = useState(false);

	const botPermissionsList = useMemo(
		() => getAllBotPermissions(i18n, {threads: ThreadGuilds.anyActive}),
		[i18n.locale],
	);
	const redirectOptions: Array<ComboboxOption<string>> = useMemo(
		() =>
			Array.from(new Set(redirects.map((uri) => uri.trim()).filter(Boolean))).map((uri) => ({
				value: uri,
				label: uri,
			})),
		[redirects],
	);

	const dirty =
		redirects.map((uri) => uri.trim()).filter(Boolean).join(',') !== application.redirect_uris.join(',') ||
		codeGrant !== application.bot_require_code_grant;

	const handleDiscard = () => {
		setRedirects(application.redirect_uris.length > 0 ? [...application.redirect_uris] : ['']);
		setCodeGrant(application.bot_require_code_grant);
	};

	const handleSave = async () => {
		setSaving(true);
		try {
			const patch: Record<string, unknown> = {};
			const normalized = redirects.map((uri) => uri.trim()).filter(Boolean);
			if (normalized.join(',') !== application.redirect_uris.join(',')) patch.redirect_uris = normalized;
			if (codeGrant !== application.bot_require_code_grant) patch.bot_require_code_grant = codeGrant;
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

	const handleRegenerateSecret = async () => {
		setRotating(true);
		try {
			const secret = await store.resetClientSecret(application.id);
			if (secret) {
				setClientSecret(secret);
			}
			ToastCommands.createToast({type: 'success', children: i18n._(SECRET_REGENERATED_DESCRIPTOR)});
		} catch (err) {
			pushApiErrorModal(i18n, err, i18n._(COULD_NOT_REGENERATE_DESCRIPTOR));
		} finally {
			setRotating(false);
		}
	};

	const confirmRegenerateSecret = () => {
		ModalCommands.push(
			modal(() => (
				<ConfirmModal
					title={i18n._(REGENERATE_SECRET_DESCRIPTOR)}
					description={
						<Trans>Regenerating will invalidate the current secret. Update any code that uses the old value.</Trans>
					}
					primaryText={i18n._(REGENERATE_DESCRIPTOR)}
					primaryVariant="danger"
					onPrimary={handleRegenerateSecret}
				/>
			)),
		);
	};

	const handleGenerate = async () => {
		setGenerating(true);
		try {
			const scopes = Object.entries(genScopes)
				.filter(([, enabled]) => enabled)
				.map(([scope]) => scope);
			const url = await store.generateAuthorizationUrl(application.id, {
				scope: scopes.length > 0 ? scopes.join(' ') : undefined,
				permissions: scopes.includes('bot') ? (permissionDecimalFromKeys(genPermissions) ?? undefined) : undefined,
				redirect_uri: genRedirect.trim() ? genRedirect.trim() : undefined,
			});
			setGeneratedUrl(url);
		} catch (err) {
			pushApiErrorModal(i18n, err, i18n._(COULD_NOT_GENERATE_DESCRIPTOR));
		} finally {
			setGenerating(false);
		}
	};

	const handleCopyUrl = async () => {
		if (!generatedUrl) return;
		await writeClipboardText(generatedUrl);
		ToastCommands.createToast({type: 'success', children: i18n._(COPIED_DESCRIPTOR)});
	};

	return (
		<>
			<ModuleHeader title={i18n._(TITLE_DESCRIPTOR)} subtitle={i18n._(SUBTITLE_DESCRIPTOR)} />
			{!editable ? <div className={styles.errorText}>{i18n._(READ_ONLY_DESCRIPTOR)}</div> : null}
			<SectionCard title={i18n._(CLIENT_SECRET_DESCRIPTOR)} subtitle={i18n._(SECRET_SUBTITLE_DESCRIPTOR)}>
				<div className={styles.fieldStack}>
					<CopyField label={i18n._(CLIENT_ID_DESCRIPTOR)} value={application.id} />
					<CopyField
						label={i18n._(CLIENT_SECRET_DESCRIPTOR)}
						value={clientSecret ?? ''}
						sensitive
						placeholder={'•'.repeat(48)}
					/>
					{editable ? (
						<div className={styles.btnRow}>
							<Button variant="danger" compact submitting={rotating} onClick={confirmRegenerateSecret}>
								{i18n._(REGENERATE_DESCRIPTOR)}
							</Button>
						</div>
					) : null}
				</div>
			</SectionCard>
			<SectionCard title={i18n._(REDIRECTS_DESCRIPTOR)} subtitle={i18n._(REDIRECTS_SUBTITLE_DESCRIPTOR)}>
				<div className={styles.fieldStack}>
					{redirects.map((uri, index) => (
						<div key={index} className={styles.inputRow}>
							<div className={styles.inputRowGrow}>
								<Input
									value={uri}
									onChange={(event) => {
										const next = [...redirects];
										next[index] = event.target.value;
										setRedirects(next);
									}}
									placeholder="https://example.com/oauth/callback"
									disabled={!editable}
								/>
							</div>
							{editable ? (
								<Button
									variant="secondary"
									compact
									onClick={() => {
										const next = redirects.filter((_, entryIndex) => entryIndex !== index);
										setRedirects(next.length > 0 ? next : ['']);
									}}
								>
									<TrashIcon size={15} />
								</Button>
							) : null}
						</div>
					))}
					{editable ? (
						<div className={styles.btnRow}>
							<Button variant="secondary" compact onClick={() => setRedirects([...redirects, ''])}>
								<PlusIcon size={15} /> {i18n._(ADD_REDIRECT_DESCRIPTOR)}
							</Button>
						</div>
					) : null}
					<Switch
						label={i18n._(CODE_GRANT_DESCRIPTOR)}
						description={i18n._(CODE_GRANT_DESCRIPTION_DESCRIPTOR)}
						value={codeGrant}
						onChange={setCodeGrant}
						disabled={!editable}
					/>
				</div>
				{editable ? <SaveRow dirty={dirty} saving={saving} onSave={handleSave} onDiscard={handleDiscard} /> : null}
			</SectionCard>
			<SectionCard title={i18n._(GENERATOR_DESCRIPTOR)} subtitle={i18n._(GENERATOR_SUBTITLE_DESCRIPTOR)}>
				<div className={styles.fieldStack}>
					<Field label={i18n._(SCOPES_DESCRIPTOR)}>
						<div className={styles.checkGrid}>
							{OAuth2Scopes.map((scope) => (
								<div key={scope} className={styles.checkItem}>
									<Checkbox
										checked={Boolean(genScopes[scope])}
										onChange={(value) => setGenScopes({...genScopes, [scope]: value})}
										size="small"
									>
										<span className={styles.mono}>{scope}</span>
									</Checkbox>
								</div>
							))}
						</div>
					</Field>
					{genScopes['bot'] ? (
						<Field label={i18n._(PERMISSIONS_DESCRIPTOR)}>
							<div className={styles.checkGrid}>
								{botPermissionsList.map((permission) => (
									<div key={permission.id} className={styles.checkItem}>
										<Checkbox
											checked={Boolean(genPermissions[permission.id])}
											onChange={(value) => setGenPermissions({...genPermissions, [permission.id]: value})}
											size="small"
										>
											<span>{permission.label}</span>
										</Checkbox>
									</div>
								))}
							</div>
						</Field>
					) : null}
					{redirectOptions.length > 0 ? (
						<Field label={i18n._(REDIRECT_SELECT_DESCRIPTOR)}>
							<Combobox
								options={redirectOptions}
								value={genRedirect}
								onChange={(value) => setGenRedirect(value ?? '')}
								isSearchable={false}
								isClearable
							/>
						</Field>
					) : null}
					<div className={styles.btnRow}>
						<Button variant="primary" compact submitting={generating} onClick={handleGenerate}>
							{i18n._(GENERATE_DESCRIPTOR)}
						</Button>
						{generatedUrl ? (
							<Button variant="secondary" compact onClick={handleCopyUrl}>
								<CopyIcon size={15} /> {i18n._(COPY_URL_DESCRIPTOR)}
							</Button>
						) : null}
					</div>
					{generatedUrl ? <div className={styles.urlBox}>{generatedUrl}</div> : null}
				</div>
			</SectionCard>
		</>
	);
});
