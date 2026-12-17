# Copyright 2026 ttldtor
# SPDX-License-Identifier: BSL-1.0

import json
import subprocess
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from palemoon import Browser, diagnose_network_limits, skipped_syntax_shape


class FilterListDiagnosticsTest(unittest.TestCase):
    def test_skip_shapes(self):
        cases = (
            (rb"@@/a\$b/$script,~websocket,from=example.test",
             ("network-regex", {"unlisted", "websocket", "from"})),
            (rb"/a\/b$/", ("network-regex", set())),
            (b"/a##b/$match-case", ("network-regex", {"match-case"})),
            (b"example.test#@#+js(set, marker, false)", ("scriptlet", set())),
            (b"example.test##^div", ("html", set())),
            (b"example.test##^responseheader(location)", ("response-header", set())),
            (b"example.test#?#div:-abp-contains(foo)", ("extended-cosmetic", set())),
            (b"##.sponsor", ("element-hiding", set())),
            (b"||example.test/a", ("network-pattern", set())),
        )
        for rule, expected in cases:
            with self.subTest(rule=rule):
                self.assertEqual(skipped_syntax_shape(rule), expected)

    def test_unlisted_options_and_values_do_not_appear_as_labels(self):
        self.assertEqual(
            skipped_syntax_shape(b"@@||example.test^$method=post,private=unknown-data"),
            ("network-options", {"method", "unlisted"}),
        )
        self.assertEqual(
            skipped_syntax_shape(b"tracking$other"),
            ("network-options", {"other"}),
        )

    def test_limit_reconciliation_preserves_source_bytes(self):
        source = b"! header\r\n/resource^\n"
        capacity = {"count_rejected_fitting_states": 1, "count_rejected_exceeding_states": 0}
        replays = [{"pattern_limit": 192, "imported_rules": 1},
                   {"pattern_limit": 256, "imported_rules": 1}]
        output = {"lines": 2, "imported": 0, "limits": [{"line": 2, "reason": "network_count"}],
                  "network_capacity": capacity, "network_replays": replays}
        with patch("palemoon.subprocess.run", return_value=subprocess.CompletedProcess(
                [], 0, stdout=json.dumps(output).encode())) as run:
            self.assertEqual(diagnose_network_limits("probe", source, 2, {2}, 10),
                             ({"network_count": 1}, capacity,
                              [dict(replay, additional_imported=1) for replay in replays]))
        run.assert_called_once_with(["probe", "--stdin", "--replay-count", "192",
                                     "--replay-count", "256"], input=source,
                                    capture_output=True, timeout=10, check=True)

    def test_limit_reconciliation_rejects_mismatched_and_duplicate_lines(self):
        entry = {"line": 2, "reason": "network_count"}
        for reported, expected_lines in (([entry], {1}), ([entry, entry], {2})):
            with self.subTest(reported=reported, expected_lines=expected_lines):
                output = {"lines": 2, "limits": reported}
                with patch("palemoon.subprocess.run", return_value=subprocess.CompletedProcess(
                        [], 0, stdout=json.dumps(output).encode())):
                    with self.assertRaisesRegex(RuntimeError, "lines differ"):
                        diagnose_network_limits("probe", b"a\nb", 2, expected_lines, 10)


class LinuxBrowserCloseTest(unittest.TestCase):
    def test_retries_listing_and_targets_only_the_owned_window(self):
        browser = Browser.__new__(Browser)
        browser.process = SimpleNamespace(pid=4321, poll=lambda: None)
        scan = subprocess.CompletedProcess(
            ["wmctrl", "-lp"], 0,
            stdout="0x1 0 999 another-app Window\n0x2 0 4321 runner Pale Moon\n")
        listed = subprocess.CalledProcessError(1, ["wmctrl", "-lp"])
        closed = subprocess.CalledProcessError(1, ["wmctrl", "-ic", "0x2"])
        success = subprocess.CompletedProcess(["wmctrl", "-ic", "0x2"], 0)

        with patch.multiple("palemoon", WINDOWS=False, MACOS=False), \
                patch("palemoon.time.sleep"), \
                patch("palemoon.subprocess.run", side_effect=(listed, scan, closed, scan, success)) as run:
            self.assertEqual(browser.request_close(), "0x2")

        self.assertEqual([call.args[0] for call in run.call_args_list],
                         [["wmctrl", "-lp"], ["wmctrl", "-lp"], ["wmctrl", "-ic", "0x2"],
                          ["wmctrl", "-lp"], ["wmctrl", "-ic", "0x2"]])
