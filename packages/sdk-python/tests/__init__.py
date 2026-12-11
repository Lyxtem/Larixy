# SPDX-License-Identifier: Apache-2.0
"""Offline smoke tests for the larixy Python SDK.

Everything here runs without a network: builders are pure functions, the
gateway payload helpers are pure functions, and the REST transport is
exercised through httpx's MockTransport. Run with:

    PYTHONPATH=src python -m unittest discover -s tests -v
"""

import os
import sys

sys.path.insert(
    0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "src")
)
