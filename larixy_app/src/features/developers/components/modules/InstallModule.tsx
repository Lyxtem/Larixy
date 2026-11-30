// SPDX-License-Identifier: AGPL-3.0-or-later

import type {DeveloperApplication} from '@app/features/devtools/models/DeveloperApplication';
import {Button} from '@app/features/ui/button/Button';
import {writeClipboardText} from '@app/features/ui/commands/TextCopyCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {Checkbox} from '@app/features/ui/checkbox/Checkbox';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import styles from '@app/features/developers/components/DeveloperPortal.module.css';
import {
	COPIED_DESCRIPTOR,
	Field,
	ModuleHeader,
	SAVED_DESCRIPTOR,
	SaveRow,
	SectionCard,
} from '@app/features/developers/components/DeveloperShared';
import DeveloperPortalState from '@app/features/developers/state/DeveloperPortalState';
import {
	canEditApplication,
	permissionDecimalFromKeys,
	permissionKeysFromDecimal,
} from '@app/features/developers/utils/DeveloperPortalUtils';
import {getAllBotPermissions} from '@app/features/permissions/utils/PermissionUtils';
import ThreadGuilds from '@app/features/threads/state/ThreadGuilds';
import {pushApiErrorModal} from '@app/lib/forms';
import {OAuth2Scopes} from '@larixy/constants/src/OAuth2Constants';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {ArrowSquareOutIcon, CopyIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect, useMemo, useState} from 'react';

const TITLE_DESCRIPTOR = msg({
	message: 'Installation',
	comment: 'Developer portal module title.',
});
const SUBTITLE_DESCRIPTOR = msg({
	message: 'Default install settings: where the application can be added and what it asks for by default.',
	comment: 'Developer portal module subtitle.',
});
const CONTEXTS_DESCRIPTOR = msg({
	message: 'Install contexts',
	comment: 'Card title in the developer portal.',
});
const GUILD_INSTALL_DESCRIPTOR = msg({
	message: 'Server install',
	comment: 'Toggle label in the developer portal.',
});
const GUILD_INSTALL_DESCRIPTION_DESCRIPTOR = msg({
	message: 'The application can be added to servers as a bot or integration.',
	comment: 'Toggle description in the developer portal.',
});
const USER_INSTALL_DESCRIPTOR = msg({
	message: 'User install',
	comment: 'Toggle label in the developer portal.',
});
const USER_INSTALL_DESCRIPTION_DESCRIPTOR = msg({
	message: 'Users can install the application on their own account and use it anywhere.',
	comment: 'Toggle description in the developer portal.',
});
const CONTEXT_REQUIRED_DESCRIPTOR = msg({
	message: 'At least one install context must stay enabled.',
	comment: 'Notice in the developer portal.',
});
const DEFAULTS_DESCRIPTOR = msg({
	message: 'Default authorization',
	comment: 'Card title in the developer portal.',
});
const DEFAULTS_SUBTITLE_DESCRIPTOR = msg({
	message: 'Scopes and permissions pre-selected when someone uses your invite link.',
	comment: 'Card subtitle in the developer portal.',
});
const SCOPES_DESCRIPTOR = msg({
	message: 'Default scopes',
	comment: 'Field label in the developer portal.',
});
const PERMISSIONS_DESCRIPTOR = msg({
	message: 'Default bot permissions',
	comment: 'Field label in the developer portal.',
});
const INVITE_DESCRIPTOR = msg({
	message: 'Invite link',
	comment: 'Card title in the developer portal.',
});
const INVITE_SUBTITLE_DESCRIPTOR = msg({
	message: 'Generated live from the saved install settings. Share it anywhere.',
	comment: 'Card subtitle in the developer portal.',
});
const COPY_LINK_DESCRIPTOR = msg({
	message: 'Copy link',
	comment: 'Button label in the developer portal.',
});
const OPEN_LINK_DESCRIPTOR = msg({
	message: 'Open link',
	comment: 'Button label in the developer portal.',
});
const COULD_NOT_SAVE_DESCRIPTOR = msg({
	message: "Couldn't save changes",
	comment: 'Error modal title in the developer portal.',
});
const READ_ONLY_DESCRIPTOR = msg({
	message: 'Your role in the owning team is read-only, so you cannot change these settings.',
	comment: 'Notice in the developer portal.',
});

interface InstallModuleProps {
	application: DeveloperApplication;
}

