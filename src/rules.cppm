// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0

module;

#include <algorithm>
#include <array>
#include <cstdint>
#include <expected>
#include <limits>
#include <span>
#include <string>
#include <string_view>
#include <vector>

export module dromyuq.rules;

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

/// Resources recognized by the matcher.
enum class Resource { SCRIPT, IMAGE, SUBDOCUMENT };

/// Effective outcome of matching a request.
enum class Decision { NO_MATCH, BLOCK, EXCEPTION };

/// Relationship of the request to its initiating document.
enum class Party { UNKNOWN, FIRST, THIRD };

/// Classification of one physical line from an imported filter list.
enum class ImportDisposition : std::uint8_t {
  IGNORED = 0,     ///< Blank line, comment, or known list header.
  IMPORTED = 1,    ///< Supported host rule compiled into the ruleset.
  UNSUPPORTED = 2, ///< Unsupported pattern or option.
  DIRECTIVE = 3,   ///< Directive or line within a conditional section.
  INVALID = 4,     ///< Invalid UTF-8, NUL, or a bare carriage return.
  LIMIT = 5        ///< Valid literal pattern exceeds an index budget.
};

/// Effective outcome and source location.
struct Match {
  Decision decision = Decision::NO_MATCH; ///< Effective decision.
  std::uint32_t line = 0; ///< One-based rule line, or zero when unmatched.
};

/// Canonical URI components borrowed for a single call.
struct Request {
  std::string_view scheme; ///< Lowercase HTTP or HTTPS URI scheme.
  std::string_view host;   ///< ASCII DNS name or IPv4 address, without a port.
  std::string_view path;   ///< UTF-8 path and query, excluding the fragment.
  Resource resource;       ///< Browser-classified subresource.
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
   * Import host filters and conservative literal URL filters.
   * @param text UTF-8 filter list, borrowed for this call, at most 8 MiB.
   * @param dispositions Writable storage for every physical input line, which
   * must not alias text. Receives an ImportDisposition for each line.
   * @param lines Receives the physical line count on success, or zero on a
   * rejected size, line count, or output capacity.
   * @return Owning ruleset or zero for an invalid size or output capacity.
   * @throws std::bad_alloc If storage for the input or index is unavailable.
   * Resource modifiers accept script, image, subdocument or ~stylesheet, with
   * at most one such modifier per rule. The ~stylesheet form covers the three
   * supported resource types. Unqualified rules cover script and image only.
   * The ruleset owns all imported values. Literal URL patterns are ASCII and
   * case-insensitive, bounded to 4096 bytes each and 256 KiB combined. Their
   * grammar and accepted resource and third-party modifiers are deliberately
   * narrower than general filter-list syntax. Conditional content is skipped.
   */
  static std::expected<Ruleset, std::uint32_t>
  importFilters(std::string_view text, std::span<std::uint8_t> dispositions,
                std::uint32_t &lines);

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
   * Empty, invalid or overlong URLs disable literal matching for this call.
   * @param party Initiating document relationship. Unknown matches only rules
   * without a third-party restriction.
   * @return The earliest effective source line. Exceptions take priority.
   * The call retains no buffers, allocates no storage, and never mutates rules.
   */
  Match matchRequestWithContext(Request request, std::string_view url,
                                Party party) const noexcept;

private:
  struct Rule {
    std::string pattern;
    std::uint32_t line;
    bool exception;
    bool host;
    bool exactHost;
    bool script;
    bool image;
    bool thirdParty = false;
    bool subdocument = false;

    bool appliesTo(Resource resource) const noexcept {
      switch (resource) {
      case Resource::SCRIPT:
        return script;
      case Resource::IMAGE:
        return image;
      case Resource::SUBDOCUMENT:
        return subdocument;
      }

      return false;
    }
  };

  // Block/exception, three resource types, and unrestricted/third-party.
  static constexpr std::size_t FRAGMENT_SUMMARY_SLOTS = 12;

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

  // At the 256 KiB literal-byte budget, retained nodes and edges use at most
  // 17 MiB + 60 bytes. Build adjacency and its queue add at most 4 MiB + 4
  // bytes, excluding input text and the separately owned parsed rules.
  static_assert(sizeof(FragmentNode) <= 60);
  static_assert(sizeof(FragmentEdge) <= 8);

