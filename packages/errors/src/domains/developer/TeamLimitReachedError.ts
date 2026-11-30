// SPDX-License-Identifier: AGPL-3.0-or-later

import {APIErrorCodes} from '@larixy/constants/src/ApiErrorCodes';
import {MAX_TEAMS_PER_USER} from '@larixy/constants/src/DeveloperConstants';
import {BadRequestError} from '@larixy/errors/src/domains/core/BadRequestError';

export class TeamLimitReachedError extends BadRequestError {
	constructor() {
		super({
			code: APIErrorCodes.TEAM_LIMIT_REACHED,
			messageVariables: {limit: MAX_TEAMS_PER_USER},
		});
	}
}
