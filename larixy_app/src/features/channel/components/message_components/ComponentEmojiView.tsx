// SPDX-License-Identifier: AGPL-3.0-or-later

import {getEmojiRenderUrl} from '@app/features/messaging/utils/markdown/EmojiDetector';
import type {ComponentEmoji} from '@larixy/schema/src/domains/message/ComponentSchemas';
import {memo} from 'react';

import styles from './MessageComponents.module.css';

/** Renders the partial emoji attached to a message component (button or select option). */
export const ComponentEmojiView = memo(function ComponentEmojiView({emoji}: {emoji: ComponentEmoji}) {
	if (emoji.id != null) {
		const url = getEmojiRenderUrl({
			id: String(emoji.id),
			surrogateUrl: null,
			isAnimatable: emoji.animated ?? false,
			animated: emoji.animated ?? false,
			jumbo: false,
		});
		if (url) {
			return (
				<img
					src={url}
					alt={emoji.name ?? ''}
					draggable={false}
					className={styles.componentEmoji}
					data-flx="channel.message-components.component-emoji"
				/>
			);
		}
	}
	if (emoji.name) {
		return (
			<span className={styles.componentEmojiText} data-flx="channel.message-components.component-emoji-text">
				{emoji.name}
			</span>
		);
	}
	return null;
});
