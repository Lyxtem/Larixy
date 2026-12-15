// SPDX-License-Identifier: AGPL-3.0-or-later

import MemberSidebar from '@app/features/member/state/MemberSidebar';
import Presence from '@app/features/presence/state/Presence';
import type {PresenceActivity} from '@app/features/presence/state/PresenceActivity';
import {PresenceActivityEmitter} from '@app/features/presence/state/PresenceActivityEmitter';
import {isOfflineStatus} from '@larixy/constants/src/StatusConstants';
import {useCallback, useSyncExternalStore} from 'react';

interface UseMemberListActivityOptions {
	guildId: string;
	channelId: string;
	userId: string;
	enabled?: boolean;
}

export function resolveMemberListActivity({
	guildId,
	channelId,
	userId,
	enabled = true,
}: UseMemberListActivityOptions): PresenceActivity | null {
	const memberListPresence = enabled ? MemberSidebar.getPresence(guildId, channelId, userId) : null;
	if (memberListPresence !== null && isOfflineStatus(memberListPresence)) {
		return null;
	}
	const memberListActivity = enabled ? MemberSidebar.getActivity(guildId, channelId, userId) : undefined;
	if (memberListActivity !== undefined) {
		return memberListActivity;
	}
	if (isOfflineStatus(Presence.getStatus(userId))) {
		return null;
	}
	return Presence.getActivity(userId);
}

export function useMemberListActivity({
	guildId,
	channelId,
	userId,
	enabled = true,
}: UseMemberListActivityOptions): PresenceActivity | null | undefined {
	const subscribe = useCallback(
		(onChange: () => void) => {
			if (!enabled) {
				return () => {};
			}
			const unsubscribeMemberList = PresenceActivityEmitter.subscribeToMemberList(guildId, channelId, userId, onChange);
			const unsubscribePresence = PresenceActivityEmitter.subscribeToPresence(userId, onChange);
			return () => {
				unsubscribeMemberList();
				unsubscribePresence();
			};
		},
		[guildId, channelId, userId, enabled],
	);
	const getSnapshot = useCallback((): PresenceActivity | null | undefined => {
		if (!enabled) {
			return undefined;
		}
		return resolveMemberListActivity({guildId, channelId, userId, enabled});
	}, [guildId, channelId, userId, enabled]);
	return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
