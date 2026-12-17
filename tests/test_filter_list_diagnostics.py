# Copyright 2026 ttldtor
# SPDX-License-Identifier: BSL-1.0

import unittest

from palemoon import skipped_syntax_shape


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
