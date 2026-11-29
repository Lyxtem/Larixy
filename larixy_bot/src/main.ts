// SPDX-License-Identifier: AGPL-3.0-or-later

import {existsSync, readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@larixy/sdk';
import {CommunityBot} from './bot';
import {Store} from './db';
import {LiveEffects, ShadowEffects} from './effects';

/**
 * Entry point of the official community bot (TypeScript port on the
 * SDK). Configuration comes from the environment, with a simple .env
 * next to the compiled file supported like the Python bot's:
 *
 *   LARIXY_BOT_TOKEN    the bot token (required)
 *   LARIXY_INSTANCE_URL instance origin (default https://larixy.xyz)
 *   LARIXY_BOT_DB       SQLite path (default bot-ts.db next to the
 *                       entry; the schema matches the Python bot's,
 *                       so a cutover can point this at its bot.db)
 *   LARIXY_BOT_SHADOW   '1' (default) logs every effect instead of
 *                       executing it — the canary posture next to the
 *                       Python bot. '0' runs live.
 */

function loadLocalEnv(): void {
	const path = join(dirname(fileURLToPath(import.meta.url)), '.env');
	if (!existsSync(path)) {
		return;
	}
	try {
		for (const line of readFileSync(path, 'utf8').split('\n')) {
			const trimmed = line.trim();
			if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) {
				continue;
			}
			const index = trimmed.indexOf('=');
			const key = trimmed.slice(0, index).trim();
			const value = trimmed
				.slice(index + 1)
				.trim()
				.replace(/^["']|["']$/g, '');
			process.env[key] ??= value;
		}
	} catch {
		// A broken .env must not stop the bot.
	}
}

async function main(): Promise<void> {
	loadLocalEnv();
	const token = (process.env.LARIXY_BOT_TOKEN ?? '').trim();
	if (!token || token === 'TU_TOKEN_AQUI') {
		console.error('❌ TOKEN NO CONFIGURADO.');
		console.error('Define la variable de entorno LARIXY_BOT_TOKEN o crea un .env.');
		process.exitCode = 1;
		return;
	}
	const origin = (process.env.LARIXY_INSTANCE_URL ?? 'https://larixy.xyz').replace(/\/+$/, '');
	const here = dirname(fileURLToPath(import.meta.url));
	const dbPath = process.env.LARIXY_BOT_DB ?? join(here, 'bot-ts.db');
	const shadow = process.env.LARIXY_BOT_SHADOW !== '0';

	const store = new Store(dbPath);
	const client = new Client({token, origin});
	const fx = shadow ? new ShadowEffects() : new LiveEffects(client);
	const bot = new CommunityBot(client, store, fx);
	bot.attach();

	console.log('='.repeat(62));
	console.log('   🤖 BOT OFICIAL DE COMUNIDAD DE LARIXY — v3 (TypeScript/SDK)');
	console.log(`   Modo: ${shadow ? 'SOMBRA (sin efectos reales)' : 'EN VIVO'}`);
	console.log('='.repeat(62));

	const shutdown = () => {
		console.log('\n[!] Bot detenido.');
		client.destroy();
		store.close();
		process.exit(0);
	};
	process.on('SIGINT', shutdown);
	process.on('SIGTERM', shutdown);

	await client.login();
	// The SDK gateway client owns reconnection from here on.
	await new Promise(() => {});
}

main().catch((error) => {
	console.error('Error fatal del bot:', error);
	process.exitCode = 1;
});
