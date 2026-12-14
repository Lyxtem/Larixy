// SPDX-License-Identifier: AGPL-3.0-or-later

import {ComponentEmojiView} from '@app/features/channel/components/message_components/ComponentEmojiView';
import styles from '@app/features/channel/components/message_components/MessageComponents.module.css';
import * as InteractionCommands from '@app/features/messaging/commands/InteractionCommands';
import type {Message} from '@app/features/messaging/models/MessagingMessage';
import InteractionState from '@app/features/messaging/state/InteractionState';
import {Spinner} from '@app/features/ui/components/Spinner';
import {usePortalHost} from '@app/features/ui/overlay/PortalHostContext';
import {autoUpdate, FloatingPortal, flip, offset, shift, size, useFloating} from '@floating-ui/react';
import {ComponentTypes} from '@larixy/constants/src/ComponentConstants';
import type {MessageComponentStringSelect} from '@larixy/schema/src/domains/message/ComponentSchemas';
import {Trans} from '@lingui/react/macro';
import {CaretDownIcon, CheckIcon} from '@phosphor-icons/react';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import {useCallback, useMemo, useState} from 'react';

interface MessageComponentSelectProps {
	component: MessageComponentStringSelect;
	message: Message;
	interactive: boolean;
}

/**
 * String select menu rendered inside a message. Single-value menus submit as
 * soon as an option is picked; multi-value menus collect a selection that is
 * submitted with the confirm button (or when the menu closes).
 */
export const MessageComponentSelect = observer(function MessageComponentSelect({
	component,
	message,
	interactive,
}: MessageComponentSelectProps) {
	const minValues = component.min_values ?? 1;
	const maxValues = component.max_values ?? 1;
	const disabled = (component.disabled ?? false) || !interactive;
	const pending = InteractionState.isPending(message.id, component.custom_id);

	const [open, setOpen] = useState(false);
	const [selectedValues, setSelectedValues] = useState<ReadonlyArray<string>>(() =>
		component.options.filter((option) => option.default).map((option) => option.value),
	);
	const [dirty, setDirty] = useState(false);

	const portalHost = usePortalHost();
	const {refs, floatingStyles, isPositioned} = useFloating({
		open,
		placement: 'bottom-start',
		whileElementsMounted: autoUpdate,
		middleware: [
			offset(4),
			flip({padding: 8}),
			shift({padding: 8}),
			size({
				padding: 8,
				apply({availableHeight, rects, elements}) {
					Object.assign(elements.floating.style, {
						width: `${rects.reference.width}px`,
						maxHeight: `${Math.min(availableHeight, 256)}px`,
					});
				},
			}),
		],
	});

	const selectedOptions = useMemo(
		() => component.options.filter((option) => selectedValues.includes(option.value)),
		[component.options, selectedValues],
	);

	const submit = useCallback(
		(values: ReadonlyArray<string>) => {
			if (!component.custom_id) return;
			void InteractionCommands.submitComponentInteraction({
				message,
				customId: component.custom_id,
				componentType: ComponentTypes.STRING_SELECT,
				values,
			});
		},
		[component.custom_id, message],
	);

	const close = useCallback(
		(submitDirty: boolean) => {
			setOpen(false);
			if (submitDirty && dirty && selectedValues.length >= minValues && selectedValues.length <= maxValues) {
				submit(selectedValues);
			}
			setDirty(false);
		},
		[dirty, maxValues, minValues, selectedValues, submit],
	);

	const handleOptionClick = useCallback(
		(value: string) => {
			if (disabled || pending) return;
			if (maxValues === 1) {
				setSelectedValues([value]);
				setOpen(false);
				submit([value]);
				return;
			}
			setSelectedValues((previous) => {
				const next = previous.includes(value)
					? previous.filter((entry) => entry !== value)
					: previous.length < maxValues
						? [...previous, value]
						: previous;
				return next;
			});
			setDirty(true);
		},
		[disabled, maxValues, pending, submit],
	);

	const canConfirm = selectedValues.length >= minValues && selectedValues.length <= maxValues;

	return (
		<div className={styles.selectWrapper} data-flx="channel.message-components.select">
			<button
				ref={refs.setReference}
				type="button"
				className={clsx(styles.selectTrigger, open && styles.selectTriggerOpen)}
				disabled={disabled || pending}
				aria-haspopup="listbox"
				aria-expanded={open}
				onClick={() => (open ? close(true) : setOpen(true))}
				data-flx="channel.message-components.select.trigger"
			>
				<span
					className={clsx(styles.selectTriggerLabel, selectedOptions.length === 0 && styles.selectTriggerPlaceholder)}
					data-flx="channel.message-components.select.trigger-label"
				>
					{pending ? (
						<Spinner size="small" />
					) : selectedOptions.length > 0 ? (
						selectedOptions.map((option) => option.label).join(', ')
					) : (
						(component.placeholder ?? <Trans>Select an option</Trans>)
					)}
				</span>
				<CaretDownIcon className={styles.selectTriggerIcon} data-flx="channel.message-components.select.trigger-icon" />
			</button>
			{open && (
				<FloatingPortal root={portalHost ?? undefined} data-flx="channel.message-components.select.floating-portal">
					<div
						className={styles.selectBackdrop}
						onClick={() => close(true)}
						data-flx="channel.message-components.select.backdrop"
					/>
					<div
						ref={refs.setFloating}
						style={{...floatingStyles, visibility: isPositioned ? undefined : 'hidden'}}
						className={styles.selectPanel}
						role="listbox"
						aria-multiselectable={maxValues > 1 || undefined}
						data-flx="channel.message-components.select.panel"
					>
						{component.options.map((option) => {
							const selected = selectedValues.includes(option.value);
							return (
								<div
									key={option.value}
									role="option"
									aria-selected={selected}
									className={clsx(styles.selectOption, selected && styles.selectOptionSelected)}
									onClick={() => handleOptionClick(option.value)}
									data-flx="channel.message-components.select.option"
								>
									{option.emoji && <ComponentEmojiView emoji={option.emoji} />}
									<span className={styles.selectOptionText} data-flx="channel.message-components.select.option-text">
										<span
											className={styles.selectOptionLabel}
											data-flx="channel.message-components.select.option-label"
										>
											{option.label}
										</span>
										{option.description && (
											<span
												className={styles.selectOptionDescription}
												data-flx="channel.message-components.select.option-description"
											>
												{option.description}
											</span>
										)}
									</span>
									{selected && (
										<CheckIcon
											className={styles.selectOptionCheck}
											data-flx="channel.message-components.select.option-check"
										/>
									)}
								</div>
							);
						})}
						{maxValues > 1 && (
							<div className={styles.selectFooter} data-flx="channel.message-components.select.footer">
								<button
									type="button"
									className={clsx(styles.button, styles.buttonPrimary, styles.selectConfirmButton)}
									disabled={!canConfirm || pending}
									onClick={() => close(true)}
									data-flx="channel.message-components.select.confirm"
								>
									<CheckIcon className={styles.buttonLinkIcon} />
									<Trans>Confirm</Trans>
								</button>
							</div>
						)}
					</div>
				</FloatingPortal>
			)}
		</div>
	);
});
