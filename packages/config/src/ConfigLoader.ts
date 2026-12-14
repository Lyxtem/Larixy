// SPDX-License-Identifier: AGPL-3.0-or-later

import {createECDH} from 'node:crypto';
import path from 'node:path';
import {isConfigObject} from '@larixy/config/src/config_loader/ConfigObject';
import {buildNamedLarixyEnvOverrides, readEnvValue} from '@larixy/config/src/config_loader/EnvironmentOverrides';
import {
	buildUrl,
	type DerivedEndpoints,
	deriveEndpointsFromDomain,
	normalizePublicEndpoint,
	parsePublicOrigin,
	parseWebOrigin,
} from '@larixy/config/src/EndpointDerivation';
import {
	ACCOUNT_IDENTITY_MODE_NAMES,
	CACHE_PURGE_ADAPTER_NAMES,
	KV_MODE_NAMES,
	type MasterConfig,
	STORAGE_BACKEND_NAMES,
	STORE_PRODUCT_SLOT_NAMES,
	TAG_STYLE_NAMES,
} from '@larixy/config/src/MasterConfig';

let cachedConfig: MasterConfig | null = null;

const MAX_REPORT_RETENTION_DAYS = 36_500;

const DAY_MS = 86_400_000;
const UPLOADS_TTL_PATTERN = /^(\d+)([mhdwMy])$/;
const UPLOADS_TTL_UNIT_MS: Record<string, number> = {
	m: 60_000,
	h: 3_600_000,
	d: DAY_MS,
	w: 7 * DAY_MS,
	M: 30 * DAY_MS,
	y: 365 * DAY_MS,
};

export function parseUploadsTtlMs(value: string): number | null {
	if (value === 'off') {
		return null;
	}
	const match = UPLOADS_TTL_PATTERN.exec(value);
	const ms = match ? Number(match[1]) * (UPLOADS_TTL_UNIT_MS[match[2]] ?? Number.NaN) : Number.NaN;
	if (!Number.isSafeInteger(ms)) {
		throw new Error(
			`LARIXY_STORAGE_UPLOADS_TTL must be a number followed by m, h, d, w, M or y, such as 1d, or off, got ${JSON.stringify(value)}`,
		);
	}
	return ms === 0 ? null : ms;
}

const OFFICIAL_ANDROID_PASSKEY_ORIGINS = [
	'android:apk-key-hash:keSY4bimyLqZQV7bKXgpa2xYuqXi0qZJzsYtp6gpx7w',
	'android:apk-key-hash:Ld4qnT0TfBeHMT3Yu2H0WTwqlxgFs-32uDmwqtLndsk',
];

const DEFAULT_PASSKEY_ORIGINS = [
	'https://larixy.xyz',
	'https://web.larixy.xyz',
	'https://web.canary.larixy.xyz',
	'https://larixy.xyz',
	'https://canary.larixy.xyz',
	...OFFICIAL_ANDROID_PASSKEY_ORIGINS,
];

