// SPDX-License-Identifier: AGPL-3.0-or-later

import * as Modal from '@app/features/app/components/dialogs/Modal';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {Input} from '@app/features/ui/components/form/FormInput';
import {Field} from '@app/features/developers/components/DeveloperShared';
import DeveloperPortalState from '@app/features/developers/state/DeveloperPortalState';
import {pushApiErrorModal} from '@app/lib/forms';
import type {TeamResponse} from '@larixy/schema/src/domains/developer/DeveloperTeamSchemas';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useState} from 'react';

const CREATE_TEAM_DESCRIPTOR = msg({
	message: 'Create team',
	comment: 'Modal title in the developer portal.',
});
const TEAM_NAME_DESCRIPTOR = msg({
	message: 'Team name',
	comment: 'Field label in the developer portal.',
});
const TEAM_NAME_PLACEHOLDER_DESCRIPTOR = msg({
	message: 'My studio',
	comment: 'Placeholder in the developer portal.',
});
const CANCEL_DESCRIPTOR = msg({
	message: 'Cancel',
	comment: 'Button label in the developer portal.',
});
const CREATE_DESCRIPTOR = msg({
	message: 'Create',
	comment: 'Button label in the developer portal.',
});
const COULD_NOT_CREATE_DESCRIPTOR = msg({
	message: "Couldn't create team",
	comment: 'Error modal title in the developer portal.',
});

interface CreateTeamModalProps {
	onCreated: (team: TeamResponse) => void;
}

export const CreateTeamModal: React.FC<CreateTeamModalProps> = observer(({onCreated}) => {
	const {i18n} = useLingui();
	const store = DeveloperPortalState;
	const [name, setName] = useState('');
	const [creating, setCreating] = useState(false);

	const handleCreate = async () => {
		const trimmed = name.trim();
		if (!trimmed) return;
		setCreating(true);
		try {
			const team = await store.createTeam(trimmed);
			ModalCommands.pop();
			onCreated(team);
		} catch (err) {
			pushApiErrorModal(i18n, err, i18n._(COULD_NOT_CREATE_DESCRIPTOR));
			setCreating(false);
		}
	};

	return (
		<Modal.Root size="small" centered>
			<Modal.Header title={i18n._(CREATE_TEAM_DESCRIPTOR)} />
			<Modal.Content>
				<Modal.ContentLayout>
					<Field label={i18n._(TEAM_NAME_DESCRIPTOR)}>
						<Input
							value={name}
							onChange={(event) => setName(event.target.value)}
							placeholder={i18n._(TEAM_NAME_PLACEHOLDER_DESCRIPTOR)}
							maxLength={100}
							autoFocus
							onKeyDown={(event) => {
								if (event.key === 'Enter') {
									event.preventDefault();
									void handleCreate();
								}
							}}
						/>
					</Field>
				</Modal.ContentLayout>
			</Modal.Content>
			<Modal.Footer>
				<Button type="button" variant="secondary" onClick={() => ModalCommands.pop()} disabled={creating}>
					{i18n._(CANCEL_DESCRIPTOR)}
				</Button>
				<Button type="button" variant="primary" submitting={creating} disabled={!name.trim()} onClick={handleCreate}>
					{i18n._(CREATE_DESCRIPTOR)}
				</Button>
			</Modal.Footer>
		</Modal.Root>
	);
});
