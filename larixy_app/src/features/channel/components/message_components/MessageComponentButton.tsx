// SPDX-License-Identifier: AGPL-3.0-or-later

import {ComponentEmojiView} from '@app/features/channel/components/message_components/ComponentEmojiView';
import styles from '@app/features/channel/components/message_components/MessageComponents.module.css';
import * as InteractionCommands from '@app/features/messaging/commands/InteractionCommands';
import type {Message} from '@app/features/messaging/models/MessagingMessage';
import InteractionState from '@app/features/messaging/state/InteractionState';
import {openExternalUrlWithWarning} from '@app/features/messaging/utils/ExternalLinkUtils';
import TrustedDomain from '@app/features/trusted_domain/state/TrustedDomain';
import {Spinner} from '@app/features/ui/components/Spinner';
import {ButtonStyles, ComponentTypes} from '@larixy/constants/src/ComponentConstants';
import type {MessageComponentButton as MessageComponentButtonData} from '@larixy/schema/src/domains/message/ComponentSchemas';
import {ArrowSquareOutIcon} from '@phosphor-icons/react';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import type {MouseEvent} from 'react';
import {useCallback} from 'react';

const BUTTON_STYLE_CLASS_NAMES: Record<number, string> = {
	[ButtonStyles.PRIMARY]: styles.buttonPrimary,
	[ButtonStyles.SECONDARY]: styles.buttonSecondary,
	[ButtonStyles.SUCCESS]: styles.buttonSuccess,
	[ButtonStyles.DANGER]: styles.buttonDanger,
	[ButtonStyles.LINK]: styles.buttonSecondary,
};

interface MessageComponentButtonProps {
	component: MessageComponentButtonData;
	message: Message;
	interactive: boolean;
}

export const MessageComponentButton = observer(function MessageComponentButton({
	component,
	message,
	interactive,
}: MessageComponentButtonProps) {
	const isLink = component.style === ButtonStyles.LINK;
	const pending = !isLink && InteractionState.isPending(message.id, component.custom_id);
	const disabled = component.disabled ?? false;

	const handleClick = useCallback(() => {
		if (!component.custom_id) return;
		void InteractionCommands.submitComponentInteraction({
			message,
			customId: component.custom_id,
			componentType: ComponentTypes.BUTTON,
		});
	}, [component.custom_id, message]);

	const handleLinkClick = useCallback(
		(event: MouseEvent<HTMLAnchorElement>) => {
			event.stopPropagation();
			if (!component.url) return;
			try {
				const parsed = new URL(component.url);
				if (!TrustedDomain.isTrustedDomain(parsed.hostname)) {
					event.preventDefault();
					openExternalUrlWithWarning(component.url);
				}
			} catch {
				event.preventDefault();
			}
		},
		[component.url],
	);

	const content = (
		<>
			{component.emoji && <ComponentEmojiView emoji={component.emoji} />}
			{component.label && <span data-flx="channel.message-components.button.label">{component.label}</span>}
			{isLink && (
				<ArrowSquareOutIcon
					className={styles.buttonLinkIcon}
					data-flx="channel.message-components.button.link-icon"
				/>
			)}
		</>
	);

	if (isLink) {
		return (
			<a
				className={clsx(styles.button, BUTTON_STYLE_CLASS_NAMES[component.style], disabled && styles.buttonDisabled)}
				href={disabled ? undefined : component.url}
				target="_blank"
				rel="noopener noreferrer"
				aria-disabled={disabled || undefined}
				onClick={disabled ? (event) => event.preventDefault() : handleLinkClick}
				data-flx="channel.message-components.button.link"
			>
				{content}
			</a>
		);
	}

	return (
		<button
			type="button"
			className={clsx(styles.button, BUTTON_STYLE_CLASS_NAMES[component.style])}
			disabled={disabled || !interactive || pending}
			onClick={handleClick}
			data-flx="channel.message-components.button"
		>
			{pending ? <Spinner size="small" /> : content}
		</button>
	);
});