  static std::expected<Rule, std::uint32_t> parseRule(std::string_view text,
                                                      std::uint32_t line);
  static std::expected<Rule, std::uint32_t>
  parseFilterRule(std::string_view text, std::uint32_t line);
  static std::expected<Ruleset, std::uint32_t>
  importList(std::string_view text, std::span<std::uint8_t> dispositions,
             std::uint32_t &lines, bool extended);

  Match matchImported(std::string_view host, Resource resource,
                      Party party) const noexcept;
  Match matchRequestImpl(Request request, Party party) const noexcept;
  Match matchFragments(std::string_view url, Resource resource,
                       Party party) const noexcept;
  std::uint32_t nextFragment(std::uint32_t node, char symbol) const noexcept;
  void buildFragments(const std::vector<Rule> &fragments);

  std::vector<Rule> rules;
  std::vector<Rule> hostRules;
  std::vector<FragmentNode> fragmentNodes;
  std::vector<FragmentEdge> fragmentEdges;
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

bool validHost(std::string_view host) noexcept {
  if (host.empty() || host.size() >= MAX_HOST_BYTES) {
    return false;
  }

  constexpr std::size_t MAX_LABEL_BYTES = 63;
  constexpr std::size_t IPV4_LABELS = 4;
  constexpr unsigned int MAX_OCTET = 255;

  const bool numeric = host.find_first_not_of("0123456789.") == host.npos;

  if (numeric && std::ranges::count(host, '.') != IPV4_LABELS - 1) {
    return false;
  }

  while (true) {
    const auto dot = host.find('.');
    const auto label = host.substr(0, dot);

    if (label.empty() || label.size() > MAX_LABEL_BYTES ||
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
      for (const char character : label) {
        const auto lower = asciiLower(character);

        if (!digit(lower) && (lower < 'a' || lower > 'z') && lower != '-') {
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

  return first == text.npos
           ? std::string_view{}
           : text.substr(first, text.find_last_not_of(SPACE) - first + 1);
}

bool control(char character) noexcept {
  const auto byte = static_cast<unsigned char>(character);

  return byte < 0x20 || byte == 0x7F;
}

bool validRequest(Request request) noexcept {
  return (request.scheme == "http" || request.scheme == "https") &&
         (request.resource == Resource::SCRIPT ||
          request.resource == Resource::IMAGE ||
          request.resource == Resource::SUBDOCUMENT) &&
         validHost(withoutRootDot(request.host)) &&
         request.path.size() <= MAX_PATH_BYTES &&
         request.path.starts_with('/') && !request.path.contains('#') &&
         validUtf8(request.path) && !std::ranges::any_of(request.path, control);
}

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

  if (first.decision != second.decision) {
    return first.decision == Decision::EXCEPTION ? first : second;
  }

  return first.line <= second.line ? first : second;
}

bool validFragment(std::string_view pattern) noexcept {
  if (pattern.size() < 3 ||
      (pattern.starts_with('/') && pattern.ends_with('/'))) {
    return false;
  }

  const auto initial = asciiLower(pattern.front());
  const bool pathInitial = digit(initial) ||
                           (initial >= 'a' && initial <= 'z') ||
                           initial == '-' || initial == '_' || initial == '.';
  const bool prefix = pattern.starts_with('/') || pattern.starts_with('?') ||
                      pattern.starts_with('&') ||
                      (pathInitial && pattern.contains('/'));

  if (!prefix) {
    return false;
  }

  constexpr std::string_view PUNCTUATION = "._-~:/?&=%+,;@";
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

std::size_t fragmentSlot(bool exception, Resource resource,
                         bool thirdParty) noexcept {
  constexpr std::size_t RESOURCE_TYPES = 3;
  constexpr std::size_t PARTY_RESTRICTIONS = 2;

  return (exception ? RESOURCE_TYPES * PARTY_RESTRICTIONS : 0) +
         static_cast<std::size_t>(resource) * PARTY_RESTRICTIONS +
         (thirdParty ? 1 : 0);
}

} // namespace

std::expected<Ruleset::Rule, std::uint32_t>
Ruleset::parseRule(std::string_view text, std::uint32_t line) {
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

  if (host) {
    if (!pattern.ends_with('^') || pattern.size() <= 3) {
      return std::unexpected(line);
    }

    pattern = withoutRootDot(pattern.substr(2, pattern.size() - 3));

    if (!validHost(pattern)) {
      return std::unexpected(line);
    }

    exactHost = pattern.find_first_not_of("0123456789.") == pattern.npos;
  } else if (pattern.size() < 2 || !pattern.starts_with('/') ||
             pattern.find_first_of("*^|#") != pattern.npos ||
             std::ranges::any_of(pattern, control)) {
    return std::unexpected(line);
  }

  Rule rule{
    std::string(pattern), line, exception, host, exactHost, type != "$image",
    type != "$script"};

  if (host) {
    std::ranges::transform(rule.pattern, rule.pattern.begin(), asciiLower);
  }

  return rule;
}

std::expected<Ruleset::Rule, std::uint32_t>
Ruleset::parseFilterRule(std::string_view text, std::uint32_t line) {
  const bool exception = text.starts_with("@@");

  if (exception) {
    text.remove_prefix(2);
  }

  const auto separator = text.find('$');
  const auto pattern = text.substr(0, separator);
  bool thirdParty = false;
  bool script = true;
  bool image = true;
  bool subdocument = false;

  if (separator != text.npos) {
    auto options = text.substr(separator + 1);
    bool resourceSpecified = false;

    while (true) {
      const auto comma = options.find(',');
      const auto option = options.substr(0, comma);

      if (option == "third-party" && !thirdParty) {
        thirdParty = true;
      } else if ((option == "script" || option == "image" ||
                  option == "subdocument" || option == "~stylesheet") &&
                 !resourceSpecified) {
        const bool excludeStylesheets = option == "~stylesheet";

        resourceSpecified = true;
        script = option == "script" || excludeStylesheets;
        image = option == "image" || excludeStylesheets;
        subdocument = option == "subdocument" || excludeStylesheets;
      } else {
        return std::unexpected(line);
      }

      if (comma == options.npos) {
        break;
      }

      options.remove_prefix(comma + 1);
    }
  }

  if (pattern.starts_with("||")) {
    auto rule = parseRule(pattern, line);

    if (!rule) {
      return rule;
    }

    rule->exception = exception;
    rule->script = script;
    rule->image = image;
    rule->thirdParty = thirdParty;
    rule->subdocument = subdocument;

    return rule;
  }

  if (!validFragment(pattern)) {
    return std::unexpected(line);
  }

  Rule rule{
    std::string(pattern), line,       exception, false, false, script, image,
    thirdParty,           subdocument};

  std::ranges::transform(rule.pattern, rule.pattern.begin(), asciiLower);

  return rule;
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

std::expected<Ruleset, std::uint32_t>
Ruleset::importList(std::string_view text, std::span<std::uint8_t> dispositions,
                    std::uint32_t &lines, bool extended) {
  lines = 0;

  if (text.size() > MAX_IMPORT_BYTES) {
    return std::unexpected(0u);
  }

  const auto physicalLines = static_cast<std::uint32_t>(
    std::ranges::count(text, '\n') + (!text.empty() && text.back() != '\n'));

  if (physicalLines > MAX_IMPORT_LINES || dispositions.size() < physicalLines) {
    return std::unexpected(0u);
  }

  constexpr std::string_view UTF8_BOM = "\xEF\xBB\xBF";

  Ruleset output;
  std::vector<Rule> fragments;
  std::size_t fragmentBytes = 0;
  std::uint32_t number = 0;
  std::uint32_t conditionalDepth = 0;

  while (!text.empty()) {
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

    auto disposition = ImportDisposition::IGNORED;

    // Track conditional boundaries even when the directive itself has bad
    // bytes. Otherwise an invalid condition could expose its following rules.
    if (line.starts_with("!#if")) {
      ++conditionalDepth;
      disposition = ImportDisposition::DIRECTIVE;
    } else if (valid && line == "!#endif") {
      if (conditionalDepth != 0) {
        --conditionalDepth;
      }

      disposition = ImportDisposition::DIRECTIVE;
    } else if (conditionalDepth != 0 || line.starts_with("!#")) {
      disposition = ImportDisposition::DIRECTIVE;
    } else if (valid && !line.empty() && !line.starts_with('!') &&
               line != "[Adblock Plus 2.0]" && line != "[Adblock Plus]" &&
               line != "[Adblock]") {
      auto rule =
        extended ? parseFilterRule(line, number) : parseRule(line, number);

      if (rule && rule->host) {
        output.hostRules.push_back(std::move(*rule));
        disposition = ImportDisposition::IMPORTED;
      } else if (extended && rule) {
        if (rule->pattern.size() > MAX_FRAGMENT_BYTES ||
            rule->pattern.size() > MAX_FRAGMENT_INDEX_BYTES - fragmentBytes) {
          disposition = ImportDisposition::LIMIT;
        } else {
          fragmentBytes += rule->pattern.size();
          fragments.push_back(std::move(*rule));
          disposition = ImportDisposition::IMPORTED;
        }
      } else {
        disposition = ImportDisposition::UNSUPPORTED;
      }
    }

    if (!valid) {
      disposition = ImportDisposition::INVALID;
    }

    dispositions[number - 1] = static_cast<std::uint8_t>(disposition);

    if (newline == text.npos) {
      break;
    }

    text.remove_prefix(newline + 1);
  }

  std::ranges::sort(output.hostRules, {}, &Rule::pattern);
  output.buildFragments(fragments);
  lines = number;

  return output;
}

std::uint32_t Ruleset::nextFragment(std::uint32_t node,
                                    char symbol) const noexcept {
  const auto &state = fragmentNodes[node];
  const auto first = fragmentEdges.begin() + state.firstEdge;
  const auto last = first + state.edgeCount;
  const auto edge = std::lower_bound(
    first, last, symbol, [](const FragmentEdge &candidate, char value) {
      return candidate.symbol < value;
    });

  return edge != last && edge->symbol == symbol
           ? edge->target
           : std::numeric_limits<std::uint32_t>::max();
}

void Ruleset::buildFragments(const std::vector<Rule> &fragments) {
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

  std::vector<BuildEdge> edges;
  std::size_t maximumNodes = 1;

  for (const auto &rule : fragments) {
    maximumNodes += rule.pattern.size();
  }

  fragmentNodes.reserve(maximumNodes);
  edges.reserve(maximumNodes - 1);
  fragmentNodes.emplace_back();

  for (const auto &rule : fragments) {
    std::uint32_t node = 0;

    for (const char symbol : rule.pattern) {
      auto edge = fragmentNodes[node].firstEdge;

      while (edge != NO_EDGE && edges[edge].symbol != symbol) {
        edge = edges[edge].next;
      }

      if (edge == NO_EDGE) {
        const auto child = static_cast<std::uint32_t>(fragmentNodes.size());

        fragmentNodes.emplace_back();
        edges.push_back({child, fragmentNodes[node].firstEdge, symbol});
        fragmentNodes[node].firstEdge =
          static_cast<std::uint32_t>(edges.size() - 1);
        node = child;
      } else {
        node = edges[edge].target;
      }
    }

    for (const auto resource :
         {Resource::SCRIPT, Resource::IMAGE, Resource::SUBDOCUMENT}) {
      if (!rule.appliesTo(resource)) {
        continue;
      }

      auto &line =
        fragmentNodes[node]
          .lines[fragmentSlot(rule.exception, resource, rule.thirdParty)];

      line = earlierLine(line, rule.line);
    }
  }

  // Flatten the temporary linked adjacency into sorted contiguous transitions.
  // No node owns a vector. The accepted-pattern budget bounds states and edges.
  fragmentEdges.reserve(edges.size());

  for (auto &node : fragmentNodes) {
    auto edge = node.firstEdge;
    const auto offset = static_cast<std::uint32_t>(fragmentEdges.size());

    while (edge != NO_EDGE) {
      fragmentEdges.push_back({edges[edge].target, edges[edge].symbol});
      edge = edges[edge].next;
    }

    node.firstEdge = offset;
    node.edgeCount = static_cast<std::uint32_t>(fragmentEdges.size()) - offset;
    std::sort(fragmentEdges.begin() + offset, fragmentEdges.end(),
              [](const FragmentEdge &left, const FragmentEdge &right) {
                return left.symbol < right.symbol;
              });
  }

  std::vector<std::uint32_t> queue;

  queue.reserve(fragmentNodes.size());

  const auto &root = fragmentNodes.front();

  for (std::uint32_t index = 0; index < root.edgeCount; ++index) {
    queue.push_back(fragmentEdges[root.firstEdge + index].target);
  }

  for (std::size_t pending = 0; pending < queue.size(); ++pending) {
    const auto parent = queue[pending];
    const auto &node = fragmentNodes[parent];

    for (std::uint32_t index = 0; index < node.edgeCount; ++index) {
      const auto edge = fragmentEdges[node.firstEdge + index];
      auto fallback = node.failure;
      auto next = nextFragment(fallback, edge.symbol);

      while (fallback != 0 && next == NO_EDGE) {
        fallback = fragmentNodes[fallback].failure;
        next = nextFragment(fallback, edge.symbol);
      }

      const auto failure = next == NO_EDGE ? 0 : next;
      auto &child = fragmentNodes[edge.target];

      child.failure = failure;

      // Propagate fixed-size winning-line summaries instead of lists of
      // suffix outputs, preventing quadratic storage for overlapping patterns.
      for (std::size_t slot = 0; slot < child.lines.size(); ++slot) {
        child.lines[slot] =
          earlierLine(child.lines[slot], fragmentNodes[failure].lines[slot]);
      }

      queue.push_back(edge.target);
    }
  }
}

Match Ruleset::matchFragments(std::string_view url, Resource resource,
                              Party party) const noexcept {
  if (fragmentNodes.empty()) {
    return {};
  }

  constexpr auto NO_EDGE = std::numeric_limits<std::uint32_t>::max();

  std::uint32_t node = 0;
  std::uint32_t block = 0;
  std::uint32_t exception = 0;

  for (const char character : url) {
    const auto symbol = asciiLower(character);
    auto next = nextFragment(node, symbol);

    while (node != 0 && next == NO_EDGE) {
      node = fragmentNodes[node].failure;
      next = nextFragment(node, symbol);
    }

    node = next == NO_EDGE ? 0 : next;

    const auto &lines = fragmentNodes[node].lines;

    block = earlierLine(block, lines[fragmentSlot(false, resource, false)]);
    exception =
      earlierLine(exception, lines[fragmentSlot(true, resource, false)]);

    if (party == Party::THIRD) {
      block = earlierLine(block, lines[fragmentSlot(false, resource, true)]);
      exception =
        earlierLine(exception, lines[fragmentSlot(true, resource, true)]);
    }
  }

  if (exception != 0) {
    return {Decision::EXCEPTION, exception};
  }

  return block != 0 ? Match{Decision::BLOCK, block} : Match{};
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
  Match blocked;
  Match excepted;

  while (true) {
    auto first =
      std::ranges::lower_bound(hostRules, suffix, {}, &Rule::pattern);

    for (auto rule = first; rule != hostRules.end() && rule->pattern == suffix;
         ++rule) {
      if ((rule->exactHost && suffix.size() != normalized.size()) ||
          (rule->thirdParty && party != Party::THIRD) ||
          !rule->appliesTo(resource)) {
        continue;
      }

      auto &match = rule->exception ? excepted : blocked;

      if (match.line == 0 || rule->line < match.line) {
        match = {rule->exception ? Decision::EXCEPTION : Decision::BLOCK,
                 rule->line};
      }
    }

    const auto dot = suffix.find('.');

    if (dot == suffix.npos) {
      break;
    }

    suffix.remove_prefix(dot + 1);
  }

  return excepted.line != 0 ? excepted : blocked;
}

Match Ruleset::matchRequest(Request request) const noexcept {
  // The legacy entry point recognizes only the original two resources.
  if (request.resource != Resource::SCRIPT &&
      request.resource != Resource::IMAGE) {
    return {};
  }

  return matchRequestImpl(request, Party::UNKNOWN);
}

Match Ruleset::matchRequestWithContext(Request request, std::string_view url,
                                       Party party) const noexcept {
  if (!validRequest(request)) {
    return {};
  }

  const auto hostMatch = matchRequestImpl(request, party);

  if (url.empty() || url.size() > MAX_URL_BYTES ||
      !url.starts_with(request.scheme) ||
      !url.substr(request.scheme.size()).starts_with("://") ||
      std::ranges::any_of(url, [](char character) {
        const auto byte = static_cast<unsigned char>(character);

        return byte <= 0x20 || byte > 0x7E || character == '#';
      })) {
    return hostMatch;
  }

  return combineMatch(hostMatch, matchFragments(url, request.resource, party));
}

Match Ruleset::matchRequestImpl(Request request, Party party) const noexcept {
  if (!validRequest(request)) {
    return {};
  }

  const auto host = withoutRootDot(request.host);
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

    if (rule.exception) {
      return {Decision::EXCEPTION, rule.line};
    }

    if (blocked.decision == Decision::NO_MATCH) {
      blocked = {Decision::BLOCK, rule.line};
    }
  }

  return blocked;
}

} // namespace dromyuq
