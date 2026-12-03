// SPDX-License-Identifier: AGPL-3.0-or-later

import {APIErrorCodes} from '@larixy/constants/src/ApiErrorCodes';
import {BadRequestError} from '@larixy/errors/src/domains/core/BadRequestError';

// Raised when a user tries to interact with a message whose author cannot
// receive interactions: only messages authored by bots, webhooks, or the
// system can carry interactive components.
export class MessageNotInteractiveError extends BadRequestError {
	constructor() {
		super({code: APIErrorCodes.MESSAGE_NOT_INTERACTIVE});
	}
}
