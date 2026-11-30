// SPDX-License-Identifier: AGPL-3.0-or-later

import {Routes} from '@app/app/Routes';
import type {DeveloperApplication} from '@app/features/devtools/models/DeveloperApplication';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import {useParams} from '@app/features/platform/components/router/RouterReact';
import * as RouterUtils from '@app/features/navigation/utils/RouterUtils';
import styles from '@app/features/developers/components/DeveloperPortal.module.css';
import {CreateTeamModal} from '@app/features/developers/components/CreateTeamModal';
import {DeveloperDetailScreen} from '@app/features/developers/components/DeveloperDetailScreen';
import {DeveloperListScreen} from '@app/features/developers/components/DeveloperListScreen';
import {
	DeveloperSidebar,
	moduleLabel,
	type DeveloperModuleId,
} from '@app/features/developers/components/DeveloperSidebar';
import {TeamScreen} from '@app/features/developers/components/TeamScreen';
import DeveloperPortalState from '@app/features/developers/state/DeveloperPortalState';
import {ApplicationCreateModal} from '@app/features/user/components/modals/tabs/applications_tab/ApplicationCreateModal';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {ListIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect, useState} from 'react';

const PORTAL_TITLE_DESCRIPTOR = msg({
	message: 'Developer Portal',
	comment: 'Title shown in the developer portal mobile top bar.',
});

type PortalScreen = 'list' | 'detail' | 'team';

export const DeveloperPortalPage: React.FC = observer(() => {
	const {i18n} = useLingui();
	const store = DeveloperPortalState;
	const params = useParams() as {appId?: string};
	const routeAppId = params.appId ?? null;
	const [screen, setScreen] = useState<PortalScreen>(routeAppId ? 'detail' : 'list');
	const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
	const [activeModule, setActiveModule] = useState<DeveloperModuleId>('general');
	const [drawerOpen, setDrawerOpen] = useState(false);

	useEffect(() => {
		void store.fetchApplications();
		void store.fetchTeams();
	}, [store]);

	useEffect(() => {
		if (routeAppId) {
			setScreen('detail');
			setSelectedTeamId(null);
		} else {
			setScreen((current) => (current === 'detail' ? 'list' : current));
		}
	}, [routeAppId]);

	const goHome = useCallback(() => {
		setDrawerOpen(false);
		setSelectedTeamId(null);
		setScreen('list');
		if (routeAppId) {
			RouterUtils.transitionTo(Routes.DEVELOPERS);
		}
	}, [routeAppId]);

	const selectApplication = useCallback((applicationId: string) => {
		setDrawerOpen(false);
		setSelectedTeamId(null);
		setActiveModule('general');
		setScreen('detail');
		RouterUtils.transitionTo(Routes.developerApplication(applicationId));
	}, []);

	const selectTeam = useCallback((teamId: string) => {
		setDrawerOpen(false);
		setSelectedTeamId(teamId);
		setScreen('team');
		if (routeAppId) {
			RouterUtils.transitionTo(Routes.DEVELOPERS);
		}
	}, [routeAppId]);

	const openCreateApplication = useCallback(() => {
		setDrawerOpen(false);
		ModalCommands.push(
			modal(() => (
				<ApplicationCreateModal
					onCreated={(application: DeveloperApplication) => {
						store.cacheApplication(application);
						setActiveModule('bot');
						setSelectedTeamId(null);
						setScreen('detail');
						RouterUtils.transitionTo(Routes.developerApplication(application.id));
					}}
				/>
			)),
		);
	}, [store]);

	const openCreateTeam = useCallback(() => {
		setDrawerOpen(false);
		ModalCommands.push(
			modal(() => (
				<CreateTeamModal
					onCreated={(team) => {
						setSelectedTeamId(team.id);
						setScreen('team');
					}}
				/>
			)),
		);
	}, []);

	const selectedApplication = routeAppId ? store.getApplication(routeAppId) : null;
	const topbarTitle =
		screen === 'detail' && selectedApplication
			? selectedApplication.name
			: screen === 'team' && selectedTeamId
				? (store.getTeam(selectedTeamId)?.name ?? i18n._(PORTAL_TITLE_DESCRIPTOR))
				: i18n._(PORTAL_TITLE_DESCRIPTOR);

	return (
		<div className={styles.page}>
			<div className={styles.topbar}>
				<button
					type="button"
					className={styles.iconButton}
					aria-label="Menu"
					onClick={() => setDrawerOpen((open) => !open)}
				>
					<ListIcon size={18} />
				</button>
				<span className={styles.topbarTitle}>{topbarTitle}</span>
				{screen === 'detail' ? (
					<span className={styles.chip} style={{marginLeft: 'auto'}}>
						{i18n._(moduleLabel(activeModule))}
					</span>
				) : null}
			</div>
			<div className={styles.shell}>
				{drawerOpen ? (
					<button
						type="button"
						className={styles.sidebarScrim}
						aria-label="Close menu"
						onClick={() => setDrawerOpen(false)}
					/>
				) : null}
				<aside className={drawerOpen ? `${styles.sidebar} ${styles.sidebarOpen}` : styles.sidebar}>
					<DeveloperSidebar
						screen={screen}
						applications={store.applications}
						teams={store.teams}
						selectedApplication={selectedApplication}
						selectedTeamId={selectedTeamId}
						activeModule={activeModule}
						onGoHome={goHome}
						onSelectApplication={selectApplication}
						onNewApplication={openCreateApplication}
						onSelectTeam={selectTeam}
						onNewTeam={openCreateTeam}
						onSelectModule={(module) => {
							setActiveModule(module);
							setDrawerOpen(false);
						}}
					/>
				</aside>
				<main className={styles.main}>
					<div className={styles.content}>
						{screen === 'detail' && routeAppId ? (
							<DeveloperDetailScreen
								applicationId={routeAppId}
								activeModule={activeModule}
								onSelectModule={setActiveModule}
								onOpenTeam={selectTeam}
								onDeleted={goHome}
								onBack={goHome}
							/>
						) : screen === 'team' && selectedTeamId ? (
							<TeamScreen teamId={selectedTeamId} onOpenApplication={selectApplication} onDeleted={goHome} />
						) : (
							<DeveloperListScreen
								onSelectApplication={selectApplication}
								onNewApplication={openCreateApplication}
								onSelectTeam={selectTeam}
								onNewTeam={openCreateTeam}
							/>
						)}
					</div>
				</main>
			</div>
		</div>
	);
});
