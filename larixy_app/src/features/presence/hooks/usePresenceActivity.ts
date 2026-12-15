// SPDX-License-Identifier: AGPL-3.0-or-later

import Presence from '@app/features/presence/state/Presence';
import type {PresenceActivity} from '@app/features/presence/state/PresenceActivity';
import {PresenceActivityEmitter} from '@app/features/presence/state/PresenceActivityEmitter';
import {useCallback, useSyncExternalStore} from 'react';

interface UsePresenceActivityOptions {
	userId: string;
	enabled?: boolean;
}

export function usePresenceActivity({userId, enabled = true}: UsePresenceActivityOptions): PresenceActivity | null {
	const subscribe = useCallback(
		(onChange: () => void) => {
			if (!enabled) {
				return () => {};
			}
			return PresenceActivityEmitter.subscribeToPresence(userId, onChange);
		},
		[userId, enabled],
	);
	const getSnapshot = useCallback((): PresenceActivity | null => {
		if (!enabled) {
			return null;
		}
		return Presence.getActivity(userId);
	}, [userId, enabled]);
	return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
