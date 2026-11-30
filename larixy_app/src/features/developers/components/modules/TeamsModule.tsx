// SPDX-License-Identifier: AGPL-3.0-or-later

import {ConfirmModal} from '@app/features/app/components/dialogs/ConfirmModal';
import type {DeveloperApplication} from '@app/features/devtools/models/DeveloperApplication';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {Combobox, type ComboboxOption} from '@app/features/ui/components/form/FormCombobox';
import styles from '@app/features/developers/components/DeveloperPortal.module.css';
import {Chip, Field, ModuleHeader, SectionCard} from '@app/features/developers/components/DeveloperShared';
import DeveloperPortalState from '@app/features/developers/state/DeveloperPortalState';
import {canAdminister} from '@app/features/developers/utils/DeveloperPortalUtils';
import * as AvatarUtils from '@app/features/user/utils/AvatarUtils';
import {pushApiErrorModal} from '@app/lib/forms';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect, useState} from 'react';

const TITLE_DESCRIPTOR = msg({
	message: 'Teams',
	comment: 'Developer portal module title.',
});
const SUBTITLE_DESCRIPTOR = msg({
	message: 'Who owns this application and who can work on it. Teams share access without sharing accounts.',
	comment: 'Developer portal module subtitle.',
});
const OWNER_DESCRIPTOR = msg({
	message: 'Owner',
	comment: 'Card title in the developer portal.',
});
const PERSONAL_OWNER_DESCRIPTOR = msg({
	message: 'Personal account',
	comment: 'Label in the developer portal.',
});
const PERSONAL_OWNER_SUBTITLE_DESCRIPTOR = msg({
	message: 'Only you can manage this application. Transfer it to a team to share access with other developers.',
	comment: 'Text in the developer portal.',
});
const TEAM_OWNER_SUBTITLE_DESCRIPTOR = msg({
	message: 'Every team member can work on this application according to their role.',
	comment: 'Text in the developer portal.',
});
const YOUR_ROLE_DESCRIPTOR = msg({
	message: 'Your role',
	comment: 'Label in the developer portal.',
});
const MEMBERS_DESCRIPTOR = msg({
	message: 'Members',
	comment: 'Card title in the developer portal.',
});
const OPEN_TEAM_DESCRIPTOR = msg({
	message: 'Open team settings',
	comment: 'Button label in the developer portal.',
});
const TRANSFER_DESCRIPTOR = msg({
	message: 'Transfer ownership',
	comment: 'Card title in the developer portal.',
});
const TRANSFER_SUBTITLE_DESCRIPTOR = msg({
	message: 'Move this application to a team you administer, or back to your personal account.',
	comment: 'Card subtitle in the developer portal.',
});
const TRANSFER_TARGET_DESCRIPTOR = msg({
	message: 'New owner',
	comment: 'Field label in the developer portal.',
});
const TRANSFER_BUTTON_DESCRIPTOR = msg({
	message: 'Transfer application',
	comment: 'Button label in the developer portal.',
});
const TRANSFER_CONFIRM_DESCRIPTOR = msg({
	message: 'Transfer this application?',
	comment: 'Confirmation prompt in the developer portal.',
});
const TRANSFERRED_DESCRIPTOR = msg({
	message: 'Application transferred',
	comment: 'Toast in the developer portal.',
});
const NO_TEAMS_DESCRIPTOR = msg({
	message: 'You have no teams yet. Create one from the portal home to transfer this application.',
	comment: 'Notice in the developer portal.',
});
const ADMIN_ONLY_DESCRIPTOR = msg({
	message: 'Only owners and admins can transfer this application.',
	comment: 'Notice in the developer portal.',
});
const COULD_NOT_TRANSFER_DESCRIPTOR = msg({
	message: "Couldn't transfer application",
	comment: 'Error modal title in the developer portal.',
});
const ROLE_LABELS: Record<string, ReturnType<typeof msg>> = {
	owner: msg({message: 'Owner', comment: 'Team role label in the developer portal.'}),
	admin: msg({message: 'Admin', comment: 'Team role label in the developer portal.'}),
	developer: msg({message: 'Developer', comment: 'Team role label in the developer portal.'}),
	read_only: msg({message: 'Read only', comment: 'Team role label in the developer portal.'}),
};

export function teamRoleLabel(role: string | null | undefined): ReturnType<typeof msg> | null {
	if (!role) return null;
	return ROLE_LABELS[role] ?? null;
}

interface TeamsModuleProps {
	application: DeveloperApplication;
	onOpenTeam: (teamId: string) => void;
}

