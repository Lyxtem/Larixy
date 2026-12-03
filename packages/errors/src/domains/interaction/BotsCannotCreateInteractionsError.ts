// SPDX-License-Identifier: AGPL-3.0-or-later

import {APIErrorCodes} from '@larixy/constants/src/ApiErrorCodes';
import {BadRequestError} from '@larixy/errors/src/domains/core/BadRequestError';

// Raised when a bot account tries to create an interaction. Interactions are
// created by human users clicking components; bots only receive and answer
// them.
export class BotsCannotCreateInteractionsError extends BadRequestError {
	constructor() {
		super({code: APIErrorCodes.BOTS_CANNOT_CREATE_INTERACTIONS});
	}
}
