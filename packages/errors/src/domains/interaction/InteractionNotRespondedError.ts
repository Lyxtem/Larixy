// SPDX-License-Identifier: AGPL-3.0-or-later

import {APIErrorCodes} from '@larixy/constants/src/ApiErrorCodes';
import {BadRequestError} from '@larixy/errors/src/domains/core/BadRequestError';

// Raised when a bot addresses the initial interaction response (the
// `@original` message) before sending any initial response -- including the
// deferred case, where the deferred acknowledgement counts as responded.
export class InteractionNotRespondedError extends BadRequestError {
	constructor() {
		super({code: APIErrorCodes.INTERACTION_NOT_RESPONDED});
	}
}
