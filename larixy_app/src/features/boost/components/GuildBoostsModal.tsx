// SPDX-License-Identifier: AGPL-3.0-or-later

import {ConfirmModal} from '@app/features/app/components/dialogs/ConfirmModal';
import {GuildSettingsModal} from '@app/features/app/components/dialogs/LoadableSettingsModals';
import * as Modal from '@app/features/app/components/dialogs/Modal';
import * as BoostCommands from '@app/features/boost/commands/BoostCommands';
import {BoostIcon} from '@app/features/boost/components/BoostIcon';
import {BoostPurchaseModal} from '@app/features/boost/components/BoostPurchaseModal';
import styles from '@app/features/boost/components/GuildBoostsModal.module.css';
import {ServerTagChip} from '@app/features/boost/components/ServerTagChip';
import BoostState from '@app/features/boost/state/BoostState';
import {daysUntil, slotCanMove} from '@app/features/boost/utils/BoostFormatting';
import type {Guild} from '@app/features/guild/models/Guild';
import Guilds from '@app/features/guild/state/Guilds';
import Permission from '@app/features/permissions/state/Permission';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {Input} from '@app/features/ui/components/form/FormInput';
import Users from '@app/features/user/state/Users';
import * as LocaleUtils from '@app/features/user/utils/LocaleUtils';
import * as FormUtils from '@app/lib/forms';
import {BOOST_TAG_REQUIRED_COUNT, BOOST_VANITY_REQUIRED_COUNT} from '@larixy/constants/src/BoostConstants';
import {Permissions} from '@larixy/constants/src/ChannelConstants';
import {getFormattedLongDate} from '@larixy/date_utils/src/DateFormatting';
import {msg} from '@lingui/core/macro';
import {Trans, useLingui} from '@lingui/react/macro';
import {CheckIcon, LinkIcon, SparkleIcon, TagIcon, UsersIcon} from '@phosphor-icons/react';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import {type ReactNode, useCallback, useEffect, useState} from 'react';

