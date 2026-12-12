// SPDX-License-Identifier: AGPL-3.0-or-later

export const CREATOR_CODE_STORAGE_KEY = 'larixy_creator_code';
const CREATOR_CODE_URL_PARAMETER = 'creador';

export function captureCreatorCodeFromLocation(): void {
	try {
		const url = new URL(window.location.href);
		const value = url.searchParams.get(CREATOR_CODE_URL_PARAMETER)?.trim();
		if (!value) return;
		window.localStorage.setItem(CREATOR_CODE_STORAGE_KEY, value);
		url.searchParams.delete(CREATOR_CODE_URL_PARAMETER);
		window.history.replaceState(window.history.state, '', url);
	} catch {}
}
