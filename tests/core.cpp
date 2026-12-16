// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0

#include <chrono>
#include <cstdint>
#include <cstdlib>
#include <expected>
#include <iostream>
#include <string>
#include <string_view>

import dromyuq.rules;

namespace {

using dromyuq::Decision;
using dromyuq::Resource;
using dromyuq::Ruleset;

void check(bool condition, std::string_view message) {
  if (!condition) {
    std::cerr << message << '\n';
    std::exit(EXIT_FAILURE);
  }
}

Ruleset parse(std::string_view text) {
  auto parsed = Ruleset::parse(text);

  check(parsed.has_value(), "Expected valid input");

  return std::move(*parsed);
}

void expect(const Ruleset &rules, Decision decision, uint32_t line,
            std::string_view host, std::string_view path = "/",
            Resource type = Resource::SCRIPT,
            std::string_view scheme = "http") {
  const auto match = rules.matchRequest({scheme, host, path, type});

  if (match.decision != decision || match.line != line) {
    std::cerr << "Unexpected result for " << scheme << "://" << host << path
              << ": decision " << static_cast<int>(match.decision) << ", line "
              << match.line << '\n';
    std::exit(EXIT_FAILURE);
  }
}

void hosts() {
  const auto rules = parse(" \t! example\r\n\r\n ||Ads.example.test^ \t\n"
                           "||127.0.0.1^\n||localhost^$image");

  expect(rules, Decision::BLOCK, 3, "ads.EXAMPLE.test");
  expect(rules, Decision::BLOCK, 3, "cdn.ads.example.test.");
  expect(rules, Decision::NO_MATCH, 0, "notads.example.test");
  expect(rules, Decision::NO_MATCH, 0, "ads.example.test.other");
  expect(rules, Decision::NO_MATCH, 0, "ads.example.test..");
  expect(rules, Decision::NO_MATCH, 0, "ads.example.test:8080");
  expect(rules, Decision::NO_MATCH, 0, "example.test", "/?to=ads.example.test");
  expect(rules, Decision::BLOCK, 4, "127.0.0.1");
  expect(rules, Decision::NO_MATCH, 0, "sub.127.0.0.1");
  expect(rules, Decision::NO_MATCH, 0, "localhost");
  expect(rules, Decision::BLOCK, 5, "localhost", "/", Resource::IMAGE);
}

void paths() {
  const auto rules = parse("/promo/$script\n@@/promo/ok.js$script\n"
                           "@@/promo/ok.js$script\n/promo/$script\n/asset/");

  expect(rules, Decision::BLOCK, 1, "example.test", "/promo/ad.js");
  expect(rules, Decision::BLOCK, 1, "example.test", "/?to=/promo/ad.js");
  expect(rules, Decision::EXCEPTION, 2, "example.test", "/promo/ok.js?q",
         Resource::SCRIPT, "https");
  expect(rules, Decision::NO_MATCH, 0, "example.test", "/promo/ok.js#q");
  expect(rules, Decision::NO_MATCH, 0, "example.test", "/Promo/ad.js");
  expect(rules, Decision::NO_MATCH, 0, "example.test", "/promo%2Fad.js");
  expect(rules, Decision::NO_MATCH, 0, "example.test", "/promo/pixel.png",
         Resource::IMAGE);
  expect(rules, Decision::NO_MATCH, 0, "example.test", "/promo/ad.js",
         static_cast<Resource>(12));
  expect(rules, Decision::NO_MATCH, 0, "example.test", "/promo/ad.js",
         Resource::SCRIPT, "file");
  expect(rules, Decision::BLOCK, 5, "example.test", "/asset/icon.png",
         Resource::IMAGE);
  expect(parse("@@/promo/ok.js$script\n/promo/$script\n"), Decision::EXCEPTION,
         1, "example.test", "/promo/ok.js");
  expect(parse("/elsewhere/\n"), Decision::NO_MATCH, 0, "example.test",
         "/promo/ad.js");
  expect(parse(""), Decision::NO_MATCH, 0, "example.test", "/promo/ad.js");
}

void invalidRules() {
  for (const std::string_view bad : {"$script",
                                     "@@",
                                     "/",
                                     "||^",
                                     "||example.test",
                                     "||example.test^^",
                                     "||-ads.test^",
                                     "||999.0.0.1^",
                                     "||001.0.0.1^",
                                     "||ads..test^",
                                     "/promo/$",
                                     "/promo/$script,image",
                                     "/promo/$document",
                                     "/prom*o/",
                                     "/bad/#",
                                     "/bad\r",
                                     "/\xC0\x80",
                                     "/\xED\xA0\x80",
                                     "/\xF4\x90\x80\x80",
                                     "/\xE2\x82",
                                     "!\xFF"}) {
    const auto parsed = Ruleset::parse("! note\n" + std::string(bad));

    check(!parsed && parsed.error() == 2, bad);
  }

  const auto embedded = Ruleset::parse(std::string_view("!\0", 2));
  const auto oversized =
    Ruleset::parse(std::string(dromyuq::MAX_RULE_BYTES + 1, '!'));

  check(!embedded && embedded.error() == 1, "Embedded NUL");
  check(!oversized && oversized.error() == 0, "Ruleset byte limit");
  check(Ruleset::parse(std::string(dromyuq::MAX_RULE_BYTES, '!')).has_value(),
        "Exact ruleset byte limit");
  expect(parse("/\xC3\xA9"), Decision::BLOCK, 1, "example.test", "/\xC3\xA9");
}

void byteOrderMark() {
  constexpr std::string_view UTF8_BOM = "\xEF\xBB\xBF";

  const auto rules = parse("\xEF\xBB\xBF"
                           "! UTF-8 file\r\n/promo/$script\r\n"
                           "@@/promo/ok.js$script");

  expect(rules, Decision::BLOCK, 2, "example.test", "/promo/ad.js");
  expect(rules, Decision::EXCEPTION, 3, "example.test", "/promo/ok.js");
  expect(parse(UTF8_BOM), Decision::NO_MATCH, 0, "example.test");
  expect(parse("\xEF\xBB\xBF/promo/$script"), Decision::BLOCK, 1,
         "example.test", "/promo/ad.js");

  const auto invalid = Ruleset::parse("\xEF\xBB\xBF/promo/$unknown");
  const auto utf16 = Ruleset::parse("\xFF\xFE");
  auto atLimit = std::string(UTF8_BOM);

  atLimit.resize(dromyuq::MAX_RULE_BYTES, '!');
  check(Ruleset::parse(atLimit).has_value(),
        "BOM counts toward the byte limit");
  atLimit.push_back('!');

  const auto oversized = Ruleset::parse(atLimit);

  check(!oversized && oversized.error() == 0,
        "BOM must not extend the byte limit");
  check(!invalid && invalid.error() == 1, "BOM must not hide an invalid rule");
  check(!utf16 && utf16.error() == 1, "UTF-16 is outside the rule file format");
}

void sampleCost() {
  using Clock = std::chrono::steady_clock;

  constexpr int PREPARES = 5000;
  constexpr int MATCHES = 100000;

  const std::string_view text = "/promo/$script\n@@/promo/ok.js$script\n";
  const auto start = Clock::now();
  std::uint32_t count = 0;

  for (int index = 0; index < PREPARES; ++index) {
    check(Ruleset::parse(text).has_value(), "Measurement parse");
  }

  const auto ready = Clock::now();
  const auto rules = parse(text);

  for (int index = 0; index < MATCHES; ++index) {
    const auto path = index % 2 == 0 ? "/promo/ad.js" : "/promo/ok.js";

    count +=
      rules.matchRequest({"http", "127.0.0.1", path, Resource::SCRIPT}).line;
  }

  const auto end = Clock::now();
  const std::chrono::duration<double, std::nano> prepareTime = ready - start;
  const std::chrono::duration<double, std::nano> matchTime = end - ready;

  check(count == MATCHES * 3 / 2, "Measurement decisions");
  std::cout << "rules=2 prepare_calls=" << PREPARES
            << " prepare_ns=" << prepareTime.count() / PREPARES
            << " match_calls=" << MATCHES
            << " match_ns=" << matchTime.count() / MATCHES << '\n';
}

} // namespace

int main() {
  hosts();
  paths();
  invalidRules();
  byteOrderMark();
  sampleCost();
}
