// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0

#include "dromyuq/abi.h"

#include <cstddef>
#include <cstdint>
#include <span>
#include <string_view>
#include <utility>
#include <vector>

import dromyuq.rules;
import dromyuq.regex;

struct DromYuqRules {
  dromyuq::Ruleset value;
  std::vector<dromyuq::regex::Program> textRegex{};
  std::size_t textRegexStates = 0;
};

namespace {

constexpr std::size_t MAX_TEXT_REGEX_PROGRAMS = 64;
constexpr std::size_t MAX_TEXT_REGEX_STATES = 4096;
constexpr std::uint32_t MAX_TEXT_REGEX_BUDGET = 1000000;

} // namespace

uint32_t dromyuqAbiVersion() noexcept { return 1; }

int32_t dromyuqAddTextRegex(DromYuqRules *rules, const char *pattern,
                            uint32_t size, uint32_t flags,
                            uint32_t *index) noexcept {
  if (index) {
    *index = 0;
  }

  if (!rules || !pattern || !index ||
      (flags & ~DROMYUQ_TEXT_REGEX_IGNORE_CASE) != 0) {
    return DROMYUQ_INVALID;
  }

  if (rules->textRegex.size() == MAX_TEXT_REGEX_PROGRAMS ||
      rules->textRegexStates == MAX_TEXT_REGEX_STATES) {
    return DROMYUQ_BAD_RULE;
  }

  try {
    auto compiled = dromyuq::regex::Program::compile(
      {pattern, size}, (flags & DROMYUQ_TEXT_REGEX_IGNORE_CASE) == 0,
      MAX_TEXT_REGEX_STATES - rules->textRegexStates);
    if (!compiled) {
      return DROMYUQ_BAD_RULE;
    }

    const auto states = compiled->stateCount();
    const auto inserted = static_cast<std::uint32_t>(rules->textRegex.size());

    rules->textRegex.push_back(std::move(*compiled));
    rules->textRegexStates += states;
    *index = inserted;

    return DROMYUQ_OK;
  } catch (...) {
    return DROMYUQ_INTERNAL;
  }
}

int32_t dromyuqMatchTextRegex(const DromYuqRules *rules, uint32_t index,
                              const char *text, uint32_t size, uint32_t *budget,
                              int32_t *matched) noexcept {
  if (matched) {
    *matched = 0;
  }

  if (!rules || !text || !budget || !matched ||
      index >= rules->textRegex.size() ||
      size > dromyuq::regex::MAX_INPUT_BYTES ||
      *budget > MAX_TEXT_REGEX_BUDGET) {
    return DROMYUQ_INVALID;
  }

  const auto input = std::string_view(text, size);
  for (const unsigned char byte : input) {
    if (byte > 127) {
      return DROMYUQ_INVALID;
    }
  }

  std::uint64_t remaining = *budget;
  const auto result = rules->textRegex[index].match(input, remaining);

  *budget = static_cast<std::uint32_t>(remaining);
  if (result == dromyuq::regex::Result::INDETERMINATE) {
    return DROMYUQ_INDETERMINATE;
  }

  *matched = result == dromyuq::regex::Result::MATCH ? 1 : 0;

  return DROMYUQ_OK;
}

uint32_t dromyuqCosmeticExceptions(const DromYuqRules *rules) noexcept {
  return rules ? rules->value.cosmeticExceptions() : 0;
}

uint32_t dromyuqInlinePolicyTypes(const DromYuqRules *rules) noexcept {
  return rules ? rules->value.inlinePolicyTypes() : 0;
}

int32_t dromyuqCreate(const char *bytes, uint32_t size, DromYuqRules **rules,
                      uint32_t *line) noexcept {
  if (!rules || !line) {
    return DROMYUQ_INVALID;
  }

  *rules = nullptr;
  *line = 0;

  if ((!bytes && size != 0) || size > dromyuq::MAX_RULE_BYTES) {
    return DROMYUQ_INVALID;
  }

  try {
    auto parsed = dromyuq::Ruleset::parse({bytes ? bytes : "", size});

    if (!parsed) {
      *line = parsed.error();

      return DROMYUQ_BAD_RULE;
    }

    *rules = new DromYuqRules{std::move(*parsed)};

    return DROMYUQ_OK;
  } catch (...) {
    return DROMYUQ_INTERNAL;
  }
}

