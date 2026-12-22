// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0

module;

#include <algorithm>
#include <array>
#include <bit>
#include <bitset>
#include <cstdint>
#include <expected>
#include <functional>
#include <iterator>
#include <limits>
#include <map>
#include <optional>
#include <span>
#include <string>
#include <string_view>
#include <vector>

export module dromyuq.rules;

import dromyuq.regex;

export namespace dromyuq {

/// Maximum serialized size of a complete ruleset in bytes.
inline constexpr std::size_t MAX_RULE_BYTES = 64 * 1024;
/// Maximum serialized size of a filter list imported from UTF-8, in bytes.
inline constexpr std::size_t MAX_IMPORT_BYTES = 8 * 1024 * 1024;
/// Maximum number of physical lines in one imported filter list.
inline constexpr std::uint32_t MAX_IMPORT_LINES = 250000;
/// Maximum path and query length in bytes.
inline constexpr std::size_t MAX_PATH_BYTES = 16 * 1024;
/// Maximum DNS name length with a trailing root dot.
inline constexpr std::size_t MAX_HOST_BYTES = 254;
/// Maximum full escaped HTTP(S) URL length accepted by fragment matching.
inline constexpr std::size_t MAX_URL_BYTES = 17000;
/// Maximum byte length of one imported literal URL pattern.
inline constexpr std::size_t MAX_FRAGMENT_BYTES = 4096;
/// Sum of accepted literal pattern lengths, bounding the matching index.
inline constexpr std::size_t MAX_FRAGMENT_INDEX_BYTES = 256 * 1024;
/// Maximum body length of one anchored or wildcard network pattern.
inline constexpr std::size_t MAX_NETWORK_PATTERN_BYTES = 256;
/// Maximum number of patterns in the bounded network automaton layer.
inline constexpr std::size_t MAX_NETWORK_PATTERNS = 192;
/// Reservation for late generic rules within the shared state budget.
inline constexpr std::size_t MAX_LATE_GENERIC_PATTERNS = 16;
/// Maximum source-scoped typed wildcard rules outside the automaton.
inline constexpr std::size_t MAX_SCOPED_TYPED_WILDCARDS = 256;
/// Separate late reserve for unscoped ping-only wildcard rules.
inline constexpr std::size_t MAX_PING_WILDCARDS = 16;
/// Sum of network token and accepting states, independent of literal indexing.
inline constexpr std::size_t MAX_NETWORK_STATES = 4096;
/// Stored hostname-indexed automata across all scopes.
inline constexpr std::size_t MAX_KEYED_NETWORK_PATTERNS = 256;
/// Raw state charge for stored hostname-indexed automata.
inline constexpr std::size_t MAX_KEYED_NETWORK_STATES = 9216;
/// Additional stored hostname-keyed automata admitted after existing import phases.
inline constexpr std::size_t MAX_LATE_KEYED_NETWORK_PATTERNS = 320;
/// Additional raw states available to late hostname-keyed automata.
inline constexpr std::size_t MAX_LATE_KEYED_NETWORK_STATES = 16 * 1024;
/// Selected hostname-indexed automata across the hostname suffix chain.
inline constexpr std::size_t MAX_KEYED_REQUEST_PATTERNS = 16;
/// Raw state charge for selected hostname-indexed automata.
inline constexpr std::size_t MAX_KEYED_REQUEST_STATES = 768;
/// Stored wildcard automata that start from a complete first hostname label.
inline constexpr std::size_t MAX_LABEL_NETWORK_PATTERNS = 48;
/// Raw state charge for first-label wildcard automata across all scopes.
inline constexpr std::size_t MAX_LABEL_NETWORK_STATES = 1280;
/// Additional wildcard automata indexed by a mandatory hostname label or label prefix.
inline constexpr std::size_t MAX_EXTRA_LABEL_NETWORK_PATTERNS = 32;
/// Raw state charge for wildcard automata admitted after the first-label limit.
inline constexpr std::size_t MAX_EXTRA_LABEL_NETWORK_STATES = 1024;
/// Stored scheme-delimiter wildcard automata across all scopes.
inline constexpr std::size_t MAX_SCHEME_WILDCARD_PATTERNS = 64;
/// Raw state charge for scheme-delimiter wildcard automata.
inline constexpr std::size_t MAX_SCHEME_WILDCARD_STATES = 2048;
/// Additional unscoped generic automata selected by a mandatory literal after the generic budget is full.
inline constexpr std::size_t MAX_INDEXED_OVERFLOW_PATTERNS = 64;
/// Raw state charge for indexed generic overflow.
inline constexpr std::size_t MAX_INDEXED_OVERFLOW_STATES = 2048;
/// Popup-only indexed overflow slots within the shared raw-state budget.
inline constexpr std::size_t MAX_POPUP_INDEXED_OVERFLOW_PATTERNS = 16;
/// Additional late ordinary indexed patterns sharing the existing state budget.
inline constexpr std::size_t MAX_LATE_INDEXED_OVERFLOW_PATTERNS = 8;
/// Additional indexed automata for ordinary requests with a longer required literal.
inline constexpr std::size_t MAX_EXTRA_INDEXED_OVERFLOW_PATTERNS = 64;
/// Additional automaton states reserved for eligible indexed rules.
inline constexpr std::size_t MAX_EXTRA_INDEXED_OVERFLOW_STATES = 4096;
/// Final reserve for ordinary indexed automata after all existing admissions.
inline constexpr std::size_t MAX_FINAL_INDEXED_OVERFLOW_PATTERNS = 8;
/// Raw state charge for the final indexed reserve.
inline constexpr std::size_t MAX_FINAL_INDEXED_OVERFLOW_STATES = 256;
/// Direct single-literal patterns admitted after the indexed automaton banks.
inline constexpr std::size_t MAX_DIRECT_OVERFLOW_PATTERNS = 128;
/// Direct literal patterns ending in a separator token.
inline constexpr std::size_t MAX_DIRECT_SEPARATOR_PATTERNS = 16;
/// Late direct patterns with two ordered literal runs.
inline constexpr std::size_t MAX_DIRECT_PAIR_PATTERNS = 40;
/// Maximum number of fixed hostname-anchored URL rules across all scopes.
inline constexpr std::size_t MAX_FIXED_HOST_RULES = 4096;
/// Sum of accepted fixed hostname-anchored pattern body lengths.
inline constexpr std::size_t MAX_FIXED_HOST_BYTES = 256 * 1024;
/// Maximum late fixed-host rules with no hostname or synthetic context restrictions.
inline constexpr std::size_t MAX_LATE_FIXED_HOST_RULES = 1024;
/// Total pattern bytes in the separate late fixed-host capacity.
inline constexpr std::size_t MAX_LATE_FIXED_HOST_BYTES = 64 * 1024;
/// Maximum late candidates tested for any one fixed hostname anchor.
inline constexpr std::size_t MAX_LATE_FIXED_HOST_RULES_PER_KEY = 8;
/// Additional late fixed-host rules with hostname scopes or strict party conditions.
inline constexpr std::size_t MAX_LATE_SCOPED_FIXED_HOST_RULES = 320;
/// Total pattern bytes in the scoped late fixed-host capacity.
inline constexpr std::size_t MAX_LATE_SCOPED_FIXED_HOST_BYTES = 32 * 1024;
/// Maximum number of normalized hostname scope groups in one imported list.
inline constexpr std::size_t MAX_SOURCE_SCOPES = 448;
/// Late scope groups indexed by the complete hostname required by each rule.
inline constexpr std::size_t MAX_HOST_KEYED_SOURCE_SCOPES = 192;
/// Maximum exact opaque-scheme popup rules retained outside the shared scope table.
inline constexpr std::size_t MAX_OPAQUE_POPUP_RULES = 16;
/// Maximum source hostname memberships retained by opaque-scheme popup fallback rules.
inline constexpr std::size_t MAX_OPAQUE_POPUP_MEMBERSHIPS = 512;
/// Maximum compiled JavaScript and data popup expressions in an imported list.
inline constexpr std::size_t MAX_OPAQUE_GLOB_RULES = 16;
/// Maximum source hostname memberships for JavaScript and data popup expressions.
inline constexpr std::size_t MAX_OPAQUE_GLOB_MEMBERSHIPS = 512;
/// Separate exact dddata popup prefix reserve.
inline constexpr std::size_t MAX_DDDATA_POPUP_RULES = 8;
/// Separate final reserve for three narrow URL-literal and hostname forms.
inline constexpr std::size_t MAX_LATE_LITERAL_RULES = 8;
/// Maximum total number of positive and negative scope entries in one rule.
inline constexpr std::size_t MAX_SOURCE_DOMAINS = 64;
/// Maximum normalized hostname entries accepted in one extended source scope.
inline constexpr std::size_t MAX_EXTENDED_SOURCE_DOMAINS = 160;
/// Additional distinct hostname memberships available to extended source scopes.
inline constexpr std::size_t MAX_EXTRA_SCOPE_MEMBERSHIPS = 4096;
/// Maximum independent source-entity groups admitted after ordinary scope indexes.
inline constexpr std::size_t MAX_ENTITY_SCOPE_GROUPS = 16;
/// Maximum physical rules and controls in the source-entity reserve.
inline constexpr std::size_t MAX_ENTITY_SCOPE_LINES = 64;
/// Maximum aggregate source-entity input bytes, including scope declarations.
inline constexpr std::size_t MAX_ENTITY_SCOPE_BYTES = 64 * 1024;
/// Maximum independent source-entity groups in the late catch-all denyallow reserve.
inline constexpr std::size_t MAX_ENTITY_DENYALLOW_GROUPS = 4;
/// Maximum rules and controls in the late source-entity catch-all reserve.
inline constexpr std::size_t MAX_ENTITY_DENYALLOW_LINES = 8;
/// Maximum aggregate input bytes in the source-entity catch-all reserve.
inline constexpr std::size_t MAX_ENTITY_DENYALLOW_BYTES = 8 * 1024;
/// Separate final reserve for large source-scoped fixed-host exceptions.
inline constexpr std::size_t MAX_LARGE_EXCEPTION_RULES = 4;
/// Maximum source hostname memberships charged to the large exception reserve.
inline constexpr std::size_t MAX_LARGE_EXCEPTION_MEMBERS = 512;
/// Maximum source hostname payload bytes charged to the large exception reserve.
inline constexpr std::size_t MAX_LARGE_EXCEPTION_HOST_BYTES = 16 * 1024;
/// Maximum number of complete cancellation controls for the large exception reserve.
inline constexpr std::size_t MAX_LARGE_EXCEPTION_CONTROLS = 16;
/// Maximum combined identity bytes for the large exception cancellation controls.
inline constexpr std::size_t MAX_LARGE_EXCEPTION_CONTROL_BYTES = 128 * 1024;
/// Separate late source-scoped hostname-label exception reserve.
inline constexpr std::size_t MAX_LATE_SCOPED_LABEL_EXCEPTIONS = 4;
/// Maximum total raw NFA states in the late scoped label reserve.
inline constexpr std::size_t MAX_LATE_SCOPED_LABEL_STATES = 1024;
/// Maximum source hostname memberships charged to the late scoped label reserve.
inline constexpr std::size_t MAX_LATE_SCOPED_LABEL_MEMBERSHIPS = 256;
/// Maximum source hostname payload bytes charged to the late scoped label reserve.
inline constexpr std::size_t MAX_LATE_SCOPED_LABEL_HOST_BYTES = 16 * 1024;
/// Final reserve for simple negative-source ordinary path wildcards.
inline constexpr std::size_t MAX_LATE_NEGATIVE_PATH_RULES = 4;
/// Maximum excluded source hostnames carried by one late path rule.
inline constexpr std::size_t MAX_LATE_NEGATIVE_PATH_DOMAINS_PER_RULE = 4;
/// Maximum total pattern bytes carried by the late scoped path reserve.
inline constexpr std::size_t MAX_LATE_NEGATIVE_PATH_BYTES = 1024;
/// Maximum source hostname memberships carried by the late scoped path reserve.
inline constexpr std::size_t MAX_LATE_NEGATIVE_PATH_MEMBERSHIPS = 16;
/// Maximum imported regex rules across all scopes.
inline constexpr std::size_t MAX_REGEX_RULES = 64;
/// Maximum total compiled regex states across all scopes.
inline constexpr std::size_t MAX_REGEX_STATES = 4096;
/// Maximum total regex state payload in bytes.
inline constexpr std::size_t MAX_REGEX_BYTES = 512 * 1024;
/// Maximum regex state visits across one contextual request.
inline constexpr std::uint64_t MAX_REGEX_OPERATIONS = 1000000;

/// Maximum distinct temporary badfilter identities during extended import.
inline constexpr std::size_t MAX_BADFILTER_IDENTITIES = 4096;
/// Maximum serialized key payload in the temporary cancellation table.
inline constexpr std::size_t MAX_BADFILTER_KEY_BYTES = 1024 * 1024;

/// Resources recognized by the matcher.
enum class Resource {
  SCRIPT,
  IMAGE,
  SUBDOCUMENT,
  STYLESHEET,
  XMLHTTPREQUEST,
  POPUP,
  MEDIA,
  DOCUMENT,
  FONT,
  GENERICHIDE,
  SPECIFICHIDE,
  OBJECT,
  PING,
  WEBSOCKET,
  OTHER,
  INLINE_SCRIPT,
  INLINE_FONT,
  POPUNDER
};

/// Ordinary HTTP request types eligible for negative-only type filters.
inline constexpr std::array ALL_HTTP_RESOURCES{Resource::SCRIPT,     Resource::IMAGE,          Resource::SUBDOCUMENT,
                                               Resource::STYLESHEET, Resource::XMLHTTPREQUEST, Resource::MEDIA,
                                               Resource::FONT,       Resource::OBJECT,         Resource::PING,
                                               Resource::WEBSOCKET,  Resource::OTHER};

/// Contextual resource types, in stable zero-based ABI order.
inline constexpr std::array SUPPORTED_RESOURCES{
  Resource::SCRIPT,        Resource::IMAGE,       Resource::SUBDOCUMENT, Resource::STYLESHEET, Resource::XMLHTTPREQUEST,
  Resource::POPUP,         Resource::MEDIA,       Resource::DOCUMENT,    Resource::FONT,       Resource::GENERICHIDE,
  Resource::SPECIFICHIDE,  Resource::OBJECT,      Resource::PING,        Resource::WEBSOCKET,  Resource::OTHER,
  Resource::INLINE_SCRIPT, Resource::INLINE_FONT, Resource::POPUNDER};

/// Navigation types which require an explicit positive filter option.
inline constexpr std::array NAVIGATION_RESOURCES{Resource::POPUP,
                                                 Resource::DOCUMENT};

/// Non-HTTP matching contexts with lazily allocated literal summaries.
inline constexpr std::array EXPLICIT_RESOURCES{Resource::POPUP,        Resource::DOCUMENT,      Resource::GENERICHIDE,
                                               Resource::SPECIFICHIDE, Resource::INLINE_SCRIPT, Resource::INLINE_FONT,
                                               Resource::POPUNDER};

/// Effective outcome of matching a request.
enum class Decision { NO_MATCH, BLOCK, EXCEPTION, INDETERMINATE };

/// Relationship of the request to its initiating document.
enum class Party { UNKNOWN, FIRST, THIRD };

/// Classification of one physical line from an imported filter list.
enum class ImportDisposition : std::uint8_t {
  IGNORED = 0,     ///< Blank line, comment, or known list header.
  IMPORTED = 1,    ///< Supported rule compiled into the ruleset.
  UNSUPPORTED = 2, ///< Unsupported pattern or option.
  DIRECTIVE = 3,   ///< Directive or line within a conditional section.
  INVALID = 4,     ///< Invalid UTF-8, NUL, or a bare carriage return.
  LIMIT = 5,       ///< Supported pattern exceeds an index or automaton budget.
  CANCELLED = 7,   ///< All supported atoms were canceled before compilation.
  BADFILTER = 8    ///< Accepted compile-time cancellation, never a runtime rule.
};

/// First production admission limit responsible for a physical input line.
/// NONE is used for every line whose final disposition is not LIMIT.
enum class ImportLimitReason : std::uint8_t {
  NONE,                ///< No final capacity rejection.
  PATTERN_BYTES,       ///< Network pattern exceeds its individual byte bound.
  LITERAL_BYTES,       ///< Literal exceeds its individual byte bound.
  LITERAL_INDEX_BYTES, ///< Shared literal index byte budget is exhausted.
  NETWORK_COUNT,       ///< Shared generic network automaton count is exhausted.
  NETWORK_STATES,   ///< Shared generic network automaton states are exhausted.
  FIXED_HOST_COUNT, ///< Shared fixed hostname rule count is exhausted.
  FIXED_HOST_BYTES, ///< Shared fixed hostname pattern bytes are exhausted.
  SCOPE_ENTRIES,    ///< The rule has too many hostname scope entries.
  SCOPE_SETS,       ///< The list has too many distinct hostname scope groups.
  SCOPE_MEMBERSHIPS, ///< The extended scope membership budget is exhausted.
  REGEX_COMPILE,    ///< Regex compiler rejected a construction limit.
  REGEX_COUNT,      ///< Shared compiled regex count is exhausted.
  REGEX_STATES,     ///< Shared compiled regex state budget is exhausted.
  REGEX_STORAGE,    ///< Shared compiled regex storage budget is exhausted.
  BADFILTER_KEYS,   ///< Temporary cancellation identity count is exhausted.
  BADFILTER_KEY_BYTES, ///< Temporary cancellation key bytes are exhausted.
  KEYED_NETWORK_COUNT, ///< Stored hostname-indexed automaton count is exhausted.
  KEYED_NETWORK_STATES, ///< Stored hostname-indexed state budget is exhausted.
  KEYED_REQUEST_WORK, ///< Per-request hostname-indexed automaton budget is exhausted.
  LABEL_NETWORK_COUNT, ///< First-label wildcard automaton count is exhausted.
  LABEL_NETWORK_STATES,  ///< First-label wildcard state budget is exhausted.
  SCHEME_WILDCARD_COUNT, ///< Scheme-delimiter wildcard count is exhausted.
  SCHEME_WILDCARD_STATES, ///< Scheme-delimiter wildcard state budget is exhausted.
  INDEXED_OVERFLOW_COUNT, ///< Indexed generic overflow count is exhausted.
  INDEXED_OVERFLOW_STATES, ///< Indexed generic overflow state budget is exhausted.
  SCOPED_TYPED_WILDCARD_COUNT ///< Source-scoped typed wildcard count is exhausted.
};

/** Generic network admission observations for one successful import.
 * Counts include all source scopes and use the raw body-plus-one state charge,
 * before compilation collapses adjacent stars. Rejection measurements describe
 * immediate state headroom at the count guard, without hypothetical
 * readmission.
 */
struct GenericNetworkCapacity {
  std::uint32_t admittedPatterns = 0; ///< Generic patterns actually adopted.
  std::uint32_t admittedStates = 0; ///< Raw states charged to adopted patterns.
  std::uint32_t countRejectedFittingStates =
    0; ///< Count refusals fitting current state headroom.
  std::uint32_t countRejectedExceedingStates =
    0; ///< Count refusals exceeding current state headroom.
  std::uint32_t minimumRemainingStatesAtCountLimit =
    0; ///< Minimum unused states at a count refusal, or zero with none.
  std::uint32_t maximumRemainingStatesAtCountLimit =
    0; ///< Maximum unused states at a count refusal, or zero with none.
};

/** Aggregate outcome of one offline network-count admission replay.
 * Counts refer to native physical-line classifications. The temporary owning
 * ruleset is destroyed before the measurement returns.
 */
struct NetworkPatternLimitTrial {
  GenericNetworkCapacity capacity; ///< Actual generic count/state observations.
  std::uint32_t importedRules = 0; ///< Physical rows classified as IMPORTED.
  std::uint32_t limitedRules = 0;  ///< Physical rows classified as LIMIT.
  std::uint32_t countLimited =
    0; ///< LIMIT rows primarily refused by NETWORK_COUNT.
  std::uint32_t stateLimited =
    0; ///< LIMIT rows primarily refused by NETWORK_STATES.
  std::uint32_t scopeSetsLimited =
    0; ///< LIMIT rows primarily refused by SCOPE_SETS.
};

/// Effective outcome and source location.
struct Match {
  Decision decision = Decision::NO_MATCH; ///< Effective decision.
  std::uint32_t line = 0; ///< One-based rule line, or zero when unmatched.
  bool important = false; ///< A static block that overrides static exceptions.
};

/// Canonical URI components borrowed for a single call.
struct Request {
  std::string_view scheme; ///< Lowercase HTTP or HTTPS URI scheme.
  std::string_view host;   ///< ASCII DNS name or IPv4 address, without a port.
  std::string_view path;   ///< UTF-8 path and query, excluding the fragment.
  Resource resource;       ///< Browser-classified subresource.
  std::string_view method; ///< Exact HTTP method, or empty when unknown.
};

/// An immutable collection of parsed rules. Independent reads may overlap.
class Ruleset {
public:
  /**
   * Validate and compile the complete input. No partial ruleset is returned.
   * @param text UTF-8 input with an optional leading byte order mark, borrowed
   * for this call.
   * @return Owning ruleset or the one-based bad line. Zero indicates excess
   * size.
   * @throws std::bad_alloc If storage for the input rules cannot be allocated.
   */
  static std::expected<Ruleset, std::uint32_t> parse(std::string_view text);

  /**
   * Classify physical lines before filter grammar processing.
   * @param text Borrowed input, under the import size and line limits.
   * @param dispositions Writable non-overlapping storage for every physical line.
   * @param lines Receives the count on success, or zero on rejection.
   * @return True when the complete input was classified.
   */
  static bool preparseFilters(std::string_view text, std::span<std::uint8_t> dispositions,
                              std::uint32_t &lines) noexcept;

  /**
   * Import supported host rules and classify every physical source line.
   * @param text UTF-8 filter list, borrowed for this call, at most 8 MiB.
   * @param dispositions Writable storage for every physical input line. Only
   * the first lines entries are written on success. It must not alias text.
   * @param lines Receives the number of classified physical lines on success,
   * or zero on a rejected input size, line count, or output capacity.
   * @return Owning ruleset or zero for an invalid size or output capacity.
   * @throws std::bad_alloc If storage for imported rules cannot be allocated.
   * Unsupported lines are skipped. Conditional sections and include directives
   * are not evaluated. Input buffers are never retained by the result.
   */
  static std::expected<Ruleset, std::uint32_t>
  importHosts(std::string_view text, std::span<std::uint8_t> dispositions,
              std::uint32_t &lines);

  /**
   * Import host, literal URL and bounded anchored/wildcard URL filters.
   * @param text UTF-8 filter list, borrowed for this call, at most 8 MiB.
   * @param dispositions Writable storage for every physical input line, which
   * must not alias text. Receives an ImportDisposition for each line.
   * @param lines Receives the physical line count on success, or zero on a
   * rejected size, line count, or output capacity.
   * @return Owning ruleset or zero for an invalid size or output capacity.
   * @throws std::bad_alloc If storage for the input or index is unavailable.
   * Resource modifiers accept script, image, subdocument, stylesheet, popup,
   * document, media, font and xmlhttprequest, including frame, css, xhr and doc
   * aliases. Positive options select types and a tilde excludes a type. With
   * only exclusions, the base set is ordinary HTTP types. Unqualified imports
   * cover script, image, media and font. Popup/document matching requires an
   * explicit positive navigation option. Other positive types may be combined
   * with navigation. Negated navigation and positive navigation mixed with
   * negated HTTP type options are unsupported. Cosmetic exceptions require @@
   * and accept ghide/generichide, shide/specifichide and ehide/elemhide for
   * both synthetic contexts. Negated cosmetic options, overlapping aliases and
   * network/navigation mixtures are unsupported. Ordinary HTTP types never
   * match cosmetic exceptions. Party options accept
   * first-party/1p and third-party/3p, including their tilde negations. Each of
   * the two token families may occur only once, including aliases and
   * negations. Distinct tokens union their effective sides: both sides
   * normalize to unqualified; the same side stays restricted. One from= or
   * domain= option scopes the source and one to= option scopes the destination.
   * A rule has up to 64 combined ASCII DNS or IPv4 entries separated by pipes.
   * A tilde excludes an entry. Up to 448 normalized scope groups are indexed.
   * Empty entries, regex hostname scopes and repeated hostname scope options
   * are unsupported by the ordinary scope index. Excess scope
   * sets or entries receive ImportDisposition::LIMIT. The ruleset owns all
   * imported values. Literal URL patterns are ASCII and case-insensitive,
   * bounded to 4096 bytes each and 256 KiB combined. Their grammar and accepted
   * resource and party modifiers are deliberately narrower than general
   * filter-list syntax. Conditional content is skipped. Anchored/wildcard
   * patterns have a separate 192-pattern, 256-body-byte and 4096-total-state
   * budget. A state is one body byte or an accepting position. Pipes anchor the
   * URL ends; double pipes require a complete hostname and boundary within the
   * real authority. A caret consumes a separator or EOF; a star consumes any
   * byte sequence. Unsupported grammar is never widened. Automata have less
   * than 280 KiB of live payload on x64, excluding allocator metadata and spare
   * container capacity, and use bounded, allocation-free bitset matching
   * without regex backtracking. Compatible fixed hostname-anchored
   * patterns without stars or internal carets use a separate host index. Its
   * 4096-rule/256-KiB body budget is global across scopes; each body keeps the
   * existing 256-byte limit. The nonnegated, valueless badfilter modifier
   * cancels equal compiled atoms before index budgets, independent of order.
   * Partial type survivors keep their source line and IMPORTED disposition;
   * full cancellations use CANCELLED, controls use BADFILTER. A temporary
   * 4096-key/1-MiB payload table preserves action, party, negative-type and
   * pre-dedup source-domain identity. Cancellation excludes scoped just-origin
   * HTTP(S) prefixes and normalized patterns over 1024 bytes. No cancellation
   * metadata is retained by the matcher.
   * Document-only regexes also accept match-case and destination scopes.
   * Their cancellation identity retains the case mode and destination entries.
   * An unrepresented qualified exception makes ordinary document blocks
   * indeterminate; proven exceptions and important blocks remain effective.
   * A separate positive-entity reserve accepts first-party script regexes,
   * optionally with match-case and exact badfilter controls. Mixed positive
   * DNS entries and negative DNS vetoes retain their source semantics. Old
   * groups are admitted first; regex capacity and request work stay shared.
   * An omitted new exception leaves ordinary first-party script blocks
   * indeterminate, while known exceptions and important blocks still win.
   * A final entity pass accepts first-party script key literals ending in
   * '=' and first-party frame patterns with one internal '*'. These match
   * the full folded URL through the existing fragment and two-literal paths.
   * Reservations from earlier entity passes remain charged, including controls.
   */
  static std::expected<Ruleset, std::uint32_t>
  importFilters(std::string_view text, std::span<std::uint8_t> dispositions,
                std::uint32_t &lines);

  /** Import the same list while reporting the first production admission limit.
   * @param text Borrowed UTF-8 input under the same import size/line bounds.
   * @param dispositions Writable physical-line classifications, not aliased
   * with input or diagnostic storage.
   * @param lines Receives the physical input count on success, zero on rejected
   * input/output size. Allocation failures propagate as in the other overload.
   * @param limitReasons Writable diagnostic storage covering every physical
   * line. It must not alias text or dispositions. After size validation every
   * provided element is reset to NONE, including unused tail storage. Each
   * final LIMIT receives one non-NONE reason at the production admission point.
   * Cancellation-control reasons survive the prepass only if replay retains
   * that LIMIT. The first reached guard wins when multiple limits apply.
   * @return Owning ruleset or zero for rejected size or output capacity.
   * On rejected size/capacity, both output buffers remain unchanged.
   * @throws std::bad_alloc If ordinary parser/index storage cannot be
   * allocated.
   */
  static std::expected<Ruleset, std::uint32_t>
  importFilters(std::string_view text, std::span<std::uint8_t> dispositions,
                std::uint32_t &lines,
                std::span<ImportLimitReason> limitReasons);

  /** Import with the same line diagnostics and generic network observations.
   * @param text Borrowed UTF-8 input under the existing import bounds.
   * @param dispositions Writable physical-line classifications, not aliased
   * with input, reasons or capacity storage.
   * @param lines Receives the physical count on success, zero on rejected size.
   * @param limitReasons Writable reasons covering every physical line, under
   * the same reset and capacity contract as the four-argument overload.
   * @param capacity Receives observations only after successful import and
   * index construction. On rejected sizes or propagated allocation failure,
   * its incoming value is preserved. Must not alias any input or output buffer.
   * Count refusals are partitioned by whether their raw body-plus-one charge
   * fits the currently unused states. Later scope admission is not simulated.
   * @return Owning ruleset or zero for rejected size or output capacity.
   * @throws std::bad_alloc If ordinary parser/index storage cannot be
   * allocated.
   */
  static std::expected<Ruleset, std::uint32_t>
  importFilters(std::string_view text, std::span<std::uint8_t> dispositions,
                std::uint32_t &lines, std::span<ImportLimitReason> limitReasons,
                GenericNetworkCapacity &capacity);

  /** Measure an alternate generic pattern-count cap with production admission.
   * This offline operation retains all other import limits, source order,
   * cancellation and matching representations. It returns aggregates only.
   * Ordinary imports continue to use MAX_NETWORK_PATTERNS.
   * @param text Borrowed UTF-8 input under MAX_IMPORT_BYTES and
   * MAX_IMPORT_LINES. Both bounds are checked before diagnostic buffer
   * allocation.
   * @param patternLimit Trial generic pattern cap, from MAX_NETWORK_PATTERNS
   * through MAX_NETWORK_STATES / 4 inclusive. The upper bound follows from
   * the minimum three-byte generic body and one accepting state.
   * @return Trial observations, or zero for an invalid cap or input bound.
   * The temporary ruleset and line buffers are released before return.
   * @throws std::bad_alloc If bounded diagnostic/parser/index allocation fails.
   */
  static std::expected<NetworkPatternLimitTrial, std::uint32_t>
  measureNetworkPatternLimit(std::string_view text, std::uint32_t patternLimit);

  /**
   * Report cosmetic exception kinds adopted by this immutable ruleset.
   * @return Bit 0 for generic hiding, bit 1 for specific hiding, or zero.
   * Scope and pattern budgets are applied before a kind is recorded.
   */
  std::uint32_t cosmeticExceptions() const noexcept {
    return cosmeticExceptionKinds;
  }

  /** Report adopted inline response policy types.
   * @return Bit 0 for inline script, bit 1 for inline font, or zero.
   */
  std::uint32_t inlinePolicyTypes() const noexcept {
    return inlinePolicies;
  }

  /**
   * Match without allocation or mutation. Invalid context fails open.
   * @param request Borrowed URI components and browser resource type.
   * @return Effective decision with its original line number.
   */
  Match matchRequest(Request request) const noexcept;

  /**
   * Match with an escaped full URL and known or unknown first-party context.
   * @param request Borrowed URI components and browser resource type.
   * @param url Full canonical escaped ASCII HTTP(S) URL, excluding fragments.
   * Empty, invalid or overlong URLs disable URL pattern matching for this call.
   * @param party Initiating document relationship. Unknown matches only rules
   * without a single-party restriction.
   * @return The earliest effective source line. Exceptions take priority.
   * The call retains no buffers, allocates no storage, and never mutates rules.
   */
  Match matchRequestWithContext(Request request, std::string_view url,
                                Party party) const noexcept;

  /**
   * Match with an authoritative initiating document hostname.
   * @param request Borrowed canonical request components and resource type.
   * @param url Borrowed escaped full URL, with contextual matching limits.
   * @param party Initiator relationship; unknown excludes single-party rules.
   * @param sourceHost Borrowed ASCII source hostname, without scheme or port.
   * Empty, malformed or overlong names suppress only source-scoped rules.
   * Destination scopes match request.host and do not require a source host.
   * @return Earliest applicable source line within the winning action priority.
   * Positive scope domains match DNS suffixes; any negative match vetoes the
   * scope. IPv4 entries are exact. Matching allocates no storage, retains no
   * buffers and mutates no state. All pattern budgets are shared by scopes.
   */
  Match matchRequestWithSite(Request request, std::string_view url, Party party,
                             std::string_view sourceHost) const noexcept;

  /** Match with an authoritative source entity derived by the caller's public suffix service.
   * @param request Borrowed canonical request components.
   * @param url Borrowed escaped full URL.
   * @param party Initiator relationship.
   * @param sourceHost Borrowed authoritative source hostname.
   * @param sourceEntity Source hostname with its public suffix removed, without a trailing dot or wildcard.
   * An empty or malformed value suppresses entity matches. It must precede a dot in sourceHost.
   * @return Combined ordinary and source-entity decision. No buffers are retained or allocations performed.
   */
  Match matchRequestWithSiteAndEntity(Request request, std::string_view url, Party party, std::string_view sourceHost,
                                      std::string_view sourceEntity) const noexcept;

  /** Match a non-HTTP popup with unknown destination and party.
   * @param url Borrowed raw ASCII popup URL.
   * @param sourceHost Borrowed authoritative source hostname.
   * @return Matching decision; invalid inputs return no match.
   */
  Match matchOpaquePopup(std::string_view url, std::string_view sourceHost) const noexcept;

private:
  using ResourceMask = std::uint32_t;

  static constexpr ResourceMask LEGACY_DEFAULT_RESOURCES =
    (1u << static_cast<unsigned>(Resource::SCRIPT)) |
    (1u << static_cast<unsigned>(Resource::IMAGE));
  static constexpr ResourceMask IMPORT_DEFAULT_RESOURCES =
    LEGACY_DEFAULT_RESOURCES | (1u << static_cast<unsigned>(Resource::MEDIA)) |
    (1u << static_cast<unsigned>(Resource::FONT)) | (1u << static_cast<unsigned>(Resource::OBJECT)) |
    (1u << static_cast<unsigned>(Resource::PING)) | (1u << static_cast<unsigned>(Resource::WEBSOCKET)) |
    (1u << static_cast<unsigned>(Resource::OTHER));
  static constexpr ResourceMask ALL_HTTP_RESOURCE_MASK = [] {
    ResourceMask mask = 0;
    for (const auto resource : ALL_HTTP_RESOURCES) {
      mask |= 1u << static_cast<unsigned>(resource);
    }

    return mask;
  }();

  static constexpr ResourceMask resourceBit(Resource resource) noexcept {
    const auto index = static_cast<unsigned>(resource);

    return index < SUPPORTED_RESOURCES.size()
             ? static_cast<ResourceMask>(1u << index)
             : 0;
  }

  static_assert(SUPPORTED_RESOURCES.size() <=
                std::numeric_limits<ResourceMask>::digits);
  static_assert(!std::ranges::contains(ALL_HTTP_RESOURCES, Resource::POPUP));
  static_assert(std::ranges::contains(ALL_HTTP_RESOURCES, Resource::MEDIA));
  static_assert(!std::ranges::contains(ALL_HTTP_RESOURCES, Resource::DOCUMENT));
  static_assert(std::ranges::contains(ALL_HTTP_RESOURCES, Resource::FONT));
  static_assert(!std::ranges::contains(ALL_HTTP_RESOURCES,
                                       Resource::GENERICHIDE));
  static_assert(!std::ranges::contains(ALL_HTTP_RESOURCES,
                                       Resource::SPECIFICHIDE));
  static constexpr ResourceMask NAVIGATION_RESOURCE_MASK =
    (1u << static_cast<unsigned>(Resource::POPUP)) |
    (1u << static_cast<unsigned>(Resource::DOCUMENT));
  static constexpr ResourceMask COSMETIC_RESOURCE_MASK =
    (1u << static_cast<unsigned>(Resource::GENERICHIDE)) |
    (1u << static_cast<unsigned>(Resource::SPECIFICHIDE));
  static constexpr ResourceMask INLINE_RESOURCE_MASK =
    (1u << static_cast<unsigned>(Resource::INLINE_SCRIPT)) | (1u << static_cast<unsigned>(Resource::INLINE_FONT));
  static constexpr ResourceMask POPUNDER_RESOURCE_MASK = 1u << static_cast<unsigned>(Resource::POPUNDER);
  static constexpr ResourceMask EXPLICIT_RESOURCE_MASK =
    NAVIGATION_RESOURCE_MASK | COSMETIC_RESOURCE_MASK | INLINE_RESOURCE_MASK | POPUNDER_RESOURCE_MASK;