export const InstallModule: React.FC<InstallModuleProps> = observer(({application}) => {
	const {i18n} = useLingui();
	const store = DeveloperPortalState;
	const editable = canEditApplication(application.my_role);
	const botPermissionsList = useMemo(
		() => getAllBotPermissions(i18n, {threads: ThreadGuilds.anyActive}),
		[i18n.locale],
	);
	const [guildContext, setGuildContext] = useState(application.install.contexts.includes('guild'));
	const [userContext, setUserContext] = useState(application.install.contexts.includes('user'));
	const [scopes, setScopes] = useState<Record<string, boolean>>(() =>
		Object.fromEntries(application.install.scopes.map((scope) => [scope, true])),
	);
	const [permissions, setPermissions] = useState<Record<string, boolean>>(() =>
		permissionKeysFromDecimal(application.install.permissions, getAllBotPermissions(i18n, {threads: false})),
	);
	const [inviteUrl, setInviteUrl] = useState('');
	const [saving, setSaving] = useState(false);

	const contextsValid = guildContext || userContext;
	const dirty =
		guildContext !== application.install.contexts.includes('guild') ||
		userContext !== application.install.contexts.includes('user') ||
		Object.entries(scopes)
			.filter(([, enabled]) => enabled)
			.map(([scope]) => scope)
			.sort()
			.join(',') !==
			[...application.install.scopes].sort().join(',') ||
		permissionDecimalFromKeys(permissions) !== application.install.permissions;

	const refreshInviteUrl = async () => {
		try {
			const url = await store.generateAuthorizationUrl(application.id, {});
			setInviteUrl(url);
		} catch {
			setInviteUrl('');
		}
	};

	useEffect(() => {
		void refreshInviteUrl();
		// Refresh when the saved install settings change (the application object is replaced).
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [application.id, application.install]);

	const handleDiscard = () => {
		setGuildContext(application.install.contexts.includes('guild'));
		setUserContext(application.install.contexts.includes('user'));
		setScopes(Object.fromEntries(application.install.scopes.map((scope) => [scope, true])));
		setPermissions(permissionKeysFromDecimal(application.install.permissions, botPermissionsList));
	};

	const handleSave = async () => {
		if (!contextsValid) return;
		setSaving(true);
		try {
			const contexts: Array<'guild' | 'user'> = [];
			if (guildContext) contexts.push('guild');
			if (userContext) contexts.push('user');
			await store.updateInstallation(application.id, {
				contexts,
				scopes: Object.entries(scopes)
					.filter(([, enabled]) => enabled)
					.map(([scope]) => scope),
				permissions: permissionDecimalFromKeys(permissions),
			});
			ToastCommands.createToast({type: 'success', children: i18n._(SAVED_DESCRIPTOR)});
		} catch (err) {
			pushApiErrorModal(i18n, err, i18n._(COULD_NOT_SAVE_DESCRIPTOR));
		} finally {
			setSaving(false);
		}
	};

	const handleCopyInvite = async () => {
		if (!inviteUrl) return;
		await writeClipboardText(inviteUrl);
		ToastCommands.createToast({type: 'success', children: i18n._(COPIED_DESCRIPTOR)});
	};

	return (
		<>
			<ModuleHeader title={i18n._(TITLE_DESCRIPTOR)} subtitle={i18n._(SUBTITLE_DESCRIPTOR)} />
			{!editable ? <div className={styles.errorText}>{i18n._(READ_ONLY_DESCRIPTOR)}</div> : null}
			<SectionCard title={i18n._(CONTEXTS_DESCRIPTOR)}>
				<Switch
					label={i18n._(GUILD_INSTALL_DESCRIPTOR)}
					description={i18n._(GUILD_INSTALL_DESCRIPTION_DESCRIPTOR)}
					value={guildContext}
					onChange={setGuildContext}
					disabled={!editable}
				/>
				<Switch
					label={i18n._(USER_INSTALL_DESCRIPTOR)}
					description={i18n._(USER_INSTALL_DESCRIPTION_DESCRIPTOR)}
					value={userContext}
					onChange={setUserContext}
					disabled={!editable}
				/>
				{!contextsValid ? <div className={styles.errorText}>{i18n._(CONTEXT_REQUIRED_DESCRIPTOR)}</div> : null}
			</SectionCard>
			<SectionCard title={i18n._(DEFAULTS_DESCRIPTOR)} subtitle={i18n._(DEFAULTS_SUBTITLE_DESCRIPTOR)}>
				<div className={styles.fieldStack}>
					<Field label={i18n._(SCOPES_DESCRIPTOR)}>
						<div className={styles.checkGrid}>
							{OAuth2Scopes.map((scope) => (
								<div key={scope} className={styles.checkItem}>
									<Checkbox
										checked={Boolean(scopes[scope])}
										onChange={(value) => setScopes({...scopes, [scope]: value})}
										size="small"
										disabled={!editable}
									>
										<span className={styles.mono}>{scope}</span>
									</Checkbox>
								</div>
							))}
						</div>
					</Field>
					<Field label={i18n._(PERMISSIONS_DESCRIPTOR)}>
						<div className={styles.checkGrid}>
							{botPermissionsList.map((permission) => (
								<div key={permission.id} className={styles.checkItem}>
									<Checkbox
										checked={Boolean(permissions[permission.id])}
										onChange={(value) => setPermissions({...permissions, [permission.id]: value})}
										size="small"
										disabled={!editable}
									>
										<span>{permission.label}</span>
									</Checkbox>
								</div>
							))}
						</div>
					</Field>
				</div>
				{editable ? (
					<SaveRow dirty={dirty && contextsValid} saving={saving} onSave={handleSave} onDiscard={handleDiscard} />
				) : null}
			</SectionCard>
			<SectionCard title={i18n._(INVITE_DESCRIPTOR)} subtitle={i18n._(INVITE_SUBTITLE_DESCRIPTOR)}>
				<div className={styles.fieldStack}>
					{inviteUrl ? <div className={styles.urlBox}>{inviteUrl}</div> : <div className={styles.urlBox}>…</div>}
					<div className={styles.btnRow}>
						<Button variant="primary" compact onClick={handleCopyInvite} disabled={!inviteUrl}>
							<CopyIcon size={15} /> {i18n._(COPY_LINK_DESCRIPTOR)}
						</Button>
						{inviteUrl ? (
							<a href={inviteUrl} target="_blank" rel="noreferrer" style={{textDecoration: 'none'}}>
								<Button variant="secondary" compact>
									<ArrowSquareOutIcon size={15} /> {i18n._(OPEN_LINK_DESCRIPTOR)}
								</Button>
							</a>
						) : null}
					</div>
				</div>
			</SectionCard>
		</>
	);
});
