// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0

#include <array>
#include <charconv>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <span>
#include <string>
#include <string_view>
#include <system_error>
#include <vector>

#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

import dromyuq.rules;

namespace {

using dromyuq::ImportDisposition;
using dromyuq::ImportLimitReason;

constexpr std::string_view HELP =
  "Usage: import_diagnostics --stdin [--replay-count LIMIT]...\n"
  "       import_diagnostics --help\n"
  "Read one UTF-8 filter list from standard input using the native importer.\n"
  "Write JSON with the physical line count and each capacity-limited line and "
  "its primary limit.\n"
  "Pass up to four --replay-count values for offline comparisons at the same "
  "state limit. Omit the option for the production import alone.\n"
  "The input is limited to 8 MiB and 250,000 physical lines. No files are "
  "created.\n"
  "Exit codes: 0 success or help, 1 input or diagnostic error, 2 invalid "
  "arguments.\n";

void writeHelp(std::ostream &output) {
  output << HELP << "Replay limits range from " << dromyuq::MAX_NETWORK_PATTERNS
         << " to " << dromyuq::MAX_NETWORK_STATES / 4 << " patterns.\n";
}

std::string_view reasonName(ImportLimitReason reason) noexcept {
  switch (reason) {
  case ImportLimitReason::NONE:
    return "none";
  case ImportLimitReason::PATTERN_BYTES:
    return "pattern_bytes";
  case ImportLimitReason::LITERAL_BYTES:
    return "literal_bytes";
  case ImportLimitReason::LITERAL_INDEX_BYTES:
    return "literal_index_bytes";
  case ImportLimitReason::NETWORK_COUNT:
    return "network_count";
  case ImportLimitReason::NETWORK_STATES:
    return "network_states";
  case ImportLimitReason::KEYED_NETWORK_COUNT:
    return "keyed_network_count";
  case ImportLimitReason::KEYED_NETWORK_STATES:
    return "keyed_network_states";
  case ImportLimitReason::KEYED_REQUEST_WORK:
    return "keyed_request_work";
  case ImportLimitReason::LABEL_NETWORK_COUNT:
    return "label_network_count";
  case ImportLimitReason::LABEL_NETWORK_STATES:
    return "label_network_states";
  case ImportLimitReason::SCHEME_WILDCARD_COUNT:
    return "scheme_wildcard_count";
  case ImportLimitReason::SCHEME_WILDCARD_STATES:
    return "scheme_wildcard_states";
  case ImportLimitReason::INDEXED_OVERFLOW_COUNT:
    return "indexed_overflow_count";
  case ImportLimitReason::INDEXED_OVERFLOW_STATES:
    return "indexed_overflow_states";
  case ImportLimitReason::SCOPED_TYPED_WILDCARD_COUNT:
    return "scoped_typed_wildcard_count";
  case ImportLimitReason::FIXED_HOST_COUNT:
    return "fixed_host_count";
  case ImportLimitReason::FIXED_HOST_BYTES:
    return "fixed_host_bytes";
  case ImportLimitReason::SCOPE_ENTRIES:
    return "scope_entries";
  case ImportLimitReason::SCOPE_SETS:
    return "scope_sets";
  case ImportLimitReason::SCOPE_MEMBERSHIPS:
    return "scope_memberships";
  case ImportLimitReason::REGEX_COMPILE:
    return "regex_compile";
  case ImportLimitReason::REGEX_COUNT:
    return "regex_count";
  case ImportLimitReason::REGEX_STATES:
    return "regex_states";
  case ImportLimitReason::REGEX_STORAGE:
    return "regex_storage";
  case ImportLimitReason::BADFILTER_KEYS:
    return "badfilter_keys";
  case ImportLimitReason::BADFILTER_KEY_BYTES:
    return "badfilter_key_bytes";
  }
  std::abort();
}

int diagnose(std::span<const std::uint32_t> replayCounts) {
#ifdef _WIN32
  if (_setmode(_fileno(stdin), _O_BINARY) == -1) {
    std::cerr << "Could not set standard input to byte mode.\n";
    return 1;
  }
#endif

  std::string source(dromyuq::MAX_IMPORT_BYTES + 1, '\0');
  std::cin.read(source.data(), static_cast<std::streamsize>(source.size()));
  source.resize(static_cast<std::size_t>(std::cin.gcount()));
  if (std::cin.bad() || source.size() > dromyuq::MAX_IMPORT_BYTES) {
    std::cerr << "Could not read the list within the byte limit.\n";
    return 1;
  }

  std::vector<std::uint8_t> dispositions(dromyuq::MAX_IMPORT_LINES);
  std::vector<ImportLimitReason> reasons(dromyuq::MAX_IMPORT_LINES);
  std::uint32_t retainedLines = 0;
  dromyuq::GenericNetworkCapacity capacity{};
  if (!dromyuq::Ruleset::importFilters(source, dispositions, retainedLines,
                                       reasons, capacity)) {
    std::cerr << "Native import rejected the input size or line count.\n";
    return 1;
  }

  std::cout << "{\"lines\":" << retainedLines << ",\"limits\":[";
  bool first = true;
  std::uint32_t imported = 0;
  for (std::size_t index = 0; index < retainedLines; ++index) {
    const auto reason = reasons[index];
    imported += dispositions[index] ==
                static_cast<std::uint8_t>(ImportDisposition::IMPORTED);
    const bool limited = dispositions[index] ==
                         static_cast<std::uint8_t>(ImportDisposition::LIMIT);
    if (limited != (reason != ImportLimitReason::NONE)) {
      std::cerr << "Native limit disposition and reason disagree.\n";
      return 1;
    }
    if (limited) {
      if (!first) {
        std::cout << ',';
      }
      first = false;
      std::cout << "{\"line\":" << index + 1 << ",\"reason\":\""
                << reasonName(reason) << "\"}";
    }
  }
  std::cout << "],\"imported\":" << imported << ",\"network_capacity\":{"
            << "\"admitted_patterns\":" << capacity.admittedPatterns
            << ",\"admitted_states\":" << capacity.admittedStates
            << ",\"count_rejected_fitting_states\":"
            << capacity.countRejectedFittingStates
            << ",\"count_rejected_exceeding_states\":"
            << capacity.countRejectedExceedingStates
            << ",\"minimum_remaining_states_at_count_limit\":"
            << capacity.minimumRemainingStatesAtCountLimit
            << ",\"maximum_remaining_states_at_count_limit\":"
            << capacity.maximumRemainingStatesAtCountLimit
            << "},\"network_replays\":[";
  first = true;
  for (const auto count : replayCounts) {
    const auto trial =
      dromyuq::Ruleset::measureNetworkPatternLimit(source, count);
    if (!trial) {
      std::cerr << "Could not replay the network pattern limit.\n";
      return 1;
    }
    if (!first) {
      std::cout << ',';
    }
    first = false;
    std::cout << "{\"pattern_limit\":" << count
              << ",\"imported_rules\":" << trial->importedRules
              << ",\"limited_rules\":" << trial->limitedRules
              << ",\"admitted_patterns\":" << trial->capacity.admittedPatterns
              << ",\"admitted_states\":" << trial->capacity.admittedStates
              << ",\"network_count_limited\":" << trial->countLimited
              << ",\"network_state_limited\":" << trial->stateLimited
              << ",\"scope_sets_limited\":" << trial->scopeSetsLimited << '}';
  }
  std::cout << "]}\n";
  return std::cout ? 0 : 1;
}

} // namespace

