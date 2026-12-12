// SPDX-License-Identifier: AGPL-3.0-or-later

import {isApiAttachmentUrl} from '@app/features/messaging/utils/ApiAttachmentUrl';
import {attachmentUrlMayNeedRefresh} from '@app/features/messaging/utils/AttachmentCdnUrl';
import {unwrapDesktopLocalResourceURL} from '@app/features/messaging/utils/DesktopLocalResourceTarget';
import {Logger} from '@app/features/platform/utils/AppLogger';
import {hasUnavailableElectronNativeContext, isElectron} from '@app/features/ui/utils/ElectronRuntime';
import type {ElectronAPI} from '@app/types/electron.d';
import Bowser from 'bowser';

export {hasUnavailableElectronNativeContext, isElectron} from '@app/features/ui/utils/ElectronRuntime';

const logger = new Logger('NativeUtils');

export function getElectronAPI(): ElectronAPI | null {
	if (!isElectron()) return null;
	return (
		(
			window as {
				electron?: ElectronAPI;
			}
		).electron ?? null
	);
}

export function isDesktop(): boolean {
	return isElectron();
}

export function isCanaryDesktop(): boolean {
	return getElectronAPI()?.buildChannel === 'canary';
}

export type NativePlatform = 'macos' | 'windows' | 'linux' | 'unknown';

const normalizePlatform = (platform: string | null | undefined): NativePlatform => {
	const value = platform?.toLowerCase() ?? '';
	if (value.startsWith('mac')) return 'macos';
	if (value.startsWith('darwin')) return 'macos';
	if (value.startsWith('win')) return 'windows';
	if (value.includes('linux')) return 'linux';
	return 'unknown';
};

export function guessPlatform(): NativePlatform {
	if (typeof navigator === 'undefined') return 'unknown';
	const uaDataPlatform = (
		navigator as {
			userAgentData?: {
				platform?: string;
			};
		}
	).userAgentData?.platform;
	if (uaDataPlatform) {
		return normalizePlatform(uaDataPlatform);
	}
	return normalizePlatform(navigator.platform);
}

export function getNativePlatformSync(): NativePlatform {
	const electronApi = getElectronAPI();
	if (electronApi) {
		switch (electronApi.platform) {
			case 'darwin':
				return 'macos';
			case 'win32':
				return 'windows';
			case 'linux':
				return 'linux';
			default:
				return 'unknown';
		}
	}
	return guessPlatform();
}

export async function getNativePlatform(): Promise<NativePlatform> {
	const electronApi = getElectronAPI();
	if (electronApi) {
		switch (electronApi.platform) {
			case 'darwin':
				return 'macos';
			case 'win32':
				return 'windows';
			case 'linux':
				return 'linux';
			default:
				return 'unknown';
		}
	}
	return guessPlatform();
}

export async function isLinuxWaylandDesktopSession(): Promise<boolean> {
	const electronApi = getElectronAPI();
	if (electronApi?.platform !== 'linux') {
		return false;
	}
	try {
		return Boolean((await electronApi.getDesktopInfo())?.waylandSession);
	} catch (error) {
		logger.warn('Failed to read Linux desktop session type', error);
		return false;
	}
}

export function isNativeMacOS(platform?: NativePlatform) {
	return (platform ?? getNativePlatformSync()) === 'macos';
}

export function isNativeWindows(platform?: NativePlatform) {
	return (platform ?? getNativePlatformSync()) === 'windows';
}

export function isNativeLinux(platform?: NativePlatform) {
	return (platform ?? getNativePlatformSync()) === 'linux';
}

let _isChromium: boolean | null = null;

export function isChromiumBrowser(): boolean {
	if (_isChromium == null) {
		try {
			const parser = Bowser.getParser(navigator.userAgent);
			_isChromium = parser.getEngineName() === 'Blink';
		} catch {
			_isChromium = false;
		}
	}
	return _isChromium;
}

let _isFirefox: boolean | null = null;

export function isFirefoxBrowser(): boolean {
	if (_isFirefox == null) {
		try {
			const parser = Bowser.getParser(navigator.userAgent);
			_isFirefox = parser.getEngineName() === 'Gecko';
		} catch {
			_isFirefox = false;
		}
	}
	return _isFirefox;
}

export function supportsDesktopScreenShareAudioCapture(): boolean {
	const electronApi = getElectronAPI();
	if (!electronApi) {
		return isChromiumBrowser();
	}
	return electronApi.platform === 'win32' || electronApi.platform === 'linux' || electronApi.platform === 'darwin';
}

const BLOCKED_EXTERNAL_URL_PROTOCOLS = new Set([
	'file:',
	'javascript:',
	'vbscript:',
	'data:',
	'about:',
	'chrome:',
	'ms-cxh:',
	'ms-cxh-full:',
	'ms-word:',
]);
const EXPLICIT_URL_PROTOCOL_PATTERN = /^[A-Za-z][A-Za-z0-9+.-]*:/;

export function getSafeExternalUrl(href: string | null): string | null {
	if (!href) return null;
	const trimmed = unwrapDesktopLocalResourceURL(href.trim());
	if (!EXPLICIT_URL_PROTOCOL_PATTERN.test(trimmed)) return null;
	try {
		const url = new URL(trimmed);
		const protocol = url.protocol.toLowerCase();
		return protocol && !BLOCKED_EXTERNAL_URL_PROTOCOLS.has(protocol) ? url.toString() : null;
	} catch {
		return null;
	}
}

