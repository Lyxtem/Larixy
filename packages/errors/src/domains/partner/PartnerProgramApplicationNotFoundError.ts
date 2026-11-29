// SPDX-License-Identifier: AGPL-3.0-or-later

import {APIErrorCodes} from '@larixy/constants/src/ApiErrorCodes';
import {NotFoundError} from '@larixy/errors/src/domains/core/NotFoundError';

export class PartnerProgramApplicationNotFoundError extends NotFoundError {
	constructor() {
		super({
			code: APIErrorCodes.PARTNER_PROGRAM_APPLICATION_NOT_FOUND,
		});
	}
}
