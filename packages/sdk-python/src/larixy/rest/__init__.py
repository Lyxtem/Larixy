# SPDX-License-Identifier: Apache-2.0
"""The rate-limit-aware REST client: an httpx-based transport, one queue
per rate-limit bucket, typed API errors and the per-resource methods."""

from ..errors import LarixyAPIError, LarixyRateLimitError
from .client import RESTClient
from .ratelimit import BucketQueue, bucket_key
from .resources import (
    ChannelsResource,
    DiscoveryResource,
    GuildsResource,
    InteractionsResource,
    InvitesResource,
    MessagesResource,
    UsersResource,
    WebhooksResource,
)
from .transport import RestTransport
from .uploads import AttachmentUploader, FileInput

__all__ = [
    "AttachmentUploader",
    "BucketQueue",
    "ChannelsResource",
    "DiscoveryResource",
    "FileInput",
    "GuildsResource",
    "InteractionsResource",
    "InvitesResource",
    "LarixyAPIError",
    "LarixyRateLimitError",
    "MessagesResource",
    "RESTClient",
    "RestTransport",
    "UsersResource",
    "WebhooksResource",
    "bucket_key",
]