const TITLE_DESCRIPTOR = msg({
	message: 'Server boosts',
	comment: 'Title of the guild boosts modal, opened from the guild menu and the goal pill under the banner.',
});
const LEVELS_DESCRIPTOR = msg({
	message: 'Levels',
	comment: 'Heading of the boost levels section inside the guild boosts modal.',
});
const SUBTITLE_DESCRIPTOR = msg({
	message: 'Every boost counts: at {tagCount} your server unlocks its tag and at {vanityCount} its custom link.',
	comment: 'Subtitle under the Levels heading in the guild boosts modal. tagCount and vanityCount are boost counts.',
});
const LEVEL_TAG_NAME_DESCRIPTOR = msg({
	message: 'Level 1 · {count} boosts',
	comment: 'Name of the first boost level card; count is the boosts it needs.',
});
const LEVEL_VANITY_NAME_DESCRIPTOR = msg({
	message: 'Level 2 · {count} boosts',
	comment: 'Name of the second boost level card; count is the boosts it needs.',
});
const ENABLED_DESCRIPTOR = msg({
	message: 'Enabled',
	comment: 'Footer of a boost level card the guild has already reached, shown with a check mark.',
});
const MISSING_DESCRIPTOR = msg({
	message: '{count, plural, one {You need # more boost} other {You need # more boosts}}',
	comment: 'Footer of a boost level card the guild has not reached yet; count is how many boosts are missing.',
});
const IN_GRACE_DESCRIPTOR = msg({
	message: 'In grace · {count, plural, one {# day left} other {# days left}}',
	comment: 'Footer of the vanity level card while the vanity is in its grace period; count is days left.',
});
const BOOSTERS_DESCRIPTOR = msg({
	message: 'Boosters',
	comment: 'Heading of the list of members boosting the guild, in the guild boosts modal.',
});
const NO_BOOSTERS_DESCRIPTOR = msg({
	message: 'Nobody is boosting this server yet. Be the first.',
	comment: 'Empty state of the boosters list in the guild boosts modal.',
});
const BOOSTING_SINCE_DESCRIPTOR = msg({
	message: 'Boosting since {date}',
	comment: 'Line under a booster name in the guild boosts modal; date is when they applied the boost.',
});
const BOOST_THIS_SERVER_DESCRIPTOR = msg({
	message: 'Boost this server',
	comment: 'Primary button in the guild boosts modal that applies a free boost or buys one for this guild.',
});
const MOVE_COOLDOWN_DESCRIPTOR = msg({
	message:
		'Your included boost can change server in {count, plural, one {# day} other {# days}}. You can still buy an extra boost for this server right now.',
	comment: 'Note in the guild boosts modal while the 3-day move cooldown runs; count is days left.',
});
const BUY_EXTRA_DESCRIPTOR = msg({
	message: 'Buy an extra boost',
	comment:
		'Secondary button in the guild boosts modal that opens the purchase screen even when a free boost can be applied.',
});
const HERO_COUNT_DESCRIPTOR = msg({
	message: '{count, plural, one {# boost} other {# boosts}} · goal {goal}',
	comment: 'Hero line in the guild boosts modal with current count and vanity goal.',
});
const TAG_TEXT_PLACEHOLDER_DESCRIPTOR = msg({
	message: 'Tag text (up to 4 letters)',
	comment: 'Placeholder of the server tag text field in the guild boosts modal.',
});
const TAG_ICON_PLACEHOLDER_DESCRIPTOR = msg({
	message: 'Emoji',
	comment: 'Placeholder of the server tag emoji field in the guild boosts modal.',
});
const SAVE_TAG_DESCRIPTOR = msg({
	message: 'Save tag',
	comment: 'Button that saves the server tag configuration in the guild boosts modal.',
});
const TAG_SAVED_DESCRIPTOR = msg({
	message: 'Server tag saved.',
	comment: 'Toast after saving the server tag in the guild boosts modal.',
});
const TAG_KEPT_DESCRIPTOR = msg({
	message: 'Your tag configuration is kept. It will paint again when the server is back at {count} boosts.',
	comment: 'Note in the guild boosts modal when the guild dropped below the tag level; count is the tag level.',
});
const WEAR_TAG_DESCRIPTOR = msg({
	message: 'Wear this tag',
	comment: 'Button in the guild boosts modal to show this guild tag next to your name.',
});
const STOP_WEARING_TAG_DESCRIPTOR = msg({
	message: 'Stop wearing this tag',
	comment: 'Button in the guild boosts modal to stop showing this guild tag next to your name.',
});
const VANITY_ACTIVE_DESCRIPTOR = msg({
	message: 'Your custom link is larixy.xyz/{code}.',
	comment: 'Line in the guild boosts modal showing the claimed vanity code.',
});
const VANITY_NONE_DESCRIPTOR = msg({
	message: 'No custom link claimed yet.',
	comment: 'Line in the guild boosts modal when the vanity is unlocked but no code is claimed.',
});
const VANITY_GRACE_DESCRIPTOR = msg({
	message:
		'The server dropped below {count} boosts. The custom link stays for {days, plural, one {# more day} other {# more days}}; getting back to {count} cancels the grace.',
	comment: 'Warning in the guild boosts modal while the vanity grace period runs.',
});
const VANITY_RESERVED_DESCRIPTOR = msg({
	message:
		'The custom link is closed, but its code stays reserved for this server until {date}. Getting back to {count} boosts before then reopens the same link.',
	comment: 'Note in the guild boosts modal while the vanity code is reserved after grace; date is the reserve end.',
});
const GRACE_AVAILABLE_DESCRIPTOR = msg({
	message: 'This month’s boost grace was already used. It becomes available again on {date}.',
	comment: 'Note in the guild boosts modal when the one-grace-every-30-days budget is spent; date is when it returns.',
});
const CONFIGURE_VANITY_DESCRIPTOR = msg({
	message: 'Configure custom link',
	comment: 'Button in the guild boosts modal that opens the existing vanity settings tab.',
});
const BOOST_APPLIED_DESCRIPTOR = msg({
	message: 'Boost applied. Thank you for supporting this server.',
	comment: 'Toast after applying a boost to the guild from the guild boosts modal.',
});
const MOVE_CONFIRM_TITLE_DESCRIPTOR = msg({
	message: 'Move your boost here?',
	comment: 'Title of the confirmation modal when moving a boost from another guild.',
});
const MOVE_CONFIRM_BODY_DESCRIPTOR = msg({
	message: 'Your boost will move from {fromGuild} to {toGuild}. You can change server again in 3 days.',
	comment: 'Body of the move-boost confirmation; fromGuild and toGuild are guild names.',
});

