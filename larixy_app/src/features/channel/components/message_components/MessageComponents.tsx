// SPDX-License-Identifier: AGPL-3.0-or-later

import {SpoilerOverlay} from '@app/features/app/components/shared/SpoilerOverlay';
import {getBorderColor} from '@app/features/channel/components/embeds/channel_embed/ChannelEmbedShared';
import {MessageComponentButton} from '@app/features/channel/components/message_components/MessageComponentButton';
import {MessageComponentSelect} from '@app/features/channel/components/message_components/MessageComponentSelect';
import styles from '@app/features/channel/components/message_components/MessageComponents.module.css';
import {SafeMarkdown} from '@app/features/messaging/components/markdown';
import {MarkdownContext} from '@app/features/messaging/components/markdown/renderers/RendererTypes';
import type {MarkdownParseOptions} from '@app/features/messaging/components/markdown/renderers/RendererTypes';
import type {Message} from '@app/features/messaging/models/MessagingMessage';
import markupStyles from '@app/features/theme/styles/Markup.module.css';
import {ComponentTypes, SeparatorSpacing} from '@larixy/constants/src/ComponentConstants';
import type {
	MessageComponent,
	MessageComponentActionRow,
	MessageComponentContainer,
	MessageComponentSeparator,
	MessageComponentTextDisplay,
} from '@larixy/schema/src/domains/message/ComponentSchemas';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import {useMemo, useState} from 'react';

interface MessageComponentsProps {
	message: Message;
	interactive: boolean;
}

/**
 * Renders a message's component tree (action rows, buttons, selects, text
 * displays, containers and separators). In classic mode the caller places it
 * below the message content/embeds; with the IS_COMPONENTS_V2 flag it is the
 * message's only body.
 */
export const MessageComponents = observer(function MessageComponents({message, interactive}: MessageComponentsProps) {
	if (message.components.length === 0) return null;
	return (
		<div className={styles.components} data-flx="channel.message-components">
			{message.components.map((component, index) => (
				<MessageComponentNode
					key={component.id ?? `component-${index}`}
					component={component}
					message={message}
					interactive={interactive}
				/>
			))}
		</div>
	);
});

interface MessageComponentNodeProps {
	component: MessageComponent;
	message: Message;
	interactive: boolean;
}

function MessageComponentNode({component, message, interactive}: MessageComponentNodeProps) {
	switch (component.type) {
		case ComponentTypes.ACTION_ROW:
			return <MessageComponentActionRow component={component} message={message} interactive={interactive} />;
		case ComponentTypes.BUTTON:
			return <MessageComponentButton component={component} message={message} interactive={interactive} />;
		case ComponentTypes.STRING_SELECT:
			return <MessageComponentSelect component={component} message={message} interactive={interactive} />;
		case ComponentTypes.TEXT_DISPLAY:
			return <MessageComponentTextDisplay component={component} message={message} />;
		case ComponentTypes.SEPARATOR:
			return <MessageComponentSeparatorView component={component} />;
		case ComponentTypes.CONTAINER:
			return <MessageComponentContainerView component={component} message={message} interactive={interactive} />;
		default:
			return null;
	}
}

function MessageComponentActionRow({
	component,
	message,
	interactive,
}: {
	component: MessageComponentActionRow;
	message: Message;
	interactive: boolean;
}) {
	return (
		<div className={styles.actionRow} data-flx="channel.message-components.action-row">
			{component.components.map((child, index) => (
				<MessageComponentNode
					key={child.id ?? child.custom_id ?? `row-component-${index}`}
					component={child}
					message={message}
					interactive={interactive}
				/>
			))}
		</div>
	);
}

function MessageComponentTextDisplay({component, message}: {component: MessageComponentTextDisplay; message: Message}) {
	const markdownOptions = useMemo<MarkdownParseOptions>(
		() => ({
			context: MarkdownContext.STANDARD_WITH_JUMBO,
			messageId: message.id,
			channelId: message.channelId,
			mentionChannels: message.mentionChannels,
		}),
		[message.id, message.channelId, message.mentionChannels],
	);
	return (
		<div className={clsx(markupStyles.markup, styles.textDisplay)} dir="auto" data-flx="channel.message-components.text-display">
			<SafeMarkdown content={component.content} options={markdownOptions} />
		</div>
	);
}

function MessageComponentSeparatorView({component}: {component: MessageComponentSeparator}) {
	return (
		<div
			className={clsx(
				styles.separator,
				component.spacing === SeparatorSpacing.LARGE ? styles.separatorLarge : styles.separatorSmall,
				component.divider === false && styles.separatorNoDivider,
			)}
			role="separator"
			data-flx="channel.message-components.separator"
		/>
	);
}

function MessageComponentContainerView({
	component,
	message,
	interactive,
}: {
	component: MessageComponentContainer;
	message: Message;
	interactive: boolean;
}) {
	const [revealed, setRevealed] = useState(!(component.spoiler ?? false));
	const children = component.components.map((child, index) => (
		<MessageComponentNode
			key={child.id ?? `container-component-${index}`}
			component={child}
			message={message}
			interactive={interactive}
		/>
	));
	return (
		<div
			className={styles.container}
			style={{borderInlineStartColor: getBorderColor(component.accent_color ?? undefined)}}
			data-flx="channel.message-components.container"
		>
			{component.spoiler ? (
				<SpoilerOverlay hidden={!revealed} onReveal={() => setRevealed(true)}>
					<div className={styles.containerChildren} data-flx="channel.message-components.container.children">
						{children}
					</div>
				</SpoilerOverlay>
			) : (
				<div className={styles.containerChildren} data-flx="channel.message-components.container.children">
					{children}
				</div>
			)}
		</div>
	);
}
