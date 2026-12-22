// SPDX-License-Identifier: AGPL-3.0-or-later

import {ConfirmModal} from '@app/features/app/components/dialogs/ConfirmModal';
import {SettingsSection} from '@app/features/app/components/dialogs/shared/SettingsSection';
import * as BoostCommands from '@app/features/boost/commands/BoostCommands';
import * as FormUtils from '@app/lib/forms';
import {BoostIcon} from '@app/features/boost/components/BoostIcon';
import {BoostPurchaseModal} from '@app/features/boost/components/BoostPurchaseModal';
import {ServerTagChip} from '@app/features/boost/components/ServerTagChip';
import styles from '@app/features/boost/components/UserBoostsSection.module.css';
import BoostState from '@app/features/boost/state/BoostState';
import {daysUntil, slotCanMove} from '@app/features/boost/utils/BoostFormatting';
import Guilds from '@app/features/guild/state/Guilds';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import Users from '@app/features/user/state/Users';
import * as LocaleUtils from '@app/features/user/utils/LocaleUtils';
import {BOOST_TAG_REQUIRED_COUNT, BOOST_VANITY_REQUIRED_COUNT} from '@larixy/constants/src/BoostConstants';
import {getFormattedLongDate} from '@larixy/date_utils/src/DateFormatting';
import {formatMinorUnitPrice} from '@larixy/number_utils/src/PriceFormatting';
import type {BoostSlotResponse} from '@larixy/schema/src/domains/premium/BoostSchemas';
import {msg} from '@lingui/core/macro';
import {Trans, useLingui} from '@lingui/react/macro';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import {useCallback, useEffect, useState} from 'react';

