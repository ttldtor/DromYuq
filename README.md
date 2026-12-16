# DromYuq

DromYuq filters script and image requests in Pale Moon on Windows x64 and Linux x64. A privileged
bootstrap extension passes the request context to a native C++ ruleset and
cancels the HTTP channel when that ruleset returns a block.

## Install and configure

Download the XPI for your operating system and its SHA-256 checksum from
[GitHub Releases](https://github.com/ttldtor/DromYuq/releases). The extension
starts with an empty ruleset. Add your own rules to enable blocking.

1. Open a Pale Moon 35.1.x x64 profile. In Add-ons Manager, choose **Install
   Add-on From File** and select the Release XPI. For a test use an isolated
   profile.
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
in the status dialog. DromYuq loads compatible host and literal URL rules,
including filters limited to third-party requests, and reports skipped lines.
See the [import guide](docs/manual.md#importing-a-filter-list) for examples.

See the [developer manual](docs/manual.md) for rule syntax, build and test commands,
and the native library contract. The prototype covers HTTP and HTTPS script and
image subresources. It leaves document navigation and other resource types
alone. It ships without a blocking list and makes no requests of its own.

## Build and test

GitHub Actions builds and tests Debug and Release on Windows and Ubuntu 24.04
x64, generates API documentation, and tests both packaged XPIs in Pale Moon.
The test release workflow publishes the packages and checksums for a validated
test tag. See the [build commands](docs/manual.md#build-and-verification) and
[loopback test](docs/manual.md#developer-tools) for local reproduction.

Copyright 2026 ttldtor. [Boost Software License 1.0](LICENSE).
