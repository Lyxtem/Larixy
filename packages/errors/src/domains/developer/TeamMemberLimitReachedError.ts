// SPDX-License-Identifier: AGPL-3.0-or-later

import {APIErrorCodes} from '@larixy/constants/src/ApiErrorCodes';
import {MAX_TEAM_MEMBERS} from '@larixy/constants/src/DeveloperConstants';
import {BadRequestError} from '@larixy/errors/src/domains/core/BadRequestError';

export class TeamMemberLimitReachedError extends BadRequestError {
	constructor() {
		super({
			code: APIErrorCodes.TEAM_MEMBER_LIMIT_REACHED,
			messageVariables: {limit: MAX_TEAM_MEMBERS},
		});
	}
}
