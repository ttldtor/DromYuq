# DromYuq

[![Latest release](https://img.shields.io/github/v/release/ttldtor/DromYuq?label=release&color=2f855a)](https://github.com/ttldtor/DromYuq/releases/latest)
[![CI](https://github.com/ttldtor/DromYuq/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ttldtor/DromYuq/actions/workflows/ci.yml?query=branch%3Amain)
[![Pale Moon 35.1.x](https://img.shields.io/badge/Pale_Moon-35.1.x-5268b0)](https://www.palemoon.org/releasenotes.shtml#v35.1.0)
[![Boost Software License 1.0](https://img.shields.io/badge/license-BSL--1.0-8756a3)](LICENSE)

DromYuq is a content blocker for Pale Moon. Import a list like EasyList
to block requests and hide page elements, or write your own rules for
the sites you visit. The status window shows the rules that loaded,
any lines skipped during import, and how many requests DromYuq has
blocked in the current session.

## Get started

1. Download the XPI that matches your operating system and Pale Moon
   executable architecture from [GitHub Releases](https://github.com/ttldtor/DromYuq/releases/latest).
   The release provides SHA-256 checksums alongside the packages.
2. In Pale Moon 35.1.x, open the Add-ons Manager, choose **Install Add-on
   From File**, and select the XPI. Use an isolated profile if you're
   trying a development build.
3. Go to **Extensions**, find DromYuq, and open **Options** or
   **Preferences**. Download [EasyList](https://easylist.to/easylist/easylist.txt)
   as a local file, then choose **Import list** and open that file.
4. Browse a few pages and reopen the status window to check **Blocked
   requests this session**. Use **Save skipped rules** to inspect what
   the importer skipped or **Remove imported list** to remove its rules.

DromYuq ships with an empty ruleset. It reads local files and makes no
requests of its own. To update EasyList, download the new file and import
it again.

Official stable releases built with the update channel can update through
Pale Moon's Add-ons Manager. Install an update-enabled stable XPI once to
join that channel. Release candidates are available separately on GitHub.
[How the stable update channel works](docs/manual.md#publishing)

## Compatibility

See the [v0.2.0 release notes](docs/releases/0.2.0.md) for changes and upgrade
instructions.

The XPI declares **Pale Moon 35.1.x**, starting at **35.1.0**. CI installs
and tests each package in **Pale Moon 35.1.0**. The Linux ARM64 job uses the
endorsed Window Maker Live browser build. The other jobs use official
Pale Moon packages.

| Browser | XPI suffix | Available from |
| --- | --- | --- |
| Windows x64 | `windows-x64` | v0.2.0 and CI |
| Linux x64 | `linux-x64` | v0.2.0 and CI |
| Linux ARM64 (AArch64) | `linux-arm64` | v0.2.0 and CI |
| macOS Intel x64 | `macos-x64` | v0.2.0 and CI |
| macOS Apple silicon | `macos-arm64` | v0.2.0 and CI |

macOS packages target macOS 15.0 or later on Intel and Apple silicon.
Development CI runs on macOS 15 on Apple silicon and macOS 26 on Intel.
The tag workflow installs both release packages on macOS 15 before publication.

[Pale Moon release notes](https://www.palemoon.org/releasenotes.shtml#v35.1.0)
· [Contributed browser builds](https://www.palemoon.org/contributed-builds.shtml)
· [Platform CI](https://github.com/ttldtor/DromYuq/actions/workflows/ci.yml)
· [macOS 15 qualification](https://github.com/ttldtor/DromYuq/actions/runs/50933016244)

The Windows x64 development XPI was also tested in x64 Pale Moon 35.1.0
on Windows 11 ARM64 through emulation. Native Windows ARM64 qualification
is pending.
[Windows on Arm qualification](https://github.com/ttldtor/DromYuq/actions/runs/50071099993)

[uBlock Origin 1.77.4](https://github.com/gorhill/uBlock/releases/tag/1.77.4)
is the reference for expanding filter compatibility. The table describes
the behavior implemented in this DromYuq checkout. EasyList changes over
time. Linux CI records the [upstream list](https://easylist.to/easylist/easylist.txt)
version and SHA-256 for each import check.
A development audit imported 82,401 rules from EasyList snapshot
`202612171406` and reported one skipped line in the
[pinned import check](https://github.com/ttldtor/DromYuq/actions/runs/50817436939).
The remaining rule is anchored to a bare IP address at the start of the URL.
Pale Moon supplies the resolved URL with its scheme and hostname to the add-on.
The latest pinned [import audit](https://github.com/ttldtor/DromYuq/actions/runs/51122252981)
imported 57,091 EasyPrivacy rules with 5 skipped lines and 1,384 rules from
the uAssets 2026 list with 174 skipped lines. The same uAssets snapshot imported
1,480 rules with 77 skipped lines when explicitly trusted by its SHA-256
digest. Of those 78 lines, 55 were excluded by list conditionals.

| Rule family | Implemented in this checkout |
| --- | --- |
| Static network rules | [URL anchors, wildcards, separators, and finite regexes](docs/manual.md#url-anchors-and-wildcards), source and destination scopes, party and resource types, [HTTP methods](docs/manual.md#http-methods), exceptions, priority, and badfilter. |
| Popups and navigation | Scoped popup rules for verified openers, [scoped third-party popunders](docs/manual.md#blocking-scoped-popunders), and [document filters](docs/manual.md#explicit-document-filters) for top-level HTTP(S). |
| Element hiding and CSS actions | [Generic, hostname, and entity selectors](docs/manual.md#css-element-hiding), [declarative styles](docs/manual.md#declarative-cosmetic-styles), and supported [element removal](docs/manual.md#removing-page-elements) actions. |
| Procedural cosmetics | [Text and element relationships](docs/manual.md#procedural-text-hiding), [ancestor selection](docs/manual.md#selecting-an-ancestor-with-upward), [document path](docs/manual.md#scoping-cosmetic-rules-by-document-path), [attribute tests](docs/manual.md#matching-attributes-in-a-cosmetic-rule), [media queries](docs/manual.md#responsive-cosmetic-filters), [computed styles](docs/manual.md#computed-element-styles), and [legacy ABP stylesheet properties](docs/manual.md#legacy-abp-stylesheet-properties) within the documented subsets. |
| HTML rules | [Scoped removal by ID, script text, or selected head attributes](docs/manual.md#html-filtering-before-parsing) in small UTF-8 documents. |
| Network modifiers | [Local redirects and exact redirect exceptions](docs/manual.md#local-replacements), CSP, [query parameter removal](docs/manual.md#query-parameter-removal), [response header conditions](docs/manual.md#response-headers), and [request Cookie conditions](docs/manual.md#request-cookie-conditions). |
| Trusted navigation modifiers | [Literal path transforms](docs/manual.md#trusted-navigation-path-transforms) on direct document and iframe GETs, and [query-based URL skipping](docs/manual.md#trusted-url-skipping) on direct top-level GETs. |
| Scriptlets | [Constants and property traps](docs/manual.md#constant-scriptlets), selected DOM actions, [computed style readings](docs/manual.md#substituting-computed-style-readings), [cookie rules](docs/manual.md#setting-site-cookies), [JSON pruning](docs/manual.md#pruning-parsed-json-fields), [JSON response pruning](docs/manual.md#pruning-json-responses), and [trusted JSON edits](docs/manual.md#editing-trusted-json-values), storage, timer and animation-frame filters, bounded fetch and XHR predicates, and aliases and exceptions documented in the manual. |
| Dynamic filtering | [Hostname, resource, and URL-prefix rules and site switches](docs/manual.md#dynamic-rules-and-site-switches), including [inline script decisions](docs/manual.md#dynamic-inline-scripts). The status window can apply temporary rules, save them, and restore the saved copy. |
| List directives | [Conditional directives and relative includes](docs/manual.md#filter-list-bundles) in supported ZIP bundles. |

The manual describes the limits of each family. The import report identifies
skipped rules so you can check whether a list depends on them.

The [import guide](docs/manual.md#importing-a-filter-list) documents selectors,
pattern limits, and reporting of skipped lines.

In the status window, **Blocked on current page** counts the checked network
requests for the selected web document. **Show filtering activity** lists
recent blocks, local replacements, and allowances with the applicable manual,
imported, or dynamic rule. The journal stays in memory. It shows request URLs
without credentials, query strings, or fragments. The window counts procedural
cosmetic actions separately and shows the rule that hid an element or removed
an element, attribute, or class. Stylesheet rules and scriptlets remain outside
these counters.

## Write your own rules

Open **Help → Troubleshooting Information → Profile Folder → Open Folder**
and save a UTF-8 file named `dromyuq-rules.txt` in the profile root.
For example, these rules block scripts beneath paths containing
`/promo/` and grant an exception to `/promo/ok.js`.

~~~text
/promo/$script
@@/promo/ok.js$script
~~~

After editing the file, choose **Reload rules** in the status window.
This also rereads the saved imported list. If the replacement fails,
DromYuq shows the error and keeps the previous working rules active. To pause the extension, use **Disable** in the
Add-ons Manager. To uninstall it, choose **Remove**. The rules file stays
in the profile until you delete it.

## Build and test

The extension passes HTTP(S) request context to a native C++ matcher
and applies cosmetic rules in web documents. See the [developer
manual](docs/manual.md) for the architecture and native library contract.
Development XPIs and checksums are in the `release-assets` artifact of
successful [CI runs on main](https://github.com/ttldtor/DromYuq/actions/workflows/ci.yml?query=branch%3Amain).

GitHub Actions builds and tests Debug and Release on Windows x64, Linux x64
and ARM64, and macOS Intel and Apple silicon. CI generates API documentation,
checks the five package manifests and matches each XPI to the browser test
that installed it. The tag workflow repeats qualification before publishing
the XPI packages and SHA-256 checksums. See the [build commands](docs/manual.md#build-and-verification) and
[loopback test](docs/manual.md#developer-tools) for local reproduction.

[Boost Software License 1.0](LICENSE).