const TAG_ICON_PRESETS = ['🔥', '⭐', '🌙', '⚡', '💎', '🍥', '🎮', '🌸'];

interface GuildBoostsModalProps {
	guild: Guild;
	'data-flx'?: string;
}

/**
 * "Mejoras del servidor": the levels screen. Two level cards (tag at
 * 3, vanity at 7) joined by a segmented progress bar, the boosters
 * list, tag configuration, vanity state and the boost button. Visible
 * to every member; configuring tag/vanity requires MANAGE_GUILD.
 */
export const GuildBoostsModal = observer(function GuildBoostsModal({guild}: GuildBoostsModalProps) {
	const {i18n} = useLingui();
	const summary = BoostState.guildBoosts[guild.id] ?? null;
	const userBoosts = BoostState.userBoosts;
	const canManageGuild = Permission.can(Permissions.MANAGE_GUILD, {guildId: guild.id});
	const [loading, setLoading] = useState(summary == null);
	const [busy, setBusy] = useState(false);
	const [tagText, setTagText] = useState('');
	const [tagIcon, setTagIcon] = useState('');
	useEffect(() => {
		let cancelled = false;
		void Promise.allSettled([BoostCommands.fetchGuildBoosts(guild.id), BoostCommands.fetchUserBoosts()]).then(() => {
			if (!cancelled) setLoading(false);
		});
		return () => {
			cancelled = true;
		};
	}, [guild.id]);
	useEffect(() => {
		if (summary?.tag.text != null) setTagText(summary.tag.text);
		if (summary?.tag.icon != null) setTagIcon(summary.tag.icon);
	}, [summary?.tag.text, summary?.tag.icon]);

	const runAction = useCallback(
		async (action: () => Promise<void>, successMessage?: string) => {
			setBusy(true);
			try {
				await action();
				if (successMessage) ToastCommands.success(successMessage);
			} catch (error) {
				// Show the API's real reason (cooldown, membership, ...)
				// instead of a generic failure the user cannot act on.
				ToastCommands.error(FormUtils.extractErrorMessage(i18n, error));
			} finally {
				setBusy(false);
			}
		},
		[i18n],
	);

	const count = summary?.boost_count ?? 0;
	const tagUnlocked = count >= BOOST_TAG_REQUIRED_COUNT;
	const vanityUnlocked = count >= BOOST_VANITY_REQUIRED_COUNT;
	const graceDays = summary?.vanity_grace_until ? daysUntil(summary.vanity_grace_until) : null;
	const inGrace = graceDays != null && !vanityUnlocked;
	const freeSlot = userBoosts?.boosts.find((slot) => slot.guild_id == null && slotCanMove(slot.can_move_at));
	const movableSlot = userBoosts?.boosts.find(
		(slot) => slot.guild_id != null && slot.guild_id !== guild.id && slotCanMove(slot.can_move_at),
	);
	const cooldownSlot = userBoosts?.boosts.find((slot) => slot.guild_id !== guild.id && !slotCanMove(slot.can_move_at));
	const buyUnavailable = !freeSlot && !movableSlot && userBoosts != null && !userBoosts.boost_available;
	const wearingThisTag = userBoosts?.primary_guild_id === guild.id && userBoosts?.primary_guild_tag != null;

	const openPurchase = useCallback(() => {
		ModalCommands.push(
			modal(() => (
				<BoostPurchaseModal
					guildId={guild.id}
					guildName={guild.name}
					data-flx="boost.guild-boosts-modal.purchase-modal"
				/>
			)),
		);
	}, [guild.id, guild.name]);

	const handleBoost = useCallback(() => {
		if (freeSlot) {
			void runAction(async () => {
				await BoostCommands.moveBoostSlot(freeSlot.slot_id, guild.id);
			}, i18n._(BOOST_APPLIED_DESCRIPTOR));
			return;
		}
		if (movableSlot) {
			ModalCommands.push(
				modal(() => (
					<ConfirmModal
						title={i18n._(MOVE_CONFIRM_TITLE_DESCRIPTOR)}
						description={i18n._(MOVE_CONFIRM_BODY_DESCRIPTOR, {
							fromGuild:
								(movableSlot.guild_id && Guilds.getGuild(movableSlot.guild_id)?.name) || movableSlot.guild_id || '',
							toGuild: guild.name,
						})}
						primaryText={<Trans>Move boost</Trans>}
						onPrimary={async () => {
							await BoostCommands.moveBoostSlot(movableSlot.slot_id, guild.id);
							ToastCommands.success(i18n._(BOOST_APPLIED_DESCRIPTOR));
						}}
						data-flx="boost.guild-boosts-modal.move-confirm-modal"
					/>
				)),
			);
			return;
		}
		// No slot to apply (including while the included boost cools
		// down elsewhere): buying an extra never depends on that slot.
		openPurchase();
	}, [freeSlot, movableSlot, guild.id, guild.name, i18n, openPurchase, runAction]);

	const levelCard = (params: {
		level: 1 | 2;
		required: number;
		name: string;
		title: ReactNode;
		perks: Array<{icon: ReactNode; text: ReactNode}>;
		footer: ReactNode;
		footerTone: 'enabled' | 'missing' | 'grace';
		highlighted: boolean;
		extra?: ReactNode;
	}) => (
		<section
			className={clsx(styles.levelCard, params.highlighted && styles.levelCardHighlighted)}
			data-flx={`boost.guild-boosts-modal.level-card-${params.level}`}
		>
			<div className={styles.medallion} data-flx="boost.guild-boosts-modal.medallion">
				<BoostIcon className={styles.medallionIcon} data-flx="boost.guild-boosts-modal.rocket-icon" />
			</div>
			<p className={styles.levelName}>{params.name}</p>
			<h3 className={styles.levelTitle}>{params.title}</h3>
			<ul className={styles.perks}>
				{params.perks.map((perk, index) => (
					<li key={index} className={styles.perk}>
						<span className={styles.perkIcon} aria-hidden="true">
							{perk.icon}
						</span>
						<span>{perk.text}</span>
					</li>
				))}
			</ul>
			{params.extra}
			<p
				className={clsx(
					styles.levelFooter,
					params.footerTone === 'enabled' && styles.levelFooterEnabled,
					params.footerTone === 'grace' && styles.levelFooterGrace,
				)}
			>
				{params.footerTone === 'enabled' && (
					<CheckIcon weight="bold" className={styles.footerCheck} data-flx="boost.guild-boosts-modal.check-icon" />
				)}
				{params.footer}
			</p>
		</section>
	);

	let vanityFooter = i18n._(MISSING_DESCRIPTOR, {count: BOOST_VANITY_REQUIRED_COUNT - count});
	let vanityFooterTone: 'enabled' | 'missing' | 'grace' = 'missing';
	if (inGrace) {
		vanityFooter = i18n._(IN_GRACE_DESCRIPTOR, {count: graceDays ?? 0});
		vanityFooterTone = 'grace';
	}
	if (vanityUnlocked) {
		vanityFooter = i18n._(ENABLED_DESCRIPTOR);
		vanityFooterTone = 'enabled';
	}
	const firstSegment = Math.min(count, BOOST_TAG_REQUIRED_COUNT) / BOOST_TAG_REQUIRED_COUNT;
	const secondSegment =
		Math.max(0, Math.min(count, BOOST_VANITY_REQUIRED_COUNT) - BOOST_TAG_REQUIRED_COUNT) /
		(BOOST_VANITY_REQUIRED_COUNT - BOOST_TAG_REQUIRED_COUNT);

	const tagPanel = (
		<div className={styles.cardPanel} data-flx="boost.guild-boosts-modal.tag-panel">
			{summary?.tag.text && (
				<p className={styles.note}>
					<ServerTagChip
						tag={{guild_id: guild.id, text: summary.tag.text, icon: summary.tag.icon}}
						data-flx="boost.guild-boosts-modal.tag-preview"
					/>
				</p>
			)}
			{!tagUnlocked && summary?.tag.text && (
				<p className={styles.note}>{i18n._(TAG_KEPT_DESCRIPTOR, {count: BOOST_TAG_REQUIRED_COUNT})}</p>
			)}
			{tagUnlocked && summary?.tag.text && (
				<div className={styles.actions}>
					<Button
						small
						variant="secondary"
						fitContent
						disabled={busy}
						onClick={() =>
							void runAction(async () => {
								await BoostCommands.setPrimaryGuild(wearingThisTag ? null : guild.id);
								await BoostCommands.fetchUserBoosts();
							})
						}
						data-flx="boost.guild-boosts-modal.button.wear-tag"
					>
						{wearingThisTag ? i18n._(STOP_WEARING_TAG_DESCRIPTOR) : i18n._(WEAR_TAG_DESCRIPTOR)}
					</Button>
				</div>
			)}
			{canManageGuild && tagUnlocked && (
				<div className={styles.tagForm} data-flx="boost.guild-boosts-modal.tag-form">
					<div className={styles.tagFields}>
						<Input
							value={tagText}
							onChange={(event) => setTagText(event.target.value.toUpperCase().slice(0, 4))}
							maxLength={4}
							placeholder={i18n._(TAG_TEXT_PLACEHOLDER_DESCRIPTOR)}
							autoComplete="off"
							data-flx="boost.guild-boosts-modal.tag-text-input"
						/>
						<Input
							value={tagIcon}
							onChange={(event) => setTagIcon(event.target.value.slice(0, 16))}
							maxLength={16}
							placeholder={i18n._(TAG_ICON_PLACEHOLDER_DESCRIPTOR)}
							autoComplete="off"
							data-flx="boost.guild-boosts-modal.tag-icon-input"
						/>
					</div>
					<div className={styles.tagPresets} data-flx="boost.guild-boosts-modal.tag-presets">
						{TAG_ICON_PRESETS.map((preset) => (
							<button
								key={preset}
								type="button"
								className={clsx(styles.tagPreset, tagIcon === preset && styles.tagPresetSelected)}
								onClick={() => setTagIcon(preset)}
								data-flx="boost.guild-boosts-modal.tag-preset"
							>
								{preset}
							</button>
						))}
					</div>
					<div className={styles.actions}>
						<Button
							small
							variant="primary"
							fitContent
							disabled={busy || tagText.trim().length === 0}
							onClick={() =>
								void runAction(async () => {
									await BoostCommands.configureGuildTag(guild.id, tagText.trim(), tagIcon.trim() || null);
								}, i18n._(TAG_SAVED_DESCRIPTOR))
							}
							data-flx="boost.guild-boosts-modal.button.save-tag"
						>
							{i18n._(SAVE_TAG_DESCRIPTOR)}
						</Button>
					</div>
				</div>
			)}
		</div>
	);
	const vanityPanel = (
		<div className={styles.cardPanel} data-flx="boost.guild-boosts-modal.vanity-panel">
			{inGrace && (
				<p className={clsx(styles.note, styles.noteGrace)}>
					{i18n._(VANITY_GRACE_DESCRIPTOR, {
						count: BOOST_VANITY_REQUIRED_COUNT,
						days: graceDays ?? 0,
					})}
				</p>
			)}
			{!vanityUnlocked && summary?.vanity_reserved_until && (
				<p className={clsx(styles.note, styles.noteGrace)}>
					{i18n._(VANITY_RESERVED_DESCRIPTOR, {
						count: BOOST_VANITY_REQUIRED_COUNT,
						date: getFormattedLongDate(new Date(summary.vanity_reserved_until), LocaleUtils.getCurrentLocale()),
					})}
				</p>
			)}
			{summary?.grace_available_at && (
				<p className={styles.note}>
					{i18n._(GRACE_AVAILABLE_DESCRIPTOR, {
						date: getFormattedLongDate(new Date(summary.grace_available_at), LocaleUtils.getCurrentLocale()),
					})}
				</p>
			)}
			<p className={styles.note}>
				{guild.vanityURLCode
					? i18n._(VANITY_ACTIVE_DESCRIPTOR, {code: guild.vanityURLCode})
					: i18n._(VANITY_NONE_DESCRIPTOR)}
			</p>
			{canManageGuild && (vanityUnlocked || inGrace || guild.vanityURLCode) && (
				<div className={styles.actions}>
					<Button
						small
						variant="secondary"
						fitContent
						onClick={() =>
							ModalCommands.push(
								modal(
									() => (
										<GuildSettingsModal
											guildId={guild.id}
											initialTab="vanity_url"
											data-flx="boost.guild-boosts-modal.guild-settings-modal"
										/>
									),
									'guild-settings',
								),
							)
						}
						data-flx="boost.guild-boosts-modal.button.configure-vanity"
					>
						{i18n._(CONFIGURE_VANITY_DESCRIPTOR)}
					</Button>
				</div>
			)}
		</div>
	);

	return (
		<Modal.Root size="large" data-flx="boost.guild-boosts-modal.modal-root">
			<Modal.Header title={i18n._(TITLE_DESCRIPTOR)} data-flx="boost.guild-boosts-modal.modal-header" />
			<Modal.Content data-flx="boost.guild-boosts-modal.modal-content">
				<div className={styles.container} data-flx="boost.guild-boosts-modal.container">
					<div className={styles.hero} data-flx="boost.guild-boosts-modal.hero">
						<BoostIcon className={styles.heroRocket} data-flx="boost.guild-boosts-modal.hero-rocket" />
						<div>
							<h2 className={styles.heading}>{guild.name}</h2>
							<p className={styles.heroCount}>
								{i18n._(HERO_COUNT_DESCRIPTOR, {count, goal: BOOST_VANITY_REQUIRED_COUNT})}
							</p>
						</div>
					</div>
					<h2 className={styles.heading}>{i18n._(LEVELS_DESCRIPTOR)}</h2>
					<p className={styles.subtitle}>
						{i18n._(SUBTITLE_DESCRIPTOR, {
							tagCount: BOOST_TAG_REQUIRED_COUNT,
							vanityCount: BOOST_VANITY_REQUIRED_COUNT,
						})}
					</p>
					{loading && summary == null ? (
						<p className={styles.note}>
							<Trans>Loading boosts…</Trans>
						</p>
					) : (
						<>
							<div className={styles.progressTrack} aria-hidden="true" data-flx="boost.guild-boosts-modal.progress">
								<div className={styles.progressSegment}>
									<div className={styles.progressFill} style={{width: `${firstSegment * 100}%`}} />
								</div>
								<div className={styles.progressSegment}>
									<div className={styles.progressFill} style={{width: `${secondSegment * 100}%`}} />
								</div>
							</div>
							<div className={styles.levels}>
								{levelCard({
									level: 1,
									required: BOOST_TAG_REQUIRED_COUNT,
									name: i18n._(LEVEL_TAG_NAME_DESCRIPTOR, {count: BOOST_TAG_REQUIRED_COUNT}),
									title: <Trans>Server tag</Trans>,
									perks: [
										{
											icon: <TagIcon data-flx="boost.guild-boosts-modal.tag-icon" />,
											text: <Trans>A tag next to the name of members who wear it</Trans>,
										},
										{
											icon: <SparkleIcon data-flx="boost.guild-boosts-modal.sparkle-icon" />,
											text: <Trans>Configurable text and icon</Trans>,
										},
										{
											icon: <UsersIcon data-flx="boost.guild-boosts-modal.users-icon" />,
											text: <Trans>Visible in messages and the member list</Trans>,
										},
									],
									footer: tagUnlocked
										? i18n._(ENABLED_DESCRIPTOR)
										: i18n._(MISSING_DESCRIPTOR, {count: BOOST_TAG_REQUIRED_COUNT - count}),
									footerTone: tagUnlocked ? 'enabled' : 'missing',
									highlighted: !tagUnlocked,
									extra: tagPanel,
								})}
								{levelCard({
									level: 2,
									required: BOOST_VANITY_REQUIRED_COUNT,
									name: i18n._(LEVEL_VANITY_NAME_DESCRIPTOR, {count: BOOST_VANITY_REQUIRED_COUNT}),
									title: <Trans>Custom link</Trans>,
									perks: [
										{
											icon: <LinkIcon data-flx="boost.guild-boosts-modal.link-icon" />,
											text: <Trans>A custom invite link: larixy.xyz/yourname</Trans>,
										},
										{
											icon: <BoostIcon size={18} data-flx="boost.guild-boosts-modal.rocket-icon--2" />,
											text: <Trans>Kept while the server holds the level</Trans>,
										},
										{
											icon: <CheckIcon data-flx="boost.guild-boosts-modal.check-icon--2" />,
											text: <Trans>14 days of grace if boosts drop</Trans>,
										},
									],
									footer: vanityFooter,
									footerTone: vanityFooterTone,
									highlighted: tagUnlocked && !vanityUnlocked,
									extra: vanityPanel,
								})}
							</div>

							<div className={styles.boostAction} data-flx="boost.guild-boosts-modal.boost-action">
								<Button
									variant="primary"
									onClick={handleBoost}
									disabled={busy || buyUnavailable}
									data-flx="boost.guild-boosts-modal.button.boost"
								>
									<BoostIcon size={20} data-flx="boost.guild-boosts-modal.button.rocket-icon" />
									{i18n._(BOOST_THIS_SERVER_DESCRIPTOR)}
								</Button>
								{(freeSlot || movableSlot) && userBoosts?.boost_available && (
									<Button
										variant="secondary"
										fitContent
										disabled={busy}
										onClick={openPurchase}
										data-flx="boost.guild-boosts-modal.button.buy-extra"
									>
										<BoostIcon size={20} data-flx="boost.guild-boosts-modal.button.buy-extra-rocket" />
										{i18n._(BUY_EXTRA_DESCRIPTOR)}
									</Button>
								)}
								{!freeSlot && !movableSlot && cooldownSlot?.can_move_at && (
									<p className={styles.note}>
										{i18n._(MOVE_COOLDOWN_DESCRIPTOR, {count: daysUntil(cooldownSlot.can_move_at)})}
									</p>
								)}
							</div>

							<section className={styles.section} data-flx="boost.guild-boosts-modal.boosters">
								<h3 className={styles.sectionTitle}>{i18n._(BOOSTERS_DESCRIPTOR)}</h3>
								{summary == null || summary.boosters.length === 0 ? (
									<p className={styles.note}>{i18n._(NO_BOOSTERS_DESCRIPTOR)}</p>
								) : (
									<ul className={styles.boosterList}>
										{summary.boosters.map((booster, index) => {
											const user = Users.getUser(booster.user_id);
											return (
												<li key={`${booster.user_id}-${index}`} className={styles.booster}>
													<span className={styles.boosterName}>{user?.displayName ?? booster.user_id}</span>
													{booster.applied_at && (
														<span className={styles.boosterSince}>
															{i18n._(BOOSTING_SINCE_DESCRIPTOR, {
																date: getFormattedLongDate(
																	new Date(booster.applied_at),
																	LocaleUtils.getCurrentLocale(),
																),
															})}
														</span>
													)}
												</li>
											);
										})}
									</ul>
								)}
							</section>
						</>
					)}
				</div>
			</Modal.Content>
		</Modal.Root>
	);
});
