// SPDX-License-Identifier: AGPL-3.0-or-later

import {ConfirmModal} from '@app/features/app/components/dialogs/ConfirmModal';
import type {DeveloperApplication} from '@app/features/devtools/models/DeveloperApplication';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {Input, Textarea} from '@app/features/ui/components/form/FormInput';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import styles from '@app/features/developers/components/DeveloperPortal.module.css';
import {
	CopyField,
	Field,
	ModuleHeader,
	SAVED_DESCRIPTOR,
	SaveRow,
	SectionCard,
} from '@app/features/developers/components/DeveloperShared';
import DeveloperPortalState from '@app/features/developers/state/DeveloperPortalState';
import {canEditApplication} from '@app/features/developers/utils/DeveloperPortalUtils';
import {AvatarUploader} from '@app/features/user/components/modals/tabs/my_profile_tab/AvatarUploader';
import {BannerUploader} from '@app/features/user/components/modals/tabs/my_profile_tab/BannerUploader';
import * as AvatarUtils from '@app/features/user/utils/AvatarUtils';
import {REGENERATE_DESCRIPTOR} from '@app/features/user/utils/UserMessageDescriptors';
import {pushApiErrorModal} from '@app/lib/forms';
import {PublicUserFlags} from '@larixy/constants/src/UserConstants';
import {msg} from '@lingui/core/macro';
import {Trans, useLingui} from '@lingui/react/macro';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useState} from 'react';

const TITLE_DESCRIPTOR = msg({
	message: 'Bot',
	comment: 'Developer portal module title.',
});
const SUBTITLE_DESCRIPTOR = msg({
	message: 'The bot user attached to this application: its profile, its behavior and its token.',
	comment: 'Developer portal module subtitle.',
});
const NO_BOT_DESCRIPTOR = msg({
	message: 'This application has no bot user.',
	comment: 'Empty state in the developer portal.',
});
const PROFILE_DESCRIPTOR = msg({
	message: 'Bot profile',
	comment: 'Card title in the developer portal.',
});
const USERNAME_DESCRIPTOR = msg({
	message: 'Username',
	comment: 'Field label in the developer portal.',
});
const DISCRIMINATOR_DESCRIPTOR = msg({
	message: 'Discriminator',
	comment: 'Field label in the developer portal.',
});
const BIO_DESCRIPTOR = msg({
	message: 'Bot bio',
	comment: 'Field label in the developer portal.',
});
const BIO_PLACEHOLDER_DESCRIPTOR = msg({
	message: 'A helpful bot that does amazing things!',
	comment: 'Placeholder in the developer portal.',
});
const BANNER_DESCRIPTOR = msg({
	message: 'Banner',
	comment: 'Field label in the developer portal.',
});
const PUBLIC_BOT_DESCRIPTOR = msg({
	message: 'Public bot',
	comment: 'Toggle label in the developer portal.',
});
const PUBLIC_BOT_DESCRIPTION_DESCRIPTOR = msg({
	message: 'Anyone can add this bot to their server. Turn it off to keep the bot private to you and your teams.',
	comment: 'Toggle description in the developer portal.',
});
const FRIENDLY_BOT_DESCRIPTOR = msg({
	message: 'Friendly bot',
	comment: 'Toggle label in the developer portal.',
});
const FRIENDLY_BOT_DESCRIPTION_DESCRIPTOR = msg({
	message: 'Allow users to send this bot friend requests.',
	comment: 'Toggle description in the developer portal.',
});
const MANUAL_APPROVAL_DESCRIPTOR = msg({
	message: 'Require manual friend approval',
	comment: 'Toggle label in the developer portal.',
});
const MANUAL_APPROVAL_DESCRIPTION_DESCRIPTOR = msg({
	message: 'Friend requests to this bot need manual approval.',
	comment: 'Toggle description in the developer portal.',
});
const TOKEN_DESCRIPTOR = msg({
	message: 'Bot token',
	comment: 'Card title in the developer portal.',
});
const TOKEN_SUBTITLE_DESCRIPTOR = msg({
	message:
		'Your token is the key to your bot. Keep it secret: anyone with it controls the bot. Regenerating invalidates the old token immediately.',
	comment: 'Card subtitle in the developer portal.',
});
const TOKEN_LABEL_DESCRIPTOR = msg({
	message: 'Token',
	comment: 'Field label in the developer portal.',
});
const REGENERATE_TOKEN_DESCRIPTOR = msg({
	message: 'Regenerate bot token?',
	comment: 'Confirmation prompt in the developer portal.',
});
const TOKEN_REGENERATED_DESCRIPTOR = msg({
	message: 'Bot token regenerated. Update any code that uses the old token.',
	comment: 'Toast in the developer portal.',
});
const COULD_NOT_REGENERATE_DESCRIPTOR = msg({
	message: "Couldn't regenerate token",
	comment: 'Error modal title in the developer portal.',
});
const COULD_NOT_SAVE_DESCRIPTOR = msg({
	message: "Couldn't save changes",
	comment: 'Error modal title in the developer portal.',
});
const READ_ONLY_DESCRIPTOR = msg({
	message: 'Your role in the owning team is read-only, so you cannot change these settings.',
	comment: 'Notice in the developer portal.',
});

