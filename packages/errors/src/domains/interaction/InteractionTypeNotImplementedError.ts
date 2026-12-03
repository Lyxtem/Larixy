// SPDX-License-Identifier: AGPL-3.0-or-later

import {APIErrorCodes} from '@larixy/constants/src/ApiErrorCodes';
import {BadRequestError} from '@larixy/errors/src/domains/core/BadRequestError';

// Raised for interaction callback types that exist in the protocol but are
// not implemented yet -- currently answering an interaction with a modal
// (callback type 9, reserved for the modals phase).
export class InteractionTypeNotImplementedError extends BadRequestError {
	constructor() {
		super({code: APIErrorCodes.INTERACTION_TYPE_NOT_IMPLEMENTED});
	}
}
