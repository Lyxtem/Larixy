# SPDX-License-Identifier: Apache-2.0
"""Guild feature accessors (Verify / Partner / discovery), offline."""

import unittest

from larixy import Guild, GuildFeature


def make_guild(raw: dict) -> Guild:
    return Guild(None, {"id": "123", "name": "Test", **raw})  # type: ignore[arg-type]


class GuildFeatureTests(unittest.TestCase):
    def test_verified_partnered_discoverable(self) -> None:
        guild = make_guild(
            {
                "features": ["VERIFIED", "PARTNERED", "DISCOVERABLE", "VANITY_URL"],
                "vanity_url_code": "test",
                "badge_ids": ["456"],
            }
        )
        self.assertTrue(guild.verified)
        self.assertTrue(guild.partnered)
        self.assertTrue(guild.discoverable)
        self.assertTrue(guild.has_feature(GuildFeature.VANITY_URL))
        self.assertTrue(guild.has_feature("VERIFIED"))
        self.assertFalse(guild.has_feature(GuildFeature.BANNER))
        self.assertEqual(guild.vanity_url_code, "test")
        self.assertEqual(guild.badge_ids, ["456"])

    def test_defaults_when_fields_absent(self) -> None:
        guild = make_guild({})
        self.assertEqual(guild.features, [])
        self.assertFalse(guild.verified)
        self.assertFalse(guild.partnered)
        self.assertFalse(guild.discoverable)
        self.assertIsNone(guild.vanity_url_code)
        self.assertEqual(guild.badge_ids, [])

    def test_features_is_a_copy_and_keeps_unknown_values(self) -> None:
        guild = make_guild({"features": ["VERIFIED", "SOME_FUTURE_FEATURE"]})
        features = guild.features
        features.append("PARTNERED")
        self.assertEqual(guild.features, ["VERIFIED", "SOME_FUTURE_FEATURE"])
        self.assertFalse(guild.partnered)
        # Catalog values are the exact wire strings.
        self.assertEqual(str(GuildFeature.VERIFIED), "VERIFIED")
        self.assertEqual(len(GuildFeature), 36)


if __name__ == "__main__":
    unittest.main()