function defaultConfig(): MasterConfig {
	return {
		env: 'development',
		domain: {
			base_domain: '',
			public_origin: '',
			public_scheme: 'http',
			public_port: 8088,
			static_cdn_domain: '',
			invite_domain: '',
			gift_domain: '',
		},
		endpoints: {
			api: '',
			api_client: '',
			app: '',
			gateway: '',
			media: '',
			static_cdn: '',
			admin: '',
			marketing: '',
			invite: '',
			gift: '',
		},
		internal: {
			kv: 'redis://localhost:6379/0',
			kv_mode: 'standalone',
			media_proxy: 'http://127.0.0.1:8082',
		},
		storage: {
			backend: 's3',
			root: '',
			uploads_ttl: '1d',
			read_only: false,
		},
		database: {
			backend: 'postgres',
			cassandra: {
				hosts: ['127.0.0.1'],
				port: 9042,
				keyspace: 'larixy',
				local_dc: 'datacenter1',
				consistency: 'local_quorum',
				serial_consistency: 'local_serial',
				username: '',
				password: '',
			},
			postgres: {
				url: '',
				host: '127.0.0.1',
				port: 5432,
				database: 'larixy',
				username: 'larixy',
				password: 'larixy',
				ssl: false,
				ssl_ca: '',
				max_connections: 20,
				kv_table: 'larixy_kv',
				prepared_statements: true,
			},
		},
		s3: {
			endpoint: 'http://localhost:3900',
			force_path_style: false,
			region: 'local',
			access_key_id: '',
			secret_access_key: '',
			buckets: {
				cdn: 'larixy',
				uploads: 'larixy-uploads',
				reports: 'larixy-reports',
				harvests: 'larixy-harvests',
			},
		},
		services: {
			api: {
				port: 8080,
				headers_timeout_ms: 30_000,
				request_timeout_ms: 120_000,
				max_inflight_requests: 512,
				max_concurrent_form_uploads: 16,
				automated_message_deletion_delay_days: 7,
				ip_ban_exempt_ips: [],
				donation_proxy_key: '',
				trusted_callers: [],
				presigned_attachment_uploads_enabled: false,
				presigned_harvest_downloads_enabled: true,
				unfurl_ignored_hosts: [],
				app_origin_aliases: [],
				discovery_public_endpoint: '',
				discovery_transport_endpoint: '',
				storage_change_feed: {
					enabled: false,
					stream: 'STORAGE_CHANGES',
				},
			},
			nats: {
				core_url: 'nats://127.0.0.1:4222',
				jetstream_url: 'nats://127.0.0.1:4222',
				auth_token: '',
			},
			media_proxy: {
				secret_key: '',
				upload_relay: {
					endpoint: 'http://localhost:8088/media',
					secret_base64: '',
					max_body_bytes: 524_288_000,
					token_ttl_secs: 900,
					keep_direct_countries: [],
				},
				attachment_urls: {
					secrets_base64: [],
				},
			},
			gateway: {
				rpc_auth_token: '',
			},
			admin: {
				secret_key_base: '',
				oauth_client_secret: '',
				sso: {
					issuer: '',
					client_id: '',
				},
			},
		},
		auth: {
			sudo_mode_secret: '',
			connection_initiation_secret: '',
			profile_pseudonym_secret: '',
			sso_allow_private_addresses: false,
			passkeys: {
				rp_name: 'Larixy',
				rp_id: '',
				additional_allowed_origins: DEFAULT_PASSKEY_ORIGINS,
			},
			vapid: {
				public_key: '',
				private_key: '',
				email: '',
			},
			bluesky: {
				enabled: false,
				client_name: 'Larixy',
				client_uri: '',
				logo_uri: '',
				tos_uri: '',
				policy_uri: '',
				keys: [],
			},
		},
		integrations: {
			email: {
				enabled: false,
				provider: 'none',
				from_email: '',
				from_name: '',
				reply_to_email: '',
				app_base_url: '',
			},
			voice: {
				enabled: false,
				api_key: '',
				api_secret: '',
				url: '',
				internal_url: '',
			},
			search: {
				engine: 'elasticsearch',
				url: 'http://127.0.0.1:9200',
				api_key: '',
				username: '',
				password: '',
				tls_reject_unauthorized: true,
			},
			stripe: {
				enabled: false,
				secret_key: '',
				webhook_secret: '',
				prices: {},
				legacy_prices: {},
			},
			clamav: {
				enabled: false,
				host: '127.0.0.1',
				port: 3310,
				fail_open: false,
			},
			klipy: {
				api_key: '',
			},
			youtube: {
				api_key: '',
			},
			cache_purge: {
				adapter: 'none',
				http: {
					endpoint: '',
					token: '',
					timeout_ms: 10_000,
				},
				controller: {
					endpoint: '',
					token: '',
					timeout_ms: 10_000,
				},
			},
			blocklist_feeds: {},
			breached_password_check: {},
			app_store: {
				enabled: false,
				apps: [],
				products: {},
			},
			google_play: {
				enabled: false,
				packages: [],
				token_uri: 'https://oauth2.googleapis.com/token',
				products: {},
				self_service_refunds: false,
			},
			store_billing: {
				sandbox_user_ids: [],
				sandbox_entitles_all: false,
				sandbox_subscriptions: true,
			},
		},
		instance: {
			self_hosted: false,
			branding: {
				product_name: 'Larixy',
			},
			setup: {
				configured: false,
			},
			account_identity: null,
			tag_style: null,
			age_policy: {},
		},
		payment_disputes: {},
		operator_pass: {
			grace_minutes: 30,
		},
		dev: {
			relax_registration_rate_limits: false,
			disable_rate_limits: false,
			test_mode_enabled: false,
		},
		geoip: {
			maxmind_db_path: '',
		},
		proxy: {
			trust_client_ip_header: false,
			client_ip_header: 'x-forwarded-for',
		},
		discovery: {
			enabled: true,
			min_member_count: 1,
		},
		partner_program: {
			enabled: true,
			min_member_count: 100,
			min_age_weeks: 4,
			min_retention_percent: 20,
			reapply_cooldown_days: 30,
		},
		verification_program: {
			enabled: true,
			reapply_cooldown_days: 30,
		},
		public_stats: {
			enabled: false,
		},
		developer_program: {
			enabled: true,
			verification_guild_threshold: 100,
			directory_enabled: true,
		},
		attachment_decay_enabled: true,
		deletion_grace_period_hours: 336,
		report_retention: {
			days: 365,
			dry_run: false,
		},
	};
}

function mergeConfig<T>(base: T, overrides: unknown): T {
	if (!isConfigObject(base) || !isConfigObject(overrides)) {
		return overrides === undefined ? base : (overrides as T);
	}
	const out = new Map(Object.entries(base));
	for (const [key, value] of Object.entries(overrides)) {
		const current = out.get(key);
		out.set(key, isConfigObject(current) && isConfigObject(value) ? mergeConfig(current, value) : value);
	}
	return Object.fromEntries(out) as T;
}

function assertOneOf<T extends string>(value: string, allowed: ReadonlyArray<T>, path: string): asserts value is T {
	if (!allowed.includes(value as T)) {
		throw new Error(`Invalid ${path}: ${value}`);
	}
}

function missingSetting(envName: string): Error {
	const version = process.env.BUILD_VERSION?.trim();
	const image = version ? `image ${version}` : 'this image';
	return new Error(
		`${envName} is required. If .env or the Helm values set it, the stack files or the Helm chart in use are older than ${image} and don't pass it on. Run rexctl upgrade, or upgrade the Helm chart to the same release as the image.`,
	);
}

