// SPDX-License-Identifier: AGPL-3.0-or-later

import * as BoostCommands from '@app/features/boost/commands/BoostCommands';
import {BoostIcon} from '@app/features/boost/components/BoostIcon';
import styles from '@app/features/boost/components/GuildBoostPill.module.css';
import {GuildBoostsModal} from '@app/features/boost/components/GuildBoostsModal';
import BoostState from '@app/features/boost/state/BoostState';
import {daysUntil} from '@app/features/boost/utils/BoostFormatting';
import type {Guild} from '@app/features/guild/models/Guild';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import {BOOST_VANITY_REQUIRED_COUNT} from '@larixy/constants/src/BoostConstants';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {CaretRightIcon} from '@phosphor-icons/react';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import {useEffect} from 'react';

const TITLE_DESCRIPTOR = msg({
	message: 'Server boosts',
	comment: 'Section row under the guild banner, styled like the Members row, opening the boosts screen.',
});
const GOAL_DESCRIPTOR = msg({
	message: 'Boost goal · {count}/{goal}',
	comment: 'Goal pill under the guild banner showing boost progress toward the vanity level.',
});
const VANITY_ACTIVE_DESCRIPTOR = msg({
	message: '{count, plural, one {# boost} other {# boosts}} · Custom link active',
	comment: 'Goal pill under the guild banner once the vanity level is reached; count is the boost count.',
});
const VANITY_GRACE_DESCRIPTOR = msg({
	message: 'Custom link in grace · {count, plural, one {# day} other {# days}}',
	comment: 'Goal pill under the guild banner while the vanity grace period runs; count is days left.',
});

/**
 * The boost goal pill under the guild banner: progress toward the
 * vanity level, the active state once reached, or the grace warning.
 * Tapping it opens the levels modal. Renders nothing until the guild
 * summary loads (and stays hidden when the read fails, e.g. previewing
 * a guild you are not a member of).
 */
export const GuildBoostPill = observer(function GuildBoostPill({
	guild,
	'data-flx': dataFlx,
}: {
	guild: Guild;
	'data-flx'?: string;
}) {
	const {i18n} = useLingui();
	const summary = BoostState.guildBoosts[guild.id] ?? null;
	useEffect(() => {
		if (guild.visiting) return;
		void BoostCommands.fetchGuildBoosts(guild.id).catch(() => {});
	}, [guild.id, guild.visiting]);
	if (guild.visiting || summary == null) return null;
	const count = summary.boost_count;
	const graceDays = summary.vanity_grace_until ? daysUntil(summary.vanity_grace_until) : null;
	const inGrace = graceDays != null && count < BOOST_VANITY_REQUIRED_COUNT;
	let label = i18n._(GOAL_DESCRIPTOR, {count, goal: BOOST_VANITY_REQUIRED_COUNT});
	if (inGrace) label = i18n._(VANITY_GRACE_DESCRIPTOR, {count: graceDays ?? 0});
	if (count >= BOOST_VANITY_REQUIRED_COUNT) label = i18n._(VANITY_ACTIVE_DESCRIPTOR, {count});
	return (
		<div className={styles.wrapper} data-flx={dataFlx ?? 'boost.guild-boost-pill.wrapper'}>
			<button
				type="button"
				className={clsx(styles.pill, inGrace && styles.pillGrace)}
				onClick={() =>
					ModalCommands.push(
						modal(() => <GuildBoostsModal guild={guild} data-flx="boost.guild-boost-pill.guild-boosts-modal" />),
					)
				}
				data-flx="boost.guild-boost-pill.button.open"
			>
				<BoostIcon className={styles.icon} data-flx="boost.guild-boost-pill.rocket-icon" />
				<span className={styles.texts}>
					<span className={styles.title}>{i18n._(TITLE_DESCRIPTOR)}</span>
					<span className={styles.label}>{label}</span>
					<span className={styles.track} aria-hidden="true">
						<span
							className={styles.fill}
							style={{width: `${Math.min(100, (count / BOOST_VANITY_REQUIRED_COUNT) * 100)}%`}}
						/>
					</span>
				</span>
				<CaretRightIcon weight="bold" className={styles.caret} data-flx="boost.guild-boost-pill.caret-icon" />
			</button>
		</div>
	);
});
