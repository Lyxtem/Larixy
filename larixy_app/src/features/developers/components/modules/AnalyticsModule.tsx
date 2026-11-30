// SPDX-License-Identifier: AGPL-3.0-or-later

import type {DeveloperApplication} from '@app/features/devtools/models/DeveloperApplication';
import styles from '@app/features/developers/components/DeveloperPortal.module.css';
import {ModuleHeader, SectionCard} from '@app/features/developers/components/DeveloperShared';
import DeveloperPortalState from '@app/features/developers/state/DeveloperPortalState';
import {formatCount, formatDate} from '@app/features/developers/utils/DeveloperPortalUtils';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect, useMemo} from 'react';

const TITLE_DESCRIPTOR = msg({
	message: 'Analytics',
	comment: 'Developer portal module title.',
});
const SUBTITLE_DESCRIPTOR = msg({
	message: 'Where your bot lives. Counts update once a day.',
	comment: 'Developer portal module subtitle.',
});
const SERVERS_DESCRIPTOR = msg({
	message: 'Servers',
	comment: 'Stat label in the developer portal.',
});
const USERS_DESCRIPTOR = msg({
	message: 'Users reached',
	comment: 'Stat label in the developer portal.',
});
const USERS_HINT_DESCRIPTOR = msg({
	message: 'Members of those servers, counted once per server.',
	comment: 'Stat hint in the developer portal.',
});
const NEW_SERVERS_DESCRIPTOR = msg({
	message: 'New servers (7 days)',
	comment: 'Stat label in the developer portal.',
});
const NOT_ENOUGH_HISTORY_DESCRIPTOR = msg({
	message: 'Not enough history yet',
	comment: 'Stat value in the developer portal when no snapshot from 7 days ago exists.',
});
const HISTORY_DESCRIPTOR = msg({
	message: 'Last 30 days',
	comment: 'Card title in the developer portal.',
});
const NO_DATA_DESCRIPTOR = msg({
	message: 'No data yet. The first snapshot is taken tonight; check back tomorrow.',
	comment: 'Empty state in the developer portal.',
});
const LEGEND_SERVERS_DESCRIPTOR = msg({
	message: 'Servers',
	comment: 'Chart legend in the developer portal.',
});
const LEGEND_USERS_DESCRIPTOR = msg({
	message: 'Users reached',
	comment: 'Chart legend in the developer portal.',
});

interface AnalyticsModuleProps {
	application: DeveloperApplication;
}

export const AnalyticsModule: React.FC<AnalyticsModuleProps> = observer(({application}) => {
	const {i18n} = useLingui();
	const store = DeveloperPortalState;
	const analytics = store.analyticsByAppId[application.id];

	useEffect(() => {
		void store.fetchAnalytics(application.id);
	}, [application.id, store]);

	const chart = useMemo(() => {
		if (!analytics || analytics.series_30d.length === 0) {
			return null;
		}
		const series = analytics.series_30d;
		const width = 760;
		const height = 190;
		const padding = 8;
		const maxGuilds = Math.max(...series.map((point) => point.guild_count), 1);
		const maxUsers = Math.max(...series.map((point) => point.user_count), 1);
		const stepX = series.length > 1 ? (width - padding * 2) / (series.length - 1) : 0;
		const guildPoints = series.map((point, index) => ({
			x: padding + index * stepX,
			y: height - padding - (point.guild_count / maxGuilds) * (height - padding * 2),
			guilds: point.guild_count,
		}));
		const userPoints = series.map((point, index) => ({
			x: padding + index * stepX,
			y: height - padding - (point.user_count / maxUsers) * (height - padding * 2),
		}));
		const line = guildPoints.map((point) => `${point.x},${point.y}`).join(' ');
		const userLine = userPoints.map((point) => `${point.x},${point.y}`).join(' ');
		const area = `${padding},${height - padding} ${line} ${width - padding},${height - padding}`;
		const barWidth = Math.max(3, stepX * 0.55);
		return {series, guildPoints, line, userLine, area, barWidth, width, height};
	}, [analytics]);

	return (
		<>
			<ModuleHeader title={i18n._(TITLE_DESCRIPTOR)} subtitle={i18n._(SUBTITLE_DESCRIPTOR)} />
			{!analytics ? (
				<div className={styles.emptyState}>…</div>
			) : (
				<>
					<div className={styles.statGrid}>
						<div className={styles.statCard}>
							<div className={styles.statValue}>{formatCount(analytics.guild_count)}</div>
							<div className={styles.statLabel}>{i18n._(SERVERS_DESCRIPTOR)}</div>
						</div>
						<div className={styles.statCard}>
							<div className={styles.statValue}>{formatCount(analytics.user_count)}</div>
							<div className={styles.statLabel}>{i18n._(USERS_DESCRIPTOR)}</div>
							<div className={styles.statDelta} style={{color: 'var(--text-primary-muted)'}}>
								{i18n._(USERS_HINT_DESCRIPTOR)}
							</div>
						</div>
						<div className={styles.statCard}>
							<div className={styles.statValue}>
								{analytics.new_guilds_last_7_days === null
									? '—'
									: `${analytics.new_guilds_last_7_days > 0 ? '+' : ''}${formatCount(analytics.new_guilds_last_7_days)}`}
							</div>
							<div className={styles.statLabel}>{i18n._(NEW_SERVERS_DESCRIPTOR)}</div>
							{analytics.new_guilds_last_7_days === null ? (
								<div className={styles.statDelta} style={{color: 'var(--text-primary-muted)'}}>
									{i18n._(NOT_ENOUGH_HISTORY_DESCRIPTOR)}
								</div>
							) : null}
						</div>
					</div>
					<SectionCard title={i18n._(HISTORY_DESCRIPTOR)}>
						{chart ? (
							<div className={styles.chartWrap}>
								<svg
									viewBox={`0 0 ${chart.width} ${chart.height}`}
									style={{width: '100%', minWidth: 480, display: 'block'}}
									role="img"
								>
									{chart.guildPoints.map((point, index) => (
										<rect
											key={index}
											x={point.x - chart.barWidth / 2}
											y={point.y}
											width={chart.barWidth}
											height={chart.height - 8 - point.y}
											rx={2}
											fill="var(--background-tertiary)"
										/>
									))}
									<polygon points={chart.area} fill="var(--status-online)" opacity={0.14} />
									<polyline
										points={chart.line}
										fill="none"
										stroke="var(--status-online)"
										strokeWidth={2.5}
										strokeLinejoin="round"
									/>
									<polyline
										points={chart.userLine}
										fill="none"
										stroke="var(--text-tertiary)"
										strokeWidth={1.5}
										strokeDasharray="5 4"
									/>
								</svg>
								<div className={styles.btnRow} style={{marginTop: 8}}>
									<span className={styles.chip}>
										<span
											style={{
												width: 9,
												height: 9,
												borderRadius: '50%',
												background: 'var(--status-online)',
												display: 'inline-block',
											}}
										/>
										{i18n._(LEGEND_SERVERS_DESCRIPTOR)} · {formatDate(chart.series[0]?.date)} —{' '}
										{formatDate(chart.series[chart.series.length - 1]?.date)}
									</span>
									<span className={styles.chip}>{i18n._(LEGEND_USERS_DESCRIPTOR)}</span>
								</div>
							</div>
						) : (
							<div className={styles.emptyState}>{i18n._(NO_DATA_DESCRIPTOR)}</div>
						)}
					</SectionCard>
				</>
			)}
		</>
	);
});
