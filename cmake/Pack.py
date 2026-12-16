# Copyright 2026 ttldtor
# SPDX-License-Identifier: BSL-1.0

"""Build the XPI for the CMake package_xpi target.

CMake supplies the staging directory, destination XPI, and native library
filename. Only file entries are emitted. Errors leave the previous XPI intact
and propagate to the build.
"""

from pathlib import Path
import sys
from zipfile import ZIP_DEFLATED, ZipFile


def package(stage, destination, library):
    members = ("install.rdf", "bootstrap.js", "LICENSE", f"native/{library}")
    temporary = destination.with_suffix(".xpi.tmp")
    try:
        with ZipFile(temporary, "w", compression=ZIP_DEFLATED) as archive:
            for name in members:
                archive.write(stage / name, name)
        temporary.replace(destination)
    finally:
        temporary.unlink(missing_ok=True)


if __name__ == "__main__":
    stage, destination, library = sys.argv[1:]
    package(Path(stage), Path(destination), library)