const isFriendlyFlagSet = (flags?: number): boolean =>
	!!flags && (flags & PublicUserFlags.FRIENDLY_BOT) === PublicUserFlags.FRIENDLY_BOT;
const isManualApprovalFlagSet = (flags?: number): boolean =>
	!!flags && (flags & PublicUserFlags.FRIENDLY_BOT_MANUAL_APPROVAL) === PublicUserFlags.FRIENDLY_BOT_MANUAL_APPROVAL;

interface BotModuleProps {
	application: DeveloperApplication;
}

export const BotModule: React.FC<BotModuleProps> = observer(({application}) => {
	const {i18n} = useLingui();
	const store = DeveloperPortalState;
	const bot = application.bot;
	const editable = canEditApplication(application.my_role);
	const [username, setUsername] = useState(bot?.username ?? '');
	const [bio, setBio] = useState(bot?.bio ?? '');
	const [botPublic, setBotPublic] = useState(application.bot_public);
	const [friendlyBot, setFriendlyBot] = useState(isFriendlyFlagSet(bot?.flags));
	const [manualApproval, setManualApproval] = useState(isManualApprovalFlagSet(bot?.flags));
	const [pendingAvatar, setPendingAvatar] = useState<string | null>(null);
	const [avatarCleared, setAvatarCleared] = useState(false);
	const [pendingBanner, setPendingBanner] = useState<string | null>(null);
	const [bannerCleared, setBannerCleared] = useState(false);
	const [token, setToken] = useState<string | null>(bot?.token ?? null);
	const [rotating, setRotating] = useState(false);
	const [saving, setSaving] = useState(false);

	if (!bot) {
		return (
			<>
				<ModuleHeader title={i18n._(TITLE_DESCRIPTOR)} subtitle={i18n._(SUBTITLE_DESCRIPTOR)} />
				<div className={styles.emptyState}>{i18n._(NO_BOT_DESCRIPTOR)}</div>
			</>
		);
	}

	const avatarUrl = AvatarUtils.getUserAvatarURL({id: bot.id, avatar: bot.avatar}, false);
	const defaultAvatarUrl = AvatarUtils.getUserAvatarURL({id: bot.id, avatar: null}, false);
	const displayAvatarUrl = avatarCleared ? defaultAvatarUrl : (pendingAvatar ?? avatarUrl);
	const bannerUrl = bannerCleared ? '' : AvatarUtils.getUserBannerURL({id: bot.id, banner: bot.banner}, true);
	const displayBannerUrl = pendingBanner ?? bannerUrl;

	const dirty =
		username !== bot.username ||
		bio !== (bot.bio ?? '') ||
		botPublic !== application.bot_public ||
		friendlyBot !== isFriendlyFlagSet(bot.flags) ||
		manualApproval !== isManualApprovalFlagSet(bot.flags) ||
		pendingAvatar !== null ||
		avatarCleared ||
		pendingBanner !== null ||
		bannerCleared;

	const handleDiscard = () => {
		setUsername(bot.username);
		setBio(bot.bio ?? '');
		setBotPublic(application.bot_public);
		setFriendlyBot(isFriendlyFlagSet(bot.flags));
		setManualApproval(isManualApprovalFlagSet(bot.flags));
		setPendingAvatar(null);
		setAvatarCleared(false);
		setPendingBanner(null);
		setBannerCleared(false);
	};

	const handleSave = async () => {
		setSaving(true);
		try {
			if (botPublic !== application.bot_public) {
				await store.updateApplication(application.id, {bot_public: botPublic});
			}
			const botPatch: Record<string, unknown> = {};
			if (username.trim() !== bot.username) botPatch.username = username.trim();
			if (avatarCleared) botPatch.avatar = null;
			else if (pendingAvatar) botPatch.avatar = pendingAvatar;
			if (bannerCleared) botPatch.banner = null;
			else if (pendingBanner) botPatch.banner = pendingBanner;
			if (bio !== (bot.bio ?? '')) botPatch.bio = bio.trim() ? bio.trim() : null;
			let updatedFlags = bot.flags ?? 0;
			if (friendlyBot) updatedFlags |= PublicUserFlags.FRIENDLY_BOT;
			else updatedFlags &= ~PublicUserFlags.FRIENDLY_BOT;
			if (manualApproval) updatedFlags |= PublicUserFlags.FRIENDLY_BOT_MANUAL_APPROVAL;
			else updatedFlags &= ~PublicUserFlags.FRIENDLY_BOT_MANUAL_APPROVAL;
			if (updatedFlags !== (bot.flags ?? 0)) botPatch.bot_flags = updatedFlags;
			if (Object.keys(botPatch).length > 0) {
				await store.updateBotProfile(application.id, botPatch);
			}
			setPendingAvatar(null);
			setAvatarCleared(false);
			setPendingBanner(null);
			setBannerCleared(false);
			ToastCommands.createToast({type: 'success', children: i18n._(SAVED_DESCRIPTOR)});
		} catch (err) {
			pushApiErrorModal(i18n, err, i18n._(COULD_NOT_SAVE_DESCRIPTOR));
		} finally {
			setSaving(false);
		}
	};

	const handleRegenerateToken = async () => {
		setRotating(true);
		try {
			const newToken = await store.resetBotToken(application.id);
			if (newToken) {
				setToken(newToken);
			}
			ToastCommands.createToast({type: 'success', children: i18n._(TOKEN_REGENERATED_DESCRIPTOR)});
		} catch (err) {
			pushApiErrorModal(i18n, err, i18n._(COULD_NOT_REGENERATE_DESCRIPTOR));
		} finally {
			setRotating(false);
		}
	};

	const confirmRegenerateToken = () => {
		ModalCommands.push(
			modal(() => (
				<ConfirmModal
					title={i18n._(REGENERATE_TOKEN_DESCRIPTOR)}
					description={
						<Trans>Regenerating will invalidate the current token. Update any code that uses the old value.</Trans>
					}
					primaryText={i18n._(REGENERATE_DESCRIPTOR)}
					primaryVariant="danger"
					onPrimary={handleRegenerateToken}
				/>
			)),
		);
	};

	return (
		<>
			<ModuleHeader title={i18n._(TITLE_DESCRIPTOR)} subtitle={i18n._(SUBTITLE_DESCRIPTOR)} />
			{!editable ? <div className={styles.errorText}>{i18n._(READ_ONLY_DESCRIPTOR)}</div> : null}
			<SectionCard title={i18n._(PROFILE_DESCRIPTOR)}>
				<div className={styles.fieldStack}>
					<div className={styles.btnRow}>
						{displayAvatarUrl ? (
							<img
								src={displayAvatarUrl}
								alt=""
								style={{width: 64, height: 64, borderRadius: '50%', objectFit: 'cover'}}
							/>
						) : null}
						<AvatarUploader
							hasAvatar={Boolean(bot.avatar) && !avatarCleared}
							onAvatarChange={(value) => {
								setPendingAvatar(value);
								setAvatarCleared(false);
							}}
							onAvatarClear={() => {
								setPendingAvatar(null);
								setAvatarCleared(true);
							}}
							requireAnimatedAvatarEntitlement={false}
							isPerGuildProfile={false}
						/>
					</div>
					<div className={styles.inputRow}>
						<div className={styles.inputRowGrow}>
							<Field label={i18n._(USERNAME_DESCRIPTOR)}>
								<Input
									value={username}
									onChange={(event) => setUsername(event.target.value)}
									maxLength={32}
									disabled={!editable}
								/>
							</Field>
						</div>
						<div style={{width: 110}}>
							<Field label={i18n._(DISCRIMINATOR_DESCRIPTOR)}>
								<Input value={bot.discriminator} readOnly disabled />
							</Field>
						</div>
					</div>
					<Textarea
						label={i18n._(BIO_DESCRIPTOR)}
						value={bio}
						onChange={(event) => setBio(event.target.value)}
						placeholder={i18n._(BIO_PLACEHOLDER_DESCRIPTOR)}
						minRows={3}
						maxRows={6}
						maxLength={1024}
						disabled={!editable}
					/>
					<Field label={i18n._(BANNER_DESCRIPTOR)}>
						<div className={styles.fieldStack}>
							<BannerUploader
								hasBanner={Boolean(displayBannerUrl)}
								onBannerChange={(value) => {
									setPendingBanner(value);
									setBannerCleared(false);
								}}
								onBannerClear={() => {
									setPendingBanner(null);
									setBannerCleared(true);
								}}
								requireBannerEntitlement={false}
								isPerGuildProfile={false}
							/>
							{displayBannerUrl ? (
								<img
									src={displayBannerUrl}
									alt=""
									style={{width: '100%', maxHeight: 140, objectFit: 'cover', borderRadius: 8}}
								/>
							) : null}
						</div>
					</Field>
					<Switch
						label={i18n._(PUBLIC_BOT_DESCRIPTOR)}
						description={i18n._(PUBLIC_BOT_DESCRIPTION_DESCRIPTOR)}
						value={botPublic}
						onChange={setBotPublic}
						disabled={!editable}
					/>
					<Switch
						label={i18n._(FRIENDLY_BOT_DESCRIPTOR)}
						description={i18n._(FRIENDLY_BOT_DESCRIPTION_DESCRIPTOR)}
						value={friendlyBot}
						onChange={setFriendlyBot}
						disabled={!editable}
					/>
					<Switch
						label={i18n._(MANUAL_APPROVAL_DESCRIPTOR)}
						description={i18n._(MANUAL_APPROVAL_DESCRIPTION_DESCRIPTOR)}
						value={manualApproval}
						onChange={setManualApproval}
						disabled={!editable || !friendlyBot}
					/>
				</div>
				{editable ? <SaveRow dirty={dirty} saving={saving} onSave={handleSave} onDiscard={handleDiscard} /> : null}
			</SectionCard>
			<SectionCard title={i18n._(TOKEN_DESCRIPTOR)} subtitle={i18n._(TOKEN_SUBTITLE_DESCRIPTOR)}>
				<div className={styles.fieldStack}>
					<CopyField
						label={i18n._(TOKEN_LABEL_DESCRIPTOR)}
						value={token ?? ''}
						sensitive
						placeholder={'•'.repeat(48)}
					/>
					{editable ? (
						<div className={styles.btnRow}>
							<Button variant="danger" compact submitting={rotating} onClick={confirmRegenerateToken}>
								{i18n._(REGENERATE_DESCRIPTOR)}
							</Button>
						</div>
					) : null}
				</div>
			</SectionCard>
		</>
	);
});