function requireString(value: string | undefined, envName: string): void {
	if (!value || value.trim().length === 0) {
		throw missingSetting(envName);
	}
}

const DEVELOPMENT_PROFILE_PSEUDONYM_SECRET = 'larixy-dev-profile-pseudonym-secret';

function applyProfilePseudonymSecret(config: MasterConfig): void {
	if (config.auth.profile_pseudonym_secret.trim().length > 0) {
		return;
	}
	if (config.env === 'production') {
		throw missingSetting('LARIXY_PROFILE_PSEUDONYM_SECRET');
	}
	config.auth.profile_pseudonym_secret = DEVELOPMENT_PROFILE_PSEUDONYM_SECRET;
}

function validateSingleEmail(value: string, name: string): void {
	if (value !== '' && !/^[^\s@<>,;"]+@[^\s@<>,;"]+$/.test(value)) {
		throw new Error(`${name} must be a single email address such as support@example.com`);
	}
}

const EMAIL_DOMAIN_PATTERN =
	/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u;
const DEFAULT_SMTP_PORT = 587;
const SMTP_HEADER_NAME_PATTERN = /^[\x21-\x39\x3b-\x7e]+$/u;
const SMTP_HEADER_VALUE_PATTERN = /^[\x20-\x7e\t]*$/u;
const SMTP_HEADER_MAX_LINE_LENGTH = 998;
const CORE_SMTP_HEADER_NAMES = new Set([
	'from',
	'to',
	'cc',
	'bcc',
	'subject',
	'reply-to',
	'message-id',
	'date',
	'content-type',
	'mime-version',
]);

function validateSmtpHeaders(headers: unknown, envName: string): void {
	if (headers === undefined) return;
	if (!isConfigObject(headers)) throw new Error(`${envName} must be a JSON object of header names to strings`);
	for (const [name, value] of Object.entries(headers)) {
		if (!SMTP_HEADER_NAME_PATTERN.test(name)) {
			throw new Error(`${envName} header name ${JSON.stringify(name)} is not a valid header field name`);
		}
		if (CORE_SMTP_HEADER_NAMES.has(name.toLowerCase())) {
			throw new Error(`${envName} must not set the ${name} header`);
		}
		if (typeof value !== 'string') throw new Error(`${envName} value of ${name} must be a string`);
		if (!SMTP_HEADER_VALUE_PATTERN.test(value)) {
			throw new Error(`${envName} value of ${name} must be printable ASCII without line breaks`);
		}
		if (name.length + 2 + value.length > SMTP_HEADER_MAX_LINE_LENGTH) {
			throw new Error(`${envName} header ${name} must fit on one ${SMTP_HEADER_MAX_LINE_LENGTH} character line`);
		}
	}
}

function normalizeEmailFallbackConfig(config: MasterConfig): void {
	const email = config.integrations.email;
	if (!email.fallback) return;
	const {domains, smtp}: Partial<NonNullable<typeof email.fallback>> = email.fallback;
	const missing = (envName: string) => new Error(`${envName} is required when an email fallback provider is set`);
	if (!domains?.length) throw missing('LARIXY_EMAIL_FALLBACK_DOMAINS');
	if (!smtp?.host?.trim()) throw missing('LARIXY_EMAIL_FALLBACK_SMTP_HOST');
	if (!smtp.username?.trim()) throw missing('LARIXY_EMAIL_FALLBACK_SMTP_USERNAME');
	if (!smtp.password?.trim()) throw missing('LARIXY_EMAIL_FALLBACK_SMTP_PASSWORD');
	const port: unknown = smtp.port ?? DEFAULT_SMTP_PORT;
	assertIntegerInRange(port, 'LARIXY_EMAIL_FALLBACK_SMTP_PORT', 1, 65_535);
	validateSmtpHeaders(smtp.headers, 'LARIXY_EMAIL_FALLBACK_SMTP_HEADERS');
	const normalizedDomains = domains.map((domain) => domain.trim().toLowerCase());
	if (normalizedDomains.includes('*') && new Set(normalizedDomains).size > 1) {
		throw new Error('LARIXY_EMAIL_FALLBACK_DOMAINS must be either * or a list of domains');
	}
	for (const domain of normalizedDomains) {
		if (domain !== '*' && !EMAIL_DOMAIN_PATTERN.test(domain)) {
			throw new Error(
				`LARIXY_EMAIL_FALLBACK_DOMAINS entry ${JSON.stringify(domain)} must be a domain such as gmail.com`,
			);
		}
	}
	email.fallback = {domains: [...new Set(normalizedDomains)], smtp: {...smtp, port}};
}

function validateUploadRelaySecret(value: string): void {
	const trimmed = value.trim();
	if (trimmed.length === 0) {
		throw missingSetting('LARIXY_MEDIA_PROXY_UPLOAD_RELAY_SECRET_BASE64');
	}
	if (!/^[A-Za-z0-9+/]+={0,2}$/u.test(trimmed)) {
		throw new Error('LARIXY_MEDIA_PROXY_UPLOAD_RELAY_SECRET_BASE64 must be base64');
	}
	if (Buffer.from(trimmed, 'base64').length < 32) {
		throw new Error('LARIXY_MEDIA_PROXY_UPLOAD_RELAY_SECRET_BASE64 must decode to at least 32 bytes');
	}
}

