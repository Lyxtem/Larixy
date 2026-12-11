// SPDX-License-Identifier: Apache-2.0

/**
 * The rate-limit-aware REST client: a fetch-based transport (no
 * dependencies, Node >= 20), one queue per rate-limit bucket, typed
 * API errors and the per-resource methods.
 */

export {LarixyAPIError, LarixyRateLimitError} from './errors.js';
export {RestTransport, bucketKey} from './transport.js';
export {BucketQueue} from './rateLimit.js';
export {RESTClient} from './client.js';
export {AttachmentUploader} from './uploads.js';
export {UsersResource} from './resources/users.js';
export {GuildsResource} from './resources/guilds.js';
export {ChannelsResource} from './resources/channels.js';
export {MessagesResource, normalizeMessageBody} from './resources/messages.js';
export {InvitesResource} from './resources/invites.js';
export {WebhooksResource} from './resources/webhooks.js';
export {DiscoveryResource} from './resources/discovery.js';
export {InteractionsResource} from './resources/interactions.js';
