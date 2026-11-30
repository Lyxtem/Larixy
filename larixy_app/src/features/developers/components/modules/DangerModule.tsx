// SPDX-License-Identifier: AGPL-3.0-or-later

import * as Modal from '@app/features/app/components/dialogs/Modal';
import type {DeveloperApplication} from '@app/features/devtools/models/DeveloperApplication';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {Input} from '@app/features/ui/components/form/FormInput';
import styles from '@app/features/developers/components/DeveloperPortal.module.css';
import {Field, ModuleHeader, SectionCard} from '@app/features/developers/components/DeveloperShared';
import DeveloperPortalState from '@app/features/developers/state/DeveloperPortalState';
import {canAdminister} from '@app/features/developers/utils/DeveloperPortalUtils';
import {pushApiErrorModal} from '@app/lib/forms';
import {msg} from '@lingui/core/macro';
import {Trans, useLingui} from '@lingui/react/macro';
import {TrashIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useState} from 'react';

const TITLE_DESCRIPTOR = msg({
	message: 'Danger zone',
	comment: 'Developer portal module title.',
});
const SUBTITLE_DESCRIPTOR = msg({
	message: 'Irreversible actions for this application.',
	comment: 'Developer portal module subtitle.',
});
const DELETE_CARD_DESCRIPTOR = msg({
	message: 'Delete this application',
	comment: 'Card title in the developer portal.',
});
const DELETE_BODY_DESCRIPTOR = msg({
	message:
		'Deleting removes the application, its bot user, its credentials and its directory listing. Servers keep their data, but the bot stops working immediately. This cannot be undone.',
	comment: 'Text in the developer portal.',
});
const DELETE_BUTTON_DESCRIPTOR = msg({
	message: 'Delete application',
	comment: 'Button label in the developer portal.',
});
const DELETE_MODAL_TITLE_DESCRIPTOR = msg({
	message: 'Delete application',
	comment: 'Modal title in the developer portal.',
});
const TYPE_NAME_DESCRIPTOR = msg({
	message: 'Type the application name to confirm',
	comment: 'Field label in the developer portal.',
});
const CANCEL_DESCRIPTOR = msg({
	message: 'Cancel',
	comment: 'Button label in the developer portal.',
});
const DELETED_DESCRIPTOR = msg({
	message: 'Application deleted',
	comment: 'Toast in the developer portal.',
});
const COULD_NOT_DELETE_DESCRIPTOR = msg({
	message: "Couldn't delete application",
	comment: 'Error modal title in the developer portal.',
});
const ADMIN_ONLY_DESCRIPTOR = msg({
	message: 'Only the owner or a team admin can delete this application.',
	comment: 'Notice in the developer portal.',
});

interface DangerModuleProps {
	application: DeveloperApplication;
	onDeleted: () => void;
}

const DeleteApplicationModal: React.FC<{application: DeveloperApplication; onDeleted: () => void}> = observer(
	({application, onDeleted}) => {
		const {i18n} = useLingui();
		const store = DeveloperPortalState;
		const [typedName, setTypedName] = useState('');
		const [deleting, setDeleting] = useState(false);
		const matches = typedName === application.name;

		const handleDelete = async () => {
			if (!matches) return;
			setDeleting(true);
			try {
				await store.deleteApplication(application.id);
				ToastCommands.createToast({type: 'success', children: i18n._(DELETED_DESCRIPTOR)});
				ModalCommands.pop();
				onDeleted();
			} catch (err) {
				pushApiErrorModal(i18n, err, i18n._(COULD_NOT_DELETE_DESCRIPTOR));
				setDeleting(false);
			}
		};

		return (
			<Modal.Root size="small" centered>
				<Modal.Header title={i18n._(DELETE_MODAL_TITLE_DESCRIPTOR)} />
				<Modal.Content>
					<Modal.ContentLayout>
						<div className={styles.fieldStack}>
							<p className={styles.fieldHint}>
								<Trans>
									Are you sure you want to delete <strong>{application.name}</strong>? This action cannot be
									undone. All associated data, including the bot user, will be permanently deleted.
								</Trans>
							</p>
							<Field label={i18n._(TYPE_NAME_DESCRIPTOR)}>
								<Input
									value={typedName}
									onChange={(event) => setTypedName(event.target.value)}
									placeholder={application.name}
									autoFocus
								/>
							</Field>
						</div>
					</Modal.ContentLayout>
				</Modal.Content>
				<Modal.Footer>
					<Button type="button" variant="secondary" onClick={() => ModalCommands.pop()} disabled={deleting}>
						{i18n._(CANCEL_DESCRIPTOR)}
					</Button>
					<Button
						type="button"
						variant="danger"
						submitting={deleting}
						disabled={!matches}
						onClick={handleDelete}
					>
						{i18n._(DELETE_BUTTON_DESCRIPTOR)}
					</Button>
				</Modal.Footer>
			</Modal.Root>
		);
	},
);

export const DangerModule: React.FC<DangerModuleProps> = observer(({application, onDeleted}) => {
	const {i18n} = useLingui();
	const canDelete = canAdminister(application.my_role) || !application.team_id;

	const openDeleteModal = () => {
		ModalCommands.push(modal(() => <DeleteApplicationModal application={application} onDeleted={onDeleted} />));
	};

	return (
		<>
			<ModuleHeader title={i18n._(TITLE_DESCRIPTOR)} subtitle={i18n._(SUBTITLE_DESCRIPTOR)} />
			<SectionCard title={i18n._(DELETE_CARD_DESCRIPTOR)} danger>
				<p className={styles.cardSub}>{i18n._(DELETE_BODY_DESCRIPTOR)}</p>
				{canDelete ? (
					<div className={styles.btnRow}>
						<Button variant="danger" compact onClick={openDeleteModal} leftIcon={<TrashIcon size={15} />}>
							{i18n._(DELETE_BUTTON_DESCRIPTOR)}
						</Button>
					</div>
				) : (
					<div className={styles.errorText}>{i18n._(ADMIN_ONLY_DESCRIPTOR)}</div>
				)}
			</SectionCard>
		</>
	);
});
