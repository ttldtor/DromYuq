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
Development CI runs on macOS 26 with that deployment target. The tag
workflow installs the release packages on macOS 15 before publication.

[Pale Moon release notes](https://www.palemoon.org/releasenotes.shtml#v35.1.0)
· [Contributed browser builds](https://www.palemoon.org/contributed-builds.shtml)
· [Platform CI](https://github.com/ttldtor/DromYuq/actions/workflows/ci.yml)

The Windows x64 development XPI was also tested in x64 Pale Moon 35.1.0
on Windows 11 ARM64 through emulation. Native Windows ARM64 qualification
is pending.
[Windows on Arm qualification](https://github.com/ttldtor/DromYuq/actions/runs/50071099993)

[uBlock Origin 1.77.4](https://github.com/gorhill/uBlock/releases/tag/1.77.4)
is the reference for expanding filter compatibility. The table describes
the behavior implemented in this DromYuq checkout. EasyList changes over
time. Linux CI records the [upstream list](https://easylist.to/easylist/easylist.txt)
version and SHA-256 for each import check.
A development audit imported 82,394 rules from EasyList snapshot
`202612171406` and reported eight skipped lines in the
[pinned import check](https://github.com/ttldtor/DromYuq/actions/runs/50216302462).

| Rule family | Implemented behavior |
| --- | --- |
| Static network blocking and exceptions | Literal rules, URL and hostname anchors, separators and wildcards within the guide's limits, `@@` exceptions, first- and third-party conditions, source hostname restrictions with `from=` or `domain=`, and destination hostname restrictions with `to=`. `$important` gives matching static blocks priority over static exceptions. Combined positive and negative resource options cover scripts, images, frames, stylesheets, XHR/Fetch, audio or video, remote fonts, and embedded objects. Development builds also cover HTTP link pings and Beacon requests with `$ping` or `$beacon`, WebSocket handshakes with `$websocket`, and prefetch requests classified by Pale Moon as `$other`. Imported `$badfilter` directives cancel matching supported network rules. Imported HTTP rules accept a bounded subset of ASCII regular expressions. Regex patterns also accept `$match-case`. Development builds support `$all`, `$inline-script`, and `$inline-font` within the documented resource limits. |
| Popup filtering | Explicit `$popup` rules and exceptions for an initial blank window or tab with a verified HTTP(S) opener. Development builds support scoped initial about:blank and blob targets, plus explicit JavaScript and data popup rules. |
| Document filtering | Explicit `$document` and `$doc` rules for top-level HTTP(S) tabs, with a block page and a one-time proceed action. |
| CSS element hiding and exceptions | Generic, hostname-scoped and entity-scoped `##` and `#@#` with selectors that Pale Moon understands. The parser accepts punctuation in quoted values and escaped identifiers. URL exceptions `$generichide`, `$specifichide`, and `$elemhide` control hiding for each document. |
| Declarative cosmetic styles | Development builds support scoped `:style(...)`, CSS declaration blocks, and matching action exceptions. See the [declarative style guide](docs/manual.md#declarative-cosmetic-styles) for supported declarations. |
| Cosmetic DOM removal | Development builds support scoped `:remove()`, equivalent `{ remove: true; }` blocks, matching action exceptions, and literal attribute and class removal. See [removing page elements](docs/manual.md#removing-page-elements) and [removing attributes or classes](docs/manual.md#removing-page-attributes-and-classes). |
| Procedural cosmetics | Scoped `:has-text()` and `:min-text-length(n)`. Development builds add literal Unicode alternatives, nested `:has()`, direct-child text relations, and hiding of the adjacent sibling of a text match. See the [procedural rule guide](docs/manual.md#procedural-text-hiding) for syntax and limits. |
| Scriptlets | Development builds support scoped constants with up to three path segments, property-access traps and selected inline-script aborts, local and session storage, digest-authorized storage, selected HTML attribute changes, literal JSON field removal, timer adjustments, and window-open, timer, event-listener, fetch and node-text predicates with literal and finite regular-expression matching. Scriptlet exceptions apply. See the [scriptlet guide](docs/manual.md#constant-scriptlets) for the supported arguments and scopes. |
| Request and response modifiers | Development builds support selected [local image, JS, and MP4 replacements](docs/manual.md#local-replacements), document CSP injection, [query parameter removal](docs/manual.md#query-parameter-removal), and [response header conditions](docs/manual.md#response-headers). |
| Filter list directives | Development builds evaluate conditional directives and resolve active relative includes from [ZIP filter list bundles](docs/manual.md#filter-list-bundles). |
| Dynamic filtering | Optional local hostname, resource-type, and HTTP(S) URL-prefix rules with `block`, `allow`, and `noop` for supported network requests. The `no-cosmetic-filtering` switch applies to the whole tab. The `no-popups` switch covers popups with a verified opener. The `no-strict-blocking` switch allows explicit document navigations by destination hostname. The `no-remote-fonts` switch blocks HTTP(S) font requests by site. Development builds also support `no-scripting`, destination-scoped `no-csp-reports`, and size-based `no-large-media`. See the [per-site switch guide](docs/manual.md#scripting-by-site). |

The [import guide](docs/manual.md#importing-a-filter-list) documents selectors,
pattern limits, and reporting of skipped lines.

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