function isCanonicalStandardBase64(value: string): boolean {
	if (!/^[A-Za-z0-9+/]+={0,2}$/u.test(value)) {
		return false;
	}
	return Buffer.from(value, 'base64').toString('base64') === value;
}

function validateAttachmentUrlSecrets(values: Array<string>): void {
	for (const value of values) {
		const trimmed = value.trim();
		if (trimmed.length === 0) {
			continue;
		}
		if (!isCanonicalStandardBase64(trimmed)) {
			throw new Error('LARIXY_MEDIA_PROXY_ATTACHMENT_URL_SECRETS_BASE64 entries must be standard base64');
		}
		if (Buffer.from(trimmed, 'base64').length < 32) {
			throw new Error('LARIXY_MEDIA_PROXY_ATTACHMENT_URL_SECRETS_BASE64 entries must decode to at least 32 bytes');
		}
	}
}

function assertBoolean(value: unknown, envName: string): asserts value is boolean {
	if (typeof value !== 'boolean') {
		throw new Error(`${envName} must be true or false`);
	}
}

function assertIntegerInRange(value: unknown, envName: string, min: number, max: number): asserts value is number {
	if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
		throw new Error(`${envName} must be an integer between ${min} and ${max}`);
	}
}

function assertIdentifier(value: string, envName: string): void {
	if (!/^[A-Za-z_][A-Za-z0-9_]*$/u.test(value)) {
		throw new Error(`${envName} must be a safe Postgres identifier`);
	}
}

const VAPID_REMEDY =
	'Run rexctl doctor --fix to make a new pair. Browsers that have notifications on subscribe again on their next visit.';

function vapidMismatch(): Error {
	return new Error(`LARIXY_VAPID_PRIVATE_KEY does not match LARIXY_VAPID_PUBLIC_KEY. ${VAPID_REMEDY}`);
}

function validateVapidConfig(config: MasterConfig): void {
	requireString(config.auth.vapid.public_key, 'LARIXY_VAPID_PUBLIC_KEY');
	requireString(config.auth.vapid.private_key, 'LARIXY_VAPID_PRIVATE_KEY');
	const pub = Buffer.from(config.auth.vapid.public_key, 'base64url');
	const priv = Buffer.from(config.auth.vapid.private_key, 'base64url');
	if (pub.length !== 65 || pub[0] !== 0x04) {
		throw new Error(`LARIXY_VAPID_PUBLIC_KEY must be the base64url 65-byte uncompressed P-256 point. ${VAPID_REMEDY}`);
	}
	if (priv.length !== 32) {
		throw new Error(`LARIXY_VAPID_PRIVATE_KEY must be the base64url 32-byte P-256 scalar. ${VAPID_REMEDY}`);
	}
	let derived: Buffer;
	try {
		const curve = createECDH('prime256v1');
		curve.setPrivateKey(priv);
		derived = curve.getPublicKey();
	} catch {
		throw vapidMismatch();
	}
	if (!derived.equals(pub)) {
		throw vapidMismatch();
	}
}

function validatePostgresConfig(config: MasterConfig): void {
	const postgres = config.database.postgres;
	assertIntegerInRange(postgres.port, 'LARIXY_POSTGRES_PORT', 1, 65535);
	assertIntegerInRange(postgres.max_connections, 'LARIXY_POSTGRES_MAX_CONNECTIONS', 1, 1000);
	assertBoolean(postgres.ssl, 'LARIXY_POSTGRES_SSL');
	assertIdentifier(postgres.kv_table, 'LARIXY_POSTGRES_KV_TABLE');
	assertBoolean(postgres.prepared_statements, 'LARIXY_POSTGRES_PREPARED_STATEMENTS');
	if (config.env !== 'production' || config.database.backend !== 'postgres') {
		return;
	}
	if (!postgres.url) {
		requireString(postgres.host, 'LARIXY_POSTGRES_HOST');
		requireString(postgres.database, 'LARIXY_POSTGRES_DATABASE');
		requireString(postgres.username, 'LARIXY_POSTGRES_USERNAME');
		requireString(postgres.password, 'LARIXY_POSTGRES_PASSWORD');
		if (['127.0.0.1', 'localhost'].includes(postgres.host.trim().toLowerCase())) {
			throw new Error('LARIXY_POSTGRES_HOST must be explicitly configured for production');
		}
		if (postgres.password === 'larixy') {
			throw new Error('LARIXY_POSTGRES_PASSWORD must not use the development default in production');
		}
	}
	if (!postgres.ssl && !config.instance.self_hosted) {
		throw new Error('LARIXY_POSTGRES_SSL must be true in production');
	}
}

function validateApiWorkerConfig(config: MasterConfig): void {
	const worker = config.services.api?.worker;
	if (!worker) {
		return;
	}
	if (worker.mode !== undefined) {
		assertOneOf(worker.mode, ['all_lanes', 'single_lane', 'single_task'], 'LARIXY_API_WORKER_MODE');
	}
	if (worker.lane !== undefined) {
		assertOneOf(worker.lane, ['realtime', 'unfurl', 'lifecycle', 'batch', 'crosspost'], 'LARIXY_API_WORKER_LANE');
	}
	if (worker.mode === 'single_task') {
		requireString(worker.task, 'LARIXY_API_WORKER_TASK');
	}
}

