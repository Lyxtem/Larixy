// SPDX-License-Identifier: AGPL-3.0-or-later

import {BoostIcon} from '@app/features/boost/components/BoostIcon';
import {SystemMessage} from '@app/features/channel/components/SystemMessage';
import {SystemMessageUsername} from '@app/features/channel/components/SystemMessageUsername';
import {useSystemMessageData} from '@app/features/messaging/hooks/useSystemMessageData';
import type {Message} from '@app/features/messaging/models/MessagingMessage';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import type {Icon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';

const BOOSTED_DESCRIPTOR = msg({
	message: 'boosted the server.',
	comment: 'System message after the booster username when someone boosts the server.',
});

/** Channel system message announcing a boost, with the purple rocket. */
export const GuildBoostMessage = observer(({message}: {message: Message}) => {
	const {i18n} = useLingui();
	const {author, channel, guild} = useSystemMessageData(message);
	if (!channel) return null;
	return (
		<SystemMessage
			icon={BoostIcon as Icon}
			iconWeight="fill"
			message={message}
			messageContent={
				<>
					<SystemMessageUsername
						author={author}
						guild={guild}
						message={message}
						data-flx="channel.guild-boost-message.username"
					/>{' '}
					{i18n._(BOOSTED_DESCRIPTOR)}
				</>
			}
			data-flx="channel.guild-boost-message.system-message"
		/>
	);
});
