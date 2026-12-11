# SPDX-License-Identifier: Apache-2.0
"""Permission flags and the bitfield helper.

Mirrors ``builders/permissions.ts`` in the TypeScript SDK. Bit positions
match Discord's, but the values are Larixy's own. On the wire the masks
travel as decimal strings; in code they are Python ints end to end,
because VIEW_CHANNEL_MEMBERS is 1<<54 — already beyond a safe JSON number
in many languages.
"""

from __future__ import annotations

from typing import Iterable, Union


class PermissionFlags:
    """Every permission bit the API defines."""

    CREATE_INSTANT_INVITE = 1 << 0
    KICK_MEMBERS = 1 << 1
    BAN_MEMBERS = 1 << 2
    ADMINISTRATOR = 1 << 3
    MANAGE_CHANNELS = 1 << 4
    MANAGE_GUILD = 1 << 5
    ADD_REACTIONS = 1 << 6
    VIEW_AUDIT_LOG = 1 << 7
    PRIORITY_SPEAKER = 1 << 8
    STREAM = 1 << 9
    VIEW_CHANNEL = 1 << 10
    SEND_MESSAGES = 1 << 11
    SEND_TTS_MESSAGES = 1 << 12
    MANAGE_MESSAGES = 1 << 13
    EMBED_LINKS = 1 << 14
    ATTACH_FILES = 1 << 15
    READ_MESSAGE_HISTORY = 1 << 16
    MENTION_EVERYONE = 1 << 17
    USE_EXTERNAL_EMOJIS = 1 << 18
    CONNECT = 1 << 20
    SPEAK = 1 << 21
    MUTE_MEMBERS = 1 << 22
    DEAFEN_MEMBERS = 1 << 23
    MOVE_MEMBERS = 1 << 24
    USE_VAD = 1 << 25
    CHANGE_NICKNAME = 1 << 26
    MANAGE_NICKNAMES = 1 << 27
    MANAGE_ROLES = 1 << 28
    MANAGE_WEBHOOKS = 1 << 29
    MANAGE_EXPRESSIONS = 1 << 30
    USE_EXTERNAL_STICKERS = 1 << 37
    MODERATE_MEMBERS = 1 << 40
    CREATE_EXPRESSIONS = 1 << 43
    PIN_MESSAGES = 1 << 51
    BYPASS_SLOWMODE = 1 << 52
    UPDATE_RTC_REGION = 1 << 53
    VIEW_CHANNEL_MEMBERS = 1 << 54


#: Flag name -> bit, in definition order.
PERMISSION_FLAG_BITS: dict[str, int] = {
    name: value
    for name, value in vars(PermissionFlags).items()
    if not name.startswith("_") and isinstance(value, int)
}

#: Every permission bit the API defines, OR-ed together.
ALL_PERMISSIONS: int = 0
for _bit in PERMISSION_FLAG_BITS.values():
    ALL_PERMISSIONS |= _bit

PermissionResolvable = Union[int, str, "PermissionsBitField", Iterable[Union[int, str, "PermissionsBitField"]]]


class PermissionsBitField:
    """A permission bitfield with flag-name ergonomics over an int core."""

    __slots__ = ("bitfield",)

    def __init__(self, bits: PermissionResolvable = 0) -> None:
        self.bitfield: int = self.resolve(bits)

    @staticmethod
    def resolve(bits: PermissionResolvable) -> int:
        if isinstance(bits, PermissionsBitField):
            return bits.bitfield
        if isinstance(bits, int):
            return bits
        if isinstance(bits, str):
            if bits in PERMISSION_FLAG_BITS:
                return PERMISSION_FLAG_BITS[bits]
            # Wire format: a decimal string.
            return int(bits)
        if isinstance(bits, Iterable):
            resolved = 0
            for bit in bits:
                resolved |= PermissionsBitField.resolve(bit)
            return resolved
        raise TypeError(f"Cannot resolve permissions from {bits!r}")

    def has(self, *flags: PermissionResolvable, check_admin: bool = True) -> bool:
        """True when every given flag is present.

        Administrators pass unless ``check_admin`` is False.
        """
        if check_admin and (self.bitfield & PermissionFlags.ADMINISTRATOR) != 0:
            return True
        wanted = PermissionsBitField.resolve(list(flags))
        return (self.bitfield & wanted) == wanted

    def missing(self, *flags: PermissionResolvable, check_admin: bool = True) -> list[str]:
        """The names of the given flags this bitfield lacks."""
        wanted = PermissionsBitField.resolve(list(flags))
        if check_admin and (self.bitfield & PermissionFlags.ADMINISTRATOR) != 0:
            return []
        return [
            name
            for name, bit in PERMISSION_FLAG_BITS.items()
            if (wanted & bit) != 0 and (self.bitfield & bit) == 0
        ]

    def add(self, *flags: PermissionResolvable) -> "PermissionsBitField":
        self.bitfield |= PermissionsBitField.resolve(list(flags))
        return self

    def remove(self, *flags: PermissionResolvable) -> "PermissionsBitField":
        self.bitfield &= ~PermissionsBitField.resolve(list(flags))
        return self

    def to_array(self) -> list[str]:
        """Flag names present in this bitfield."""
        return [name for name, bit in PERMISSION_FLAG_BITS.items() if (self.bitfield & bit) != 0]

    def serialize(self) -> str:
        """The wire format: a decimal string."""
        return str(self.bitfield)

    def __str__(self) -> str:
        return self.serialize()

    def __int__(self) -> int:
        return self.bitfield

    def __eq__(self, other: object) -> bool:
        if isinstance(other, PermissionsBitField):
            return self.bitfield == other.bitfield
        if isinstance(other, int):
            return self.bitfield == other
        return NotImplemented

    def __hash__(self) -> int:
        return hash(self.bitfield)

    def __repr__(self) -> str:
        return f"<PermissionsBitField {self.to_array()}>"
