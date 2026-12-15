# SPDX-License-Identifier: Apache-2.0
"""larixy — the official Python SDK for the Larixy API and gateway.

One package, with submodules mirroring the TypeScript SDK's import paths:

- ``larixy`` — the high-level bot Client, entities, cache and builders.
- ``larixy.rest`` — the rate-limit-aware RESTClient and typed errors.
- ``larixy.gateway`` — the low-level GatewayClient.
- ``larixy.types`` — API and gateway constants and types.
- ``larixy.builders`` — EmbedBuilder, PermissionsBitField, component and
  modal builders, invite_url.
"""

from .builders import (
    ALL_PERMISSIONS,
    ActivityBuilder,
    ActionRow,
    Button,
    Container,
    EmbedBuilder,
    ModalBuilder,
    PermissionFlags,
    PermissionsBitField,
    SelectOption,
    Separator,
    StringSelect,
    TextDisplay,
    TextInput,
    invite_url,
)
from .cache import ClientCache
from .client import Client
from .entities import (
    AlreadyRespondedError,
    BaseEntity,
    Channel,
    Guild,
    GuildMember,
    Interaction,
    Message,
    Role,
    User,
)
from .errors import (
    GatewayCloseError,
    GatewayError,
    LarixyAPIError,
    LarixyRateLimitError,
)
from .types import ActivityType, GuildFeature, PresenceErrorCode
from .version import GATEWAY_VERSION, VERSION

__version__ = VERSION

__all__ = [
    "ALL_PERMISSIONS",
    "ActivityBuilder",
    "ActivityType",
    "PresenceErrorCode",
    "AlreadyRespondedError",
    "ActionRow",
    "BaseEntity",
    "Button",
    "Channel",
    "Client",
    "ClientCache",
    "Container",
    "EmbedBuilder",
    "GATEWAY_VERSION",
    "GatewayCloseError",
    "GatewayError",
    "Guild",
    "GuildFeature",
    "GuildMember",
    "Interaction",
    "LarixyAPIError",
    "LarixyRateLimitError",
    "Message",
    "ModalBuilder",
    "PermissionFlags",
    "PermissionsBitField",
    "Role",
    "SelectOption",
    "Separator",
    "StringSelect",
    "TextDisplay",
    "TextInput",
    "User",
    "VERSION",
    "invite_url",
]
