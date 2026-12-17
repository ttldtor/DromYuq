// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0

#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <string>
#include <string_view>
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
  "Usage: import_diagnostics --stdin\n"
  "       import_diagnostics --help\n"
  "Read one UTF-8 filter list from standard input using the native importer.\n"
  "Write JSON with the physical line count and each capacity-limited line and "
  "its primary limit.\n"
  "The input is limited to 8 MiB and 250,000 physical lines. No files are "
  "created.\n"
  "Exit codes: 0 success or help, 1 input or diagnostic error, 2 invalid "
  "arguments.\n";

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
  case ImportLimitReason::FIXED_HOST_COUNT:
    return "fixed_host_count";
  case ImportLimitReason::FIXED_HOST_BYTES:
    return "fixed_host_bytes";
  case ImportLimitReason::SCOPE_ENTRIES:
    return "scope_entries";
  case ImportLimitReason::SCOPE_SETS:
    return "scope_sets";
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

int diagnose() {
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
  const auto rules = dromyuq::Ruleset::importFilters(
    source, dispositions, retainedLines, reasons, capacity);

  if (!rules) {
    std::cerr << "Native import rejected the input size or line count.\n";
    return 1;
  }

  std::cout << "{\"lines\":" << retainedLines << ",\"limits\":[";
  bool first = true;
  for (std::size_t index = 0; index < retainedLines; ++index) {
    const auto reason = reasons[index];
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
  std::cout << "],\"network_capacity\":{"
            << "\"admitted_patterns\":" << capacity.admittedPatterns
            << ",\"admitted_states\":" << capacity.admittedStates
            << ",\"count_rejected_fitting_states\":"
            << capacity.countRejectedFittingStates
            << ",\"count_rejected_exceeding_states\":"
            << capacity.countRejectedExceedingStates
            << ",\"minimum_remaining_states_at_count_limit\":"
            << capacity.minimumRemainingStatesAtCountLimit
            << ",\"maximum_remaining_states_at_count_limit\":"
            << capacity.maximumRemainingStatesAtCountLimit << "}}\n";
  return std::cout ? 0 : 1;
}

} // namespace

int main(int argc, char **argv) {
  const std::string_view argument = argc == 2 ? argv[1] : "";
  if (argument == "--help") {
    std::cout << HELP;
    return std::cout ? 0 : 1;
  }
  if (argument == "--stdin") {
    return diagnose();
  }

  std::cerr << "Expected --stdin or --help.\n" << HELP;
  return 2;
}
