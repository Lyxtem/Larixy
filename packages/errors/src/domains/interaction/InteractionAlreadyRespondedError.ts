// SPDX-License-Identifier: AGPL-3.0-or-later

import {APIErrorCodes} from '@larixy/constants/src/ApiErrorCodes';
import {BadRequestError} from '@larixy/errors/src/domains/core/BadRequestError';

// Raised when a bot tries to send a second initial response (callback) for
// an interaction that was already answered. Only the follow-up endpoints may
// be used after the initial response.
export class InteractionAlreadyRespondedError extends BadRequestError {
	constructor() {
		super({code: APIErrorCodes.INTERACTION_ALREADY_RESPONDED});
	}
}