int32_t dromyuqImportHosts(const char *bytes, uint32_t size,
                           uint8_t *dispositions, uint32_t capacity,
                           DromYuqRules **rules, uint32_t *lines) noexcept {
  // Clear each available output independently, including invalid-argument
  // calls. Handles already owned by the caller are never released here.
  if (rules) {
    *rules = nullptr;
  }

  if (lines) {
    *lines = 0;
  }

  if (!rules || !lines || (!bytes && size != 0) ||
      (!dispositions && (size != 0 || capacity != 0)) ||
      size > dromyuq::MAX_IMPORT_BYTES) {
    return DROMYUQ_INVALID;
  }

  try {
    std::uint32_t count = 0;
    auto parsed = dromyuq::Ruleset::importHosts(
      {bytes ? bytes : "", size}, {dispositions, capacity}, count);

    if (!parsed) {
      return DROMYUQ_INVALID;
    }

    auto *created = new DromYuqRules{std::move(*parsed)};

    *rules = created;
    *lines = count;

    return DROMYUQ_OK;
  } catch (...) {
    return DROMYUQ_INTERNAL;
  }
}

int32_t dromyuqPreparseFilters(const uint8_t *bytes, uint32_t size, uint8_t *dispositions, uint32_t capacity,
                               uint32_t *lines) noexcept {
  if (lines)
    *lines = 0;
  if (!lines || (!bytes && size != 0) || (!dispositions && (size != 0 || capacity != 0)) ||
      size > dromyuq::MAX_IMPORT_BYTES) {
    return DROMYUQ_INVALID;
  }
  const auto *input = bytes ? reinterpret_cast<const char *>(bytes) : "";
  return dromyuq::Ruleset::preparseFilters({input, size}, {dispositions, capacity}, *lines) ? DROMYUQ_OK
                                                                                            : DROMYUQ_INVALID;
}

int32_t dromyuqImportFilters(const char *bytes, uint32_t size, uint8_t *dispositions, uint32_t capacity,
                             DromYuqRules **rules, uint32_t *lines) noexcept {
  if (rules) {
    *rules = nullptr;
  }

  if (lines) {
    *lines = 0;
  }

  if (!rules || !lines || (!bytes && size != 0) ||
      (!dispositions && (size != 0 || capacity != 0)) ||
      size > dromyuq::MAX_IMPORT_BYTES) {
    return DROMYUQ_INVALID;
  }

  try {
    std::uint32_t count = 0;
    auto parsed = dromyuq::Ruleset::importFilters(
      {bytes ? bytes : "", size}, {dispositions, capacity}, count);

    if (!parsed) {
      return DROMYUQ_INVALID;
    }

    auto *created = new DromYuqRules{std::move(*parsed)};

    *rules = created;
    *lines = count;

    return DROMYUQ_OK;
  } catch (...) {
    return DROMYUQ_INTERNAL;
  }
}

