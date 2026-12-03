// SPDX-License-Identifier: AGPL-3.0-or-later

import {APIErrorCodes} from '@larixy/constants/src/ApiErrorCodes';
import {NotFoundError} from '@larixy/errors/src/domains/core/NotFoundError';

// Raised when an interaction id does not resolve to a live interaction
// record: the id is unknown, the record expired (15 minute TTL), or the
// presented token does not match the stored token hash. Token mismatches
// deliberately share this error so a wrong token cannot be distinguished
// from an unknown interaction.
export class UnknownInteractionError extends NotFoundError {
	constructor() {
		super({code: APIErrorCodes.UNKNOWN_INTERACTION});
	}
}
