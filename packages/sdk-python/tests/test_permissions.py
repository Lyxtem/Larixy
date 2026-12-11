# SPDX-License-Identifier: Apache-2.0
"""PermissionsBitField tests (offline, pure functions)."""

import unittest

from larixy import ALL_PERMISSIONS, PermissionFlags, PermissionsBitField
from larixy.builders.permissions import PERMISSION_FLAG_BITS


class PermissionsBitFieldTests(unittest.TestCase):
    def test_resolve_forms(self) -> None:
        by_int = PermissionsBitField(PermissionFlags.SEND_MESSAGES)
        by_string = PermissionsBitField(str(int(PermissionFlags.SEND_MESSAGES)))
        by_name = PermissionsBitField("SEND_MESSAGES")
        by_iterable = PermissionsBitField(["SEND_MESSAGES", PermissionFlags.VIEW_CHANNEL])
        self.assertEqual(by_int.bitfield, by_string.bitfield)
        self.assertEqual(by_int.bitfield, by_name.bitfield)
        self.assertEqual(
            by_iterable.bitfield,
            int(PermissionFlags.SEND_MESSAGES) | int(PermissionFlags.VIEW_CHANNEL),
        )
        from_field = PermissionsBitField(by_int)
        self.assertEqual(from_field.bitfield, by_int.bitfield)

    def test_has_and_admin_shortcut(self) -> None:
        field = PermissionsBitField(PermissionFlags.ADMINISTRATOR)
        self.assertTrue(field.has(PermissionFlags.BAN_MEMBERS))
        self.assertTrue(field.has("MANAGE_GUILD"))
        strict = PermissionsBitField(PermissionFlags.SEND_MESSAGES)
        self.assertFalse(strict.has(PermissionFlags.BAN_MEMBERS))
        self.assertFalse(strict.has(PermissionFlags.ADMINISTRATOR, check_admin=False))
        adminless = PermissionsBitField(0)
        self.assertFalse(adminless.has(PermissionFlags.ADMINISTRATOR))

    def test_missing(self) -> None:
        field = PermissionsBitField(
            [PermissionFlags.VIEW_CHANNEL, PermissionFlags.SEND_MESSAGES]
        )
        self.assertEqual(
            field.missing([PermissionFlags.SEND_MESSAGES, PermissionFlags.BAN_MEMBERS]),
            ["BAN_MEMBERS"],
        )
        self.assertEqual(field.missing(PermissionFlags.VIEW_CHANNEL), [])

    def test_serialize_round_trip(self) -> None:
        field = PermissionsBitField(
            PermissionFlags.CREATE_INSTANT_INVITE | PermissionFlags.MANAGE_MESSAGES
        )
        serialized = field.serialize()
        self.assertIsInstance(serialized, str)
        self.assertEqual(PermissionsBitField(serialized).bitfield, field.bitfield)

    def test_all_permissions_is_every_flag(self) -> None:
        everything = PermissionsBitField(ALL_PERMISSIONS)
        for name, flag in PERMISSION_FLAG_BITS.items():
            self.assertTrue(
                everything.has(flag, check_admin=False), f"missing {name}"
            )
        self.assertGreater(everything.bitfield, 2**54)

    def test_add_remove(self) -> None:
        field = PermissionsBitField(0)
        field.add(PermissionFlags.KICK_MEMBERS)
        self.assertTrue(field.has(PermissionFlags.KICK_MEMBERS, check_admin=False))
        field.remove("KICK_MEMBERS")
        self.assertFalse(field.has(PermissionFlags.KICK_MEMBERS, check_admin=False))


if __name__ == "__main__":
    unittest.main()