int32_t dromyuqMatch(const DromYuqRules *rules, const char *scheme,
                     uint32_t schemeSize, const char *host, uint32_t hostSize,
                     const char *path, uint32_t pathSize, uint32_t resource,
                     int32_t *decision, uint32_t *line) noexcept {
  if (!decision || !line) {
    return DROMYUQ_INVALID;
  }

  *decision = DROMYUQ_NO_MATCH;
  *line = 0;

  if (!rules || !scheme || !host || !path || schemeSize == 0 ||
      schemeSize > 5 || hostSize == 0 || hostSize > dromyuq::MAX_HOST_BYTES ||
      pathSize == 0 || pathSize > dromyuq::MAX_PATH_BYTES) {
    return DROMYUQ_INVALID;
  }

  if (resource != DROMYUQ_SCRIPT && resource != DROMYUQ_IMAGE) {
    return DROMYUQ_OK;
  }

  const auto type = resource == DROMYUQ_SCRIPT ? dromyuq::Resource::SCRIPT
                                               : dromyuq::Resource::IMAGE;
  const auto result = rules->value.matchRequest(
    {{scheme, schemeSize}, {host, hostSize}, {path, pathSize}, type});

  *line = result.line;

  switch (result.decision) {
  case dromyuq::Decision::INDETERMINATE:
  case dromyuq::Decision::NO_MATCH:
    break;
  case dromyuq::Decision::BLOCK:
    *decision = DROMYUQ_BLOCK;

    break;
  case dromyuq::Decision::EXCEPTION:
    *decision = DROMYUQ_EXCEPTION;

    break;
  }

  return DROMYUQ_OK;
}

void dromyuqRelease(DromYuqRules *rules) noexcept { delete rules; }

int32_t dromyuqMatchWithContext(const DromYuqRules *rules, const char *scheme,
                                uint32_t schemeSize, const char *host,
                                uint32_t hostSize, const char *path,
                                uint32_t pathSize, uint32_t resource,
                                const char *url, uint32_t urlSize,
                                uint32_t party, int32_t *decision,
                                uint32_t *line) noexcept {
  return dromyuqMatchWithSite(rules, scheme, schemeSize, host, hostSize, path, pathSize, resource, url, urlSize, party,
                              nullptr, 0, decision, line);
}

int32_t dromyuqMatchPopupURL(const DromYuqRules *rules, const char *url, uint32_t urlSize, const char *sourceHost,
                             uint32_t sourceHostSize, int32_t *decision, uint32_t *line) noexcept {
  if (decision)
    *decision = DROMYUQ_NO_MATCH;
  if (line)
    *line = 0;
  if (!rules || !url || !sourceHost || !decision || !line || urlSize == 0 || urlSize > dromyuq::MAX_URL_BYTES ||
      sourceHostSize == 0 || sourceHostSize > dromyuq::MAX_HOST_BYTES)
    return DROMYUQ_INVALID;
  const auto result = rules->value.matchOpaquePopup({url, urlSize}, {sourceHost, sourceHostSize});
  if (result.decision == dromyuq::Decision::INDETERMINATE)
    return DROMYUQ_INDETERMINATE;
  *line = result.line;
  if (result.decision == dromyuq::Decision::BLOCK)
    *decision = DROMYUQ_BLOCK;
  if (result.decision == dromyuq::Decision::EXCEPTION)
    *decision = DROMYUQ_EXCEPTION;
  return DROMYUQ_OK;
}