int main(int argc, char **argv) {
  constexpr std::size_t MAX_REPLAYS = 4;
  const std::string_view argument = argc > 1 ? argv[1] : "";
  if (argc == 2 && argument == "--help") {
    writeHelp(std::cout);
    return std::cout ? 0 : 1;
  }
  if (argument != "--stdin" || argc % 2 != 0 ||
      static_cast<std::size_t>(argc) > 2 + 2 * MAX_REPLAYS) {
    writeHelp(std::cerr);
    return 2;
  }
  std::array<std::uint32_t, MAX_REPLAYS> counts{};
  std::size_t replayCount = 0;
  for (int index = 2; index < argc; index += 2) {
    const std::string_view value = argv[index + 1];
    const auto end = value.data() + value.size();
    auto &count = counts[replayCount];
    const auto [rest, error] = std::from_chars(value.data(), end, count);

    if (std::string_view(argv[index]) != "--replay-count" || rest != end ||
        error != std::errc{} || count < dromyuq::MAX_NETWORK_PATTERNS ||
        count > dromyuq::MAX_NETWORK_STATES / 4) {
      std::cerr << "Invalid replay pattern limit.\n";
      writeHelp(std::cerr);
      return 2;
    }
    ++replayCount;
  }
  return diagnose(std::span{counts}.first(replayCount));
}