  enum class PartyRestriction : std::uint8_t { ANY, FIRST, THIRD };
  enum class RuleAction : std::uint8_t { BLOCK, EXCEPTION, IMPORTANT_BLOCK };
  enum class NetworkKind : std::uint8_t {
    NONE,
    PATTERN,
    HOST_PREFIX,
    HOST_LABEL,
    SCHEME_WILDCARD
  };

  struct Rule {
    std::string pattern;
    std::uint32_t line;
    ResourceMask resources;
    std::uint16_t domainBytes = 0;
    RuleAction action;
    PartyRestriction party = PartyRestriction::ANY;
    NetworkKind network = NetworkKind::NONE;
    bool host : 1 = false;
    bool exactHost : 1 = false;
    bool regex : 1 = false;
    bool startAnchor : 1 = false;
    bool endAnchor : 1 = false;

    bool isNetwork() const noexcept { return network != NetworkKind::NONE; }
    bool isHostPrefix() const noexcept { return network == NetworkKind::HOST_PREFIX; }
    bool isHostLabel() const noexcept { return network == NetworkKind::HOST_LABEL;
    }

    bool isSchemeWildcard() const noexcept {
      return network == NetworkKind::SCHEME_WILDCARD;
    }

    bool isException() const noexcept {
      return action == RuleAction::EXCEPTION;
    }

    Match asMatch() const noexcept {
      return {isException() ? Decision::EXCEPTION : Decision::BLOCK, line,
              action == RuleAction::IMPORTANT_BLOCK};
    }

    bool appliesTo(Resource resource) const noexcept {
      return (resources & resourceBit(resource)) != 0;
    }

    bool appliesToParty(Party context) const noexcept {
      return party == PartyRestriction::ANY ||
             (party == PartyRestriction::FIRST && context == Party::FIRST) ||
             (party == PartyRestriction::THIRD && context == Party::THIRD);
    }
  };

  // Block/exception, contextual resource types, and unrestricted/third-party.
  static constexpr std::size_t FRAGMENT_SUMMARY_SLOTS =
    2 * ALL_HTTP_RESOURCES.size() * 2;

  struct FragmentNode {
    std::array<std::uint32_t, FRAGMENT_SUMMARY_SLOTS> lines{};
    std::uint32_t firstEdge = std::numeric_limits<std::uint32_t>::max();
    std::uint32_t edgeCount = 0;
    std::uint32_t failure = 0;
  };

  struct FragmentEdge {
    std::uint32_t target;
    char symbol;
  };

  struct FragmentIndex {
    static constexpr auto NO_EXPLICIT_OUTPUT =
      std::numeric_limits<std::uint32_t>::max();
    // Per non-HTTP context: block/exception and unrestricted/third-party.
    using ExplicitSummary =
      std::array<std::uint32_t, 4 * EXPLICIT_RESOURCES.size()>;

    std::uint32_t transition(std::uint32_t node, char symbol) const noexcept;
    void build(const std::vector<Rule> &rules, bool firstParty);
    Match match(std::string_view url, Resource resource,
                Party party) const noexcept;

    std::vector<FragmentNode> nodes;
    std::vector<FragmentEdge> edges;
    std::vector<std::uint32_t> explicitOutputs;
    std::vector<ExplicitSummary> explicitSummaries;
  };

  static_assert(sizeof(FragmentIndex::ExplicitSummary) == 112);

  // At the 256 KiB literal-byte budget, retained nodes and edges use at most
  // 49 MiB plus 188 bytes per possible root, including both party indexes in
  // every scope. The two indexes share the same literal-byte budget.
  // Build adjacency and its queue add at most 4 MiB + 4
  // bytes, excluding input text and the separately owned parsed rules.
  // Explicit payload reserves four bytes per state and 112 per explicit
  // rule (terminal records may be shared or fewer than the reserved capacity).
  // At least three literal bytes per accepted rule and at most 898 roots give
  // 4 * (262144 + 898) + 112 * floor(262144 / 3) = 10,838,840 payload bytes.
  static_assert(sizeof(FragmentNode) <= 188);
  static_assert(sizeof(FragmentEdge) <= 8);

  static constexpr std::size_t NETWORK_WORD_BITS = 64;
  static constexpr std::size_t NETWORK_WORDS =
    (MAX_NETWORK_PATTERN_BYTES + 1 + NETWORK_WORD_BITS - 1) / NETWORK_WORD_BITS;
  static constexpr std::size_t NETWORK_ALPHABET = 128;

  struct NetworkWord {
    std::array<std::uint64_t, NETWORK_ALPHABET> literals{};
    std::uint64_t stars = 0;
    std::uint64_t separators = 0;
  };

  struct NetworkPattern {
    Rule rule;
    std::vector<NetworkWord> words;
    std::uint16_t literalBegin = 0;
    std::uint16_t literalLength = 0;
    std::uint16_t wildcardIndex = 0;
    bool checkLiteralOrder = false;
  };

  using WildcardCandidates =
    std::bitset<MAX_SCHEME_WILDCARD_PATTERNS + MAX_INDEXED_OVERFLOW_PATTERNS + MAX_POPUP_INDEXED_OVERFLOW_PATTERNS +
                MAX_LATE_INDEXED_OVERFLOW_PATTERNS + MAX_EXTRA_INDEXED_OVERFLOW_PATTERNS +
                MAX_FINAL_INDEXED_OVERFLOW_PATTERNS + MAX_DIRECT_OVERFLOW_PATTERNS + MAX_DIRECT_SEPARATOR_PATTERNS +
                MAX_DIRECT_PAIR_PATTERNS>;

  struct WildcardLiteralKey {
    std::uint64_t prefix;
    std::uint16_t index;
  };

  /// Import-time accounting shared by all scopes for complete hostname anchors.
  struct KeyedNetworkBudget {
    /// A count and raw state charge for a set of automata.
    struct Charge {
      std::size_t patterns = 0; ///< Number of automata.
      std::size_t states = 0; ///< Raw body lengths plus one accepting state each.

      /// Add another charge to this total.
      /// @param other Contribution to add.
      void include(Charge other) noexcept {
        patterns += other.patterns;
        states += other.states;
      }

      /// Check whether one additional automaton fits the request budget.
      /// @param cost Raw state charge of the new automaton.
      /// @return Whether both request limits permit the automaton.
      bool fitsRequest(std::size_t cost) const noexcept {
        return patterns < MAX_KEYED_REQUEST_PATTERNS &&
               cost <= MAX_KEYED_REQUEST_STATES - states;
      }
    };

    /// Charges at one complete hostname key.
    struct Entry {
      Charge local; ///< Charges from rules with exactly this key.
      Charge selected; ///< Charges at this key plus its matching suffixes.
      bool exact; ///< Whether the key excludes subdomains.
    };

    /// Check the global storage and per-request admission limits.
    /// @param host Canonical complete hostname key.
    /// @param exact Whether the key represents an exact IPv4 address.
    /// @param cost Raw state charge of the new automaton.
    /// @return The first exceeded limit, or NONE if the pattern fits.
    ImportLimitReason limit(std::string_view host, bool exact,
                            std::size_t cost) const noexcept;

    /// Charge an automaton after its rule and scope have been admitted.
    /// @param host Canonical complete hostname key.
    /// @param exact Whether the key represents an exact IPv4 address.
    /// @param cost Raw state charge of the admitted automaton.
    void add(std::string_view host, bool exact, std::size_t cost);

    std::map<std::string, Entry, std::less<>> hosts; ///< Admitted hostname keys.
    Charge stored; ///< Aggregate charge of all stored keyed automata.
    Charge storageLimit{MAX_KEYED_NETWORK_PATTERNS, MAX_KEYED_NETWORK_STATES}; ///< Current storage quota.
  };

  struct UrlAuthority {
    std::size_t hostBegin = 0;
    std::size_t hostEnd = 0;
  };

  static_assert(sizeof(NetworkWord) <= 1040);
  static_assert(sizeof(NetworkPattern) <= 96);
  // Sum ceil(states/64) <= floor((4096 + 63*208)/64) = 268 word blocks.
  // Live payload <= 268*1040 + 208*96 + 4096 = 302784 bytes on x64,
  // excluding allocator metadata and spare container capacity. Offline trials
  // use their separate count cap while retaining the same shared state cap.
  // Keyed storage allows at most floor((25600 + 63*576)/64) = 967 word blocks
  // and 967*1040 + 576*96 + 25600 = 1086576 additional live payload bytes.
  // The per-destination keyed limit selects at most 27 additional word blocks.
  // First-label wildcards add at most 67 word blocks and 75568 payload bytes.
  // The late label index adds at most 47 word blocks and 52976 payload bytes.
  // One request can select every stored label, including labels in different ranges.
  // Scheme-delimiter wildcards add at most 95 word blocks, 64 six-byte keys with IDs, and 108016 payload bytes.
  // The generic and popup overflow banks share 2048 states. Up to 88 automata use 118 word blocks,
  // 88 six-byte keys with IDs, and at most 134624 live payload bytes.
  // The matcher keeps up to five state words and one folded URL on the stack.

  static constexpr std::size_t SCOPE_WORD_BITS = 64;
  static constexpr std::size_t SCOPE_WORDS =
    (MAX_SOURCE_SCOPES + MAX_HOST_KEYED_SOURCE_SCOPES + SCOPE_WORD_BITS - 1) / SCOPE_WORD_BITS;
  using ScopeMask = std::array<std::uint64_t, SCOPE_WORDS>;

  enum class StrictParty : std::uint8_t {
    ANY,
    SAME_HOST,
    DIFFERENT_HOST
  };

  struct HostScope {
    std::vector<std::string> positive;
    std::vector<std::string> negative;

    bool operator==(const HostScope &) const = default;
  };

  struct EntityScope {
    HostScope hosts;
    std::vector<std::string> entities;
    std::vector<std::uint32_t> lines;
  };

  struct EntityScopeCapacity {
    std::size_t groups = 0;
    std::size_t lines = 0;
    std::size_t bytes = 0;
    bool exhausted = false;
  };

  enum class EntityImportKind {
    SCRIPT_REGEX,
    UNANCHORED
  };

  struct FilterScopes {
    std::optional<HostScope> source;
    std::optional<HostScope> destination;
    StrictParty strictParty = StrictParty::ANY;
    std::uint8_t methodInclude = 0;
    std::uint8_t methodExclude = 0;
    bool methodPresent = false;
    bool negativeDocumentSyntax = false;
    bool dddataPopupSyntax = false;
    std::uint8_t lateLiteralSyntax = 0;
    enum class ScopedLiteral {
      NONE,
      IMAGE_SUFFIX,
      MEDIA_KEYWORD
    } scopedLiteral = ScopedLiteral::NONE;
    bool firstPartyNavigationSeparator = false;
    bool limited = false;
    bool extended = false;

    bool hasHostnameScope() const noexcept {
      return source.has_value() || destination.has_value();
    }

    bool active() const noexcept {
      return hasHostnameScope() || strictParty != StrictParty::ANY || methodPresent;
    }

    bool operator==(const FilterScopes &other) const {
      return source == other.source && destination == other.destination && strictParty == other.strictParty &&
             methodPresent == other.methodPresent && methodInclude == other.methodInclude &&
             methodExclude == other.methodExclude;
    }
  };

  /// An opaque scheme-prefix rule with its bounded source scope.
  struct OpaquePopupRule {
    Rule rule;
    HostScope source;
  };

  struct OpaqueGlobRule {
    NetworkPattern pattern;
    HostScope source;
  };

  struct ScopeEntry {
    std::string domain;
    ScopeMask positive{};
    ScopeMask negative{};
  };

  static_assert(sizeof(ScopeEntry) <= 200);

  struct ScopeIndex {
    void add(const std::optional<HostScope> &scope, std::size_t index);
    void finish();
    ScopeMask select(std::string_view host) const noexcept;

    std::vector<ScopeEntry> domains;
    ScopeMask unrestricted{};
    ScopeMask defaultsForKnownHost{};
  };

  struct StrictScopeMasks {
    ScopeMask sameHost{};
    ScopeMask differentHost{};
  };
  // Keep find-based singleton scans short; long literals retain linear AC.
  static constexpr std::size_t SINGLETON_LITERAL_MAX_BYTES = 128;
  static constexpr ResourceMask TYPELESS_ATOM = ResourceMask{1} << (std::numeric_limits<ResourceMask>::digits - 1);
  static_assert(SUPPORTED_RESOURCES.size() <
                std::numeric_limits<ResourceMask>::digits);

  struct CancellationIdentity {
    std::optional<std::string> key;
    ResourceMask atoms = TYPELESS_ATOM;
    bool badfilter = false;
  };

  // Newly supported types use remaining import capacity in this order.
  enum class ImportPriority : std::size_t {
    BASE,
    OBJECT,
    PING,
    WEBSOCKET,
    TYPED_EMPTY,
    POPUP_REGEX,
    EXTENDED_NETWORK,
    PARTIAL_HOST_LABEL,
    SHORT_SCHEME_NETWORK,
    SCOPED_POPUP_PUNCTUATION,
    OPAQUE_POPUP,
    OPAQUE_GLOB,
    INLINE_POLICY,
    ALL_TYPES,
    PING_WILDCARD,
    DOCUMENT_REGEX,
    QUALIFIED_DOCUMENT_REGEX
  };

  static std::expected<Rule, std::uint32_t> parseRule(std::string_view text,
                                                      std::uint32_t line);
  static std::expected<Rule, std::uint32_t>
  parseFilterRule(std::string_view text, std::uint32_t line, FilterScopes &scopes,
                  CancellationIdentity *identity = nullptr, bool *matchCase = nullptr,
                  ImportPriority *priority = nullptr, std::size_t scopeLimit = MAX_EXTENDED_SOURCE_DOMAINS,
                  bool parentSourceScoped = false);
  static std::optional<HostScope> parseHostScope(std::string_view value, std::size_t &entries, bool &limited,
                                                 std::string *identity, std::size_t scopeLimit);
  static std::expected<Ruleset, std::uint32_t>
  importList(std::string_view text, std::span<std::uint8_t> dispositions, std::uint32_t &lines, bool extended,
             std::span<ImportLimitReason> limitReasons = {}, GenericNetworkCapacity *capacity = nullptr,
             std::uint32_t patternLimit = MAX_NETWORK_PATTERNS, bool parentSourceScoped = false);
  void importEntityScopes(std::string_view text, std::span<std::uint8_t> dispositions,
                          std::span<ImportLimitReason> limitReasons, bool denyallowFamily,
                          EntityScopeCapacity *capacity = nullptr);
  void importEntityLateRules(std::string_view text, std::span<std::uint8_t> dispositions,
                             std::span<ImportLimitReason> limitReasons, EntityScopeCapacity &capacity,
                             std::size_t &regexCount, std::size_t &regexStates, std::size_t &regexBytes,
                             std::map<std::string, ResourceMask> &cancellations, std::size_t &cancellationBytes,
                             EntityImportKind kind = EntityImportKind::SCRIPT_REGEX);

  Match matchImported(std::string_view host, Resource resource, Party party) const noexcept;
  Match matchRequestImpl(Request request, Party party) const noexcept;
  Match matchContextImpl(Request request, std::string_view url, Party party,
                         const WildcardCandidates &wildcardCandidates) const noexcept;
  Match matchSiteImpl(Request request, std::string_view url, Party party, std::string_view sourceHost, bool opaque,
                      std::uint64_t *sharedRegexBudget = nullptr) const noexcept;
  Match matchFragments(std::string_view url, Resource resource, Party party) const noexcept;
  void buildFragments(const std::vector<Rule> &fragments);
  static bool isFixedHostRule(const Rule &rule) noexcept;
  static std::string_view fixedHostKey(const Rule &rule) noexcept;
  void sortNetworkRules();
  Match matchFixedHostRules(std::string_view url, Request request, Party party) const noexcept;
  static NetworkPattern compileNetworkPattern(Rule rule);
  static bool matchesDnsScope(const HostScope &scope, std::string_view source) noexcept;
  void addNetworkPattern(Rule rule, bool useLiteralIndex, Ruleset &indexOwner, bool popupIndex, bool lateIndex,
                         bool finalIndex);
  WildcardCandidates selectIndexedWildcards(std::string_view url, Resource resource) const noexcept;
  static UrlAuthority urlAuthority(std::string_view url, Request request) noexcept;
  static bool matchesNetwork(const NetworkPattern &pattern,
                             std::string_view url,
                             UrlAuthority authority) noexcept;
  Match matchNetwork(std::string_view url, Request request, Party party,
                     const WildcardCandidates &wildcardCandidates) const noexcept;

  struct RegexRule {
    Rule rule;
    regex::Program program;
  };

  std::vector<RegexRule> regexRules;
  std::vector<Rule> rules;
  std::vector<Rule> hostRules;
  std::vector<std::array<std::uint8_t, 3>> scopeMethods;
  FragmentIndex fragments;
  FragmentIndex firstPartyFragments;
  std::vector<Rule> scopedTypedWildcards;
  std::vector<Rule> pingWildcards;
  std::vector<NetworkPattern> networkPatterns;
  std::vector<NetworkPattern> labelNetworkPatterns;
  std::vector<NetworkPattern> extraLabelNetworkPatterns;
  std::vector<NetworkPattern> prefixLabelNetworkPatterns;
  std::vector<NetworkPattern> indexedWildcards;
  std::vector<Rule> directOverflowRules;
  std::vector<Rule> directPairRules;
  std::vector<Rule> directSeparatorRules;
  /// Popup-only automata selected through their separate literal-key index.
  std::vector<NetworkPattern> popupIndexedWildcards;
  std::vector<WildcardLiteralKey> wildcardLiteralKeys;
  /// Number of ordinary late-bank keys, whose candidate IDs follow popup IDs.
  std::size_t lateWildcardKeyCount = 0;
  std::bitset<256> wildcardKeyEndBytes;
  /// Popup-only keys and their terminal-byte prefilter.
  std::vector<WildcardLiteralKey> popupWildcardLiteralKeys;
  /// Terminal bytes occurring in popup-only keys.
  std::bitset<256> popupWildcardKeyEndBytes;
  std::vector<Rule> fixedHostRules;
  std::vector<Rule> hostPrefixRules;
  std::optional<Rule> singletonLiteral;
  std::vector<Ruleset> scopedRules;
  std::vector<Ruleset> lateScopedLabelRules;
  ScopeIndex lateScopedLabelIndex;
  std::vector<Ruleset> largeScopedExceptionRules;
  ScopeIndex largeScopedExceptionIndex;
  std::vector<Rule> lateNegativePathRules;
  ScopeIndex lateNegativePathIndex;
  std::vector<std::pair<Rule, HostScope>> incompleteScopedLiteralExceptions;
  ResourceMask incompleteScopedLiteralExceptionOverflow = 0;
  /// Fallback rules retained after the shared scope group budget is full.
  std::vector<OpaquePopupRule> opaquePopupRules;
  std::vector<OpaqueGlobRule> opaqueGlobRules;
  std::vector<Rule> dddataPopupRules;
  std::vector<Rule> lateLiteralRules;
  std::vector<Rule> incompleteFirstPartyNavigationExceptions;
  ResourceMask incompleteFirstPartyNavigationExceptionOverflow = 0;
  std::vector<EntityScope> entityScopes;
  std::vector<Ruleset> entityMatchers;
  ScopeIndex sourceIndex;
  ScopeIndex destinationIndex;
  /// A discarded qualified document exception can protect any ordinary document block.
  bool uncertainDocumentRegexException = false;
  /// Resource kinds protected by an omitted first-party entity exception.
  ResourceMask uncertainEntityFirstPartyExceptions = 0;
  std::optional<StrictScopeMasks> strictScopes;
  std::uint32_t cosmeticExceptionKinds = 0;
  std::uint32_t inlinePolicies = 0;
};

} // namespace dromyuq

