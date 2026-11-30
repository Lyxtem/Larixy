// SPDX-License-Identifier: AGPL-3.0-or-later

import type {DeveloperApplication} from '@app/features/devtools/models/DeveloperApplication';
import styles from '@app/features/developers/components/DeveloperPortal.module.css';
import {AppAvatar} from '@app/features/developers/components/DeveloperShared';
import {LarixyIcon} from '@app/features/ui/components/icons/LarixyIcon';
import type {TeamResponse} from '@larixy/schema/src/domains/developer/DeveloperTeamSchemas';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {
	ArrowLeftIcon,
	BookOpenIcon,
	ChartBarIcon,
	CodeIcon,
	DownloadSimpleIcon,
	GlobeIcon,
	KeyIcon,
	PlusIcon,
	RobotIcon,
	ShieldCheckIcon,
	SlidersHorizontalIcon,
	UsersIcon,
	WarningIcon,
} from '@phosphor-icons/react';
import type React from 'react';

export type DeveloperModuleId =
	| 'general'
	| 'bot'
	| 'oauth'
	| 'install'
	| 'teams'
	| 'analytics'
	| 'verification'
	| 'directory'
	| 'danger';

export const DEVELOPER_MODULES: Array<{id: DeveloperModuleId; icon: React.ReactNode}> = [
	{id: 'general', icon: <SlidersHorizontalIcon size={17} />},
	{id: 'bot', icon: <RobotIcon size={17} />},
	{id: 'oauth', icon: <KeyIcon size={17} />},
	{id: 'install', icon: <DownloadSimpleIcon size={17} />},
	{id: 'teams', icon: <UsersIcon size={17} />},
	{id: 'analytics', icon: <ChartBarIcon size={17} />},
	{id: 'verification', icon: <ShieldCheckIcon size={17} />},
	{id: 'directory', icon: <GlobeIcon size={17} />},
	{id: 'danger', icon: <WarningIcon size={17} />},
];

const DEVELOPER_PORTAL_DESCRIPTOR = msg({
	message: 'Developer Portal',
	comment: 'Brand subtitle in the developer portal sidebar.',
});
const MY_APPLICATIONS_DESCRIPTOR = msg({
	message: 'My applications',
	comment: 'Sidebar section label in the developer portal.',
});
const NEW_APPLICATION_DESCRIPTOR = msg({
	message: 'New application',
	comment: 'Button label in the developer portal sidebar.',
});
const TEAMS_DESCRIPTOR = msg({
	message: 'Teams',
	comment: 'Sidebar section label in the developer portal.',
});
const NEW_TEAM_DESCRIPTOR = msg({
	message: 'New team',
	comment: 'Button label in the developer portal sidebar.',
});
const RESOURCES_DESCRIPTOR = msg({
	message: 'Resources',
	comment: 'Sidebar section label in the developer portal.',
});
const DOCUMENTATION_DESCRIPTOR = msg({
	message: 'Documentation',
	comment: 'Sidebar link in the developer portal.',
});
const SDK_GUIDE_DESCRIPTOR = msg({
	message: 'SDK guide',
	comment: 'Sidebar link in the developer portal.',
});
const ALL_APPLICATIONS_DESCRIPTOR = msg({
	message: 'All applications',
	comment: 'Back link in the developer portal sidebar.',
});
const MODULE_LABELS: Record<DeveloperModuleId, ReturnType<typeof msg>> = {
	general: msg({message: 'General information', comment: 'Developer portal module name.'}),
	bot: msg({message: 'Bot', comment: 'Developer portal module name.'}),
	oauth: msg({message: 'OAuth2', comment: 'Developer portal module name.'}),
	install: msg({message: 'Installation', comment: 'Developer portal module name.'}),
	teams: msg({message: 'Teams', comment: 'Developer portal module name.'}),
	analytics: msg({message: 'Analytics', comment: 'Developer portal module name.'}),
	verification: msg({message: 'Verification', comment: 'Developer portal module name.'}),
	directory: msg({message: 'Directory', comment: 'Developer portal module name.'}),
	danger: msg({message: 'Danger zone', comment: 'Developer portal module name.'}),
};

export function moduleLabel(id: DeveloperModuleId): ReturnType<typeof msg> {
	return MODULE_LABELS[id];
}

interface DeveloperSidebarProps {
	screen: 'list' | 'detail' | 'team';
	applications: Array<DeveloperApplication>;
	teams: Array<TeamResponse>;
	selectedApplication: DeveloperApplication | null;
	selectedTeamId: string | null;
	activeModule: DeveloperModuleId;
	onGoHome: () => void;
	onSelectApplication: (applicationId: string) => void;
	onNewApplication: () => void;
	onSelectTeam: (teamId: string) => void;
	onNewTeam: () => void;
	onSelectModule: (module: DeveloperModuleId) => void;
}

