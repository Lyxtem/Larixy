// SPDX-License-Identifier: Apache-2.0

/**
 * The rate-limit-aware REST client: a fetch-based transport (no
 * dependencies, Node >= 20), one queue per rate-limit bucket, typed
 * API errors and the per-resource methods.
 */

export {LarixyAPIError, LarixyRateLimitError} from './errors';
export type {ApiFieldError} from './errors';
export {RestTransport} from './transport';
export type {RequestOptions, RestTransportOptions} from './transport';
export {RESTClient} from './client';
export type {RESTClientOptions} from './client';
export {AttachmentUploader} from './uploads';
export type {FileInput} from './uploads';
export {UsersResource} from './resources/users';
export {GuildsResource} from './resources/guilds';
export {ChannelsResource} from './resources/channels';
export {MessagesResource} from './resources/messages';
export type {EditMessageBody, SendMessageBody} from './resources/messages';
export {InvitesResource} from './resources/invites';
export {WebhooksResource} from './resources/webhooks';
export {DiscoveryResource} from './resources/discovery';