function validateReportRetentionConfig(config: MasterConfig): void {
	const retention = config.report_retention;
	assertIntegerInRange(retention.days, 'LARIXY_REPORT_RETENTION_DAYS', 1, MAX_REPORT_RETENTION_DAYS);
	assertBoolean(retention.dry_run, 'LARIXY_REPORT_RETENTION_DRY_RUN');
}

function validateStorageConfig(config: MasterConfig): void {
	const storage = config.storage;
	assertOneOf(storage.backend, STORAGE_BACKEND_NAMES, 'LARIXY_STORAGE_BACKEND');
	assertBoolean(storage.read_only, 'LARIXY_STORAGE_READ_ONLY');
	if (storage.backend === 's3') {
		requireString(config.s3?.access_key_id, 'LARIXY_S3_ACCESS_KEY_ID');
		requireString(config.s3?.secret_access_key, 'LARIXY_S3_SECRET_ACCESS_KEY');
		return;
	}
	requireString(storage.root, 'LARIXY_STORAGE_ROOT');
	if (!path.isAbsolute(storage.root)) {
		throw new Error('LARIXY_STORAGE_ROOT must be an absolute path');
	}
	parseUploadsTtlMs(storage.uploads_ttl);
}

function validateKVConfig(config: MasterConfig): void {
	assertOneOf(config.internal.kv_mode, KV_MODE_NAMES, 'LARIXY_KV_MODE');
	const pool = config.internal.kv_postgres;
	if (pool?.max_connections !== undefined) {
		assertIntegerInRange(pool.max_connections, 'LARIXY_KV_POSTGRES_MAX_CONNECTIONS', 1, 1000);
	}
	if (pool?.max_bytes !== undefined) {
		assertIntegerInRange(pool.max_bytes, 'LARIXY_KV_POSTGRES_MAX_BYTES', 1, Number.MAX_SAFE_INTEGER);
	}
	if (config.internal.kv_mode === 'postgres' && config.database.backend !== 'postgres') {
		throw new Error(
			'LARIXY_KV_MODE=postgres keeps key-value data in the main Postgres database, so LARIXY_DATABASE_BACKEND must be postgres',
		);
	}
}

function validateStorageChangeFeedConfig(config: MasterConfig): void {
	const feed = config.services.api?.storage_change_feed;
	if (!feed?.enabled) {
		return;
	}
	if (feed.stream === undefined || !/^[A-Za-z0-9_-]+$/u.test(feed.stream)) {
		throw new Error(
			'LARIXY_API_STORAGE_CHANGE_FEED_STREAM must be letters, digits, underscores or hyphens when the storage change feed is enabled',
		);
	}
}

function normalizeAppOriginAliases(config: MasterConfig): void {
	const api = config.services.api;
	api.app_origin_aliases = [
		...new Set(
			api.app_origin_aliases.map((alias, index) => {
				const origin = parseWebOrigin(alias);
				if (!origin) {
					throw new Error(`LARIXY_APP_ORIGIN_ALIASES entry ${index + 1} must be an HTTP(S) origin`);
				}
				return origin.origin;
			}),
		),
	];
}

function validateCachePurgeTarget(
	target: {endpoint: string; token: string; timeout_ms: number},
	envPrefix: string,
	protocols: ReadonlyArray<string>,
): void {
	requireString(target.endpoint, `${envPrefix}_ENDPOINT`);
	const endpoint = URL.parse(target.endpoint);
	if (
		endpoint === null ||
		!protocols.includes(endpoint.protocol) ||
		endpoint.username !== '' ||
		endpoint.password !== ''
	) {
		const schemes = protocols.map((protocol) => protocol.slice(0, -1)).join(' or ');
		throw new Error(`${envPrefix}_ENDPOINT must be an absolute ${schemes} URL without credentials`);
	}
	requireString(target.token, `${envPrefix}_TOKEN`);
	if (!/^[\x21-\x7e]+$/u.test(target.token)) {
		throw new Error(`${envPrefix}_TOKEN must contain only visible ASCII characters`);
	}
	assertIntegerInRange(target.timeout_ms, `${envPrefix}_TIMEOUT_MS`, 1_000, 10_000);
}

function validateCachePurgeConfig(config: MasterConfig): void {
	const cachePurge = config.integrations.cache_purge;
	if (cachePurge.adapter === 'http') {
		validateCachePurgeTarget(cachePurge.http, 'LARIXY_CACHE_PURGE_HTTP', ['http:', 'https:']);
	}
	if (cachePurge.adapter === 'controller') {
		validateCachePurgeTarget(cachePurge.controller, 'LARIXY_CACHE_PURGE_CONTROLLER', ['https:']);
	}
}

function validateStoreProductSlots(
	products: Record<string, string> | undefined,
	envName: string,
	isValidKey: (productKey: string, slot: string) => boolean,
): void {
	for (const [productKey, slot] of Object.entries(products ?? {})) {
		assertOneOf(slot, STORE_PRODUCT_SLOT_NAMES, `${envName} slot for ${productKey}`);
		if (!isValidKey(productKey, slot)) {
			throw new Error(`${envName} key ${productKey} does not match its ${slot} slot`);
		}
	}
}

