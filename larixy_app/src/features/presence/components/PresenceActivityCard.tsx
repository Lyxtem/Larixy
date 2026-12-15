// SPDX-License-Identifier: AGPL-3.0-or-later

import styles from '@app/features/presence/components/PresenceActivityCard.module.css';
import {PresenceActivityIcon, usePresenceActivityLabel} from '@app/features/presence/components/PresenceActivityLine';
import {usePresenceActivity} from '@app/features/presence/hooks/usePresenceActivity';
import type {PresenceActivity} from '@app/features/presence/state/PresenceActivity';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {ClockIcon} from '@phosphor-icons/react';
import {useEffect, useState} from 'react';

const ELAPSED_DESCRIPTOR = msg({
	message: '{time} elapsed',
	comment:
		'Rich Presence timer in the profile activity card. {time} is a duration like 12:34 or 1:12:34. Preserve {time}; it is inserted by code.',
});
const LEFT_DESCRIPTOR = msg({
	message: '{time} left',
	comment:
		'Rich Presence countdown in the profile activity card. {time} is a duration like 12:34 or 1:12:34. Preserve {time}; it is inserted by code.',
});

function formatDuration(totalSeconds: number): string {
	const seconds = Math.max(0, Math.floor(totalSeconds));
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor((seconds % 3600) / 60);
	const remainingSeconds = seconds % 60;
	const paddedSeconds = String(remainingSeconds).padStart(2, '0');
	if (hours > 0) {
		return `${hours}:${String(minutes).padStart(2, '0')}:${paddedSeconds}`;
	}
	return `${minutes}:${paddedSeconds}`;
}

/**
 * One-second tick that only runs while this card is mounted (profile visible)
 * and the activity actually has a timer. Pauses while the document is hidden
 * and stops for good once a countdown with no elapsed timer has expired.
 */
function useActivityNow(activity: PresenceActivity): number {
	const [now, setNow] = useState(() => Date.now());
	const {start, end} = activity;
	useEffect(() => {
		setNow(Date.now());
		if (start == null && end == null) {
			return;
		}
		if (start == null && end != null && end <= Date.now()) {
			return;
		}
		const intervalId = window.setInterval(() => {
			if (document.hidden) {
				return;
			}
			const current = Date.now();
			setNow(current);
			if (start == null && end != null && end <= current) {
				window.clearInterval(intervalId);
			}
		}, 1000);
		const handleVisibilityChange = () => {
			if (!document.hidden) {
				setNow(Date.now());
			}
		};
		document.addEventListener('visibilitychange', handleVisibilityChange);
		return () => {
			window.clearInterval(intervalId);
			document.removeEventListener('visibilitychange', handleVisibilityChange);
		};
	}, [start, end]);
	return now;
}

function ActivityTimer({activity, now}: {activity: PresenceActivity; now: number}) {
	const {i18n} = useLingui();
	const labels: Array<string> = [];
	if (activity.start != null) {
		labels.push(i18n._(ELAPSED_DESCRIPTOR, {time: formatDuration((now - activity.start) / 1000)}));
	}
	if (activity.end != null && activity.end > now) {
		labels.push(i18n._(LEFT_DESCRIPTOR, {time: formatDuration(Math.ceil((activity.end - now) / 1000))}));
	}
	if (labels.length === 0) {
		return null;
	}
	const label = labels.join(' · ');
	return (
		<div className={styles.timer} data-flx="presence.presence-activity-card.timer">
			<ClockIcon
				className={styles.timerIcon}
				aria-hidden={true}
				data-flx="presence.presence-activity-card.clock-icon"
			/>
			<span aria-hidden={true} data-flx="presence.presence-activity-card.timer-text">
				{label}
			</span>
			<span className={styles.srOnly} data-flx="presence.presence-activity-card.timer-sr-text">
				{label}
			</span>
		</div>
	);
}

/**
 * Text-only Rich Presence card for profiles. Coexists with custom_status,
 * which stays near the name; this card sits below it. The type icon tile is
 * the visual anchor in V1, where there are no application images or buttons.
 */
export function PresenceActivityCard({userId}: {userId: string}) {
	const activity = usePresenceActivity({userId});
	const label = usePresenceActivityLabel(activity);
	if (activity == null || label == null) {
		return null;
	}
	return <PresenceActivityCardContent activity={activity} label={label} data-flx="presence.presence-activity-card" />;
}

function PresenceActivityCardContent({activity, label}: {activity: PresenceActivity; label: string}) {
	const now = useActivityNow(activity);
	return (
		<div className={styles.card} data-flx="presence.presence-activity-card.card">
			<div className={styles.iconTile} data-flx="presence.presence-activity-card.icon-tile">
				<PresenceActivityIcon
					activity={activity}
					className={styles.icon}
					data-flx="presence.presence-activity-card.icon"
				/>
			</div>
			<div className={styles.body} data-flx="presence.presence-activity-card.body">
				<div className={styles.title} data-flx="presence.presence-activity-card.title">
					{label}
				</div>
				{activity.details && (
					<div className={styles.detail} data-flx="presence.presence-activity-card.details">
						{activity.details}
					</div>
				)}
				{activity.state && (
					<div className={styles.detail} data-flx="presence.presence-activity-card.state">
						{activity.state}
					</div>
				)}
				<ActivityTimer activity={activity} now={now} data-flx="presence.presence-activity-card.activity-timer" />
			</div>
		</div>
	);
}
