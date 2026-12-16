// SPDX-License-Identifier: AGPL-3.0-or-later

import {getSudoModeService} from '@app/api/auth/services/SudoModeService';
import type {HonoEnv} from '@app/api/types/HonoEnv';
import {getAliasedHeader, Headers, LegacyHeaders} from '@larixy/constants/src/Headers';
import type {Context} from 'hono';
import {createMiddleware} from 'hono/factory';

export const SUDO_MODE_HEADER = Headers.X_LARIXY_SUDO_MODE_JWT;
export const LEGACY_SUDO_MODE_HEADER = LegacyHeaders.X_FLUXER_SUDO_MODE_JWT;

/** Sudo token from the canonical header, or its legacy Fluxer alias. */
export function readSudoModeHeader(ctx: Context<HonoEnv>): string | undefined {
	return getAliasedHeader((name) => ctx.req.header(name), SUDO_MODE_HEADER);
}
export const SudoModeMiddleware = createMiddleware<HonoEnv>(async (ctx, next) => {
	const user = ctx.get('user');
	ctx.set('sudoModeValid', false);
	ctx.set('sudoModeToken', null);
	if (!user) {
		await next();
		return;
	}
	if (user.isBot) {
		ctx.set('sudoModeValid', true);
		await next();
		return;
	}
	const tokenToVerify = readSudoModeHeader(ctx);
	if (!tokenToVerify) {
		await next();
		return;
	}
	const sudoModeService = getSudoModeService();
	const isValid = await sudoModeService.verifySudoToken(tokenToVerify, user.id);
	if (isValid) {
		ctx.set('sudoModeValid', true);
		ctx.set('sudoModeToken', tokenToVerify);
	}
	await next();
});