const SECTION_TITLE_DESCRIPTOR = msg({
	message: 'Boosts',
	comment: 'Heading of the boosts section in subscription settings, listing the user boost slots.',
});
const SECTION_DESCRIPTION_DESCRIPTOR = msg({
	message: 'Boosts support a server: at {tagCount} it unlocks its tag, at {vanityCount} its custom link.',
	comment: 'Description of the boosts section in subscription settings.',
});
const INCLUDED_DESCRIPTOR = msg({
	message: 'Included with Premium',
	comment: 'Label of the boost slot included with Premium, in subscription settings.',
});
const EXTRA_DESCRIPTOR = msg({
	message: 'Extra boost',
	comment: 'Label of a separately purchased boost slot, in subscription settings.',
});
const APPLIED_TO_DESCRIPTOR = msg({
	message: 'Applied to {guildName} since {date}',
	comment: 'Line under a boost slot in subscription settings; guildName and date of application.',
});
const NOT_APPLIED_DESCRIPTOR = msg({
	message: 'Not applied to any server yet.',
	comment: 'Line under a boost slot that is not applied anywhere, in subscription settings.',
});
const RENEWS_DESCRIPTOR = msg({
	message: 'Renews on {date}.',
	comment: 'Line under an extra boost slot; date is the next renewal.',
});
const CANCELS_DESCRIPTOR = msg({
	message: 'Cancels on {date}. It keeps counting until then.',
	comment: 'Line under an extra boost slot set to cancel; date is when it ends.',
});
const PAST_DUE_DESCRIPTOR = msg({
	message: 'Payment retrying. The boost keeps counting meanwhile.',
	comment: 'Line under a boost slot whose payment is past due, in subscription settings.',
});
const CHANGE_SERVER_DESCRIPTOR = msg({
	message: 'Change server',
	comment: 'Button on a boost slot that opens the server selector, in subscription settings.',
});
const APPLY_DESCRIPTOR = msg({
	message: 'Apply to a server',
	comment: 'Button on an unapplied boost slot that opens the server selector, in subscription settings.',
});
const REMOVE_DESCRIPTOR = msg({
	message: 'Remove',
	comment: 'Button that unapplies a boost slot without cancelling payment, in subscription settings.',
});
const CANCEL_EXTRA_DESCRIPTOR = msg({
	message: 'Cancel boost',
	comment: 'Button that cancels an extra boost subscription, in subscription settings.',
});
const MOVE_COOLDOWN_DESCRIPTOR = msg({
	message: 'Can change server in {count, plural, one {# day} other {# days}}.',
	comment: 'Note on a boost slot while the 3-day move cooldown runs; count is days left.',
});
const BUY_BOOST_DESCRIPTOR = msg({
	message: 'Buy a boost',
	comment: 'Button in subscription settings that starts checkout for an extra boost.',
});
const BUY_BOOST_PRICE_DESCRIPTOR = msg({
	message: '{price}/month',
	comment: 'Price label next to the buy-a-boost button; price is formatted currency.',
});
const PREMIUM_INVITE_DESCRIPTOR = msg({
	message: 'Premium includes 1 boost to support your favorite server.',
	comment: 'Invite card in the boosts section for users without Premium.',
});
const NO_BOOSTS_DESCRIPTOR = msg({
	message: 'You have no boosts yet.',
	comment: 'Empty state of the boosts section in subscription settings.',
});
const BOOST_MOVED_DESCRIPTOR = msg({
	message: 'Boost updated.',
	comment: 'Toast after applying, moving or removing a boost in subscription settings.',
});
const CANCEL_CONFIRM_TITLE_DESCRIPTOR = msg({
	message: 'Cancel this boost?',
	comment: 'Title of the confirmation modal for cancelling an extra boost.',
});
const CANCEL_CONFIRM_BODY_DESCRIPTOR = msg({
	message: 'It keeps counting until the end of the paid period, then the server loses it.',
	comment: 'Body of the cancel-extra-boost confirmation modal.',
});
const MOVE_CONFIRM_TITLE_DESCRIPTOR = msg({
	message: 'Move this boost?',
	comment: 'Title of the confirmation modal when applying or moving a boost to a server.',
});
const WEARING_TAG_DESCRIPTOR = msg({
	message: 'You wear the tag of {guildName}.',
	comment: 'Line in the boosts section showing whose server tag the user wears.',
});
const TAG_PAUSED_DESCRIPTOR = msg({
	message: 'Your chosen server tag is paused until that server is back at {count} boosts.',
	comment: 'Line in the boosts section when the chosen tag guild dropped below the tag level.',
});
const MOVE_TARGET_TAG_DESCRIPTOR = msg({
	message: '{guildName} reaches {count}: it unlocks its tag.',
	comment: 'Move-boost confirmation line when the target server reaches the tag level.',
});
const MOVE_TARGET_VANITY_DESCRIPTOR = msg({
	message: '{guildName} reaches {count}: it unlocks its custom link.',
	comment: 'Move-boost confirmation line when the target server reaches the vanity level.',
});
const MOVE_TARGET_COUNT_DESCRIPTOR = msg({
	message: '{guildName} goes to {count, plural, one {# boost} other {# boosts}}.',
	comment: 'Move-boost confirmation line with the target server new boost count.',
});
const MOVE_SOURCE_GRACE_DESCRIPTOR = msg({
	message: '{guildName} drops to {count}: its custom link enters the 14-day grace period.',
	comment: 'Move-boost confirmation line when the source server falls below the vanity level.',
});
const MOVE_SOURCE_COUNT_DESCRIPTOR = msg({
	message: '{guildName} is left with {count, plural, one {# boost} other {# boosts}}.',
	comment: 'Move-boost confirmation line with the source server remaining boost count.',
});
const STOP_WEARING_DESCRIPTOR = msg({
	message: 'Stop wearing it',
	comment: 'Button in the boosts section to clear the chosen server tag.',
});

/**
 * "Mejoras" in subscription settings: your boost slots (included and
 * extra), where each is applied, changing server with the 3-day
 * countdown, removing, buying an extra and cancelling it.
 */
