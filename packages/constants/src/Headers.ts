// SPDX-License-Identifier: AGPL-3.0-or-later

export const Headers = {
	CONTENT_TYPE: 'Content-Type',
	CONTENT_LENGTH: 'Content-Length',
	AUTHORIZATION: 'Authorization',
	ACCEPT: 'Accept',
	ORIGIN: 'Origin',
	ACCEPT_LANGUAGE: 'Accept-Language',
	CACHE_CONTROL: 'Cache-Control',
	ETAG: 'ETag',
	LAST_MODIFIED: 'Last-Modified',
	IF_NONE_MATCH: 'If-None-Match',
	IF_MODIFIED_SINCE: 'If-Modified-Since',
	USER_AGENT: 'User-Agent',
	X_REQUEST_ID: 'X-Request-ID',
	X_REQUESTED_WITH: 'X-Requested-With',
	X_CONTENT_TYPE_OPTIONS: 'X-Content-Type-Options',
	X_FRAME_OPTIONS: 'X-Frame-Options',
	X_LARIXY_CAPABILITIES: 'X-Larixy-Capabilities',
	X_LARIXY_CLIENT_INSTALLATION_ID: 'X-Larixy-Client-Installation-ID',
	X_LARIXY_CLIENT_PROPERTIES: 'X-Larixy-Client-Properties',
	X_LARIXY_FEATURES: 'X-Larixy-Features',
	X_LARIXY_PLATFORM: 'X-Larixy-Platform',
	X_LARIXY_SUDO_MODE_JWT: 'X-Larixy-Sudo-Mode-JWT',
	X_LARIXY_VERSION: 'X-Larixy-Version',
	X_CAPTCHA_ID: 'X-Captcha-Id',
	X_CAPTCHA_TOKEN: 'X-Captcha-Token',
	X_AUDIT_LOG_REASON: 'X-Audit-Log-Reason',
} as const;

/**
 * Legacy header names sent by upstream Fluxer clients (for example the
 * Flutter client) before the Larixy rename. They are accepted as aliases of
 * the canonical `X-Larixy-*` headers so those clients keep working against a
 * Larixy instance; the values go through exactly the same validation as the
 * canonical names.
 */
export const LegacyHeaders = {
	X_FLUXER_CAPABILITIES: 'X-Fluxer-Capabilities',
	X_FLUXER_CLIENT_PROPERTIES: 'X-Fluxer-Client-Properties',
	X_FLUXER_FEATURES: 'X-Fluxer-Features',
	X_FLUXER_SUDO_MODE_JWT: 'X-Fluxer-Sudo-Mode-JWT',
} as const;

/** Canonical header name -> legacy alias accepted in its place. */
export const LEGACY_HEADER_ALIASES: Readonly<Record<string, string>> = {
	[Headers.X_LARIXY_CAPABILITIES]: LegacyHeaders.X_FLUXER_CAPABILITIES,
	[Headers.X_LARIXY_CLIENT_PROPERTIES]: LegacyHeaders.X_FLUXER_CLIENT_PROPERTIES,
	[Headers.X_LARIXY_FEATURES]: LegacyHeaders.X_FLUXER_FEATURES,
	[Headers.X_LARIXY_SUDO_MODE_JWT]: LegacyHeaders.X_FLUXER_SUDO_MODE_JWT,
};

type HeaderGetter = (name: string) => string | null | undefined;

/**
 * Reads a header by its canonical name, falling back to its legacy alias
 * when the canonical header is absent or empty. The canonical header always
 * wins when both are sent, so a legacy value can never override (or rescue)
 * a canonical one.
 */
export function getAliasedHeader(getHeader: HeaderGetter, canonicalName: string): string | undefined {
	const canonical = getHeader(canonicalName);
	if (canonical) {
		return canonical;
	}
	const legacyName = LEGACY_HEADER_ALIASES[canonicalName];
	if (!legacyName) {
		return undefined;
	}
	return getHeader(legacyName) ?? undefined;
}
