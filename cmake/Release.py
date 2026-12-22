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
    "windows-x64": ("WINNT_x86_64-msvc", "dromyuq.dll", "AMD64", True),
    "linux-x64": ("Linux_x86_64-gcc3", "libdromyuq.so", "AMD64", True),
    "linux-arm64": ("Linux_aarch64-gcc3", "libdromyuq.so", "ARM64", False),
    "macos-arm64": ("Darwin_aarch64-gcc3", "libdromyuq.dylib", "ARM64", False),
    "macos-x64": ("Darwin_x86_64-gcc3", "libdromyuq.dylib", "AMD64", False),
}
VERSION = r"(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)"
CANDIDATE_NUMBER = r"[1-9][0-9]*"
XPI_VERSION = rf"{VERSION}(?:pre{CANDIDATE_NUMBER})?"
NAMESPACES = {
    "rdf": "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
    "em": "http://www.mozilla.org/2004/em-rdf#",
}
PALE_MOON = "{8de7fcbb-c55c-4fbe-bfc5-fc555c87dbc4}"
ADDON_ID = "dromyuq@ttldtor"
RELEASE_URL = "https://github.com/ttldtor/DromYuq/releases"


def checked_package(artifacts, platform, expected_platform, native, machine, needs_upgrade, stable_updates):
    (package,) = (artifacts / f"palemoon-{platform}").glob("*.xpi")
    digest = hashlib.sha256(package.read_bytes()).hexdigest()
    with ZipFile(package) as archive:
        names = archive.namelist()
        if (len(names) != len(set(names)) or native not in names or
                any(other_native in names for _, other_native, _, _ in PLATFORMS.values()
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
    update_urls = [node.text for node in addon.findall("em:updateURL", NAMESPACES)]
    expected_url = f"{RELEASE_URL}/latest/download/update-{platform}.rdf" if stable_updates else None
    if (re.fullmatch(XPI_VERSION, version or "") is None or target != expected_platform or
            settings != {"id": ADDON_ID, "bootstrap": "true", "unpack": "false"} or app_id != PALE_MOON or
            update_urls != ([expected_url] if stable_updates else []) or package.name != f"DromYuq-{version}-{platform}.xpi"):
        raise ValueError(f"Unexpected package name or manifest in {package.name}")

    evidence = artifacts / f"palemoon-{platform}-evidence" / "matrix.json"
    tested = json.loads(evidence.read_text(encoding="utf-8"))
    installed = {name: hashlib.sha256(data).hexdigest() for name, data in parts.items()}
    (loaded,) = [row for row in tested["status_dialogs"] if row["scenario"] == "loaded-rules"]
    dialog = loaded["dialog"]
    status = dialog["snapshots"][0]
    if ("error" in tested or tested["xpi_sha256"] != digest or
            tested["browser"]["Version"] != minimum or tested["browser"]["machine"] != machine or
            not maximum or loaded["errors"] or not loaded["graceful_exit"] or
            "error" in dialog or dialog["platform"] != expected_platform or
            loaded["installed"]["files"] != installed or
            status["filtering"] != "Active" or status["rules"] != "Loaded"):
        raise ValueError(f"Browser evidence does not qualify {package.name}")
    if "pre" in version and dialog.get("candidate") != {"version": version, "beforeFinal": True}:
        raise ValueError(f"Pale Moon did not recognize {package.name} as older than its final version")

    if needs_upgrade:
        upgrade = tested["upgrade"]
        old, candidate = upgrade["stages"]
        if (upgrade["candidate_sha256"] != digest or upgrade["errors"] or
                old["stage"] != "old" or candidate["stage"] != "candidate" or
                any(stage["errors"] or not stage["graceful_exit"] or
                    stage["manual_rules_sha256"] != upgrade["manual_rules_sha256"]
                    for stage in (old, candidate)) or
                candidate["installed"]["files"] != installed or
                candidate["status"]["snapshots"][0]["filtering"] != "Active" or
                candidate["status"]["snapshots"][0]["rules"] != "Loaded"):
            raise ValueError(f"Upgrade evidence does not qualify {package.name}")
    fresh = tested["native_file_install"]
    if (fresh["errors"] or not fresh["graceful_exit"] or not fresh["native_deleted"] or
            not fresh["status"]["active"] or fresh["status"]["version"] != version or
            fresh["installed_sha256"] != digest or fresh["installed"]["files"] != installed or
            fresh["native_sha256"] != installed[native] or fresh["http"]["errors"]):
        raise ValueError(f"Add-ons Manager file installation does not qualify {package.name}")
    return version, minimum, maximum, package, digest


def write_update_feed(path, tag, version, minimum, maximum, package, digest):
    rdf = NAMESPACES["rdf"]
    em = NAMESPACES["em"]
    ElementTree.register_namespace("", rdf)
    ElementTree.register_namespace("em", em)
    root = ElementTree.Element(f"{{{rdf}}}RDF")
    description = ElementTree.SubElement(root, f"{{{rdf}}}Description", about=f"urn:mozilla:extension:{ADDON_ID}")
    updates = ElementTree.SubElement(description, f"{{{em}}}updates")
    sequence = ElementTree.SubElement(updates, f"{{{rdf}}}Seq")
    item = ElementTree.SubElement(sequence, f"{{{rdf}}}li")
    update = ElementTree.SubElement(item, f"{{{rdf}}}Description")
    ElementTree.SubElement(update, f"{{{em}}}version").text = version
    target = ElementTree.SubElement(update, f"{{{em}}}targetApplication")
    application = ElementTree.SubElement(target, f"{{{rdf}}}Description")
    for name, text in (("id", PALE_MOON), ("minVersion", minimum), ("maxVersion", maximum),
                       ("updateLink", f"{RELEASE_URL}/download/{tag}/{package.name}"),
                       ("updateHash", f"sha256:{digest}")):
        ElementTree.SubElement(application, f"{{{em}}}{name}").text = text
    ElementTree.indent(root, space="  ")
    ElementTree.ElementTree(root).write(path, encoding="utf-8", xml_declaration=True)


def assemble(artifacts, output, tag, stable_updates=False):
    if stable_updates and re.fullmatch(rf"v{VERSION}", tag or "") is None:
        raise ValueError("Update feeds require a stable release tag")
    rows = [checked_package(artifacts, platform, *settings, stable_updates)
            for platform, settings in PLATFORMS.items()]
    if any(row[:3] != rows[0][:3] for row in rows[1:]):
        raise ValueError("Packages disagree on extension version or Pale Moon version range")
    if tag:
        match = re.fullmatch(rf"v({VERSION})(?:(?:-test\.[0-9]+)|(?:-rc\.({CANDIDATE_NUMBER})))?", tag)
        if not match:
            raise ValueError("Invalid release tag")
        project_version, candidate = match.groups()
        expected = f"{project_version}pre{candidate}" if candidate else project_version
        if expected != rows[0][0]:
            raise ValueError("Release tag does not match the manifest version")

    output.mkdir()
    checksums = []
    for _, _, _, package, digest in sorted(rows, key=lambda row: row[3].name):
        shutil.copyfile(package, output / package.name)
        checksums.append(f"{digest}  {package.name}\n")
    if stable_updates:
        for platform, (version, minimum, maximum, package, digest) in zip(PLATFORMS, rows, strict=True):
            feed = output / f"update-{platform}.rdf"
            write_update_feed(feed, tag, version, minimum, maximum, package, digest)
            checksums.append(f"{hashlib.sha256(feed.read_bytes()).hexdigest()}  {feed.name}\n")
    (output / "SHA256SUMS").write_text("".join(checksums), encoding="ascii", newline="\n")


def main():
    parser = argparse.ArgumentParser(
        description="Verify all five platform XPI manifests and browser CI evidence, then assemble release assets.",
        epilog=("Reads local CI artifacts. Creates the destination after verification, then copies five XPIs "
                "and writes any requested update manifests and SHA256SUMS. Exits 0 on success, 1 for invalid "
                "evidence or file errors, and 2 for invalid arguments."),
    )
    parser.add_argument("--artifacts", required=True, type=Path, help="directory with downloaded CI artifacts")
    parser.add_argument("--output", required=True, type=Path, help="new directory for verified assets")
    parser.add_argument("--tag", help="optional release tag. The default checks that all XPI versions agree")
    parser.add_argument("--stable-update-feeds", action="store_true",
                        help="require official stable update URLs and generate their five RDF files")
    args = parser.parse_args()
    try:
        assemble(args.artifacts, args.output, args.tag, args.stable_update_feeds)
    except (OSError, ValueError, AttributeError, KeyError, IndexError, BadZipFile, ElementTree.ParseError) as error:
        parser.exit(1, f"Release assets: {error}\n")


if __name__ == "__main__":
    main()
