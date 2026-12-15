// SPDX-License-Identifier: AGPL-3.0-or-later

import sharedStyles from '@app/features/app/components/shared/custom_status_display/CustomStatusDisplay.module.css';
import type {PresenceActivity} from '@app/features/presence/state/PresenceActivity';
import {useTextOverflow} from '@app/features/ui/hooks/useTextOverflow';
import {Tooltip} from '@app/features/ui/tooltip/Tooltip';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {GameControllerIcon, HeadphonesIcon, MonitorPlayIcon, TrophyIcon} from '@phosphor-icons/react';
import clsx from 'clsx';
import {useRef} from 'react';

const PLAYING_DESCRIPTOR = msg({
	message: 'Playing {name}',
	comment:
		'Rich Presence activity line in the member list and profile. {name} is the game or app the bot is playing. Preserve {name}; it is inserted by code.',
});
const LISTENING_DESCRIPTOR = msg({
	message: 'Listening to {name}',
	comment:
		'Rich Presence activity line in the member list and profile. {name} is what the bot is listening to. Preserve {name}; it is inserted by code.',
});
const WATCHING_DESCRIPTOR = msg({
	message: 'Watching {name}',
	comment:
		'Rich Presence activity line in the member list and profile. {name} is what the bot is watching. Preserve {name}; it is inserted by code.',
});
const COMPETING_DESCRIPTOR = msg({
	message: 'Competing in {name}',
	comment:
		'Rich Presence activity line in the member list and profile. {name} is the competition the bot is in. Preserve {name}; it is inserted by code.',
});

export function usePresenceActivityLabel(activity: PresenceActivity | null | undefined): string | null {
	const {i18n} = useLingui();
	if (activity == null) {
		return null;
	}
	switch (activity.type) {
		case 0:
			return i18n._(PLAYING_DESCRIPTOR, {name: activity.name});
		case 2:
			return i18n._(LISTENING_DESCRIPTOR, {name: activity.name});
		case 3:
			return i18n._(WATCHING_DESCRIPTOR, {name: activity.name});
		case 5:
			return i18n._(COMPETING_DESCRIPTOR, {name: activity.name});
	}
}

export function PresenceActivityIcon({activity, className}: {activity: PresenceActivity; className?: string}) {
	const iconProps = {className, 'aria-hidden': true} as const;
	switch (activity.type) {
		case 0:
			return <GameControllerIcon {...iconProps} data-flx="presence.presence-activity-line.game-controller-icon" />;
		case 2:
			return <HeadphonesIcon {...iconProps} data-flx="presence.presence-activity-line.headphones-icon" />;
		case 3:
			return <MonitorPlayIcon {...iconProps} data-flx="presence.presence-activity-line.monitor-play-icon" />;
		case 5:
			return <TrophyIcon {...iconProps} data-flx="presence.presence-activity-line.trophy-icon" />;
	}
}

interface PresenceActivityLineProps {
	activity: PresenceActivity | null | undefined;
	className?: string;
	showIcon?: boolean;
}

/**
 * Single secondary line for lists: activity type and name only, no details,
 * state or timer, truncated with an ellipsis and a tooltip when it overflows.
 */
export function PresenceActivityLine({activity, className, showIcon = false}: PresenceActivityLineProps) {
	const label = usePresenceActivityLabel(activity);
	const containerRef = useRef<HTMLDivElement>(null);
	const isOverflowing = useTextOverflow(containerRef, {content: label, measureTextRange: true});
	if (activity == null || label == null) {
		return null;
	}
	const content = (
		<div
			ref={containerRef}
			className={clsx(sharedStyles.content, sharedStyles.singleLine, sharedStyles.constrained, className)}
			data-flx="presence.presence-activity-line.content"
		>
			{showIcon && (
				<PresenceActivityIcon
					activity={activity}
					className={sharedStyles.statusEmoji}
					data-flx="presence.presence-activity-line.icon"
				/>
			)}
			<span className={sharedStyles.truncatedText} data-flx="presence.presence-activity-line.text">
				{label}
			</span>
		</div>
	);
	if (isOverflowing) {
		return (
			<Tooltip text={label} data-flx="presence.presence-activity-line.tooltip">
				{content}
			</Tooltip>
		);
	}
	return content;
}
