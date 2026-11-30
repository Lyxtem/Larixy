// SPDX-License-Identifier: AGPL-3.0-or-later

import {ConfirmModal} from '@app/features/app/components/dialogs/ConfirmModal';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {Combobox, type ComboboxOption} from '@app/features/ui/components/form/FormCombobox';
import {Input} from '@app/features/ui/components/form/FormInput';
import styles from '@app/features/developers/components/DeveloperPortal.module.css';
import {
	AppAvatar,
	Chip,
	Field,
	ModuleHeader,
	SAVED_DESCRIPTOR,
	SaveRow,
	SectionCard,
} from '@app/features/developers/components/DeveloperShared';
import {teamRoleLabel} from '@app/features/developers/components/modules/TeamsModule';
import DeveloperPortalState from '@app/features/developers/state/DeveloperPortalState';
import {canAdminister, isTeamOwner} from '@app/features/developers/utils/DeveloperPortalUtils';
import * as AvatarUtils from '@app/features/user/utils/AvatarUtils';
import {pushApiErrorModal} from '@app/lib/forms';
import {TeamRoles, type TeamRole} from '@larixy/constants/src/DeveloperConstants';
import {msg} from '@lingui/core/macro';
import {Trans, useLingui} from '@lingui/react/macro';
import {TrashIcon, UserPlusIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect, useState} from 'react';

const SETTINGS_DESCRIPTOR = msg({
	message: 'Team settings',
	comment: 'Card title in the developer portal.',
});
const TEAM_NAME_DESCRIPTOR = msg({
	message: 'Team name',
	comment: 'Field label in the developer portal.',
});
const MEMBERS_DESCRIPTOR = msg({
	message: 'Members',
	comment: 'Card title in the developer portal.',
});
const ADD_MEMBER_DESCRIPTOR = msg({
	message: 'Add member',
	comment: 'Card title in the developer portal.',
});
const ADD_MEMBER_SUBTITLE_DESCRIPTOR = msg({
	message: 'Add a developer by their user ID. They join immediately with the role you pick.',
	comment: 'Card subtitle in the developer portal.',
});
const USER_ID_DESCRIPTOR = msg({
	message: 'User ID',
	comment: 'Field label in the developer portal.',
});
const ROLE_DESCRIPTOR = msg({
	message: 'Role',
	comment: 'Field label in the developer portal.',
});
const ADD_BUTTON_DESCRIPTOR = msg({
	message: 'Add member',
	comment: 'Button label in the developer portal.',
});
const MEMBER_ADDED_DESCRIPTOR = msg({
	message: 'Member added',
	comment: 'Toast in the developer portal.',
});
const MEMBER_REMOVED_DESCRIPTOR = msg({
	message: 'Member removed',
	comment: 'Toast in the developer portal.',
});
const REMOVE_MEMBER_DESCRIPTOR = msg({
	message: 'Remove member?',
	comment: 'Confirmation prompt in the developer portal.',
});
const REMOVE_DESCRIPTOR = msg({
	message: 'Remove',
	comment: 'Button label in the developer portal.',
});
const TEAM_APPLICATIONS_DESCRIPTOR = msg({
	message: 'Team applications',
	comment: 'Card title in the developer portal.',
});
const NO_TEAM_APPLICATIONS_DESCRIPTOR = msg({
	message: 'No applications are owned by this team yet. Transfer one from its Teams module.',
	comment: 'Empty state in the developer portal.',
});
const DELETE_TEAM_DESCRIPTOR = msg({
	message: 'Delete team',
	comment: 'Card title in the developer portal.',
});
const DELETE_TEAM_BODY_DESCRIPTOR = msg({
	message:
		'Deleting the team removes it for every member. Applications owned by the team return to the team owner as personal applications.',
	comment: 'Text in the developer portal.',
});
const DELETE_TEAM_BUTTON_DESCRIPTOR = msg({
	message: 'Delete team',
	comment: 'Button label in the developer portal.',
});
const DELETE_TEAM_CONFIRM_DESCRIPTOR = msg({
	message: 'Delete this team?',
	comment: 'Confirmation prompt in the developer portal.',
});
const TEAM_DELETED_DESCRIPTOR = msg({
	message: 'Team deleted',
	comment: 'Toast in the developer portal.',
});
const OWNER_ONLY_DESCRIPTOR = msg({
	message: 'Only the team owner can delete the team.',
	comment: 'Notice in the developer portal.',
});
const ADMIN_ONLY_DESCRIPTOR = msg({
	message: 'Only owners and admins can manage members.',
	comment: 'Notice in the developer portal.',
});
const COULD_NOT_SAVE_DESCRIPTOR = msg({
	message: "Couldn't save changes",
	comment: 'Error modal title in the developer portal.',
});
const COULD_NOT_ADD_DESCRIPTOR = msg({
	message: "Couldn't add member",
	comment: 'Error modal title in the developer portal.',
});
const COULD_NOT_UPDATE_DESCRIPTOR = msg({
	message: "Couldn't update the team",
	comment: 'Error modal title in the developer portal.',
});
const ROLE_OPTIONS: Array<{value: Exclude<TeamRole, 'owner'>}> = [
	{value: TeamRoles.ADMIN},
	{value: TeamRoles.DEVELOPER},
	{value: TeamRoles.READ_ONLY},
];