export async function navigateToExternalURL(url: string): Promise<void> {
	const safeUrl = getSafeExternalUrl(url);
	if (!safeUrl) {
		throw new Error('External navigation URL is invalid');
	}
	const electronApi = getElectronAPI();
	if (electronApi) {
		await electronApi.openExternal(safeUrl);
		return;
	}
	if (hasUnavailableElectronNativeContext()) {
		throw new Error('Desktop external navigation bridge is unavailable');
	}
	window.location.assign(safeUrl);
}

async function refreshAttachmentUrl(url: string): Promise<string> {
	const [{default: AttachmentUrlRefresher}, {default: apiAttachmentFileTokens}] = await Promise.all([
		import('@app/features/messaging/state/AttachmentUrlRefresher'),
		import('@app/features/messaging/state/ApiAttachmentFileTokens'),
	]);
	return apiAttachmentFileTokens.linkUrl(await AttachmentUrlRefresher.refresh(url));
}

function openInNewTabOrSameTab(safeUrl: string, target: string): void {
	// No 'noopener' feature here: with it, window.open returns null even
	// when the tab opened, and the fallback below then navigated the
	// current tab too, leaving two copies of the page (two checkouts).
	// Sever the opener manually so a null return really means blocked.
	const opened = window.open(safeUrl, target);
	if (opened) opened.opener = null;
	if (!opened) {
		// The popup was blocked, which happens when this runs after an
		// await and outside the original click gesture (strict browsers
		// such as mobile Safari). Navigating the current tab is a
		// visible fallback; silently doing nothing is not.
		logger.warn('External popup blocked, navigating current tab instead');
		window.location.assign(safeUrl);
	}
}

export async function openExternalUrl(url: string, target: string = '_blank') {
	const safeUrl = getSafeExternalUrl(url);
	if (!safeUrl) return;
	const electronApi = getElectronAPI();
	if (!electronApi && isApiAttachmentUrl(safeUrl)) {
		const opened = window.open('about:blank', target);
		if (opened) opened.opener = null;
		const scopedUrl = await refreshAttachmentUrl(safeUrl);
		if (opened && !opened.closed) opened.location.replace(scopedUrl);
		else openInNewTabOrSameTab(scopedUrl, target);
		return;
	}
	if (!electronApi && !attachmentUrlMayNeedRefresh(safeUrl, Date.now())) {
		openInNewTabOrSameTab(safeUrl, target);
		return;
	}
	const refreshedUrl = await refreshAttachmentUrl(safeUrl);
	if (electronApi) {
		try {
			await electronApi.openExternal(refreshedUrl);
			return;
		} catch (error) {
			logger.error(' Failed to open external URL via Electron', error);
			return;
		}
	}
	openInNewTabOrSameTab(refreshedUrl, target);
}

export interface PendingExternalNavigation {
	/** Navigate the reserved window (or fall back) to the final URL. */
	open(url: string): Promise<void>;
	/** Close the reserved blank window, e.g. when creating the URL failed. */
	cancel(): void;
}

/**
 * Reserve a blank tab synchronously inside a click handler, before any
 * await, so the browser still counts it as user-initiated. Call `open`
 * with the final URL once it is known (e.g. a checkout session created
 * over the network); strict browsers block `window.open` after that
 * await, which used to make checkout clicks silently do nothing. If the
 * blank tab itself was blocked, `open` navigates the current tab
 * instead. On Electron nothing is reserved: `open` goes through the
 * native external opener as before.
 */
export function reserveExternalNavigation(): PendingExternalNavigation {
	if (isElectron()) {
		return {
			open: (url) => openExternalUrl(url),
			cancel: () => {},
		};
	}
	const pending = window.open('about:blank', '_blank');
	if (pending) pending.opener = null;
	return {
		open: async (url) => {
			const safeUrl = getSafeExternalUrl(url);
			if (!safeUrl) {
				if (pending && !pending.closed) pending.close();
				throw new Error('External navigation URL is invalid');
			}
			if (pending && !pending.closed) {
				pending.location.replace(safeUrl);
				return;
			}
			logger.warn('Reserved external tab unavailable, navigating current tab instead');
			window.location.assign(safeUrl);
		},
		cancel: () => {
			if (pending && !pending.closed) pending.close();
		},
	};
}

export type NativeDownloadOutcome = 'success' | 'canceled' | 'checksum-mismatch' | 'failed' | 'unavailable';

export async function downloadWithNative(options: {
	url: string;
	suggestedName?: string;
	title?: string;
	sha256?: string | null;
}): Promise<NativeDownloadOutcome> {
	const electronApi = getElectronAPI();
	if (!electronApi) {
		return 'unavailable';
	}
	try {
		const result = await electronApi.downloadFile(
			options.url,
			options.suggestedName ?? 'download',
			options.sha256 ?? null,
		);
		if (result.success) return 'success';
		if (result.canceled) return 'canceled';
		if (result.checksumMismatch) return 'checksum-mismatch';
		return 'failed';
	} catch (error) {
		logger.error(' Native download failed, falling back to browser', error);
		return 'failed';
	}
}
