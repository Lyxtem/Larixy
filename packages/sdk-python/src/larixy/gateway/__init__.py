# SPDX-License-Identifier: Apache-2.0
"""The gateway client: a state-machine WebSocket connection with
heartbeat tracking, resume inside the replay window, close-code driven
recovery and dispatch by gateway event name."""

from ..errors import GatewayCloseError, GatewayError
from .client import (
    GatewayClient,
    build_heartbeat,
    build_identify,
    build_resume,
    decode_payload,
    encode_payload,
    with_gateway_query,
)

__all__ = [
    "GatewayClient",
    "GatewayCloseError",
    "GatewayError",
    "build_heartbeat",
    "build_identify",
    "build_resume",
    "decode_payload",
    "encode_payload",
    "with_gateway_query",
]