export const UserBoostsSection = observer(function UserBoostsSection(props: {'data-flx'?: string}) {
	const {i18n} = useLingui();
	const data = BoostState.userBoosts;
	const currentUser = Users.currentUser;
	const [loading, setLoading] = useState(data == null);
	const [busySlot, setBusySlot] = useState<string | null>(null);
	const [selectorSlot, setSelectorSlot] = useState<string | null>(null);
	useEffect(() => {
		let cancelled = false;
		void BoostCommands.fetchUserBoosts()
			.catch(() => {})
			.then(() => {
				if (!cancelled) setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, []);

	const runSlotAction = useCallback(
		async (slotId: string, action: () => Promise<void>) => {
			setBusySlot(slotId);
			try {
				await action();
				ToastCommands.success(i18n._(BOOST_MOVED_DESCRIPTOR));
			} catch (error) {
				// Show the API's real reason (cooldown, membership, ...)
				// instead of a generic failure the user cannot act on.
				ToastCommands.error(FormUtils.extractErrorMessage(i18n, error));
			} finally {
				setBusySlot(null);
			}
		},
		[i18n],
	);

	const confirmMove = useCallback(
		async (slot: BoostSlotResponse, targetGuildId: string) => {
			const targetGuild = Guilds.getGuild(targetGuildId);
			const sourceGuild = slot.guild_id ? Guilds.getGuild(slot.guild_id) : undefined;
			const [target, source] = await Promise.all([
				BoostCommands.fetchGuildBoosts(targetGuildId).catch(() => null),
				slot.guild_id ? BoostCommands.fetchGuildBoosts(slot.guild_id).catch(() => null) : Promise.resolve(null),
			]);
			const lines: Array<string> = [];
			if (target && targetGuild) {
				const next = target.boost_count + 1;
				if (next === BOOST_TAG_REQUIRED_COUNT) {
					lines.push(i18n._(MOVE_TARGET_TAG_DESCRIPTOR, {guildName: targetGuild.name, count: next}));
				} else if (next === BOOST_VANITY_REQUIRED_COUNT) {
					lines.push(i18n._(MOVE_TARGET_VANITY_DESCRIPTOR, {guildName: targetGuild.name, count: next}));
				} else {
					lines.push(i18n._(MOVE_TARGET_COUNT_DESCRIPTOR, {guildName: targetGuild.name, count: next}));
				}
			}
			if (source && sourceGuild) {
				const next = Math.max(0, source.boost_count - 1);
				lines.push(
					next < BOOST_VANITY_REQUIRED_COUNT && source.boost_count >= BOOST_VANITY_REQUIRED_COUNT
						? i18n._(MOVE_SOURCE_GRACE_DESCRIPTOR, {guildName: sourceGuild.name, count: next})
						: i18n._(MOVE_SOURCE_COUNT_DESCRIPTOR, {guildName: sourceGuild.name, count: next}),
				);
			}
			ModalCommands.push(
				modal(() => (
					<ConfirmModal
						title={i18n._(MOVE_CONFIRM_TITLE_DESCRIPTOR)}
						description={lines.join(' ')}
						primaryText={<Trans>Confirm</Trans>}
						onPrimary={async () => {
							await BoostCommands.moveBoostSlot(slot.slot_id, targetGuildId);
							setSelectorSlot(null);
							ToastCommands.success(i18n._(BOOST_MOVED_DESCRIPTOR));
						}}
						data-flx="boost.user-boosts-section.move-confirm-modal"
					/>
				)),
			);
		},
		[i18n],
	);

	if (!currentUser) return null;
	const hasIncluded = data?.boosts.some((slot) => slot.source === 'premium_included') ?? false;
	const priceLabel = data?.boost_price
		? i18n._(BUY_BOOST_PRICE_DESCRIPTOR, {
				price: formatMinorUnitPrice(
					data.boost_price.amount_minor,
					data.boost_price.currency,
					LocaleUtils.getCurrentLocale(),
				),
			})
		: null;

	return (
		<SettingsSection
			id="boosts"
			title={i18n._(SECTION_TITLE_DESCRIPTOR)}
			description={i18n._(SECTION_DESCRIPTION_DESCRIPTOR, {
				tagCount: BOOST_TAG_REQUIRED_COUNT,
				vanityCount: BOOST_VANITY_REQUIRED_COUNT,
			})}
			data-flx={props['data-flx'] ?? 'boost.user-boosts-section'}
		>
			{loading && data == null ? (
				<p className={styles.note}>
					<Trans>Loading boosts…</Trans>
				</p>
			) : (
				<div className={styles.container} data-flx="boost.user-boosts-section.container">
					{!hasIncluded && (
						<div className={styles.inviteCard} data-flx="boost.user-boosts-section.premium-invite">
							<BoostIcon className={styles.inviteIcon} data-flx="boost.user-boosts-section.rocket-icon" />
							<p className={styles.note}>{i18n._(PREMIUM_INVITE_DESCRIPTOR)}</p>
						</div>
					)}
					{data != null && data.boosts.length === 0 && <p className={styles.note}>{i18n._(NO_BOOSTS_DESCRIPTOR)}</p>}
					{data?.boosts.map((slot) => {
						const appliedGuild = slot.guild_id ? Guilds.getGuild(slot.guild_id) : undefined;
						const canMove = slotCanMove(slot.can_move_at);
						const selectorOpen = selectorSlot === slot.slot_id;
						return (
							<div key={slot.slot_id} className={styles.slotCard} data-flx="boost.user-boosts-section.slot-card">
								<div className={styles.slotHeader}>
									<BoostIcon className={styles.slotIcon} data-flx="boost.user-boosts-section.slot-icon" />
									<p className={styles.slotTitle}>
										{slot.source === 'premium_included' ? i18n._(INCLUDED_DESCRIPTOR) : i18n._(EXTRA_DESCRIPTOR)}
									</p>
								</div>
								<p className={styles.note}>
									{slot.guild_id
										? i18n._(APPLIED_TO_DESCRIPTOR, {
												guildName: appliedGuild?.name ?? slot.guild_id,
												date: slot.applied_at
													? getFormattedLongDate(new Date(slot.applied_at), LocaleUtils.getCurrentLocale())
													: '',
											})
										: i18n._(NOT_APPLIED_DESCRIPTOR)}
								</p>
								{slot.status === 'past_due' && <p className={styles.note}>{i18n._(PAST_DUE_DESCRIPTOR)}</p>}
								{slot.source === 'extra_subscription' && slot.current_period_end && (
									<p className={styles.note}>
										{i18n._(slot.status === 'cancel_at_period_end' ? CANCELS_DESCRIPTOR : RENEWS_DESCRIPTOR, {
											date: getFormattedLongDate(new Date(slot.current_period_end), LocaleUtils.getCurrentLocale()),
										})}
									</p>
								)}
								{!canMove && slot.can_move_at && (
									<p className={styles.note}>
										{i18n._(MOVE_COOLDOWN_DESCRIPTOR, {count: daysUntil(slot.can_move_at)})}
									</p>
								)}
								<div className={styles.actions}>
									<Button
										small
										variant="primary"
										fitContent
										disabled={busySlot === slot.slot_id || !canMove}
										onClick={() => setSelectorSlot(selectorOpen ? null : slot.slot_id)}
										data-flx="boost.user-boosts-section.button.change-server"
									>
										{slot.guild_id ? i18n._(CHANGE_SERVER_DESCRIPTOR) : i18n._(APPLY_DESCRIPTOR)}
									</Button>
									{slot.guild_id && (
										<Button
											small
											variant="secondary"
											fitContent
											disabled={busySlot === slot.slot_id}
											onClick={() =>
												void runSlotAction(slot.slot_id, async () => {
													await BoostCommands.moveBoostSlot(slot.slot_id, null);
												})
											}
											data-flx="boost.user-boosts-section.button.remove"
										>
											{i18n._(REMOVE_DESCRIPTOR)}
										</Button>
									)}
									{slot.source === 'extra_subscription' && slot.status !== 'cancel_at_period_end' && (
										<Button
											small
											variant="danger"
											fitContent
											disabled={busySlot === slot.slot_id}
											onClick={() =>
												ModalCommands.push(
													modal(() => (
														<ConfirmModal
															title={i18n._(CANCEL_CONFIRM_TITLE_DESCRIPTOR)}
															description={i18n._(CANCEL_CONFIRM_BODY_DESCRIPTOR)}
															primaryText={<Trans>Cancel boost</Trans>}
															primaryVariant="danger"
															onPrimary={async () => {
																await BoostCommands.cancelBoostSlot(slot.slot_id);
															}}
															data-flx="boost.user-boosts-section.cancel-confirm-modal"
														/>
													)),
												)
											}
											data-flx="boost.user-boosts-section.button.cancel-extra"
										>
											{i18n._(CANCEL_EXTRA_DESCRIPTOR)}
										</Button>
									)}
								</div>
								{selectorOpen && (
									<ul className={styles.guildList} data-flx="boost.user-boosts-section.guild-list">
										{Guilds.getGuilds()
											.filter((guild) => !guild.visiting)
											.map((guild) => (
												<li key={guild.id}>
													<button
														type="button"
														className={clsx(
															styles.guildOption,
															guild.id === slot.guild_id && styles.guildOptionCurrent,
														)}
														disabled={guild.id === slot.guild_id || busySlot === slot.slot_id}
														onClick={() => void confirmMove(slot, guild.id)}
														data-flx="boost.user-boosts-section.guild-option"
													>
														<span className={styles.guildName}>{guild.name}</span>
														{guild.id === slot.guild_id && (
															<span className={styles.guildCurrent}>
																<Trans>Current</Trans>
															</span>
														)}
													</button>
												</li>
											))}
									</ul>
								)}
							</div>
						);
					})}
					{data?.primary_guild_tag && (
						<div className={styles.tagRow} data-flx="boost.user-boosts-section.wearing-tag">
							<ServerTagChip tag={data.primary_guild_tag} data-flx="boost.user-boosts-section.tag-chip" />
							<p className={styles.note}>
								{i18n._(WEARING_TAG_DESCRIPTOR, {
									guildName: Guilds.getGuild(data.primary_guild_tag.guild_id)?.name ?? data.primary_guild_tag.guild_id,
								})}
							</p>
							<Button
								small
								variant="secondary"
								fitContent
								onClick={() =>
									void BoostCommands.setPrimaryGuild(null)
										.then(() => BoostCommands.fetchUserBoosts())
										.catch((error) => ToastCommands.error(FormUtils.extractErrorMessage(i18n, error)))
								}
								data-flx="boost.user-boosts-section.button.stop-wearing"
							>
								{i18n._(STOP_WEARING_DESCRIPTOR)}
							</Button>
						</div>
					)}
					{data?.primary_guild_id && !data.primary_guild_tag && (
						<p className={styles.note}>{i18n._(TAG_PAUSED_DESCRIPTOR, {count: BOOST_TAG_REQUIRED_COUNT})}</p>
					)}
					{data?.boost_available && (
						<div className={styles.buyRow} data-flx="boost.user-boosts-section.buy-row">
							<Button
								variant="primary"
								fitContent
								onClick={() =>
									ModalCommands.push(
										modal(() => <BoostPurchaseModal data-flx="boost.user-boosts-section.purchase-modal" />),
									)
								}
								data-flx="boost.user-boosts-section.button.buy-boost"
							>
								<BoostIcon size={20} data-flx="boost.user-boosts-section.button.rocket-icon" />
								{i18n._(BUY_BOOST_DESCRIPTOR)}
							</Button>
							{priceLabel && <span className={styles.price}>{priceLabel}</span>}
						</div>
					)}
				</div>
			)}
		</SettingsSection>
	);
});
