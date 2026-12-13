// SPDX-License-Identifier: AGPL-3.0-or-later

import channelItemStyles from '@app/features/app/components/layout/ChannelItem.module.css';
import {ChannelItemContent} from '@app/features/app/components/layout/ChannelItemContent';
import {GenericChannelItem} from '@app/features/app/components/layout/GenericChannelItem';
import {BoostIcon} from '@app/features/boost/components/BoostIcon';
import styles from '@app/features/boost/components/GuildBoostPill.module.css';
import {GuildBoostsModal} from '@app/features/boost/components/GuildBoostsModal';
import type {Guild} from '@app/features/guild/models/Guild';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';

const TITLE_DESCRIPTOR = msg({
	message: 'Server boosts',
	comment: 'Section row under the guild banner, styled like the Members row, opening the boosts screen.',
});

/**
 * The server boosts row in the channel list: a plain row the same size
 * as the Members row, like any other channel. Tapping it opens the
 * levels modal.
 */
export const GuildBoostPill = observer(function GuildBoostPill({
	guild,
	'data-flx': dataFlx,
}: {
	guild: Guild;
	'data-flx'?: string;
}) {
	const {i18n} = useLingui();
	if (guild.visiting) return null;
	return (
		<GenericChannelItem
			containerClassName={channelItemStyles.container}
			className={clsx(
				channelItemStyles.channelItem,
				channelItemStyles.channelItemRegular,
				channelItemStyles.channelItemHoverable,
			)}
			aria-label={i18n._(TITLE_DESCRIPTOR)}
			onClick={() =>
				ModalCommands.push(
					modal(() => <GuildBoostsModal guild={guild} data-flx="boost.guild-boost-pill.guild-boosts-modal" />),
				)
			}
			data-flx={dataFlx ?? 'boost.guild-boost-pill.button.open'}
		>
			<ChannelItemContent
				icon={<BoostIcon size={remFromPx(20)} className={styles.icon} data-flx="boost.guild-boost-pill.rocket-icon" />}
				name={i18n._(TITLE_DESCRIPTOR)}
				data-flx="boost.guild-boost-pill.channel-item-content"
			/>
		</GenericChannelItem>
	);
});