function validateStoreBillingConfig(config: MasterConfig): void {
	const appStore = config.integrations.app_store;
	for (const [index, app] of (appStore.apps ?? []).entries()) {
		if (!isConfigObject(app) || typeof app.bundle_id !== 'string' || app.bundle_id.trim().length === 0) {
			throw new Error(`LARIXY_APP_STORE_APPS entry ${index + 1} must have a bundle_id`);
		}
		if (typeof app.app_apple_id !== 'number' || !Number.isSafeInteger(app.app_apple_id) || app.app_apple_id <= 0) {
			throw new Error(`LARIXY_APP_STORE_APPS entry ${index + 1} must have a numeric app_apple_id`);
		}
	}
	validateStoreProductSlots(appStore.products, 'LARIXY_APP_STORE_PRODUCTS', (productKey) => productKey.length > 0);
	validateStoreProductSlots(
		config.integrations.google_play.products,
		'LARIXY_GOOGLE_PLAY_PRODUCTS',
		(productKey, slot) => {
			const parts = productKey.split(':');
			const isSubscription = slot === 'monthly' || slot === 'yearly';
			if (isSubscription) {
				return parts.length === 2 && parts.every((part) => part.length > 0);
			}
			return parts.length === 1 && productKey.length > 0;
		},
	);
	for (const userId of config.integrations.store_billing.sandbox_user_ids ?? []) {
		if (!/^\d+$/.test(userId)) {
			throw new Error('LARIXY_STORE_BILLING_SANDBOX_USER_IDS must be a comma separated list of user ids');
		}
	}
	assertBoolean(config.integrations.store_billing.sandbox_entitles_all, 'LARIXY_STORE_BILLING_SANDBOX_ENTITLES_ALL');
	assertBoolean(config.integrations.store_billing.sandbox_subscriptions, 'LARIXY_STORE_BILLING_SANDBOX_SUBSCRIPTIONS');
}

const AGE_POLICY_REGION_PATTERN = /^[A-Z]{2}(?:-[A-Z0-9]{1,3})?$/u;

function normalizeAgePolicyRegions(regions: Array<string> | undefined, envName: string): Array<string> | undefined {
	if (regions === undefined) return undefined;
	const normalized = regions.map((region) => region.trim().toUpperCase());
	for (const region of normalized) {
		if (!AGE_POLICY_REGION_PATTERN.test(region)) {
			throw new Error(
				`${envName} entry ${JSON.stringify(region)} must be a country code such as GB or a country and region code such as US-MS`,
			);
		}
	}
	return [...new Set(normalized)];
}

function normalizeAgePolicyConfig(config: MasterConfig): void {
	const agePolicy = config.instance.age_policy;
	if (agePolicy.enabled !== undefined) {
		assertBoolean(agePolicy.enabled, 'LARIXY_AGE_POLICY_ENABLED');
	}
	config.instance.age_policy = {
		enabled: agePolicy.enabled,
		restricted_regions: normalizeAgePolicyRegions(agePolicy.restricted_regions, 'LARIXY_AGE_POLICY_RESTRICTED_REGIONS'),
	};
}