export const DeveloperSidebar: React.FC<DeveloperSidebarProps> = ({
	screen,
	applications,
	teams,
	selectedApplication,
	selectedTeamId,
	activeModule,
	onGoHome,
	onSelectApplication,
	onNewApplication,
	onSelectTeam,
	onNewTeam,
	onSelectModule,
}) => {
	const {i18n} = useLingui();
	const selectedTeam =
		selectedApplication?.team_id != null
			? (teams.find((team) => team.id === selectedApplication.team_id) ?? null)
			: null;
	const appSubParts: Array<string> = [];
	if (selectedTeam) {
		appSubParts.push(selectedTeam.name);
	}
	if (selectedApplication?.bot) {
		appSubParts.push(`@${selectedApplication.bot.username}#${selectedApplication.bot.discriminator}`);
	}
	const appSub = appSubParts.join(' · ');
	return (
		<div>
			<div className={styles.brand}>
				<span className={styles.brandIcon}>
					<LarixyIcon width={30} height={30} />
				</span>
				<span>
					<div className={styles.brandName}>Larixy</div>
					<div className={styles.brandSub}>{i18n._(DEVELOPER_PORTAL_DESCRIPTOR)}</div>
				</span>
			</div>

			{screen === 'detail' && selectedApplication ? (
				<>
					<div className={styles.sideSection}>
						<button type="button" className={styles.sideItem} onClick={onGoHome}>
							<span className={styles.sideItemIcon}>
								<ArrowLeftIcon size={16} />
							</span>
							<span className={styles.sideItemText}>{i18n._(ALL_APPLICATIONS_DESCRIPTOR)}</span>
						</button>
					</div>
					<div className={styles.sideSection}>
						<div className={styles.sideAppHeader}>
							<AppAvatar application={selectedApplication} medium />
							<span className={styles.sideAppText}>
								<span className={styles.sideAppTitle}>{selectedApplication.name}</span>
								{appSub ? <span className={styles.sideAppSub}>{appSub}</span> : null}
							</span>
						</div>
						{DEVELOPER_MODULES.map((module) => (
							<button
								key={module.id}
								type="button"
								className={
									activeModule === module.id
										? `${styles.sideItem} ${styles.sideItemActive}`
										: styles.sideItem
								}
								onClick={() => onSelectModule(module.id)}
							>
								<span className={styles.sideItemIcon}>{module.icon}</span>
								<span className={styles.sideItemText}>{i18n._(MODULE_LABELS[module.id])}</span>
							</button>
						))}
					</div>
				</>
			) : (
				<>
					<div className={styles.sideSection}>
						<div className={styles.sideLabel}>{i18n._(MY_APPLICATIONS_DESCRIPTOR)}</div>
						{applications.map((application) => (
							<button
								key={application.id}
								type="button"
								className={styles.sideItem}
								onClick={() => onSelectApplication(application.id)}
							>
								<AppAvatar application={application} />
								<span className={styles.sideItemText}>{application.name}</span>
								{application.team_id ? (
									<span className={styles.sideItemMeta}>
										<UsersIcon size={13} />
									</span>
								) : null}
							</button>
						))}
						<button type="button" className={styles.sideNewButton} onClick={onNewApplication}>
							<PlusIcon size={15} />
							{i18n._(NEW_APPLICATION_DESCRIPTOR)}
						</button>
					</div>
					<div className={styles.sideSection}>
						<div className={styles.sideLabel}>{i18n._(TEAMS_DESCRIPTOR)}</div>
						{teams.map((team) => (
							<button
								key={team.id}
								type="button"
								className={
									screen === 'team' && selectedTeamId === team.id
										? `${styles.sideItem} ${styles.sideItemActive}`
										: styles.sideItem
								}
								onClick={() => onSelectTeam(team.id)}
							>
								<span className={styles.sideItemIcon}>
									<UsersIcon size={17} />
								</span>
								<span className={styles.sideItemText}>{team.name}</span>
								<span className={styles.sideItemMeta}>{team.member_count}</span>
							</button>
						))}
						<button type="button" className={styles.sideNewButton} onClick={onNewTeam}>
							<PlusIcon size={15} />
							{i18n._(NEW_TEAM_DESCRIPTOR)}
						</button>
					</div>
					<div className={styles.sideSection}>
						<div className={styles.sideLabel}>{i18n._(RESOURCES_DESCRIPTOR)}</div>
						<a
							className={styles.sideItem}
							href="https://docs.larixy.xyz/bots/your-first-bot"
							target="_blank"
							rel="noreferrer"
						>
							<span className={styles.sideItemIcon}>
								<BookOpenIcon size={17} />
							</span>
							<span className={styles.sideItemText}>{i18n._(DOCUMENTATION_DESCRIPTOR)}</span>
						</a>
						<a
							className={styles.sideItem}
							href="https://docs.larixy.xyz/bots/sdk"
							target="_blank"
							rel="noreferrer"
						>
							<span className={styles.sideItemIcon}>
								<CodeIcon size={17} />
							</span>
							<span className={styles.sideItemText}>{i18n._(SDK_GUIDE_DESCRIPTOR)}</span>
						</a>
					</div>
				</>
			)}
		</div>
	);
};