interface TeamScreenProps {
	teamId: string;
	onOpenApplication: (applicationId: string) => void;
	onDeleted: () => void;
}

export const TeamScreen: React.FC<TeamScreenProps> = observer(({teamId, onOpenApplication, onDeleted}) => {
	const {i18n} = useLingui();
	const store = DeveloperPortalState;
	const team = store.getTeam(teamId);
	const [name, setName] = useState(team?.name ?? '');
	const [saving, setSaving] = useState(false);
	const [newUserId, setNewUserId] = useState('');
	const [newRole, setNewRole] = useState<Exclude<TeamRole, 'owner'>>(TeamRoles.DEVELOPER);
	const [adding, setAdding] = useState(false);

	useEffect(() => {
		void store.fetchTeam(teamId);
	}, [teamId, store]);

	useEffect(() => {
		if (team) {
			setName(team.name);
		}
	}, [team?.id]);

	if (!team) {
		return <div className={styles.emptyState}>…</div>;
	}

	const canManage = canAdminister(team.my_role);
	const teamApplications = store.applications.filter((application) => application.team_id === team.id);
	const roleComboboxOptions: Array<ComboboxOption<string>> = ROLE_OPTIONS.map((option) => {
		const label = teamRoleLabel(option.value);
		return {value: option.value, label: label ? i18n._(label) : option.value};
	});

	const handleSaveName = async () => {
		setSaving(true);
		try {
			await store.updateTeam(team.id, name.trim());
			ToastCommands.createToast({type: 'success', children: i18n._(SAVED_DESCRIPTOR)});
		} catch (err) {
			pushApiErrorModal(i18n, err, i18n._(COULD_NOT_SAVE_DESCRIPTOR));
		} finally {
			setSaving(false);
		}
	};

	const handleAddMember = async () => {
		const userId = newUserId.trim();
		if (!userId) return;
		setAdding(true);
		try {
			await store.addTeamMember(team.id, userId, newRole);
			setNewUserId('');
			ToastCommands.createToast({type: 'success', children: i18n._(MEMBER_ADDED_DESCRIPTOR)});
		} catch (err) {
			pushApiErrorModal(i18n, err, i18n._(COULD_NOT_ADD_DESCRIPTOR));
		} finally {
			setAdding(false);
		}
	};

	const handleRoleChange = async (userId: string, role: string) => {
		if (role !== TeamRoles.ADMIN && role !== TeamRoles.DEVELOPER && role !== TeamRoles.READ_ONLY) return;
		try {
			await store.updateTeamMemberRole(team.id, userId, role);
		} catch (err) {
			pushApiErrorModal(i18n, err, i18n._(COULD_NOT_UPDATE_DESCRIPTOR));
		}
	};

	const confirmRemoveMember = (userId: string, username: string) => {
		ModalCommands.push(
			modal(() => (
				<ConfirmModal
					title={i18n._(REMOVE_MEMBER_DESCRIPTOR)}
					description={
						<Trans>
							Remove <strong>{username}</strong> from this team? They lose access to its applications immediately.
						</Trans>
					}
					primaryText={i18n._(REMOVE_DESCRIPTOR)}
					primaryVariant="danger"
					onPrimary={async () => {
						try {
							await store.removeTeamMember(team.id, userId);
							ToastCommands.createToast({type: 'success', children: i18n._(MEMBER_REMOVED_DESCRIPTOR)});
						} catch (err) {
							pushApiErrorModal(i18n, err, i18n._(COULD_NOT_UPDATE_DESCRIPTOR));
						}
					}}
				/>
			)),
		);
	};

	const confirmDeleteTeam = () => {
		ModalCommands.push(
			modal(() => (
				<ConfirmModal
					title={i18n._(DELETE_TEAM_CONFIRM_DESCRIPTOR)}
					description={i18n._(DELETE_TEAM_BODY_DESCRIPTOR)}
					primaryText={i18n._(DELETE_TEAM_BUTTON_DESCRIPTOR)}
					primaryVariant="danger"
					onPrimary={async () => {
						try {
							await store.deleteTeam(team.id);
							ToastCommands.createToast({type: 'success', children: i18n._(TEAM_DELETED_DESCRIPTOR)});
							onDeleted();
						} catch (err) {
							pushApiErrorModal(i18n, err, i18n._(COULD_NOT_UPDATE_DESCRIPTOR));
						}
					}}
				/>
			)),
		);
	};

	return (
		<>
			<ModuleHeader title={team.name} />
			<SectionCard title={i18n._(SETTINGS_DESCRIPTOR)}>
				<Field label={i18n._(TEAM_NAME_DESCRIPTOR)}>
					<Input value={name} onChange={(event) => setName(event.target.value)} maxLength={100} disabled={!canManage} />
				</Field>
				{canManage ? (
					<SaveRow dirty={name.trim() !== team.name && name.trim().length > 0} saving={saving} onSave={handleSaveName} onDiscard={() => setName(team.name)} />
				) : null}
			</SectionCard>
			<SectionCard title={i18n._(MEMBERS_DESCRIPTOR)}>
				<div>
					{(team.members ?? []).map((member) => {
						const roleDescriptor = teamRoleLabel(member.role);
						const isOwner = member.role === TeamRoles.OWNER;
						return (
							<div key={member.user.id} className={styles.memberRow}>
								<span className={styles.memberAvatar}>
									<img
										src={AvatarUtils.getUserAvatarURL({id: member.user.id, avatar: member.user.avatar}, false)}
										alt=""
									/>
								</span>
								<span className={styles.memberInfo}>
									<span className={styles.memberName}>
										{member.user.username}#{member.user.discriminator}
									</span>
									<span className={styles.memberMeta}>{member.user.id}</span>
								</span>
								{canManage && !isOwner ? (
									<>
										<span className={styles.roleSelect}>
											<Combobox
												options={roleComboboxOptions}
												value={member.role}
												onChange={(value) => void handleRoleChange(member.user.id, String(value))}
												isSearchable={false}
											/>
										</span>
										<Button
											variant="secondary"
											compact
											onClick={() => confirmRemoveMember(member.user.id, member.user.username)}
										>
											<TrashIcon size={15} />
										</Button>
									</>
								) : roleDescriptor ? (
									<Chip>{i18n._(roleDescriptor)}</Chip>
								) : null}
							</div>
						);
					})}
				</div>
			</SectionCard>
			{canManage ? (
				<SectionCard title={i18n._(ADD_MEMBER_DESCRIPTOR)} subtitle={i18n._(ADD_MEMBER_SUBTITLE_DESCRIPTOR)}>
					<div className={styles.fieldStack}>
						<Field label={i18n._(USER_ID_DESCRIPTOR)}>
							<Input
								value={newUserId}
								onChange={(event) => setNewUserId(event.target.value)}
								placeholder="1234567890123456789"
							/>
						</Field>
						<Field label={i18n._(ROLE_DESCRIPTOR)}>
							<Combobox
								options={roleComboboxOptions}
								value={newRole}
								onChange={(value) => {
									if (value === TeamRoles.ADMIN || value === TeamRoles.DEVELOPER || value === TeamRoles.READ_ONLY) {
										setNewRole(value);
									}
								}}
								isSearchable={false}
							/>
						</Field>
						<div className={styles.btnRow}>
							<Button
								variant="primary"
								compact
								submitting={adding}
								disabled={!newUserId.trim()}
								onClick={handleAddMember}
								leftIcon={<UserPlusIcon size={15} />}
							>
								{i18n._(ADD_BUTTON_DESCRIPTOR)}
							</Button>
						</div>
					</div>
				</SectionCard>
			) : (
				<div className={styles.errorText}>{i18n._(ADMIN_ONLY_DESCRIPTOR)}</div>
			)}
			<SectionCard title={i18n._(TEAM_APPLICATIONS_DESCRIPTOR)}>
				{teamApplications.length === 0 ? (
					<p className={styles.fieldHint}>{i18n._(NO_TEAM_APPLICATIONS_DESCRIPTOR)}</p>
				) : (
					<div className={styles.fieldStack}>
						{teamApplications.map((application) => (
							<button
								key={application.id}
								type="button"
								className={styles.appCard}
								onClick={() => onOpenApplication(application.id)}
							>
								<AppAvatar application={application} large />
								<span className={styles.appCardMain}>
									<span className={styles.appCardName}>{application.name}</span>
									<span className={styles.appCardId}>ID: {application.id}</span>
								</span>
							</button>
						))}
					</div>
				)}
			</SectionCard>
			<SectionCard title={i18n._(DELETE_TEAM_DESCRIPTOR)} danger>
				<p className={styles.cardSub}>{i18n._(DELETE_TEAM_BODY_DESCRIPTOR)}</p>
				{isTeamOwner(team.my_role) ? (
					<div className={styles.btnRow}>
						<Button variant="danger" compact onClick={confirmDeleteTeam} leftIcon={<TrashIcon size={15} />}>
							{i18n._(DELETE_TEAM_BUTTON_DESCRIPTOR)}
						</Button>
					</div>
				) : (
					<div className={styles.errorText}>{i18n._(OWNER_ONLY_DESCRIPTOR)}</div>
				)}
			</SectionCard>
		</>
	);
});
