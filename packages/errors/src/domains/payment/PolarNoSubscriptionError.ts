// SPDX-License-Identifier: AGPL-3.0-or-later

import {APIErrorCodes} from '@larixy/constants/src/ApiErrorCodes';
import {LarixyError} from '@larixy/errors/src/LarixyError';

export class PolarNoSubscriptionError extends LarixyError {
	constructor() {
		super({
			code: APIErrorCodes.POLAR_NO_SUBSCRIPTION,
			status: 400,
		});
	}
}
