# DromYuq

DromYuq blocks requests and hides page elements in Pale Moon. A privileged
bootstrap extension supplies request context to a native C++ matcher and
applies imported cosmetic selectors in web documents.

## Compatibility

See the [DromYuq 0.1.0 compatibility table](https://github.com/ttldtor/DromYuq/blob/v0.1.0/README.md#compatibility)
for the rule families and browser versions in the stable release.

The XPI declares **Pale Moon 35.1.x**, starting at **35.1.0**. CI installs
and tests each package in **Pale Moon 35.1.0**. The Linux ARM64 job uses the
endorsed Window Maker Live browser build. The other jobs use official
Pale Moon packages.

| Browser | XPI suffix | Available from |
| --- | --- | --- |
| Windows x64 | `windows-x64` | Stable 0.1.0 and CI |
| Linux x64 | `linux-x64` | Stable 0.1.0 and CI |
| Linux ARM64 (AArch64) | `linux-arm64` | CI |
| macOS Intel x64 | `macos-x64` | CI |
| macOS Apple silicon | `macos-arm64` | CI |

[Pale Moon release notes](https://www.palemoon.org/releasenotes.shtml#v35.1.0)
· [Contributed browser builds](https://www.palemoon.org/contributed-builds.shtml)
· [Platform CI](https://github.com/ttldtor/DromYuq/actions/workflows/ci.yml)

The Windows x64 development XPI was also tested in x64 Pale Moon 35.1.0
on Windows 11 ARM64 through emulation. Native Windows ARM64 qualification
is pending.
[Windows on Arm qualification](https://github.com/ttldtor/DromYuq/actions/runs/50036785662)

[uBlock Origin 1.77.4](https://github.com/gorhill/uBlock/releases/tag/1.77.4)
is the reference for expanding filter compatibility. The table describes
the behavior implemented in this DromYuq checkout. EasyList changes over
time. Linux CI records the [upstream list](https://easylist.to/easylist/easylist.txt)
version and SHA-256 for each import check.
For example, the EasyList snapshot `202612170857` imported 80,786 rules and
reported 1,525 skipped lines in the [quoted selector qualification run](https://github.com/ttldtor/DromYuq/actions/runs/50017270401).

| Rule family | Implemented behavior |
| --- | --- |
| Static network blocking and exceptions | Literal rules, URL and hostname anchors, separators and wildcards within the guide's limits, `@@` exceptions, first- and third-party conditions, source hostname restrictions with `from=` or `domain=`, and destination hostname restrictions with `to=`. `$important` gives matching static blocks priority over static exceptions. Combined positive and negative resource options cover scripts, images, frames, stylesheets, XHR/Fetch, audio or video, and remote fonts. Imported `$badfilter` directives cancel matching supported network rules. Imported HTTP rules accept a bounded subset of ASCII regular expressions. Regex patterns also accept `$match-case`. |
| Popup filtering | Explicit `$popup` rules and exceptions for an initial blank window or tab with a verified HTTP(S) opener. |
| Document filtering | Explicit `$document` and `$doc` rules for top-level HTTP(S) tabs, with a block page and a one-time proceed action. |
| CSS element hiding and exceptions | Generic, hostname-scoped and entity-scoped `##` and `#@#` with selectors that Pale Moon understands, including punctuation in quoted CSS values. Selector exceptions use the same selector as the hiding rule. URL exceptions `$generichide`, `$specifichide`, and `$elemhide` control hiding for each document. |
| Procedural text hiding | Domain-scoped terminal `:has-text()` with literal text, bounded ASCII regular expressions and matching exceptions. A terminal `:has(...:has-text(...))` can hide an outer element based on its descendants. Domain-scoped terminal `:min-text-length(n)` counts the subject's descendant text in UTF-16 code units. |
| Extended static filtering | Coverage is planned for additional network syntax and resource types, modifiers, procedural cosmetics, scriptlets, and list directives. |
| Dynamic filtering | Optional local hostname, resource-type, and HTTP(S) URL-prefix rules with `block`, `allow`, and `noop` for supported network requests. The `no-cosmetic-filtering` switch applies to the whole tab. The `no-popups` switch covers popups with a verified opener. The `no-strict-blocking` switch allows explicit document navigations by destination hostname. The `no-remote-fonts` switch blocks HTTP(S) font requests by site. Inline-script rules and other site switches are planned. |

The [import guide](docs/manual.md#importing-a-filter-list) documents selectors,
pattern limits, and reporting of skipped lines.

## Install and configure

Choose the XPI for your operating system and Pale Moon executable
architecture. Stable packages and their SHA-256 checksums are available from
[GitHub Releases](https://github.com/ttldtor/DromYuq/releases). Development
packages and checksums are in the `release-assets` artifact of successful
[CI runs on main](https://github.com/ttldtor/DromYuq/actions/workflows/ci.yml?query=branch%3Amain).
The extension starts with an empty ruleset. Add your own rules to enable blocking.

1. Open the Add-ons Manager in Pale Moon 35.1.x, choose **Install Add-on From
   File**, and select the matching XPI. Use an isolated profile for a test.
2. In **Help → Troubleshooting Information**, use **Profile Folder → Open
   Folder**. Save a UTF-8 file named `dromyuq-rules.txt` in the profile root. A UTF-8 byte order mark
   is optional.
3. In **Add-ons Manager → Extensions**, open DromYuq's **Options** or
   **Preferences** and choose **Reload rules** after saving the file. The
   browser keeps running. If the file contains an invalid rule, the dialog
   shows its line number and the previous rules stay in effect.
4. To stop filtering, choose **Disable**. To uninstall, choose **Remove**. The
   rules file belongs to the profile and can be removed separately.

A sample rules file blocks scripts beneath paths containing /promo/ and grants
an exception to /promo/ok.js.

~~~text
/promo/$script
@@/promo/ok.js$script
~~~

To import an EasyList file or another local filter list, choose **Import list**
in the status dialog. DromYuq loads compatible network and cosmetic rules
and reports skipped lines.
See the [import guide](docs/manual.md#importing-a-filter-list) for examples.

See the [developer manual](docs/manual.md) for rule syntax, build and test commands,
and the native library contract. The add-on watches HTTP and HTTPS requests
for supported resource types. It ships without a blocking list
and makes no requests of its own.

## Build and test

GitHub Actions builds and tests Debug and Release on Windows x64, Linux x64
and ARM64, and macOS Intel and Apple silicon. CI generates API documentation,
checks the five package manifests and matches each XPI to the browser test
that installed it. The tag workflow repeats qualification before publishing
the XPI packages and SHA-256 checksums. See the [build commands](docs/manual.md#build-and-verification) and
[loopback test](docs/manual.md#developer-tools) for local reproduction.

Copyright 2026 ttldtor. [Boost Software License 1.0](LICENSE).
