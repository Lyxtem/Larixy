// SPDX-License-Identifier: AGPL-3.0-or-later

import {GENERIC_ERROR_BODY_DESCRIPTOR} from '@app/features/app/components/alerts/CommonErrorModalDescriptors';
import * as Modal from '@app/features/app/components/dialogs/Modal';
import * as InteractionCommands from '@app/features/messaging/commands/InteractionCommands';
import styles from '@app/features/messaging/components/modals/InteractionModal.module.css';
import type {
	InteractionModalCreatePayload,
	ModalTextInputComponent,
} from '@app/features/messaging/events/InteractionModalCreate';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {Form} from '@app/features/ui/components/form/Form';
import {Input, Textarea} from '@app/features/ui/components/form/FormInput';
import {msg} from '@lingui/core/macro';
import {Trans, useLingui} from '@lingui/react/macro';
import {WarningIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import {useCallback, useMemo, useState} from 'react';
import {useForm} from 'react-hook-form';

const SUBMIT_DESCRIPTOR = msg({
	message: 'Submit',
	comment: 'Submit button on a modal form opened by a bot or native interaction handler.',
});
const REQUIRED_FIELD_DESCRIPTOR = msg({
	message: 'This field is required',
	comment: 'Validation error shown under a required text input in an interaction modal that was left empty.',
});
const MIN_LENGTH_DESCRIPTOR = msg({
	message: 'Must be at least {minLength} characters',
	comment: 'Validation error shown under a text input in an interaction modal that is shorter than its minimum length.',
});
const MAX_LENGTH_DESCRIPTOR = msg({
	message: 'Must be at most {maxLength} characters',
	comment: 'Validation error shown under a text input in an interaction modal that is longer than its maximum length.',
});

/** Text input style for a paragraph (multi-line) field; anything else is a single-line field. */
const TEXT_INPUT_STYLE_PARAGRAPH = 2;

type FormInputs = Record<string, string>;

interface InteractionModalProps {
	payload: InteractionModalCreatePayload;
}

/**
 * Renders a modal requested by a bot or native handler through the gateway
 * (MODAL_CREATE). One field is rendered per text input of the modal
 * definition, in definition order; submitting posts the values back to the
 * API as a type 5 interaction and closes the modal. The response (a regular
 * or ephemeral message) arrives through the existing message flows.
 */
export const InteractionModal = observer(({payload}: InteractionModalProps) => {
	const {i18n} = useLingui();
	const [submitError, setSubmitError] = useState<string | null>(null);
	const [isSubmitting, setIsSubmitting] = useState(false);

	// Flatten the text inputs in definition order, keeping the row structure
	// so the submission can mirror it. Fields are named by flat index because
	// a custom_id is arbitrary text and cannot be used as a form path.
	const rows = useMemo(() => {
		let flatIndex = 0;
		return payload.components.map((row) => ({
			inputs: (row.components ?? [])
				.filter((component) => component?.type === 4)
				.map((input) => ({input, fieldName: `field_${flatIndex++}`})),
		}));
	}, [payload.components]);
	const fields = useMemo(() => rows.flatMap((row) => row.inputs), [rows]);
	const applicationName = payload.application_name;

	const form = useForm<FormInputs>({
		defaultValues: Object.fromEntries(fields.map(({input, fieldName}) => [fieldName, input.value ?? ''])),
	});

	const onSubmit = useCallback(
		async (data: FormInputs) => {
			setSubmitError(null);
			setIsSubmitting(true);
			try {
				await InteractionCommands.submitModalInteraction({
					modalId: payload.modal_id,
					customId: payload.custom_id,
					rows: rows.map((row) =>
						row.inputs.map(({input, fieldName}) => ({customId: input.custom_id, value: data[fieldName] ?? ''})),
					),
				});
				ModalCommands.pop();
			} catch {
				setSubmitError(i18n._(GENERIC_ERROR_BODY_DESCRIPTOR));
				setIsSubmitting(false);
			}
		},
		[i18n, payload.custom_id, payload.modal_id, rows],
	);

	const rulesFor = useCallback(
		(input: ModalTextInputComponent) => ({
			required: input.required ? i18n._(REQUIRED_FIELD_DESCRIPTOR) : undefined,
			minLength:
				input.min_length != null
					? {value: input.min_length, message: i18n._(MIN_LENGTH_DESCRIPTOR, {minLength: input.min_length})}
					: undefined,
			maxLength:
				input.max_length != null
					? {value: input.max_length, message: i18n._(MAX_LENGTH_DESCRIPTOR, {maxLength: input.max_length})}
					: undefined,
		}),
		[i18n],
	);

	return (
		<Modal.Root size="small" centered data-flx="messaging.interaction-modal.modal-root">
			<Form form={form} onSubmit={onSubmit} data-flx="messaging.interaction-modal.form.submit">
				<Modal.Header
					title={payload.title}
					onClose={ModalCommands.pop}
					data-flx="messaging.interaction-modal.modal-header"
				/>
				<Modal.Content contentClassName={styles.content} data-flx="messaging.interaction-modal.modal-content">
					{applicationName ? (
						<div className={styles.warning} data-flx="messaging.interaction-modal.warning">
							<WarningIcon className={styles.warningIcon} size={20} weight="fill" aria-hidden />
							<p className={styles.warningText}>
								<Trans comment="Security notice at the top of a modal form opened by a bot or native interaction handler, telling the user which application receives the form.">
									This form will be sent to <strong>{applicationName}</strong>. Do not share passwords or
									any kind of confidential information.
								</Trans>
							</p>
						</div>
					) : null}
					{fields.map(({input, fieldName}, index) => {
						const registration = form.register(fieldName, rulesFor(input));
						const error = form.formState.errors[fieldName]?.message;
						return input.style === TEXT_INPUT_STYLE_PARAGRAPH ? (
							<Textarea
								key={fieldName}
								data-flx="messaging.interaction-modal.textarea"
								{...registration}
								value={form.watch(fieldName) ?? ''}
								label={input.label}
								placeholder={input.placeholder}
								required={input.required}
								maxLength={input.max_length}
								error={error}
								autoFocus={index === 0}
							/>
						) : (
							<Input
								key={fieldName}
								data-flx="messaging.interaction-modal.input.text"
								{...registration}
								ref={registration.ref}
								label={input.label}
								placeholder={input.placeholder}
								required={input.required}
								maxLength={input.max_length}
								error={error}
								type="text"
								autoFocus={index === 0}
								spellCheck={false}
							/>
						);
					})}
					{submitError ? (
						<p className={styles.submitError} role="alert" data-flx="messaging.interaction-modal.submit-error">
							{submitError}
						</p>
					) : null}
				</Modal.Content>
				<Modal.Footer data-flx="messaging.interaction-modal.modal-footer">
					<Button
						onClick={ModalCommands.pop}
						variant="secondary"
						disabled={isSubmitting}
						data-flx="messaging.interaction-modal.button.cancel"
					>
						<Trans>Cancel</Trans>
					</Button>
					<Button type="submit" disabled={isSubmitting} data-flx="messaging.interaction-modal.button.submit">
						{i18n._(SUBMIT_DESCRIPTOR)}
					</Button>
				</Modal.Footer>
			</Form>
		</Modal.Root>
	);
});
