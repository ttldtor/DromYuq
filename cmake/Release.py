# Copyright 2026 ttldtor
# SPDX-License-Identifier: BSL-1.0

"""Assemble DromYuq release packages from the corresponding CI artifacts."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile


PLATFORMS = {
    "windows": ("WINNT_x86_64-msvc", "dromyuq.dll"),
    "linux": ("Linux_x86_64-gcc3", "libdromyuq.so"),
}
VERSION = r"(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)"
NAMESPACES = {
    "rdf": "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
    "em": "http://www.mozilla.org/2004/em-rdf#",
}
PALE_MOON = "{8de7fcbb-c55c-4fbe-bfc5-fc555c87dbc4}"
ADDON_ID = "dromyuq@ttldtor"


def checked_package(artifacts, platform, expected_platform, native):
    (package,) = (artifacts / f"palemoon-{platform}-x64").glob("*.xpi")
    digest = hashlib.sha256(package.read_bytes()).hexdigest()
    with ZipFile(package) as archive:
        names = archive.namelist()
        if (len(names) != len(set(names)) or native not in names or
                any(other_native in names for _, other_native in PLATFORMS.values()
                    if other_native != native) or archive.testzip() is not None):
            raise ValueError(f"Invalid archive contents in {package.name}")
        parts = {name: archive.read(name) for name in ("install.rdf", "bootstrap.js", native)}
        manifest = ElementTree.fromstring(parts["install.rdf"])

    addon = manifest.find("rdf:Description", NAMESPACES)
    application = addon.find("em:targetApplication/rdf:Description", NAMESPACES)
    version = addon.findtext("em:version", namespaces=NAMESPACES)
    target = addon.findtext("em:targetPlatform", namespaces=NAMESPACES)
    settings = {name: addon.findtext(f"em:{name}", namespaces=NAMESPACES)
                for name in ("id", "bootstrap", "unpack")}
    app_id = application.findtext("em:id", namespaces=NAMESPACES)
    minimum = application.findtext("em:minVersion", namespaces=NAMESPACES)
    maximum = application.findtext("em:maxVersion", namespaces=NAMESPACES)
    if (re.fullmatch(VERSION, version or "") is None or target != expected_platform or
            settings != {"id": ADDON_ID, "bootstrap": "true", "unpack": "true"} or app_id != PALE_MOON or
            package.name != f"DromYuq-{version}-{platform}-x64.xpi"):
        raise ValueError(f"Unexpected package name or manifest in {package.name}")

    evidence = artifacts / f"palemoon-{platform}-evidence" / "matrix.json"
    tested = json.loads(evidence.read_text(encoding="utf-8"))
    upgrade = tested["upgrade"]
    old, candidate = upgrade["stages"]
    installed = {name: hashlib.sha256(data).hexdigest() for name, data in parts.items()}
    status = candidate["status"]["snapshots"][0]
    if ("error" in tested or tested["xpi_sha256"] != digest or
            tested["browser"]["Version"] != minimum or tested["browser"]["machine"] != "AMD64" or
            not maximum or upgrade["candidate_sha256"] != digest or upgrade["errors"] or
            old["stage"] != "old" or candidate["stage"] != "candidate" or
            any(stage["errors"] or not stage["graceful_exit"] or
                stage["manual_rules_sha256"] != upgrade["manual_rules_sha256"]
                for stage in (old, candidate)) or
            candidate["installed"]["files"] != installed or
            status["filtering"] != "Active" or status["rules"] != "Loaded"):
        raise ValueError(f"Browser evidence does not qualify {package.name}")
    return version, minimum, maximum, package, digest


def assemble(artifacts, output, tag):
    rows = [checked_package(artifacts, platform, *settings) for platform, settings in PLATFORMS.items()]
    if rows[0][:3] != rows[1][:3]:
        raise ValueError("Packages disagree on extension version or Pale Moon version range")
    if tag:
        match = re.fullmatch(rf"v({VERSION})(?:-test\.[0-9]+)?", tag)
        if not match or match[1] != rows[0][0]:
            raise ValueError("Release tag does not match the manifest version")

    output.mkdir()
    checksums = []
    for _, _, _, package, digest in sorted(rows, key=lambda row: row[3].name):
        shutil.copyfile(package, output / package.name)
        checksums.append(f"{digest}  {package.name}\n")
    (output / "SHA256SUMS").write_text("".join(checksums), encoding="ascii", newline="\n")


def main():
    parser = argparse.ArgumentParser(
        description="Verify Windows and Linux XPI manifests and browser CI evidence, then assemble release assets.",
        epilog="Reads local CI artifacts. Creates the destination only after verification, then copies the two XPIs and writes SHA256SUMS. Exits 0 on success, 1 for invalid evidence or file errors, and 2 for invalid arguments.",
    )
    parser.add_argument("--artifacts", required=True, type=Path, help="directory with downloaded CI artifacts")
    parser.add_argument("--output", required=True, type=Path, help="new directory for verified assets")
    parser.add_argument("--tag", help="optional release tag. The default checks that both XPI versions agree")
    args = parser.parse_args()
    try:
        assemble(args.artifacts, args.output, args.tag)
    except (OSError, ValueError, AttributeError, KeyError, IndexError, BadZipFile, ElementTree.ParseError) as error:
        parser.exit(1, f"Release assets: {error}\n")


if __name__ == "__main__":
    main()