function validateDomain(value: string, envName: string): void {
	if (value === '') return;
	const parsed = URL.parse(`http://${value}/`);
	const hasPort = value.startsWith('[') ? !value.endsWith(']') : value.includes(':');
	if (
		!parsed ||
		hasPort ||
		/[\s\p{Cc}/\\?#@%]/u.test(value) ||
		!parsed.hostname ||
		parsed.port ||
		parsed.username ||
		parsed.password ||
		parsed.pathname !== '/' ||
		parsed.search ||
		parsed.hash
	) {
		throw new Error(`${envName} must be a hostname without a scheme, port, credentials, or path`);
	}
}

function validatePublicEndpoints(endpoints: DerivedEndpoints): void {
	for (const [key, value] of Object.entries(endpoints)) {
		const envName = `LARIXY_${key.toUpperCase()}_ENDPOINT`;
		requireString(value, envName);
		const gateway = key === 'gateway';
		const parsed = URL.parse(value);
		if (parsed?.port === '0') throw new Error(`${envName} must not use port 0`);
		const authority = /^[a-z]+:\/\/([^/?#]+)/i.exec(value)?.[1];
		const allowedProtocols = gateway ? ['ws:', 'wss:'] : ['http:', 'https:'];
		if (
			!parsed ||
			!authority ||
			!allowedProtocols.includes(parsed.protocol) ||
			!parsed.hostname ||
			/[\s\p{Cc}\\]/u.test(value) ||
			authority.includes('@') ||
			authority.endsWith(':') ||
			value.includes('#') ||
			(!gateway && value.includes('?'))
		) {
			const expected = gateway
				? 'ws/wss URL without credentials or a fragment'
				: 'http/https base URL without credentials, a query, or a fragment';
			throw new Error(`${envName} must be an absolute ${expected}`);
		}
	}
}

function normalizeConfig(config: MasterConfig): MasterConfig {
	assertOneOf(config.env, ['development', 'production', 'test'], 'LARIXY_ENV');
	assertOneOf(config.domain.public_scheme, ['http', 'https'], 'LARIXY_PUBLIC_SCHEME');
	assertOneOf(config.database.backend, ['postgres', 'cassandra'], 'LARIXY_DATABASE_BACKEND');
	assertOneOf(config.integrations.email.provider, ['smtp', 'none'], 'LARIXY_EMAIL_PROVIDER');
	if (config.integrations.email.delivery !== undefined) {
		assertOneOf(config.integrations.email.delivery, ['off', 'smtp'], 'LARIXY_EMAIL_DELIVERY');
	}
	assertOneOf(config.integrations.search.engine, ['elasticsearch', 'meilisearch', 'none'], 'LARIXY_SEARCH_ENGINE');
	assertOneOf(config.integrations.cache_purge.adapter, CACHE_PURGE_ADAPTER_NAMES, 'LARIXY_CACHE_PURGE_ADAPTER');
	if (config.instance.tag_style !== null) {
		assertOneOf(config.instance.tag_style, TAG_STYLE_NAMES, 'LARIXY_TAG_STYLE');
	}
	if (config.instance.account_identity !== null) {
		assertOneOf(config.instance.account_identity, ACCOUNT_IDENTITY_MODE_NAMES, 'LARIXY_ACCOUNT_IDENTITY');
	}
	validatePostgresConfig(config);
	validateKVConfig(config);
	validateStorageConfig(config);
	validateApiWorkerConfig(config);
	validateStorageChangeFeedConfig(config);
	validateReportRetentionConfig(config);
	validateCachePurgeConfig(config);
	validateStoreBillingConfig(config);
	validateSingleEmail(config.integrations.email.reply_to_email, 'LARIXY_EMAIL_REPLY_TO_EMAIL');
	validateSingleEmail(config.integrations.email.support_alert_email ?? '', 'LARIXY_EMAIL_SUPPORT_ALERT_EMAIL');
	normalizeEmailFallbackConfig(config);
	normalizeAppOriginAliases(config);
	normalizeAgePolicyConfig(config);
	assertIntegerInRange(config.services.api.max_inflight_requests, 'LARIXY_API_MAX_INFLIGHT_REQUESTS', 1, 100_000);
	assertIntegerInRange(
		config.services.api.max_concurrent_form_uploads,
		'LARIXY_API_MAX_CONCURRENT_FORM_UPLOADS',
		1,
		10_000,
	);
	assertIntegerInRange(
		config.services.api.automated_message_deletion_delay_days,
		'LARIXY_API_AUTOMATED_MESSAGE_DELETION_DELAY_DAYS',
		1,
		365,
	);
	assertIntegerInRange(config.services.api.headers_timeout_ms, 'LARIXY_API_HEADERS_TIMEOUT_MS', 1_000, 3_600_000);
	assertIntegerInRange(config.services.api.request_timeout_ms, 'LARIXY_API_REQUEST_TIMEOUT_MS', 1_000, 3_600_000);
	assertIntegerInRange(config.domain.public_port, 'LARIXY_PUBLIC_PORT', 1, 65_535);
	requireString(config.domain.base_domain, 'LARIXY_BASE_DOMAIN');
	for (const key of ['base_domain', 'static_cdn_domain', 'invite_domain', 'gift_domain'] as const) {
		validateDomain(config.domain[key], `LARIXY_${key.toUpperCase()}`);
	}
	requireString(config.auth.sudo_mode_secret, 'LARIXY_SUDO_MODE_SECRET');
	requireString(config.auth.connection_initiation_secret, 'LARIXY_CONNECTION_INITIATION_SECRET');
	applyProfilePseudonymSecret(config);
	validateVapidConfig(config);
	requireString(config.services.media_proxy.secret_key, 'LARIXY_MEDIA_PROXY_SECRET_KEY');
	validateUploadRelaySecret(config.services.media_proxy.upload_relay.secret_base64);
	validateAttachmentUrlSecrets(config.services.media_proxy.attachment_urls.secrets_base64);
	requireString(config.services.admin.secret_key_base, 'LARIXY_ADMIN_SECRET_KEY_BASE');
	requireString(config.services.admin.oauth_client_secret, 'LARIXY_ADMIN_OAUTH_CLIENT_SECRET');
	requireString(config.services.gateway.rpc_auth_token, 'LARIXY_GATEWAY_RPC_AUTH_TOKEN');
	return config;
}

function applySelfHostedEnvDefault(config: MasterConfig, explicitEnv: string | undefined): MasterConfig {
	if (explicitEnv !== undefined || !config.instance.self_hosted) {
		return config;
	}
	return {...config, env: 'production'};
}

function applyPublicOrigin(config: MasterConfig): MasterConfig {
	const raw = config.domain.public_origin;
	if (raw.trim().length === 0 && !/\p{Cc}/u.test(raw)) {
		return config;
	}
	const origin = parsePublicOrigin(raw);
	if (!origin) {
		throw new Error(
			'LARIXY_PUBLIC_ORIGIN must be a scheme, host and optional port such as https://chat.example.com:8443',
		);
	}
	return {
		...config,
		domain: {
			...config.domain,
			base_domain: origin.base_domain,
			public_scheme: origin.public_scheme,
			public_port: origin.public_port,
		},
	};
}

function applyPublicPort(config: MasterConfig, endpoints: DerivedEndpoints): MasterConfig {
	const {base_domain, public_port} = config.domain;
	const comparisonHost = new URL(buildUrl('http', base_domain)).hostname;
	const normalize = (url: string) => normalizePublicEndpoint(url, comparisonHost, public_port);
	const normalizeOptional = (url: string | undefined) => (url === undefined ? undefined : normalize(url));
	const normalizedEndpoints = {...endpoints};
	for (const key of Object.keys(normalizedEndpoints) as Array<keyof DerivedEndpoints>) {
		normalizedEndpoints[key] = normalize(normalizedEndpoints[key]);
	}
	const {bluesky, passkeys} = config.auth;
	const {branding} = config.instance;
	const {email, voice} = config.integrations;
	return {
		...config,
		domain: {
			...config.domain,
			public_origin: buildUrl(config.domain.public_scheme, base_domain, public_port),
		},
		endpoints: normalizedEndpoints,
		s3: config.s3 && {...config.s3, presigned_url_base: normalizeOptional(config.s3.presigned_url_base)},
		services: {
			...config.services,
			media_proxy: {
				...config.services.media_proxy,
				upload_relay: {
					...config.services.media_proxy.upload_relay,
					endpoint: normalize(config.services.media_proxy.upload_relay.endpoint),
				},
			},
		},
		auth: {
			...config.auth,
			passkeys: {
				...passkeys,
				additional_allowed_origins: passkeys.additional_allowed_origins.map(normalize),
			},
			bluesky: {
				...bluesky,
				client_uri: normalize(bluesky.client_uri),
				logo_uri: normalize(bluesky.logo_uri),
				tos_uri: normalize(bluesky.tos_uri),
				policy_uri: normalize(bluesky.policy_uri),
			},
		},
		integrations: {
			...config.integrations,
			email: {...email, app_base_url: normalize(email.app_base_url)},
			voice: {...voice, url: normalize(voice.url)},
		},
		instance: {
			...config.instance,
			branding: {
				...branding,
				icon_url: normalizeOptional(branding.icon_url),
				symbol_url: normalizeOptional(branding.symbol_url),
				logo_url: normalizeOptional(branding.logo_url),
				wordmark_url: normalizeOptional(branding.wordmark_url),
				favicon_url: normalizeOptional(branding.favicon_url),
				favicon_dark_url: normalizeOptional(branding.favicon_dark_url),
				sign_in_backdrop_url: normalizeOptional(branding.sign_in_backdrop_url),
				status_page_url: normalizeOptional(branding.status_page_url),
				status_page_incident_history_url: normalizeOptional(branding.status_page_incident_history_url),
			},
		},
	};
}

function normalizePasskeyOrigin(origin: string, index: number): string {
	const webOrigin = parseWebOrigin(origin);
	if (webOrigin) {
		return webOrigin.origin;
	}
	const fingerprint = /^android:apk-key-hash:([A-Za-z0-9_-]{43})$/.exec(origin)?.[1];
	if (fingerprint) {
		const bytes = Buffer.from(fingerprint, 'base64url');
		if (bytes.length === 32 && bytes.toString('base64url') === fingerprint) {
			return origin;
		}
	}
	throw new Error(
		`LARIXY_PASSKEY_ADDITIONAL_ALLOWED_ORIGINS entry ${index + 1} must be an HTTP(S) origin or a canonical Android signing-certificate origin`,
	);
}

function normalizePasskeys(config: MasterConfig, useDefaultOrigins: boolean): void {
	const passkeys = config.auth.passkeys;
	passkeys.additional_allowed_origins = passkeys.additional_allowed_origins.map(normalizePasskeyOrigin);
	if (passkeys.rp_id.trim().length === 0) {
		passkeys.rp_id = config.domain.base_domain;
	}
	if (useDefaultOrigins || passkeys.additional_allowed_origins.length === 0) {
		passkeys.additional_allowed_origins = [
			...new Set([...passkeys.additional_allowed_origins, new URL(config.endpoints.app).origin]),
		];
	}
	passkeys.additional_allowed_origins = [
		...new Set([...passkeys.additional_allowed_origins, ...OFFICIAL_ANDROID_PASSKEY_ORIGINS]),
	];
}

export async function loadConfig(): Promise<MasterConfig> {
	if (cachedConfig) {
		return cachedConfig;
	}
	const overrides = buildNamedLarixyEnvOverrides(process.env);
	const merged = applySelfHostedEnvDefault(
		applyPublicOrigin(mergeConfig(defaultConfig(), overrides)),
		readEnvValue(process.env, 'LARIXY_ENV'),
	);
	const normalized = normalizeConfig(merged);
	const derived = deriveEndpointsFromDomain(normalized.domain);
	const endpoints = {...derived, ...(normalized.endpoint_overrides ?? {})};
	validatePublicEndpoints(endpoints);
	const withPublicPort = applyPublicPort(normalized, endpoints);
	normalizePasskeys(
		withPublicPort,
		readEnvValue(process.env, 'LARIXY_PASSKEY_ADDITIONAL_ALLOWED_ORIGINS') === undefined,
	);
	cachedConfig = withPublicPort;
	return cachedConfig;
}

export function resetConfig(): void {
	cachedConfig = null;
}
