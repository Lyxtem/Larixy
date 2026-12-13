// SPDX-License-Identifier: AGPL-3.0-or-later

import styles from '@app/features/boost/components/ServerTagChip.module.css';
import Guilds from '@app/features/guild/state/Guilds';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {observer} from 'mobx-react-lite';

const SERVER_TAG_TOOLTIP_DESCRIPTOR = msg({
	message: 'Server tag of {guildName}',
	comment: 'Tooltip on the small server tag chip next to a username; guildName is the guild the tag belongs to.',
});

export interface ServerTagData {
	guild_id: string;
	text: string;
	icon: string | null;
}

/**
 * The small tag chip shown next to a username in messages and the
 * member list: the guild's configured icon and text, in Larixy's
 * blue/violet accent. Renders nothing without a resolved tag.
 */
export const ServerTagChip = observer(function ServerTagChip({
	tag,
	'data-flx': dataFlx,
}: {
	tag: ServerTagData | null | undefined;
	'data-flx'?: string;
}) {
	const {i18n} = useLingui();
	if (!tag) return null;
	const guildName = Guilds.getGuild(tag.guild_id)?.name;
	return (
		<span
			className={styles.chip}
			title={guildName ? i18n._(SERVER_TAG_TOOLTIP_DESCRIPTOR, {guildName}) : undefined}
			data-flx={dataFlx ?? 'boost.server-tag-chip'}
		>
			{tag.icon && (
				<span className={styles.icon} aria-hidden="true" data-flx="boost.server-tag-chip.icon">
					{tag.icon}
				</span>
			)}
			<span className={styles.text} data-flx="boost.server-tag-chip.text">
				{tag.text}
			</span>
		</span>
	);
});
