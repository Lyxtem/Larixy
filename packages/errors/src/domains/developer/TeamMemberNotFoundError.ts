// SPDX-License-Identifier: AGPL-3.0-or-later

import {APIErrorCodes} from '@larixy/constants/src/ApiErrorCodes';
import {NotFoundError} from '@larixy/errors/src/domains/core/NotFoundError';

export class TeamMemberNotFoundError extends NotFoundError {
	constructor() {
		super({
			code: APIErrorCodes.TEAM_MEMBER_NOT_FOUND,
		});
	}
}
