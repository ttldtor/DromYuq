/* Copyright 2026 ttldtor
 * SPDX-License-Identifier: BSL-1.0
 */

/** @file abi.h
 *  @brief Versioned 64-bit C interface to the native ruleset.
 */

#ifndef DROMYUQ_ABI_H
#define DROMYUQ_ABI_H

#include <stdint.h>

/** @cond INTERNAL_MACROS */
#if defined(_WIN32) && defined(DROMYUQ_BUILD_DLL)
#define DROMYUQ_API __declspec(dllexport)
#elif defined(_WIN32)
#define DROMYUQ_API __declspec(dllimport)
#else
#define DROMYUQ_API __attribute__((visibility("default")))
#endif

#ifdef __cplusplus
#define DROMYUQ_NOEXCEPT noexcept
extern "C" {
#else
#define DROMYUQ_NOEXCEPT
#endif

/** @endcond */

/** Opaque ruleset, allocated and released by the same library. */
typedef struct DromYuqRules DromYuqRules;

/** Values used in int32_t status and decision fields. */
enum DromYuqResult {
  DROMYUQ_OK = 0,        /**< Successful operation. */
  DROMYUQ_NO_MATCH = 0,  /**< No effective rule. */
  DROMYUQ_BLOCK = 1,     /**< Cancel the request. */
  DROMYUQ_EXCEPTION = 2, /**< Allow by exception. */
  DROMYUQ_INVALID = -1,  /**< Invalid argument or size. */
  DROMYUQ_BAD_RULE = -2, /**< Invalid ruleset line. */
  DROMYUQ_INTERNAL = -3, /**< Native exception or allocation failure. */
  DROMYUQ_INDETERMINATE =
    -4 /**< Contextual regex matching exhausted its budget. */
};

/** Flags for compiling a procedural text regular expression. */
enum DromYuqTextRegexFlag {
  DROMYUQ_TEXT_REGEX_IGNORE_CASE =
    1 /**< Enable ASCII case-insensitive matching. */
};

/** Values used in the uint32_t resource field. */
enum DromYuqResource {
  DROMYUQ_SCRIPT = 1,      /**< Script subresource. */
  DROMYUQ_IMAGE = 2,       /**< Image subresource. */
  DROMYUQ_SUBDOCUMENT = 3, /**< Frame document in contextual matching only. */
  DROMYUQ_STYLESHEET = 4,  /**< CSS stylesheet in contextual matching only. */
  DROMYUQ_XMLHTTPREQUEST = 5, /**< XHR or Fetch in contextual matching only. */
  DROMYUQ_POPUP = 6, /**< Verified initial popup navigation, contextual only. */
  DROMYUQ_MEDIA = 7, /**< HTTP media request in contextual matching only. */
  DROMYUQ_DOCUMENT =
    8, /**< Explicit top-level HTTP(S) document, contextual only. */
  DROMYUQ_FONT = 9,         /**< HTTP remote font request, contextual only. */
  DROMYUQ_GENERICHIDE = 10, /**< Synthetic generic-hiding exception lookup. */
  DROMYUQ_SPECIFICHIDE = 11, /**< Synthetic specific-hiding exception lookup. */
  DROMYUQ_OBJECT = 12,       /**< Embedded object or its subrequest, contextual only. */
  DROMYUQ_PING = 13,         /**< HTTP anchor ping or Beacon request, contextual only. */
  DROMYUQ_WEBSOCKET = 14,    /**< WebSocket handshake with its logical URL, contextual only. */
  DROMYUQ_OTHER = 15,        /**< Other HTTP resource requests, contextual only. */
  DROMYUQ_INLINE_SCRIPT = 16, /**< Explicit inline-script document context. */
  DROMYUQ_INLINE_FONT = 17,   /**< Explicit inline-font document context. */
  DROMYUQ_POPUNDER = 18       /**< Verified popunder navigation, contextual only. */
};

/** Values used in the uint32_t party field of contextual matching. */
enum DromYuqParty {
  DROMYUQ_PARTY_UNKNOWN = 0, /**< The initiator relationship is unavailable. */
  DROMYUQ_PARTY_FIRST = 1,   /**< The request belongs to the initiating site. */
  DROMYUQ_PARTY_THIRD = 2    /**< The request belongs to another site. */
};

/** Values written for physical lines by the filter import functions. */
enum DromYuqImportDisposition {
  DROMYUQ_IMPORT_IGNORED = 0,     /**< Blank, comment, or known list header. */
  DROMYUQ_IMPORT_IMPORTED = 1,    /**< Supported rule was compiled. */
  DROMYUQ_IMPORT_UNSUPPORTED = 2, /**< Unsupported pattern or option. */
  DROMYUQ_IMPORT_DIRECTIVE = 3,   /**< Directive or conditional section. */
  DROMYUQ_IMPORT_INVALID = 4,     /**< Invalid UTF-8, NUL, or bare CR. */
  DROMYUQ_IMPORT_LIMIT =
    5, /**< Pattern or cancellation exceeds import limits. */
  DROMYUQ_IMPORT_CANCELLED =
    7, /**< All supported atoms canceled before compilation. */
  DROMYUQ_IMPORT_BADFILTER =
    8 /**< Accepted compile-time cancellation control. */
};

/** Values written by dromyuqPreparseFilters for each physical line. */
enum DromYuqPreparseDisposition {
  DROMYUQ_PREPARSE_IGNORED = 0,   /**< Blank, comment, or known header. */
  DROMYUQ_PREPARSE_RULE = 1,      /**< Active candidate before grammar validation. */
  DROMYUQ_PREPARSE_INCLUDE = 2,   /**< Active include directive with an argument. */
  DROMYUQ_PREPARSE_DIRECTIVE = 3, /**< Directive or inactive line. */
  DROMYUQ_PREPARSE_INVALID = 4    /**< Invalid UTF-8, NUL, or bare CR. */
};

/**
 * Classify physical lines using the filter import conditional environment.
 * @param bytes Borrowed input bytes; null is allowed only when size is zero.
 * @param size Input length, at most 8 MiB.
 * @param dispositions Writable non-overlapping storage; null only for empty input and zero capacity.
 * @param capacity Available disposition bytes, at least one per physical line.
 * @param lines Required writable count; cleared on failure.
 * @return DROMYUQ_OK on success or DROMYUQ_INVALID on invalid input or capacity.
 * Input and output buffers must be readable or writable for their declared sizes and must not alias.
 * At most 250000 lines are accepted. No input buffers are retained and no files are read.
 */
DROMYUQ_API int32_t dromyuqPreparseFilters(const uint8_t *bytes, uint32_t size, uint8_t *dispositions,
                                           uint32_t capacity, uint32_t *lines) DROMYUQ_NOEXCEPT;

/**
 * Report the layout and semantics of the exported C interface.
 * @return ABI version, currently 1.
 */
DROMYUQ_API uint32_t dromyuqAbiVersion(void) DROMYUQ_NOEXCEPT;

/**
 * Append an owning ASCII text regex to a live ruleset before publication.
 * Programs use the existing bounded NFA, with the same supported ASCII grammar.
 * This mutation requires exclusive access to the handle. Finish all additions
 * before publishing the handle to network or text matchers. No addition may
 * overlap another addition, any handle query/match, or release. A failed call
 * preserves all earlier programs, their indices and the existing network rules.
 * @param rules Live owning handle returned by a creation/import function.
 * @param pattern Required readable buffer borrowed only for this call. Contains
 * the exact regex body without delimiters, flags or a terminator. It may have
 * size 0. No pointer is retained after this call.
 * @param size Pattern length in bytes, excluding any terminator. The existing
 * compiler accepts at most 256 ASCII bytes and bounded syntax/nesting/repeats.
 * @param flags Zero for case-sensitive matching, or bit 0
 * DROMYUQ_TEXT_REGEX_IGNORE_CASE. Other bits are invalid.
 * @param index Required writable output. Receives the zero-based program index
 * on success, zero on failure. Must not alias pattern, rules or their storage.
 * @return OK on success; BAD_RULE for unsupported/malformed patterns or the
 * per-handle cap of 64 programs and 4096 total states; INVALID for null
 * required pointers or unsupported flags; INTERNAL on native
 * exception/allocation failure. The owning handle releases every program
 * through dromyuqRelease.
 */
DROMYUQ_API int32_t dromyuqAddTextRegex(DromYuqRules *rules,
                                        const char *pattern, uint32_t size,
                                        uint32_t flags,
                                        uint32_t *index) DROMYUQ_NOEXCEPT;

/**
 * Search ASCII text using an already compiled procedural text regex.
 * This call allocates no storage and retains no pointers. A published handle
 * supports concurrent read-only matches with independent outputs and budgets.
 * An addition or release must never overlap matching. The caller must keep the
 * owning handle and all borrowed buffers live until this synchronous call ends.
 * @param rules Live borrowed ruleset handle with completed program additions.
 * @param index Zero-based index returned by dromyuqAddTextRegex for this
 * handle.
 * @param text Required readable ASCII buffer borrowed only during this call.
 * May contain zero bytes. A null pointer is invalid even with size 0.
 * @param size Text length in bytes, excluding any terminator, at most 17000.
 * @param budget Required writable remaining state-visit budget, from 0 through
 * 1000000. Receives the unused remainder after matching. A zero input budget is
 * valid and returns INDETERMINATE. Invalid arguments preserve its incoming
 * value. Callers may share the remainder across sequential matches and scopes.
 * @param matched Required writable output. Receives 1 on match, 0 on no match
 * or any failure. Outputs must not alias each other, text or handle storage.
 * @return OK for a definitive Boolean outcome; INDETERMINATE for exhausted
 * budget; INVALID for null pointers, invalid index/budget, non-ASCII text or
 * oversized input. Callers must fail open when exhaustion leaves a possible
 * exception unchecked. No release may overlap this call.
 */
DROMYUQ_API int32_t dromyuqMatchTextRegex(const DromYuqRules *rules,
                                          uint32_t index, const char *text,
                                          uint32_t size, uint32_t *budget,
                                          int32_t *matched) DROMYUQ_NOEXCEPT;

/**
 * Report which cosmetic exception kinds were compiled into this ruleset.
 * The caller may query once after import and skip unused synthetic contexts.
 * Only accepted rules count; skipped scope and pattern limits add no bits.
 * This call allocates no storage, retains no buffers and mutates no state.
 * @param rules Live borrowed ruleset handle, or null.
 * @return Bit 0 for generic hiding, bit 1 for specific hiding, both bits for
 *         elemhide, or zero for null and lists without cosmetic exceptions.
 */
DROMYUQ_API uint32_t dromyuqCosmeticExceptions(const DromYuqRules *rules)
  DROMYUQ_NOEXCEPT;

/** Report the explicit inline policy types adopted by this immutable ruleset.
 * @param rules Live borrowed ruleset, or null.
 * @return Bit 0 for inline script, bit 1 for inline font, or zero.
 */
DROMYUQ_API uint32_t dromyuqInlinePolicyTypes(const DromYuqRules *rules) DROMYUQ_NOEXCEPT;

/**
 * Build an immutable ruleset from UTF-8.
 * @param bytes Input buffer borrowed for this call. Null is valid with size 0.
 * @param size Input length in bytes, excluding any terminator, at most 65536.
 * @param rules Required writable output. Receives an owning handle on success,
 *              null on failure. The incoming value is ignored.
 * @param line Required writable output. Receives the one-based bad line, or 0.
 * @return Status from DromYuqResult. Outputs must not alias each other or
 * input.
 */
DROMYUQ_API int32_t dromyuqCreate(const char *bytes, uint32_t size,
                                  DromYuqRules **rules,
                                  uint32_t *line) DROMYUQ_NOEXCEPT;

/**
 * Import the supported host-rule subset of a UTF-8 filter list. Unsupported
 * lines are skipped, with their original physical line numbers preserved.
 * Blank lines and comments are ignored. Conditional sections and include
 * directives are skipped without evaluation. Regex and path rules are skipped.
 * @param bytes Input borrowed for this call. Null is valid only with size 0.
 * @param size Input length in bytes, excluding any terminator, at most 8388608.
 * @param dispositions Writable byte array with an entry for every physical
 * input line. Null is valid only with size and capacity 0. Successful calls
 * write one DromYuqImportDisposition
 * value per physical line, beginning at index 0. Other entries are untouched.
 * @param capacity Length of dispositions in bytes. Must hold the physical line
 * count, which is at most 250000. A BOM-only input counts as one ignored line.
 * @param rules Required writable output. Receives an owning handle on success,
 * or null on failure. The incoming value is ignored. Release with
 * dromyuqRelease before unloading this library.
 * @param lines Required writable output. Receives the number of classified
 * physical lines on success, or zero on failure. A final LF adds no extra line.
 * @return DROMYUQ_OK on success, DROMYUQ_INVALID for invalid arguments, byte or
 * line limits, or insufficient disposition capacity,
 * or DROMYUQ_INTERNAL for allocation failure. On error, any disposition values
 * already written must be ignored. All supplied nonnull output pointers must
 * be writable. No input or output buffers may alias one another. The result
 * owns its parsed values and retains no supplied buffers. An empty input
 * creates an empty ruleset with lines 0. Existing handles remain valid.
 */
DROMYUQ_API int32_t dromyuqImportHosts(const char *bytes, uint32_t size,
                                       uint8_t *dispositions, uint32_t capacity,
                                       DromYuqRules **rules,
                                       uint32_t *lines) DROMYUQ_NOEXCEPT;

/**
 * Import host filters and conservative case-insensitive ASCII URL patterns.
 * Existing host filters and literal patterns retain their optimized indexes.
 * Literal patterns begin with
 * a slash, question mark, ampersand, hyphen, http:// or https://. Path
 * fragments containing a slash may also begin with an ASCII letter, digit,
 * underscore or period. Patterns have at least three characters including a
 * letter or digit. Letters, digits and URL
 * punctuation . _ - ~ : / ? & = % + , ; and at-sign are accepted.
 * A leading or trailing single pipe anchors a URL pattern to that end of the
 * complete URL. A leading double pipe requires a complete literal hostname
 * at the authority's hostname or a DNS label suffix, followed by slash, caret,
 * or an explicit colon/port. Hostname wildcards and bare double-pipe hostname
 * patterns without a following boundary are skipped. Userinfo, path and query
 * text cannot act as the hostname. A literal slash after the hostname does not
 * skip an explicit port. A caret consumes one character other than an ASCII
 * letter, digit, underscore, period, hyphen or percent, or matches URL end.
 * An asterisk matches any run of bytes, including an empty run. After removing
 * anchors and leading asterisks, ordinary URL patterns require the same safe
 * initial forms as literals. Slash-delimited ASCII regex forms support a
 * bounded subset of regular expressions, including explicitly popup-only
 * regex rules. Other metacharacters, bare words and
 * extended filters are skipped. Fixed domain-anchored URL patterns use a
 * separate index for up to 4096 rules and 256 KiB of pattern text per list.
 * These patterns contain no wildcard and have at most one caret, at the end of
 * the body. Scoped rules share the same budget. Other extended patterns keep
 * their separate wildcard budgets. Options accept first-party and third-party
 * conditions, the 1p and 3p aliases, and combinations of script, image,
 * subdocument, stylesheet, xmlhttprequest, media, font, object, ping and explicit
 * popup/document, including frame, css, xhr, object-subrequest and doc aliases. A tilde excludes
 * an ordinary resource type. With only exclusions, the base set is all ordinary
 * HTTP types, excluding popup and document. Navigation requires a positive
 * popup or document/doc option, which may be mixed with other positive types.
 * The two navigation types are distinct. Negated navigation and positive
 * navigation mixed with negated HTTP type options are unsupported. Cosmetic
 * exceptions accept ghide/generichide, shide/specifichide and ehide/elemhide
 * for both kinds. They require two leading at-signs and match only GENERICHIDE
 * and SPECIFICHIDE synthetic contexts. Party and domain options remain
 * available. Negations, overlapping aliases and mixtures with network or
 * navigation resource options are unsupported. Accepted cosmetic exception
 * lines retain IMPORTED disposition 1 and never affect HTTP requests. Rules
 * without a resource option apply to scripts, images, media, fonts, objects and pings.
 * Prefixing a pattern with two at-signs creates an exception. The important
 * option gives an imported block priority over static exceptions and still
 * returns DROMYUQ_BLOCK. A tilde reverses
 * a party condition. A condition for one party requires known context. Both
 * parties together are equivalent to an unqualified rule. The strict1p and
 * strict3p options compare exact hostnames independently of the supplied party.
 * Both together impose no strict condition. A single strict condition requires
 * a valid source host. One from= or domain= scopes the initiating document and
 * one to= option restricts
 * the destination hostname; if both sides are present, both must match. Their nonempty
 * pipe-separated entries are ASCII DNS names or exact IPv4 addresses, with
 * optional tilde exclusions. Names match DNS label suffixes; any matching
 * exclusion vetoes the scope. Entries are case-insensitive. Empty entries,
 * schemes, ports, Unicode, regex and entity domains, and repeated source-domain
 * options are unsupported. Source-scoped rules require dromyuqMatchWithSite and a
 * valid source host. Destination-only rules also use dromyuqMatchWithContext. The
 * denyallow= option exempts destination hostnames, requires from= or domain=,
 * and takes unnegated entries under the same scope limit. The
 * nonnegated, valueless badfilter option may occur only once. It cancels equal
 * compiled atoms before building indexes, regardless of source order. Explicit
 * types cancel independently; typeless rules, action realms, party conditions
 * and negative-type units are distinct. Signed domain entries are sorted with
 * duplicate multiplicity preserved for cancellation identity. Existing matcher
 * domain normalization is unchanged. Supported ASCII patterns follow pinned
 * uBO 1.77.4 normalization and are bounded to 1024 normalized bytes for
 * cancellation; unsupported control shapes are skipped. Scoped just-origin
 * HTTP(S) prefix controls are unsupported; ordinary rules retain their matching
 * behavior and cannot be canceled. The temporary table holds at most 4096
 * distinct identities and 1 MiB of serialized keys, plus container overhead and
 * per-line temporaries. Excess controls receive LIMIT and have no effect.
 * Controls do not consume runtime index budgets. Fully canceled rows receive
 * CANCELLED; partial survivors keep IMPORTED and their original physical line.
 * Accepted controls receive BADFILTER and never become runtime exceptions or
 * blocking rules.
 * @param bytes Input borrowed for this call. Null is valid only with size 0.
 * @param size Input bytes excluding a terminator, at most 8388608.
 * @param dispositions Writable byte array with capacity for each physical
 * input line. Receives DromYuqImportDisposition values. Null is allowed only
 * when size and capacity are both zero. Other entries are untouched.
 * @param capacity Length of dispositions in bytes. Must hold the physical line
 * count, which is at most 250000. A BOM-only file has one ignored line.
 * @param rules Required writable output. Receives a newly owned ruleset on
 * success, or null on error. Release it with dromyuqRelease before unloading
 * the library. Existing handles remain valid.
 * @param lines Required writable output. Receives the number of classified
 * physical lines, or zero on error. A final LF adds no additional line.
 * @return DROMYUQ_OK on success, DROMYUQ_INVALID for invalid inputs or total
 * limits, or DROMYUQ_INTERNAL on allocation failure. Ignore dispositions on
 * error. No buffers may alias. Literal patterns over 4096 bytes, or exceeding
 * the 262144 combined literal-byte index budget, receive DROMYUQ_IMPORT_LIMIT.
 * The separate anchor/wildcard automata accept at most 192 patterns, with at
 * most 256 body bytes per pattern and 4096 combined body-byte-plus-one states.
 * Excess supported patterns receive DROMYUQ_IMPORT_LIMIT, preserving their
 * physical source positions. These budgets do not consume the literal budget.
 * A bare star pattern requires a hostname scope and uses the network budget.
 * A separate late reserve accepts up to 16 unscoped ping-only star patterns.
 * Up to 256 eligible overflow rules with a source scope and explicit types
 * match without automaton states when their source scope is selected.
 * The primary hostname-scope index accepts up to 160 combined raw source,
 * destination and denyallow entries per rule and 448 groups. Groups exceeding
 * 64 normalized entries share an additional budget of 4096 memberships.
 * A separate late reserve accepts up to four eligible fixed-host exceptions
 * with source-only scopes, with a combined budget of 512 memberships and
 * 16 KiB of hostname bytes. It requires a complete cancellation prepass
 * within 16 controls and 128 KiB of identity bytes.
 * Supported rows exceeding applicable bounds receive DROMYUQ_IMPORT_LIMIT.
 * Reordered or repeated entries in an accepted option
 * share the same normalized scope. Literal and automaton budgets are global
 * across unscoped and scoped rules. Supported conditional expressions select
 * active branches before import. Include directives remain skipped. Borrowed buffers are consumed
 * synchronously and never retained. The bounded literal index uses at most
 * approximately 33 MiB on the supported x64 targets, with approximately 4 MiB
 * of temporary index-building storage, in addition to the input text and parsed
 * rules. Lists with explicit navigation or cosmetic-exception literals add lazy
 * sparse output metadata. Its payload bound is
 * 4*(262144+898) + 64*floor(262144/3) = 6644552 bytes (approximately 6.34 MiB)
 * at the shared literal-byte cap, excluding allocator overhead. Lists without
 * such literals allocate no sparse output payload.
 * HTTP trie nodes remain at most 124 bytes; explicit/type mixes share trie
 * states instead of duplicating their
 * pattern. Network wildcard automata use less than 1.01 MiB of live payload on x64,
 * excluding allocator metadata and spare container capacity. Hostname-indexed
 * automata are limited across the complete destination suffix chain and all
 * hostname scopes. Matching
 * uses bounded bitsets without regex
 * backtracking, per-request allocation or mutable caches. Its worst-case scan
 * is linear in URL length times the bounded number of automaton words and
 * patterns. The combined hostname index payload is bounded by approximately 12.8 MiB
 * ((448 * 64 + 4096) * (152 + 255) bytes), excluding temporary scope metadata,
 * allocator overhead and
 * spare container capacity. Each selected scope reuses the bounded
 * host/literal/automaton indexes. At most 448 scoped URL scans are possible;
 * positive scopes usually select only the sets indexed for the actual source
 * hostname.
 */
DROMYUQ_API int32_t dromyuqImportFilters(const char *bytes, uint32_t size,
                                         uint8_t *dispositions,
                                         uint32_t capacity,
                                         DromYuqRules **rules,
                                         uint32_t *lines) DROMYUQ_NOEXCEPT;

/**
 * Evaluate one request without retaining any buffers. Multiple matches may
 * read the same live handle concurrently. Release must not overlap any match.
 * @param rules Live borrowed ruleset handle.
 * @param scheme Canonical lowercase HTTP or HTTPS scheme; borrowed UTF-8.
 * @param schemeSize Scheme length in bytes, 1 to 5.
 * @param host Canonical ASCII host without port; borrowed.
 * @param hostSize Host length in bytes, 1 to 254.
 * @param path UTF-8 path and query, without fragment; borrowed.
 * @param pathSize Path length in bytes, 1 to 16384.
 * @param resource DROMYUQ_SCRIPT or DROMYUQ_IMAGE. Other values, including
 * contextual-only frame, CSS, XHR, popup, media, document, font, object, ping, WebSocket and synthetic
 * cosmetic types, pass through in this legacy entry point.
 * @param decision Required writable output. A nonnegative DromYuqResult
 * decision.
 * @param line Required writable output. One-based effective rule line or 0.
 * @return Status from DromYuqResult. Callers must allow on error. Input strings
 *         need no terminators and must be readable for their full declared
 *         lengths. Required buffers must be nonnull and outputs must not alias
 *         input or each other. Unsupported contexts pass through.
 */
DROMYUQ_API int32_t dromyuqMatch(const DromYuqRules *rules, const char *scheme,
                                 uint32_t schemeSize, const char *host,
                                 uint32_t hostSize, const char *path,
                                 uint32_t pathSize, uint32_t resource,
                                 int32_t *decision,
                                 uint32_t *line) DROMYUQ_NOEXCEPT;

/**
 * Evaluate a request using optional full URL and initiating-site context.
 * The ownership, buffer readability and concurrency contracts of dromyuqMatch
 * also apply. No buffers are retained and no storage is allocated.
 * @param rules Live borrowed ruleset handle.
 * @param scheme Lowercase http/https, or ws/wss for WebSocket; borrowed UTF-8.
 * @param schemeSize Scheme length in bytes, 1 to 5.
 * @param host Canonical ASCII host without port; borrowed.
 * @param hostSize Host length in bytes, 1 to 254.
 * @param path UTF-8 path and query, excluding fragments; borrowed.
 * @param pathSize Path length in bytes, 1 to 16384.
 * @param resource A DromYuqResource value. Other values pass through.
 * @param url Full canonical escaped ASCII URL consistent with the URI
 * components. Null is allowed with urlSize 0. No fragment is permitted.
 * @param urlSize URL length in bytes, excluding a terminator. An empty,
 * invalid or overlong URL disables literal and network-pattern matching while
 * host rules remain applicable. Lengths above 17000 are not read.
 * @param party A DromYuqParty value. Unknown context excludes only rules that
 * require third-party requests.
 * @param decision Required writable output. Effective nonnegative decision,
 * or DROMYUQ_NO_MATCH on error.
 * @param line Required writable output. Earliest physical source line of the
 * effective category, or zero. Exceptions have priority over blocking rules.
 * @return DROMYUQ_OK on success, or DROMYUQ_INVALID for invalid argument
 * pointers, URI sizes or party values. Nonnull output fields are cleared even
 * when another required pointer is null. Callers must allow on error.
 */
DROMYUQ_API int32_t dromyuqMatchWithContext(
  const DromYuqRules *rules, const char *scheme, uint32_t schemeSize,
  const char *host, uint32_t hostSize, const char *path, uint32_t pathSize,
  uint32_t resource, const char *url, uint32_t urlSize, uint32_t party,
  int32_t *decision, uint32_t *line) DROMYUQ_NOEXCEPT;

/**
 * Evaluate a request with an authoritative initiating document hostname.
 * Parameters through party have the dromyuqMatchWithContext meaning and
 * lifetime. The same ownership, concurrency and no-alias contracts apply.
 * @param rules Live borrowed ruleset handle.
 * @param scheme Lowercase http/https, or ws/wss for WebSocket; borrowed.
 * @param schemeSize Scheme length in bytes, 1 to 5.
 * @param host Canonical ASCII request host without port; borrowed.
 * @param hostSize Request host length in bytes, 1 to 254.
 * @param path UTF-8 request path and query, excluding fragments; borrowed.
 * @param pathSize Path length in bytes, 1 to 16384.
 * @param resource A DromYuqResource value; other values pass through.
 * @param url Borrowed escaped full URL, consistent with components.
 * Null is allowed with urlSize 0.
 * @param urlSize URL byte length; empty or overlong URLs disable URL patterns.
 * Lengths above 17000 are not read, while host rules remain applicable.
 * @param party A DromYuqParty value; unknown excludes third-party rules.
 * @param sourceHost Borrowed authoritative ASCII source hostname, without
 * scheme, path or port. Null is allowed only with sourceHostSize 0.
 * @param sourceHostSize Source hostname length in bytes. Empty, malformed or
 * lengths above 254 mean unknown source: only rules scoped to a source host are
 * suppressed. Lengths above 254 are not read. A trailing DNS root dot is
 * normalized. This value never changes the explicitly supplied party.
 * @param decision Required writable effective decision; cleared on error.
 * @param line Required writable earliest effective physical line; cleared on
 * error. Important blocks precede exceptions, which precede ordinary blocks.
 * @return DROMYUQ_OK on success or DROMYUQ_INVALID for invalid required
 * pointers, URI sizes, party values or a null sourceHost with nonzero size.
 * All nonnull output fields are cleared even when another argument is invalid.
 * No buffers are retained and no storage is allocated during matching.
 * The legacy dromyuqMatch entry point applies only unscoped rules.
 */
DROMYUQ_API int32_t dromyuqMatchWithSite(
  const DromYuqRules *rules, const char *scheme, uint32_t schemeSize,
  const char *host, uint32_t hostSize, const char *path, uint32_t pathSize,
  uint32_t resource, const char *url, uint32_t urlSize, uint32_t party,
  const char *sourceHost, uint32_t sourceHostSize, int32_t *decision,
  uint32_t *line) DROMYUQ_NOEXCEPT;

/** Evaluate a request with an initiating hostname and a borrowed HTTP method.
 * The ownership, bounds, concurrency and no-alias contracts of
 * dromyuqMatchWithSite apply to both the request and its method.
 * @param rules Live borrowed ruleset handle.
 * @param scheme Canonical HTTP, HTTPS, WS or WSS scheme in lowercase.
 * @param schemeSize Scheme byte count.
 * @param host Canonical ASCII request hostname without port.
 * @param hostSize Request hostname byte count.
 * @param path UTF-8 path and query without fragment.
 * @param pathSize Path and query byte count.
 * @param resource A DromYuqResource value.
 * @param url Full escaped URL consistent with the scheme and hostname.
 * @param urlSize URL byte count, zero when url is null.
 * @param party A DromYuqParty value.
 * @param sourceHost Authoritative initiating hostname, or null if unknown.
 * @param sourceHostSize Source hostname byte count.
 * @param method Borrowed method bytes, or null if methodSize is zero.
 * @param methodSize Method byte count. Values over 16 are treated as unknown
 * without reading method. Recognized methods are GET, HEAD, POST, PUT,
 * DELETE, CONNECT, OPTIONS and PATCH in all-uppercase or all-lowercase
 * spelling. Unknown methods do not match a method-scoped rule.
 * @param decision Required writable effective decision, cleared on error.
 * @param line Required writable one-based effective physical line, cleared on error.
 * @return DROMYUQ_OK for a valid request or DROMYUQ_INVALID for invalid inputs,
 * including a null method with nonzero size.
 */
DROMYUQ_API int32_t dromyuqMatchWithSiteAndMethod(const DromYuqRules *rules, const char *scheme, uint32_t schemeSize,
                                                  const char *host, uint32_t hostSize, const char *path,
                                                  uint32_t pathSize, uint32_t resource, const char *url,
                                                  uint32_t urlSize, uint32_t party, const char *sourceHost,
                                                  uint32_t sourceHostSize, const char *method, uint32_t methodSize,
                                                  int32_t *decision, uint32_t *line) DROMYUQ_NOEXCEPT;

/** Evaluate a request with an authoritative public-suffix-derived source entity.
 * The ownership, bounds, concurrency and no-alias contracts of
 * dromyuqMatchWithSite apply to both the request and its method.
 * @param rules Live borrowed ruleset handle.
 * @param scheme Canonical HTTP, HTTPS, WS or WSS scheme in lowercase.
 * @param schemeSize Scheme byte count.
 * @param host Canonical ASCII request hostname without port.
 * @param hostSize Request hostname byte count.
 * @param path UTF-8 path and query without fragment.
 * @param pathSize Path and query byte count.
 * @param resource A DromYuqResource value.
 * @param url Full escaped URL consistent with the scheme and hostname.
 * @param urlSize URL byte count, zero when url is null.
 * @param party A DromYuqParty value.
 * @param sourceHost Authoritative initiating hostname, or null if unknown.
 * @param sourceHostSize Source hostname byte count.
 * @param sourceEntity Borrowed ASCII source hostname with its public suffix removed, without wildcard.
 * A malformed
 * value suppresses entity matching while retaining ordinary hostname matching.
 * @param sourceEntitySize Entity byte
 * count. Values over 254 are unknown without reading the buffer.
 * @param method Borrowed method bytes, or null if
 * methodSize is zero.
 * @param methodSize Method byte count. Values over 16 are treated as unknown
 * without reading method. Recognized methods are GET, HEAD, POST, PUT,
 * DELETE, CONNECT, OPTIONS and PATCH in all-uppercase or all-lowercase
 * spelling. Unknown methods do not match a method-scoped rule.
 * @param decision Required writable effective decision, cleared on error.
 * @param line Required writable one-based effective physical line, cleared on error.
 * @return DROMYUQ_OK for a valid request or DROMYUQ_INVALID for invalid inputs,
 * including a null method or sourceEntity with nonzero corresponding size.
 */
DROMYUQ_API int32_t dromyuqMatchWithSiteAndMethodAndSourceEntity(
  const DromYuqRules *rules, const char *scheme, uint32_t schemeSize, const char *host, uint32_t hostSize,
  const char *path, uint32_t pathSize, uint32_t resource, const char *url, uint32_t urlSize, uint32_t party,
  const char *sourceHost, uint32_t sourceHostSize, const char *sourceEntity, uint32_t sourceEntitySize,
  const char *method, uint32_t methodSize, int32_t *decision, uint32_t *line) DROMYUQ_NOEXCEPT;

/** Match an opaque popup URL with an authoritative source hostname.
 * @param rules Live borrowed ruleset.
 * @param url Borrowed ASCII about:blank or nonempty blob:, javascript: or data: URL.
 * @param urlSize URL byte count, from 1 through 17000.
 * @param sourceHost Borrowed authoritative ASCII source hostname, without port.
 * @param sourceHostSize Source hostname byte count, from 1 through 254.
 * @param decision Required writable output, cleared on error.
 * @param line Required writable source line, cleared on error.
 * @return DROMYUQ_OK, DROMYUQ_INVALID, or DROMYUQ_INDETERMINATE.
 * Buffers must not alias, are borrowed only during this call, and must be readable
 * or writable for the supplied lengths. Invalid URL or source syntax does not match.
 */
DROMYUQ_API int32_t dromyuqMatchPopupURL(const DromYuqRules *rules, const char *url, uint32_t urlSize,
                                         const char *sourceHost, uint32_t sourceHostSize, int32_t *decision,
                                         uint32_t *line) DROMYUQ_NOEXCEPT;

/**
 * Release one owned handle and all appended text programs after their final
 * use, before unloading the library. All concurrent matches and additions must
 * have completed before release.
 * @param rules Handle from dromyuqCreate, or null. A released handle is
 * invalid.
 */
DROMYUQ_API void dromyuqRelease(DromYuqRules *rules) DROMYUQ_NOEXCEPT;

#ifdef __cplusplus
}
#endif

#undef DROMYUQ_NOEXCEPT
#undef DROMYUQ_API

#endif
