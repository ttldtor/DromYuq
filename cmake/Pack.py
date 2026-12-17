# Copyright 2026 ttldtor
# SPDX-License-Identifier: BSL-1.0

"""Build the XPI for the CMake package_xpi target.

CMake supplies the source root, generated manifest, native library and
destination XPI. Errors leave the previous XPI intact and fail the build.
"""

from pathlib import Path
import sys
from zipfile import ZIP_DEFLATED, ZipFile


def package(source, manifest, library, destination):
    # Pale Moon's ZIP reader synthesizes directory entries for nested paths.
    # Its staged add-on extractor rejects those entries on some builds.
    members = {
        "install.rdf": manifest,
        "bootstrap.js": source / "extension/bootstrap.js",
        "chrome.manifest": source / "extension/chrome.manifest",
        "status.xul": source / "extension/status.xul",
        "status.js": source / "extension/status.js",
        "filter-import.jsm": source / "extension/filter-import.jsm",
        "cosmetic.jsm": source / "extension/cosmetic.jsm",
        "procedural-text.jsm": source / "extension/procedural-text.jsm",
        "dynamic.jsm": source / "extension/dynamic.jsm",
        "document-blocking.jsm": source / "extension/document-blocking.jsm",
        "blocked-document.xul": source / "extension/blocked-document.xul",
        "blocked-document.js": source / "extension/blocked-document.js",
        "LICENSE": source / "LICENSE",
        library.name: library,
    }
    temporary = destination.with_suffix(".xpi.tmp")
    try:
        with ZipFile(temporary, "w", compression=ZIP_DEFLATED) as archive:
            for name, path in members.items():
                archive.write(path, name)
        temporary.replace(destination)
    finally:
        temporary.unlink(missing_ok=True)


if __name__ == "__main__":
    package(*map(Path, sys.argv[1:]))