namespace dromyuq {
namespace {

bool validUtf8(std::string_view value) noexcept {
  auto rest = value;

  while (!rest.empty()) {
    const auto lead = static_cast<unsigned char>(rest.front());

    rest.remove_prefix(1);

    if (lead == 0) {
      return false;
    }

    if (lead < 0x80) {
      continue;
    }

    if (lead < 0xC2 || lead > 0xF4) {
      return false;
    }

    const std::size_t length = lead < 0xE0 ? 1 : lead < 0xF0 ? 2 : 3;

    if (rest.size() < length) {
      return false;
    }

    const auto second = static_cast<unsigned char>(rest.front());

    if ((lead == 0xE0 && second < 0xA0) || (lead == 0xED && second > 0x9F) ||
        (lead == 0xF0 && second < 0x90) || (lead == 0xF4 && second > 0x8F)) {
      return false;
    }

    for (const auto byte : rest.substr(0, length)) {
      if ((static_cast<unsigned char>(byte) & 0xC0) != 0x80) {
        return false;
      }
    }

    rest.remove_prefix(length);
  }

  return true;
}

char asciiLower(char value) noexcept {
  return value >= 'A' && value <= 'Z' ? static_cast<char>(value + ('a' - 'A'))
                                      : value;
}

std::string_view withoutRootDot(std::string_view host) noexcept {
  if (host.ends_with('.')) {
    host.remove_suffix(1);
  }

  return host;
}

bool digit(char value) noexcept { return value >= '0' && value <= '9'; }

// Numeric IPv6 only: no zone IDs, embedded IPv4 or IPvFuture. The result is a fixed lowercase spelling.
bool canonicalIPv6(std::string_view text, std::array<char, 39> &out) noexcept {
  if (text.starts_with('[') && text.ends_with(']'))
    text = text.substr(1, text.size() - 2);
  if (text.empty() || text.size() > 39 || !text.contains(':'))
    return false;
  std::array<unsigned, 8> groups{};
  constexpr std::size_t NO_COMPRESSION = 9;
  std::size_t count = 0, compression = NO_COMPRESSION, position = 0;
  if (text.starts_with("::")) {
    compression = 0;
    position = 2;
  }
  while (position < text.size()) {
    if (count == groups.size())
      return false;
    const auto end = text.find(':', position);
    const auto part = text.substr(position, end - position);
    if (part.empty() || part.size() > 4)
      return false;
    unsigned value = 0;
    for (char c : part) {
      c = asciiLower(c);
      if (!digit(c) && (c < 'a' || c > 'f'))
        return false;
      value = value * 16 + (digit(c) ? c - '0' : c - 'a' + 10);
    }
    groups[count++] = value;
    if (end == text.npos) {
      position = text.size();
      break;
    }
    position = end + 1;
    if (position == text.size())
      return false;
    if (text[position] == ':') {
      if (compression != NO_COMPRESSION)
        return false;
      compression = count;
      ++position;
    }
  }
  if (compression == NO_COMPRESSION ? count != 8 : count >= 8)
    return false;
  if (compression != NO_COMPRESSION) {
    const auto zeros = 8 - count;
    for (std::size_t i = count; i > compression; --i)
      groups[i + zeros - 1] = groups[i - 1];
    std::fill(groups.begin() + compression, groups.begin() + compression + zeros, 0);
  }
  constexpr std::string_view HEX = "0123456789abcdef";
  for (std::size_t i = 0; i < 8; ++i) {
    for (std::size_t j = 0; j < 4; ++j)
      out[i * 5 + j] = HEX[(groups[i] >> ((3 - j) * 4)) & 15];
    if (i != 7)
      out[i * 5 + 4] = ':';
  }
  return true;
}

enum class HostSyntax {
  COMPLETE,
  PREFIX
};
constexpr std::size_t MAX_HOST_LABEL_BYTES = 63;

bool validHost(std::string_view host, HostSyntax syntax = HostSyntax::COMPLETE,
               bool targetUnderscores = false) noexcept {
  if (host.empty() || host.size() >= MAX_HOST_BYTES) {
    return false;
  }

  constexpr std::size_t IPV4_LABELS = 4;
  constexpr unsigned int MAX_OCTET = 255;

  const bool numeric = syntax == HostSyntax::COMPLETE &&
                       host.find_first_not_of("0123456789.") == host.npos;

  if (numeric && std::ranges::count(host, '.') != IPV4_LABELS - 1) {
    return false;
  }

  while (true) {
    const auto dot = host.find('.');
    const auto label = host.substr(0, dot);

    if (label.empty() || label.size() > MAX_HOST_LABEL_BYTES ||
        label.front() == '-' || label.back() == '-') {
      return false;
    }

    if (numeric) {
      if (label.size() > 3 || (label.size() > 1 && label.front() == '0')) {
        return false;
      }

      unsigned int octet = 0;

      for (const char character : label) {
        octet = octet * 10 + static_cast<unsigned int>(character - '0');
      }

      if (octet > MAX_OCTET) {
        return false;
      }
    } else {
      for (std::size_t index = 0; index < label.size(); ++index) {
        const char character = label[index];
        const auto lower = asciiLower(character);

        if (!digit(lower) && (lower < 'a' || lower > 'z') && lower != '-' &&
            !(targetUnderscores && lower == '_' && index != 0 && dot != host.npos)) {
          return false;
        }
      }
    }

    if (dot == host.npos) {
      return true;
    }

    host.remove_prefix(dot + 1);
  }
}

bool validTargetHost(std::string_view host, HostSyntax syntax = HostSyntax::COMPLETE) noexcept {
  return validHost(host, syntax, true);
}

bool matchesHost(std::string_view host, std::string_view pattern,
                 bool exact) noexcept {
  if (host.size() < pattern.size()) {
    return false;
  }

  const auto prefixBytes = host.size() - pattern.size();

  if (prefixBytes != 0 && (exact || host[prefixBytes - 1] != '.')) {
    return false;
  }

  return std::ranges::equal(host.substr(prefixBytes), pattern, {}, asciiLower);
}

std::string_view trim(std::string_view text) noexcept {
  constexpr std::string_view SPACE = " \t";

  const auto first = text.find_first_not_of(SPACE);

  return first == text.npos ? std::string_view{} : text.substr(first, text.find_last_not_of(SPACE) - first + 1);
}

struct ImportLine {
  std::string_view text;
  std::uint32_t number;
  ImportDisposition disposition = ImportDisposition::IGNORED;
  bool candidate = false;
  bool activeInclude = false;
};

/// Result of evaluating one conditional directive expression.
enum class Condition {
  FALSE_VALUE, ///< A recognized false expression.
  TRUE_VALUE,  ///< A recognized true expression.
  UNKNOWN,     ///< An unknown token leaves both branches eligible.
  INVALID      ///< Malformed syntax excludes both branches.
};

// Pale Moon 35.1 desktop compatibility environment. Capabilities are false
// until the corresponding browser integration has been qualified.
/// Evaluate one compatibility-environment token, including unary negation.
Condition conditionToken(std::string_view token) noexcept {
  const bool negate = token.starts_with('!');
  if (negate)
    token.remove_prefix(1);
  if (token.empty())
    return Condition::INVALID;
  for (const char c : token) {
    if (!((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_'))
      return Condition::INVALID;
  }
  const bool enabled = token == "env_legacy" || token == "ext_ublock";
  constexpr std::array known{"false",
                             "ext_abp",
                             "ext_ubol",
                             "ext_devbuild",
                             "env_brave",
                             "env_chromium",
                             "env_edge",
                             "env_firefox",
                             "env_mobile",
                             "env_mv3",
                             "env_safari",
                             "adguard",
                             "adguard_app_android",
                             "adguard_app_cli",
                             "adguard_app_ios",
                             "adguard_app_mac",
                             "adguard_app_windows",
                             "adguard_ext_android_cb",
                             "adguard_ext_chromium",
                             "adguard_ext_chromium_mv3",
                             "adguard_ext_edge",
                             "adguard_ext_firefox",
                             "adguard_ext_opera",
                             "adguard_ext_safari"};
  if (!enabled && !token.starts_with("cap_") && !std::ranges::contains(known, token))
    return Condition::UNKNOWN;
  return enabled != negate ? Condition::TRUE_VALUE : Condition::FALSE_VALUE;
}

/// Evaluate a condition from left to right with upstream short-circuit semantics.
Condition evaluateCondition(std::string_view expression) noexcept {
  expression = trim(expression);
  if (expression.starts_with('(') && expression.ends_with(')'))
    expression = trim(expression.substr(1, expression.size() - 2));
  Condition result = Condition::INVALID;
  bool conjunction = false;
  bool operand = true;
  bool frozen = false;
  while (!expression.empty()) {
    const auto end = expression.find_first_of(" \t");
    const auto token = expression.substr(0, end);
    expression = end == expression.npos ? std::string_view{} : trim(expression.substr(end));
    if (!operand) {
      if (token != "&&" && token != "||")
        return Condition::INVALID;
      conjunction = token == "&&";
      operand = true;
      continue;
    }
    const auto value = conditionToken(token);
    if (value == Condition::INVALID)
      return value;
    if (result == Condition::INVALID) {
      result = value;
    } else if (!frozen) {
      // Upstream resolves each right-hand token before applying the Boolean operator.
      if (value == Condition::UNKNOWN) {
        result = Condition::UNKNOWN;
        frozen = true;
      } else if (conjunction ? result == Condition::TRUE_VALUE : result != Condition::TRUE_VALUE) {
        result = value;
      }
    }
    operand = false;
  }
  return operand ? Condition::INVALID : result;
}

/// Bounded nested-conditional state shared by both import passes.
struct ConditionalState {
  /// Saved parent decision and current branch selection.
  struct Frame {
    bool parent;         ///< Parent branch or unconditional root was active.
    Condition condition; ///< Result of the corresponding if expression.
    bool alternate;      ///< The else directive has been seen.
  };

  std::array<Frame, 64> frames{}; ///< Stored nesting before the depth limit.
  std::size_t depth = 0;          ///< Number of stored conditional frames.
  std::size_t overflow = 0;       ///< Additional excluded nesting until its closing directives.
  bool active = true;             ///< Current branch may contribute rules.
};

ImportLine nextImportLine(std::string_view &text, std::uint32_t &number, ConditionalState &conditional) noexcept {
  constexpr std::string_view UTF8_BOM = "\xEF\xBB\xBF";
  const auto newline = text.find('\n');
  auto line = text.substr(0, newline);
  ++number;

  if (number == 1 && line.starts_with(UTF8_BOM)) {
    line.remove_prefix(UTF8_BOM.size());
  }

  if (newline != text.npos && line.ends_with('\r')) {
    line.remove_suffix(1);
  }

  const bool valid = validUtf8(line) && !line.contains('\r');
  line = trim(line);
  ImportLine result{line, number};
  result.activeInclude = valid && conditional.active && line.starts_with("!#include ") &&
                         !trim(line.substr(10)).empty();

  // An invalid condition must still hide the following conditional content.
  if (line.starts_with("!#if")) {
    const auto condition = valid && line.starts_with("!#if ") ? evaluateCondition(line.substr(5)) : Condition::INVALID;
    if (conditional.depth == conditional.frames.size() || conditional.overflow != 0) {
      ++conditional.overflow;
      conditional.active = false;
    } else {
      conditional.frames[conditional.depth++] = {conditional.active, condition, false};
      conditional.active = conditional.active && condition != Condition::FALSE_VALUE && condition != Condition::INVALID;
    }
    result.disposition = ImportDisposition::DIRECTIVE;
  } else if (valid && line == "!#else" && conditional.overflow == 0 && conditional.depth != 0) {
    auto &frame = conditional.frames[conditional.depth - 1];
    if (frame.alternate)
      frame.condition = Condition::INVALID;
    frame.alternate = true;
    conditional.active =
      frame.parent && frame.condition != Condition::TRUE_VALUE && frame.condition != Condition::INVALID;
    result.disposition = ImportDisposition::DIRECTIVE;
  } else if (valid && line == "!#endif") {
    if (conditional.overflow != 0) {
      --conditional.overflow;
      if (conditional.overflow == 0 && conditional.depth != 0) {
        const auto &frame = conditional.frames[conditional.depth - 1];
        conditional.active =
          frame.parent && frame.condition != Condition::INVALID &&
          (frame.condition == Condition::UNKNOWN || (frame.condition == Condition::TRUE_VALUE) != frame.alternate);
      }
    } else if (conditional.depth != 0) {
      conditional.active = conditional.frames[--conditional.depth].parent;
    }

    result.disposition = ImportDisposition::DIRECTIVE;
  } else if (!conditional.active || line.starts_with("!#")) {
    result.disposition = ImportDisposition::DIRECTIVE;
  } else {
    result.candidate = valid && !line.empty() && !line.starts_with('!') && line != "[Adblock Plus 2.0]" &&
                       line != "[Adblock Plus 1.1]" && line != "[Adblock Plus]" && line != "[Adblock]";
  }

  if (!valid) {
    result.disposition = ImportDisposition::INVALID;
  }

  text = newline == text.npos ? std::string_view{} : text.substr(newline + 1);
  return result;
}

bool tokenCharacter(char character) noexcept {
  return character == '%' || digit(character) ||
         (asciiLower(character) >= 'a' && asciiLower(character) <= 'z');
}

// Reproduce the pinned parser's ASCII pattern normalization, not glob
// equivalence. Serialized identity must retain otherwise redundant units.
std::optional<std::string> cancellationPattern(std::string_view pattern,
                                               bool scoped) {
  constexpr std::size_t UBO_PATTERN_BYTES = 1024;
  constexpr std::size_t MIN_TRAILING_TOKEN = 7;
  constexpr unsigned HOST_ANCHOR = 4;
  constexpr unsigned LEFT_ANCHOR = 2;
  constexpr unsigned RIGHT_ANCHOR = 1;
  const bool wildcard = pattern.contains('*');
  const bool hostname = pattern.starts_with("||") && pattern.ends_with('^') && !wildcard && pattern.size() > 3 &&
                        validTargetHost(pattern.substr(2, pattern.size() - 3)) &&
                        tokenCharacter(pattern[pattern.size() - 2]) &&
                        std::ranges::none_of(pattern, [](char character) {
                          return character >= 'A' && character <= 'Z';
                        });
  unsigned anchor = 0;

  if (hostname) {
    pattern = pattern.substr(2, pattern.size() - 3);
  } else {
    if (pattern.starts_with("||")) {
      pattern.remove_prefix(2);
      anchor =
        !pattern.empty() && tokenCharacter(pattern.front()) ? HOST_ANCHOR : 0u;
    } else if (pattern.starts_with('|')) {
      pattern.remove_prefix(1);
      anchor =
        !pattern.empty() && tokenCharacter(pattern.front()) ? LEFT_ANCHOR : 0u;
    }

    if (pattern.ends_with('|')) {
      if (pattern.size() > 1 && pattern[pattern.size() - 2] != '*') {
        anchor |= RIGHT_ANCHOR;
      }

      pattern.remove_suffix(1);
    }

    const auto leading = pattern.find_first_not_of('*');
    if (wildcard && leading != pattern.npos &&
        !tokenCharacter(pattern[leading])) {
      pattern.remove_prefix(leading);
    }

    auto trailing = pattern.find_last_not_of('*');
    if (trailing != pattern.npos && trailing > 0 && pattern[trailing] == '^' &&
        pattern[trailing - 1] == '*') {
      pattern = pattern.substr(0, trailing);
    }

    trailing = pattern.find_last_not_of('*');
    const auto stars =
      trailing == pattern.npos ? 0 : pattern.size() - trailing - 1;
    if (wildcard && stars != 0) {
      std::size_t tokenRun = 0;
      for (auto position = trailing + 1;
           position != 0 && tokenCharacter(pattern[position - 1]); --position) {
        ++tokenRun;
      }

      const auto removed =
        !tokenCharacter(pattern[trailing]) || tokenRun >= MIN_TRAILING_TOKEN
          ? stars
          : stars - 1;
      if (removed != 0) {
        const auto end = pattern.size() - removed;
        const bool preserveRegexBoundary =
          pattern.front() == '/' && end != 0 && pattern[end - 1] == '/';
        pattern.remove_suffix(removed - (preserveRegexBoundary ? 1u : 0u));
      }
    }
  }

  if (pattern.empty() || pattern.size() > UBO_PATTERN_BYTES) {
    return std::nullopt;
  }

  std::string normalized(pattern);
  std::ranges::transform(normalized, normalized.begin(), asciiLower);

  // uBO splits just-origin domain lists into independent atoms. Their identity
  // requires a separate compiler path, not the whole-scope key used here.
  if (scoped && !hostname && anchor == LEFT_ANCHOR &&
      (normalized == "http:" || normalized == "https:" ||
       normalized == "http*:" || normalized == "http://" ||
       normalized == "https://" || normalized == "http*://")) {
    return std::nullopt;
  }

  std::string result;
  result.push_back(hostname ? 'H' : 'P');
  result.push_back(static_cast<char>(anchor));
  result += normalized;

  return result;
}

bool control(char character) noexcept {
  const auto byte = static_cast<unsigned char>(character);

  return byte < 0x20 || byte == 0x7F;
}

bool validRequest(Request request) noexcept {
  const bool validScheme = request.resource == Resource::WEBSOCKET
                             ? request.scheme == "ws" || request.scheme == "wss"
                             : request.scheme == "http" || request.scheme == "https";

  std::array<char, 39> address;
  return validScheme && std::ranges::contains(SUPPORTED_RESOURCES, request.resource) &&
         (validTargetHost(withoutRootDot(request.host)) || canonicalIPv6(request.host, address)) &&
         request.path.size() <= MAX_PATH_BYTES && request.path.starts_with('/') && !request.path.contains('#') &&
         validUtf8(request.path) && !std::ranges::any_of(request.path, control);
}

// Set the spare high bit on ordinary blocks so a minimum over a block slot
// chooses an important block first and the earlier line within a priority.
constexpr std::uint32_t ORDINARY_BLOCK_BIT = std::uint32_t{1} << 31;
static_assert(MAX_IMPORT_LINES < ORDINARY_BLOCK_BIT);

std::uint32_t earlierLine(std::uint32_t first, std::uint32_t second) noexcept {
  return first == 0 ? second : second == 0 ? first : std::min(first, second);
}

Match combineMatch(Match first, Match second) noexcept {
  if (first.decision == Decision::NO_MATCH) {
    return second;
  }

  if (second.decision == Decision::NO_MATCH) {
    return first;
  }

  if (first.important != second.important) {
    return first.important ? first : second;
  }

  if (first.decision != second.decision) {
    return first.decision == Decision::EXCEPTION ? first : second;
  }

  return first.line <= second.line ? first : second;
}

bool validQueryBrackets(std::string_view pattern, bool opaque = false) noexcept {
  const auto bracket = pattern.find_first_of("[]");
  if (bracket == pattern.npos) {
    return true;
  }
  if (opaque || pattern.find('?') >= bracket) {
    return false;
  }

  bool open = false;
  std::size_t contents = 0;
  constexpr std::size_t MAX_BRACKET_CONTENT_BYTES = 64;
  for (const char character : pattern.substr(bracket)) {
    if (character == '[') {
      if (open)
        return false;
      open = true;
      contents = 0;
    } else if (character == ']') {
      if (!open)
        return false;
      open = false;
    } else if (open) {
      const auto lower = asciiLower(character);
      if (++contents > MAX_BRACKET_CONTENT_BYTES ||
          (!digit(lower) && (lower < 'a' || lower > 'z') && lower != '_' && lower != '-'))
        return false;
    }
  }
  return !open;
}

bool validFragment(std::string_view pattern) noexcept {
  if (pattern.size() < 3 ||
      (pattern.starts_with('/') && pattern.ends_with('/'))) {
    return false;
  }

  const auto initial = asciiLower(pattern.front());
  constexpr std::string_view LITERAL_PREFIXES = "/?&-._=";
  const bool pathInitial = digit(initial) || (initial >= 'a' && initial <= 'z');
  const auto hexDigit = [](char character) noexcept {
    const auto lower = asciiLower(character);
    return digit(lower) || (lower >= 'a' && lower <= 'f');
  };
  const bool escapedInitial = initial == '%' && hexDigit(pattern[1]) && hexDigit(pattern[2]);
  const bool prefix = escapedInitial || pattern.starts_with("://") || LITERAL_PREFIXES.contains(initial) ||
                      (pathInitial && pattern.contains('/'));

  if (!prefix) {
    return false;
  }

  if (!validQueryBrackets(pattern))
    return false;
  constexpr std::string_view PUNCTUATION = "._-~:/?&=%+,;@[]";
  bool alphanumeric = false;

  for (const char character : pattern) {
    const auto lower = asciiLower(character);
    const bool word = digit(lower) || (lower >= 'a' && lower <= 'z');

    if (!word && PUNCTUATION.find(character) == PUNCTUATION.npos) {
      return false;
    }

    alphanumeric = alphanumeric || word;
  }

  return alphanumeric;
}

struct NetworkSyntax {
  std::string_view body;
  std::uint16_t domainBytes = 0;
  bool start = false;
  bool end = false;
  bool hostPrefix = false;
  bool hostLabel = false;
  bool partialHostLabel = false;
  bool schemeWildcard = false;
  bool shortSchemeWildcard = false;
  bool scopedPopupPunctuation = false;
  bool opaqueGlob = false;
};

constexpr std::size_t WILDCARD_KEY_BYTES = 6;

bool dotSeparatorLiteral(std::string_view pattern) noexcept {
  if (!pattern.starts_with('.') || !pattern.ends_with('^') || pattern.size() <= WILDCARD_KEY_BYTES ||
      pattern.find_first_of("/*?|") != pattern.npos || pattern.find('^') != pattern.size() - 1)
    return false;
  return validFragment(pattern.substr(0, pattern.size() - 1));
}

bool shortImageSuffix(std::string_view pattern) noexcept {
  if (pattern.size() < 4 || pattern.size() > WILDCARD_KEY_BYTES || !pattern.starts_with('.') ||
      !pattern.ends_with('^')) {
    return false;
  }

  return std::ranges::all_of(pattern.substr(1, pattern.size() - 2), [](char character) {
    const auto lower = asciiLower(character);
    return digit(lower) || (lower >= 'a' && lower <= 'z');
  });
}

std::string_view scopedMediaKeyword(std::string_view pattern) noexcept {
  if (pattern.starts_with('*'))
    pattern.remove_prefix(1);

  const auto letter = [](char character) {
    const auto lower = asciiLower(character);
    return lower >= 'a' && lower <= 'z';
  };
  if (pattern.size() < WILDCARD_KEY_BYTES || pattern.size() > MAX_NETWORK_PATTERN_BYTES || !letter(pattern.front()) ||
      !pattern.contains('-') || !std::ranges::all_of(pattern, [&](char character) {
        return letter(character) || digit(character) || character == '-';
      })) {
    return {};
  }
  return pattern;
}

bool dnsScopeName(std::string_view host) noexcept {
  return validHost(host) && host.find_first_not_of("0123456789.") != host.npos;
}
constexpr std::size_t MIN_LATE_GENERIC_LITERAL_BYTES = 4;
constexpr std::size_t MIN_EXTRA_INDEXED_LITERAL_BYTES = 10;
constexpr std::size_t MAX_EXTRA_INDEXED_RULES_PER_KEY = 4;
constexpr std::uint64_t WILDCARD_KEY_MASK = (std::uint64_t{1} << (8 * WILDCARD_KEY_BYTES)) - 1;

std::string_view requiredNetworkLiteral(std::string_view pattern, std::size_t begin = 0) noexcept {
  auto longest = pattern.substr(begin, 0);

  while (begin < pattern.size()) {
    const auto end = pattern.find_first_of("*^", begin);
    const auto literal = pattern.substr(begin, end - begin);
    if (literal.size() > longest.size()) {
      longest = literal;
    }
    if (end == pattern.npos) {
      break;
    }
    begin = end + 1;
  }
  return longest;
}

// Every literal run must occur in order without overlap; the NFA still checks separators and anchors.
bool containsOrderedNetworkLiterals(std::string_view pattern, std::string_view url) noexcept {
  while (!pattern.empty()) {
    const auto end = pattern.find_first_of("*^");
    const auto literal = pattern.substr(0, end);
    if (!literal.empty()) {
      const auto position = url.find(literal);
      if (position == url.npos)
        return false;
      url.remove_prefix(position + literal.size());
    }
    if (end == pattern.npos)
      break;
    pattern.remove_prefix(end + 1);
  }
  return true;
}

std::uint64_t appendWildcardKeyByte(std::uint64_t prefix, char byte) noexcept {
  return ((prefix << 8) | static_cast<unsigned char>(byte)) & WILDCARD_KEY_MASK;
}

std::optional<NetworkSyntax> networkSyntax(std::string_view pattern, bool scopedPopup, bool popupOnly) noexcept {
  NetworkSyntax syntax{pattern};
  const bool domain = pattern.starts_with("||");

  if (domain) {
    syntax.body.remove_prefix(2);
  } else if (pattern.starts_with('|')) {
    syntax.start = true;
    syntax.body.remove_prefix(1);
  }

  if (syntax.body.ends_with('|')) {
    syntax.end = true;
    syntax.body.remove_suffix(1);
  }

  const auto body = syntax.body;

  const bool anchoredSlashLiteral = !domain && !syntax.start && syntax.end && body.starts_with('/') &&
                                    body.ends_with('/') && body.find_first_of("*^") == body.npos &&
                                    validFragment(body.substr(0, body.size() - 1));
  if (body.size() < 3 || (body.starts_with('/') && body.ends_with('/') && !anchoredSlashLiteral)) {
    return std::nullopt;
  }

  if (domain) {
    const auto boundary = body.find_first_of("/^:");
    const auto host = body.substr(0, boundary);

    const auto wildcard = host.find('*');
    const auto firstDot = host.find('.');

    if (wildcard != host.npos) {
      const bool partial = wildcard < firstDot;
      const auto bytes = partial ? wildcard : firstDot;
      const auto prefix = host.substr(0, bytes);
      if (prefix.empty() || prefix.size() > MAX_HOST_LABEL_BYTES) {
        return std::nullopt;
      }

      // A partial label can include the hyphens before its wildcard suffix.
      const auto lastNonHyphen = prefix.find_last_not_of('-');
      const auto check = partial ? prefix.substr(0, lastNonHyphen == prefix.npos ? 0 : lastNonHyphen + 1) : prefix;
      if (!validTargetHost(check, HostSyntax::PREFIX)) {
        return std::nullopt;
      }

      syntax.domainBytes = static_cast<std::uint16_t>(bytes);
      syntax.hostLabel = true;
      syntax.partialHostLabel = partial;
    } else if (boundary == body.npos) {
      if (!syntax.end && firstDot != host.npos && validTargetHost(withoutRootDot(host), HostSyntax::PREFIX)) {
        syntax.domainBytes = static_cast<std::uint16_t>(firstDot);
        syntax.hostPrefix = true;
        return syntax;
      }

      return std::nullopt;
    } else {
      if (!validTargetHost(host) ||
          (body[boundary] == ':' && (boundary + 1 == body.size() || !digit(body[boundary + 1])))) {
        return std::nullopt;
      }

      syntax.domainBytes = static_cast<std::uint16_t>(host.size());
    }
  } else {
    const auto first = body.find_first_not_of('*');

    if (first == body.npos) {
      return std::nullopt;
    }

    const auto rest = body.substr(first);
    const auto initial = asciiLower(rest.front());
    const bool pathInitial = digit(initial) ||
                             (initial >= 'a' && initial <= 'z') ||
                             initial == '-' || initial == '_' || initial == '.';
    const bool dashPattern =
      initial == '-' && !syntax.start && body.find_first_of("*^") != body.npos;
    const auto schemeLiteral = rest.starts_with("://") && body.contains('*') ? requiredNetworkLiteral(body).size() : 0;
    syntax.schemeWildcard = schemeLiteral >= WILDCARD_KEY_BYTES;
    syntax.shortSchemeWildcard = schemeLiteral >= MIN_LATE_GENERIC_LITERAL_BYTES && !syntax.schemeWildcard;
    syntax.scopedPopupPunctuation =
      scopedPopup && (body == "/&*^" ||
                      (body.starts_with('^') && requiredNetworkLiteral(body).size() >= MIN_LATE_GENERIC_LITERAL_BYTES));
    const bool opaquePopup = scopedPopup && syntax.start && (rest.starts_with("about:") || rest.starts_with("blob:"));
    syntax.opaqueGlob = popupOnly && syntax.start && (body.starts_with("javascript:") || body.starts_with("data:"));
    const bool dddata = popupOnly && syntax.start && !syntax.end &&
                        std::ranges::equal(body, std::string_view("dddata:text"), {}, asciiLower, asciiLower);
    const bool safePrefix = dddata || opaquePopup || syntax.opaqueGlob || syntax.schemeWildcard ||
                            syntax.shortSchemeWildcard || syntax.scopedPopupPunctuation || rest.starts_with('/') ||
                            rest.starts_with('?') || rest.starts_with('&') || dashPattern ||
                            (pathInitial && rest.contains('/')) || (rest.starts_with('.') && rest.contains('?')) ||
                            (!syntax.start && !syntax.end && dotSeparatorLiteral(body));

    if (!safePrefix) {
      return std::nullopt;
    }
  }

  const bool opaque = syntax.opaqueGlob || (syntax.start && (body.starts_with("about:") || body.starts_with("blob:")));
  if (!validQueryBrackets(body, opaque))
    return std::nullopt;
  constexpr std::string_view PUNCTUATION = "._-~:/?&=%+,;@*^!|[]";
  bool alphanumeric = false;

  for (const char character : body) {
    const auto lower = asciiLower(character);
    const bool word = digit(lower) || (lower >= 'a' && lower <= 'z');

    if (!word && PUNCTUATION.find(character) == PUNCTUATION.npos) {
      return std::nullopt;
    }

    alphanumeric = alphanumeric || word;
  }

  return alphanumeric || syntax.scopedPopupPunctuation ? std::optional{syntax} : std::nullopt;
}

bool networkSeparator(char character) noexcept {
  const auto lower = asciiLower(character);

  return !digit(lower) && (lower < 'a' || lower > 'z') && character != '_' &&
         character != '.' && character != '-' && character != '%';
}

bool matchesTerminalSeparator(std::string_view url, std::string_view literal) noexcept {
  for (auto position = url.find(literal); position != url.npos; position = url.find(literal, position + 1)) {
    const auto end = position + literal.size();

    if (end == url.size() || networkSeparator(url[end])) {
      return true;
    }
  }

  return false;
}

bool matchesScopedLiteral(std::string_view url, std::string_view pattern) noexcept {
  const auto literal = pattern.substr(0, pattern.size() - 1);
  return pattern.ends_with('^') ? matchesTerminalSeparator(url, literal) : url.contains(literal);
}

std::optional<Resource> resourceOption(std::string_view option) noexcept {
  struct Option {
    std::string_view name;
    Resource resource;
  };

  constexpr std::array OPTIONS{Option{"script", Resource::SCRIPT},
                               Option{"image", Resource::IMAGE},
                               Option{"subdocument", Resource::SUBDOCUMENT},
                               Option{"frame", Resource::SUBDOCUMENT},
                               Option{"stylesheet", Resource::STYLESHEET},
                               Option{"css", Resource::STYLESHEET},
                               Option{"xmlhttprequest", Resource::XMLHTTPREQUEST},
                               Option{"xhr", Resource::XMLHTTPREQUEST},
                               Option{"popup", Resource::POPUP},
                               Option{"popunder", Resource::POPUNDER},
                               Option{"media", Resource::MEDIA},
                               Option{"document", Resource::DOCUMENT},
                               Option{"doc", Resource::DOCUMENT},
                               Option{"font", Resource::FONT},
                               Option{"object", Resource::OBJECT},
                               Option{"object-subrequest", Resource::OBJECT},
                               Option{"ping", Resource::PING},
                               Option{"beacon", Resource::PING},
                               Option{"websocket", Resource::WEBSOCKET},
                               Option{"other", Resource::OTHER},
                               Option{"inline-script", Resource::INLINE_SCRIPT},
                               Option{"inline-font", Resource::INLINE_FONT},
                               Option{"ghide", Resource::GENERICHIDE},
                               Option{"generichide", Resource::GENERICHIDE},
                               Option{"shide", Resource::SPECIFICHIDE},
                               Option{"specifichide", Resource::SPECIFICHIDE}};

  const auto found = std::ranges::find(OPTIONS, option, &Option::name);

  return found == OPTIONS.end() ? std::nullopt : std::optional{found->resource};
}

struct PartyOption {
  std::uint8_t token;
  std::uint8_t side;
};

inline constexpr std::uint8_t FIRST_PARTY_SIDE = 1;
inline constexpr std::uint8_t THIRD_PARTY_SIDE = 2;

std::optional<PartyOption> partyOption(std::string_view option) noexcept {
  const bool negated = option.starts_with('~');

  if (negated) {
    option.remove_prefix(1);
  }

  const bool first = option == "first-party" || option == "1p";
  const bool third = option == "third-party" || option == "3p";

  if (!first && !third) {
    return std::nullopt;
  }

  const auto token = first ? FIRST_PARTY_SIDE : THIRD_PARTY_SIDE;
  const auto side = first != negated ? FIRST_PARTY_SIDE : THIRD_PARTY_SIDE;

  return PartyOption{token, side};
}

std::uint8_t httpMethodBit(std::string_view method) noexcept {
  constexpr std::array<std::string_view, 8> UPPER{"GET",    "HEAD",    "POST",    "PUT",
                                                  "DELETE", "CONNECT", "OPTIONS", "PATCH"};
  constexpr std::array<std::string_view, 8> LOWER{"get",    "head",    "post",    "put",
                                                  "delete", "connect", "options", "patch"};
  for (std::size_t index = 0; index < UPPER.size(); ++index) {
    if (method == UPPER[index] || method == LOWER[index])
      return static_cast<std::uint8_t>(1u << index);
  }
  return 0;
}

std::size_t fragmentSlot(bool exception, Resource resource,
                         bool thirdParty) noexcept {
  constexpr auto RESOURCE_TYPES = ALL_HTTP_RESOURCES.size();
  constexpr std::size_t PARTY_RESTRICTIONS = 2;
  const auto httpIndex =
    static_cast<std::size_t>(std::ranges::find(ALL_HTTP_RESOURCES, resource) -
                             ALL_HTTP_RESOURCES.begin());

  return (exception ? RESOURCE_TYPES * PARTY_RESTRICTIONS : 0) +
         httpIndex * PARTY_RESTRICTIONS + (thirdParty ? 1 : 0);
}

} // namespace

bool Ruleset::preparseFilters(std::string_view text, std::span<std::uint8_t> dispositions,
                              std::uint32_t &lines) noexcept {
  lines = 0;
  if (text.size() > MAX_IMPORT_BYTES)
    return false;
  const auto count =
    static_cast<std::uint32_t>(std::ranges::count(text, '\n') + (!text.empty() && text.back() != '\n'));
  if (count > MAX_IMPORT_LINES || dispositions.size() < count)
    return false;
  ConditionalState conditional;
  while (!text.empty()) {
    const auto item = nextImportLine(text, lines, conditional);
    dispositions[lines - 1] = item.activeInclude ? 2 : item.candidate ? 1 : static_cast<std::uint8_t>(item.disposition);
  }
  return true;
}

std::expected<Ruleset::Rule, std::uint32_t> Ruleset::parseRule(std::string_view text, std::uint32_t line) {
  const bool exception = text.starts_with("@@");

  if (exception) {
    text.remove_prefix(2);
  }

  const auto option = text.find('$');
  const auto type =
    option == text.npos ? std::string_view{} : text.substr(option);
  auto pattern = text.substr(0, option);

  if (option != text.npos && type != "$script" && type != "$image") {
    return std::unexpected(line);
  }

  const bool host = pattern.starts_with("||");
  bool exactHost = false;
  std::array<char, 39> address;

  if (host) {
    if (!pattern.ends_with('^') || pattern.size() <= 3) {
      return std::unexpected(line);
    }

    pattern = pattern.substr(2, pattern.size() - 3);
    const bool ipv6 = pattern.starts_with('[') && pattern.ends_with(']') && canonicalIPv6(pattern, address);
    if (ipv6) {
      pattern = std::string_view(address.data(), address.size());
    } else {
      if (pattern.find_first_of(":[]") != pattern.npos)
        return std::unexpected(line);
      pattern = withoutRootDot(pattern);
      if (!validTargetHost(pattern))
        return std::unexpected(line);
    }
    exactHost = ipv6 || pattern.find_first_not_of("0123456789.") == pattern.npos;
  } else if (pattern.size() < 2 || !pattern.starts_with('/') ||
             pattern.find_first_of("*^|#") != pattern.npos ||
             std::ranges::any_of(pattern, control)) {
    return std::unexpected(line);
  }

  const auto resources = type == "$script"  ? resourceBit(Resource::SCRIPT)
                         : type == "$image" ? resourceBit(Resource::IMAGE)
                                            : LEGACY_DEFAULT_RESOURCES;

  const auto action = exception ? RuleAction::EXCEPTION : RuleAction::BLOCK;
  Rule rule{.pattern = std::string(pattern),
            .line = line,
            .resources = resources,
            .action = action,
            .host = host,
            .exactHost = exactHost};

  if (host) {
    std::ranges::transform(rule.pattern, rule.pattern.begin(), asciiLower);
  }

  return rule;
}

std::expected<Ruleset::Rule, std::uint32_t> Ruleset::parseFilterRule(std::string_view text, std::uint32_t line,
                                                                     FilterScopes &scopes,
                                                                     CancellationIdentity *identity, bool *matchCase,
                                                                     ImportPriority *priority, std::size_t scopeLimit,
                                                                     bool parentSourceScoped) {
  const bool exception = text.starts_with("@@");

  if (exception) {
    text.remove_prefix(2);
  }

  auto separator = text.find('$');
  bool regexPattern = false;
  std::size_t regexEnd = 0;
  if (text.starts_with('/')) {
    bool escaped = false;
    for (std::size_t index = 1; index < text.size(); ++index) {
      if (!escaped && text[index] == '/') {
        if (index + 1 == text.size() || text[index + 1] == '$') {
          regexPattern = true;
          regexEnd = index;
          separator = index + 1 == text.size() ? text.npos : index + 1;
        }
        break;
      }
      escaped = !escaped && text[index] == '\\';
    }
  }
  auto pattern = text.substr(0, separator);
  std::string explicitHostBoundary;
  bool hostnameLookingLiteral = false;

  // In this form uBO ignores the left anchor before '*' and both trailing operators after the dot.
  if (pattern.starts_with("||*") && pattern.ends_with(".*^") && pattern.size() > 6) {
    const auto host = pattern.substr(3, pattern.size() - 6);
    if (host.contains('.') && dnsScopeName(host)) {
      pattern = pattern.substr(3, host.size() + 1);
      hostnameLookingLiteral = true;
    }
  }

  // The reference fast path treats lowercase, optionless blockers as
  // literals. Full parsing classifies complete labels as a hostname.
  if (pattern.starts_with("||")) {
    const auto host = pattern.substr(2);
    const auto lastDot = host.rfind('.');
    const auto hasUppercase = [](char character) {
      return character >= 'A' && character <= 'Z';
    };
    if (lastDot != host.npos && host.size() - lastDot > 2 &&
        (exception || separator != text.npos || std::ranges::any_of(host, hasUppercase)) &&
        validTargetHost(host, HostSyntax::PREFIX)) {
      if (!validTargetHost(host)) {
        return std::unexpected(line);
      }

      explicitHostBoundary = pattern;
      std::ranges::transform(explicitHostBoundary, explicitHostBoundary.begin(),
                             asciiLower);
      explicitHostBoundary.push_back('^');
      pattern = explicitHostBoundary;
    }
  }
  std::uint8_t partyTokens = 0;
  std::uint8_t partySides = 0;
  std::uint8_t strictSides = 0;
  ResourceMask included = 0;
  ResourceMask excluded = 0;
  bool caseSensitive = false;
  bool important = false;
  bool allTypes = false;
  bool regexBadfilter = false;
  std::size_t scopeEntries = 0;
  std::string sourceIdentity;
  std::string destinationIdentity;
  std::string denyallowIdentity;
  std::optional<HostScope> denyallow;
  auto resources = IMPORT_DEFAULT_RESOURCES;

  if (separator != text.npos) {
    auto options = text.substr(separator + 1);

    while (true) {
      const auto comma = options.find(',');
      const auto option = options.substr(0, comma);
      const bool negated = option.starts_with('~');
      const auto resourceName = negated ? option.substr(1) : option;
      const auto resource = resourceOption(resourceName);
      const bool elemhide =
        resourceName == "ehide" || resourceName == "elemhide";
      const auto party = partyOption(option);
      const auto strictSide =
        option == "strict1p" || option == "strict-first-party" ? FIRST_PARTY_SIDE
        : option == "strict3p" || option == "strict-third-party" ? THIRD_PARTY_SIDE
                                                               : 0u;

      if (party) {
        if ((partyTokens & party->token) != 0) {
          return std::unexpected(line);
        }

        partyTokens |= party->token;
        partySides |= party->side;
      } else if (strictSide != 0 && (strictSides & strictSide) == 0) {
        strictSides |= static_cast<std::uint8_t>(strictSide);
      } else if (option == "match-case" && regexPattern && !caseSensitive) {
        caseSensitive = true;
      } else if (option == "important" && !exception && !important) {
        important = true;
      } else if (option == "badfilter" && identity && !identity->badfilter && !regexBadfilter) {
        regexBadfilter = regexPattern;
        identity->badfilter = !regexPattern;
      } else if (option.starts_with("method=") && !scopes.methodPresent) {
        scopes.methodPresent = true;
        auto values = option.substr(7);
        if (values.empty())
          return std::unexpected(line);
        while (true) {
          const auto split = values.find('|');
          auto name = values.substr(0, split);
          const bool negative = name.starts_with('~');
          if (negative)
            name.remove_prefix(1);
          const auto bit = httpMethodBit(name);
          if (!bit)
            return std::unexpected(line);
          (negative ? scopes.methodExclude : scopes.methodInclude) |= bit;
          if (split == values.npos)
            break;
          values.remove_prefix(split + 1);
        }
        scopes.methodInclude &= static_cast<std::uint8_t>(~scopes.methodExclude);
      } else if (!scopes.source && (option.starts_with("domain=") || option.starts_with("from="))) {
        scopes.source = parseHostScope(option.substr(option.find('=') + 1), scopeEntries, scopes.limited,
                                       identity ? &sourceIdentity : nullptr, scopeLimit);

        if (!scopes.source) {
          return std::unexpected(line);
        }
      } else if (!scopes.destination && option.starts_with("to=")) {
        scopes.destination = parseHostScope(option.substr(3), scopeEntries, scopes.limited,
                                            identity ? &destinationIdentity : nullptr, scopeLimit);

        if (!scopes.destination) {
          return std::unexpected(line);
        }
      } else if (!denyallow && option.starts_with("denyallow=")) {
        const auto hosts = option.substr(10);

        if (hosts.contains('~')) {
          return std::unexpected(line);
        }

        denyallow =
          parseHostScope(hosts, scopeEntries, scopes.limited, identity ? &denyallowIdentity : nullptr, scopeLimit);

        if (!denyallow) {
          return std::unexpected(line);
        }
      } else if (option == "all" && !allTypes) {
        allTypes = true;
      } else if (resource || elemhide) {
        const auto bits =
          elemhide ? COSMETIC_RESOURCE_MASK : resourceBit(*resource);

        if (negated && (bits & COSMETIC_RESOURCE_MASK) != 0) {
          return std::unexpected(line);
        }

        auto &types = negated ? excluded : included;
        if (((included | excluded) & bits) != 0) {
          return std::unexpected(line);
        }
        types |= bits;
      } else {
        return std::unexpected(line);
      }

      if (comma == options.npos) {
        break;
      }

      options.remove_prefix(comma + 1);
    }

    // The browser only qualifies explicit, positively scoped third-party popunder rules.
    if (((included | excluded) & POPUNDER_RESOURCE_MASK) != 0 &&
        (included != POPUNDER_RESOURCE_MASK || excluded != 0 || allTypes || regexPattern ||
         partySides != THIRD_PARTY_SIDE || strictSides != 0 || important || !scopes.source ||
         scopes.source->positive.empty() || !scopes.source->negative.empty() || scopes.destination ||
         scopes.methodPresent || denyallow || (pattern != "*" && !validFragment(pattern)))) {
      return std::unexpected(line);
    }

    const auto documentBit = resourceBit(Resource::DOCUMENT);
    const bool negativeDocument = (excluded & documentBit) != 0 && !allTypes && !regexPattern &&
                                  pattern.starts_with('/') && !scopes.methodPresent &&
                                  (included & NAVIGATION_RESOURCE_MASK) == 0;
    scopes.negativeDocumentSyntax = negativeDocument;
    if (allTypes) {
      included |= ALL_HTTP_RESOURCE_MASK | NAVIGATION_RESOURCE_MASK | INLINE_RESOURCE_MASK;
    } else if ((excluded & EXPLICIT_RESOURCE_MASK & ~(negativeDocument ? documentBit : 0u)) != 0 ||
               ((included & NAVIGATION_RESOURCE_MASK) != 0 && excluded != 0)) {
      return std::unexpected(line);
    }

    // Cosmetic exceptions are synthetic contexts, never network type unions.
    if ((included & COSMETIC_RESOURCE_MASK) != 0 &&
        (!exception || excluded != 0 ||
         (included & ~COSMETIC_RESOURCE_MASK) != 0)) {
      return std::unexpected(line);
    }

    if (included != 0 || excluded != 0) {
      resources = static_cast<ResourceMask>(
        (included != 0 ? included : ALL_HTTP_RESOURCE_MASK) & ~excluded);
      if (resources == 0) {
        return std::unexpected(line);
      }
    }
  }

  const auto documentResource = resourceBit(Resource::DOCUMENT);
  const bool documentRegex = regexPattern && included == documentResource && excluded == 0 && !allTypes &&
                             !scopes.active() && !parentSourceScoped && !denyallow && partyTokens == 0 &&
                             strictSides == 0 && !caseSensitive && !important;
  const bool qualifiedDocumentRegex = regexPattern && included == documentResource && excluded == 0 && !allTypes &&
                                      !scopes.source && !scopes.methodPresent && !parentSourceScoped && !denyallow &&
                                      partyTokens == 0 && strictSides == 0 && !important &&
                                      (scopes.destination || caseSensitive);

  if (regexBadfilter && !documentRegex && !qualifiedDocumentRegex) {
    return std::unexpected(line);
  }

  const auto typedEmptyResources = resourceBit(Resource::XMLHTTPREQUEST) | resourceBit(Resource::POPUP) |
                                   resourceBit(Resource::GENERICHIDE) | INLINE_RESOURCE_MASK;
  const bool typedEmpty = pattern.empty() && scopes.source && !scopes.destination && included != 0 &&
                          (included & ~typedEmptyResources) == 0 && excluded == 0;

  if (priority) {
    const auto explicitTypes = included | excluded;
    if (allTypes) {
      *priority = ImportPriority::ALL_TYPES;
    } else if (documentRegex) {
      *priority = ImportPriority::DOCUMENT_REGEX;
    } else if (qualifiedDocumentRegex) {
      *priority = ImportPriority::QUALIFIED_DOCUMENT_REGEX;
    } else if (regexPattern && included == resourceBit(Resource::POPUP) && excluded == 0) {
      *priority = ImportPriority::POPUP_REGEX;
    } else if ((explicitTypes & INLINE_RESOURCE_MASK) != 0) {
      *priority = ImportPriority::INLINE_POLICY;
    } else if (typedEmpty) {
      *priority = ImportPriority::TYPED_EMPTY;
    } else if ((explicitTypes & resourceBit(Resource::WEBSOCKET)) != 0) {
      *priority = ImportPriority::WEBSOCKET;
    } else if ((explicitTypes & resourceBit(Resource::PING)) != 0) {
      *priority = ImportPriority::PING;
    } else if ((explicitTypes & resourceBit(Resource::OBJECT)) != 0) {
      *priority = ImportPriority::OBJECT;
    }
  }

  if (typedEmpty ||
      (pattern.empty() && scopes.hasHostnameScope() && (included & resourceBit(Resource::WEBSOCKET)) != 0)) {
    pattern = "*";
  }

  if (denyallow) {
    if (!scopes.source && !parentSourceScoped) {
      return std::unexpected(line);
    }

    if (!scopes.destination) {
      scopes.destination.emplace();
    }

    auto &negative = scopes.destination->negative;

    negative.insert(negative.end(), denyallow->positive.begin(),
                    denyallow->positive.end());
    std::ranges::sort(negative);
    negative.erase(std::unique(negative.begin(), negative.end()), negative.end());
  }
  scopes.extended = scopeEntries > MAX_SOURCE_DOMAINS;
  if (scopes.methodPresent &&
      (resources & (COSMETIC_RESOURCE_MASK | INLINE_RESOURCE_MASK | resourceBit(Resource::POPUP))) != 0) {
    return std::unexpected(line);
  }

  const auto party = partySides == FIRST_PARTY_SIDE   ? PartyRestriction::FIRST
                     : partySides == THIRD_PARTY_SIDE ? PartyRestriction::THIRD
                                                      : PartyRestriction::ANY;
  const auto action = exception ? RuleAction::EXCEPTION
                      : important ? RuleAction::IMPORTANT_BLOCK
                                  : RuleAction::BLOCK;
  scopes.strictParty = strictSides == FIRST_PARTY_SIDE ? StrictParty::SAME_HOST
                       : strictSides == THIRD_PARTY_SIDE ? StrictParty::DIFFERENT_HOST
                                                        : StrictParty::ANY;

  const bool directScope = !regexPattern && !allTypes && excluded == 0 && party == PartyRestriction::ANY &&
                           scopes.strictParty == StrictParty::ANY && scopes.source &&
                           (scopes.limited || !scopes.source->positive.empty()) && !scopes.destination &&
                           !scopes.methodPresent && !denyallow &&
                           std::ranges::all_of(scopes.source->positive, dnsScopeName) &&
                           std::ranges::all_of(scopes.source->negative, dnsScopeName);
  if (directScope && included == resourceBit(Resource::IMAGE) && shortImageSuffix(pattern)) {
    scopes.scopedLiteral = FilterScopes::ScopedLiteral::IMAGE_SUFFIX;
  } else if (directScope && included == resourceBit(Resource::MEDIA) && !scopedMediaKeyword(pattern).empty()) {
    scopes.scopedLiteral = FilterScopes::ScopedLiteral::MEDIA_KEYWORD;
  }

  constexpr auto frameAndPopup = resourceBit(Resource::SUBDOCUMENT) | resourceBit(Resource::POPUP);
  if (!scopes.active() && !parentSourceScoped && !regexPattern && !allTypes && !denyallow && excluded == 0 &&
      included != 0 && (included & ~frameAndPopup) == 0 && party == PartyRestriction::FIRST && pattern.size() > 4 &&
      pattern.starts_with("://") && pattern.ends_with('^')) {
    const auto hostname = pattern.substr(3, pattern.size() - 4);
    scopes.firstPartyNavigationSeparator = hostname.contains('.') && dnsScopeName(hostname);
  }

  if (!scopes.active() && !regexPattern && !allTypes && excluded == 0 && pattern.size() <= 128) {
    const auto safe = [](std::string_view value) {
      return !value.empty() && std::ranges::all_of(value, [](char c) {
        c = asciiLower(c);
        return digit(c) || (c >= 'a' && c <= 'z') || c == '_' || c == '-' || c == '.' || c == '=';
      });
    };
    const auto star = pattern.find('*');
    if (included == resourceBit(Resource::SCRIPT) && party == PartyRestriction::FIRST &&
        pattern.starts_with('=') && pattern.ends_with('=') && star != pattern.npos && star > 1 &&
        star + 1 < pattern.size() - 1 && pattern.find('*', star + 1) == pattern.npos &&
        safe(pattern.substr(0, star)) && safe(pattern.substr(star + 1))) {
      scopes.lateLiteralSyntax = 1;
    } else if (included == resourceBit(Resource::IMAGE) && party == PartyRestriction::ANY &&
               pattern.starts_with('^') && pattern.ends_with('^') && pattern.size() >= 8 &&
               safe(pattern.substr(1, pattern.size() - 2))) {
      scopes.lateLiteralSyntax = 2;
    } else if (included == resourceBit(Resource::IMAGE) && party == PartyRestriction::ANY &&
               std::ranges::count(pattern, '.') >= 2 && pattern.find_first_not_of("0123456789.") != pattern.npos &&
               validTargetHost(pattern)) {
      scopes.lateLiteralSyntax = 3;
    }
  }

  if (identity && (documentRegex || qualifiedDocumentRegex)) {
    identity->badfilter = regexBadfilter;
    identity->atoms = documentResource;
    auto &key = identity->key.emplace(qualifiedDocumentRegex ? "qualified-document-regex:" : "document-regex:");

    key.append(pattern);
    key.push_back('\0');
    if (qualifiedDocumentRegex) {
      key.push_back(static_cast<char>(caseSensitive));
      key += destinationIdentity;
      key.push_back('\0');
    }
    key.push_back(static_cast<char>(action));
  } else if (identity && !regexPattern) {
    // uBO emits one typeless atom for the ordinary network group and one per explicit type.
    identity->atoms = allTypes        ? TYPELESS_ATOM | (resources & ~ALL_HTTP_RESOURCE_MASK)
                      : included != 0 ? included
                                      : TYPELESS_ATOM;
    std::array<char, 39> address;
    if (scopes.lateLiteralSyntax == 3) {
      const auto hostnamePattern = "||" + std::string(pattern) + "^";
      identity->key = cancellationPattern(hostnamePattern, false);
    } else if (pattern.starts_with("||[") && pattern.ends_with("]^") &&
        canonicalIPv6(pattern.substr(2, pattern.size() - 3), address)) {
      identity->key = std::string("ipv6:") + std::string(address.data(), address.size());
    } else {
      identity->key =
        cancellationPattern(hostnameLookingLiteral ? text.substr(0, separator) : pattern, scopes.hasHostnameScope());
    }
    if (identity->key) {
      auto &key = *identity->key;
      key.push_back('\0');
      key += sourceIdentity;
      if (scopes.methodPresent) {
        key.push_back('\5');
        key.push_back(static_cast<char>(scopes.methodInclude));
        key.push_back(static_cast<char>(scopes.methodExclude));
      }

      if (!destinationIdentity.empty()) {
        // Host scope text uses only DNS characters, pipes and nulls.
        // Separate the two roles without changing existing source-only keys.
        key.push_back('\3');
        key += destinationIdentity;
      }

      if (denyallow) {
        key.push_back('\4');
        key += denyallowIdentity;
      }

      if (scopes.strictParty != StrictParty::ANY) {
        key.push_back('\5');
        key.push_back(static_cast<char>(scopes.strictParty));
      }

      key.push_back(static_cast<char>(party));
      key.push_back(static_cast<char>(action));
      key.push_back(static_cast<char>(excluded & 0xFFu));
      key.push_back(static_cast<char>((excluded >> 8) & 0xFFu));
      key.push_back(static_cast<char>(excluded >> 16));
    }
  }

  if (scopes.lateLiteralSyntax || scopes.scopedLiteral != FilterScopes::ScopedLiteral::NONE ||
      scopes.firstPartyNavigationSeparator) {
    Rule rule{.pattern = std::string(pattern), .line = line, .resources = resources, .action = action, .party = party};
    if (scopes.scopedLiteral == FilterScopes::ScopedLiteral::MEDIA_KEYWORD) {
      rule.pattern = scopedMediaKeyword(pattern);
      rule.pattern.push_back('*');
    }
    std::ranges::transform(rule.pattern, rule.pattern.begin(), asciiLower);
    rule.host = scopes.lateLiteralSyntax == 3;
    return rule;
  }

  if (regexPattern) {
    if (matchCase) {
      *matchCase = caseSensitive;
    }
    Rule rule{.pattern = std::string(pattern.substr(1, regexEnd - 1)),
              .line = line,
              .resources = resources,
              .action = action,
              .party = party,
              .regex = true};
    return rule;
  }

  if (pattern.starts_with("||")) {
    auto rule = parseRule(pattern, line);

    if (rule) {
      rule->action = action;
      rule->resources = resources;
      rule->party = party;

      return rule;
    }
  }

  const bool literal = hostnameLookingLiteral || validFragment(pattern);
  if (literal && pattern.starts_with('%') && priority && *priority == ImportPriority::BASE) {
    *priority = ImportPriority::EXTENDED_NETWORK;
  }
  const bool popupOnly = included == resourceBit(Resource::POPUP) && excluded == 0;
  const bool scopedPopup = popupOnly && scopes.source && !scopes.source->positive.empty();
  const bool pingWildcard =
    pattern == "*" && !scopes.active() && included == resourceBit(Resource::PING) && excluded == 0 && !allTypes;
  if (pingWildcard && priority) {
    *priority = ImportPriority::PING_WILDCARD;
  }
  const auto syntax = pattern == "*" && (scopes.hasHostnameScope() || pingWildcard)
                        ? std::optional{NetworkSyntax{pattern}}
                      : literal ? std::nullopt
                                : networkSyntax(pattern, scopedPopup, popupOnly);

  if (!literal && !syntax) {
    return std::unexpected(line);
  }
  if (syntax && popupOnly && syntax->start && !syntax->end &&
      std::ranges::equal(syntax->body, std::string_view("dddata:text"), {}, asciiLower, asciiLower)) {
    if (scopes.active())
      return std::unexpected(line);
    scopes.dddataPopupSyntax = true;
  }
  if (syntax && !syntax->start && !syntax->end && dotSeparatorLiteral(syntax->body) && scopes.active())
    return std::unexpected(line);
  if (syntax && syntax->end && !syntax->start && syntax->body.starts_with('/') && syntax->body.ends_with('/') &&
      !syntax->body.contains('*') && !syntax->body.contains('^') && scopes.active()) {
    return std::unexpected(line);
  }

  Rule rule{.pattern = std::string(literal ? pattern : syntax->body),
            .line = line,
            .resources = resources,
            .action = action,
            .party = party};

  if (syntax) {
    if (syntax->opaqueGlob) {
      if (scopes.destination || scopes.strictParty != StrictParty::ANY) {
        return std::unexpected(line);
      }
    }
    const auto firstNonWildcard = syntax->body.find_first_not_of('*');
    const auto unstarred =
      firstNonWildcard == syntax->body.npos ? std::string_view{} : syntax->body.substr(firstNonWildcard);
    if (priority && (syntax->body.contains('!') || syntax->body.contains('|') ||
                     (unstarred.starts_with('.') && unstarred.contains('?') && !unstarred.contains('/')))) {
      *priority = ImportPriority::EXTENDED_NETWORK;
    }
    if (priority && syntax->partialHostLabel) {
      *priority = ImportPriority::PARTIAL_HOST_LABEL;
    }
    if (priority && syntax->shortSchemeWildcard) {
      *priority = ImportPriority::SHORT_SCHEME_NETWORK;
    }
    if (priority && syntax->scopedPopupPunctuation) {
      *priority = ImportPriority::SCOPED_POPUP_PUNCTUATION;
    }
    if (priority && scopedPopup && syntax->start &&
        (syntax->body.starts_with("about:") || syntax->body.starts_with("blob:"))) {
      *priority = ImportPriority::OPAQUE_POPUP;
    }
    if (priority && syntax->opaqueGlob) {
      *priority = ImportPriority::OPAQUE_GLOB;
    } else if (priority && allTypes) {
      *priority = ImportPriority::ALL_TYPES;
    } else if (priority && (included & INLINE_RESOURCE_MASK) != 0) {
      *priority = ImportPriority::INLINE_POLICY;
    }
    rule.network = syntax->hostPrefix       ? NetworkKind::HOST_PREFIX
                   : syntax->hostLabel      ? NetworkKind::HOST_LABEL
                   : syntax->schemeWildcard ? NetworkKind::SCHEME_WILDCARD
                                            : NetworkKind::PATTERN;
    rule.startAnchor = syntax->start;
    rule.endAnchor = syntax->end;
    rule.domainBytes = syntax->domainBytes;
    rule.exactHost = rule.domainBytes != 0 && rule.network == NetworkKind::PATTERN &&
                     rule.pattern.substr(0, rule.domainBytes)
                         .find_first_not_of("0123456789.") == std::string::npos;
  }

  std::ranges::transform(rule.pattern, rule.pattern.begin(), asciiLower);

  return rule;
}

std::optional<Ruleset::HostScope> Ruleset::parseHostScope(std::string_view value, std::size_t &entries, bool &limited,
                                                          std::string *identity, std::size_t scopeLimit) {
  HostScope scope;


  while (true) {
    const auto pipe = value.find('|');
    auto domain = value.substr(0, pipe);
    const bool negative = domain.starts_with('~');

    if (negative) {
      domain.remove_prefix(1);
    }

    std::array<char, 39> address;
    const bool ipv6 = domain.starts_with('[') && domain.ends_with(']') && canonicalIPv6(domain, address);
    if (!ipv6 && !validHost(domain)) {
      return std::nullopt;
    }

    if (++entries > scopeLimit) {
      limited = true;
    } else {
      auto normalized = ipv6 ? std::string(address.data(), address.size()) : std::string(domain);

      std::ranges::transform(normalized, normalized.begin(), asciiLower);
      (negative ? scope.negative : scope.positive)
        .push_back(std::move(normalized));
    }

    if (pipe == value.npos) {
      break;
    }

    value.remove_prefix(pipe + 1);
  }

  for (auto *domains : {&scope.positive, &scope.negative}) {
    std::ranges::sort(*domains);
    if (identity) {
      for (const auto &domain : *domains) {
        *identity += domain;
        identity->push_back('|');
      }

      identity->push_back('\0');
    }

    domains->erase(std::unique(domains->begin(), domains->end()),
                   domains->end());
  }

  return scope;
}

std::expected<Ruleset, std::uint32_t> Ruleset::parse(std::string_view text) {
  if (text.size() > MAX_RULE_BYTES) {
    return std::unexpected(0u);
  }

  constexpr std::string_view UTF8_BOM = "\xEF\xBB\xBF";

  if (text.starts_with(UTF8_BOM)) {
    text.remove_prefix(UTF8_BOM.size());
  }

  Ruleset output;
  std::uint32_t number = 0;

  while (!text.empty()) {
    const auto newline = text.find('\n');
    auto line = text.substr(0, newline);

    ++number;

    if (newline != text.npos && line.ends_with('\r')) {
      line.remove_suffix(1);
    }

    if (!validUtf8(line) || line.contains('\r')) {
      return std::unexpected(number);
    }

    line = trim(line);

    if (!line.empty() && !line.starts_with('!')) {
      auto rule = parseRule(line, number);

      if (!rule) {
        return std::unexpected(number);
      }

      output.rules.push_back(std::move(*rule));
    }

    if (newline == text.npos) {
      break;
    }

    text.remove_prefix(newline + 1);
  }

  return output;
}

std::expected<Ruleset, std::uint32_t>
Ruleset::importHosts(std::string_view text,
                     std::span<std::uint8_t> dispositions,
                     std::uint32_t &lines) {
  return importList(text, dispositions, lines, false);
}

std::expected<Ruleset, std::uint32_t>
Ruleset::importFilters(std::string_view text,
                       std::span<std::uint8_t> dispositions,
                       std::uint32_t &lines) {
  return importList(text, dispositions, lines, true);
}

std::expected<Ruleset, std::uint32_t> Ruleset::importFilters(
  std::string_view text, std::span<std::uint8_t> dispositions,
  std::uint32_t &lines, std::span<ImportLimitReason> limitReasons) {
  if (!text.empty() && limitReasons.empty()) {
    lines = 0;

    return std::unexpected(0u);
  }

  return importList(text, dispositions, lines, true, limitReasons);
}

std::expected<Ruleset, std::uint32_t> Ruleset::importFilters(
  std::string_view text, std::span<std::uint8_t> dispositions,
  std::uint32_t &lines, std::span<ImportLimitReason> limitReasons,
  GenericNetworkCapacity &capacity) {
  if (!text.empty() && limitReasons.empty()) {
    lines = 0;

    return std::unexpected(0u);
  }

  return importList(text, dispositions, lines, true, limitReasons, &capacity);
}

std::expected<NetworkPatternLimitTrial, std::uint32_t>
Ruleset::measureNetworkPatternLimit(std::string_view text,
                                    std::uint32_t patternLimit) {
  if (text.size() > MAX_IMPORT_BYTES || patternLimit < MAX_NETWORK_PATTERNS ||
      patternLimit > MAX_NETWORK_STATES / 4) {
    return std::unexpected(0u);
  }

  const auto physicalLines = static_cast<std::uint32_t>(
    std::ranges::count(text, '\n') + (!text.empty() && text.back() != '\n'));
  if (physicalLines > MAX_IMPORT_LINES) {
    return std::unexpected(0u);
  }

  std::vector<std::uint8_t> dispositions(physicalLines);
  std::vector<ImportLimitReason> reasons(physicalLines);
  std::uint32_t lines = 0;
  NetworkPatternLimitTrial trial;
  auto replay = importList(text, dispositions, lines, true, reasons,
                           &trial.capacity, patternLimit);
  if (!replay) {
    return std::unexpected(replay.error());
  }

  trial.importedRules = static_cast<std::uint32_t>(std::ranges::count(
    dispositions, static_cast<std::uint8_t>(ImportDisposition::IMPORTED)));
  trial.limitedRules = static_cast<std::uint32_t>(std::ranges::count(
    dispositions, static_cast<std::uint8_t>(ImportDisposition::LIMIT)));
  trial.countLimited = static_cast<std::uint32_t>(
    std::ranges::count(reasons, ImportLimitReason::NETWORK_COUNT));
  trial.stateLimited = static_cast<std::uint32_t>(
    std::ranges::count(reasons, ImportLimitReason::NETWORK_STATES));
  trial.scopeSetsLimited = static_cast<std::uint32_t>(
    std::ranges::count(reasons, ImportLimitReason::SCOPE_SETS));

  return trial;
}

std::expected<Ruleset, std::uint32_t> Ruleset::importList(std::string_view text, std::span<std::uint8_t> dispositions,
                                                          std::uint32_t &lines, bool extended,
                                                          std::span<ImportLimitReason> limitReasons,
                                                          GenericNetworkCapacity *capacity, std::uint32_t patternLimit,
                                                          bool parentSourceScoped) {
  lines = 0;

  if (text.size() > MAX_IMPORT_BYTES || patternLimit < MAX_NETWORK_PATTERNS ||
      patternLimit > MAX_NETWORK_STATES / 4) {
    return std::unexpected(0u);
  }

  const auto physicalLines = static_cast<std::uint32_t>(
    std::ranges::count(text, '\n') + (!text.empty() && text.back() != '\n'));

  if (physicalLines > MAX_IMPORT_LINES || dispositions.size() < physicalLines ||
      (!limitReasons.empty() && limitReasons.size() < physicalLines)) {
    return std::unexpected(0u);
  }

  std::ranges::fill(limitReasons, ImportLimitReason::NONE);

  const auto originalText = text;

  Ruleset output;
  std::vector<Rule> fragments;
  std::map<std::string, ResourceMask> cancellations;
  std::size_t cancellationBytes = 0;
  std::vector<ImportLine> scopedImageSuffixes;
  std::vector<ImportLine> scopedMediaKeywords;
  std::vector<ImportLine> firstPartyNavigationSeparators;
  const auto registerCancellation = [&](std::string key, ResourceMask atoms) {
    const auto found = cancellations.find(key);

    if (found != cancellations.end()) {
      found->second |= atoms;
    } else if (cancellations.size() == MAX_BADFILTER_IDENTITIES) {
      return ImportLimitReason::BADFILTER_KEYS;
    } else if (key.size() > MAX_BADFILTER_KEY_BYTES - cancellationBytes) {
      return ImportLimitReason::BADFILTER_KEY_BYTES;
    } else {
      cancellationBytes += key.size();
      cancellations.emplace(std::move(key), atoms);
    }

    return ImportLimitReason::NONE;
  };
  auto methodCancellationLimit = ImportLimitReason::NONE;
  auto slashCancellationLimit = ImportLimitReason::NONE;
  auto dotCancellationLimit = ImportLimitReason::NONE;
  auto negativeDocumentCancellationLimit = ImportLimitReason::NONE;
  auto dddataCancellationLimit = ImportLimitReason::NONE;
  auto lateLiteralCancellationLimit = ImportLimitReason::NONE;
  auto pingControlLimit = ImportLimitReason::NONE;
  auto documentRegexCancellationLimit = ImportLimitReason::NONE;
  auto qualifiedDocumentRegexCancellationLimit = ImportLimitReason::NONE;
  constexpr auto PRIOR_TO_PING_WILDCARD = static_cast<std::size_t>(ImportPriority::ALL_TYPES);
  constexpr auto PING_WILDCARD_INDEX = static_cast<std::size_t>(ImportPriority::PING_WILDCARD) - 1;
  constexpr auto DOCUMENT_REGEX_INDEX = static_cast<std::size_t>(ImportPriority::DOCUMENT_REGEX) - 1;
  using DeferredImports =
    std::array<std::vector<ImportLine>, static_cast<std::size_t>(ImportPriority::QUALIFIED_DOCUMENT_REGEX)>;

  if (extended) {
    DeferredImports deferredCancellations;
    std::vector<ImportLine> deferredLargeCancellations;
    std::vector<ImportLine> deferredMethodCancellations;
    std::vector<ImportLine> deferredSlashCancellations;
    std::vector<ImportLine> deferredDotCancellations;
    std::vector<ImportLine> deferredNegativeDocumentCancellations;
    std::vector<ImportLine> deferredDddataCancellations;
    std::vector<ImportLine> deferredLateLiteralCancellations;
    bool methodCancellationPhase = false;
    bool slashCancellationPhase = false;
    bool dotCancellationPhase = false;
    bool negativeDocumentCancellationPhase = false;
    bool dddataCancellationPhase = false;
    bool lateLiteralCancellationPhase = false;
    const auto cancel = [&](ImportLine line, bool deferNewTypes, bool deferLarge) {
      if (!line.candidate || !line.text.contains("badfilter")) {
        return;
      }

      CancellationIdentity identity;
      FilterScopes scope;
      auto priority = ImportPriority::BASE;
      const auto rule = parseFilterRule(line.text, line.number, scope, &identity, nullptr, &priority,
                                        MAX_EXTENDED_SOURCE_DOMAINS, parentSourceScoped);
      if (!identity.badfilter || scope.scopedLiteral != FilterScopes::ScopedLiteral::NONE ||
          scope.firstPartyNavigationSeparator) {
        return;
      }
      if (rule && scope.lateLiteralSyntax && !lateLiteralCancellationPhase) {
        deferredLateLiteralCancellations.push_back(line);
        return;
      }
      if (rule && scope.dddataPopupSyntax && !dddataCancellationPhase) {
        deferredDddataCancellations.push_back(line);
        return;
      }
      if (rule && scope.negativeDocumentSyntax && !negativeDocumentCancellationPhase) {
        deferredNegativeDocumentCancellations.push_back(line);
        return;
      }
      const bool dotSuffix = rule && !rule->regex && !scope.active() && !rule->startAnchor && !rule->endAnchor &&
                             dotSeparatorLiteral(rule->pattern);
      if (dotSuffix && !dotCancellationPhase) {
        deferredDotCancellations.push_back(line);
        return;
      }
      const bool slashSuffix = rule && !scope.active() && rule->endAnchor && !rule->startAnchor &&
                               rule->pattern.starts_with('/') && rule->pattern.ends_with('/') &&
                               !rule->pattern.contains('*') && !rule->pattern.contains('^');
      if (slashSuffix && !slashCancellationPhase) {
        deferredSlashCancellations.push_back(line);
        return;
      }
      if (rule && scope.methodPresent && !methodCancellationPhase) {
        deferredMethodCancellations.push_back(line);
        return;
      }
      if (rule && scope.extended && deferLarge && priority < ImportPriority::PARTIAL_HOST_LABEL) {
        deferredLargeCancellations.push_back(line);
        return;
      }
      if (rule && deferNewTypes && priority != ImportPriority::BASE) {
        deferredCancellations[static_cast<std::size_t>(priority) - 1].push_back(line);
        return;
      }

      auto disposition = ImportDisposition::UNSUPPORTED;
      auto limitReason = ImportLimitReason::NONE;
      if (rule && identity.key) {
        const bool tooLong = rule->isNetwork() ? rule->pattern.size() > MAX_NETWORK_PATTERN_BYTES
                                               : !rule->host && rule->pattern.size() > MAX_FRAGMENT_BYTES;
        if (scope.limited || tooLong) {
          disposition = ImportDisposition::LIMIT;
          limitReason = scope.limited       ? ImportLimitReason::SCOPE_ENTRIES
                        : rule->isNetwork() ? ImportLimitReason::PATTERN_BYTES
                                            : ImportLimitReason::LITERAL_BYTES;
        } else {
          limitReason = registerCancellation(std::move(*identity.key), identity.atoms);
          disposition =
            limitReason == ImportLimitReason::NONE ? ImportDisposition::BADFILTER : ImportDisposition::LIMIT;
        }
      }

      if (scope.methodPresent &&
          (limitReason == ImportLimitReason::BADFILTER_KEYS || limitReason == ImportLimitReason::BADFILTER_KEY_BYTES)) {
        methodCancellationLimit = limitReason;
      }
      if (slashSuffix &&
          (limitReason == ImportLimitReason::BADFILTER_KEYS || limitReason == ImportLimitReason::BADFILTER_KEY_BYTES)) {
        slashCancellationLimit = limitReason;
      }
      if (dotSuffix &&
          (limitReason == ImportLimitReason::BADFILTER_KEYS || limitReason == ImportLimitReason::BADFILTER_KEY_BYTES))
        dotCancellationLimit = limitReason;
      if (scope.negativeDocumentSyntax &&
          (limitReason == ImportLimitReason::BADFILTER_KEYS || limitReason == ImportLimitReason::BADFILTER_KEY_BYTES))
        negativeDocumentCancellationLimit = limitReason;
      if (scope.dddataPopupSyntax &&
          (limitReason == ImportLimitReason::BADFILTER_KEYS || limitReason == ImportLimitReason::BADFILTER_KEY_BYTES))
        dddataCancellationLimit = limitReason;
      if (scope.lateLiteralSyntax && (limitReason == ImportLimitReason::BADFILTER_KEYS ||
          limitReason == ImportLimitReason::BADFILTER_KEY_BYTES)) lateLiteralCancellationLimit = limitReason;
      if (priority == ImportPriority::PING_WILDCARD && disposition == ImportDisposition::LIMIT) {
        pingControlLimit = limitReason;
      }
      if (priority == ImportPriority::DOCUMENT_REGEX &&
          (limitReason == ImportLimitReason::BADFILTER_KEYS || limitReason == ImportLimitReason::BADFILTER_KEY_BYTES)) {
        documentRegexCancellationLimit = limitReason;
      }
      if (priority == ImportPriority::QUALIFIED_DOCUMENT_REGEX && disposition == ImportDisposition::LIMIT) {
        qualifiedDocumentRegexCancellationLimit = limitReason;
      }

      dispositions[line.number - 1] = static_cast<std::uint8_t>(disposition);
      if (!limitReasons.empty()) {
        limitReasons[line.number - 1] = limitReason;
      }
    };

    auto remaining = text;
    std::uint32_t controlLine = 0;
    ConditionalState controlDepth;
    while (!remaining.empty()) {
      cancel(nextImportLine(remaining, controlLine, controlDepth), true, true);
    }
    for (const auto &group : std::span(deferredCancellations)
                               .first(PRIOR_TO_PING_WILDCARD)
                               .first(static_cast<std::size_t>(ImportPriority::EXTENDED_NETWORK))) {
      for (const auto &line : group) {
        cancel(line, false, false);
      }
    }
    for (const auto &line : deferredLargeCancellations) {
      cancel(line, false, false);
    }
    for (const auto &group : std::span(deferredCancellations)
                               .first(PRIOR_TO_PING_WILDCARD)
                               .subspan(static_cast<std::size_t>(ImportPriority::EXTENDED_NETWORK))) {
      for (const auto &line : group) {
        cancel(line, false, false);
      }
    }
    methodCancellationPhase = true;
    for (const auto &line : deferredMethodCancellations) {
      cancel(line, false, false);
    }
    slashCancellationPhase = true;
    for (const auto &line : deferredSlashCancellations) {
      cancel(line, false, false);
    }
    for (const auto &line : deferredCancellations[PING_WILDCARD_INDEX]) {
      cancel(line, false, false);
    }
    dotCancellationPhase = true;
    for (const auto &line : deferredDotCancellations) {
      cancel(line, false, false);
    }
    negativeDocumentCancellationPhase = true;
    for (const auto &line : deferredNegativeDocumentCancellations) {
      cancel(line, false, false);
    }
    dddataCancellationPhase = true;
    for (const auto &line : deferredDddataCancellations) {
      cancel(line, false, false);
    }
    lateLiteralCancellationPhase = true;
    for (const auto &line : deferredLateLiteralCancellations) cancel(line, false, false);
    for (const auto &line : deferredCancellations[DOCUMENT_REGEX_INDEX]) {
      cancel(line, false, false);
    }
    for (const auto &line : deferredCancellations.back()) {
      cancel(line, false, false);
    }
  }

  struct ScopeBuilder {
    FilterScopes scope;
    Ruleset matcher;
    std::vector<Rule> fragments;
  };

  std::vector<ScopeBuilder> scopes;
  std::size_t fragmentBytes = 0;
  std::size_t networkStates = 0;
  KeyedNetworkBudget keyedNetwork;
  KeyedNetworkBudget hostKeyedScopes;
  hostKeyedScopes.storageLimit = {MAX_HOST_KEYED_SOURCE_SCOPES, MAX_HOST_KEYED_SOURCE_SCOPES};
  std::size_t labelNetworkCount = 0;
  std::size_t labelNetworkStates = 0;
  std::size_t extraLabelNetworkCount = 0;
  std::size_t extraLabelNetworkStates = 0;
  std::size_t schemeWildcardCount = 0;
  std::size_t schemeWildcardStates = 0;
  std::size_t indexedOverflowCount = 0;
  std::size_t indexedOverflowStates = 0;
  std::size_t popupIndexedOverflowCount = 0;
  std::size_t lateIndexedOverflowCount = 0;
  std::size_t extraIndexedOverflowCount = 0;
  std::size_t extraIndexedOverflowStates = 0;
  std::size_t finalIndexedOverflowCount = 0;
  std::size_t finalIndexedOverflowStates = 0;
  std::map<std::string, std::size_t, std::less<>> extraIndexedKeys;
  std::size_t networkCount = 0;
  std::size_t lateGenericCount = 0;
  std::size_t scopedTypedCount = 0;
  GenericNetworkCapacity observations;
  std::size_t fixedCount = 0;
  std::size_t fixedBytes = 0;

  struct LateFixedHostBudget {
    std::size_t maxRules;
    std::size_t maxBytes;
    std::size_t rules = 0;
    std::size_t bytes = 0;
    std::map<std::string, std::size_t, std::less<>> keys{};

    bool fits(std::string_view key, std::size_t size) const {
      if (rules >= maxRules || size > maxBytes - bytes) {
        return false;
      }
      const auto count = keys.find(key);
      return count == keys.end() || count->second < MAX_LATE_FIXED_HOST_RULES_PER_KEY;
    }

    void add(std::string_view key, std::size_t size) {
      ++rules;
      bytes += size;
      ++keys[std::string(key)];
    }
  };

  LateFixedHostBudget unscopedFixed{MAX_LATE_FIXED_HOST_RULES, MAX_LATE_FIXED_HOST_BYTES};
  LateFixedHostBudget scopedFixed{MAX_LATE_SCOPED_FIXED_HOST_RULES, MAX_LATE_SCOPED_FIXED_HOST_BYTES};
  std::size_t regexCount = 0;
  std::size_t regexStates = 0;
  std::size_t regexBytes = 0;
  auto documentRegexExceptionLimit = ImportLimitReason::NONE;
  bool uncompiledDocumentRegexException = false;
  auto qualifiedDocumentRegexExceptionLimit = ImportLimitReason::NONE;
  bool uncompiledQualifiedDocumentRegexException = false;
  DeferredImports deferredRules;
  std::vector<ImportLine> deferredScopedWebsocketRules;

  std::vector<ImportLine> deferredLargeRules;
  std::vector<ImportLine> deferredPopupOverflowRules;
  std::vector<ImportLine> deferredLateOverflowRules;
  std::vector<ImportLine> deferredExtraIndexedRules;
  std::vector<ImportLine> deferredDirectOverflowRules;
  std::vector<ImportLine> deferredDirectSeparatorRules;
  std::vector<ImportLine> deferredDirectPairRules;
  std::vector<ImportLine> deferredFinalIndexedRules;
  std::vector<ImportLine> deferredSlashSuffixRules;
  bool slashSuffixPhase = false;
  std::vector<ImportLine> deferredDotSuffixRules;
  bool dotSuffixPhase = false;
  std::vector<ImportLine> deferredNegativeDocumentRules;
  bool negativeDocumentPhase = false;
  std::vector<ImportLine> deferredDddataRules;
  bool dddataPhase = false;
  std::vector<ImportLine> deferredLateLiteralRules;
  bool lateLiteralPhase = false;
  std::size_t negativePathBytes = 0;
  std::size_t negativePathMembers = 0;
  const auto admitLateNegativePath = [&](Rule &rule, const FilterScopes &scope) {
    if (!scope.negativeDocumentSyntax || !scope.source || !scope.source->positive.empty() ||
        scope.source->negative.empty() || scope.source->negative.size() > MAX_LATE_NEGATIVE_PATH_DOMAINS_PER_RULE ||
        scope.destination || scope.strictParty != StrictParty::ANY || rule.startAnchor || rule.endAnchor ||
        (rule.resources & EXPLICIT_RESOURCE_MASK) != 0 || !rule.pattern.starts_with('/') ||
        !rule.pattern.ends_with('*')) {
      return false;
    }

    auto literal = std::string_view(rule.pattern);
    literal.remove_suffix(1);
    auto checkedLiteral = literal;
    if (checkedLiteral.ends_with('/'))
      checkedLiteral.remove_suffix(1);
    if (literal.find_first_of("*^") != literal.npos || !validFragment(checkedLiteral))
      return false;

    const auto members = scope.source->negative.size();
    if (output.lateNegativePathRules.size() >= MAX_LATE_NEGATIVE_PATH_RULES ||
        rule.pattern.size() > MAX_LATE_NEGATIVE_PATH_BYTES - negativePathBytes ||
        members > MAX_LATE_NEGATIVE_PATH_MEMBERSHIPS - negativePathMembers) {
      return false;
    }
    negativePathBytes += rule.pattern.size();
    negativePathMembers += members;
    output.lateNegativePathIndex.add(scope.source, output.lateNegativePathRules.size());
    output.lateNegativePathRules.push_back(std::move(rule));
    return true;
  };
  std::vector<ImportLine> deferredExtraLabelRules;
  std::vector<ImportLine> deferredPrefixLabelRules;
  std::vector<ImportLine> deferredMethodRules;

  std::vector<ImportLine> deferredHostKeyedScopes;
  std::vector<ImportLine> deferredLateGenericRules;
  std::vector<ImportLine> deferredLateFixedRules;
  std::vector<ImportLine> deferredLateKeyedRules;
  std::vector<ImportLine> deferredScopedLabelExceptions;
  bool popupOverflowPhase = false;
  bool lateOverflowPhase = false;
  bool extraIndexedPhase = false;
  bool directOverflowPhase = false;
  bool directPairPhase = false;
  bool directSeparatorPhase = false;
  bool finalIndexedPhase = false;
  bool extraLabelPhase = false;
  bool prefixLabelPhase = false;
  bool methodPhase = false;

  bool hostKeyedScopePhase = false;
  bool lateGenericPhase = false;
  bool lateFixedPhase = false;
  bool lateKeyedPhase = false;
  std::size_t extraScopeMemberships = 0;
  std::size_t opaquePopupMemberships = 0;
  std::size_t opaqueGlobMemberships = 0;

  const auto admit = [&](ImportLine classified, bool deferNewTypes, bool deferScopedWebsocket, bool deferLarge) {
    const auto number = classified.number;
    const auto line = classified.text;
    auto disposition = classified.disposition;
    auto limitReason = ImportLimitReason::NONE;

    if (classified.candidate) {
      FilterScopes scope;
      CancellationIdentity identity;
      const bool identify =
        !cancellations.empty() || line.contains("badfilter");
      bool matchCase = false;
      auto priority = ImportPriority::BASE;
      auto rule = extended ? parseFilterRule(line, number, scope, identify ? &identity : nullptr, &matchCase, &priority,
                                             MAX_EXTENDED_SOURCE_DOMAINS, parentSourceScoped)
                           : parseRule(line, number);

      if (rule && scope.scopedLiteral != FilterScopes::ScopedLiteral::NONE) {
        auto &deferred =
          scope.scopedLiteral == FilterScopes::ScopedLiteral::IMAGE_SUFFIX ? scopedImageSuffixes : scopedMediaKeywords;
        deferred.push_back(classified);
        dispositions[number - 1] = static_cast<std::uint8_t>(ImportDisposition::UNSUPPORTED);

        return;
      }

      if (rule && scope.firstPartyNavigationSeparator) {
        firstPartyNavigationSeparators.push_back(classified);
        dispositions[number - 1] = static_cast<std::uint8_t>(ImportDisposition::UNSUPPORTED);
        return;
      }

      const bool documentRegex = rule && priority == ImportPriority::DOCUMENT_REGEX;
      const bool qualifiedDocumentRegex = rule && priority == ImportPriority::QUALIFIED_DOCUMENT_REGEX;
      const bool documentException = (documentRegex || qualifiedDocumentRegex) && rule->action == RuleAction::EXCEPTION;
      const bool qualifiedDocumentException = qualifiedDocumentRegex && documentException;
      auto documentLimit = documentRegexCancellationLimit;

      if (documentLimit == ImportLimitReason::NONE && !documentException) {
        documentLimit = documentRegexExceptionLimit;
      }

      if (documentRegex && !identity.badfilter && documentLimit != ImportLimitReason::NONE) {
        dispositions[number - 1] = static_cast<std::uint8_t>(ImportDisposition::LIMIT);
        if (!limitReasons.empty()) {
          limitReasons[number - 1] = documentLimit;
        }

        return;
      }

      if (documentRegex && !documentException && !identity.badfilter && uncompiledDocumentRegexException) {
        dispositions[number - 1] = static_cast<std::uint8_t>(ImportDisposition::UNSUPPORTED);
        return;
      }

      if (qualifiedDocumentRegex && !identity.badfilter) {
        auto qualifiedLimit = qualifiedDocumentRegexCancellationLimit;

        if (!documentException) {
          for (const auto reason : std::array{documentRegexCancellationLimit, documentRegexExceptionLimit,
                                              qualifiedDocumentRegexExceptionLimit}) {
            if (qualifiedLimit == ImportLimitReason::NONE) {
              qualifiedLimit = reason;
            }
          }
        }

        if (qualifiedLimit != ImportLimitReason::NONE) {
          dispositions[number - 1] = static_cast<std::uint8_t>(ImportDisposition::LIMIT);
          if (!limitReasons.empty()) {
            limitReasons[number - 1] = qualifiedLimit;
          }
          if (documentException) {
            output.uncertainDocumentRegexException = true;
          }

          return;
        }

        if (!documentException && (uncompiledDocumentRegexException || uncompiledQualifiedDocumentRegexException)) {
          dispositions[number - 1] = static_cast<std::uint8_t>(ImportDisposition::UNSUPPORTED);

          return;
        }
      }

      if (rule && scope.lateLiteralSyntax && !identity.badfilter) {
        if (lateLiteralCancellationLimit != ImportLimitReason::NONE) {
          dispositions[number - 1] = static_cast<std::uint8_t>(ImportDisposition::LIMIT);
          if (!limitReasons.empty()) limitReasons[number - 1] = lateLiteralCancellationLimit;
          return;
        }
        if (!lateLiteralPhase) { deferredLateLiteralRules.push_back(classified); return; }
      }
      if (rule && scope.dddataPopupSyntax && !identity.badfilter) {
        if (dddataCancellationLimit != ImportLimitReason::NONE) {
          dispositions[number - 1] = static_cast<std::uint8_t>(ImportDisposition::LIMIT);
          if (!limitReasons.empty())
            limitReasons[number - 1] = dddataCancellationLimit;
          return;
        }
        if (!dddataPhase) {
          deferredDddataRules.push_back(classified);
          return;
        }
      }
      if (rule && scope.negativeDocumentSyntax && !identity.badfilter) {
        if (negativeDocumentCancellationLimit != ImportLimitReason::NONE) {
          dispositions[number - 1] = static_cast<std::uint8_t>(ImportDisposition::LIMIT);
          if (!limitReasons.empty())
            limitReasons[number - 1] = negativeDocumentCancellationLimit;
          return;
        }
        if (!negativeDocumentPhase) {
          deferredNegativeDocumentRules.push_back(classified);
          return;
        }
      }
      const bool dotSuffix =
        rule && !scope.active() && !rule->startAnchor && !rule->endAnchor && dotSeparatorLiteral(rule->pattern);
      if (dotSuffix && !identity.badfilter && dotCancellationLimit != ImportLimitReason::NONE) {
        dispositions[number - 1] = static_cast<std::uint8_t>(ImportDisposition::LIMIT);
        if (!limitReasons.empty())
          limitReasons[number - 1] = dotCancellationLimit;
        return;
      }
      if (dotSuffix && !identity.badfilter && !dotSuffixPhase) {
        deferredDotSuffixRules.push_back(classified);
        return;
      }
      const bool slashSuffix = rule && !scope.active() && rule->endAnchor && !rule->startAnchor &&
                               rule->pattern.starts_with('/') && rule->pattern.ends_with('/') &&
                               !rule->pattern.contains('*') && !rule->pattern.contains('^');
      if (slashSuffix && !identity.badfilter && slashCancellationLimit != ImportLimitReason::NONE) {
        dispositions[number - 1] = static_cast<std::uint8_t>(ImportDisposition::LIMIT);
        if (!limitReasons.empty())
          limitReasons[number - 1] = slashCancellationLimit;
        return;
      }
      if (slashSuffix && !identity.badfilter && !slashSuffixPhase) {
        deferredSlashSuffixRules.push_back(classified);
        return;
      }
      if (rule && scope.methodPresent && !identity.badfilter && methodCancellationLimit != ImportLimitReason::NONE) {
        dispositions[number - 1] = static_cast<std::uint8_t>(ImportDisposition::LIMIT);
        if (!limitReasons.empty())
          limitReasons[number - 1] = methodCancellationLimit;
        return;
      }
      if (rule && scope.methodPresent && !identity.badfilter && !methodPhase) {
        deferredMethodRules.push_back(classified);
        return;
      }
      if (rule && scope.extended && deferLarge && priority < ImportPriority::PARTIAL_HOST_LABEL) {
        deferredLargeRules.push_back(classified);
        return;
      }
      // Earlier syntax retains its admission priority. Matching still uses physical line order.
      if (rule && deferNewTypes && priority != ImportPriority::BASE) {
        deferredRules[static_cast<std::size_t>(priority) - 1].push_back(classified);
        return;
      }

      const auto applyCancellation = [&] {
        if (rule && !identity.badfilter && identity.key && !scope.limited) {
          const auto found = cancellations.find(*identity.key);

          if (found != cancellations.end()) {
            if ((identity.atoms & found->second & TYPELESS_ATOM) != 0) {
              rule->resources &= ~ALL_HTTP_RESOURCE_MASK;
            }
            rule->resources &= ~(identity.atoms & found->second & ~TYPELESS_ATOM);
          }
        }
      };

      if (documentRegex || qualifiedDocumentRegex) {
        applyCancellation();
      }

      std::optional<regex::Program> regexProgram;
      auto regexLimit = ImportLimitReason::NONE;
      const bool regexSyntax = rule && rule->regex;
      if (regexSyntax && !identity.badfilter && (!(documentRegex || qualifiedDocumentRegex) || rule->resources != 0)) {
        const bool inlineOnly = (rule->resources & ~INLINE_RESOURCE_MASK) == 0;
        if ((rule->resources & EXPLICIT_RESOURCE_MASK) != 0 && priority != ImportPriority::POPUP_REGEX && !inlineOnly &&
            priority != ImportPriority::ALL_TYPES && priority != ImportPriority::DOCUMENT_REGEX &&
            priority != ImportPriority::QUALIFIED_DOCUMENT_REGEX) {
          rule = std::unexpected(number);
        } else {
          auto compiled = regex::Program::compile(rule->pattern, matchCase);
          if (compiled) {
            regexProgram.emplace(std::move(*compiled));
            if (regexCount >= MAX_REGEX_RULES) {
              regexLimit = ImportLimitReason::REGEX_COUNT;
            } else if (regexProgram->stateCount() >
                       MAX_REGEX_STATES - regexStates) {
              regexLimit = ImportLimitReason::REGEX_STATES;
            } else if (regexProgram->storageBytes() >
                       MAX_REGEX_BYTES - regexBytes) {
              regexLimit = ImportLimitReason::REGEX_STORAGE;
            }
          } else {
            if (compiled.error() == regex::CompileError::LIMIT) {
              regexLimit = ImportLimitReason::REGEX_COMPILE;
            } else if (qualifiedDocumentException) {
              uncompiledQualifiedDocumentRegexException = true;
            } else if (documentException) {
              uncompiledDocumentRegexException = true;
            }
            rule = std::unexpected(number);
          }
        }
      }

      if (documentException && regexLimit != ImportLimitReason::NONE) {
        (qualifiedDocumentException ? qualifiedDocumentRegexExceptionLimit : documentRegexExceptionLimit) = regexLimit;
      }

      if (!documentRegex && !qualifiedDocumentRegex) {
        applyCancellation();
      }
      const bool fixed = rule && isFixedHostRule(*rule);
      const bool labeled = rule && rule->isHostLabel();
      const bool schemeWildcard = rule && rule->isSchemeWildcard();
      const bool keyed = rule && rule->isNetwork() && !fixed && !labeled &&
                         rule->domainBytes != 0;
      const bool networkTooLong = rule && rule->isNetwork() && rule->pattern.size() > MAX_NETWORK_PATTERN_BYTES;
      const bool opaqueGlob = priority == ImportPriority::OPAQUE_GLOB;
      const bool pingWildcard = rule && priority == ImportPriority::PING_WILDCARD && !identity.badfilter;
      const bool genericLimited =
        rule && rule->isNetwork() && !fixed && !keyed && !labeled && !schemeWildcard && !opaqueGlob && !pingWildcard &&
        !scope.dddataPopupSyntax &&
        (networkCount >= patternLimit || rule->pattern.size() + 1 > MAX_NETWORK_STATES - networkStates);
      // Overflow must not claim source groups needed by rules already admitted through the generic path.
      const bool indexedOverflow = genericLimited && !networkTooLong && !scope.active() &&
                                   requiredNetworkLiteral(rule->pattern).size() >= WILDCARD_KEY_BYTES;
      const bool scopedTypedWildcard =
        genericLimited && !identity.badfilter && !scope.limited && scope.source && rule->pattern == "*" &&
        !rule->startAnchor && !rule->endAnchor &&
        ((rule->resources == resourceBit(Resource::WEBSOCKET) && priority == ImportPriority::WEBSOCKET) ||
         priority == ImportPriority::TYPED_EMPTY || priority == ImportPriority::INLINE_POLICY);
      // The overflow path must leave scope groups available to ordinary WebSocket rules.
      if (scopedTypedWildcard && deferScopedWebsocket) {
        deferredScopedWebsocketRules.push_back(classified);
        return;
      }

      const bool scopedTypedLimited = scopedTypedWildcard && scopedTypedCount >= MAX_SCOPED_TYPED_WILDCARDS;
      const bool lateGeneric = genericLimited && !networkTooLong && !indexedOverflow && !scopedTypedWildcard &&
                               !identity.badfilter && !scope.limited && rule->resources != 0 &&
                               (rule->resources & COSMETIC_RESOURCE_MASK) == 0 && networkCount >= patternLimit &&
                               (priority == ImportPriority::SCOPED_POPUP_PUNCTUATION ||
                                requiredNetworkLiteral(rule->pattern).size() >= MIN_LATE_GENERIC_LITERAL_BYTES);
      if (lateGeneric && !lateGenericPhase) {
        deferredLateGenericRules.push_back(classified);
        return;
      }
      const bool lateGenericAdmitted = lateGeneric && lateGenericPhase &&
                                       lateGenericCount < MAX_LATE_GENERIC_PATTERNS &&
                                       rule->pattern.size() + 1 <= MAX_NETWORK_STATES - networkStates;
      const bool networkLimited =
        networkTooLong || (genericLimited && !indexedOverflow && !scopedTypedWildcard && !lateGenericAdmitted);
      const auto keyedLimit = keyed && !networkLimited
                                ? keyedNetwork.limit(fixedHostKey(*rule), rule->exactHost, rule->pattern.size() + 1)
                                : ImportLimitReason::NONE;
      if (!lateKeyedPhase &&
          (keyedLimit == ImportLimitReason::KEYED_NETWORK_COUNT ||
           keyedLimit == ImportLimitReason::KEYED_NETWORK_STATES) &&
          !identity.badfilter && !scope.limited && rule->resources != 0 &&
          (rule->resources & EXPLICIT_RESOURCE_MASK) == 0) {
        deferredLateKeyedRules.push_back(classified);
        return;
      }
      const auto labelLimit = !labeled || networkLimited ? ImportLimitReason::NONE
                            : labelNetworkCount >= MAX_LABEL_NETWORK_PATTERNS
                              ? ImportLimitReason::LABEL_NETWORK_COUNT
                            : rule->pattern.size() + 1 > MAX_LABEL_NETWORK_STATES - labelNetworkStates
                              ? ImportLimitReason::LABEL_NETWORK_STATES
                              : ImportLimitReason::NONE;
      const bool additionalLabel = labelLimit == ImportLimitReason::LABEL_NETWORK_COUNT &&
                                   rule->pattern[rule->domainBytes] == '.' && !identity.badfilter &&
                                   rule->resources != 0 && !scope.limited;
      if (additionalLabel && !extraLabelPhase) {
        deferredExtraLabelRules.push_back(classified);
        return;
      }
      const bool prefixLabel = labelLimit == ImportLimitReason::LABEL_NETWORK_COUNT &&
                               rule->pattern[rule->domainBytes] == '*' && !identity.badfilter && rule->resources != 0 &&
                               !scope.limited;
      if (prefixLabel && !prefixLabelPhase) {
        deferredPrefixLabelRules.push_back(classified);
        return;
      }
      const bool extraLabelAdmitted =
        (additionalLabel || prefixLabel) && extraLabelNetworkCount < MAX_EXTRA_LABEL_NETWORK_PATTERNS &&
        rule->pattern.size() + 1 <= MAX_EXTRA_LABEL_NETWORK_STATES - extraLabelNetworkStates;
      auto schemeLimit = ImportLimitReason::NONE;
      if (schemeWildcard && !networkLimited) {
        if (schemeWildcardCount >= MAX_SCHEME_WILDCARD_PATTERNS) {
          schemeLimit = ImportLimitReason::SCHEME_WILDCARD_COUNT;
        } else if (rule->pattern.size() + 1 > MAX_SCHEME_WILDCARD_STATES - schemeWildcardStates) {
          schemeLimit = ImportLimitReason::SCHEME_WILDCARD_STATES;
        }
      }
      auto indexedOverflowLimit = ImportLimitReason::NONE;
      if (indexedOverflow) {
        if (indexedOverflowCount >= MAX_INDEXED_OVERFLOW_PATTERNS) {
          indexedOverflowLimit = ImportLimitReason::INDEXED_OVERFLOW_COUNT;
        } else if (rule->pattern.size() + 1 > MAX_INDEXED_OVERFLOW_STATES - indexedOverflowStates) {
          indexedOverflowLimit = ImportLimitReason::INDEXED_OVERFLOW_STATES;
        }
      }
      const bool popupOverflow =
        indexedOverflow && !identity.badfilter && rule->resources == resourceBit(Resource::POPUP);
      if (popupOverflow && indexedOverflowLimit != ImportLimitReason::NONE && !popupOverflowPhase) {
        deferredPopupOverflowRules.push_back(classified);
        return;
      }
      const bool popupIndex = popupOverflow && popupOverflowPhase && indexedOverflowLimit != ImportLimitReason::NONE;
      if (popupIndex && popupIndexedOverflowCount < MAX_POPUP_INDEXED_OVERFLOW_PATTERNS &&
          rule->pattern.size() + 1 <= MAX_INDEXED_OVERFLOW_STATES - indexedOverflowStates) {
        indexedOverflowLimit = ImportLimitReason::NONE;
      }
      const bool lateOverflow = indexedOverflow && !identity.badfilter && rule->resources != 0 &&
                                !rule->appliesTo(Resource::POPUP) &&
                                indexedOverflowLimit == ImportLimitReason::INDEXED_OVERFLOW_COUNT;
      if (lateOverflow && !lateOverflowPhase) {
        deferredLateOverflowRules.push_back(classified);
        return;
      }
      const bool lateIndex = lateOverflow && lateOverflowPhase;
      if (lateIndex && lateIndexedOverflowCount < MAX_LATE_INDEXED_OVERFLOW_PATTERNS &&
          rule->pattern.size() + 1 <= MAX_INDEXED_OVERFLOW_STATES - indexedOverflowStates) {
        indexedOverflowLimit = ImportLimitReason::NONE;
      }
      std::string_view extraIndexedKey;
      bool extraIndex = false;
      if (indexedOverflow && indexedOverflowLimit != ImportLimitReason::NONE && !identity.badfilter &&
          rule->resources != 0 && (rule->resources & EXPLICIT_RESOURCE_MASK) == 0) {
        const auto literal = requiredNetworkLiteral(rule->pattern);
        if (literal.size() >= MIN_EXTRA_INDEXED_LITERAL_BYTES) {
          if (!extraIndexedPhase) {
            deferredExtraIndexedRules.push_back(classified);
            return;
          }
          extraIndexedKey = literal.substr(0, WILDCARD_KEY_BYTES);
          const auto key = extraIndexedKeys.find(extraIndexedKey);
          extraIndex = extraIndexedOverflowCount < MAX_EXTRA_INDEXED_OVERFLOW_PATTERNS &&
                       rule->pattern.size() + 1 <= MAX_EXTRA_INDEXED_OVERFLOW_STATES - extraIndexedOverflowStates &&
                       (key == extraIndexedKeys.end() || key->second < MAX_EXTRA_INDEXED_RULES_PER_KEY);
          if (extraIndex) {
            indexedOverflowLimit = ImportLimitReason::NONE;
          }
        }
      }
      bool directOverflow = false;
      bool directSeparator = false;
      bool directPair = false;
      if (indexedOverflow && indexedOverflowLimit != ImportLimitReason::NONE && !identity.badfilter &&
          rule->resources != 0 && (rule->resources & EXPLICIT_RESOURCE_MASK) == 0) {
        auto core = std::string_view(rule->pattern);
        if (core.starts_with('*'))
          core.remove_prefix(1);
        if (core.ends_with('*'))
          core.remove_suffix(1);
        if (core.ends_with('^')) {
          core.remove_suffix(1);
          if (core.size() >= WILDCARD_KEY_BYTES && core.find_first_of("*^") == core.npos &&
              rule->pattern.ends_with('^')) {
            if (!directSeparatorPhase) {
              deferredDirectSeparatorRules.push_back(classified);
              return;
            }
            directSeparator = output.directSeparatorRules.size() < MAX_DIRECT_SEPARATOR_PATTERNS;
            if (directSeparator)
              indexedOverflowLimit = ImportLimitReason::NONE;
          }
        } else if (core.size() >= WILDCARD_KEY_BYTES && core.find_first_of("*^") == core.npos) {
          if (!directOverflowPhase) {
            deferredDirectOverflowRules.push_back(classified);
            return;
          }
          directOverflow = output.directOverflowRules.size() < MAX_DIRECT_OVERFLOW_PATTERNS;
          if (directOverflow)
            indexedOverflowLimit = ImportLimitReason::NONE;
        } else if (!rule->startAnchor && !rule->endAnchor && !rule->pattern.starts_with('*') &&
                   (rule->resources == resourceBit(Resource::IMAGE) || rule->resources == IMPORT_DEFAULT_RESOURCES)) {
          const auto split = core.find('*');
          if (split != core.npos && split != 0 && split + 1 < core.size() && core.find('*', split + 1) == core.npos &&
              !core.contains('^')) {
            if (!directPairPhase) {
              deferredDirectPairRules.push_back(classified);
              return;
            }
            directPair = output.directPairRules.size() < MAX_DIRECT_PAIR_PATTERNS;
            if (directPair)
              indexedOverflowLimit = ImportLimitReason::NONE;
          }
        }
      }
      bool finalIndex = false;
      const auto stars = rule ? std::ranges::count(rule->pattern, '*') : 0;
      const auto separator = rule ? rule->pattern.find('^') : std::string::npos;
      if (indexedOverflow && indexedOverflowLimit != ImportLimitReason::NONE && !identity.badfilter &&
          rule->resources != 0 && (rule->resources & EXPLICIT_RESOURCE_MASK) == 0 &&
          (stars >= 2 || (stars != 0 && separator != std::string::npos &&
                          (separator < rule->pattern.rfind('*') || rule->resources == resourceBit(Resource::IMAGE))))) {
        if (!finalIndexedPhase) {
          deferredFinalIndexedRules.push_back(classified);
          return;
        }
        finalIndex = finalIndexedOverflowCount < MAX_FINAL_INDEXED_OVERFLOW_PATTERNS &&
                     rule->pattern.size() + 1 <= MAX_FINAL_INDEXED_OVERFLOW_STATES - finalIndexedOverflowStates;
        if (finalIndex)
          indexedOverflowLimit = ImportLimitReason::NONE;
      }
      const bool lateFixed = fixed && fixedCount >= MAX_FIXED_HOST_RULES && !scope.limited && !identity.badfilter &&
                             rule->resources != 0 && (rule->resources & EXPLICIT_RESOURCE_MASK) == 0;
      if (lateFixed && !lateFixedPhase) {
        deferredLateFixedRules.push_back(classified);
        return;
      }
      auto &lateFixedBudget = scope.active() ? scopedFixed : unscopedFixed;
      const bool lateFixedAdmitted = lateFixed && lateFixedBudget.fits(fixedHostKey(*rule), rule->pattern.size());
      const bool fixedLimited =
        fixed && !lateFixedAdmitted &&
        (fixedCount >= MAX_FIXED_HOST_RULES || rule->pattern.size() > MAX_FIXED_HOST_BYTES - fixedBytes);
      const bool literalLimited =
        rule && !scope.lateLiteralSyntax && !rule->regex && !rule->host && !rule->isNetwork() &&
        (rule->pattern.size() > MAX_FRAGMENT_BYTES || rule->pattern.size() > MAX_FRAGMENT_INDEX_BYTES - fragmentBytes);

      if (regexSyntax && regexLimit != ImportLimitReason::NONE) {
        disposition = ImportDisposition::LIMIT;
        limitReason = regexLimit;
      } else if (!rule || (!extended && !rule->host)) {
        disposition = ImportDisposition::UNSUPPORTED;
      } else if (identity.badfilter) {
        disposition = static_cast<ImportDisposition>(dispositions[number - 1]);
        if (!limitReasons.empty() && disposition == ImportDisposition::LIMIT) {
          limitReason = limitReasons[number - 1];
        }
      } else if (rule->resources == 0) {
        disposition = ImportDisposition::CANCELLED;
      } else if (scope.limited || networkLimited || scopedTypedLimited || fixedLimited || literalLimited ||
                 keyedLimit != ImportLimitReason::NONE ||
                 (labelLimit != ImportLimitReason::NONE && !extraLabelAdmitted) ||
                 schemeLimit != ImportLimitReason::NONE || indexedOverflowLimit != ImportLimitReason::NONE) {
        disposition = ImportDisposition::LIMIT;
        if (scope.limited) {
          limitReason = ImportLimitReason::SCOPE_ENTRIES;
        } else if (scopedTypedLimited) {
          limitReason = ImportLimitReason::SCOPED_TYPED_WILDCARD_COUNT;
        } else if (networkLimited) {
          if (rule->pattern.size() > MAX_NETWORK_PATTERN_BYTES) {
            limitReason = ImportLimitReason::PATTERN_BYTES;
          } else if (networkCount >= patternLimit) {
            limitReason = ImportLimitReason::NETWORK_COUNT;
            if (capacity) {
              const auto remaining =
                static_cast<std::uint32_t>(MAX_NETWORK_STATES - networkStates);
              const auto charge = rule->pattern.size() + 1;
              if (observations.countRejectedFittingStates == 0 &&
                  observations.countRejectedExceedingStates == 0) {
                observations.minimumRemainingStatesAtCountLimit = remaining;
              } else {
                observations.minimumRemainingStatesAtCountLimit = std::min(
                  observations.minimumRemainingStatesAtCountLimit, remaining);
              }

              observations.maximumRemainingStatesAtCountLimit = std::max(
                observations.maximumRemainingStatesAtCountLimit, remaining);
              if (charge <= remaining) {
                ++observations.countRejectedFittingStates;
              } else {
                ++observations.countRejectedExceedingStates;
              }
            }
          } else {
            limitReason = ImportLimitReason::NETWORK_STATES;
          }
        } else if (keyedLimit != ImportLimitReason::NONE) {
          limitReason = keyedLimit;
        } else if (labelLimit != ImportLimitReason::NONE && !extraLabelAdmitted) {
          limitReason = labelLimit;
        } else if (schemeLimit != ImportLimitReason::NONE) {
          limitReason = schemeLimit;
        } else if (indexedOverflowLimit != ImportLimitReason::NONE) {
          limitReason = indexedOverflowLimit;
        } else if (fixedLimited) {
          limitReason = fixedCount >= MAX_FIXED_HOST_RULES
                          ? ImportLimitReason::FIXED_HOST_COUNT
                          : ImportLimitReason::FIXED_HOST_BYTES;
        } else {
          limitReason = rule->pattern.size() > MAX_FRAGMENT_BYTES
                          ? ImportLimitReason::LITERAL_BYTES
                          : ImportLimitReason::LITERAL_INDEX_BYTES;
        }
      } else if (scope.lateLiteralSyntax) {
        if (output.lateLiteralRules.size() >= MAX_LATE_LITERAL_RULES) {
          disposition = ImportDisposition::LIMIT;
          limitReason = ImportLimitReason::NETWORK_COUNT;
        } else {
          output.lateLiteralRules.push_back(std::move(*rule));
          disposition = ImportDisposition::IMPORTED;
        }
      } else if (scope.dddataPopupSyntax) {
        if (output.dddataPopupRules.size() >= MAX_DDDATA_POPUP_RULES) {
          disposition = ImportDisposition::LIMIT;
          limitReason = ImportLimitReason::NETWORK_COUNT;
        } else {
          output.dddataPopupRules.push_back(std::move(*rule));
          disposition = ImportDisposition::IMPORTED;
        }
      } else if (pingWildcard) {
        if (pingControlLimit != ImportLimitReason::NONE) {
          disposition = ImportDisposition::LIMIT;
          limitReason = pingControlLimit;
        } else if (output.pingWildcards.size() >= MAX_PING_WILDCARDS) {
          disposition = ImportDisposition::LIMIT;
          limitReason = ImportLimitReason::NETWORK_COUNT;
        } else {
          output.pingWildcards.push_back(std::move(*rule));
          disposition = ImportDisposition::IMPORTED;
        }
      } else if (opaqueGlob) {
        const auto count = scope.source ? scope.source->positive.size() + scope.source->negative.size() : 0;
        if (output.opaqueGlobRules.size() >= MAX_OPAQUE_GLOB_RULES) {
          disposition = ImportDisposition::LIMIT;
          limitReason = ImportLimitReason::NETWORK_COUNT;
        } else if (count > MAX_OPAQUE_GLOB_MEMBERSHIPS - opaqueGlobMemberships) {
          disposition = ImportDisposition::LIMIT;
          limitReason = ImportLimitReason::SCOPE_MEMBERSHIPS;
        } else {
          opaqueGlobMemberships += count;
          output.opaqueGlobRules.push_back(
            {compileNetworkPattern(std::move(*rule)), scope.source ? std::move(*scope.source) : HostScope{}});
          disposition = ImportDisposition::IMPORTED;
        }
      } else {
        auto *matcher = &output;
        auto *literals = &fragments;

        if (scope.active()) {
          const bool ordinarySlot = scopes.size() < MAX_SOURCE_SCOPES;
          const auto ordinaryEnd = scopes.begin() + std::min(scopes.size(), MAX_SOURCE_SCOPES);
          const auto sameScope = [&](const ScopeBuilder &candidate) {
            return candidate.scope == scope;
          };
          auto found = std::find_if(scopes.begin(), ordinaryEnd, sameScope);
          if (found == ordinaryEnd) {
            found = scopes.end();
          }

          std::string_view requiredHost;
          bool additionalSlot = false;
          if (!ordinarySlot && found == scopes.end() && !scope.destination &&
              (rule->host || ((fixed || keyed) && !rule->isHostPrefix())) &&
              (rule->resources & EXPLICIT_RESOURCE_MASK) == 0) {
            if (!hostKeyedScopePhase) {
              deferredHostKeyedScopes.push_back(classified);
              return;
            }

            // Restrict selection of the late scope to a hostname the rule already requires.
            requiredHost = rule->host ? std::string_view(rule->pattern) : fixedHostKey(*rule);
            scope.destination = HostScope{{std::string(requiredHost)}, {}};
            found = std::find_if(ordinaryEnd, scopes.end(), sameScope);
            additionalSlot = found == scopes.end() &&
                             hostKeyedScopes.limit(requiredHost, rule->exactHost, 1) == ImportLimitReason::NONE;
          }

          if (found == scopes.end() && (ordinarySlot || additionalSlot)) {
            const auto count = [](const std::optional<HostScope> &hosts) {
              return hosts ? hosts->positive.size() + hosts->negative.size() : 0;
            };
            const auto memberships = count(scope.source) + count(scope.destination);
            const auto extra = memberships > MAX_SOURCE_DOMAINS ? memberships - MAX_SOURCE_DOMAINS : 0;
            if (extra <= MAX_EXTRA_SCOPE_MEMBERSHIPS - extraScopeMemberships) {
              extraScopeMemberships += extra;
              if (additionalSlot) {
                hostKeyedScopes.add(requiredHost, rule->exactHost, 1);
              }
              scopes.push_back({std::move(scope), {}, {}});
              found = scopes.end() - 1;
            } else {
              limitReason = ImportLimitReason::SCOPE_MEMBERSHIPS;
            }
          }

          if (found == scopes.end()) {
            matcher = nullptr;
          } else {
            matcher = &found->matcher;
            literals = &found->fragments;
          }
        }

        if (matcher) {
          output.inlinePolicies |=
            (rule->appliesTo(Resource::INLINE_SCRIPT) ? 1u : 0u) | (rule->appliesTo(Resource::INLINE_FONT) ? 2u : 0u);
          output.cosmeticExceptionKinds |=
            (rule->appliesTo(Resource::GENERICHIDE) ? 1u : 0u) |
            (rule->appliesTo(Resource::SPECIFICHIDE) ? 2u : 0u);
        }

        const auto opaqueMembers = scope.source ? scope.source->positive.size() + scope.source->negative.size() : 0;
        const bool opaqueFallback = !matcher && limitReason == ImportLimitReason::NONE &&
                                    priority == ImportPriority::OPAQUE_POPUP && scope.source && !scope.destination &&
                                    scope.strictParty == StrictParty::ANY && rule->startAnchor && !rule->endAnchor &&
                                    (rule->pattern == "about:" || rule->pattern == "blob:") &&
                                    output.opaquePopupRules.size() < MAX_OPAQUE_POPUP_RULES &&
                                    opaqueMembers <= MAX_OPAQUE_POPUP_MEMBERSHIPS - opaquePopupMemberships;
        if (opaqueFallback) {
          opaquePopupMemberships += opaqueMembers;
          output.opaquePopupRules.push_back({std::move(*rule), std::move(*scope.source)});
          disposition = ImportDisposition::IMPORTED;
        } else if (!matcher && limitReason == ImportLimitReason::NONE && admitLateNegativePath(*rule, scope)) {
          disposition = ImportDisposition::IMPORTED;
        } else if (!matcher) {
          disposition = ImportDisposition::LIMIT;
          if (limitReason == ImportLimitReason::NONE) {
            limitReason = ImportLimitReason::SCOPE_SETS;
          }
        } else if (regexProgram) {
          ++regexCount;
          regexStates += regexProgram->stateCount();
          regexBytes += regexProgram->storageBytes();
          matcher->regexRules.push_back(
            {std::move(*rule), std::move(*regexProgram)});
          disposition = ImportDisposition::IMPORTED;
        } else if (rule->host) {
          matcher->hostRules.push_back(std::move(*rule));
          disposition = ImportDisposition::IMPORTED;
        } else if (fixed) {
          if (lateFixedAdmitted) {
            lateFixedBudget.add(fixedHostKey(*rule), rule->pattern.size());
          } else {
            ++fixedCount;
            fixedBytes += rule->pattern.size();
          }
          auto &index = rule->isHostPrefix() ? matcher->hostPrefixRules
                                         : matcher->fixedHostRules;
          index.push_back(std::move(*rule));
          disposition = ImportDisposition::IMPORTED;
        } else if (scopedTypedWildcard) {
          ++scopedTypedCount;
          matcher->scopedTypedWildcards.push_back(std::move(*rule));
          disposition = ImportDisposition::IMPORTED;
        } else if (extraLabelAdmitted) {
          ++extraLabelNetworkCount;
          extraLabelNetworkStates += rule->pattern.size() + 1;
          auto &patterns = prefixLabel ? matcher->prefixLabelNetworkPatterns : matcher->extraLabelNetworkPatterns;
          patterns.push_back(compileNetworkPattern(std::move(*rule)));
          disposition = ImportDisposition::IMPORTED;
        } else if (directOverflow || directSeparator || directPair) {
          auto core = std::string_view(rule->pattern);
          if (core.starts_with('*'))
            core.remove_prefix(1);
          if (directPair)
            core = requiredNetworkLiteral(rule->pattern);
          std::uint64_t prefix = 0;
          for (const auto byte : core.substr(0, WILDCARD_KEY_BYTES)) {
            prefix = appendWildcardKeyByte(prefix, byte);
          }
          const auto index =
            MAX_SCHEME_WILDCARD_PATTERNS + MAX_INDEXED_OVERFLOW_PATTERNS + MAX_POPUP_INDEXED_OVERFLOW_PATTERNS +
            MAX_LATE_INDEXED_OVERFLOW_PATTERNS + MAX_EXTRA_INDEXED_OVERFLOW_PATTERNS +
            MAX_FINAL_INDEXED_OVERFLOW_PATTERNS +
            (directPair ? MAX_DIRECT_OVERFLOW_PATTERNS + MAX_DIRECT_SEPARATOR_PATTERNS + output.directPairRules.size()
             : directSeparator ? MAX_DIRECT_OVERFLOW_PATTERNS + output.directSeparatorRules.size()
                               : output.directOverflowRules.size());
          output.wildcardLiteralKeys.push_back({prefix, static_cast<std::uint16_t>(index)});
          output.wildcardKeyEndBytes.set(static_cast<unsigned char>(core[WILDCARD_KEY_BYTES - 1]));
          (directPair        ? output.directPairRules
           : directSeparator ? output.directSeparatorRules
                             : output.directOverflowRules)
            .push_back(std::move(*rule));
          disposition = ImportDisposition::IMPORTED;
        } else if (rule->isNetwork()) {
          const auto cost = rule->pattern.size() + 1;
          if (keyed) {
            keyedNetwork.add(fixedHostKey(*rule), rule->exactHost, cost);
          } else if (labeled) {
            labelNetworkStates += cost;
            ++labelNetworkCount;
          } else if (schemeWildcard) {
            schemeWildcardStates += cost;
            ++schemeWildcardCount;
          } else if (finalIndex) {
            finalIndexedOverflowStates += cost;
            ++finalIndexedOverflowCount;
          } else if (extraIndex) {
            extraIndexedOverflowStates += cost;
            ++extraIndexedOverflowCount;
            ++extraIndexedKeys[std::string(extraIndexedKey)];
          } else if (indexedOverflow) {
            indexedOverflowStates += cost;
            if (popupIndex)
              ++popupIndexedOverflowCount;
            else if (lateIndex)
              ++lateIndexedOverflowCount;
            else
              ++indexedOverflowCount;
          } else {
            networkStates += cost;
            ++networkCount;
            if (lateGenericAdmitted) ++lateGenericCount;
          }
          matcher->addNetworkPattern(std::move(*rule), schemeWildcard || indexedOverflow, output, popupIndex,
                                     lateIndex || extraIndex || finalIndex, finalIndex);
          disposition = ImportDisposition::IMPORTED;
        } else {
          fragmentBytes += rule->pattern.size();
          literals->push_back(std::move(*rule));
          disposition = ImportDisposition::IMPORTED;
        }
      }
      if (disposition == ImportDisposition::LIMIT && rule && rule->isException() && labeled && !identity.badfilter &&
          !scope.limited && !scope.extended && scope.source && !scope.destination && !scope.methodPresent &&
          scope.strictParty == StrictParty::ANY && rule->pattern[rule->domainBytes] == '.' &&
          (rule->resources & EXPLICIT_RESOURCE_MASK) == 0 &&
          (limitReason == ImportLimitReason::SCOPE_SETS || limitReason == ImportLimitReason::LABEL_NETWORK_COUNT ||
           limitReason == ImportLimitReason::LABEL_NETWORK_STATES)) {
        deferredScopedLabelExceptions.push_back(classified);
      }
      if (qualifiedDocumentException && !identity.badfilter && disposition != ImportDisposition::IMPORTED &&
          disposition != ImportDisposition::CANCELLED) {
        // Scope allocation follows regex compilation. A lost qualified exception must not leave a broader block.
        output.uncertainDocumentRegexException = true;
        if (disposition == ImportDisposition::LIMIT) {
          qualifiedDocumentRegexExceptionLimit = limitReason;
        } else {
          uncompiledQualifiedDocumentRegexException = true;
        }
      }
    }
    dispositions[number - 1] = static_cast<std::uint8_t>(disposition);
    if (!limitReasons.empty()) {
      limitReasons[number - 1] = limitReason;
    }
  };

  std::uint32_t number = 0;
  ConditionalState conditionalDepth;
  while (!text.empty()) {
    admit(nextImportLine(text, number, conditionalDepth), true, true, true);
  }
  for (const auto &group : std::span(deferredRules).first(static_cast<std::size_t>(ImportPriority::WEBSOCKET))) {
    for (const auto &line : group) {
      admit(line, false, true, false);
    }
  }
  for (const auto &line : deferredScopedWebsocketRules) {
    admit(line, false, false, false);
  }
  for (const auto &line : deferredRules[static_cast<std::size_t>(ImportPriority::TYPED_EMPTY) - 1]) {
    admit(line, false, false, false);
  }
  for (const auto &line : deferredRules[static_cast<std::size_t>(ImportPriority::POPUP_REGEX) - 1]) {
    admit(line, false, false, false);
  }
  for (const auto &line : deferredLargeRules) {
    admit(line, false, false, false);
  }
  popupOverflowPhase = true;
  for (const auto &line : deferredPopupOverflowRules) {
    admit(line, false, false, false);
  }
  for (const auto &line : deferredRules[static_cast<std::size_t>(ImportPriority::EXTENDED_NETWORK) - 1]) {
    admit(line, false, false, false);
  }
  lateOverflowPhase = true;
  for (const auto &line : deferredLateOverflowRules) {
    admit(line, false, false, false);
  }
  lateGenericPhase = true;
  for (const auto &line : deferredLateGenericRules) {
    admit(line, false, false, false);
  }
  for (const auto &group : std::span(deferredRules)
                             .first(PRIOR_TO_PING_WILDCARD)
                             .subspan(static_cast<std::size_t>(ImportPriority::EXTENDED_NETWORK))) {
    for (const auto &line : group) {
      admit(line, false, false, false);
    }
  }

  lateFixedPhase = true;
  for (const auto &line : deferredLateFixedRules) {
    admit(line, false, false, false);
  }

  lateKeyedPhase = true;
  keyedNetwork.storageLimit.include({MAX_LATE_KEYED_NETWORK_PATTERNS, MAX_LATE_KEYED_NETWORK_STATES});
  for (const auto &line : deferredLateKeyedRules) {
    admit(line, false, false, false);
  }

  extraIndexedPhase = true;
  for (const auto &line : deferredExtraIndexedRules) {
    admit(line, false, false, false);
  }

  hostKeyedScopePhase = true;
  for (const auto &line : deferredHostKeyedScopes) {
    admit(line, false, false, false);
  }

  extraLabelPhase = true;
  for (const auto &line : deferredExtraLabelRules) {
    admit(line, false, false, false);
  }

  prefixLabelPhase = true;
  for (const auto &line : deferredPrefixLabelRules) {
    admit(line, false, false, false);
  }

  directOverflowPhase = true;
  for (const auto &line : deferredDirectOverflowRules) {
    admit(line, false, false, false);
  }

  directSeparatorPhase = true;
  for (const auto &line : deferredDirectSeparatorRules) {
    admit(line, false, false, false);
  }

  directPairPhase = true;
  for (const auto &line : deferredDirectPairRules) {
    admit(line, false, false, false);
  }

  finalIndexedPhase = true;
  for (const auto &line : deferredFinalIndexedRules) {
    admit(line, false, false, false);
  }

  std::size_t lateLabelStates = 0;
  std::size_t lateLabelMembers = 0;
  std::size_t lateLabelHostBytes = 0;
  for (const auto &line : deferredScopedLabelExceptions) {
    FilterScopes scope;
    CancellationIdentity identity;
    auto rule = parseFilterRule(line.text, line.number, scope, &identity, nullptr, nullptr, MAX_EXTENDED_SOURCE_DOMAINS,
                                parentSourceScoped);
    if (!rule || !identity.key || identity.badfilter || !scope.source)
      continue;
    if (const auto cancelled = cancellations.find(*identity.key); cancelled != cancellations.end()) {
      if ((identity.atoms & cancelled->second & TYPELESS_ATOM) != 0)
        rule->resources &= ~ALL_HTTP_RESOURCE_MASK;
      rule->resources &= ~(identity.atoms & cancelled->second & ~TYPELESS_ATOM);
    }
    if (rule->resources == 0) {
      dispositions[line.number - 1] = static_cast<std::uint8_t>(ImportDisposition::CANCELLED);
      if (!limitReasons.empty())
        limitReasons[line.number - 1] = ImportLimitReason::NONE;
      continue;
    }
    const auto members = scope.source->positive.size() + scope.source->negative.size();
    std::size_t hostBytes = 0;
    for (const auto *domains : {&scope.source->positive, &scope.source->negative})
      for (const auto &domain : *domains)
        hostBytes += domain.size();
    const auto states = rule->pattern.size() + 1;
    if (output.lateScopedLabelRules.size() >= MAX_LATE_SCOPED_LABEL_EXCEPTIONS ||
        states > MAX_LATE_SCOPED_LABEL_STATES - lateLabelStates ||
        members > MAX_LATE_SCOPED_LABEL_MEMBERSHIPS - lateLabelMembers ||
        hostBytes > MAX_LATE_SCOPED_LABEL_HOST_BYTES - lateLabelHostBytes)
      continue;
    lateLabelStates += states;
    lateLabelMembers += members;
    lateLabelHostBytes += hostBytes;
    output.lateScopedLabelIndex.add(scope.source, output.lateScopedLabelRules.size());
    Ruleset matcher;
    matcher.labelNetworkPatterns.push_back(compileNetworkPattern(std::move(*rule)));
    output.lateScopedLabelRules.push_back(std::move(matcher));
    dispositions[line.number - 1] = static_cast<std::uint8_t>(ImportDisposition::IMPORTED);
    if (!limitReasons.empty())
      limitReasons[line.number - 1] = ImportLimitReason::NONE;
  }
  output.lateScopedLabelIndex.finish();

  if (extended) {
    // Validate the entire raw scope before the larger parser can allocate its members or identity.
    const auto boundedLargeSource = [](std::string_view text) {
      const auto dollar = text.find('$');
      constexpr auto MAX_RAW_FIXED_PREFIX = MAX_NETWORK_PATTERN_BYTES + std::string_view{"@@||^"}.size();
      if (dollar == text.npos || dollar > MAX_RAW_FIXED_PREFIX)
        return false;
      auto options = text.substr(dollar + 1);
      std::size_t sources = 0;
      while (true) {
        const auto comma = options.find(',');
        const auto option = options.substr(0, comma);
        if (option.starts_with("domain=") || option.starts_with("from=")) {
          const auto hosts = option.substr(option.find('=') + 1);
          const auto members = static_cast<std::size_t>(std::ranges::count(hosts, '|')) + 1;
          if (++sources != 1 || hosts.size() > MAX_LARGE_EXCEPTION_HOST_BYTES ||
              members <= MAX_EXTENDED_SOURCE_DOMAINS || members > MAX_LARGE_EXCEPTION_MEMBERS)
            return false;
        } else if (option.starts_with("to=") || option.starts_with("denyallow=")) {
          return false;
        }
        if (comma == options.npos)
          break;
        options.remove_prefix(comma + 1);
      }
      return sources == 1;
    };
    const auto parseLarge = [&](ImportLine line, FilterScopes &scope, CancellationIdentity &identity) {
      if (!line.candidate || !line.text.starts_with("@@||") || !boundedLargeSource(line.text))
        return std::expected<Rule, std::uint32_t>(std::unexpected(line.number));
      return parseFilterRule(line.text, line.number, scope, &identity, nullptr, nullptr, MAX_LARGE_EXCEPTION_MEMBERS,
                             parentSourceScoped);
    };
    std::map<std::string, ResourceMask> largeCancellations;
    std::vector<std::uint32_t> controlLines;
    std::size_t controlBytes = 0;
    bool controlsFit = true;
    auto remaining = originalText;
    std::uint32_t scanLine = 0;
    ConditionalState scanDepth;
    while (!remaining.empty()) {
      const auto line = nextImportLine(remaining, scanLine, scanDepth);
      if (!line.text.contains("badfilter"))
        continue;
      FilterScopes scope;
      CancellationIdentity identity;
      const auto rule = parseLarge(line, scope, identity);
      if (!rule || !identity.badfilter || !identity.key || scope.limited || !scope.source || scope.destination ||
          scope.strictParty != StrictParty::ANY || scope.methodPresent || !isFixedHostRule(*rule) ||
          rule->isHostPrefix() || rule->pattern.size() > MAX_NETWORK_PATTERN_BYTES)
        continue;
      if (controlLines.size() >= MAX_LARGE_EXCEPTION_CONTROLS ||
          identity.key->size() > MAX_LARGE_EXCEPTION_CONTROL_BYTES - controlBytes) {
        controlsFit = false;
        break;
      }
      controlBytes += identity.key->size();
      controlLines.push_back(line.number);
      largeCancellations[*identity.key] |= identity.atoms;
    }
    if (controlsFit) {
      for (const auto line : controlLines) {
        dispositions[line - 1] = static_cast<std::uint8_t>(ImportDisposition::BADFILTER);
        if (!limitReasons.empty())
          limitReasons[line - 1] = ImportLimitReason::NONE;
      }
      remaining = originalText;
      scanLine = 0;
      scanDepth = {};
      std::size_t membersUsed = 0;
      std::size_t bytesUsed = 0;
      while (!remaining.empty()) {
        const auto line = nextImportLine(remaining, scanLine, scanDepth);
        if (dispositions[line.number - 1] != static_cast<std::uint8_t>(ImportDisposition::LIMIT))
          continue;
        FilterScopes scope;
        CancellationIdentity identity;
        auto rule = parseLarge(line, scope, identity);
        if (!rule || identity.badfilter || !identity.key || scope.limited || !scope.source || scope.destination ||
            scope.strictParty != StrictParty::ANY || scope.methodPresent || !isFixedHostRule(*rule) ||
            rule->isHostPrefix() || rule->pattern.size() > MAX_NETWORK_PATTERN_BYTES ||
            (rule->resources & EXPLICIT_RESOURCE_MASK) != 0)
          continue;
        if (const auto cancelled = largeCancellations.find(*identity.key); cancelled != largeCancellations.end()) {
          if ((identity.atoms & cancelled->second & TYPELESS_ATOM) != 0)
            rule->resources &= ~ALL_HTTP_RESOURCE_MASK;
          rule->resources &= ~(identity.atoms & cancelled->second & ~TYPELESS_ATOM);
        }
        if (rule->resources == 0) {
          dispositions[line.number - 1] = static_cast<std::uint8_t>(ImportDisposition::CANCELLED);
          if (!limitReasons.empty())
            limitReasons[line.number - 1] = ImportLimitReason::NONE;
          continue;
        }
        const auto members = scope.source->positive.size() + scope.source->negative.size();
        std::size_t hostBytes = 0;
        for (const auto *domains : {&scope.source->positive, &scope.source->negative})
          for (const auto &domain : *domains)
            hostBytes += domain.size();
        if (output.largeScopedExceptionRules.size() >= MAX_LARGE_EXCEPTION_RULES ||
            members > MAX_LARGE_EXCEPTION_MEMBERS - membersUsed ||
            hostBytes > MAX_LARGE_EXCEPTION_HOST_BYTES - bytesUsed)
          continue;
        membersUsed += members;
        bytesUsed += hostBytes;
        output.largeScopedExceptionIndex.add(scope.source, output.largeScopedExceptionRules.size());
        Ruleset matcher;
        matcher.fixedHostRules.push_back(std::move(*rule));
        output.largeScopedExceptionRules.push_back(std::move(matcher));
        dispositions[line.number - 1] = static_cast<std::uint8_t>(ImportDisposition::IMPORTED);
        if (!limitReasons.empty())
          limitReasons[line.number - 1] = ImportLimitReason::NONE;
      }
      output.largeScopedExceptionIndex.finish();
    }
  }

  methodPhase = true;
  for (const auto &line : deferredMethodRules) {
    admit(line, false, false, false);
  }
  slashSuffixPhase = true;
  for (const auto &line : deferredSlashSuffixRules) {
    admit(line, false, false, false);
  }
  for (const auto &line : deferredRules[PING_WILDCARD_INDEX]) {
    admit(line, false, false, false);
  }
  dotSuffixPhase = true;
  for (const auto &line : deferredDotSuffixRules) {
    admit(line, false, false, false);
  }
  negativeDocumentPhase = true;
  for (const auto &line : deferredNegativeDocumentRules) {
    admit(line, false, false, false);
  }
  dddataPhase = true;
  for (const auto &line : deferredDddataRules) {
    admit(line, false, false, false);
  }
  lateLiteralPhase = true;
  for (const auto &line : deferredLateLiteralRules) admit(line, false, false, false);
  // Reserve the remaining regex capacity for explicit document exceptions before admitting their blockers.
  for (const auto &line : deferredRules[DOCUMENT_REGEX_INDEX]) {
    if (line.text.starts_with("@@")) {
      admit(line, false, false, false);
    }
  }
  for (const auto &line : deferredRules[DOCUMENT_REGEX_INDEX]) {
    if (!line.text.starts_with("@@")) {
      admit(line, false, false, false);
    }
  }
  // The qualified extension cannot reserve capacity ahead of the existing unscoped document family.
  for (const auto &line : deferredRules.back()) {
    if (line.text.starts_with("@@")) {
      admit(line, false, false, false);
    }
  }
  for (const auto &line : deferredRules.back()) {
    if (!line.text.starts_with("@@")) {
      admit(line, false, false, false);
    }
  }

  std::ranges::sort(output.hostRules, {}, &Rule::pattern);
  std::ranges::sort(output.wildcardLiteralKeys, {}, &WildcardLiteralKey::prefix);
  std::ranges::sort(output.popupWildcardLiteralKeys, {}, &WildcardLiteralKey::prefix);
  output.sortNetworkRules();
  output.buildFragments(fragments);

  output.scopedRules.reserve(scopes.size());

  for (auto &scope : scopes) {
    std::ranges::sort(scope.matcher.hostRules, {}, &Rule::pattern);
    scope.matcher.sortNetworkRules();

    if (scope.fragments.size() == 1 && scope.fragments.front().pattern.size() <= SINGLETON_LITERAL_MAX_BYTES &&
        scope.matcher.hostRules.empty() && scope.matcher.fixedHostRules.empty() &&
        scope.matcher.hostPrefixRules.empty() && scope.matcher.scopedTypedWildcards.empty() &&
        scope.matcher.networkPatterns.empty() && scope.matcher.labelNetworkPatterns.empty() &&
        scope.matcher.extraLabelNetworkPatterns.empty() && scope.matcher.prefixLabelNetworkPatterns.empty() &&
        scope.matcher.indexedWildcards.empty() && scope.matcher.popupIndexedWildcards.empty() &&
        scope.matcher.regexRules.empty()) {
      scope.matcher.singletonLiteral = std::move(scope.fragments.front());
    } else {
      scope.matcher.buildFragments(scope.fragments);
    }

    const auto index = output.scopedRules.size();
    output.scopeMethods.push_back(
      {static_cast<std::uint8_t>(scope.scope.methodPresent), scope.scope.methodInclude, scope.scope.methodExclude});
    output.sourceIndex.add(scope.scope.source, index);
    output.destinationIndex.add(scope.scope.destination, index);

    if (scope.scope.strictParty != StrictParty::ANY) {
      if (!output.strictScopes) {
        output.strictScopes = StrictScopeMasks{};
      }

      auto &required = scope.scope.strictParty == StrictParty::SAME_HOST
                         ? output.strictScopes->sameHost : output.strictScopes->differentHost;
      required[index / SCOPE_WORD_BITS] |=
        std::uint64_t{1} << (index % SCOPE_WORD_BITS);
    }

    output.scopedRules.push_back(std::move(scope.matcher));
  }

  output.sourceIndex.finish();
  output.destinationIndex.finish();
  if (extended && originalText.contains(".*")) {
    EntityScopeCapacity entityCapacity;

    output.importEntityScopes(originalText, dispositions, limitReasons, false, &entityCapacity);
    output.importEntityScopes(originalText, dispositions, limitReasons, true);
    output.importEntityLateRules(originalText, dispositions, limitReasons, entityCapacity, regexCount, regexStates,
                                 regexBytes, cancellations, cancellationBytes);
    output.importEntityLateRules(originalText, dispositions, limitReasons, entityCapacity, regexCount, regexStates,
                                 regexBytes, cancellations, cancellationBytes, EntityImportKind::UNANCHORED);
  }

  // Scoped literals borrow remaining capacity only after the older controls and rules.
  const auto recordScopedLiteral = [&](const ImportLine &line, ImportDisposition disposition,
                                       ImportLimitReason reason = ImportLimitReason::NONE) {
    dispositions[line.number - 1] = static_cast<std::uint8_t>(disposition);
    if (!limitReasons.empty())
      limitReasons[line.number - 1] = reason;
  };
  const auto admitScopedLiterals = [&](std::span<const ImportLine> candidates, Resource resource) {
    auto cancellationLimit = ImportLimitReason::NONE;
    for (const auto &line : candidates) {
      if (!line.text.contains("badfilter"))
        continue;

      CancellationIdentity identity;
      FilterScopes scope;
      const auto rule = parseFilterRule(line.text, line.number, scope, &identity, nullptr, nullptr,
                                        MAX_EXTENDED_SOURCE_DOMAINS, parentSourceScoped);
      if (!rule || !identity.badfilter || !identity.key)
        continue;

      const auto reason = scope.limited ? ImportLimitReason::SCOPE_ENTRIES
                                        : registerCancellation(std::move(*identity.key), identity.atoms);
      recordScopedLiteral(
        line, reason == ImportLimitReason::NONE ? ImportDisposition::BADFILTER : ImportDisposition::LIMIT, reason);

      if (reason != ImportLimitReason::NONE)
        cancellationLimit = reason;
    }

    std::size_t omittedMembers = 0, omittedRules = 0;
    for (const bool exceptions : {true, false}) {
      for (const auto &line : candidates) {
        if (line.text.starts_with("@@") != exceptions)
          continue;

        CancellationIdentity identity;
        FilterScopes scope;
        auto rule = parseFilterRule(line.text, line.number, scope, &identity, nullptr, nullptr,
                                    MAX_EXTENDED_SOURCE_DOMAINS, parentSourceScoped);
        if (!rule || !scope.source || identity.badfilter || !identity.key)
          continue;

        const auto found = cancellations.find(*identity.key);
        if (!scope.limited && found != cancellations.end() && (found->second & identity.atoms) != 0) {
          recordScopedLiteral(line, ImportDisposition::CANCELLED);

          continue;
        }

        const auto members = scope.source->positive.size() + scope.source->negative.size();
        auto reason = cancellationLimit;
        if (scope.limited) {
          reason = ImportLimitReason::SCOPE_ENTRIES;
        } else if (reason == ImportLimitReason::NONE &&
                   output.lateNegativePathRules.size() >= MAX_LATE_NEGATIVE_PATH_RULES) {
          reason = ImportLimitReason::NETWORK_COUNT;
        } else if (reason == ImportLimitReason::NONE &&
                   rule->pattern.size() > MAX_LATE_NEGATIVE_PATH_BYTES - negativePathBytes) {
          reason = ImportLimitReason::LITERAL_INDEX_BYTES;
        } else if (reason == ImportLimitReason::NONE &&
                   members > MAX_LATE_NEGATIVE_PATH_MEMBERSHIPS - negativePathMembers) {
          reason = ImportLimitReason::SCOPE_MEMBERSHIPS;
        }

        if (reason != ImportLimitReason::NONE) {
          recordScopedLiteral(line, ImportDisposition::LIMIT, reason);

          if (exceptions) {
            if (!scope.limited && omittedRules < MAX_LATE_NEGATIVE_PATH_RULES &&
                members <= MAX_LATE_NEGATIVE_PATH_MEMBERSHIPS - omittedMembers) {
              ++omittedRules;
              omittedMembers += members;
              output.incompleteScopedLiteralExceptions.emplace_back(std::move(*rule), std::move(*scope.source));
            } else {
              output.incompleteScopedLiteralExceptionOverflow |= resourceBit(resource);
            }
          }

          continue;
        }

        negativePathBytes += rule->pattern.size();
        negativePathMembers += members;
        output.lateNegativePathIndex.add(scope.source, output.lateNegativePathRules.size());
        output.lateNegativePathRules.push_back(std::move(*rule));
        recordScopedLiteral(line, ImportDisposition::IMPORTED);
      }
    }
  };
  admitScopedLiterals(scopedImageSuffixes, Resource::IMAGE);
  admitScopedLiterals(scopedMediaKeywords, Resource::MEDIA);
  output.lateNegativePathIndex.finish();

  auto navigationCancellationLimit = ImportLimitReason::NONE;
  for (const auto &line : firstPartyNavigationSeparators) {
    if (!line.text.contains("badfilter"))
      continue;
    CancellationIdentity identity;
    FilterScopes scope;
    const auto rule = parseFilterRule(line.text, line.number, scope, &identity);
    if (!rule || !identity.badfilter || !identity.key)
      continue;
    const auto reason = registerCancellation(std::move(*identity.key), identity.atoms);
    recordScopedLiteral(
      line, reason == ImportLimitReason::NONE ? ImportDisposition::BADFILTER : ImportDisposition::LIMIT, reason);
    if (reason != ImportLimitReason::NONE)
      navigationCancellationLimit = reason;
  }

  for (const bool exceptions : {true, false}) {
    for (const auto &line : firstPartyNavigationSeparators) {
      if (line.text.starts_with("@@") != exceptions)
        continue;
      CancellationIdentity identity;
      FilterScopes scope;
      auto rule = parseFilterRule(line.text, line.number, scope, &identity);
      if (!rule || identity.badfilter || !identity.key)
        continue;
      const auto found = cancellations.find(*identity.key);
      if (found != cancellations.end())
        rule->resources &= ~(identity.atoms & found->second);
      if (rule->resources == 0) {
        recordScopedLiteral(line, ImportDisposition::CANCELLED);
        continue;
      }
      auto reason = navigationCancellationLimit;
      if (reason == ImportLimitReason::NONE && output.lateLiteralRules.size() >= MAX_LATE_LITERAL_RULES)
        reason = ImportLimitReason::NETWORK_COUNT;
      if (reason != ImportLimitReason::NONE) {
        recordScopedLiteral(line, ImportDisposition::LIMIT, reason);
        if (exceptions) {
          if (output.incompleteFirstPartyNavigationExceptions.size() < MAX_LATE_LITERAL_RULES)
            output.incompleteFirstPartyNavigationExceptions.push_back(std::move(*rule));
          else
            output.incompleteFirstPartyNavigationExceptionOverflow |= rule->resources;
        }
        continue;
      }
      output.lateLiteralRules.push_back(std::move(*rule));
      recordScopedLiteral(line, ImportDisposition::IMPORTED);
    }
  }
  lines = number;

  if (capacity) {
    observations.admittedPatterns = static_cast<std::uint32_t>(networkCount);
    observations.admittedStates = static_cast<std::uint32_t>(networkStates);
    *capacity = observations;
  }

  return output;
}

void Ruleset::importEntityScopes(std::string_view text, std::span<std::uint8_t> dispositions,
                                 std::span<ImportLimitReason> limitReasons, bool denyallowFamily,
                                 EntityScopeCapacity *capacity) {
  struct Group {
    EntityScope scope;
    std::string identity;
    std::string input;
  };

  std::vector<Group> groups;
  std::vector<std::uint32_t> candidates;
  std::vector<std::uint32_t> exceptionCandidates;
  const auto groupLimit = denyallowFamily ? MAX_ENTITY_DENYALLOW_GROUPS : MAX_ENTITY_SCOPE_GROUPS;
  const auto lineLimit = denyallowFamily ? MAX_ENTITY_DENYALLOW_LINES : MAX_ENTITY_SCOPE_LINES;
  const auto byteLimit = denyallowFamily ? MAX_ENTITY_DENYALLOW_BYTES : MAX_ENTITY_SCOPE_BYTES;
  std::size_t bytes = 0;
  bool overflow = false;
  std::uint32_t number = 0;
  ConditionalState conditional;
  while (!text.empty()) {
    const auto line = nextImportLine(text, number, conditional);
    if (!line.candidate || dispositions[number - 1] != static_cast<std::uint8_t>(ImportDisposition::UNSUPPORTED)) {
      continue;
    }
    const auto at = line.text.rfind('$');
    if (at == line.text.npos)
      continue;
    const auto pattern = line.text.substr(0, at);
    const auto positivePattern = pattern.starts_with("@@") ? pattern.substr(2) : pattern;
    const bool hostPattern = positivePattern.starts_with("||") && !positivePattern.contains('*');
    const auto star = positivePattern.find('*');
    const bool pathPattern = positivePattern.starts_with('/') && !positivePattern.ends_with('/') &&
                             positivePattern.find_first_of("^|") == positivePattern.npos &&
                             (star == positivePattern.npos || star == positivePattern.size() - 1);
    const bool catchAll = positivePattern == "*";
    if ((denyallowFamily ? !catchAll : !(hostPattern || pathPattern)) || line.text.ends_with(','))
      continue;
    auto options = line.text.substr(at + 1);
    std::string stripped(pattern);
    // The source option makes a bare domain anchor an exact hostname filter. Keep that boundary after stripping it.
    const auto bareHost = hostPattern ? positivePattern.substr(2) : std::string_view{};
    if (validTargetHost(bareHost)) {
      const auto dot = bareHost.rfind('.');
      // The reference hostname fast path requires a final label with at least two characters.
      if (dot == bareHost.npos || bareHost.size() - dot <= 2)
        continue;
      stripped.push_back('^');
    }
    std::string_view source;
    bool valid = true;
    bool hasOption = false;
    bool hasSource = false;
    bool hasDenyallow = false;
    ResourceMask explicitResources = 0;
    while (!options.empty()) {
      const auto comma = options.find(',');
      const auto option = options.substr(0, comma);
      if (option.starts_with("domain=") || option.starts_with("from=")) {
        if (hasSource)
          valid = false;
        hasSource = true;
        source = option.substr(option.find('=') + 1);
        if (source.empty())
          valid = false;
      } else {
        if (option.starts_with("denyallow="))
          hasDenyallow = true;
        if (const auto type = resourceOption(option))
          explicitResources |= resourceBit(*type);
        if (option.empty() || option.starts_with("to=") || (!catchAll && option.starts_with("denyallow=")) ||
            option.starts_with("method="))
          valid = false;
        stripped += hasOption ? ',' : '$';
        stripped += option;
        hasOption = true;
      }
      if (comma == options.npos)
        break;
      options.remove_prefix(comma + 1);
    }
    if (!valid || !source.contains(".*") ||
        (catchAll && (!hasDenyallow || explicitResources == 0 || (explicitResources & ~ALL_HTTP_RESOURCE_MASK) != 0)))
      continue;
    EntityScope scope;
    std::vector<std::string> tokens;
    while (!source.empty()) {
      const auto pipe = source.find('|');
      auto host = source.substr(0, pipe);
      const bool negative = host.starts_with('~');
      if (negative)
        host.remove_prefix(1);
      const bool entity = host.ends_with(".*");
      if (entity)
        host.remove_suffix(2);
      if (!validHost(host) || (negative && entity) || host.find_first_not_of("0123456789.") == host.npos ||
          tokens.size() >= MAX_SOURCE_DOMAINS) {
        valid = false;
        break;
      }
      std::string normalized(host);
      std::ranges::transform(normalized, normalized.begin(), asciiLower);
      tokens.push_back((negative ? "~" : "") + normalized + (entity ? ".*" : ""));
      if (entity)
        scope.entities.push_back(normalized);
      else
        (negative ? scope.hosts.negative : scope.hosts.positive).push_back(normalized);
      if (pipe == source.npos)
        break;
      source.remove_prefix(pipe + 1);
      if (source.empty())
        valid = false;
    }
    if (!valid || scope.entities.empty())
      continue;
    // Validate the delegated grammar before claiming a scope or its cancellation controls.
    FilterScopes delegated;
    CancellationIdentity identity;
    auto parsed =
      parseFilterRule(stripped, number, delegated, &identity, nullptr, nullptr, MAX_EXTENDED_SOURCE_DOMAINS, catchAll);
    const bool delegatedScope =
      catchAll ? delegated.source.has_value() || delegated.methodPresent || delegated.strictParty != StrictParty::ANY
               : delegated.active();
    if (!parsed || delegatedScope || (parsed->resources & ~ALL_HTTP_RESOURCE_MASK) != 0)
      continue;
    std::ranges::sort(tokens);
    std::string key;
    for (const auto &token : tokens) {
      key += token;
      key.push_back('|');
    }
    candidates.push_back(number);
    if (parsed->isException() && !identity.badfilter)
      exceptionCandidates.push_back(number);
    if (candidates.size() > lineLimit || line.text.size() > byteLimit - bytes) {
      overflow = true;
      continue;
    }
    bytes += line.text.size();
    auto found = std::ranges::find(groups, key, &Group::identity);
    if (found == groups.end()) {
      if (groups.size() == groupLimit) {
        overflow = true;
        continue;
      }
      groups.push_back({std::move(scope), std::move(key), {}});
      found = std::prev(groups.end());
    }
    found->scope.lines.push_back(number);
    found->input += stripped;
    found->input.push_back('\n');
  }
  if (capacity) {
    *capacity = {groups.size(), candidates.size(), bytes, overflow};
  }

  const auto withholdEntityBanks = [&] {
    // A discarded catch-all exception can protect an anchored rule from the earlier entity bank.
    for (const auto &scope : entityScopes) {
      for (const auto line : scope.lines) {
        dispositions[line - 1] = static_cast<std::uint8_t>(ImportDisposition::LIMIT);
        if (!limitReasons.empty())
          limitReasons[line - 1] = ImportLimitReason::SCOPE_SETS;
      }
    }
    entityScopes.clear();
    entityMatchers.clear();
  };
  if (overflow) {
    // Withhold the complete bank so a discarded exception or control cannot leave an active blocker.
    for (const auto line : candidates) {
      dispositions[line - 1] = static_cast<std::uint8_t>(ImportDisposition::LIMIT);
      if (!limitReasons.empty())
        limitReasons[line - 1] = ImportLimitReason::SCOPE_SETS;
    }
    if (denyallowFamily && !exceptionCandidates.empty())
      withholdEntityBanks();
    return;
  }
  for (auto &group : groups) {
    std::vector<std::uint8_t> local(group.scope.lines.size());
    std::vector<ImportLimitReason> reasons(local.size());
    std::uint32_t lines = 0;
    auto matcher = importList(group.input, local, lines, true, reasons, nullptr, MAX_NETWORK_PATTERNS, true);
    if (!matcher || lines != local.size())
      continue;
    for (std::size_t index = 0; index < local.size(); ++index) {
      const auto line = group.scope.lines[index] - 1;
      dispositions[line] = local[index];
      if (!limitReasons.empty())
        limitReasons[line] = reasons[index];
    }
    entityScopes.push_back(std::move(group.scope));
    entityMatchers.push_back(std::move(*matcher));
  }
  if (denyallowFamily && std::ranges::any_of(exceptionCandidates, [&](auto line) {
        const auto disposition = static_cast<ImportDisposition>(dispositions[line - 1]);
        return disposition != ImportDisposition::IMPORTED && disposition != ImportDisposition::CANCELLED;
      })) {
    withholdEntityBanks();
  }
}

void Ruleset::importEntityLateRules(std::string_view text, std::span<std::uint8_t> dispositions,
                                    std::span<ImportLimitReason> limitReasons, EntityScopeCapacity &capacity,
                                    std::size_t &regexCount, std::size_t &regexStates, std::size_t &regexBytes,
                                    std::map<std::string, ResourceMask> &cancellations, std::size_t &cancellationBytes,
                                    EntityImportKind kind) {
  const bool unanchored = kind == EntityImportKind::UNANCHORED;
  // Unsupported exceptions may protect either of the late first-party resource families.
  const auto relevantResources = resourceBit(Resource::SCRIPT) | resourceBit(Resource::SUBDOCUMENT);
  struct Candidate {
    Rule rule;
    EntityScope scope;
    std::string scopeKey;
    std::string key;
    bool matchCase = false;
    bool badfilter = false;
    bool supported = true;
    bool limited = false;
    ImportLimitReason limitReason = ImportLimitReason::SCOPE_ENTRIES;
    bool cancelled = false;
    bool frameGlob = false;
    std::size_t group = 0;
  };

  struct Group {
    EntityScope scope;
    std::string key;
    Ruleset matcher;
    std::vector<Rule> fragments;
  };

  struct OptionToken {
    std::string_view text;
    bool invalid = false;
  };

  // Scope regexes are opaque: only commas after their closing slash divide options.
  const auto nextOption = [](std::string_view &remaining) -> OptionToken {
    const auto text = remaining;
    const bool scope = text.starts_with("domain=") || text.starts_with("from=") || text.starts_with("to=");
    const auto value = scope ? text.find('=') + 1 : text.npos;
    bool scopeRegex = false;
    bool escaped = false;
    bool characterClass = false;
    for (std::size_t index = 0; index < text.size(); ++index) {
      const auto character = text[index];
      if (scopeRegex) {
        if (escaped)
          escaped = false;
        else if (character == '\\')
          escaped = true;
        else if (character == '[')
          characterClass = true;
        else if (character == ']')
          characterClass = false;
        else if (character == '/' && !characterClass)
          scopeRegex = false;
        continue;
      }
      if (character == ',') {
        remaining.remove_prefix(index + 1);
        return {text.substr(0, index), remaining.empty()};
      }
      const bool scopeEntry =
        scope && (index == value || (index > value && text[index - 1] == '|') ||
                  (index > value && text[index - 1] == '~' && (index == value + 1 || text[index - 2] == '|')));
      if (character == '/' && scopeEntry)
        scopeRegex = true;
    }
    remaining = {};
    return {text, scopeRegex};
  };

  const auto parse = [&](ImportLine line) -> std::optional<Candidate> {
    const auto offset = line.text.starts_with("@@") ? std::size_t{2} : std::size_t{0};
    if (line.text.size() <= offset || (!unanchored && line.text[offset] != '/'))
      return std::nullopt;

    auto at = unanchored ? line.text.find('$', offset) : line.text.npos;
    bool escaped = false;
    bool characterClass = false;
    for (auto index = offset + 1; !unanchored && index < line.text.size(); ++index) {
      const auto character = line.text[index];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (character == '\\') {
        escaped = true;
        continue;
      }
      if (character == '[')
        characterClass = true;
      else if (character == ']')
        characterClass = false;
      else if (character == '/' && !characterClass && index + 1 < line.text.size() && line.text[index + 1] == '$') {
        at = index + 1;
        break;
      }
    }
    if (at == line.text.npos)
      return std::nullopt;

    const auto pattern = line.text.substr(0, at);
    const auto positive = pattern.substr(offset);
    const auto optionText = line.text.substr(at + 1);
    const auto safePart = [](std::string_view value) {
      return !value.empty() && std::ranges::all_of(value, [](char character) {
        const auto lower = asciiLower(character);
        return digit(lower) || (lower >= 'a' && lower <= 'z') || character == '_' || character == '-' ||
               character == '.';
      });
    };
    const auto star = positive.find('*');
    const auto first = positive.empty() ? '\0' : asciiLower(positive.front());
    const bool key = unanchored && first >= 'a' && first <= 'z' && positive.ends_with('=') &&
                     safePart(positive.substr(0, positive.size() - 1)) && !positive.contains('.');
    const bool frameGlob = unanchored && first >= 'a' && first <= 'z' && star != positive.npos &&
                           positive.find('*', star + 1) == positive.npos && safePart(positive.substr(0, star)) &&
                           safePart(positive.substr(star + 1));
    if (unanchored && !key && !frameGlob)
      return std::nullopt;
    const auto targetResources = resourceBit(frameGlob ? Resource::SUBDOCUMENT : Resource::SCRIPT);
    if (line.text.size() > MAX_ENTITY_SCOPE_BYTES) {
      // Oversized rows are inspected as views only; no body, scope or cancellation identity is retained.
      bool entityScope = false;
      bool badfilter = false;
      ResourceMask included = 0;
      ResourceMask excluded = 0;
      std::uint8_t sides = 0;
      auto options = optionText;
      while (!options.empty()) {
        const auto token = nextOption(options);
        if (token.invalid)
          return std::nullopt;
        const auto option = token.text;
        const bool negative = option.starts_with('~');
        if (const auto resource = resourceOption(negative ? option.substr(1) : option))
          (negative ? excluded : included) |= resourceBit(*resource);
        if (const auto party = partyOption(option))
          sides |= party->side;
        if (option.starts_with("domain=") || option.starts_with("from=") || option.starts_with("to=")) {
          const auto value = option.substr(option.find('=') + 1);
          entityScope = entityScope || value.contains(".*") || value.contains('/');
        }
        badfilter = badfilter || option == "badfilter";
      }
      const auto resources = (included ? included : ALL_HTTP_RESOURCE_MASK) & ~excluded;
      if (!entityScope || (resources & relevantResources) == 0 || (sides != 0 && (sides & FIRST_PARTY_SIDE) == 0))
        return std::nullopt;

      Candidate candidate;
      candidate.rule = {.pattern = {},
                        .line = line.number,
                        .resources = static_cast<ResourceMask>(resources & relevantResources),
                        .action = offset ? RuleAction::EXCEPTION : RuleAction::BLOCK,
                        .party = PartyRestriction::FIRST,
                        .regex = true};
      candidate.badfilter = badfilter;
      candidate.limited = true;
      candidate.limitReason = ImportLimitReason::SCOPE_SETS;
      return candidate;
    }

    Candidate candidate;
    candidate.frameGlob = frameGlob;
    candidate.limited = unanchored && positive.size() > MAX_NETWORK_PATTERN_BYTES;
    if (candidate.limited)
      candidate.limitReason = ImportLimitReason::PATTERN_BYTES;
    const auto validationPattern =
      unanchored ? (offset ? std::string_view("@@/marker/") : std::string_view("/marker/")) : pattern;
    std::string stripped(validationPattern);
    std::string conservative(validationPattern);
    std::string_view source;
    bool hasSource = false;
    bool hasOption = false;
    bool conservativeOption = false;
    bool unparsedDestination = false;
    auto options = optionText;
    while (!options.empty()) {
      const auto token = nextOption(options);
      if (token.invalid)
        return std::nullopt;
      const auto option = token.text;
      if (option.starts_with("domain=") || option.starts_with("from=")) {
        if (hasSource)
          return std::nullopt;
        hasSource = true;
        source = option.substr(option.find('=') + 1);
      } else if (option == "badfilter") {
        if (candidate.badfilter)
          return std::nullopt;
        candidate.badfilter = true;
      } else {
        if (option.starts_with("to=")) {
          const auto value = option.substr(3);
          unparsedDestination = unparsedDestination || value.contains('/') || value.contains(".*");
        }
        candidate.supported = candidate.supported && (option == "script" || option == "1p" || option == "first-party" ||
                                                      (!unanchored && option == "match-case") ||
                                                      (unanchored && (option == "frame" || option == "subdocument")));
        stripped += hasOption ? ',' : '$';
        stripped += option;
        hasOption = true;
        const auto resourceName = option.starts_with('~') ? option.substr(1) : option;
        if (resourceOption(resourceName) || partyOption(option) || option == "all" || option == "match-case") {
          conservative += conservativeOption ? ',' : '$';
          conservative += option;
          conservativeOption = true;
        }
      }
    }
    if (!source.contains(".*") && !source.contains('/') && !unparsedDestination)
      return std::nullopt;

    std::vector<std::string> tokens;
    const bool unparsedSource = source.contains('/');
    bool positiveEntity = false;
    std::size_t entries = 0;
    candidate.supported = candidate.supported && !unparsedSource;
    while (!unparsedSource && !source.empty()) {
      const auto pipe = source.find('|');
      auto host = source.substr(0, pipe);
      const bool negative = host.starts_with('~');
      if (negative)
        host.remove_prefix(1);
      const bool entity = host.ends_with(".*");
      if (entity)
        host.remove_suffix(2);
      if (!validHost(host) || host.find_first_not_of("0123456789.") == host.npos)
        return std::nullopt;

      candidate.limited = candidate.limited || ++entries > MAX_SOURCE_DOMAINS;
      candidate.supported = candidate.supported && !(negative && entity);
      positiveEntity = positiveEntity || (entity && !negative);
      if (!candidate.limited) {
        std::string normalized(host);
        std::ranges::transform(normalized, normalized.begin(), asciiLower);
        tokens.push_back((negative ? "~" : "") + normalized + (entity ? ".*" : ""));
        if (entity && !negative)
          candidate.scope.entities.push_back(normalized);
        else if (!entity)
          (negative ? candidate.scope.hosts.negative : candidate.scope.hosts.positive).push_back(normalized);
      }
      if (pipe == source.npos)
        break;
      source.remove_prefix(pipe + 1);
      if (source.empty())
        return std::nullopt;
    }

    FilterScopes delegated;
    auto parsed = parseFilterRule(stripped, line.number, delegated, nullptr, &candidate.matchCase);
    if (!parsed) {
      // Unsupported options cannot silently discard a potentially protecting exception.
      delegated = {};
      parsed = parseFilterRule(conservative, line.number, delegated, nullptr, &candidate.matchCase);
      candidate.supported = false;
    }
    if (!parsed) {
      // A native-unsupported regex body still needs a conservative exception type/party check.
      const auto options = conservative.substr(validationPattern.size());
      const auto probe = std::string(offset ? "@@/marker/" : "/marker/") + options;
      delegated = {};
      parsed = parseFilterRule(probe, line.number, delegated);
    }
    if (!parsed || !parsed->regex || (parsed->resources & relevantResources) == 0 ||
        !parsed->appliesToParty(Party::FIRST))
      return std::nullopt;
    candidate.supported = candidate.supported && positiveEntity && !delegated.active() &&
                          parsed->resources == targetResources && parsed->party == PartyRestriction::FIRST &&
                          parsed->action != RuleAction::IMPORTANT_BLOCK;
    candidate.rule = std::move(*parsed);
    if (unanchored) {
      candidate.rule.pattern = positive;
      std::ranges::transform(candidate.rule.pattern, candidate.rule.pattern.begin(), asciiLower);
      candidate.rule.regex = false;
    }
    if (candidate.limited)
      return candidate;
    std::ranges::sort(tokens);
    for (const auto &token : tokens) {
      candidate.scopeKey += token;
      candidate.scopeKey.push_back('|');
    }
    if (unanchored) {
      const auto identity = cancellationPattern(positive, true);
      if (!identity)
        return std::nullopt;
      candidate.key = "entity-unanchored:" + *identity;
    } else {
      candidate.key = "entity-script-regex:" + candidate.rule.pattern;
    }
    candidate.key.push_back('\0');
    candidate.key.push_back(static_cast<char>(candidate.matchCase));
    candidate.key.push_back(
      static_cast<char>(unanchored ? candidate.rule.resources : static_cast<ResourceMask>(Resource::SCRIPT)));
    candidate.key.push_back(static_cast<char>(PartyRestriction::FIRST));
    candidate.key += candidate.scopeKey;
    candidate.key.push_back('\0');
    candidate.key.push_back(static_cast<char>(candidate.rule.action));
    return candidate;
  };
  const auto classify = [&](std::uint32_t line, ImportDisposition disposition,
                            ImportLimitReason reason = ImportLimitReason::NONE) {
    dispositions[line - 1] = static_cast<std::uint8_t>(disposition);
    if (!limitReasons.empty())
      limitReasons[line - 1] = reason;
  };

  std::vector<Candidate> candidates;
  std::vector<Group> groups;
  std::size_t bytes = 0;
  bool overflow = false;
  ResourceMask hasException = 0;
  ResourceMask unsupportedException = 0;
  ResourceMask legacyExceptionMissing = 0;
  auto controlLimit = ImportLimitReason::NONE;
  std::uint32_t number = 0;
  ConditionalState conditional;
  while (!text.empty()) {
    const auto line = nextImportLine(text, number, conditional);
    if (!line.candidate)
      continue;
    const auto disposition = static_cast<ImportDisposition>(dispositions[number - 1]);
    if (line.text.starts_with("@@/") &&
        (disposition == ImportDisposition::UNSUPPORTED || disposition == ImportDisposition::LIMIT)) {
      if (line.text.size() > MAX_ENTITY_SCOPE_BYTES)
        legacyExceptionMissing |= relevantResources;
      else {
        FilterScopes scope;
        CancellationIdentity identity;
        auto exception = parseFilterRule(line.text, number, scope, &identity);
        if (exception && exception->regex && exception->appliesToParty(Party::FIRST) && !identity.badfilter)
          legacyExceptionMissing |= exception->resources & relevantResources;
      }
    }
    if (disposition != ImportDisposition::UNSUPPORTED)
      continue;
    auto candidate = parse(line);
    if (!candidate)
      continue;
    if (!candidate->supported) {
      if (candidate->rule.isException() && !candidate->badfilter)
        unsupportedException |= candidate->rule.resources & relevantResources;
      continue;
    }
    if (candidate->rule.isException() && !candidate->badfilter)
      hasException |= candidate->rule.resources & relevantResources;
    if (candidate->limited) {
      classify(number, ImportDisposition::LIMIT, candidate->limitReason);
      if (candidate->rule.isException() && !candidate->badfilter)
        unsupportedException |= candidate->rule.resources & relevantResources;
      if (candidate->badfilter)
        controlLimit = candidate->limitReason;
      continue;
    }
    auto found = std::ranges::find(groups, candidate->scopeKey, &Group::key);
    if (overflow || capacity.exhausted || capacity.lines + candidates.size() >= MAX_ENTITY_SCOPE_LINES ||
        line.text.size() > MAX_ENTITY_SCOPE_BYTES - capacity.bytes - bytes ||
        (found == groups.end() && capacity.groups + groups.size() >= MAX_ENTITY_SCOPE_GROUPS)) {
      overflow = true;
      classify(number, ImportDisposition::LIMIT, ImportLimitReason::SCOPE_SETS);
      continue;
    }
    bytes += line.text.size();
    if (found == groups.end()) {
      groups.push_back({std::move(candidate->scope), candidate->scopeKey, {}, {}});
      found = std::prev(groups.end());
    }
    candidate->group = static_cast<std::size_t>(found - groups.begin());
    candidates.push_back(std::move(*candidate));
  }
  capacity.groups += groups.size();
  capacity.lines += candidates.size();
  capacity.bytes += bytes;
  capacity.exhausted = capacity.exhausted || overflow;
  if (overflow) {
    for (const auto &candidate : candidates)
      classify(candidate.rule.line, ImportDisposition::LIMIT, ImportLimitReason::SCOPE_SETS);
    uncertainEntityFirstPartyExceptions |= hasException | unsupportedException;
    return;
  }

  // Controls are resolved after old admission, but before compiling or indexing new rules.
  for (const auto &candidate : candidates) {
    if (!candidate.badfilter)
      continue;
    auto reason = ImportLimitReason::NONE;
    if (!cancellations.contains(candidate.key)) {
      if (cancellations.size() >= MAX_BADFILTER_IDENTITIES)
        reason = ImportLimitReason::BADFILTER_KEYS;
      else if (candidate.key.size() > MAX_BADFILTER_KEY_BYTES - cancellationBytes)
        reason = ImportLimitReason::BADFILTER_KEY_BYTES;
      else {
        cancellationBytes += candidate.key.size();
        cancellations.emplace(candidate.key, candidate.rule.resources);
      }
    }
    classify(candidate.rule.line,
             reason == ImportLimitReason::NONE ? ImportDisposition::BADFILTER : ImportDisposition::LIMIT, reason);
    if (controlLimit == ImportLimitReason::NONE)
      controlLimit = reason;
  }
  for (auto &candidate : candidates) {
    if (candidate.badfilter)
      continue;
    candidate.cancelled = cancellations.contains(candidate.key);
    if (candidate.cancelled)
      classify(candidate.rule.line, ImportDisposition::CANCELLED);
    else if (controlLimit != ImportLimitReason::NONE) {
      classify(candidate.rule.line, ImportDisposition::LIMIT, controlLimit);
      if (candidate.rule.isException())
        unsupportedException |= candidate.rule.resources & relevantResources;
    }
  }
  uncertainEntityFirstPartyExceptions |= unsupportedException;
  if (controlLimit != ImportLimitReason::NONE)
    return;

  auto exceptionLimit = ImportLimitReason::NONE;
  for (const bool exceptionsFirst : {true, false}) {
    for (auto &candidate : candidates) {
      if (candidate.badfilter || candidate.cancelled || candidate.rule.isException() != exceptionsFirst)
        continue;
      if (!exceptionsFirst &&
          (candidate.rule.resources & (uncertainEntityFirstPartyExceptions | legacyExceptionMissing)) != 0) {
        classify(candidate.rule.line,
                 exceptionLimit == ImportLimitReason::NONE ? ImportDisposition::UNSUPPORTED : ImportDisposition::LIMIT,
                 exceptionLimit);
        continue;
      }
      if (unanchored) {
        auto &group = groups[candidate.group];
        group.scope.lines.push_back(candidate.rule.line);
        candidate.rule.line = static_cast<std::uint32_t>(group.scope.lines.size());
        if (candidate.frameGlob)
          group.matcher.lateLiteralRules.push_back(std::move(candidate.rule));
        else
          group.fragments.push_back(std::move(candidate.rule));
        classify(group.scope.lines.back(), ImportDisposition::IMPORTED);
        continue;
      }
      auto compiled = regex::Program::compile(candidate.rule.pattern, candidate.matchCase);
      auto reason = ImportLimitReason::NONE;
      if (!compiled) {
        if (compiled.error() == regex::CompileError::LIMIT)
          reason = ImportLimitReason::REGEX_COMPILE;
      } else if (regexCount >= MAX_REGEX_RULES)
        reason = ImportLimitReason::REGEX_COUNT;
      else if (compiled->stateCount() > MAX_REGEX_STATES - regexStates)
        reason = ImportLimitReason::REGEX_STATES;
      else if (compiled->storageBytes() > MAX_REGEX_BYTES - regexBytes)
        reason = ImportLimitReason::REGEX_STORAGE;
      if (!compiled || reason != ImportLimitReason::NONE) {
        classify(candidate.rule.line,
                 reason == ImportLimitReason::NONE ? ImportDisposition::UNSUPPORTED : ImportDisposition::LIMIT, reason);
        if (exceptionsFirst) {
          uncertainEntityFirstPartyExceptions |= candidate.rule.resources & relevantResources;
          if (exceptionLimit == ImportLimitReason::NONE)
            exceptionLimit = reason;
        }
        continue;
      }
      auto &group = groups[candidate.group];
      group.scope.lines.push_back(candidate.rule.line);
      candidate.rule.line = static_cast<std::uint32_t>(group.scope.lines.size());
      ++regexCount;
      regexStates += compiled->stateCount();
      regexBytes += compiled->storageBytes();
      group.matcher.regexRules.push_back({std::move(candidate.rule), std::move(*compiled)});
      classify(group.scope.lines.back(), ImportDisposition::IMPORTED);
    }
  }
  for (auto &group : groups) {
    if (group.matcher.regexRules.empty() && group.matcher.lateLiteralRules.empty() && group.fragments.empty())
      continue;
    group.matcher.buildFragments(group.fragments);
    entityScopes.push_back(std::move(group.scope));
    entityMatchers.push_back(std::move(group.matcher));
  }
}

void Ruleset::ScopeIndex::add(const std::optional<HostScope> &scope,
                             std::size_t index) {
  const auto word = index / SCOPE_WORD_BITS;
  const auto bit = std::uint64_t{1} << (index % SCOPE_WORD_BITS);

  if (!scope) {
    unrestricted[word] |= bit;
    defaultsForKnownHost[word] |= bit;

    return;
  }

  if (scope->positive.empty()) {
    defaultsForKnownHost[word] |= bit;
  }

  for (const bool negative : {false, true}) {
    for (const auto &domain : negative ? scope->negative : scope->positive) {
      ScopeEntry entry{domain, {}, {}};

      (negative ? entry.negative : entry.positive)[word] = bit;
      domains.push_back(std::move(entry));
    }
  }
}

void Ruleset::ScopeIndex::finish() {
  std::ranges::sort(domains, {}, &ScopeEntry::domain);

  std::size_t written = 0;

  for (auto &entry : domains) {
    if (written != 0 && domains[written - 1].domain == entry.domain) {
      auto &previous = domains[written - 1];

      for (std::size_t word = 0; word < SCOPE_WORDS; ++word) {
        previous.positive[word] |= entry.positive[word];
        previous.negative[word] |= entry.negative[word];
      }
    } else {
      if (&entry != &domains[written]) {
        domains[written] = std::move(entry);
      }

      ++written;
    }
  }

  domains.resize(written);
}

Ruleset::ScopeMask
Ruleset::ScopeIndex::select(std::string_view host) const noexcept {
  if (domains.empty() || host.empty() || host.size() > MAX_HOST_BYTES) {
    return unrestricted;
  }
  // Runtime hosts use the browser's bare IPv6 spelling; brackets belong only to filter syntax and URLs.
  if (host.starts_with('[') || host.ends_with(']'))
    return unrestricted;

  std::array<char, 39> address;
  const bool ipv6 = canonicalIPv6(host, address);
  if (ipv6) {
    host = std::string_view(address.data(), address.size());
  } else {
    if (host.find_first_of(":[]") != host.npos)
      return unrestricted;
    host = withoutRootDot(host);
    if (!validHost(host))
      return unrestricted;
  }

  std::array<char, MAX_HOST_BYTES> canonical;
  std::ranges::transform(host, canonical.begin(), asciiLower);

  const std::string_view normalized(canonical.data(), host.size());
  auto suffix = normalized;
  auto included = defaultsForKnownHost;
  ScopeMask excluded{};

  while (true) {
    const auto entry =
      std::ranges::lower_bound(domains, suffix, {}, &ScopeEntry::domain);

    if (entry != domains.end() && entry->domain == suffix &&
        (suffix.size() == normalized.size() ||
         suffix.find_first_not_of("0123456789.") != suffix.npos)) {
      for (std::size_t word = 0; word < SCOPE_WORDS; ++word) {
        included[word] |= entry->positive[word];
        excluded[word] |= entry->negative[word];
      }
    }

    const auto dot = suffix.find('.');

    if (dot == suffix.npos) {
      break;
    }

    suffix.remove_prefix(dot + 1);
  }

  for (std::size_t word = 0; word < SCOPE_WORDS; ++word) {
    included[word] &= ~excluded[word];
  }

  return included;
}

ImportLimitReason Ruleset::KeyedNetworkBudget::limit(
  std::string_view host, bool exact, std::size_t cost) const noexcept {
  if (stored.patterns >= storageLimit.patterns) {
    return ImportLimitReason::KEYED_NETWORK_COUNT;
  }
  if (cost > storageLimit.states - stored.states) {
    return ImportLimitReason::KEYED_NETWORK_STATES;
  }

  Charge selected;
  for (const auto &[name, entry] : hosts) {
    if (matchesHost(host, name, entry.exact)) {
      selected.include(entry.local);
    }
    if (name != host && matchesHost(name, host, exact) &&
        !entry.selected.fitsRequest(cost)) {
      return ImportLimitReason::KEYED_REQUEST_WORK;
    }
  }

  // A destination can select all matching scopes. Charge them together.
  return selected.fitsRequest(cost) ? ImportLimitReason::NONE
                                    : ImportLimitReason::KEYED_REQUEST_WORK;
}

void Ruleset::KeyedNetworkBudget::add(std::string_view host, bool exact,
                                     std::size_t cost) {
  auto [entry, inserted] = hosts.try_emplace(std::string(host), Entry{{}, {}, exact});
  if (inserted) {
    for (const auto &[name, ancestor] : hosts) {
      if (matchesHost(host, name, ancestor.exact)) {
        entry->second.selected.include(ancestor.local);
      }
    }
  }

  const Charge charge{1, cost};
  entry->second.local.include(charge);
  stored.include(charge);
  for (auto &[name, descendant] : hosts) {
    if (matchesHost(name, host, exact)) {
      descendant.selected.include(charge);
    }
  }
}

bool Ruleset::isFixedHostRule(const Rule &rule) noexcept {
  if (!rule.isNetwork() || rule.domainBytes == 0 || rule.pattern.contains('*')) {
    return false;
  }

  const auto caret = rule.pattern.find('^');

  return caret == rule.pattern.npos || caret + 1 == rule.pattern.size();
}

std::string_view Ruleset::fixedHostKey(const Rule &rule) noexcept {
  return std::string_view(rule.pattern).substr(0, rule.domainBytes);
}

void Ruleset::sortNetworkRules() {
  const auto byHostKey = [](const Rule &left, const Rule &right) {
    const auto leftHost = fixedHostKey(left);
    const auto rightHost = fixedHostKey(right);

    return leftHost != rightHost ? leftHost < rightHost
                                 : left.pattern < right.pattern;
  };
  std::ranges::sort(fixedHostRules, byHostKey);
  std::ranges::sort(hostPrefixRules, byHostKey);
  std::ranges::sort(networkPatterns, {}, [](const NetworkPattern &compiled) {
    return std::pair{fixedHostKey(compiled.rule), compiled.rule.line};
  });
  const auto sourceLine = [](const auto &compiled) {
    return compiled.rule.line;
  };
  std::ranges::sort(labelNetworkPatterns, {}, sourceLine);
  std::ranges::sort(extraLabelNetworkPatterns, {}, [](const NetworkPattern &compiled) {
    return std::pair{std::string_view(compiled.rule.pattern).substr(0, compiled.rule.domainBytes), compiled.rule.line};
  });
  std::ranges::sort(prefixLabelNetworkPatterns, {}, [](const NetworkPattern &compiled) {
    return std::pair{std::string_view(compiled.rule.pattern).substr(0, compiled.rule.domainBytes), compiled.rule.line};
  });
  std::ranges::sort(indexedWildcards, {}, sourceLine);
  std::ranges::sort(popupIndexedWildcards, {}, sourceLine);
  std::ranges::sort(regexRules, {}, sourceLine);
}

Ruleset::NetworkPattern Ruleset::compileNetworkPattern(Rule rule) {
  std::size_t written = 0;

  for (const char character : rule.pattern) {
    if (character == '*' && written != 0 && rule.pattern[written - 1] == '*') {
      continue;
    }

    rule.pattern[written++] = character;
  }

  rule.pattern.resize(written);

  NetworkPattern compiled{std::move(rule), {}};

  compiled.words.resize((compiled.rule.pattern.size() + 1 + NETWORK_WORD_BITS - 1) / NETWORK_WORD_BITS);

  const auto literal = requiredNetworkLiteral(compiled.rule.pattern, compiled.rule.domainBytes);
  compiled.literalBegin = static_cast<std::uint16_t>(literal.data() - compiled.rule.pattern.data());
  compiled.literalLength = static_cast<std::uint16_t>(literal.size());

  for (std::size_t index = 0; index < compiled.rule.pattern.size(); ++index) {
    auto &word = compiled.words[index / NETWORK_WORD_BITS];
    const auto bit = std::uint64_t{1} << (index % NETWORK_WORD_BITS);
    const auto character = compiled.rule.pattern[index];

    if (character == '*') {
      word.stars |= bit;
    } else if (character == '^') {
      word.separators |= bit;
    } else {
      word.literals[static_cast<unsigned char>(character)] |= bit;
    }
  }

  return compiled;
}

void Ruleset::addNetworkPattern(Rule rule, bool useLiteralIndex, Ruleset &indexOwner, bool popupIndex, bool lateIndex,
                                bool finalIndex) {
  auto compiled = compileNetworkPattern(std::move(rule));
  compiled.checkLiteralOrder = finalIndex;
  if (useLiteralIndex) {
    const auto literal = std::string_view(compiled.rule.pattern).substr(compiled.literalBegin, compiled.literalLength);
    std::uint64_t prefix = 0;
    for (const auto byte : literal.substr(0, WILDCARD_KEY_BYTES)) {
      prefix = appendWildcardKeyByte(prefix, byte);
    }
    auto &keys = popupIndex ? indexOwner.popupWildcardLiteralKeys : indexOwner.wildcardLiteralKeys;
    auto &endBytes = popupIndex ? indexOwner.popupWildcardKeyEndBytes : indexOwner.wildcardKeyEndBytes;
    // The shared ordinary key vector already includes entries from the late index range.
    const auto index = popupIndex  ? MAX_SCHEME_WILDCARD_PATTERNS + MAX_INDEXED_OVERFLOW_PATTERNS + keys.size()
                       : lateIndex ? MAX_SCHEME_WILDCARD_PATTERNS + MAX_INDEXED_OVERFLOW_PATTERNS +
                                       MAX_POPUP_INDEXED_OVERFLOW_PATTERNS + indexOwner.lateWildcardKeyCount++
                                   : keys.size() - indexOwner.lateWildcardKeyCount;
    compiled.wildcardIndex = static_cast<std::uint16_t>(index);
    keys.push_back({prefix, compiled.wildcardIndex});
    endBytes.set(static_cast<unsigned char>(literal[WILDCARD_KEY_BYTES - 1]));
    (popupIndex ? popupIndexedWildcards : indexedWildcards).push_back(std::move(compiled));
    return;
  }

  auto &patterns = compiled.rule.isHostLabel() ? labelNetworkPatterns
                                               : networkPatterns;
  patterns.push_back(std::move(compiled));
}

Ruleset::UrlAuthority Ruleset::urlAuthority(std::string_view url, Request request) noexcept {
  if (request.host.empty() || url.size() < request.scheme.size() + 3)
    return {};
  const auto begin = request.scheme.size() + 3;
  const auto delimiter = url.find_first_of("/?", begin);
  const auto end = delimiter == url.npos ? url.size() : delimiter;
  const auto authority = url.substr(begin, end - begin);
  const auto userinfo = authority.rfind('@');
  const auto hostBegin =
    begin + (userinfo == authority.npos ? 0 : userinfo + 1);
  if (hostBegin < end && url[hostBegin] == '[') {
    const auto close = url.find(']', hostBegin + 1);
    if (close == url.npos || close >= end)
      return {};
    const auto hostEnd = close + 1;
    std::array<char, 39> urlAddress, requestAddress;
    if (!canonicalIPv6(url.substr(hostBegin, hostEnd - hostBegin), urlAddress) ||
        !canonicalIPv6(request.host, requestAddress) || urlAddress != requestAddress)
      return {};
    if (hostEnd != end && (url[hostEnd] != ':' || hostEnd + 1 == end ||
                           !std::ranges::all_of(url.substr(hostEnd + 1, end - hostEnd - 1), digit)))
      return {};
    return {hostBegin, hostEnd};
  }
  const auto colon = url.find(':', hostBegin);
  const auto hostEnd = colon == url.npos || colon >= end ? end : colon;
  const auto host = url.substr(hostBegin, hostEnd - hostBegin);

  if (!validTargetHost(withoutRootDot(host)) || !std::ranges::equal(host, request.host, {}, asciiLower, asciiLower)) {
    return {};
  }

  if (hostEnd != end &&
      (hostEnd + 1 == end ||
       !std::ranges::all_of(url.substr(hostEnd + 1, end - hostEnd - 1),
                            digit))) {
    return {};
  }

  return {hostBegin, hostEnd};
}

Match Ruleset::matchFixedHostRules(std::string_view url, Request request,
                                   Party party) const noexcept {
  if (fixedHostRules.empty() && hostPrefixRules.empty()) {
    return {};
  }

  const auto authority = urlAuthority(url, request);

  if (authority.hostEnd == 0) {
    return {};
  }

  // Use the real folded URL hostname, preserving root-dot and explicit-port
  // behavior of the general network matcher. Userinfo is outside this view.
  const auto host =
    url.substr(authority.hostBegin, authority.hostEnd - authority.hostBegin);
  const auto tail = url.substr(authority.hostEnd);
  auto suffix = host;
  Match result;

  while (!suffix.empty()) {
    const auto first =
      std::ranges::lower_bound(fixedHostRules, suffix, {}, fixedHostKey);

    for (auto rule = first;
         rule != fixedHostRules.end() && fixedHostKey(*rule) == suffix;
         ++rule) {
      if ((rule->exactHost && suffix.size() != host.size()) ||
          !rule->appliesTo(request.resource) || !rule->appliesToParty(party)) {
        continue;
      }

      auto literal = std::string_view(rule->pattern).substr(rule->domainBytes);
      const bool separator = literal.ends_with('^');

      if (separator) {
        literal.remove_suffix(1);
      }

      if (!tail.starts_with(literal)) {
        continue;
      }

      auto remaining = tail.substr(literal.size());

      if (separator && !remaining.empty()) {
        if (!networkSeparator(remaining.front())) {
          continue;
        }

        remaining.remove_prefix(1);
      }

      if (rule->endAnchor && !remaining.empty()) {
        continue;
      }

      result = combineMatch(result, rule->asMatch());
    }

    const auto dot = suffix.find('.');

    if (dot == suffix.npos) {
      break;
    }

    if (!hostPrefixRules.empty()) {
      const auto label = suffix.substr(0, dot);
      const auto firstPrefix =
        std::ranges::lower_bound(hostPrefixRules, label, {}, fixedHostKey);

      for (auto rule = firstPrefix;
           rule != hostPrefixRules.end() && fixedHostKey(*rule) == label;
           ++rule) {
        if (suffix.starts_with(rule->pattern) &&
            rule->appliesTo(request.resource) && rule->appliesToParty(party)) {
          result = combineMatch(result, rule->asMatch());
        }
      }
    }

    suffix.remove_prefix(dot + 1);
  }

  return result;
}

bool Ruleset::matchesNetwork(const NetworkPattern &compiled,
                             std::string_view url,
                             UrlAuthority authority) noexcept {
  const auto &rule = compiled.rule;
  std::size_t start = 0;
  const bool anchored = rule.startAnchor || rule.domainBytes != 0;

  std::string_view label;
  if (rule.isHostLabel()) {
    if (authority.hostEnd == 0) {
      return false;
    }

    const auto boundary = rule.pattern[rule.domainBytes];
    label = std::string_view(rule.pattern).substr(0, rule.domainBytes + (boundary == '.'));
    const auto host = url.substr(authority.hostBegin, authority.hostEnd - authority.hostBegin);
    auto first = host.find(label);
    while (first != host.npos && first != 0 && host[first - 1] != '.') {
      first = host.find(label, first + 1);
    }
    if (first == host.npos) {
      return false;
    }

    start = authority.hostBegin + first;
  } else if (rule.domainBytes != 0) {
    if (authority.hostEnd == 0 ||
        authority.hostEnd - authority.hostBegin < rule.domainBytes) {
      return false;
    }

    start = authority.hostEnd - rule.domainBytes;

    if ((start != authority.hostBegin &&
         (rule.exactHost || url[start - 1] != '.')) ||
        url.substr(start, rule.domainBytes) !=
          std::string_view(rule.pattern).substr(0, rule.domainBytes)) {
      return false;
    }
  }

  std::array<std::uint64_t, NETWORK_WORDS> states{};
  const auto words = compiled.words.size();
  const auto acceptWord = rule.pattern.size() / NETWORK_WORD_BITS;
  const auto acceptBit = std::uint64_t{1}
                         << (rule.pattern.size() % NETWORK_WORD_BITS);

  states[0] = 1;

  for (std::size_t position = start; position < url.size(); ++position) {
    if (!anchored ||
        (!label.empty() && position > start && position < authority.hostEnd &&
         url[position - 1] == '.' &&
         url.substr(position, authority.hostEnd - position).starts_with(label))) {
      states[0] |= 1;
    }

    // Consecutive stars were collapsed while compiling. One epsilon shift
    // therefore reaches every state accessible without consuming this byte.
    std::uint64_t carry = 0;

    for (std::size_t index = 0; index < words; ++index) {
      const auto stars = states[index] & compiled.words[index].stars;

      states[index] |= (stars << 1) | carry;
      carry = stars >> (NETWORK_WORD_BITS - 1);
    }

    if (!rule.endAnchor && (states[acceptWord] & acceptBit) != 0) {
      return true;
    }

    const auto symbol = static_cast<unsigned char>(url[position]);
    const bool separator = networkSeparator(static_cast<char>(symbol));

    carry = 0;

    for (std::size_t index = 0; index < words; ++index) {
      const auto &word = compiled.words[index];
      const auto matches = states[index] & (word.literals[symbol] |
                                            (separator ? word.separators : 0));
      const auto next = (matches << 1) | carry | (states[index] & word.stars);

      carry = matches >> (NETWORK_WORD_BITS - 1);
      states[index] = next;
    }
  }

  // At EOF both '*' and '^' have an epsilon transition. Iterate to a fixed
  // point so alternating stars/separators and word boundaries remain exact.
  bool changed = true;

  while (changed) {
    std::uint64_t carry = 0;

    changed = false;

    for (std::size_t index = 0; index < words; ++index) {
      const auto optional = states[index] & (compiled.words[index].stars |
                                             compiled.words[index].separators);
      const auto next = states[index] | (optional << 1) | carry;

      carry = optional >> (NETWORK_WORD_BITS - 1);
      changed = changed || next != states[index];
      states[index] = next;
    }
  }

  return (states[acceptWord] & acceptBit) != 0;
}

Ruleset::WildcardCandidates Ruleset::selectIndexedWildcards(std::string_view url, Resource resource) const noexcept {
  WildcardCandidates selected;
  if (url.size() < WILDCARD_KEY_BYTES) {
    return selected;
  }

  const auto scan = [&](const auto &keys, const auto &endBytes) {
    if (keys.empty())
      return;
    auto prefix = std::uint64_t{0};
    for (const auto byte : url.substr(0, WILDCARD_KEY_BYTES - 1)) {
      prefix = appendWildcardKeyByte(prefix, byte);
    }
    auto lastLookup = WILDCARD_KEY_MASK + 1;
    auto remaining = keys.size();
    const auto end = keys.end();
    // Share one full URL scan across all scopes and expand each matched key only once.
    for (const auto byte : url.substr(WILDCARD_KEY_BYTES - 1)) {
      prefix = appendWildcardKeyByte(prefix, byte);
      if (!endBytes[static_cast<unsigned char>(byte)] || prefix == lastLookup) {
        continue;
      }
      lastLookup = prefix;
      auto key = std::ranges::lower_bound(keys, prefix, {}, &WildcardLiteralKey::prefix);
      if (key == end || key->prefix != prefix || selected.test(key->index)) {
        continue;
      }
      do {
        selected.set(key->index);
        --remaining;
        ++key;
      } while (key != end && key->prefix == prefix);
      if (remaining == 0) {
        break;
      }
    }
  };
  scan(wildcardLiteralKeys, wildcardKeyEndBytes);
  if (resource == Resource::POPUP)
    scan(popupWildcardLiteralKeys, popupWildcardKeyEndBytes);
  return selected;
}

Match Ruleset::matchNetwork(std::string_view url, Request request, Party party,
                            const WildcardCandidates &wildcardCandidates) const noexcept {
  if (networkPatterns.empty() && labelNetworkPatterns.empty() && extraLabelNetworkPatterns.empty() &&
      prefixLabelNetworkPatterns.empty() && indexedWildcards.empty() &&
      (request.resource != Resource::POPUP || popupIndexedWildcards.empty())) {
    return {};
  }

  const auto authority = urlAuthority(url, request);
  const auto matchRange = [&](std::span<const NetworkPattern> candidates, bool indexed = false) {
    Match result;

    for (const auto &compiled : candidates) {
      const auto &rule = compiled.rule;

      if ((indexed && !wildcardCandidates.test(compiled.wildcardIndex)) ||
          (result.decision == Decision::EXCEPTION && rule.action != RuleAction::IMPORTANT_BLOCK) ||
          !rule.appliesTo(request.resource) || !rule.appliesToParty(party)) {
        continue;
      }

      const auto literal = std::string_view(rule.pattern).substr(
        compiled.literalBegin, compiled.literalLength);
      // When the required run reaches the right anchor, it must end at URL EOF.
      const bool anchoredSuffix =
        rule.endAnchor &&
        static_cast<std::size_t>(compiled.literalBegin) + literal.size() ==
          rule.pattern.size();
      const bool hasLiteral =
        anchoredSuffix ? url.ends_with(literal) : url.contains(literal);

      if (!hasLiteral || (compiled.checkLiteralOrder && !containsOrderedNetworkLiterals(rule.pattern, url)) ||
          !matchesNetwork(compiled, url, authority)) {
        continue;
      }

      result = combineMatch(result, rule.asMatch());

      // Each hostname range is ordered by physical source line.
      if (result.important) {
        break;
      }
    }

    return result;
  };
  auto result = combineMatch(matchRange(labelNetworkPatterns), matchRange(indexedWildcards, true));
  if (!extraLabelNetworkPatterns.empty() && authority.hostEnd != 0) {
    const auto key = [](const NetworkPattern &compiled) {
      return std::string_view(compiled.rule.pattern).substr(0, compiled.rule.domainBytes);
    };
    auto host = url.substr(authority.hostBegin, authority.hostEnd - authority.hostBegin);
    std::bitset<MAX_EXTRA_LABEL_NETWORK_PATTERNS> visited;
    for (auto dot = host.find('.'); dot != host.npos; dot = host.find('.')) {
      const auto label = host.substr(0, dot);
      host.remove_prefix(dot + 1);
      const auto range = std::ranges::equal_range(extraLabelNetworkPatterns, label, {}, key);
      if (!range.empty()) {
        const auto index = static_cast<std::size_t>(range.begin() - extraLabelNetworkPatterns.begin());
        if (!visited.test(index)) {
          visited.set(index);
          result = combineMatch(result, matchRange({range.begin(), range.end()}));
        }
      }
    }
  }
  if (!prefixLabelNetworkPatterns.empty() && authority.hostEnd != 0) {
    auto host = url.substr(authority.hostBegin, authority.hostEnd - authority.hostBegin);
    std::bitset<MAX_EXTRA_LABEL_NETWORK_PATTERNS> visited;
    while (!host.empty()) {
      const auto dot = host.find('.');
      const auto label = host.substr(0, dot);
      if (label.empty())
        break;
      const auto firstByte = [](const NetworkPattern &compiled) {
        return compiled.rule.pattern.front();
      };
      const auto range = std::ranges::equal_range(prefixLabelNetworkPatterns, label.front(), {}, firstByte);
      for (auto item = range.begin(); item != range.end(); ++item) {
        const auto index = static_cast<std::size_t>(item - prefixLabelNetworkPatterns.begin());
        const auto &compiled = *item;
        const auto prefix = std::string_view(compiled.rule.pattern).substr(0, compiled.rule.domainBytes);
        if (!visited.test(index) && label.starts_with(prefix)) {
          visited.set(index);
          result = combineMatch(result, matchRange({&compiled, 1}));
        }
      }
      if (dot == host.npos)
        break;
      host.remove_prefix(dot + 1);
    }
  }
  if (request.resource == Resource::POPUP) {
    result = combineMatch(result, matchRange(popupIndexedWildcards, true));
  }
  if (networkPatterns.empty()) {
    return result;
  }

  const std::span<const NetworkPattern> patterns(networkPatterns);
  const auto firstHostname = std::ranges::partition_point(
    patterns, [](const NetworkPattern &compiled) {
      return compiled.rule.domainBytes == 0;
    });
  result = combineMatch(result, matchRange({patterns.begin(), firstHostname}));

  if (firstHostname == patterns.end() || authority.hostEnd == 0) {
    return result;
  }

  auto suffix = url.substr(authority.hostBegin, authority.hostEnd - authority.hostBegin);
  while (!suffix.empty()) {
    const auto candidates = std::ranges::equal_range(
      firstHostname, patterns.end(), suffix, {},
      [](const NetworkPattern &compiled) { return fixedHostKey(compiled.rule); });
    result = combineMatch(result, matchRange({candidates.begin(), candidates.end()}));
    const auto dot = suffix.find('.');

    if (dot == suffix.npos) {
      break;
    }

    suffix.remove_prefix(dot + 1);
  }

  return result;
}

std::uint32_t Ruleset::FragmentIndex::transition(std::uint32_t node,
                                                 char symbol) const noexcept {
  const auto &state = nodes[node];
  const auto first = edges.begin() + state.firstEdge;
  const auto last = first + state.edgeCount;
  const auto edge = std::lower_bound(
    first, last, symbol, [](const FragmentEdge &candidate, char value) {
      return candidate.symbol < value;
    });

  return edge != last && edge->symbol == symbol
           ? edge->target
           : std::numeric_limits<std::uint32_t>::max();
}

void Ruleset::FragmentIndex::build(const std::vector<Rule> &fragments,
                                   bool firstParty) {
  if (fragments.empty()) {
    return;
  }

  constexpr auto NO_EDGE = std::numeric_limits<std::uint32_t>::max();

  struct BuildEdge {
    std::uint32_t target;
    std::uint32_t next;
    char symbol;
  };

  static_assert(sizeof(BuildEdge) <= 12);

  std::vector<BuildEdge> adjacency;
  std::size_t maximumNodes = 1;
  std::size_t explicitRuleCount = 0;

  for (const auto &rule : fragments) {
    if ((rule.party == PartyRestriction::FIRST) == firstParty) {
      maximumNodes += rule.pattern.size();
      explicitRuleCount += (rule.resources & EXPLICIT_RESOURCE_MASK) != 0;
    }
  }

  if (maximumNodes == 1) {
    return;
  }

  nodes.reserve(maximumNodes);
  adjacency.reserve(maximumNodes - 1);
  nodes.emplace_back();

  if (explicitRuleCount != 0) {
    explicitOutputs.reserve(maximumNodes);
    explicitSummaries.reserve(explicitRuleCount);
    explicitOutputs.push_back(NO_EXPLICIT_OUTPUT);
  }

  for (const auto &rule : fragments) {
    if ((rule.party == PartyRestriction::FIRST) != firstParty) {
      continue;
    }

    std::uint32_t node = 0;

    for (const char symbol : rule.pattern) {
      auto edge = nodes[node].firstEdge;

      while (edge != NO_EDGE && adjacency[edge].symbol != symbol) {
        edge = adjacency[edge].next;
      }

      if (edge == NO_EDGE) {
        const auto child = static_cast<std::uint32_t>(nodes.size());

        nodes.emplace_back();

        if (explicitRuleCount != 0) {
          explicitOutputs.push_back(NO_EXPLICIT_OUTPUT);
        }

        adjacency.push_back({child, nodes[node].firstEdge, symbol});
        nodes[node].firstEdge =
          static_cast<std::uint32_t>(adjacency.size() - 1);
        node = child;
      } else {
        node = adjacency[edge].target;
      }
    }

    const auto summaryLine = rule.action == RuleAction::BLOCK
                               ? rule.line | ORDINARY_BLOCK_BIT : rule.line;

    for (const auto resource : ALL_HTTP_RESOURCES) {
      if (!rule.appliesTo(resource)) {
        continue;
      }

      auto &line = nodes[node].lines[fragmentSlot(
        rule.isException(), resource, rule.party == PartyRestriction::THIRD)];

      line = earlierLine(line, summaryLine);
    }

    if ((rule.resources & EXPLICIT_RESOURCE_MASK) != 0) {
      auto &output = explicitOutputs[node];

      if (output == NO_EXPLICIT_OUTPUT) {
        output = static_cast<std::uint32_t>(explicitSummaries.size());
        explicitSummaries.push_back({});
      }

      for (std::size_t kind = 0; kind < EXPLICIT_RESOURCES.size(); ++kind) {
        if (!rule.appliesTo(EXPLICIT_RESOURCES[kind])) {
          continue;
        }

        const auto slot = kind * 4 + (rule.isException() ? 2u : 0u) +
                          (rule.party == PartyRestriction::THIRD ? 1u : 0u);
        auto &line = explicitSummaries[output][slot];

        line = earlierLine(line, summaryLine);
      }
    }
  }

  // Flatten the temporary linked adjacency into sorted contiguous transitions.
  // No node owns a vector. The accepted-pattern budget bounds states and edges.
  edges.reserve(adjacency.size());

  for (auto &node : nodes) {
    auto edge = node.firstEdge;
    const auto offset = static_cast<std::uint32_t>(edges.size());

    while (edge != NO_EDGE) {
      edges.push_back({adjacency[edge].target, adjacency[edge].symbol});
      edge = adjacency[edge].next;
    }

    node.firstEdge = offset;
    node.edgeCount = static_cast<std::uint32_t>(edges.size()) - offset;
    std::sort(edges.begin() + offset, edges.end(),
              [](const FragmentEdge &left, const FragmentEdge &right) {
                return left.symbol < right.symbol;
              });
  }

  std::vector<std::uint32_t> queue;

  queue.reserve(nodes.size());

  const auto &root = nodes.front();

  for (std::uint32_t index = 0; index < root.edgeCount; ++index) {
    queue.push_back(edges[root.firstEdge + index].target);
  }

  for (std::size_t pending = 0; pending < queue.size(); ++pending) {
    const auto parent = queue[pending];
    const auto &node = nodes[parent];

    for (std::uint32_t index = 0; index < node.edgeCount; ++index) {
      const auto edge = edges[node.firstEdge + index];
      auto fallback = node.failure;
      auto next = transition(fallback, edge.symbol);

      while (fallback != 0 && next == NO_EDGE) {
        fallback = nodes[fallback].failure;
        next = transition(fallback, edge.symbol);
      }

      const auto failure = next == NO_EDGE ? 0 : next;
      auto &child = nodes[edge.target];

      child.failure = failure;

      // Propagate fixed-size winning-line summaries instead of lists of
      // suffix outputs, preventing quadratic storage for overlapping patterns.
      for (std::size_t slot = 0; slot < child.lines.size(); ++slot) {
        child.lines[slot] =
          earlierLine(child.lines[slot], nodes[failure].lines[slot]);
      }

      if (explicitRuleCount != 0) {
        auto &output = explicitOutputs[edge.target];
        const auto inherited = explicitOutputs[failure];

        // A terminal owns one record. Other nodes share already-finalized
        // failure summaries, without dense per-state non-HTTP line arrays.
        if (output == NO_EXPLICIT_OUTPUT) {
          output = inherited;
        } else if (inherited != NO_EXPLICIT_OUTPUT) {
          for (std::size_t slot = 0; slot < explicitSummaries[output].size();
               ++slot) {
            explicitSummaries[output][slot] =
              earlierLine(explicitSummaries[output][slot],
                          explicitSummaries[inherited][slot]);
          }
        }
      }

      queue.push_back(edge.target);
    }
  }
}

Match Ruleset::FragmentIndex::match(std::string_view url, Resource resource,
                                    Party party) const noexcept {
  const auto explicitKind =
    static_cast<std::size_t>(std::ranges::find(EXPLICIT_RESOURCES, resource) -
                             EXPLICIT_RESOURCES.begin());
  const bool explicitContext = explicitKind < EXPLICIT_RESOURCES.size();

  if (nodes.empty() || (explicitContext && explicitOutputs.empty())) {
    return {};
  }

  constexpr auto NO_EDGE = std::numeric_limits<std::uint32_t>::max();

  std::uint32_t node = 0;
  std::uint32_t block = 0;
  std::uint32_t exception = 0;
  const auto blockSlot =
    explicitContext ? explicitKind * 4 : fragmentSlot(false, resource, false);
  const auto exceptionSlot =
    explicitContext ? blockSlot + 2 : fragmentSlot(true, resource, false);

  for (const char symbol : url) {
    auto next = transition(node, symbol);

    while (node != 0 && next == NO_EDGE) {
      node = nodes[node].failure;
      next = transition(node, symbol);
    }

    node = next == NO_EDGE ? 0 : next;

    const std::uint32_t *lines;

    if (explicitContext) {
      const auto output = explicitOutputs[node];

      if (output == NO_EXPLICIT_OUTPUT) {
        continue;
      }

      lines = explicitSummaries[output].data();
    } else {
      lines = nodes[node].lines.data();
    }

    block = earlierLine(block, lines[blockSlot]);
    exception = earlierLine(exception, lines[exceptionSlot]);

    if (party == Party::THIRD) {
      block = earlierLine(block, lines[blockSlot + 1]);
      exception = earlierLine(exception, lines[exceptionSlot + 1]);
    }
  }

  if (block != 0 && (block & ORDINARY_BLOCK_BIT) == 0) {
    return {Decision::BLOCK, block, true};
  }

  if (exception != 0) {
    return {Decision::EXCEPTION, exception};
  }

  return block != 0 ? Match{Decision::BLOCK, block & ~ORDINARY_BLOCK_BIT}
                    : Match{};
}

void Ruleset::buildFragments(const std::vector<Rule> &literalRules) {
  fragments.build(literalRules, false);
  firstPartyFragments.build(literalRules, true);
}

Match Ruleset::matchFragments(std::string_view url, Resource resource,
                              Party party) const noexcept {
  const auto ordinary = fragments.match(url, resource, party);

  // First-only rules use ordinary summary slots in their separate index.
  // Dispatch, rather than a larger per-node summary, enforces their context.
  return party == Party::FIRST
           ? combineMatch(ordinary,
                          firstPartyFragments.match(url, resource, party))
           : ordinary;
}

Match Ruleset::matchImported(std::string_view host, Resource resource,
                             Party party) const noexcept {
  if (hostRules.empty()) {
    return {};
  }

  // Canonicalize on the stack. Each DNS suffix performs one indexed lookup,
  // independent of unrelated domains in a large imported list.
  std::array<char, MAX_HOST_BYTES> canonical;

  std::ranges::transform(host, canonical.begin(), asciiLower);

  const std::string_view normalized(canonical.data(), host.size());
  auto suffix = normalized;
  Match result;

  while (true) {
    auto first =
      std::ranges::lower_bound(hostRules, suffix, {}, &Rule::pattern);

    for (auto rule = first; rule != hostRules.end() && rule->pattern == suffix;
         ++rule) {
      if ((rule->exactHost && suffix.size() != normalized.size()) ||
          !rule->appliesToParty(party) || !rule->appliesTo(resource)) {
        continue;
      }

      result = combineMatch(result, rule->asMatch());
    }

    const auto dot = suffix.find('.');

    if (dot == suffix.npos) {
      break;
    }

    suffix.remove_prefix(dot + 1);
  }

  return result;
}

Match Ruleset::matchRequest(Request request) const noexcept {
  // The legacy entry point recognizes only the original two resources.
  if ((request.resource != Resource::SCRIPT &&
       request.resource != Resource::IMAGE) ||
      !validRequest(request)) {
    return {};
  }

  return matchRequestImpl(request, Party::UNKNOWN);
}

Match Ruleset::matchRequestWithContext(Request request, std::string_view url,
                                       Party party) const noexcept {
  return matchRequestWithSite(request, url, party, {});
}

Match Ruleset::matchRequestWithSite(Request request, std::string_view url, Party party,
                                    std::string_view sourceHost) const noexcept {
  return matchRequestWithSiteAndEntity(request, url, party, sourceHost, {});
}

Match Ruleset::matchRequestWithSiteAndEntity(Request request, std::string_view url, Party party,
                                             std::string_view sourceHost,
                                             std::string_view sourceEntity) const noexcept {
  std::uint64_t budget = MAX_REGEX_OPERATIONS;
  auto result = matchSiteImpl(request, url, party, sourceHost, false, &budget);
  bool incomplete = result.decision == Decision::INDETERMINATE;
  const auto source = withoutRootDot(sourceHost);
  if (!validRequest(request) || sourceHost.size() > MAX_HOST_BYTES || !validHost(source)) {
    return result;
  }
  const bool entityKnown =
    !sourceEntity.empty() && sourceEntity.size() < source.size() && validHost(sourceEntity) &&
    sourceEntity.find_first_not_of("0123456789.") != sourceEntity.npos && source[sourceEntity.size()] == '.' &&
    std::ranges::equal(source.substr(0, sourceEntity.size()), sourceEntity, {}, asciiLower, asciiLower);
  for (std::size_t index = 0; index < entityScopes.size(); ++index) {
    const auto &scope = entityScopes[index];
    const bool veto = std::ranges::any_of(scope.hosts.negative, [&](const auto &host) {
      return matchesHost(source, host, false);
    });
    const bool hostname = std::ranges::any_of(scope.hosts.positive, [&](const auto &host) {
      return matchesHost(source, host, false);
    });
    const bool entity = entityKnown && std::ranges::any_of(scope.entities, [&](const auto &name) {
                          return matchesHost(sourceEntity, name, false);
                        });
    if (veto || (!hostname && !entity))
      continue;
    auto match = entityMatchers[index].matchSiteImpl(request, url, party, sourceHost, false, &budget);
    incomplete = incomplete || match.decision == Decision::INDETERMINATE;
    if (match.line > 0 && match.line <= scope.lines.size())
      match.line = scope.lines[match.line - 1];
    result = combineMatch(result, match);
  }

  const bool uncertainEntity =
    party == Party::FIRST && (uncertainEntityFirstPartyExceptions & resourceBit(request.resource)) != 0;

  if ((incomplete || uncertainEntity) && result.decision != Decision::EXCEPTION && !result.important &&
      result.decision != Decision::NO_MATCH) {
    return {Decision::INDETERMINATE, 0};
  }

  return result;
}

bool Ruleset::matchesDnsScope(const HostScope &scope, std::string_view source) noexcept {
  const auto matches = [&](const std::string &domain) {
    const bool exact = domain.find_first_not_of("0123456789.") == domain.npos;
    return matchesHost(source, domain, exact);
  };
  return (scope.positive.empty() || std::ranges::any_of(scope.positive, matches)) &&
         !std::ranges::any_of(scope.negative, matches);
}

Match Ruleset::matchOpaquePopup(std::string_view url, std::string_view sourceHost) const noexcept {
  const auto delimiter = url.find(':');
  if (delimiter == url.npos || delimiter + 1 == url.size() || url.size() > MAX_URL_BYTES) {
    return {};
  }
  const auto scheme = url.substr(0, delimiter);
  const bool dddata = std::ranges::equal(scheme, std::string_view("dddata"), {}, asciiLower, asciiLower);
  const bool permitsSpace = scheme == "javascript" || scheme == "data" || dddata;
  if (!permitsSpace && url != "about:blank" && scheme != "blob") {
    return {};
  }
  const auto minimumByte = permitsSpace ? 0x20u : 0x21u;
  if (std::ranges::any_of(url,
                          [minimumByte](char c) {
                            const auto byte = static_cast<unsigned char>(c);
                            return byte < minimumByte || byte > 0x7e || c == '#';
                          }) ||
      sourceHost.size() > MAX_HOST_BYTES || !validHost(withoutRootDot(sourceHost))) {
    return {};
  }
  if (dddata) {
    // The target has no hostname, while an eligible popup has a validated opener host.
    Match result;
    for (const auto &rule : dddataPopupRules) {
      const auto prefix = url.substr(0, rule.pattern.size());
      if (rule.appliesToParty(Party::THIRD) && std::ranges::equal(prefix, rule.pattern, {}, asciiLower)) {
        result = combineMatch(result, rule.asMatch());
      }
    }
    return result;
  }
  return matchSiteImpl({scheme, {}, {}, Resource::POPUP}, url, Party::UNKNOWN, sourceHost, true);
}

Match Ruleset::matchSiteImpl(Request request, std::string_view url, Party party, std::string_view sourceHost,
                             bool opaque, std::uint64_t *sharedRegexBudget) const noexcept {
  if (!opaque && !validRequest(request)) {
    return {};
  }

  // All selected indexes borrow one folded URL for the duration of this call.
  std::array<char, MAX_URL_BYTES> canonical;
  std::string_view normalized;

  if (!url.empty() && url.size() <= MAX_URL_BYTES && url.starts_with(request.scheme) &&
      (opaque ? url.substr(request.scheme.size()).starts_with(':')
              : url.substr(request.scheme.size()).starts_with("://"))) {
    const auto minimumByte = opaque && (request.scheme == "javascript" || request.scheme == "data") ? 0x20u : 0x21u;
    bool valid = true;

    for (std::size_t index = 0; index < url.size(); ++index) {
      const auto character = url[index];
      const auto byte = static_cast<unsigned char>(character);

      if (byte < minimumByte || byte > 0x7E || character == '#') {
        valid = false;

        break;
      }

      canonical[index] = asciiLower(character);
    }

    if (valid) {
      normalized = {canonical.data(), url.size()};
    }
  }

  const auto wildcardCandidates = selectIndexedWildcards(normalized, request.resource);
  auto result = matchContextImpl(request, normalized, party, wildcardCandidates);
  std::uint64_t localBudget = MAX_REGEX_OPERATIONS;
  auto &budget = sharedRegexBudget ? *sharedRegexBudget : localBudget;
  bool exhausted = false;
  const auto incompleteScopedLiteral = [&]() noexcept {
    if (normalized.empty() ||
        (!incompleteScopedLiteralExceptionOverflow && incompleteScopedLiteralExceptions.empty())) {
      return false;
    }

    const auto source = withoutRootDot(sourceHost);
    if (sourceHost.size() > MAX_HOST_BYTES || !validHost(source)) {
      return false;
    }

    return (incompleteScopedLiteralExceptionOverflow & resourceBit(request.resource)) != 0 ||
           std::ranges::any_of(incompleteScopedLiteralExceptions, [&](const auto &entry) {
             const auto &[rule, scope] = entry;
             return rule.appliesTo(request.resource) && matchesDnsScope(scope, source) &&
                    matchesScopedLiteral(normalized, rule.pattern);
           });
  };
  const auto incompleteDecision = [&]() noexcept {
    const bool uncertainDocumentBlock =
      uncertainDocumentRegexException && request.resource == Resource::DOCUMENT && result.decision == Decision::BLOCK;
    const bool uncertainFirstPartyNavigation =
      result.decision == Decision::BLOCK && !result.important && party == Party::FIRST && !normalized.empty() &&
      ((incompleteFirstPartyNavigationExceptionOverflow & resourceBit(request.resource)) != 0 ||
       std::ranges::any_of(incompleteFirstPartyNavigationExceptions, [&](const Rule &rule) {
         return rule.appliesTo(request.resource) && matchesScopedLiteral(normalized, rule.pattern);
       }));

    return !result.important && result.decision != Decision::EXCEPTION &&
           (exhausted || uncertainDocumentBlock ||
            (result.decision == Decision::BLOCK && (incompleteScopedLiteral() || uncertainFirstPartyNavigation)));
  };
  const auto matchRegex = [&](const Ruleset &ruleset) {
    for (const auto &item : ruleset.regexRules) {
      if (!item.rule.appliesTo(request.resource) ||
          !item.rule.appliesToParty(party)) {
        continue;
      }
      if (normalized.empty()) {
        exhausted = exhausted || item.rule.isException();
        continue;
      }
      const auto outcome = item.program.match(url, budget);
      if (outcome == regex::Result::INDETERMINATE) {
        exhausted = true;
        break;
      }
      if (outcome == regex::Result::MATCH) {
        result = combineMatch(result, item.rule.asMatch());
      }
    }
  };
  matchRegex(*this);

  if (opaque) {
    const auto source = withoutRootDot(sourceHost);
    for (const auto &entry : opaquePopupRules) {
      if (entry.rule.appliesToParty(party) && normalized.starts_with(entry.rule.pattern) &&
          matchesDnsScope(entry.source, source)) {
        result = combineMatch(result, entry.rule.asMatch());
      }
    }
    if (request.scheme == "javascript" || request.scheme == "data") {
      for (const auto &entry : opaqueGlobRules) {
        const auto &rule = entry.pattern.rule;
        const auto literal =
          std::string_view(rule.pattern).substr(entry.pattern.literalBegin, entry.pattern.literalLength);
        if (rule.appliesToParty(party) && normalized.contains(literal) && matchesDnsScope(entry.source, source) &&
            matchesNetwork(entry.pattern, normalized, {})) {
          result = combineMatch(result, rule.asMatch());
        }
      }
    }
  }

  if (!opaque && !lateScopedLabelRules.empty()) {
    const auto selected = lateScopedLabelIndex.select(sourceHost);
    auto pending = selected[0];
    while (pending != 0) {
      const auto index = std::countr_zero(pending);
      result = combineMatch(
        result, lateScopedLabelRules[index].matchContextImpl(request, normalized, party, wildcardCandidates));
      pending &= pending - 1;
    }
  }

  if (!opaque && !largeScopedExceptionRules.empty()) {
    const auto selected = largeScopedExceptionIndex.select(sourceHost);
    auto pending = selected[0];
    while (pending != 0) {
      const auto index = std::countr_zero(pending);
      result = combineMatch(
        result, largeScopedExceptionRules[index].matchContextImpl(request, normalized, party, wildcardCandidates));
      pending &= pending - 1;
    }
  }

  if (!opaque && !normalized.empty() && !lateNegativePathRules.empty()) {
    const auto selected = lateNegativePathIndex.select(sourceHost);
    auto pending = selected[0];
    while (pending != 0) {
      const auto index = std::countr_zero(pending);
      const auto &rule = lateNegativePathRules[index];
      if (rule.appliesTo(request.resource) && rule.appliesToParty(party) &&
          matchesScopedLiteral(normalized, rule.pattern))
        result = combineMatch(result, rule.asMatch());
      pending &= pending - 1;
    }
  }

  if (scopedRules.empty()) {
    return incompleteDecision() ? Match{Decision::INDETERMINATE, 0} : result;
  }

  auto selected = sourceIndex.select(sourceHost);

  if (!destinationIndex.domains.empty()) {
    const auto destinations = destinationIndex.select(request.host);

    for (std::size_t word = 0; word < selected.size(); ++word) {
      selected[word] &= destinations[word];
    }
  }

  if (strictScopes) {
    const auto source = withoutRootDot(sourceHost);
    const bool known = sourceHost.size() <= MAX_HOST_BYTES && validHost(source);
    const bool sameHost = known && std::ranges::equal(source, withoutRootDot(request.host), {}, asciiLower, asciiLower);

    for (std::size_t word = 0; word < selected.size(); ++word) {
      if (opaque || !sameHost) {
        selected[word] &= ~strictScopes->sameHost[word];
      }
      if (opaque || !known || sameHost) {
        selected[word] &= ~strictScopes->differentHost[word];
      }
    }
  }

  for (std::size_t word = 0; word < selected.size(); ++word) {
    auto pending = selected[word];

    while (pending != 0) {
      const auto bit = std::countr_zero(pending);
      const auto group = word * SCOPE_WORD_BITS + bit;

      const auto &methods = scopeMethods[group];
      const auto method = httpMethodBit(request.method);
      if (methods[0] && (!method || !((methods[1] & method) || (methods[2] && !(methods[2] & method))))) {
        pending &= pending - 1;
        continue;
      }

      result =
        combineMatch(result, scopedRules[group].matchContextImpl(request, normalized, party, wildcardCandidates));
      matchRegex(scopedRules[group]);
      pending &= pending - 1;
    }
  }

  if (incompleteDecision()) {
    return {Decision::INDETERMINATE, 0};
  }

  return result;
}

Match Ruleset::matchContextImpl(Request request, std::string_view url, Party party,
                                const WildcardCandidates &wildcardCandidates) const noexcept {
  if (singletonLiteral) {
    const auto &rule = *singletonLiteral;

    if (rule.appliesTo(request.resource) && rule.appliesToParty(party) && !url.empty() &&
        url.find(rule.pattern) != url.npos) {
      return rule.asMatch();
    }

    return {};
  }

  auto hostMatch = request.host.empty() ? Match{} : matchRequestImpl(request, party);
  for (const auto &rule : lateLiteralRules) {
    if (rule.host && rule.appliesTo(request.resource) && rule.appliesToParty(party) &&
        matchesHost(withoutRootDot(request.host), rule.pattern, false)) hostMatch = combineMatch(hostMatch, rule.asMatch());
  }

  if (url.empty()) {
    return hostMatch;
  }

  Match scopedWildcardMatch;
  for (const auto &rule : lateLiteralRules) {
    if (rule.host || !rule.appliesTo(request.resource) || !rule.appliesToParty(party)) continue;
    bool matched = false;
    if (rule.pattern.starts_with('^')) {
      const auto core = std::string_view(rule.pattern).substr(1, rule.pattern.size() - 2);
      auto position = url.find(core);
      while (position != url.npos) {
        const auto end = position + core.size();
        if (position != 0 && networkSeparator(url[position - 1]) &&
            (end == url.size() || networkSeparator(url[end]))) { matched = true; break; }
        position = url.find(core, position + 1);
      }
    } else if (rule.pattern.starts_with("://")) {
      matched = matchesScopedLiteral(url, rule.pattern);
    } else {
      const auto split = rule.pattern.find('*');
      const auto first = std::string_view(rule.pattern).substr(0, split);
      const auto second = std::string_view(rule.pattern).substr(split + 1);
      const auto position = url.find(first);
      matched = position != url.npos && url.find(second, position + first.size()) != url.npos;
    }
    if (matched) scopedWildcardMatch = combineMatch(scopedWildcardMatch, rule.asMatch());
  }
  if (request.resource == Resource::PING) {
    for (const auto &rule : pingWildcards) {
      if (rule.appliesToParty(party))
        scopedWildcardMatch = combineMatch(scopedWildcardMatch, rule.asMatch());
    }
  }
  for (const auto &rule : scopedTypedWildcards) {
    if (rule.appliesTo(request.resource) && rule.appliesToParty(party)) {
      scopedWildcardMatch = combineMatch(scopedWildcardMatch, rule.asMatch());
    }
  }

  Match directMatch;
  constexpr auto DIRECT_OFFSET = MAX_SCHEME_WILDCARD_PATTERNS + MAX_INDEXED_OVERFLOW_PATTERNS +
                                 MAX_POPUP_INDEXED_OVERFLOW_PATTERNS + MAX_LATE_INDEXED_OVERFLOW_PATTERNS +
                                 MAX_EXTRA_INDEXED_OVERFLOW_PATTERNS + MAX_FINAL_INDEXED_OVERFLOW_PATTERNS;
  for (std::size_t index = 0; index < directOverflowRules.size(); ++index) {
    const auto &rule = directOverflowRules[index];
    if (!wildcardCandidates.test(DIRECT_OFFSET + index) || !rule.appliesTo(request.resource) ||
        !rule.appliesToParty(party)) {
      continue;
    }
    auto core = std::string_view(rule.pattern);
    const bool leadingStar = core.starts_with('*');
    const bool trailingStar = core.ends_with('*');
    if (leadingStar)
      core.remove_prefix(1);
    if (trailingStar)
      core.remove_suffix(1);
    const bool start = rule.startAnchor && !leadingStar;
    const bool end = rule.endAnchor && !trailingStar;
    const bool matches = start && end ? url == core
                         : start      ? url.starts_with(core)
                         : end        ? url.ends_with(core)
                                      : url.contains(core);
    if (matches)
      directMatch = combineMatch(directMatch, rule.asMatch());
  }

  for (std::size_t index = 0; index < directSeparatorRules.size(); ++index) {
    const auto &rule = directSeparatorRules[index];
    if (!wildcardCandidates.test(DIRECT_OFFSET + MAX_DIRECT_OVERFLOW_PATTERNS + index) ||
        !rule.appliesTo(request.resource) || !rule.appliesToParty(party)) {
      continue;
    }
    auto core = std::string_view(rule.pattern);
    const bool leadingStar = core.starts_with('*');
    if (leadingStar)
      core.remove_prefix(1);
    core.remove_suffix(1);
    const bool start = rule.startAnchor && !leadingStar;
    auto position = start ? (url.starts_with(core) ? 0 : url.npos) : url.find(core);
    while (position != url.npos) {
      const auto end = position + core.size();
      const bool separator = end == url.size() || networkSeparator(url[end]);
      if (separator && (!rule.endAnchor || end == url.size() || end + 1 == url.size())) {
        directMatch = combineMatch(directMatch, rule.asMatch());
        break;
      }
      if (start)
        break;
      position = url.find(core, position + 1);
    }
  }

  constexpr auto PAIR_OFFSET = DIRECT_OFFSET + MAX_DIRECT_OVERFLOW_PATTERNS + MAX_DIRECT_SEPARATOR_PATTERNS;
  for (std::size_t index = 0; index < directPairRules.size(); ++index) {
    const auto &rule = directPairRules[index];
    if (!wildcardCandidates.test(PAIR_OFFSET + index) || !rule.appliesTo(request.resource) ||
        !rule.appliesToParty(party)) {
      continue;
    }
    auto pattern = std::string_view(rule.pattern);
    if (pattern.ends_with('*'))
      pattern.remove_suffix(1);
    const auto split = pattern.find('*');
    const auto first = pattern.substr(0, split);
    const auto second = pattern.substr(split + 1);
    const auto position = url.find(first);
    if (position != url.npos && url.find(second, position + first.size()) != url.npos)
      directMatch = combineMatch(directMatch, rule.asMatch());
  }

  return combineMatch(
    combineMatch(directMatch, combineMatch(hostMatch, matchFragments(url, request.resource, party))),
    combineMatch(scopedWildcardMatch, combineMatch(matchFixedHostRules(url, request, party),
                                                   matchNetwork(url, request, party, wildcardCandidates))));
}

Match Ruleset::matchRequestImpl(Request request, Party party) const noexcept {
  auto host = request.host;
  std::array<char, 39> address;
  if (canonicalIPv6(host, address))
    host = std::string_view(address.data(), address.size());
  else
    host = withoutRootDot(host);
  const auto path = request.path;

  auto blocked = matchImported(host, request.resource, party);

  if (blocked.decision == Decision::EXCEPTION) {
    return blocked;
  }

  for (const auto &rule : rules) {
    if (!rule.appliesTo(request.resource)) {
      continue;
    }

    const bool matches = rule.host
                           ? matchesHost(host, rule.pattern, rule.exactHost)
                           : path.contains(rule.pattern);

    if (!matches) {
      continue;
    }

    if (rule.isException()) {
      return {Decision::EXCEPTION, rule.line};
    }

    if (blocked.decision == Decision::NO_MATCH) {
      blocked = {Decision::BLOCK, rule.line};
    }
  }

  return blocked;
}

} // namespace dromyuq
