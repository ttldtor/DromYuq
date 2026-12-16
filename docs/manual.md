# DromYuq developer manual

## Request flow

Pale Moon delivers http-on-modify-request to a synchronous main-thread
observer. The observer reads the channel URI and external content policy type.
It calls ABI version 1 once per HTTP(S) script or image request with the scheme,
ASCII host, and escaped path with query. The host excludes the port. The path
excludes the fragment. C++ evaluates the immutable ruleset and returns a decision
and the one-based line of the effective rule. The observer calls
nsIHttpChannel.cancel only for a block. Unsupported types, schemes, URI
components and bridge failures leave the request alone.

The DLL is loaded by absolute path from native/dromyuq.dll inside the
browser's installed, unpacked add-on directory. Startup checks the ABI before
resolving rule functions and registering the observer. Shutdown clears the
active state and removes the observer before destroying the handle and closing
the DLL. Native code uses no callbacks, timers, workers or browser APIs.

The C header include/dromyuq/abi.h documents ownership, errors and byte lengths.
The extension owns its handle and calls the same DLL to destroy it before
unloading. The internal C++ module dromyuq.rules owns parsed values independently
of the source buffer. The parser constructs a candidate before publishing any
handle. A failed parse leaves separately held handles valid. There is no live
reload while a ruleset is active.

## Rule syntax

The optional profile file dromyuq-rules.txt is UTF-8 without a BOM and at most
64 KiB. LF and CRLF are accepted, including an optional final newline. The parser
removes surrounding ASCII spaces and tabs. Blank lines and lines beginning with
! are ignored. Invalid UTF-8, NUL, a bare CR, invalid patterns, and unsupported
options reject the complete file. Replace the file while filtering is stopped
or use atomic file replacement before restarting. The parser can detect invalid
bytes and syntax. A valid but prematurely truncated file is indistinguishable
from an intentional shorter list.

- `||ads.example.test^` matches this ASCII DNS host and its subdomains.
  Comparison is case-insensitive and ignores a single trailing DNS root dot.
  Name comparison respects label boundaries. IPv4 rules match the exact
  canonical dotted address. IPv6 is outside this prototype.
- `/promo/` matches a literal, case-sensitive substring of the path and
  query in the browser's escaped representation. The literal starts with a
  slash and contains at least one more byte. There is no percent decoding.
  Control bytes and the special characters $, *, ^, vertical bar and # are
  reserved.
- `$script` or `$image` restricts a rule to the specified resource
  type. A rule without a suffix applies to both types.
- `@@` prefixes a pattern to make an exception. An exception wins over any
  matching block. The first matching rule within the winning category supplies
  the line number.

The browser bridge leaves overlong inputs unfiltered. Host and path limits are
254 and 16,384 bytes respectively. Rules use a project-specific subset of
filter syntax. No external lists, update service or telemetry are included.

## Build and verification

Use an x64 Visual Studio developer shell with the Windows SDK, Clang for Windows
including clang-scan-deps, CMake 4.0 or later, and Ninja. Doxygen provides the docs
target. The project requires C++26 and C++ module scanning. For a CLion profile,
choose the same x64 toolchain and Ninja Multi-Config, with the C and C++ compiler
set to clang-cl. The Release DLL links the Microsoft C/C++ runtime statically.
The package includes the original manifest, bootstrap, DLL and license.

~~~powershell
$src = (Get-Location).Path
$build = Join-Path (Split-Path $src) 'dromyuq-build'
cmake -S $src -B $build -G 'Ninja Multi-Config' -DCMAKE_C_COMPILER=clang-cl -DCMAKE_CXX_COMPILER=clang-cl -DBUILD_TESTING=ON
cmake --build $build --config Debug
ctest --test-dir $build -C Debug --output-on-failure --no-tests=error
cmake --build $build --config Release
ctest --test-dir $build -C Release --output-on-failure --no-tests=error
cmake --build $build --config Release --target package_xpi docs
~~~

The XPI is DromYuq-0.1.0-Release.xpi in the build directory. The generated
documentation starts at docs/html/index.html in the same directory.

## Developer tools

- **Pale Moon loopback test** runs with Python 3.10+ and Windows PowerShell.
  It creates separate browser profiles, stages the XPI for the browser to unpack,
  verifies HTTP requests and page execution, and closes its own browser
  processes. Use --help for inputs, options, output and exit codes.
- **CTest** checks the rules module and links a C consumer to the actual DLL.
  Run the core test directly from a Release build for the small two-rule timing
  sample. The timing sample covers preparation and repeated native matches.

Point the loopback test at a stock, unpacked Pale Moon x64 and a new evidence
directory. Get the browser from the [official builds page](https://www.palemoon.org/download.shtml).

~~~powershell
python .\tests\palemoon.py --help
$browser = Join-Path (Split-Path $src) 'palemoon\palemoon.exe'
$xpi = Join-Path $build 'DromYuq-0.1.0-Release.xpi'
python .\tests\palemoon.py --browser $browser --xpi $xpi --profiles (Join-Path $build 'profiles') --evidence (Join-Path $build 'evidence')
~~~

At the live checkpoints in the indicated browser process, open Add-ons Manager
in another tab and disable, then re-enable DromYuq when prompted. Keep the
loopback test page open. The runner navigates that page and validates results
after each transition. Use --skip-ui for the automated portion alone. Browser
console diagnostics for initialization failures are also recorded by the
isolated test's opt-in log. The log captures loopback decisions by resource type
and rule line. It is disabled in ordinary profiles.

The HTTP log records requested fixture paths and status codes. The matrix gives
per-resource page events, native decisions and timing observations. All test
requests stay on a loopback server and carry a unique run identifier. Each
successful script returns an independent marker, and the picture must decode to
its expected size. Startup timing uses separate fresh profiles for a baseline
and an XPI installation, measured from process launch to the first HTML request
and the page report. The timing includes disk, browser initialization and HTTP
work, and is suitable as a local observation.