export const TeamsModule: React.FC<TeamsModuleProps> = observer(({application, onOpenTeam}) => {
	const {i18n} = useLingui();
	const store = DeveloperPortalState;
	const owningTeam = application.team_id ? store.getTeam(application.team_id) : null;
	const [transferTarget, setTransferTarget] = useState<string>('');
	const [transferring, setTransferring] = useState(false);
	const canTransfer = canAdminister(application.my_role) || !application.team_id;

	useEffect(() => {
		if (application.team_id) {
			void store.fetchTeam(application.team_id);
		}
	}, [application.team_id, store]);

	const transferOptions: Array<ComboboxOption<string>> = [
		...(application.team_id ? [{value: '', label: i18n._(PERSONAL_OWNER_DESCRIPTOR)}] : []),
		...store.teams
			.filter((team) => team.id !== application.team_id && canAdminister(team.my_role))
			.map((team) => ({value: team.id, label: team.name})),
	];

	const handleTransfer = async () => {
		setTransferring(true);
		try {
			await store.transferApplication(application.id, transferTarget ? transferTarget : null);
			ToastCommands.createToast({type: 'success', children: i18n._(TRANSFERRED_DESCRIPTOR)});
		} catch (err) {
			pushApiErrorModal(i18n, err, i18n._(COULD_NOT_TRANSFER_DESCRIPTOR));
		} finally {
			setTransferring(false);
		}
	};

	const confirmTransfer = () => {
		ModalCommands.push(
			modal(() => (
				<ConfirmModal
					title={i18n._(TRANSFER_CONFIRM_DESCRIPTOR)}
					description={i18n._(TRANSFER_SUBTITLE_DESCRIPTOR)}
					primaryText={i18n._(TRANSFER_BUTTON_DESCRIPTOR)}
					primaryVariant="primary"
					onPrimary={handleTransfer}
				/>
			)),
		);
	};

	const roleDescriptor = teamRoleLabel(application.my_role);

	return (
		<>
			<ModuleHeader title={i18n._(TITLE_DESCRIPTOR)} subtitle={i18n._(SUBTITLE_DESCRIPTOR)} />
			<SectionCard title={i18n._(OWNER_DESCRIPTOR)}>
				<div className={styles.fieldStack}>
					<div className={styles.btnRow}>
						<strong>{owningTeam ? owningTeam.name : i18n._(PERSONAL_OWNER_DESCRIPTOR)}</strong>
						{roleDescriptor ? (
							<Chip>
								{i18n._(YOUR_ROLE_DESCRIPTOR)}: {i18n._(roleDescriptor)}
							</Chip>
						) : null}
					</div>
					<p className={styles.fieldHint}>
						{owningTeam ? i18n._(TEAM_OWNER_SUBTITLE_DESCRIPTOR) : i18n._(PERSONAL_OWNER_SUBTITLE_DESCRIPTOR)}
					</p>
					{owningTeam ? (
						<div className={styles.btnRow}>
							<Button variant="secondary" compact onClick={() => onOpenTeam(owningTeam.id)}>
								{i18n._(OPEN_TEAM_DESCRIPTOR)}
							</Button>
						</div>
					) : null}
				</div>
			</SectionCard>
			{owningTeam?.members ? (
				<SectionCard title={i18n._(MEMBERS_DESCRIPTOR)}>
					<div>
						{owningTeam.members.map((member) => {
							const memberRole = teamRoleLabel(member.role);
							return (
								<div key={member.user.id} className={styles.memberRow}>
									<span className={styles.memberAvatar}>
										<img
											src={AvatarUtils.getUserAvatarURL(
												{id: member.user.id, avatar: member.user.avatar},
												false,
											)}
											alt=""
										/>
									</span>
									<span className={styles.memberInfo}>
										<span className={styles.memberName}>
											{member.user.username}#{member.user.discriminator}
										</span>
									</span>
									{memberRole ? <Chip>{i18n._(memberRole)}</Chip> : null}
								</div>
							);
						})}
					</div>
				</SectionCard>
			) : null}
			<SectionCard title={i18n._(TRANSFER_DESCRIPTOR)} subtitle={i18n._(TRANSFER_SUBTITLE_DESCRIPTOR)}>
				{!canTransfer ? (
					<div className={styles.errorText}>{i18n._(ADMIN_ONLY_DESCRIPTOR)}</div>
				) : transferOptions.length === 0 ? (
					<div className={styles.fieldHint}>{i18n._(NO_TEAMS_DESCRIPTOR)}</div>
				) : (
					<div className={styles.fieldStack}>
						<Field label={i18n._(TRANSFER_TARGET_DESCRIPTOR)}>
							<Combobox
								options={transferOptions}
								value={transferTarget}
								onChange={(value) => setTransferTarget(value ?? '')}
								isSearchable={false}
							/>
						</Field>
						<div className={styles.btnRow}>
							<Button
								variant="primary"
								compact
								submitting={transferring}
								disabled={application.team_id ? transferTarget === application.team_id : transferTarget === ''}
								onClick={confirmTransfer}
							>
								{i18n._(TRANSFER_BUTTON_DESCRIPTOR)}
							</Button>
						</div>
					</div>
				)}
			</SectionCard>
		</>
	);
});
