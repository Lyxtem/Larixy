// SPDX-License-Identifier: AGPL-3.0-or-later

import {APIErrorCodes} from '@larixy/constants/src/ApiErrorCodes';
import {NotFoundError} from '@larixy/errors/src/domains/core/NotFoundError';

export class TeamNotFoundError extends NotFoundError {
	constructor() {
		super({
			code: APIErrorCodes.TEAM_NOT_FOUND,
		});
	}
}