int32_t dromyuqMatchWithSiteAndMethodAndSourceEntity(const DromYuqRules *rules, const char *scheme, uint32_t schemeSize,
                                                     const char *host, uint32_t hostSize, const char *path,
                                                     uint32_t pathSize, uint32_t resource, const char *url,
                                                     uint32_t urlSize, uint32_t party, const char *sourceHost,
                                                     uint32_t sourceHostSize, const char *sourceEntity,
                                                     uint32_t sourceEntitySize, const char *method, uint32_t methodSize,
                                                     int32_t *decision, uint32_t *line) noexcept {
  if (decision) {
    *decision = DROMYUQ_NO_MATCH;
  }

  if (line) {
    *line = 0;
  }

  if (!decision || !line || !rules || !scheme || !host || !path || (!url && urlSize != 0) ||
      (!sourceHost && sourceHostSize != 0) || (!sourceEntity && sourceEntitySize != 0) ||
      (!method && methodSize != 0) || schemeSize == 0 || schemeSize > 5 || hostSize == 0 ||
      hostSize > dromyuq::MAX_HOST_BYTES || pathSize == 0 || pathSize > dromyuq::MAX_PATH_BYTES ||
      party > DROMYUQ_PARTY_THIRD) {
    return DROMYUQ_INVALID;
  }

  static_assert(DROMYUQ_SCRIPT == 1 && DROMYUQ_POPUP == 6 && DROMYUQ_MEDIA == 7 && DROMYUQ_DOCUMENT == 8 &&
                DROMYUQ_FONT == 9 && DROMYUQ_GENERICHIDE == 10 && DROMYUQ_SPECIFICHIDE == 11 && DROMYUQ_OBJECT == 12 &&
                DROMYUQ_PING == 13 && DROMYUQ_WEBSOCKET == 14 && DROMYUQ_OTHER == 15 && DROMYUQ_INLINE_SCRIPT == 16 &&
                DROMYUQ_INLINE_FONT == 17 && DROMYUQ_POPUNDER == dromyuq::SUPPORTED_RESOURCES.size());

  if (resource < DROMYUQ_SCRIPT || resource > DROMYUQ_POPUNDER) {
    return DROMYUQ_OK;
  }

  const auto type = static_cast<dromyuq::Resource>(resource - 1);
  const auto context = static_cast<dromyuq::Party>(party);
  const auto fullUrl = url && urlSize <= dromyuq::MAX_URL_BYTES
                         ? std::string_view(url, urlSize)
                         : std::string_view{};
  const auto source = sourceHost && sourceHostSize <= dromyuq::MAX_HOST_BYTES
                        ? std::string_view(sourceHost, sourceHostSize)
                        : std::string_view{};
  const auto result = rules->value.matchRequestWithSiteAndEntity(
    {{scheme, schemeSize},
     {host, hostSize},
     {path, pathSize},
     type,
     method && methodSize <= 16 ? std::string_view(method, methodSize) : std::string_view{}},
    fullUrl, context, source,
    sourceEntity && sourceEntitySize <= dromyuq::MAX_HOST_BYTES ? std::string_view(sourceEntity, sourceEntitySize)
                                                                : std::string_view{});

  if (result.decision == dromyuq::Decision::INDETERMINATE) {
    return DROMYUQ_INDETERMINATE;
  }

  *line = result.line;

  switch (result.decision) {
  case dromyuq::Decision::INDETERMINATE:
  case dromyuq::Decision::NO_MATCH:
    break;
  case dromyuq::Decision::BLOCK:
    *decision = DROMYUQ_BLOCK;

    break;
  case dromyuq::Decision::EXCEPTION:
    *decision = DROMYUQ_EXCEPTION;

    break;
  }

  return DROMYUQ_OK;
}

int32_t dromyuqMatchWithSiteAndMethod(const DromYuqRules *rules, const char *scheme, uint32_t schemeSize,
                                      const char *host, uint32_t hostSize, const char *path, uint32_t pathSize,
                                      uint32_t resource, const char *url, uint32_t urlSize, uint32_t party,
                                      const char *sourceHost, uint32_t sourceHostSize, const char *method,
                                      uint32_t methodSize, int32_t *decision, uint32_t *line) noexcept {
  return dromyuqMatchWithSiteAndMethodAndSourceEntity(rules, scheme, schemeSize, host, hostSize, path, pathSize,
                                                      resource, url, urlSize, party, sourceHost, sourceHostSize,
                                                      nullptr, 0, method, methodSize, decision, line);
}
int32_t dromyuqMatchWithSite(const DromYuqRules *rules, const char *scheme, uint32_t schemeSize, const char *host,
                             uint32_t hostSize, const char *path, uint32_t pathSize, uint32_t resource, const char *url,
                             uint32_t urlSize, uint32_t party, const char *sourceHost, uint32_t sourceHostSize,
                             int32_t *decision, uint32_t *line) noexcept {
  return dromyuqMatchWithSiteAndMethod(rules, scheme, schemeSize, host, hostSize, path, pathSize, resource, url,
                                       urlSize, party, sourceHost, sourceHostSize, nullptr, 0, decision, line);
}
