// SPDX-License-Identifier: AGPL-3.0-or-later

import {APIErrorCodes} from '@larixy/constants/src/ApiErrorCodes';
import {BadRequestError} from '@larixy/errors/src/domains/core/BadRequestError';

// Raised when the custom_id of an interaction does not exist in the target
// message's component tree (stale client state or a forged request).
export class InteractionComponentNotFoundError extends BadRequestError {
	constructor() {
		super({code: APIErrorCodes.INTERACTION_COMPONENT_NOT_FOUND});
	}
}
