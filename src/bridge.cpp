// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0

#include "dromyuq/abi.h"

#include <cstdint>
#include <span>
#include <string_view>
#include <utility>

import dromyuq.rules;

struct DromYuqRules {
  dromyuq::Ruleset value;
};

uint32_t dromyuqAbiVersion() noexcept { return 1; }

uint32_t dromyuqCosmeticExceptions(const DromYuqRules *rules) noexcept {
  return rules ? rules->value.cosmeticExceptions() : 0;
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

int32_t dromyuqImportFilters(const char *bytes, uint32_t size,
                             uint8_t *dispositions, uint32_t capacity,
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
  return dromyuqMatchWithSite(rules, scheme, schemeSize, host, hostSize, path,
                              pathSize, resource, url, urlSize, party, nullptr,
                              0, decision, line);
}

int32_t dromyuqMatchWithSite(const DromYuqRules *rules, const char *scheme,
                             uint32_t schemeSize, const char *host,
                             uint32_t hostSize, const char *path,
                             uint32_t pathSize, uint32_t resource,
                             const char *url, uint32_t urlSize, uint32_t party,
                             const char *sourceHost, uint32_t sourceHostSize,
                             int32_t *decision, uint32_t *line) noexcept {
  if (decision) {
    *decision = DROMYUQ_NO_MATCH;
  }

  if (line) {
    *line = 0;
  }

  if (!decision || !line || !rules || !scheme || !host || !path ||
      (!url && urlSize != 0) || (!sourceHost && sourceHostSize != 0) ||
      schemeSize == 0 || schemeSize > 5 || hostSize == 0 ||
      hostSize > dromyuq::MAX_HOST_BYTES || pathSize == 0 ||
      pathSize > dromyuq::MAX_PATH_BYTES || party > DROMYUQ_PARTY_THIRD) {
    return DROMYUQ_INVALID;
  }

  static_assert(DROMYUQ_SCRIPT == 1 && DROMYUQ_POPUP == 6 &&
                DROMYUQ_MEDIA == 7 && DROMYUQ_DOCUMENT == 8 &&
                DROMYUQ_FONT == 9 && DROMYUQ_GENERICHIDE == 10 &&
                DROMYUQ_SPECIFICHIDE == dromyuq::SUPPORTED_RESOURCES.size());

  if (resource < DROMYUQ_SCRIPT || resource > DROMYUQ_SPECIFICHIDE) {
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
  const auto result = rules->value.matchRequestWithSite(
    {{scheme, schemeSize}, {host, hostSize}, {path, pathSize}, type}, fullUrl,
    context, source);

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
