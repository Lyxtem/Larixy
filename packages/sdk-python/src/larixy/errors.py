# SPDX-License-Identifier: Apache-2.0
"""Typed errors for the REST transport and the gateway client.

Mirrors ``rest/errors.ts`` and ``gateway/errors.ts`` in the TypeScript SDK.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Optional


@dataclass
class ApiFieldError:
    """One field-level validation failure inside an API error body."""

    path: str
    message: str
    code: Optional[str] = None

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "ApiFieldError":
        return cls(
            path=str(data.get("path", "")),
            message=str(data.get("message", "")),
            code=data.get("code"),
        )


class LarixyAPIError(Exception):
    """An error answered by the Larixy API.

    Branch on :attr:`code` (stable, machine-readable); ``message`` is
    localized human text for logs. Unknown future codes keep their raw
    string value, so comparisons against the error-code catalog stay
    forward-compatible.
    """

    def __init__(
        self,
        *,
        status: int,
        code: str,
        message: str,
        method: str = "",
        path: str = "",
        field_errors: Optional[list[ApiFieldError]] = None,
        raw: Any = None,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.method = method
        self.path = path
        self.field_errors = field_errors
        self.raw = raw

    @classmethod
    def from_body(
        cls, status: int, body: Any, method: str, path: str
    ) -> "LarixyAPIError":
        parsed: dict[str, Any] = body if isinstance(body, dict) else {}
        errors = parsed.get("errors")
        field_errors = (
            [ApiFieldError.from_dict(e) for e in errors if isinstance(e, dict)]
            if isinstance(errors, list)
            else None
        )
        return cls(
            status=status,
            code=parsed.get("code") if isinstance(parsed.get("code"), str) else "UNKNOWN_ERROR",
            message=parsed.get("message") if isinstance(parsed.get("message"), str) else f"HTTP {status}",
            method=method,
            path=path,
            field_errors=field_errors,
            raw=body,
        )

    @property
    def is_slowmode(self) -> bool:
        """Slowmode is a 400 with this code, not a 429; it carries retry_after."""
        return self.code == "SLOWMODE_RATE_LIMITED"

    @property
    def slowmode_retry_after(self) -> Optional[float]:
        """Seconds to wait before retrying a slowmode-limited send, when given."""
        if isinstance(self.raw, dict):
            value = self.raw.get("retry_after")
            if isinstance(value, (int, float)):
                return float(value)
        return None

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<LarixyAPIError status={self.status} code={self.code!r} message={self.message!r}>"


class LarixyRateLimitError(LarixyAPIError):
    """A 429 the transport could not absorb within its retry budget.

    ``retry_after`` is in seconds, from the response body — the value the
    API actually enforces.
    """

    def __init__(
        self,
        *,
        body: Any,
        retry_after: float,
        is_global: bool,
        method: str,
        path: str,
        scope: Optional[str] = None,
        bucket: Optional[str] = None,
    ) -> None:
        parsed: dict[str, Any] = body if isinstance(body, dict) else {}
        super().__init__(
            status=429,
            code=parsed.get("code") if isinstance(parsed.get("code"), str) else "RATE_LIMITED",
            message=parsed.get("message") if isinstance(parsed.get("message"), str) else "Rate limited",
            method=method,
            path=path,
            raw=body,
        )
        self.retry_after = retry_after
        #: Whether the limit applies to every route (``global`` is a Python keyword).
        self.is_global = is_global
        self.scope = scope
        self.bucket = bucket


class GatewayError(Exception):
    """A protocol-level gateway problem (bad frame, GATEWAY_ERROR payload, misuse)."""


class GatewayCloseError(GatewayError):
    """The gateway closed the connection.

    ``fatal`` says whether the client gave up reconnecting (authentication
    failed, or the configured reconnect budget ran out); a non-fatal close
    is followed by a resume or a fresh identify.
    """

    def __init__(self, code: int, reason: str, fatal: bool) -> None:
        super().__init__(f"Gateway closed with code {code}" + (f": {reason}" if reason else ""))
        self.code = code
        self.reason = reason
        self.fatal = fatal
