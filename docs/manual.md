# DromYuq developer manual

## Request flow

Pale Moon delivers http-on-modify-request to a synchronous main-thread
observer. The observer reads the channel URI and external content policy type.
For HTTP(S) script and image requests, it passes the scheme, ASCII host,
and escaped path with query to the manual matcher. The imported matcher also
receives the full escaped URL without the URL fragment and a party classification.
The imported matcher alone handles embedded documents (`TYPE_SUBDOCUMENT`),
stylesheets (`TYPE_STYLESHEET`), XHR and Fetch requests
(`TYPE_XMLHTTPREQUEST` and `TYPE_FETCH`), and embedded object requests
(`TYPE_OBJECT` and `TYPE_OBJECT_SUBREQUEST`). The observer skips top-level
document navigation.
The host excludes the port. C++ evaluates the immutable rulesets and returns
a decision and the one-based line of the effective rule. The observer calls
nsIHttpChannel.cancel only for a block. Unsupported types, schemes, URI
components and bridge failures leave the request alone.

For the party classification, the observer compares the registrable domains of
the request and its loading principal using Pale Moon's effective TLD service.
Subdomains of the same registrable domain are first-party. IP addresses and
local hostnames with no registrable domain are compared as exact hosts. A
missing or non-HTTP(S) loading context leaves the party unknown. A rule for
only one party requires a known context.

The Add-ons Manager installs a packed XPI. The XPI contains `dromyuq.dll` on
Windows, `libdromyuq.so` on Linux, or `libdromyuq.dylib` on macOS at its root.
At startup DromYuq reads only the library for the current platform from the
installed XPI and copies it into a private, unique profile directory for that
load. Older unpacked installations load the library from their installed add-on
directory. CI verifies installation through the Add-ons Manager and matches the
loaded library to the verified XPI in Pale Moon 35.1.0.
Startup checks the ABI before
resolving rule functions and registering the observer. Shutdown clears the
active state and removes the observer before destroying the handle and closing
the library. After closing the library, DromYuq removes its private copy.
Native code uses no callbacks, timers, workers or browser APIs.

The C header include/dromyuq/abi.h documents ownership, errors and byte lengths.
The extension owns its ruleset handles and calls the same library to destroy them before
unloading. The internal C++ module dromyuq.rules owns parsed values independently
of the source buffer. The parser constructs a candidate before publishing any
handle. On reload, the bootstrap replaces the active handle only after the new
file is read and parsed successfully. It releases the old handle on the same
thread, then publishes the new status. A failed load leaves the current handle
in use.

## Rule syntax

The optional profile file dromyuq-rules.txt is UTF-8 and at most 64 KiB, including
an optional leading UTF-8 byte order mark. LF and CRLF are accepted, including an
optional final newline. The parser
removes surrounding ASCII spaces and tabs. Blank lines and lines beginning with
! are ignored. Invalid UTF-8, NUL, a bare CR, invalid patterns, and unsupported
options reject the complete file. Finish saving the file before choosing
**Reload rules**. An editor that saves by atomic replacement avoids exposing
partially written content. The parser can detect invalid bytes and syntax. A valid but prematurely truncated file is indistinguishable
from an intentional shorter list.

- `||ads.example.test^` matches this ASCII DNS host and its subdomains.
  Comparison is case-insensitive and ignores a single trailing DNS root dot.
  Name comparison respects label boundaries. IPv4 rules match the exact
  canonical dotted address. An IPv6 rule such as ||[::1]^ matches the exact
  numeric address with either shortened or fully expanded groups.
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

### Copying rules from uBlock Origin

Open **Dashboard → My filters** in uBlock Origin and copy compatible static
network rules into dromyuq-rules.txt. For example, these rules use one host
anchor and one resource type per line.

~~~text
||example.test^$script
@@||static.example.test^$script
||ads.example.test^$image
~~~

The first rule blocks scripts from example.test and its subdomains. The second
allows scripts from static.example.test and its subdomains. The third blocks
images from ads.example.test and its subdomains. Replace the sample domains
with the domains you want to filter. Choose **Reload rules** after saving.

Copy individual rules in the form shown above. DromYuq accepts host anchors,
exceptions and a single script or image type. Unqualified rules apply only to
scripts and images. Dynamic rules, cosmetic filters such as `##`, scriptlets,
wildcards, combined options and domain-restricted filters are outside the
supported grammar. Unsupported options and invalid DromYuq patterns reject the
new ruleset. Slash-delimited uBlock Origin regular expressions use DromYuq's
literal path semantics if the manual parser accepts them. Copy host rules as shown
above to preserve their meaning. Lines beginning with ! are comments, including
pre-parsing directives such as `!#if` and `!#include`. Copy individual rules
instead of entire lists or conditional blocks.

