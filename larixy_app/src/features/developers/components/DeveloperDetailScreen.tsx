// SPDX-License-Identifier: AGPL-3.0-or-later

import {StatusSlate} from '@app/features/app/components/dialogs/shared/StatusSlate';
import type {DeveloperApplication} from '@app/features/devtools/models/DeveloperApplication';
import {TRY_AGAIN_DESCRIPTOR} from '@app/features/i18n/utils/CommonMessageDescriptors';
import styles from '@app/features/developers/components/DeveloperPortal.module.css';
import type {DeveloperModuleId} from '@app/features/developers/components/DeveloperSidebar';
import {AppAvatar, Chip} from '@app/features/developers/components/DeveloperShared';
import {AnalyticsModule} from '@app/features/developers/components/modules/AnalyticsModule';
import {BotModule} from '@app/features/developers/components/modules/BotModule';
import {DangerModule} from '@app/features/developers/components/modules/DangerModule';
import {DirectoryModule} from '@app/features/developers/components/modules/DirectoryModule';
import {GeneralModule} from '@app/features/developers/components/modules/GeneralModule';
import {InstallModule} from '@app/features/developers/components/modules/InstallModule';
import {OAuthModule} from '@app/features/developers/components/modules/OAuthModule';
import {TeamsModule, teamRoleLabel} from '@app/features/developers/components/modules/TeamsModule';
import {VerificationModule} from '@app/features/developers/components/modules/VerificationModule';
import DeveloperPortalState from '@app/features/developers/state/DeveloperPortalState';
import {msg} from '@lingui/core/macro';
import {Trans, useLingui} from '@lingui/react/macro';
import {WarningCircleIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect} from 'react';

const TEAM_APPLICATION_DESCRIPTOR = msg({
	message: 'Team application',
	comment: 'Label shown in the developer portal detail header.',
});
const PERSONAL_APPLICATION_DESCRIPTOR = msg({
	message: 'Personal application',
	comment: 'Label shown in the developer portal detail header.',
});
const BACK_TO_LIST_DESCRIPTOR = msg({
	message: 'Back to list',
	comment: 'Button label in the developer portal.',
});

interface DeveloperDetailScreenProps {
	applicationId: string;
	activeModule: DeveloperModuleId;
	onSelectModule: (module: DeveloperModuleId) => void;
	onOpenTeam: (teamId: string) => void;
	onDeleted: () => void;
	onBack: () => void;
}

export const DeveloperDetailScreen: React.FC<DeveloperDetailScreenProps> = observer(
	({applicationId, activeModule, onSelectModule, onOpenTeam, onDeleted, onBack}) => {
		const {i18n} = useLingui();
		const store = DeveloperPortalState;
		const application: DeveloperApplication | null = store.getApplication(applicationId);

		useEffect(() => {
			if (!store.getApplication(applicationId)) {
				void store.fetchApplication(applicationId);
			}
		}, [applicationId, store]);

		if (!application) {
			if (store.isLoadingDetail) {
				return <div className={styles.emptyState}>…</div>;
			}
			return (
				<StatusSlate
					Icon={WarningCircleIcon}
					title={<Trans>Couldn't load this application</Trans>}
					description={<Trans>Try again or go back to the applications list.</Trans>}
					fullHeight={true}
					actions={[
						{
							text: i18n._(TRY_AGAIN_DESCRIPTOR),
							onClick: () => void store.fetchApplication(applicationId),
						},
						{
							text: i18n._(BACK_TO_LIST_DESCRIPTOR),
							onClick: onBack,
							variant: 'secondary',
						},
					]}
				/>
			);
		}

		const roleDescriptor = teamRoleLabel(application.my_role);

		return (
			<>
				<div className={styles.btnRow} style={{alignItems: 'center'}}>
					<AppAvatar application={application} large />
					<div style={{minWidth: 0}}>
						<div style={{fontSize: 20, fontWeight: 800}}>{application.name}</div>
						<div className={styles.btnRow} style={{marginTop: 4}}>
							<Chip>
								{application.team_id
									? i18n._(TEAM_APPLICATION_DESCRIPTOR)
									: i18n._(PERSONAL_APPLICATION_DESCRIPTOR)}
							</Chip>
							{roleDescriptor ? <Chip>{i18n._(roleDescriptor)}</Chip> : null}
							<Chip>{application.id}</Chip>
						</div>
					</div>
				</div>
				{activeModule === 'general' ? (
					<GeneralModule key={application.id} application={application} onGoModule={onSelectModule} />
				) : null}
				{activeModule === 'bot' ? <BotModule key={application.id} application={application} /> : null}
				{activeModule === 'oauth' ? <OAuthModule key={application.id} application={application} /> : null}
				{activeModule === 'install' ? <InstallModule key={application.id} application={application} /> : null}
				{activeModule === 'teams' ? (
					<TeamsModule key={application.id} application={application} onOpenTeam={onOpenTeam} />
				) : null}
				{activeModule === 'analytics' ? (
					<AnalyticsModule key={application.id} application={application} />
				) : null}
				{activeModule === 'verification' ? (
					<VerificationModule key={application.id} application={application} />
				) : null}
				{activeModule === 'directory' ? (
					<DirectoryModule key={application.id} application={application} />
				) : null}
				{activeModule === 'danger' ? (
					<DangerModule key={application.id} application={application} onDeleted={onDeleted} />
				) : null}
			</>
		);
	},
);
