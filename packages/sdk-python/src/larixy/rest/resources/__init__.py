# SPDX-License-Identifier: Apache-2.0

from .channels import ChannelsResource
from .discovery import DiscoveryResource
from .guilds import GuildsResource
from .interactions import InteractionsResource
from .invites import InvitesResource
from .messages import MessagesResource
from .users import UsersResource
from .webhooks import WebhooksResource

__all__ = [
    "ChannelsResource",
    "DiscoveryResource",
    "GuildsResource",
    "InteractionsResource",
    "InvitesResource",
    "MessagesResource",
    "UsersResource",
    "WebhooksResource",
]
