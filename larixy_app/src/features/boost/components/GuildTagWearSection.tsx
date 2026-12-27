// SPDX-License-Identifier: AGPL-3.0-or-later
// Server tag selector in profile settings, adapted from the Micup
// fork's guild tag wear section (AGPL-3.0-or-later; see NOTICE).
// Larixy adds a chip preview on every option and the scope rules in
// the description; choosing saves at once through the same endpoint
// as the boosts modal "Wear this tag" button.

import {SettingsSection} from '@app/features/app/components/dialogs/shared/SettingsSection';
import * as BoostCommands from '@app/features/boost/commands/BoostCommands';
import styles from '@app/features/boost/components/GuildTagWearSection.module.css';
import {ServerTagChip} from '@app/features/boost/components/ServerTagChip';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import * as FormUtils from '@app/lib/forms';
import type {EligibleGuildTagsResponse} from '@larixy/schema/src/domains/premium/BoostSchemas';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import {useCallback, useEffect, useState} from 'react';

const SECTION_TITLE_DESCRIPTOR = msg({
	message: 'Server tag',
	comment: 'Heading of the server tag selector in profile settings.',
});
const SECTION_DESCRIPTION_DESCRIPTOR = msg({
	message:
		'Everyone who sees your name also sees this tag, in every community. You can wear one tag at a time. If you leave that server or it drops below 3 boosts, the tag stops showing and comes back on its own when it recovers. If the server changes its tag, you show the new one.',
	comment: 'Scope explanation under the server tag selector in profile settings.',
});
const NO_TAG_DESCRIPTOR = msg({
	message: 'No tag',
	comment: 'Option in the server tag selector that stops showing any tag.',
});
const NO_ELIGIBLE_DESCRIPTOR = msg({
	message: 'None of your servers has a server tag available yet. A server unlocks its tag at 3 boosts.',
	comment: 'Empty state of the server tag selector in profile settings.',
});
const TAG_PAUSED_DESCRIPTOR = msg({
	message: 'Your chosen tag is paused right now: that server is below 3 boosts or you are no longer a member.',
	comment: 'Note in the server tag selector when the chosen tag is not currently showing.',
});
const TAG_SAVED_DESCRIPTOR = msg({
	message: 'Server tag updated.',
	comment: 'Toast after choosing a server tag in profile settings.',
});

/**
 * Mi perfil selector for the worn server tag: "No tag" plus one
 * option per eligible guild with its chip preview, saving on choose.
 * Text and icon are configured by the guild, never edited here.
 */
export const GuildTagWearSection = observer(function GuildTagWearSection({
	disabled,
	'data-flx': dataFlx,
}: {
	disabled?: boolean;
	'data-flx'?: string;
}) {
	const {i18n} = useLingui();
	const [data, setData] = useState<EligibleGuildTagsResponse | null>(null);
	const [busy, setBusy] = useState(false);
	useEffect(() => {
		let cancelled = false;
		BoostCommands.fetchEligibleGuildTags()
			.then((result) => {
				if (!cancelled) setData(result);
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, []);
	const choose = useCallback(
		async (guildId: string | null) => {
			if (busy || disabled) return;
			setBusy(true);
			try {
				await BoostCommands.setPrimaryGuild(guildId);
				setData(await BoostCommands.fetchEligibleGuildTags());
				ToastCommands.success(i18n._(TAG_SAVED_DESCRIPTOR));
			} catch (error) {
				ToastCommands.error(FormUtils.extractErrorMessage(i18n, error));
			} finally {
				setBusy(false);
			}
		},
		[busy, disabled, i18n],
	);
	if (!data) return null;
	const selectedGuildId = data.primary_guild_id;
	return (
		<SettingsSection
			id="server-tag"
			linkable={false}
			title={i18n._(SECTION_TITLE_DESCRIPTOR)}
			description={i18n._(SECTION_DESCRIPTION_DESCRIPTOR)}
			data-flx={dataFlx ?? 'boost.guild-tag-wear-section'}
		>
			<div role="radiogroup" aria-label={i18n._(SECTION_TITLE_DESCRIPTOR)} className={styles.options}>
				<button
					type="button"
					role="radio"
					aria-checked={selectedGuildId == null}
					className={clsx(styles.option, selectedGuildId == null && styles.optionCurrent)}
					disabled={busy || disabled}
					onClick={() => void choose(null)}
					data-flx="boost.guild-tag-wear-section.option.no-tag"
				>
					<span className={styles.guildName}>{i18n._(NO_TAG_DESCRIPTOR)}</span>
				</button>
				{data.guilds.map((guild) => (
					<button
						key={guild.guild_id}
						type="button"
						role="radio"
						aria-checked={guild.selected}
						className={clsx(styles.option, guild.selected && styles.optionCurrent)}
						disabled={busy || disabled}
						onClick={() => void choose(guild.guild_id)}
						data-flx="boost.guild-tag-wear-section.option"
					>
						<ServerTagChip tag={guild.tag} data-flx="boost.guild-tag-wear-section.preview-chip" />
						<span className={styles.guildName}>{guild.guild_name}</span>
					</button>
				))}
			</div>
			{data.guilds.length === 0 && <p className={styles.note}>{i18n._(NO_ELIGIBLE_DESCRIPTOR)}</p>}
			{selectedGuildId != null && data.primary_guild_tag == null && (
				<p className={styles.note}>{i18n._(TAG_PAUSED_DESCRIPTOR)}</p>
			)}
		</SettingsSection>
	);
});