[Static filter syntax in uBlock Origin](https://github.com/gorhill/uBlock/wiki/Static-filter-syntax)

## Importing a filter list

Save a UTF-8 filter list locally, then choose **Import list** in the status
dialog. For example, use the [official EasyList text file](https://easylist.to/easylist/easylist.txt).
The importer accepts lists up to 8 MiB and 250,000 physical lines.

Supported lines include domain-anchored rules and literal URL substrings
beginning with `/`, `?`, `&`, `-`, `.`, `_`, `=` or `://`. Substrings beginning
with an ASCII letter or digit must contain a slash. For example,
`-ad-sidebar.$image` applies to an image URL containing `-ad-sidebar.`,
and `=336x280,` matches that substring in a resource URL. A fragment such
as `://adsrv.` matches anywhere in an HTTP or HTTPS resource URL. Matching
uses the escaped URL, including its query string, and is ASCII
case-insensitive. Patterns enclosed in slashes are interpreted as regular
expressions during list import. A destination hostname may contain an underscore
after the first character of an interior label, as in
`||fb_servpub-a.akamaihd.net^`. Source-domain conditions use their existing hostname syntax.
After the HTTP query delimiter, balanced brackets with up to 64 ASCII letters,
digits, underscores or hyphens inside each pair are literal characters. For
example, `?r[]=value` can match brackets as written. Spell out `%5B` and `%5D`
in the pattern to match the encoded form.
A DNS scope can match subdomains. A bracketed numeric IPv6 address in a
host rule or a domain condition matches only that address. Use hexadecimal
groups or the double-colon abbreviation. Zone identifiers, embedded IPv4 and
IPvFuture syntax are reported as skipped.

A dot-led literal of at least six bytes can end in a separator marker.
For example, .n.2.1.js^ matches before a URL separator or at the end of the
URL. This syntax supports party and resource conditions.

Both forms can use the exception prefix `@@`, a party condition,
and the resource options `script`, `image`, `subdocument`, `stylesheet`,
`xmlhttprequest`, `media`, `font`, and `object`. The aliases `frame`, `css`,
`xhr`, and `object-subrequest` are also accepted. Both `xmlhttprequest` and
`xhr` cover XMLHttpRequest and Fetch. Object rules cover embedded `<object>`
and `<embed>` requests that Pale Moon classifies as objects. The aliases
`ping` and `beacon` cover HTTP anchor pings and `navigator.sendBeacon()`
requests. Ordinary Fetch requests keep their own type. Pale Moon's
`browser.send_pings` preference controls whether anchor pings are sent.
`websocket` matches WebSocket handshakes against their logical `ws://` or
`wss://` URL. A rule such as `$websocket,domain=example.test` matches
WebSocket handshakes initiated by that hostname scope.

Combine positive options to match any of those types. Prefix a type with
`~` to exclude it. A rule with only negative types applies to the remaining
types DromYuq filters. For example, `$script,image` matches either type,
and `$~script,~image` matches embedded documents, stylesheets, XHR/Fetch,
media, fonts, objects, pings, and WebSockets. An imported filter without type options matches
scripts, images, media, fonts, objects, pings, and WebSockets. Use each type once per rule. Aliases and negated forms count as
the same type.

For example, `&rb=&uuid=$third-party` matches a URL containing
`&rb=&uuid=` when a page loads it from another registrable domain.
The same URL loaded within the same site passes this filter. See
[uBlock Origin's third-party syntax](https://github.com/gorhill/uBlock/wiki/Static-filter-syntax#3p).

Use `first-party`, `1p`, `~third-party` or `~3p` for requests from the same
site. Use `third-party`, `3p`, `~first-party` or `~1p` for a different site.
An option for only one party requires a known loading page. The two
distinct option names can select both parties. Repeating a name using its
alias or negated form is ambiguous and the importer skips that line.
[uBlock Origin's first-party syntax](https://github.com/gorhill/uBlock/wiki/Static-filter-syntax#1p)

`strict1p` (`strict-first-party`) requires the request and its initiating page
to have the same hostname. `strict3p` (`strict-third-party`) requires different
hostnames. These options check exact hostnames independently of the ordinary
party condition. For example, `/promo.js$script,1p,strict3p` can match a script
from a sibling subdomain of the page's site. A single strict condition requires
a known initiating hostname. Both positive strict options together set no
strict restriction. The importer skips negated strict options.
[uBlock Origin's strict-party syntax](https://github.com/gorhill/uBlock/wiki/Static-filter-syntax#strict1p)

The filter `/promo.js$script,domain=example.test|~shop.example.test` applies
when the HTTP(S) page that initiated the request is on `example.test` or
one of its subdomains, excluding `shop.example.test` and its subdomains.
The request URL may point to a different host. Multiple positive domains are
alternatives, and any excluded domain takes precedence. A list containing
only excluded domains applies to other known source hosts. When the source
host is unavailable, the matcher skips rules with `domain=`. The same option
can scope an `@@` exception or be combined with `$third-party`.
Use either `from=` or its alias `domain=` once per filter. Both spellings
share the same limits and cancellation identity. An imported rule can also
use `to=` to restrict the request hostname. For example,
`/promo.js$script,from=example.test,to=ads.test|~safe.ads.test` needs both
the source and destination to match. A destination-only rule can match when
the initiator is unknown. Hostname suffixes match at DNS label boundaries and
IPv4 entries are exact. A bare `*` matches any valid escaped URL within an
explicit `from=`, `domain=` or `to=` scope. For example,
`*$script,to=ads.test` blocks scripts requested from `ads.test` and its
subdomains. The pattern uses the same network pattern and state limits as
other wildcards. Entity and regex destination entries are skipped.
One rule accepts up to 64 combined entries across source and destination. The
list accepts up to 448 distinct combinations; rules with the same combination
share one group. The skipped-rule report identifies lines outside these limits.
[uBlock Origin's source-domain syntax](https://github.com/gorhill/uBlock/wiki/Static-filter-syntax#domain)
[uBlock Origin's destination-domain syntax](https://github.com/gorhill/uBlock/wiki/Static-filter-syntax#to)

`denyallow=` exempts destination hostnames from a rule with `from=` or `domain=`.
For example, `*$script,from=example.test,denyallow=cdn.example.test` blocks
scripts requested by `example.test` except from `cdn.example.test` or its
subdomains. The entries are unnegated ASCII hostnames or exact IPv4 addresses.
With `to=`, the destination must satisfy that condition and also stay outside
the `denyallow=` set. Both options share the per-rule scope budget and remain
distinct for `$badfilter` matching.
[uBlock Origin's denyallow syntax](https://github.com/gorhill/uBlock/wiki/Static-filter-syntax#denyallow)

The filter `&subaffid=%$subdocument,third-party` matches a frame URL
containing `&subaffid=%` when the parent document belongs to a different
registrable domain. For example, an escaped query value like
`&subaffid=%25fixture` matches. The rule only applies to embedded documents.

The filter `-ad-manager/$~stylesheet` matches a URL such as
`https://example.test/test-ad-manager/banner.js`. It applies to the request
subresource types DromYuq filters apart from CSS, including scripts, images,
embedded documents, XHR and Fetch, audio or video (`$media`), and remote
fonts (`$font`). The tilde
excludes the indicated resource type. See the [Adblock Plus filter reference](https://adblockplus.org/filter-cheatsheet).

Supported EasyPrivacy patterns include an initial `=` with one wildcard and
a final `=` for first-party scripts, and a literal image pattern between two
`^` separators. For example, `^endpoint=track^$image` also matches an image URL
ending at `endpoint=track`. An unanchored hostname with at least three DNS
labels and `$image` matches that hostname and its subdomains. A matching
`$badfilter` may use the equivalent `||hostname^` form.

Positive source entity scopes such as `domain=shop.*` or `from=shop.*` match
the initiating hostname after removing its public suffix as determined by
Pale Moon. For example, `shop.*` matches `shop.org` and `sub.shop.co.uk`.
Ordinary positive source hostnames may appear in the same list. Either kind
of positive match admits the source, and a matching negative hostname vetoes
it. This subset supports hostname anchors and slash-leading literal URL paths,
including a single terminal `*` on a path. A typed catch-all rule such as
`*$frame,domain=shop.*,denyallow=safe.test` also exempts the specified destination
hostname and its subdomains. Negative entities and destination entities are
reported as skipped.

With `1p` and a positive source entity, `key=$script,1p,from=shop.*` matches
the literal fragment anywhere in the full escaped URL. A first-party frame
pattern can use one wildcard between two literals, as in
`@@player*.html$frame,1p,domain=shop.*`. The wildcard can span path separators,
and the suffix can occur before more URL characters. Exact exceptions and
`badfilter` use the same source scope and resource type.

An explicit `$popup` filter applies to the first HTTP(S) navigation from a
blank popup window or tab when Pale Moon identifies the page that opened it.
The browser must confirm the target has never loaded a non-blank page.
Development builds also match scoped `|about:$popup,domain=example.test`
and `|blob:$popup,domain=example.test` rules on verified new tabs or windows.
These targets have an opener hostname and an unknown destination party.
Verified JavaScript and data popup attempts accept anchored rules such as
`|javascript:*setTimeout$popup` and `|data:text$popup,domain=~example.test`.
The legacy EasyList filter `|dddata:text$popup` also matches a verified initial
popup. The prefix is case-insensitive, and a hostless `dddata:` target is
third-party to its opener. Static exceptions, priority, and badfilter apply.
Only this `dddata:` prefix is supported. Hostname and method modifiers on it
are reported as skipped.
Matching exceptions use the same opener and URL conditions. On the tested
Pale Moon configuration, attempted data windows otherwise stayed blank.
The opener supplies the source domain and party. An `@@` rule with `$popup`
can permit a matching destination. When a rule blocks the request, DromYuq
closes the newly opened context while it still shows the initial blank page.
Opener-less targets need separate browser attribution.

#### Blocking scoped popunders

Development builds support scoped third-party popunder rules such as
`*$popunder,3p,domain=downloads.example`. DromYuq evaluates the child site's
hostname as the source and the original tab's new URL as the destination.
A matching rule cancels the scripted GET and leaves both tabs in place.
A rule can use a literal URL fragment, and a matching `@@` exception allows
the navigation. Matching dynamic URL and hostname allows also take precedence.
Pale Moon must confirm one recently opened, committed child
from the current original document and a direct scripted navigation. Ordinary
link navigation, closed children, redirects and expired candidates are outside
this supported subset.

[uBlock Origin popunder syntax](https://github.com/gorhill/uBlock/wiki/Static-filter-syntax#popunder)

`://example.test^$frame,popup,1p` matches a known first-party frame or verified
popup. The literal searches the full escaped URL, including its query. The
caret matches after the hostname at a separator or the end of the URL. The
same form can select either type alone, and `badfilter` can cancel either type.

[Adblock Plus popup rule syntax](https://help.adblockplus.org/adblock-plus-help-center/how-to-write-filters)

### Filter list bundles

To import a list with relative `!#include` directives, choose a ZIP with
`index.txt` at its root. Each active include names a `.txt` member relative
to the file containing the directive. Inactive branches do not open members.
The import report identifies each entry by file and physical line.

The archive may contain up to 64 text files and expand to at most 8 MiB
or 250,000 lines. Imports allow up to eight levels of files and 256 active
include edges. Missing members, cycles and paths outside the archive reject
the candidate and preserve the previous import. The extension stores a copy
of a successful ZIP, so it can restore rules after the original is removed.

### Explicit document filters

Use `$document` or `$doc` to match a top-level HTTP(S) navigation.
An `@@` exception with the same option allows the matching page.
Source-domain conditions use the hostname of the destination document,
which is treated as first-party for this check.
DromYuq opens a block page in the affected tab with the destination and
the imported rule's line number. **Go back** leaves the block page.
**Proceed once** allows one GET for the exact destination in that tab.
A form submission is blocked without a replay option.

~~~text
||example.test/promo^$document
@@||example.test/promo/help^$document
~~~

A slash-led ordinary URL filter can exclude top-level navigation with
<code>~document</code> or <code>~doc</code>. Add <code>~subdocument</code>
to exclude embedded documents as well. For example, the following filter
applies to ordinary requests outside the excluded source hostname.

~~~text
/webtracking/*$~document,~subdocument,domain=~wwwapps.ups.com
~~~

This form covers ordinary HTTP request types and preserves source-domain
and exception checks. It is limited to slash-led literal and wildcard
patterns and ordinary resource options. When the regular source-scope budget
is full, a reserve can retain up to four simple path wildcards with
only excluded source hostnames.

[Document rules in uBlock Origin](https://github.com/gorhill/uBlock/wiki/Static-filter-syntax#document)

### HTTP methods

Add <code>method=</code> to a static network filter to match the request's
actual HTTP method. For example, <code>/collect$xhr,method=post</code> filters
POST requests to URLs containing <code>/collect</code>. Separate alternatives
with <code>|</code> and prefix exclusions with <code>~</code>. The recognized
names are <code>connect</code>, <code>delete</code>, <code>get</code>,
<code>head</code>, <code>options</code>, <code>patch</code>, <code>post</code>,
and <code>put</code>. Rules and requests can use their lowercase or uppercase
spellings. The importer skips a line if its method list contains an
unrecognized name. A filter with this option needs a recognized request
method. It can also use resource and hostname conditions.

[uBlock Origin HTTP method syntax](https://github.com/gorhill/uBlock/wiki/Static-filter-syntax#method)

### URL anchors and wildcards

A single vertical bar pins the start or end of the escaped URL.
`||example.test/promo^` starts at a hostname label boundary and then
matches the path. Use the actual port in the URL pattern when the port must
match literally. A caret matches a separator or the end of the URL.
Letters, digits, dot, underscore, hyphen and percent are part of tokens.
An asterisk matches zero or more URL characters. An unanchored pattern
beginning with a hyphen can use these operators without a slash. For example,
`-ad-slot^` matches `-ad-slot?x` but leaves `-ad-slot.png` available, and
`-promo*beacon.js$script` matches a script URL containing
`-promo/child/beacon.js`.

Domain-anchored URL patterns with a fixed suffix after the hostname use a
hostname index. These patterns can have one final `^` separator and a trailing
`|` URL anchor. A dotted literal such as `||example.test` starts at a hostname
label boundary and can match the start of a longer hostname, such as
`sub.example.test-other.net`, in a lowercase blocking rule without options.
With an option such as `$image`, uBlock Origin 1.77.4 treats the complete
hostname as it would `||example.test^$image`.
Fixed patterns and dotted hostname prefixes share a limit of 4,096 rules
and 256 KiB of pattern text per list. After regular admission, ordinary request
rules can also use separate reserves of 1,024 unscoped rules and 64 KiB, or 320
scoped rules and 32 KiB. Each reserve admits up to eight extra candidates per
hostname key, and scoped entries also count toward the normal scope limits.
Automata with a complete hostname key use a separate limit of 256 patterns
and 9,216 states. After regular admission, ordinary request rules can use
additional storage of 320 patterns and 16,384 states. At most 16 such patterns
and 768 states may apply across the destination's hostname suffixes and all
scopes. A hostname wildcard such as `||example.*/promo/` starts only at a
matching label boundary in the actual request hostname. The text before the
first wildcard can also be the start of the first label, as in
`||filemoon-*/js/baf.js`. From that boundary,
`*` can consume characters in the hostname, path or query. User information
before `@` is excluded from hostname anchoring. These patterns share a separate
list-wide limit of 48 automata and 1,280 states. A late index can add up to
32 rules and 1,024 states. Complete hostname labels use the reserve first.
Any remaining capacity is available to rules with a mandatory label prefix.
The form `||*ontent.example.*^` searches the full escaped URL for
`ontent.example.`. The leading wildcard removes the hostname anchor in the
uBlock Origin 1.77.4 reference. DromYuq supports this form when the text between
the wildcards is a dotted DNS name. Type filters, exceptions, and `badfilter`
apply as usual.

Unkeyed automata retain the 192-pattern and 4,096-state limits.
Wildcard patterns such as `://ads.*/creative^` search the full escaped URL,
including the query. They require a contiguous literal of at least six bytes
and have a separate list-wide limit of 64 automata and 2,048 states. The index
selects possible matches from the literal, then the automaton checks the full
pattern and its anchors. After existing allocations, ordinary request rules with
a required literal of at least ten bytes can use a further 64 patterns and 4,096
states, with up to four additional candidates per indexed prefix.
When the generic automaton budget fills, unscoped patterns with a contiguous
literal of at least six bytes can use a separate budget of 64 automata and
2,048 states. The indexed groups share the same URL scan. After those
allocations, up to 128 more ordinary rules can use the same index when they
contain a single literal body, optionally with edge wildcards and URL anchors.
These rules compare literal text directly and use no automaton states.
A further 16 rules may use a literal body and one terminal separator.
The separator matches one separator character or the end of the escaped URL.
With a trailing URL anchor, a matched separator must be the last character.
A short source-scoped image rule such as `.gif^$image,from=example.test`
checks the full escaped URL case-insensitively. It matches a separator or
the end of the URL after `.gif`, including inside a query value. The rule
requires an image request and a positive DNS source scope. A more specific
excluded source or a matching exception can still allow the request.
These rules use the remaining capacity of the four-rule late reserve shared
with negative-path rules, with a total of 16 source memberships.
Source-scoped media rules such as `*pre-roll$media,from=example.test` can also
use the remaining reserve after image rules. The bounded keyword matches
case-insensitively anywhere in the escaped URL, including query values. Both
the bare keyword and one leading wildcard are supported. The source scope
must include a positive DNS name.
A final allocation covers up to 40 unscoped image or default-type rules
with two literal fragments separated by one wildcard. At least one fragment
must be six bytes or longer. The fragments must appear in order without
overlapping. The second may be followed by a wildcard.
Extended URL patterns accept up to 256 pattern bytes per rule. The skip report
identifies rules that exceed the limits.

Literal patterns take 3–4,096 ASCII bytes each. The URL pattern index accepts
up to 256 KiB of literal pattern text per list, in source order. The matcher
checks literal patterns against escaped URLs up to 17,000 bytes. It can still
apply domain-anchored rules when the full escaped URL is unavailable.
Unimplemented options, regex constructs, cosmetic syntax, scriptlets and list directives are reported as skipped.
The importer evaluates nested `!#if`, `!#else` and `!#endif` directives in its Pale Moon desktop environment.
It enables `env_legacy` and `ext_ublock` for list compatibility and leaves other environment and capability
tokens disabled. Unknown tokens can leave both branches eligible, following the uBlock Origin 1.77.4
preparser. Malformed or excessively deep branches are skipped. Blank lines, comments and
known headers are ignored. The dialog shows the active rule count, skipped
count and a preview. **Save import report** writes skipped and cancelled line
numbers with reasons and short excerpts. Skipped exceptions can change which
requests are blocked compared with uBlock Origin.

### All resource types

Use `$all` to select ordinary requests and the explicit document, popup,
inline-script and inline-font contexts. An option such as `~script` excludes
that resource type from the group. Cosmetic exception contexts use their own
options.

### Inline scripts

An explicit `$inline-script` filter can disable inline scripts for a matching
HTTP(S) document, including a frame. Its source hostname is that of the document
being filtered. The applicable exception leaves inline scripts available under
the website's policies. The filter keeps external, blob and data scripts eligible
under the website's policies and the ordinary request rules.

### Inline fonts

A matching `$inline-font` rule blocks embedded font sources through the
document's policy. External font requests retain their usual rules. The
per-site `no-remote-fonts` switch also covers embedded font sources.

### Scriptlet arguments

Use commas to separate arguments. Enclose an argument in single quotes,
double quotes or backticks to keep commas and surrounding whitespace within
it. A backslash can escape a comma in an unquoted argument or the enclosing
quote in a quoted argument. For example, the timer patterns in
`+js(nostif, 'callback(left, right)', 8)` and
`+js(nostif, callback(left\, right), 8)` are equivalent.

Parentheses are allowed in arguments. Each action still checks its own
supported arguments. DromYuq accepts up to 4,096 characters between the
outer parentheses of a scriptlet rule.

A window-open, timer, listener, fetch or node-text predicate can also use a slash-delimited
expression. For example, `/^head$/i` matches a method named HEAD without
regard to case. The expression supports up to 16 literal alternatives, optional
start and end anchors, and the optional `i` flag. Its body can contain up to
128 characters. Quantifiers, groups, other regex constructs and flags are
reported as skipped.

### Constant scriptlets

Imported filters can define a new page global with a fixed value before scripts run in new
top-level HTTP(S) documents. For example, an imported filter can contain:

    example.test##+js(set-constant, exampleFlag, true)
    except.example.test#@#+js(set-constant, exampleFlag, true)

The `set` alias is also accepted. Use a simple property name or up to three
segments, such as `settings.player.exampleFlag`, and an explicit hostname or entity, such as
`example.*`. Entity matching uses the registrable domain, so the example also matches
`www.example.co.uk`. Prefix a scope with `~` to exclude it. Supported values
include `true`, `false`, `null`, `undefined`, the empty string, signed integers from −32,767 to 32,767,
and empty arrays or objects. Use `[]` or `emptyArr` for an array and `{}` or `emptyObj` for an object.
Omit the value to set an empty string. An exact exception preserves whether a value was supplied.
Each page receives its own empty container. Fixed callables use `noopFunc`,
`trueFunc`, `falseFunc` or `throwFunc`. When called they return `undefined`,
`true`, `false` or throw an empty string, respectively. A scoped `#@#+js()` exempts the site from all
supported scriptlets. Omit the hostname to exempt every site. A named exception without a hostname
cancels the same scriptlet and arguments at every site. A negative scope cancels matching rules
for that scriptlet and arguments at the specified site.
Each family can include up to 128 rules with at most 16 scopes each. Rules with 17
to 128 scopes draw from a separate quota of 16 rules per family and 4,096 scope
entries across all families. Included and excluded scopes both count toward the
limits. An oversized inclusion is skipped. When the importer cannot retain an
exception or exclusion, it also withholds the matching scriptlet and arguments.
A discarded all-scriptlet exception or exhausted exception tracking can withhold
a whole family. Existing page properties and properties inherited by the page are
left alone by simple-name rules.
Property paths support ordinary objects and existing writable, configurable data
properties with compatible types. The rule follows assignments to a watched
root or to an intermediate property that was initially unset. If an intermediate
object already exists when the rule reaches it, the rule applies to that object.
Replacing the watched root restores properties on the detached objects.
A terminal rule takes precedence when another rule uses the same
property as an intermediate segment. Proxy objects, inherited properties and
accessors are outside this scope. Root and intermediate assignments share a
budget of 64. New rules apply on the next navigation.

For a scoped site, `set` and `set-constant` can expose `false` through
`navigator.globalPrivacyControl` or `Navigator.prototype.globalPrivacyControl`.
Each target has its own exception. This affects the page's JavaScript
property. The browser's Global Privacy Control setting still determines
the HTTP `Sec-GPC` header. Reloading the rules restores the captured
native property on the current page.

The native handler subset supports `undefined` on
`HTMLScriptElement.prototype.onerror` and `HTMLImageElement.prototype.onerror`.
It also supports `noopFunc` on `HTMLScriptElement.prototype.onload` and
`HTMLScriptElement.prototype.onerror`. These scoped rules require unchanged
native descriptors captured before page scripts. They shadow assignments
on the selected derived prototype and leave inline event handlers and
`addEventListener` listeners available. A matching `undefined` rule takes
precedence over `noopFunc` for the same slot. Cleanup removes the shadow that
DromYuq installed. General prototype paths are outside this subset.

### Masking named advertising properties on the page prototype

Scoped `set-constant` rules can set `Object.prototype.adBlockerPop` or
`Object.prototype.adblockPlugin` to `undefined` on a verified top-level
page. DromYuq applies the rule when the native prototype has no existing
property of that name. Explicit own properties on page objects, native
prototypes in other realms and unrelated names keep their behavior.
Reloading rules removes the owned accessor, and an exact exception
prevents its installation.

The `Object.prototype.special` form accepts the `true` constant under the
same prototype checks. Boolean and nullish assignments leave the constant
active. The first incompatible assignment releases the mask and shares the
assigned value through the inherited property. Reloading preserves that value
as ordinary page data.

### Opening the direct link of a form button

The `multiup` scriptlet handles a primary user click on a button that is
directly inside a form and has a nonempty `link` attribute. It follows a valid
HTTP(S) destination in the same page without including credentials. Other
clicks keep their ordinary form behavior. An exact exception or removal of the
rule retires the listener.

### Aborting reads or writes to page properties

`abort-on-property-read` (`aopr`) can stop a page script when it reads a
simple property on `window`. `abort-on-property-write` (`aopw`) applies
on assignment. Each trapped operation throws a page `ReferenceError`. These
rules accept an explicit hostname or entity scope, and scriptlet exceptions
apply before installing a property trap.

DromYuq installs a trap on a new property or an existing writable configurable
data property. Inherited properties and accessors are outside
this scope. If multiple traps target the same available property, the first
applicable trap claims it. Replacing or removing the imported list restores the
previous definition while the installed descriptor is still in place.

A scoped read filter can address two or three segments, such as aopr with
pageState.adReady. Each ancestor must be an ordinary object from the same
page. The trap keeps writes to the final property and releases it after a
page-owned ancestor replacement or a rules reload. Functions and nested write
filters fall outside this scope.

`example.test##+js(aopr, console.clear)` can also trap reads of the captured
native `console.clear` method. Other console methods retain their native
behavior. Exact exceptions apply. DromYuq restores the original method after
the rules are replaced if the installed descriptor is still present.

### WebRTC rules on Pale Moon

The scoped, zero-argument scriptlet nowebrtc or nowebrtc.js is understood
on Pale Moon 35.1.0. The official build already omits both WebRTC peer
connection constructors. DromYuq accepts the policy without installing
a page wrapper. Builds that add WebRTC require their own qualification.

[Pale Moon 35.1.0 release notes](https://www.palemoon.org/releasenotes.shtml#v35.1.0)

### Filtering animation frame callbacks

A scoped rule such as `example.test##+js(norafif, ()=>e())` suppresses a
matching callback passed to `requestAnimationFrame`. The form also accepts
the supported finite regex syntax and a leading `!` to invert the match.
The browser still schedules a no-op and returns a native handle for
`cancelAnimationFrame`. Existing registrations keep their scheduled
behavior when rules are reloaded. Argument-free logging is unsupported.

### Preventing scripted window opens

`prevent-window-open` (aliases `nowoif`, `no-window-open-if` and `window.open-defuser`)
can return `null` before a new top-level HTTP(S) page's script calls `window.open()`.
Use no argument to match all calls, a case-sensitive substring such as `_blank` to match
the joined call arguments, or use a supported regular expression. A leading `!`
inverts the match.
Ordinary hostname and entity scopes and scriptlet exceptions apply.

An anchored expression can end in a single repeated ASCII alphanumeric
class, as in `!/^about:blank#[0-9a-z]+$/`. The class accepts ASCII
letters, digits, and the complete `0-9`, `a-z`, and `A-Z` ranges.
This form uses a literal prefix and takes no flags.

Predicate matching accepts up to 16 arguments and 4,096 characters per string.
For rules with a predicate, calls with object arguments use the browser's original
conversion and behavior. Timed decoys and debug forms are reported as skipped.
This family has a separate 128-line capacity.

### Preventing scripted timer callbacks

`prevent-setTimeout` (`nostif`) and `prevent-setInterval` (`nosiif`)
can suppress callbacks from supported scoped pages before page scripts run.
Use a case-sensitive substring of the function source or string callback,
with an optional leading `!` to invert the match. The delay condition
accepts an exact nonnegative number, a range such as `10-20`, either
open end, and optional negation. A rule with neither condition leaves timer
execution unchanged. The browser still assigns the timer ID and manages
cancellation. Callback or delay objects requiring custom conversion use the
original browser path. Additional arguments are reported as skipped.
Timer rules have a separate 128-line capacity.

An unflagged callback expression can use fixed literals and `[a-z]` classes.
A single class can repeat with `+` after a fixed delimiter outside that
class. For example, `/\{[a-z]+\(\)\}/` matches a block containing a
single lowercase function call. This restricted form also accepts literal
braces in a fixed callback pattern.

### Adjusting scripted timer delays

`adjust-setTimeout` (`nano-stb`) and `adjust-setInterval` (`nano-sib`)
multiply a matching numeric timer delay. The callback condition accepts a
literal substring or a finite regular expression. Omit it to match supported
callbacks of any source. The delay uses milliseconds, defaults to 1,000,
and can be `*` to match any numeric delay. The multiplier defaults to
0.05 and is clamped to 0.001–50. The timer's callback, additional arguments,
ID, and cancellation stay on the native path.

When several matching adjustments target the same timer method, DromYuq
applies them from the last imported matching rule to the first. Timer
prevention evaluates the resulting delay. Host and entity scopes and
matching scriptlet exceptions apply.

### Preventing event listener registration

`prevent-addEventListener` (`aeld`, `addEventListener-defuser`)
can suppress registration of a function listener by exact event type and a
case-sensitive substring of its source. Either field can also use a supported
regular expression. Function-source expressions can also contain `[a-z]`
as a fixed single-character class in each alternative. Omit either argument
to match any value in that field.
A rule with neither argument leaves registration unchanged. Host and entity
scopes and scriptlet exceptions apply. Listeners provided as objects use the
browser's regular registration path.

Append `protect, 1` to keep the listener filter installed when page code
assigns to the native method or inherits it on an event target. This works on
top-level HTTP(S) documents where DromYuq verified the native
`EventTarget.prototype.addEventListener` before content ran. It composes with
the current-script abort for that method. Protection ends when rules are reloaded,
replacement of the verified descriptor, or navigation. The browser controls
whether references retained from a previous document remain callable. Pale Moon
35.1.0 denies access to the exported listener references retained by another
window after that navigation.
Element selectors and other protection options are reported as skipped.

### Removing matching text while a page loads

`remove-node-text` (`rmnt`) can clear a script or style element that contains
a case-sensitive literal substring. On supported top-level HTTP(S) documents,
the filter can also stop matching inline scripts inserted by the HTML parser.
Dynamically inserted inline scripts can execute before their text is cleared.
Hostname and entity scopes and scriptlet exceptions apply.

The trusted `rpnt` rule can also replace fixed boolean declarations in
inline script text. The narrow regular expression lists ASCII declaration
names, and the replacement keeps the captured name with value `false`.

~~~text
example.test##+js(rpnt, script, /const (showAds|allowAdLink) = true;/g, const $1 = false;)
~~~

The rule edits every matching declaration within the existing per-node
work and size limits. Exact exceptions, list trust and page CSP keep their
usual checks.

Supported element names are <code>script</code>, <code>style</code> and
<code>noscript</code>. Use <code>\#text</code> to clear an ordinary HTML
text node. Text inside script, style and noscript elements uses the
corresponding element rule. A predicate can be a
nonempty literal or a supported finite regex. The named `includes`
predicate replaces the positional predicate. A matching `excludes`
predicate keeps the element's text. Repeated names use their last
value. The exact all-text predicate `/^/gms` requires a supported
nonempty exclusion. Other named options are skipped.

For script removal, an unflagged pattern can contain up to 32 fixed
literal alternatives and 512 characters. The expanded matcher has a
separate per-document budget based on text length and alternative count.

Observation ends when the document leaves its loading state. Matching
scans at most 64 Ki UTF-16 code units per node and 4 Mi code units per
document, with a bound on inspected nodes and children.

### Scoping scriptlets to a frame ancestor

A trusted or ordinary list can use a hostname followed by `>>` to match
a descendant frame. Pale Moon checks the document and each ancestor
against its native HTTP(S) principal. The supported chain contains at
most 12 ancestors.

~~~text
publisher.test>>##+js(nowoif)
publisher.test>>##+js(rpnt, script, oldCue, inactiveCue)
~~~

This form supports unqualified `nowoif` and trusted literal inline-script
replacement. A matching exception on the child also applies. Pale Moon
applies the child document's CSP to inline scripts.

### Replacing text in trusted inline scripts

In a SHA-256–trusted list, use <code>trusted-replace-node-text</code>,
<code>trusted-rpnt</code>, <code>replace-node-text</code> or <code>rpnt</code>
with the element name <code>script</code>. A hostname rule applies to
parser-started inline scripts in the loading top-level HTTP(S) document.
The ancestor form selects those scripts in a matching child document.
A matching exception can use any of the four aliases.

~~~text
example.test##+js(trusted-rpnt, script, notice-old, notice-new, sedCount, 1)
example.test##+js(rpnt, script, /adSource.*\,/)
example.test##+js(rpnt, script, /var adKey = '[a-zA-Z]{15}'/, var adKey = 'header')
~~~

A nonempty literal replaces all its occurrences, up to 128 per script.
A supported finite regular expression replaces its first match. The
replacement is literal text, and omitting it removes the match. The comma form
starts at the first matching ASCII identifier on a qualifying line
and deletes through that line's last comma. It accepts an empty replacement.
For quoted script values, `[a-zA-Z]{N}` matches an exact run of 1 to 32 ASCII
letters inside single quotes with literal text around it.

The bounded delay form uses two `[\s\S]*?` gaps between fixed literals,
followed by whitespace and `\d{N}` with `N` from 1 to 8. It preserves the
two literal contexts with `$1 0$2` and replaces the whitespace and digits
at the first qualifying position. The new value can have 1 to 4 digits.

The optional <code>includes</code> and <code>excludes</code> predicates restrict
the script body. <code>condition</code> supplies the inclusion predicate when
<code>includes</code> has no value. Use <code>sedCount</code> from 1 to 128
to limit how many scripts a rule changes. The default is 128.

The observer applies bounded work while the page loads and checks that the
trusted digest still matches before writing. Scripts covered by hash-based
inline CSP keep their original text. The browser continues to enforce
nonce-based CSP, and dynamic or external scripts follow their normal path.

[uBlock Origin's node text replacement syntax](https://github.com/gorhill/uBlock/wiki/Resources-Library#trusted-replace-node-textjs-)

### Replacing arguments to trusted DOM selectors

A SHA-256–trusted list can replace the first string argument of
<code>document.querySelector</code>, <code>document.getElementById</code>,
<code>Document.prototype.getElementById</code> or
<code>document.getElementsByClassName</code> in the matching document.
Specify argument index <code>0</code> and a JSON string after
<code>json:</code>. An optional <code>condition</code> accepts a substring,
a finite regex, or an exact-length ASCII-letter pattern such as
<code>/^[a-zA-Z]{12}$/</code>.

~~~text
example.test##+js(trusted-replace-argument, document.querySelector, 0, json:"main", condition, .promotion)
~~~

The rule applies to primitive string arguments of the matching document.
The browser handles other argument types and receivers through the
original DOM method. A later rule sees the call first when several
rules wrap the same method.

[uBlock Origin's argument replacement syntax](https://github.com/gorhill/uBlock/wiki/Resources-Library#trusted-replace-argumentjs-)

### Replacing an input to a trusted numeric parser

A SHA-256–trusted list can replace argument zero of the top-level document's
verified native `parseInt`, `parseFloat` or `Number`. The replacement is a
JSON string containing an optional minus sign and up to 24 decimal digits.
The required condition has the form of an anchored ASCII digit prefix and
an exact count of following digits, with an optional alternative for `null`.

~~~text
example.test##+js(trusted-replace-argument, parseInt, 0, json:"1800000000000", condition, /^(179\d{10}|null)$/)
~~~

The filter checks primitive strings, numbers and `null`. The browser
handles other values and additional arguments through the original
function. `Number` also uses native construction with the original
`new.target`. Exact exceptions, trust revocation, rule reload and
replacement of the verified binding end the corresponding rewrite.

### Replacing the search argument of a native string method

A SHA-256–trusted rule can replace the first primitive string argument to
`String.prototype.startsWith` or `String.prototype.indexOf` in a top-level
document with verified native bindings. Use position `0`, an empty
replacement or a printable ASCII JSON string after `json:`, followed by
`condition` and a nonempty substring or finite regular expression.

~~~text
example.test##+js(trusted-replace-argument, String.prototype.indexOf, 0, json:"none", condition, VAST)
~~~

The native method still handles its receiver, subsequent arguments and
search values requiring conversion. Exact exceptions and list trust use
the same lifecycle as the numeric argument rules.

### Editing decoded text returned by native atob

`trusted-replace-outbound-text` can replace a leading HTTPS URL in the
string returned by verified native `atob` on a scoped top-level document.
The SHA-256–trusted rule uses an anchored literal host, escaped dots, and
a trailing `.+`. The replacement is printable ASCII literal text.

~~~text
example.test##+js(trusted-replace-outbound-text, atob, /^https:\/\/asset\.example\.test.+/, 'filtered')
~~~

The native decoder runs first with the original receiver and input. Its
input conversion and errors remain intact. DromYuq only considers decoded
results up to 4,096 code units. An exact exception, loss of trust, rule
reload or replacement of the native binding stops the edit.

For a verified `TextDecoder.prototype.decode` the same scriptlet also
accepts a nonempty printable ASCII substring and a literal replacement.
It changes only the first match in each returned chunk. The browser
retains control of streaming input, partial characters and decoding errors.

~~~text
example.test##+js(trusted-replace-outbound-text, TextDecoder.prototype.decode, ad-placeholder, filtered)
~~~

For removal, the decoder variant also accepts two literal delimiters
separated by a single `.+?` in slash notation. This removes the first
nonempty delimited span on one line. The 4,096-code-unit limit applies
to each returned chunk, and exact exceptions and list trust still apply.

Two fixed anchored forms from uAssets also remove matching shared HTML or
body chunks that contain their respective ad markers. The body form preserves
everything after the matching template and newline. Other input stays on the
ordinary decoding path.

### Renaming a key in a trusted JSON argument

Use `trusted-replace-argument` on argument `0` of the page's native
`JSON.parse`. A SHA-256–trusted rule can change the first exact spelling
of a quoted key followed immediately by a colon.

~~~text
example.test##+js(trusted-replace-argument, JSON.parse, 0, repl:/"adCue":/"inactiveCue":/, condition, adCue)
~~~

Keys use ASCII letters, digits and underscores, with a letter or
underscore first. The condition names the original key. The resulting
string and the original reviver go to the native parser. Arguments that
require coercion follow the native path. Later rules
see the argument first. An exact exception or trust revocation stops
the corresponding replacement.

### Creating inert elements from a trusted list

`trusted-create-html` can append one empty element to the first matching
parent in a top-level HTTP(S) document. A trusted list can use forms such as
`example.test##+js(trusted-create-html, head, <div id="placeholder"></div>)`
or `example.test##+js(trusted-create-html, #slot > div, <iframe></iframe>)`.
The iframe has no source attribute. The div accepts only an identifier.
Parent selectors can use simple tags, IDs, classes, and `data-` attribute
presence joined by child combinators. A late parent can be discovered within
20 seconds and the bounded lookup budget. Exact exceptions and revoking list
trust prevent future insertion. Markup with content, resource URLs, or event
handlers is reported as unsupported.

### Preventing trusted matching programmatic link clicks

An explicitly trusted list can suppress a script call to `HTMLElement.click()`
on a connected link in the scoped document. Supply an exact `[href^="…"]`
selector with a literal HTTPS hostname and an optional path prefix.

    example.test##+js(trusted-override-element-method, HTMLElement.prototype.click, [href^="https://ads.example.net/"])

The prefix applies to the link's raw `href` attribute. Including the slash after
the hostname keeps that example scoped to the named host. User interaction,
unmatched links, and links owned by another document retain normal behavior.
An exact scriptlet exception or revoking list trust restores native calls.

### Preventing matching fetch calls

`prevent-fetch` (`no-fetch-if`) can match literal URL substrings and explicit
`method:` values in page fetch calls. Either field can also use a supported regular expression.
A leading `!` negates the predicate. In a fetch URL regular expression, `.`
matches one character within a fixed-length alternative. Use `mode:no-cors`
to match an explicit own `mode` field in a plain options object.
Supported options are a string URL and an optional plain options object with an
explicit method or the supported mode. A match resolves to a browser Response
with status 200 and an empty body by default. A `length:10001` argument supplies
generated ASCII text of that length and its `Content-Length`, including for a
matched `method:HEAD` rule. Numeric ranges and bounds follow the same rules as
XHR response lengths. Exact exceptions and conflicting lengths use the original
fetch. An overlapping empty-response rule keeps its existing behavior.
The pinned form `no-fetch-if, adsbygoogle, war:googlesyndication_adsbygoogle.js`
also supplies an empty response, matching uBlock Origin 1.77.4. Other resource
directives are outside this supported form.

For a default empty response, leave the body and response type blank and use
`throttle` to delay resolution by 1 to 1,000 milliseconds.
`example.test##+js(no-fetch-if, ad-probe, , , throttle, 40)` applies a 40 ms delay.
Previously supported immediate or explicit-body rules keep their precedence.
An exact exception or two conflicting delays leave the request to native Fetch.

An explicitly trusted list can use `trusted-prevent-fetch` to return a
nonempty printable ASCII literal, for example
`example.test##+js(trusted-prevent-fetch, ad-probe, inert response)`.
The browser Response exposes the literal body and its `Content-Length`.
An exact exception or revoked trust restores the original request. Rules
with different explicit bodies use the native route, and an existing empty
response keeps its priority.

Request objects and complex options use the browser's native fetch. The import
report lists unsupported rule forms, including other response overrides and
property conditions with additional colons.

### Setting and removing site storage items

`set-local-storage-item` and `set-session-storage-item` can set a literal key
in the matching top-level HTTP(S) page's local or session storage. They accept
the untrusted storage values defined by uBlock Origin 1.77.4, including common
Boolean and consent text, integers from −32,767 to 32,767, empty strings,
`emptyArr` and `emptyObj`. Omit the value to write an empty string.
An exact `$remove$` value removes that literal key. Hostname, entity and
scriptlet exceptions apply.

Keys support up to 256 UTF-16 code units, and values support up to 128.
The action runs when an eligible document opens. Local storage changes persist
under the browser's usual origin rules and exception rules prevent future
writes. Regex deletion and automatic reload are reported as skipped.
The trusted-list rules below accept a wider range of literal values.

### Setting site cookies

The set-cookie scriptlet sets a scoped cookie to a signed decimal integer in
the range −32,767 to 32,767. The name is a literal ASCII cookie name. Omit
the path or use slash to apply the cookie at the site root.

    example.test##+js(set-cookie, preference, 1)
    example.test##+js(set-cookie-reload, consent, 1)

The reload alias is equivalent to passing an empty path followed by
reload, 1 to set-cookie. DromYuq requests a reload after Pale Moon confirms
the new value. The same browser tab, origin, name and path can trigger
one reload while the add-on stays loaded. Scope exceptions apply to both
spellings. The browser's cookie policy controls whether the write succeeds.

With a digest-trusted list, `trusted-set-cookie-reload` also accepts a bounded
nonempty literal made of ASCII letters, digits, periods, commas, hyphens, and
underscores. Quote a value containing commas.

    example.test##+js(trusted-set-cookie-reload, display, '180,,4,,a')

On HTTPS, a new cookie uses `Secure; Path=/` and the current host. An equal
visible value keeps the site's existing attributes and skips the reload.
An exact scriptlet exception suppresses the assignment, and Pale Moon retains
its normal cookie rules, including protection of `HttpOnly` cookies.

[uBlock Origin 1.77.4 cookie scriptlets](https://github.com/gorhill/uBlock/blob/1.77.4/src/js/resources/cookie.js)

### Removing site cookies

DromYuq supports the two names remove-cookie and cookie-remover for the same
site-scoped action. Provide a nonempty literal of up to 128 ASCII cookie-name
characters. The match is a case-sensitive substring of a script-readable
cookie's name. Hostname, entity and scriptlet exceptions apply.

For example, the following rule removes script-readable cookies with
dns_cookie in their name on example.test.

    example.test##+js(remove-cookie, dns_cookie)

DromYuq checks the cookie names when the eligible top-level HTTP(S) document
opens and on its first browser beforeunload event. It expires matching cookies
with the default path or slash path, using host-only and exact hostname
variants subject to the browser's cookie policy. Parent-domain overrides,
regular expressions and additional event options are outside this subset.
A pass processes up to 16 Ki UTF-16 code units, 128 cookie entries and 32
distinct matching names. A list exceeding the pass budget is left untouched.

### Trusted filter lists

Imported files are untrusted by default. To enable supported trusted actions
for one exact input, create the string preference
`extensions.dromyuq.trustedListSHA256` in Pale Moon's `about:config` and
enter the 64-character SHA-256 of that file. For a ZIP bundle, use the SHA-256
of the whole archive. Then import the file or choose **Reload rules** to
apply the new setting to the saved list. DromYuq shows whether the hash
matched in the status window. Any byte change requires a
matching new digest. Clearing the preference revokes trust for actions in
new documents, including while the previous list remains loaded.

A trusted list can define a JSON object at a three-part page property with
`trusted-set-constant` or `trusted-set`. For example,
`example.test##+js(trusted-set-constant, Settings.player.ads, 'json:{"enabled":false}')`.
DromYuq applies it to writable own data slots on page-owned objects. The JSON
can contain up to 256 values through depth eight and excludes prototype-related
keys. An exact exception prevents the override. Revoking trust restores ordinary
property reads in the active document.

`trusted-set-local-storage-item` and `trusted-set-session-storage-item`
accept value templates up to 128 UTF-16 code units within the storage
scope above. The template can contain one or more <code>$now$</code>
(Unix time in milliseconds), <code>$currentDate$</code> (the browser's
local date and time string) or <code>$currentISODate$</code> (UTC ISO 8601).
Every marker in an assignment uses the same clock reading. The expanded
value is limited to 4,096 UTF-16 code units.

Supported scriptlets also accept the quoted compatibility form
`example.test#%#//scriptlet('trusted-set-local-storage-item', 'key', 'value')`.
Each argument must be quoted. Its exact exception can use
`#@%#//scriptlet(...)` or the equivalent `#@#+js(...)` form.
The same supported names, scope rules, argument limits and source trust apply.

[uBlock Origin's trusted storage syntax](https://github.com/gorhill/uBlock/wiki/Resources-Library#trusted-set-local-storage-itemjs-)

[uBlock Origin's trusted source settings](https://github.com/gorhill/uBlock/wiki/Advanced-settings#trustedlistprefixes)

### Removing selected attributes

`remove-attr` (also `ra`) removes supported passive HTML attributes once.
Separate names with vertical bars, and optionally provide a CSS selector.
Use any passive attribute accepted for setting, the style attribute,
or an inline `onerror` attribute. Script listeners registered with
`addEventListener` remain active after removing the attribute.
The default action runs when the rule is installed in an eligible document.
Use complete or idle to run once after loading. The stay option removes
the selected attributes when matching elements are added or when page changes
make the selector apply again. Hostname or entity scope, matching exceptions
and the existing per-document work budget apply.

Use `asap, quitAfter, 1` after the selector to start immediately and observe
changes for one second after the rule starts watching. This explicit form
accepts 1 to 1,000 seconds and includes the timing arguments in exact exceptions.
Attributes removed before expiry stay removed until the page restores them.

### Removing selected classes

`remove-class` (also `rc`) removes up to eight named CSS classes per rule.
Separate names with vertical bars and optionally provide a CSS selector.
The initial pass normally runs while the page is loading. Use `complete`
to start after loading. The filter observes matching element insertions,
removals and class changes. It stops after a scan of the complete document
unless `stay` is set. Hostname or entity scope, matching exceptions and
the shared document visit budget apply.

### Setting selected attributes

`set-attr` sets an attribute on matching HTML elements in the specified
hostname or entity scope. The selector uses CSS syntax. Supported values
include an empty string, `true`, `false`, and decimal integers from
0 to 32,767. Omit the value to set an empty string. Matching exceptions
apply to the same selector, attribute and value.

DromYuq applies the rule when the document finishes loading and after later
insertions. Accepted attributes are `class`, `id`, `title`, `hidden`,
`disabled`, `checked`, `selected`, `readonly`, `required`, `multiple`,
`open`, `tabindex`, `role`, and names with an `aria-` or `data-`
prefix. Copied values and optional timing arguments are reported as skipped.
Replacing or removing the imported list stops the old rule's observation.
Attribute values already assigned
to the document remain in place.

`trusted-set-attr` also accepts literal values such as
`example.test##+js(trusted-set-attr, body, data-ready, yes)` when the imported
list's SHA-256 is trusted. The passive attribute allowlist still applies.
Literal values are limited to 1,024 UTF-16 code units. Control characters
and bracketed copy-from-attribute values are outside this subset. Revoking
trust stops further trusted writes in existing documents. Values already
written remain in the page.

### Preventing selected innerHTML assignments

`prevent-innerHTML` can ignore matching string assignments to the native
`innerHTML` property of HTML elements in the current top-level document.

~~~text
example.test##+js(prevent-innerHTML, *, /-logo\.svg/i)
~~~

This subset uses the `*` selector with a nonempty literal or a supported
finite regular expression. It applies to elements owned by the current
document, including detached elements. Browser conversion of non-string
values and native accessors retain their ordinary behavior. Exact scriptlet
exceptions and removal of the imported rule stop filtering.

### Aborting selected inline script accesses

`abort-current-script` (also `acs`, `acis`, and `abort-current-inline-script`)
can abort reads and writes made by an inline HTML script whose text matches
a literal or supported finite regular expression. It accepts a simple
global property or one of `document.createElement`, `document.getElementsByTagName`,
`document.addEventListener`, and `document.write`. An ordinary access continues
with the actual value. Hostname or entity scope and exact scriptlet exceptions
apply.

The filter observes the current script in the top-level document. A text match
inspects at most 16 Ki UTF-16 code units per inline script and shares a bounded
inspection budget per document.
Unflagged patterns can also use literal alternatives with a single `.+?`
between two literals in a branch. The gap matches at least one character
within the same line.

For the listed document methods, omit the text argument to match any active
HTML script in the owning document, including an external script. An empty text
argument behaves the same. The filter leaves callbacks without a current
script and accesses in other documents alone. URL-context arguments are skipped.

Unflagged branches can also use one `\s+` between alphanumeric or underscore
literals. This form matches ECMAScript whitespace, including line breaks.

`Date.now` and `Object.defineProperty` require a text pattern. The filter
captures each native binding before page scripts and verifies it before
installation. Calls from scripts that do not match and callbacks without a
current script keep the current method. Reloading the rules restores the
captured descriptor when the filter still owns it.

A text pattern can also trap the native `EventTarget.prototype.addEventListener`
under its original prototype. It composes with `prevent-addEventListener` and
retains native registration for scripts and receivers outside the rule.

Use `example.test##+js(acs, onload)` to trap the verified native
`window.onload` accessor during inline or external script execution in a
matching top-level document. A rule can instead supply a supported
script-text predicate. The original browser getter and setter retain the
handler, native receiver checks and event delivery when the current
script does not match. Rule reload or replacement of the accessor
retires the trap.

### Aborting property access by call stack

<code>abort-on-stack-trace</code> (alias <code>aost</code>) can stop reads or
writes of the <code>Promise</code> and <code>ResizeObserver</code> page globals
and the native static methods <code>Math.floor</code> and <code>Promise.all</code>.
The <code>admiral</code> page global is also eligible when it is absent at
document start. A value assigned from an unrelated stack remains available
after the rules are reloaded.
The second argument is a nonempty literal of up to 128 characters. For example,
<code>example.test##+js(aost, Promise, checkBait)</code> stops access from a
content stack that includes <code>checkBait</code>.

The filter uses Pale Moon's content stack. It covers top-level HTTP and HTTPS
documents where the original browser descriptors were captured before page
scripts. If the page changes the captured error constructor or stack getter,
the filter leaves the access alone. The importer skips unsupported regular
expressions, negated needles, additional arguments, other targets, and
competing traps on the same property or on a static method's owning global. Static method reads
preserve the native function when the stack does not match. With an alternate
receiver, `Reflect.set` can report success for a declined assignment.
For `decodeURI`, the fixed pattern `/(?=^(?!.*\.js))/` checks that the
content stack contains no `.js` reference after mapping the document
URL to the inline-script marker, ignoring fragments for this comparison.
Named JavaScript files remain visible to the check.
On a site with both a `decodeURI` current-script rule and this stack rule,
either matching condition can abort access to the same property.
For `HTMLElement.prototype.insertBefore`, the fixed pattern
`/[A-Z] .+chunks\/\d{4}\./` checks normalized content stack frames
for the pinned EasyPrivacy chunk-script shape. The filter uses the native
method inherited from `Node.prototype` and applies to HTML elements in the
matching document. It preserves the native method for other calls and
removes its own property when reloaded without a matching rule.
Literal stack matches also cover `document.createElement`, `Element.prototype.remove`,
and `HTMLElement.prototype.remove`. Document creation uses its captured
inherited method on the owning document and composes with an inline rule for
that method. The HTMLElement form applies only through the native HTML
prototype chain. The Element form applies to both HTML and SVG elements.
Reloading the rules restores the captured bindings and keeps ordinary page
assignments.

Separate positive host scopes can admit both a global and a static method
rule. Where both apply and the global is already trapped, its rule takes
precedence over the static method rule.
uBlock Origin's special inline, injected and stack-depth markers and line
normalization are outside this subset.

[uBlock Origin abort-on-stack-trace](https://github.com/gorhill/uBlock/wiki/Resources-Library#abort-on-stack-tracejs-)

### Preventing selected XMLHttpRequests

`prevent-xhr` (also `no-xhr-if`) can prevent an asynchronous text XHR on
an eligible top-level page. Use a URL condition, a `method:` condition, or
both in one argument. Conditions match the strings passed to `open()`.
They accept literal text and the finite regular-expression subset described
above. Hostname and entity scopes and matching scriptlet exceptions apply.

A matching standard request completes with status 200 without contacting the
server. It returns empty text by default. Add `length:10` as the next argument
for generated inert ASCII text of exactly ten characters. A range such as
`length:1000-1010` can return 1,000 to 1,009 characters. Both bounds are limited
to 16,384. An exception matches the same written length argument. If more than
one rule applies, an existing empty response takes precedence. Conflicting
explicit lengths leave the request on its native path.

An explicitly trusted list can use `trusted-prevent-xhr` with a nonempty
printable ASCII literal body, for example
`example.test##+js(trusted-prevent-xhr, ad-probe, thistextshouldbethere)`.
The response contains exactly those characters. An exact exception can cancel
the action. Trust must still be active when the request opens and sends.
An existing empty response has priority, and conflicting explicit bodies use
the original request. Other trusted response directives are reported as skipped.

Synthetic DOM events are untrusted and run in timer tasks. Ordering relative
to page microtasks can differ from uBlock Origin. The response preserves the
original URL string. This subset covers asynchronous text requests without a
body, explicit credentials, or timeout. Synthetic headers and abort events
remain outside the supported subset.

### Pruning parsed JSON fields

`json-prune` removes named fields from the result of `JSON.parse()` on
matching top-level pages. Separate literal dotted paths with spaces. An
optional second argument names the paths that must all exist before any
field is removed. An own property with a value of `null` or `false`
still exists for this check. Each list may contain up to 16 paths with up to
eight segments per path. The filter examines string inputs up to one million
UTF-16 code units.

An intermediate `*` visits own enumerable keys of objects and arrays. For
example, `messages.*.ads` removes the `ads` field of each matching message.
A terminal `*` in a removal path deletes the selected object's eligible
keys. On an array, it leaves holes and preserves the length. A terminal
`*` in a required path matches an own key literally named `*`. Wildcard
rules accept up to 256 Ki UTF-16 code units and collect up to 256 unique
deletions before applying the rule. A rule that exceeds its work budget
leaves the result as it found it.

Special array selectors, prototype names, stack conditions and additional
options are outside this subset. Calls that supply a reviver keep their
ordinary browser path. Scope and scriptlet exceptions apply.

### Pruning JSON responses

`json-prune-fetch-response` and `json-prune-xhr-response` remove
own fields from eligible Fetch and XHR responses, respectively.

~~~text
example.test##+js(json-prune-fetch-response, data.ads, , propsToMatch, /api/config)
~~~

Separate dotted paths with spaces. A standalone `*` matches own enumerable
fields at that level, so `*.*` removes the fields inside each top-level object
or array. Removed array entries serialize as `null`. The optional second argument lists
paths that must all exist before any field is removed. Its terminal `*` matches
an own key literally named `*`. An empty second
argument leaves that check disabled. `propsToMatch` accepts a literal
substring of the resolved request URL. Use a matching scriptlet exception
to cancel the rule for an eligible document.

This subset applies to direct same-origin GET responses loaded by the current
top-level document. It accepts fresh status 200 `application/json` responses
with UTF-8, identity encoding, `Cache-Control: no-store`, and an explicit
`Content-Length` up to 16 KiB. Integrity and cache validators, frames, and
unknown owners leave the response intact. The original and current request
URLs must agree. The browser keeps its native status, URL, and headers.
DromYuq buffers the body until the response ends, which can affect progress
timing. It pads shortened JSON with whitespace to preserve the original
length. Invalid JSON, larger output, unsupported options, and work budget
overflows leave the original bytes intact.

### Pruning selected entries from a JSON response

`json-edit-fetch-response` and `json-edit-xhr-response` can remove children
whose own property equals a JSON scalar.

~~~text
example.test##+js(json-edit-xhr-response, .result.timeline.*[?.type=="ad"], propsToMatch, /api/timeline)
~~~

Use a direct dotted path followed by a wildcard and one predicate. Use
`==` for strict scalar equality, `*=` for a substring, `^=` for a prefix,
or `$=` for a suffix. These text operators compare the field converted
to a string with a quoted string literal, using case-sensitive matching.
Matching array entries are removed and the remaining entries
keep their order. Matching object keys are removed. If a selected child
is an array, the predicate tests its immediate entries. The response,
URL substring, and exception rules follow the same limits as JSON
response pruning. Rules run in list order with JSON normalization after
each rule that changes the response.

### Editing trusted JSON responses

A SHA-256-trusted list can set a JSON scalar in an existing field of an
eligible response. Use `trusted-json-edit-fetch-response` for Fetch or
`trusted-json-edit-xhr-response` for XHR.

~~~text
example.test##+js(trusted-json-edit-fetch-response, .features.showAds=false, propsToMatch, /api/config)
example.test##+js(trusted-json-edit-xhr-response, ..features.showAds=false, propsToMatch, /api/config)
~~~

Start a dotted path with `.` to select from the root, or with `..` or
`$..` to try the path at the root and each descendant. The matched field
must already exist. Values can be JSON Booleans, finite numbers, strings,
or null. The response and optional URL substring use
the same limits as JSON pruning. Trust is checked when the response is
transformed. Ordinary pruning rules continue to apply after trust is revoked.
A response retains its original bytes if trust is lost after a trusted change
is prepared, or if the transformed JSON exceeds the original byte length.

`trusted-replace-fetch-response` (`trusted-rpfr`) also supports a literal
insertion at the beginning of an existing property array. The source may
spell the literal JSON property and opening bracket as a regex-escaped fixed
string. The replacement repeats that prefix, followed by a comma-separated
list of JSON strings and a trailing comma. Escape commas for the scriptlet
argument parser. The optional URL predicate follows the insertion.

This form applies to bounded UTF-8 JSON returned by a same-origin,
uncompressed GET Fetch response with `Cache-Control: no-store` and a known
`Content-Length`. It preserves that byte length using insignificant JSON
whitespace and keeps existing numeric spellings. If the insertion does not
fit, the response stays unchanged. XHR is outside this form's scope.

### Removing JSON descendants

`json-edit` can delete children of a dotted path anywhere in a native
`JSON.parse` result. The selector compares an own field with a JSON scalar
using strict equality.

~~~text
example.test##+js(json-edit, ..props.children.*[?.key=="admiral-script"])
~~~

A matching array element is removed and later elements move down. The
surviving objects and the original result keep their identities. The filter
applies to scoped top-level documents where DromYuq captured the original
parser before page scripts ran. Revivers and inputs outside the traversal
limits keep their native behavior.

`..playGateQueue` removes every matching own property, including at the
root and inside array elements. `.bannerConfig..advertise.*` limits the
search to `bannerConfig` and clears the immediate children of matching
`advertise` containers. The containers remain as empty objects or arrays.
These forms accept a single descendant step, up to eight literal property
names, and an optional terminal wildcard. Use the same selector for an
exact scriptlet exception.

### Editing trusted JSON values

In a SHA-256–trusted list, `trusted-json-edit` can assign a scalar to an existing
own property in the result of `JSON.parse`. For example:

~~~text
example.test##+js(trusted-json-edit, .features.showAds=false)
~~~

Use a direct dotted path and a JSON Boolean, finite number, string, or null.
Each path component starts with an ASCII letter or underscore, and the path
can contain at most eight components. The editor keeps native errors and
parsing with a reviver. Exact exceptions and live trust revocation apply.
Use `..showAds=false` to update every existing own `showAds` property within
the bounded parsed structure, including at the root and inside arrays. Each
rule collects its targets before changing any, so exceeding the limit skips
the entire assignment. The traversal accepts at most 256 Ki UTF-16 code
units of input and 256 matching targets.

A leading equality predicate such as `[?.kind=="ad"].visibility.status="hidden"`
tests each element of a root array or the root object itself. Comparisons use
strict JSON scalar equality and assignments require an existing property.
Nested predicates, other bracket selectors, chained recursive paths, clock
templates, and response rewriting are outside these subsets.

[uBlock Origin's JSONPath syntax](https://github.com/gorhill/uBlock/wiki/uBO-flavored-JSONPath)

### Local replacements

Use an imported rule such as <code>/banner.png$image,redirect=2x2.png</code>
to serve a local transparent image in place of the matching request. The
available image tokens are <code>1x1.gif</code>, <code>2x2.png</code>,
<code>3x2.png</code>, and <code>32x32.png</code>. Party and hostname conditions
apply. An ordinary static exception preserves the original request unless
an important redirect blocks it. Manual and dynamic allowances keep their
existing precedence.

Use <code>redirect-rule=2x2.png</code> to attach a replacement to a request
that another rule blocks. A redirect or redirect-rule token accepts an
integer priority from −32767 to 32767 after a colon. An omitted priority
defaults to zero. The highest matching priority selects the replacement.
Different payloads at the same highest priority preserve the block without a
replacement. This differs from uBlock Origin's selection for some ties.

A bare <code>redirect-rule</code> exception suppresses ordinary replacements
in its scope and preserves the block decision. Exact <code>redirect=token</code>
and <code>redirect-rule=token</code> exceptions match the complete written value,
including an optional priority. An excepted highest-priority token leaves
the request blocked. An important directive takes precedence over an ordinary
exception on the same value. Different values still compete by numeric priority.
An important <code>redirect-rule</code> requires an independent block.

A patternless script rule can constrain a `noopjs` or `noop.js` replacement
by source and destination. For example,
`$script,redirect-rule=noopjs,from=publisher.test,to=~assets.publisher.test`
selects already-blocked scripts on the given source and excludes the named
destination. This form requires at least one included source and one excluded
destination. It uses redirect capacity left after older rule forms.

The script resource <code>chartbeat.js</code> also accepts
<code>static.chartbeat.com/chartbeat.js</code>. It exposes inert
<code>pSUPERFLY.activity</code> and <code>pSUPERFLY.virtualPage</code> methods
and removes up to 64 Chartbeat flicker-control styles. The script inspects
at most 1,024 style elements.

The script resource <code>fingerprint2.js</code> exposes a compatibility
facade for callers of Fingerprint2. The component-list methods return empty
lists. The hash methods and the instance callback use one transient
hexadecimal identifier for that script load, generated locally without
reading device attributes or contacting a server.

The script resource `google-ima.js` supplies a local compatibility implementation
for the Google IMA HTML5 SDK. It exposes the loader, manager, settings, and common
ad lifecycle events so a player can resume playback. It sends no ad, media, or
tracking requests. A redirect can use explicit `$script` or infer the script type
from this resource token.

With explicit `$image`, `redirect=nooptext` and `redirect=noop.txt` substitute
a local one-byte `text/plain` response containing a line feed. Image decoders
reject that payload. Both tokens require the image type in this subset.

For a directly loaded first-party frame, `redirect=noopframe` and
`redirect=noop.html` provide an inert local HTML document with an opaque
origin. Use `$frame` or `$subdocument`, an explicit first-party condition,
and an included source domain. Pale Moon applies the frame CSP to
the replacement. A matching redirect exception leaves the request blocked.
These rules apply only to direct GET requests.

With explicit `$script`, `redirect=googlesyndication_adsbygoogle.js` supplies a
local inert queue façade and empty iframe placeholders for up to 64
`ins.adsbygoogle` elements. It preserves an existing object or array,
observes the original document for up to 20 seconds, and lets the browser
apply the page's script and frame CSP.

The tokens <code>noop.js</code> and <code>noopjs</code> provide an inert
script. <code>noop-1s.mp4</code> and <code>noopmp4-1s</code> provide a short
local MP4. The EasyList <code>rewrite=abp-resource:blank-js</code> and
<code>rewrite=abp-resource:blank-mp4</code> forms are accepted. The importer
reports important rewrite directives and important modifier exceptions
as unsupported.

With an explicit `$media` type, `noopmp3-0.1s` and `noop-0.1s.mp3`
select a local MP3 generated from 100 milliseconds of silence. The same
priority and exact modifier exceptions apply. Pale Moon checks the page's
media CSP and decodes the response with its native audio support. A rule
combining media and XHR with this token is reported as skipped.

[uBlock Origin redirect syntax](https://github.com/gorhill/uBlock/wiki/Static-filter-syntax#redirect)

### Query parameter removal

Imported `removeparam` and `queryprune` rules are equivalent. An explicit
`xhr` or `xmlhttprequest` modifier selects XHR and Fetch GET requests. A rule
without a type modifier can also apply to GET scripts, images, stylesheets,
fonts and media. This subset uses same-origin HTTP(S) redirects for those
subresources. A literal value removes every matching raw parameter name. A value beginning with `~`
removes all names except the named literal. Omitting the value removes the entire
query. A literal exception targets the same modifier value. An exception without
a value covers matching query removals. Parameters that remain keep their order
and existing escaping. A bounded ASCII regular expression can match the raw name
joined by an equals sign to the percent-decoded value. The expression can be
negated or use the case-insensitive flag. Each query occurrence is evaluated
independently, including repeated parameter names.

Untyped modifiers can also remove query parameters from a direct top-level
HTTP(S) GET navigation after the document blocking check allows it. DromYuq
keeps the destination origin and fragment and applies the same matching rules
as for the document. Popup attribution, frames, redirect chains, and
navigations covered by a strict-blocking bypass remain outside this subset.

### Trusted navigation path transforms

A list trusted by its SHA-256 digest can replace the first exact occurrence in
the path of a direct HTTP(S) GET navigation. Use `doc` for a top-level document,
`frame` for an attached iframe loading its `src`, or both for either resource.

```text
||example.test/watch.php?$doc,frame,uritransform=/watch\.php/video.php/
```

Use an empty replacement to delete the matched text. The pattern is a literal
with escaped dots or slashes, and the replacement is literal path text.
The destination keeps its authority, query and fragment. The browser handles
the redirect and applies its normal policy to the new URL.

Use a matching `@@` rule with the same full modifier to exempt that transform,
or a bare `uritransform` exception to exempt all matching transforms. Strict
document blocking takes precedence, and query removal is considered only
when no URI transform is applied. Iframe requests require an attached element
and a verified initiating document. Requests already redirected are outside
this subset.

[uBlock Origin URI transform syntax](https://github.com/gorhill/uBlock/wiki/Static-filter-syntax#uritransform)

### Trusted URL skipping

A list trusted by its SHA-256 digest can extract a destination from a direct
top-level HTTP(S) GET navigation. The following rules read the first value of
the named query parameter. The second rule also decodes the value as base64.

```text
||example.test/track?$urlskip=?url
||example.test/out?$doc,urlskip=?token -base64
```

Parameter names are case-sensitive. Percent escapes and plus signs are decoded
as query parameter data. The browser follows the absolute HTTP(S) destination
using its normal redirect, cookie and referrer policies. A strict block can
stop either the original navigation or the destination. A matching exception
with the full modifier exempts that action, and a bare URL skip exception
exempts all matching URL skip actions.

Path transforms and query parameter removal run first. URL skipping runs when
neither has already changed the request. DromYuq keeps the original URL when
applicable rules produce different destinations or a destination contains
credentials. The supported subset covers one query extraction step, optionally
followed by base64 decoding. Frames, pre-existing redirect chains and the
upstream blocked-navigation override are outside this subset.

[uBlock Origin URL skip syntax](https://github.com/gorhill/uBlock/wiki/Static-filter-syntax#urlskip)

### Response headers

For explicit XHR and Fetch rules, `$header=Name` and `$responseheader=Name` check
for a named response header. Append `:literal` to match a case-insensitive
substring in its first received value. A named exception can suppress an
otherwise matching header filter. A bare `$header` exception is unsupported,
as in the pinned uBlock Origin 1.77.4 compiler. These rules cancel the response
after the request has reached the server.

### Request Cookie conditions

`||example.test/script.js$script,3p,requestheader=Cookie:*tracking.example*`
checks for an ASCII substring in a script's Cookie header, ignoring case.
The matching response is cancelled after the request reaches the server.
Use an exact modifier with `@@` for an exception. Ordinary network
exceptions also apply. The first received Cookie header takes precedence
over the sent Cookie header, matching the pinned uBlock Origin header lookup.

DromYuq evaluates this subset on fresh script responses. Cached responses
keep their normal behavior. If an unsupported header exception could apply
to scripts in the imported list, the request Cookie rules are withheld.

### Regular expressions

Imported network rules can use a slash-delimited ASCII regular expression.
For example, `/banner[0-9]{2}\.js(?:\?|$)/$script` matches a numbered script
filename at the end of the escaped URL or immediately before its query.
Write an internal slash as `\/`. HTTP resource types, party conditions,
`domain=` and `@@` use the same rules as other imported network filters.

The matcher supports literals, character classes, anchors, groups,
alternation, greedy quantifiers, and ASCII word and non-word boundaries.
Word characters are ASCII letters, digits and underscores. Lookaround,
backreferences, Unicode classes and lazy quantifiers are skipped.

A `script,1p` expression can include one `domain=` or `from=` condition
with a positive source entity such as `source.*`. That condition can include
ordinary hostname alternatives and exclusions. The loading document supplies
the source entity using the browser's public suffix data.

An explicit `doc` or `document` option can scope a regular expression to
strict top-level document filtering. This form accepts blocking rules,
URL-pattern exceptions, and exact `badfilter` cancellation. Its document
option can be combined with `match-case` and destination hostname conditions
in `to=`. For example, `/watch[0-9]+/$doc,match-case,to=~edu|~gov` excludes
destinations under either DNS suffix. Exact cancellation includes the case
mode and the normalized destination condition. A document exception that
exceeds a matcher limit or uses unsupported syntax in the expression can
leave the blocking decision unresolved so the navigation proceeds.
Additional types, source conditions, and other modifiers are skipped in this
subset. Popup-only expressions keep their existing scope.
Cosmetic exceptions remain outside the regex subset. Patterns are ASCII
case-insensitive by default. Add `$match-case`
to a supported regular expression to match the spelling of the escaped URL.
A `$match-case` modifier on a literal or hostname-anchored rule is skipped.

An import can use up to 64 expressions, 4,096 total compiled states and
512 KiB of program storage. An expression can have up to 256 source bytes,
16 nested groups and a maximum explicit repeat of 256. Matching shares one
operation budget across applicable expressions. On exhaustion, an unresolved
static blocking decision allows the request.

### Static block priority

`$important` gives an imported network block priority over matching `@@`
exceptions in the imported list. It applies to supported request types, scopes
and patterns,
including regular expressions. The importer skips `$important` on exceptions.
For example, `||ads.example/banner.js$script,important` still blocks that script
when the imported list also contains `@@||ads.example/banner.js$script`.
Local manual exceptions, dynamic decisions and site switches keep their existing
priority over imported filters. A known important block remains effective if the
regex budget expires.

### Cancelling filters with badfilter

`$badfilter` cancels matching compiled rules in the imported list, regardless
of line order. It supports the ASCII hostname, literal and anchored or
wildcard patterns described above. Cancellation directives with regex
patterns or scheme-only origin scopes are skipped. The normalised pattern
can use up to 1,024 bytes. The temporary cancellation table allows up to
4,096 distinct keys with 1 MiB of combined key data. For example, when a rule
uses `$script,image`, an otherwise matching directive with
`$script,badfilter` cancels the script part and leaves the image part active.
Use the same action and source and destination scopes as the target rule.
Include `important` when
cancelling an important block. A directive beginning with `@@` cancels a matching
exception. Manual rules and dynamic rules are
configured independently.

The import report counts recognised directives and wholly cancelled source
lines separately from skipped lines. A partly cancelled line is active if
any compiled type remains. A valid import containing recognised directives
can have zero active rules. Unsupported directives are reported and have
no effect.

An accepted import replaces the previous imported list and leaves the manual
file intact. DromYuq stores a copy in its profile and restores it at startup.
Manual and imported network rules both apply. An exception in either ruleset
overrides a network block. An unreadable or oversized list, a list with
neither an active rule nor a recognised badfilter directive, or a failed
save leaves the previous import active. **Remove
imported list** removes the stored copy and leaves manual rules in effect.

### CSS element hiding

`##.sponsored` hides matching elements on eligible web documents.
`example.test##.sponsored` scopes the rule to a domain and its subdomains.
`example.test,~shop.example.test##.sponsored` excludes one branch of that
domain. A matching `#@#` rule cancels hiding for the same selector in its
scope. A scope such as `example.*` matches the entity across public
suffixes, including `example.com` and `example.co.uk`. A subdomain scope
such as `shop.example.*` keeps the subdomain restriction. Entity scopes
can be mixed with hostnames and excluded with `~`. DromYuq uses Pale Moon's
public suffix data to resolve the registrable domain. The browser continues
to evaluate CSS selectors as the page changes.
Quoted values can contain punctuation, as in `##[data-label="sponsor@partner"]`.
CSS escapes also allow punctuation in identifiers, as in `##.filter\@slot`
for a class named `filter@slot`.
DromYuq still validates the selector against Pale Moon before installing the
user stylesheet. The imported count includes hiding rules and their exceptions.

The add-on applies cosmetic rules to HTTP(S) documents using Pale Moon's
user stylesheet API. Replacing or removing the imported list updates open
documents too. The blocked-request counter measures network cancellation.

### Declarative cosmetic styles

Use a hostname or entity scope and a selector supported by Pale Moon.
These three rules apply the same declaration.

~~~text
example.test##.banner-gap:style(height: 0 !important)
example.test##.banner-gap { height: 0 !important; }
example.test#$#.banner-gap { height: 0 !important; }
~~~

`shop.example.test#@#.banner-gap:style(height: 0 !important)` cancels that
action on the shop subdomain. An action exception matches the same selector
and normalized declarations. A matching plain hiding exception cancels
only the hiding rule. For declarations with equal cascade priority,
matching style rules follow list order. Removing the imported list removes
its styles from open pages.

DromYuq checks every declaration with Pale Moon. It skips rules containing
invalid declarations, comments, CSS escapes in declarations, custom
properties, resource URLs, or external bindings. Within declarations it
accepts math functions such as `calc()`, `min()`, `max()`, and `clamp()`,
color functions such as `rgb()` and `hsl()` and their alpha variants,
and CSS transform functions such as `translate()` or `rotate()`.
Style actions currently require native CSS selectors. Procedural style
actions are planned.

### Removing page attributes and classes

Scoped actions such as `example.test##.banner:remove-attr(data-promo)` and
`example.test##.banner:remove-class(promo)` remove one literal name from each
matching element. Plain CSS and supported terminal text conditions can select
elements. A plain class-removal selector can also name one watched attribute,
as in `.player:watch-attr(disabled):remove-class(locked)`. The bounded observer
reevaluates the rule on attribute mutations. The action must end the selector.
A matching `#@#` exception cancels that action on its scope.

Names use the supported ASCII attribute or class syntax, up to 128 characters.
Regular expression arguments are reported as skipped. The actions apply to new
matching elements while filtering is active. Removing the list stops future
changes. Attributes and classes already removed stay removed until the page
restores them or reloads.

### Removing page elements

`example.test##.banner:remove()` removes matching nodes from the page.
`example.test#$#.banner { remove: true; }` is equivalent. Both forms
require a hostname or entity scope and a selector supported by Pale Moon.
`shop.example.test#@#.banner:remove()` cancels that action on the shop subdomain.

The extension checks for matching nodes as the page changes and stops
removing nodes when the list is removed. Reload the page to recover
elements that were already removed.

DOM removal and procedural hiding share the 64-rule limit for each
document and the same scan budget. If the scan runs out of budget,
DromYuq leaves the nodes for that pass and tries again after a later
document change.

### Procedural text hiding

`example.test#?#.card:has-text(Sponsored)` hides a matching element when its
text or descendant text contains the case-sensitive phrase. Use either
`##` or `#?#` for hiding and `#@#` or `#@?#` for a matching exception.
Each rule needs a positive hostname scope. The subject can be a simple
CSS selector with combinators and attributes. Text can be unquoted or
quoted. A quoted empty string matches every element selected by the subject.
Use `example.test#?#.card:has-text(/^Sponsored/i)` for a regular-expression
argument. The native matcher uses the ASCII syntax documented under
the Regular expressions section. This form is case-sensitive
by default and accepts only the `i` flag. Its input must be ASCII text with
at most 17,000 bytes.

For Unicode text, use a literal argument or a case-sensitive expression
such as `example.test#?#.card:has-text(/Sponsorisé|Anzeige|広告/)`.
An unanchored Unicode expression supports non-empty literal alternatives
separated by `|` within the 512 UTF-16 code unit argument limit. Matches can
span adjacent text nodes. Each alternative counts separately against the
document's text work budget.

An anchored choice such as `/^\s*(Advertisement|Werbung|广告)\s*$/` matches
the complete label with optional JavaScript whitespace around it. Each
literal option in this form is nonempty and contains no whitespace.

`example.test#?#.card:min-text-length(40)` hides matching cards with 40 or
more UTF-16 code units of text. Text from descendant elements counts towards
the total. A threshold of zero matches every element selected by the subject.
This operator is supported in the terminal position of a domain-scoped rule
with a CSS subject and accepts an unsigned decimal integer below 2,147,483,647.

A single terminal relation such as
`example.test#?#.card:has(.label:has-text(Sponsored))` hides the outer element
when a descendant matches the text condition. A leading `>` narrows the
relation to direct children and accepts a compound child selector, such as
`> .label[data-kind="ad"]`. A path such as `> .header > .label` tests the
text on the terminal element and can contain up to four direct-child steps.
Each step in that path is a compound CSS selector. Within this `:has()`
relation, selector lists, sibling-relative links, and pseudo-classes in
the CSS parts remain unsupported.

`example.test#?#.heading:has-text(Sponsored) + ul.sponsored-items` hides the
next sibling element when the heading contains the text and the sibling
matches the compound selector. The heading stays visible. Use the same
selector and text condition in a matching exception to cancel the rule.

The matcher coalesces DOM changes and uses bounded node, selector and text
work for each document. When a pass exceeds its budget, procedural elements
remain visible until a later change can be evaluated within budget. Replacing
or removing the list, disabling the add-on, and leaving the page clear the
document's procedural hiding effects.

[Procedural syntax in uBlock Origin](https://github.com/gorhill/uBlock/wiki/Procedural-cosmetic-filters#subjecthas-textneedle)

### Matching attributes in a cosmetic rule

Use `example.test##button:matches-attr("data-token"="approved")` to hide
a matching element only when the same attribute has the specified name and
value. Use only a name to match any value, including an empty one.
`example.test##div[id]:matches-attr("/trackid$/")` matches an attribute name
ending in `trackid`.

A terminal `:matches-attr()` requires a hostname scope and an explicit CSS
target. The name and value accept literals or finite regular expressions
with optional case-insensitive matching. The filter examines at most 64
page attributes per element and shares the existing procedural budgets.
An omitted or empty value accepts any value. Use `/^$/` to require an
empty value.

[uBlock Origin attribute syntax](https://github.com/gorhill/uBlock/wiki/Procedural-cosmetic-filters#subjectmatches-attrarg)

### Responsive cosmetic filters

A scoped rule such as `example.test##.promo:matches-media((min-width: 700px))`
hides the matching selector while the media query is true. Supported
queries are `all`, `screen`, `print` and a single `min-width` or
`max-width` check with an integer from 0 to 10,000 CSS pixels.
CSS updates the rule when the viewport changes.

This terminal form supports ordinary CSS subjects and exact cosmetic
exceptions. Procedural chains and style actions fall outside this subset.

[uBlock Origin media-query syntax](https://github.com/gorhill/uBlock/wiki/Procedural-cosmetic-filters#subjectmatches-mediaarg)

### Computed element styles

A scoped rule such as `example.test##.promo:matches-css(position: absolute)`
tests the computed CSS value of the selected element. This terminal form
accepts literals and supported finite ASCII regexes for `position`,
`visibility`, `opacity`, and `z-index`. For `background-image`,
use a supported finite regex. Literals compare the complete CSSOM value.

Exact cosmetic exceptions apply. The shared style budget and DOM-triggered
rescans follow the pseudo-element rules below.

[uBlock Origin computed style syntax](https://github.com/gorhill/uBlock/wiki/Procedural-cosmetic-filters#subjectmatches-cssarg)

### Substituting computed style readings

The scoped `spoof-css` scriptlet can substitute one or two computed values on
connected elements selected by a simple class or a `div[id^="prefix"]` selector.

    example.test##+js(spoof-css, .banner, visibility, visible, top, 0px)
    example.test##+js(spoof-css, div[id^="sponsor-"], display, block)

The supported pairs are `display, block`, `visibility, visible`, and `top, 0px`.
The current document's `getComputedStyle()` result and `getPropertyValue()`
report those values. Layout, inline styles, and other properties keep their
native values. Exact scriptlet exceptions apply, and retained results stop
substituting values after the rules are replaced.

[uBlock Origin 1.77.4 computed style scriptlet](https://github.com/gorhill/uBlock/blob/1.77.4/src/js/resources/spoof-css.js)

### Legacy ABP stylesheet properties

Use a scoped rule like `example.test#?#.promo:-abp-properties(position: absolute)`
to hide a matching element when a same-origin author stylesheet assigns the
matching declarations to it. Omit `.promo` to match any element selected by
the stylesheet rule. Each comparison uses the sorted declarations of one
CSS rule, including `!important` where present. Patterns are case-insensitive
ASCII text, with `*` allowed between literal fragments. Exact scoped
exceptions apply.

DromYuq reads top-level CSS rules from inline stylesheets and same-origin linked
stylesheets for the default, `all`, and `screen` media. Imported sheets, rules
inside groups, pseudo-elements, regular expressions, and chained actions are
outside this subset. The scan shares the document's procedural work budget
and stops applying new matches when the budget is exhausted.

### Computed pseudo-element content

Use `example.test##.promo:matches-css-before(content: "Sponsored")` or
`example.test##.promo:matches-css-after(content: /^"Advertisement"$/)` to
hide the selected element when its pseudo-element has the specified
computed content. Literal matching includes the quotation marks in the
CSSOM value. The supported finite ASCII regex syntax also accepts the
optional case-insensitive flag. The usual scoped cosmetic exceptions apply.

This case-sensitive form matches a single quoted CSSOM string against bounded
literal alternatives when a branch contains non-ASCII text.

```text
/^\s*\"(Advertis.+|Werbung|广告)\"\s*$/
```

A branch ending in `.+` requires a nonempty suffix on the same line.
The matcher reads the serialized CSSOM text as supplied by Pale Moon.

These terminal operators require a hostname scope and an explicit CSS
selector. Other CSS properties and procedural chaining are skipped. The
procedural pass is limited to 256 computed-style reads. DOM mutations
can schedule a new pass. Changes confined to a stylesheet, a media
query, or rendering may take until the next DOM-triggered pass.

[uBlock Origin computed style syntax](https://github.com/gorhill/uBlock/wiki/Procedural-cosmetic-filters#subjectmatches-cssarg)

### Scoping cosmetic rules by document path

Use `example.test##:matches-path(/shop) .promo` to hide the selector on a
matching path or query. Use `example.test##:not(:matches-path(/fanza/)) .promo`
to apply the selector outside the matching path. This subset also accepts
a terminal guard such as `example.test##.promo:matches-path(/shop)`.

A leading path guard can also qualify a structural selector. For example,
`example.test##:not(:matches-path(/shop/)) .card:has(> .slot > a[href^="/sponsor/"])`
hides a matching card outside those paths. The child chain uses the same
depth and scanning limits as other procedural selectors.

The guard matches the escaped path and query without the fragment. It
supports literal text and the finite regular-expression subset described
above. Each rule needs a hostname scope and an explicit CSS target. The bare
uAssets selector `:not(:matches-path(/fanza/))` targets the document itself in
the uBlock Origin 1.77.4 reference. Its hide action requires an element.
DromYuq reports this form as skipped. The filter reevaluates when the document
loads, when a relevant DOM mutation
is observed, and after `popstate`. History changes that emit none of
these signals are reflected on the next reevaluation.

[uBlock Origin path syntax](https://github.com/gorhill/uBlock/wiki/Procedural-cosmetic-filters#subjectmatches-patharg)
· [Pinned subjectless rule replay](https://github.com/ttldtor/DromYuq/actions/runs/51017494726)

### Selecting an ancestor with upward

A scoped rule such as `example.test##.label:has-text(Sponsored):upward(li)`
hides the nearest matching ancestor, starting at the label's parent.
Use a distance from 1 to 255 for an exact number of parent elements, for
example `example.test##.label:upward(2)`. A missing ancestor leaves the
document unchanged.

This subset supports a terminal `:upward()` after a CSS selector,
`:has-text()`, or `:min-text-length()`. Lookup shares the existing
procedural node and selector budgets. The same scoped exception syntax
applies.

[Procedural syntax in uBlock Origin](https://github.com/gorhill/uBlock/wiki/Procedural-cosmetic-filters#subjectupwardarg)

### XPath attribute comparison

Development builds accept scoped `:xpath(self::*[left != right])` filters with a relative attribute
path on the left and a document-root attribute path on the right. Paths support named child and
descendant steps, attribute presence and equality, attribute prefixes, and the first character after
XPath whitespace normalization. A match requires at least one pair of unequal attribute values.

    example.test#?#.card:xpath(self::*[.//img/@src != //div[@data-index]//img/@src])

Document-root paths are evaluated once per rule in a scan. The shared DOM and text budgets apply
to the whole comparison, including the relative paths and strings used by predicates.

### Nested `:has()`

`example.test##.card:has(> .header:has(.sponsored))` hides a card
when a direct child with class `header` contains a sponsored element.
Inside the chain, each selector is a compound CSS selector. Use `>`
for a direct child and omit it to match any descendant. This fallback
requires a hostname or entity scope and supports up to four levels.
The same selector in a matching `#@#` rule cancels the effect.
The procedural document budget also applies to nested matching.

## Build and verification

CMake builds the flat XPI archive with the `package_xpi` target. This target
can run when a Python interpreter is unavailable. Python remains a test and
release-verification dependency.

### Windows

Use an x64 Visual Studio developer shell with the Windows SDK, Clang for Windows
including clang-scan-deps, CMake 4.4 or later, and Ninja. Doxygen provides the docs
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

#### Windows on Arm emulation

The Windows on Arm emulation workflow uses a Windows 11 ARM64 runner with
the AMD64 Pale Moon 35.1.0 executable and the matching Windows x64 XPI.
Supply a successful CI run from a push to main that contains this workflow,
and the Windows x64 digest from that run's `release-assets/SHA256SUMS`.
The workflow checks the digest and uses the
browser test harness from the candidate's commit. Its evidence records
the host, browser and package, plus browser and HTTP outcomes. The
automated run skips the two manual UI transitions.

~~~powershell
gh workflow run windows-arm-emulation.yml -f ci_run_id=RUN_ID -f windows_x64_sha256=SHA256
~~~

### Linux

Use a native x64 or ARM64 toolchain with CMake 4.4 or newer, Clang and
clang-scan-deps, Ninja and a C++ standard library with `std::expected`. On
Ubuntu 24.04 the CI builds use clang-20, clang-tools-20 and g++-14. The Linux
library uses GNU libc and libstdc++ from the host.

~~~sh
cmake -S . -B ../dromyuq-build -G 'Ninja Multi-Config' \
  -DCMAKE_C_COMPILER=clang-20 -DCMAKE_CXX_COMPILER=clang++-20 -DBUILD_TESTING=ON
cmake --build ../dromyuq-build --config Debug
ctest --test-dir ../dromyuq-build -C Debug --output-on-failure --no-tests=error
cmake --build ../dromyuq-build --config Release
ctest --test-dir ../dromyuq-build -C Release --output-on-failure --no-tests=error
cmake --build ../dromyuq-build --config Release --target package_xpi
~~~

### macOS

Use a native Intel or Apple silicon toolchain with an Xcode SDK, LLVM Clang
22 with clang-scan-deps, CMake 4.4 or newer and Ninja. CI uses Homebrew's
`llvm@22` on macOS 15 and builds one architecture per XPI.

~~~sh
llvm="$(brew --prefix llvm@22)/bin"
cmake -S . -B ../dromyuq-build -G 'Ninja Multi-Config' \
  -DCMAKE_C_COMPILER="$llvm/clang" -DCMAKE_CXX_COMPILER="$llvm/clang++" \
  -DCMAKE_CXX_COMPILER_CLANG_SCAN_DEPS="$llvm/clang-scan-deps" -DBUILD_TESTING=ON
cmake --build ../dromyuq-build --config Release
ctest --test-dir ../dromyuq-build -C Release --output-on-failure --no-tests=error
cmake --build ../dromyuq-build --config Release --target package_xpi
~~~

CMake creates a flat XPI. The local package is
`DromYuq-0.2.0-Release.xpi` in the build directory. CI adds a platform suffix.
The generated documentation starts at `docs/html/index.html` in the build
directory.

## Filtering status

Open DromYuq's Options or Preferences in Add-ons Manager to see the current
status. **Active** means the native engine initialized successfully. A missing
or empty rules file leaves it active with no filtering rules. The dialog reports
a successful load, a file or rule error, or a startup problem. An invalid rule
reports its line number.

**Blocked requests this session** counts HTTP and HTTPS requests canceled by
DromYuq. The counter updates while the dialog is open.
Closing the dialog, reloading rules or importing a list preserves the count.
Restarting Pale Moon or disabling and re-enabling DromYuq resets it to zero.

The dialog displays the most recent load attempt. Choose **Reload rules** to
read the saved file while the browser is running. An invalid or unreadable
file leaves the previous ruleset in use. A valid empty file or a missing file
installs an empty ruleset, so request blocking stops. If the file was invalid at
startup, correct it and choose **Reload rules** to activate filtering. Restarting
or re-enabling the add-on also reads the file. Saving alone does not trigger a
reload.

The dialog reads a snapshot from the bootstrap script and receives updates
after a reload or when the add-on is disabled or re-enabled. The status
contains no file paths or rule contents.

### Cosmetic filtering exceptions by document URL

An imported network exception with `$generichide` suppresses generic
hiding for the matching document. `$specifichide` suppresses site-scoped
hiding and `$elemhide` suppresses both. Their aliases are `ghide`,
`shide`, and `ehide`. Each embedded document uses its own URL for matching.

~~~text
@@||example.test/article^$generichide
@@||example.test/account^$elemhide
~~~

[Static cosmetic filtering exceptions in uBlock Origin](https://github.com/gorhill/uBlock/wiki/Static-filter-syntax#generichide)

## HTML filtering before parsing

A scoped rule such as `example.test##^#ad` removes an eligible element
with the literal ID `ad` before the browser parses the response.
Use `except.example.test#@#^#ad` to keep the element on that host.
The destination hostname determines scope for pages and frames.

A scoped rule such as `example.test##^script:has-text(NREUM)` removes a
matching top-level inline script from an eligible response. The needle
is a case-sensitive ASCII literal up to 64 characters. Use the same
literal in an exact HTML exception. The form
`example.test##^script:has-text(/adBottomWrap|doubleclick/)` accepts two
to four case-sensitive literal alternatives of up to 64 ASCII letters,
digits or underscores each. Use the same pattern for an HTML exception.
Hostname and entity scopes also accept literal equality text such as this rule.

```text
example.*##^script:has-text(self == top)
```

This form matches the literal substring, including its case and spacing.
It accepts two ASCII identifiers separated by `==` and optional spaces,
within the same 64-character limit. The form uses the fixed-length response
checks described below.

Use `example.test##^script#tracker`
to match a top-level inline script with the exact `id="tracker"` attribute.
Its exception uses the same `script#tracker` selector. Additional script
attributes, nested scripts, duplicate IDs and raw text containing `<`
cause the original response to pass through.

This subset applies to successful UTF-8 HTML responses of up to 16 KiB
with a known length and identity encoding. The document must use an
explicit standards-mode HTML, head, and body. The body can contain text
and balanced div and span elements with optional unique ASCII IDs, plus the inline scripts described above.
Other markup, cached responses and compressed responses retain their
original bytes. Reloading the rules cancels any pending rewrite.

For eligible HTML head responses, these scoped selectors can remove a `meta`
element whose `content` contains a literal, or a supported head element with a
`rel` value of `preload` and a matching `href` substring.

```text
example.test##^meta[content*="tracking.example"]
example.*##^[rel="preload"][href*="tracking-asset"]
except.example.test#@#^[rel="preload"][href*="tracking-asset"]
```

Entity scope is available for these attribute selectors. The substrings are
case-sensitive ASCII literals of up to 64 characters. The `rel` value matches
case-insensitively and must equal `preload`. Exceptions match the exact
selector after quote normalization.

This form accepts bounded `meta` and `link` markup in the head of a fresh
response marked `no-store`, with a single fixed `Content-Length` and no
validators, header-driven links, or refresh directives. It preserves the
header values, body length, and document mode. Ineligible headers, duplicate
attributes, and unsupported markup leave the original response intact.

[uBlock Origin HTML filter syntax](https://github.com/gorhill/uBlock/wiki/Static-filter-syntax#html-filters)

## Dynamic rules and site switches

Save `dromyuq-dynamic-rules.txt` as UTF-8 alongside the manual rules file in
the Pale Moon profile. Choose **Reload rules** to apply edits without restarting.
The **Dynamic rules** row reports the latest attempt. When an edit is invalid,
the previous working dynamic rules remain active. A missing or empty file
turns dynamic filtering off. The file limit is 64 KiB.

In the status window, choose **Edit dynamic rules** to edit the active
rules. **Apply for this session** validates the entire editor and applies
it without writing the profile. **Save applied rules** writes that active
ruleset to the profile. **Revert to saved** reads and activates the saved
file. Invalid rules and failed saves leave the active rules working.
Reload rules preserves a temporary ruleset for the rest of the session.

If the editor's snapshot is stale, **Load current rules** replaces its
draft with the latest active rules. An external file change blocks a save
based on an older snapshot. To use external edits, restore the saved
file through **Revert to saved** or reload while the editor is clean.
Edits made in the window use LF line endings when saved.

Each network rule has four fields, `source destination type action`. The source is
the top-level page's hostname. Hostnames also match their subdomains. A
destination hostname rule takes a `*` type. With `*` as the destination, you
can select `*`, `image`, `1p-script`, `3p-script`, `3p`, `3p-frame`, or `inline-script`.

~~~text
* ads.example * block
news.example ads.example * noop
news.example * 3p-script block
~~~

A hostname rule takes precedence over a type rule. `block` cancels the request
and `allow` permits it. `noop` passes the request to manual and imported static
rules. The browser must associate the request with an HTTP(S) top-level page.
This mode applies to scripts, images, frames, stylesheets, XHR/Fetch, HTTP media, and remote fonts.
[uBlock Origin dynamic rule syntax](https://github.com/gorhill/uBlock/wiki/Dynamic-filtering:-rule-syntax)

An absolute HTTP(S) or WebSocket URL in the destination field is a case-sensitive prefix
of the escaped request URL. Use `*`, `script`, `image`, `sub_frame`,
`stylesheet`, `xmlhttprequest`, `media`, `font`, `inline-script`, `csp`,
`websocket`, `popup`, `object`, `ping` or `other` as its type.
The `ping` type covers hyperlink pings and beacons, while `object` covers
objects and object subrequests. The `other` type requires a verified
top-level source. Put a slash after the hostname
when you intend to match one host and all its paths. The most-specific
source takes priority, followed by the exact type over `*` and then the
longest matching prefix. URL decisions take priority over hostname decisions.
A URL `noop` passes directly to static filtering.

~~~text
news.example https://ads.example/banner/ image block
news.example https://ads.example/banner/control.png image allow
~~~

[uBlock Origin dynamic URL filtering](https://github.com/gorhill/uBlock/wiki/Dynamic-URL-filtering)

### Dynamic inline scripts

Use `news.example * inline-script block` to block inline scripts in matching
top-level documents and their frames. The verified top-level site is the source
and the protected document is the destination. A literal HTTP(S) destination
prefix can select an individual document path. For example,
`news.example https://static.example/widget/ inline-script allow` permits the
inline scripts that DromYuq would otherwise block on matching frame documents.

`allow` skips the static inline-script decision. `noop` leaves it to the
static rules. An inline block adds a document CSP, so changes apply to new
document loads. External script requests keep their own rules. The site's
existing CSP, the `no-scripting` switch, and other imported CSP directives
still apply.

### Allowing documents under extension-generated policies

Use `news.example https://static.example/widget/ csp allow` to omit DromYuq's CSP
additions for the matching frame response. A matching URL `* allow` can also
select this action. For a hostname rule, the source and destination of the
decision are both the top-level site, including when the response is for a
frame. A `csp` URL rule with `block` or `noop` participates in URL selection
but adds no policy by itself. The response retains the site's CSP headers.

### Cosmetic filtering by site

Add a `no-cosmetic-filtering:` line to the same file to disable element
hiding for a top-level site and its embedded frames. Use `on` or `true`
to disable hiding and `off` or `false` to enable it. The most specific
hostname wins, followed by its parent domains and then `*`. Without a
matching switch, the imported cosmetic rules apply as usual. Network
filtering continues in all cases.

~~~text
no-cosmetic-filtering: example.test on
no-cosmetic-filtering: news.example.test off
~~~

**Reload rules** reapplies the switch to already open pages. See the
[uBlock Origin site switch syntax](https://github.com/gorhill/uBlock/wiki/Manually-editing-per-site-switches).

### Popups by site

Add `no-popups: example.test on` to block initial popup navigations
opened by a tab on that site. The same hostname precedence and switch
values apply. While on, the switch takes priority over imported popup
exceptions. Setting it to off lets the imported popup rules decide.
The browser must identify a verified opener as described under popup filtering.
The switch also covers verified blob windows and tabs. Explicit about:blank
targets use static popup rules.

Verified HTTP(S) popups can also use dynamic URL-prefix rules with type
`popup`. A popup-specific URL block or allow and a generic URL allow take
precedence over the static popup list. A generic block uses the usual static
popup decision. A matching hostname allow can also permit the popup. The
per-site switch has the first decision.

### Strict navigation by site

Add `no-strict-blocking: example.test on` to allow a matching top-level
destination through the explicit document filters. Hostname inheritance
and the wildcard default use the same precedence as the other switches.
An exact `off` entry restores document filtering for that host. Subresource
and popup decisions use their own rules.

[Per-site switches in uBlock Origin](https://github.com/gorhill/uBlock/wiki/Per-site-switches)

### Remote fonts by site

Add `no-remote-fonts: example.test on` to block HTTP(S) font requests
while browsing that top-level site. It uses the same hostname inheritance
and wildcard default as the other switches. The switch is checked before
static and dynamic network rules. An `off` entry returns font decisions to
those rules. Reload the file to apply the policy to new requests.

[Per-site switches in uBlock Origin](https://github.com/gorhill/uBlock/wiki/Per-site-switches)

### Scripting by site

Add `no-scripting: example.test on` to stop inline and external scripts
for that top-level site and its subframes. An exact `off` entry can override
an inherited setting. Reload the rules and open a new document to apply the
inline script policy.

### CSP reports by destination

Add `no-csp-reports: reports.example.test on` to suppress browser-generated
CSP report uploads to that destination. Subdomains inherit the decision. An
`off` entry can allow reports to a more specific destination. The protected
page still enforces its original CSP, and ordinary requests to the reporting
host keep their usual rules.

### Large media by site

Add `no-large-media: example.test on` to block uncached HTTP(S) responses
for images, audio and video on that top-level site. An exact `off` entry
can override an inherited rule. The default threshold is 50 KiB. Change it in
Pale Moon's `about:config` using the integer preference
`extensions.dromyuq.largeMediaThresholdKiB`.

At a positive threshold the switch blocks responses at or above the size
reported by the browser from `Content-Length`. A threshold of zero blocks
eligible responses of any size, including responses without a reported length.
XHR and Fetch requests keep their usual policies. Autoplay and temporary
click-to-load controls are outside this subset.

[Per-site switches in uBlock Origin](https://github.com/gorhill/uBlock/wiki/Per-site-switches)

## Developer tools

- **Pale Moon loopback test** runs with Python 3.10+. It uses Windows
  PowerShell on Windows, wmctrl and an EWMH-compatible window manager on
  Linux, and the system `osascript` on macOS.
  It creates separate browser profiles, stages the XPI for filtering scenarios,
  verifies HTTP requests, page execution and the status dialog, and closes
  its own browser processes. A test-only add-on opens the installed status
  dialog and records its displayed labels in the browser matrix. It presses
  **Reload rules** between HTTP checks in the same browser process. The
  scenarios cover valid replacement, failure with retained rules, an empty
  file, and recovery after an invalid startup file. Import scenarios cover
  line classification, the report, request decisions, restart and removal.
  The loopback server also checks literal URL rules against actual script and
  embedded document requests in first-party and third-party page contexts.
  A stylesheet-exclusion case verifies that CSS loads and affects the page
  while other matching subresources are blocked.
  Linux CI compares the network pattern fixture with uBO Core built from the
  uBlock Origin 1.77.4 source tag. The comparison uses the same
  synthetic URL, resource type and source for each test request.
  Pass --filter-list to scan an additional local filter list. Linux CI uses
  EasyList for this check and retains its SHA-256 and aggregate counts.
  Use `--filter-list-only` to run this audit by itself. Add
  `--trust-filter-list-sha256` with a pinned digest to enable trusted
  list features in the disposable browser profile. A digest mismatch
  fails the audit before that profile starts.
  The skip totals distinguish unsupported syntax, conditional directives,
  invalid encodings, and network or cosmetic limits. The syntax breakdown
  groups lines by shape and counts selected network options that appear
  on skipped lines. Each line can contain several options. The presence
  of an option is diagnostic and does not identify the cause of the skip.
  Rule excerpts stay in the disposable profile.
  Pass --import-diagnostics with the built diagnostic executable to verify
  the same list bytes with the native importer. The harness requires an
  exact match between the physical line numbers reported as network limits
  and records aggregate primary causes and generic automaton capacity in
  the matrix. The capacity measurement shows how many candidates rejected
  by the pattern count had enough states available at their rejection
  point. Later admissions can compete for the same states, so this is a
  measurement of headroom under the current limits. Offline replays for
  pattern counts of 192 and 256 report exact native admission totals and
  remaining network count, network state and source-scope rejections.
  The replay results use the same list bytes and leave the browser import
  at its production limits.
  Pass --upgrade-from with an earlier XPI for the same platform to check
  installation of the candidate in the same profile. The Windows and Linux
  x64 jobs pin their baseline from the [v0.1.0 stable release](https://github.com/ttldtor/DromYuq/releases/tag/v0.1.0)
  and record filtering before and after the replacement. The Linux ARM64 and
  macOS jobs test fresh installation. The import
  checks separately verify that imported filters are restored after restart.
  Use --help for inputs, options, output and exit codes.
- **CTest** checks the rules module and links a C consumer to the shared library.
  Run the core test directly from a Release build for the small two-rule timing
  sample. The timing sample covers preparation and repeated native matches.
- **Release asset verification** runs `python cmake/Release.py --help` and
  assembles all five XPIs and `SHA256SUMS` from the browser CI artifacts.
  The verifier checks platform, browser ABI, add-on version and Pale Moon
  version range, and compares the XPI contents with the installed files. Use `--tag` to
  check the manifest version against a release tag. The output directory must
  be new.

Point the loopback test at a Pale Moon executable matching the XPI and a
new evidence directory. Use the [official browser packages](https://www.palemoon.org/download.shtml)
or the endorsed Linux ARM64 build listed under
[contributed builds](https://www.palemoon.org/contributed-builds.shtml).

~~~powershell
python .\tests\palemoon.py --help
$browser = Join-Path (Split-Path $src) 'palemoon\palemoon.exe'
$xpi = Join-Path $build 'DromYuq-0.2.0-Release.xpi'
python .\tests\palemoon.py --browser $browser --xpi $xpi --profiles (Join-Path $build 'profiles') --evidence (Join-Path $build 'evidence')
~~~

For Linux, pass the unpacked `palemoon` executable to `--browser`. For
macOS, pass the executable under the application bundle's `Contents/MacOS`
directory. CI runs the five XPIs in checksum-verified Pale Moon 35.1.0 builds,
with Xvfb and Openbox on Linux. Each job runs automated scenarios with
`--skip-ui` and retains the browser matrix and HTTP log in its evidence
artifact. Run without `--skip-ui` in your desktop session to exercise
the live transitions.

At the live checkpoints in the indicated browser process, open Add-ons Manager
in another tab and disable, then re-enable DromYuq when prompted. Keep the
loopback test page open. The runner navigates that page and validates results
after each transition. Use --skip-ui for the automated portion alone. Browser
console diagnostics for initialization failures are also recorded by the
isolated test's opt-in log. The log captures loopback decisions by resource type
and rule line. It is disabled in ordinary profiles.

- **Native import diagnostics** is built with `BUILD_TESTING=ON`. Run
  `import_diagnostics --help` for its arguments, limits and exit codes.
  `import_diagnostics --stdin` reads one UTF-8 filter list and prints the
  line number and primary admission limit of each skipped native rule as JSON.
  It creates no files. The helper is used by Linux CI and is excluded from
  the XPI package.

## Publishing

Use a tag of the form `vX.Y.Z` for a stable release or `vX.Y.Z-rc.N` for
a release candidate. The tag must point to a commit on `main` and its numeric
version must match the CMake project version. A candidate uses `X.Y.ZpreN`
as its Pale Moon add-on version so the final `X.Y.Z` can supersede it. Put release
notes in `docs/releases/X.Y.Z.md` or `docs/releases/X.Y.Z-rc.N.md` in that
commit. Include applicable changes,
tested Pale Moon versions and platforms, and instructions for updating.
The tag workflow repeats the CI matrix before publishing the qualified
Windows x64, Linux x64, Linux ARM64, macOS Intel and macOS ARM64 XPIs with
`SHA256SUMS`.

Official stable builds use the Add-ons Manager's `em:updateURL` for their
platform. The release workflow publishes the RDF files with the corresponding
XPIs and checksums. Each file names the verified, version-specific XPI and
its SHA-256 digest, along with the Pale Moon compatibility range from that XPI.
The stable update URLs resolve through GitHub's latest stable release.
Release candidates are prereleases and do not carry these update URLs or
publish the stable manifests. A local package only uses the official feed
when configured with both the matching stable `DROMYUQ_RELEASE_TAG` and
`DROMYUQ_STABLE_UPDATES=ON`. Existing installations that lack the update URL
need one manual install of a stable XPI that includes it.
[Pale Moon's Add-ons Manager documentation](https://developer.palemoon.org/addons/site/)
· [GitHub's latest release asset links](https://docs.github.com/en/repositories/releasing-projects-on-github/linking-to-releases)

The HTTP log records requested fixture paths and status codes. The matrix gives
per-resource page events, native decisions and timing observations. All test
requests stay on a loopback server and carry a unique run identifier. Each
successful script returns an independent marker, and the picture must decode to
its expected size. Startup timing uses separate fresh profiles for a baseline
and an XPI installation, measured from process launch to the first HTML request
and the page report. The timing includes disk, browser initialization and HTTP
work, and is suitable as a local observation.
