// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0

#include <algorithm>
#include <array>
#include <chrono>
#include <cstdint>
#include <cstdlib>
#include <expected>
#include <iostream>
#include <ranges>
#include <source_location>
#include <span>
#include <string>
#include <string_view>
#include <vector>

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
  expect(rules, Decision::NO_MATCH, 0, "example.test", "/promo/ad.js", static_cast<Resource>(255));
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

Ruleset importHosts(std::string_view text,
                    std::vector<std::uint8_t> &dispositions) {
  dispositions.assign(text.size(), 255);

  std::uint32_t lines = 99;
  auto imported = Ruleset::importHosts(text, dispositions, lines);

  check(imported.has_value(), "Expected successful host import");
  dispositions.resize(lines);

  return std::move(*imported);
}

void importedLines() {
  const std::string source = "\xEF\xBB\xBF[Adblock Plus 2.0]\r\n"
                             "! list comment\n\n"
                             "||Ads.Example.test^$script\n"
                             "||example.test^$image\n"
                             "@@||cdn.ads.example.test^$script\n"
                             "||bad.test^$script,image\n"
                             "/promo/$script\n"
                             "site.test##.ad\n"
                             "!#if env_chromium\n"
                             "||conditional.test^\n"
                             "!#if nested\n"
                             "||nested.test^\n"
                             "!#else\n"
                             "@@||conditional.test^\n"
                             "!#endif\n"
                             "!#endif\n"
                             "!#include https://example.test/other.txt\n"
                             "!\xFF\n"
                             "||127.0.0.1^\n"
                             "||ads.example.test^$script\n"
                             "[Adblock Plus 1.1]\n"
                             "[Adblock Plus 1.1 unexpected]\n"
                             "||header-control.test^$script\n";
  std::vector<std::uint8_t> dispositions;
  const auto rules = importHosts(source, dispositions);
  const std::vector<std::uint8_t> expected = {0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 4, 1, 1, 0, 2, 1};

  check(dispositions == expected,
        "Every source line must retain its disposition");
  expect(rules, Decision::BLOCK, 4, "ads.example.test");
  expect(rules, Decision::BLOCK, 4, "sub.ADS.EXAMPLE.test.");
  expect(rules, Decision::EXCEPTION, 6, "cdn.ads.example.test");
  expect(rules, Decision::BLOCK, 5, "example.test", "/", Resource::IMAGE);
  expect(rules, Decision::NO_MATCH, 0, "notads.example.test");
  expect(rules, Decision::NO_MATCH, 0, "ads.example.test.other");
  expect(rules, Decision::NO_MATCH, 0, "conditional.test");
  expect(rules, Decision::NO_MATCH, 0, "nested.test");
  expect(rules, Decision::NO_MATCH, 0, "bad.test");
  expect(rules, Decision::NO_MATCH, 0, "site.test", "/promo/");
  expect(rules, Decision::BLOCK, 20, "127.0.0.1");
  expect(rules, Decision::BLOCK, 24, "header-control.test");
  expect(rules, Decision::NO_MATCH, 0, "sub.127.0.0.1");

  const auto conditional =
    importHosts("!#if false\n!#endif-extra\n||still-conditional.test^\n!#endif\n"
                "||outside.test^\n",
                dispositions);

  check(dispositions == std::vector<std::uint8_t>({3, 3, 3, 3, 1}),
        "Malformed conditional terminators must not expose enclosed rules");
  expect(conditional, Decision::NO_MATCH, 0, "still-conditional.test");
  expect(conditional, Decision::BLOCK, 5, "outside.test");
}

void importBoundaries() {
  std::vector<std::uint8_t> dispositions;
  const auto blocks = importHosts(
    "||example.test^\n||ads.example.test^\n||ads.example.test^", dispositions);

  check(dispositions.size() == 3, "Final line without a newline is classified");
  expect(blocks, Decision::BLOCK, 1, "ads.example.test");

  const auto exceptions = importHosts(
    "||example.test^\n@@||example.test^\n@@||ads.example.test^", dispositions);

  expect(exceptions, Decision::EXCEPTION, 2, "ads.example.test");
  expect(exceptions, Decision::EXCEPTION, 2, "ads.example.test", "/",
         Resource::IMAGE, "https");
  expect(exceptions, Decision::NO_MATCH, 0, "ads.example.test", "/",
         Resource::SCRIPT, "file");

  const auto malformed = importHosts(
    std::string_view("!\0\n!\xFF\n||bad.test^\r", 18), dispositions);

  check(dispositions == std::vector<std::uint8_t>({4, 4, 4}),
        "NUL, invalid UTF-8 and bare CR must be reported");
  expect(malformed, Decision::NO_MATCH, 0, "bad.test");
  expect(importHosts("", dispositions), Decision::NO_MATCH, 0, "example.test");
  check(dispositions.empty(), "Empty import has no physical lines");
  expect(importHosts("\xEF\xBB\xBF", dispositions), Decision::NO_MATCH, 0,
         "example.test");
  check(dispositions == std::vector<std::uint8_t>({0}),
        "A BOM-only input has one ignored physical line");

  std::uint32_t lines = 42;
  auto noCapacity = Ruleset::importHosts("\n", {}, lines);

  check(!noCapacity && lines == 0,
        "Import rejects insufficient report storage");

  std::string full(dromyuq::MAX_IMPORT_BYTES, '!');

  check(importHosts(full, dispositions)
            .matchRequest({"http", "example.test", "/", Resource::SCRIPT})
            .line == 0,
        "Exact import byte limit is accepted");
  full.push_back('!');

  const auto oversized = Ruleset::importHosts(full, {}, lines);

  check(!oversized && lines == 0,
        "Import byte limit is enforced before parsing");

  const auto excessLines = Ruleset::importHosts(
    std::string(dromyuq::MAX_IMPORT_LINES + 1, '\n'), {}, lines);

  check(!excessLines && lines == 0, "Import physical line limit is enforced");
}

void importedIndex() {
  constexpr std::uint32_t RULE_COUNT = 20000;

  std::string source;

  for (std::uint32_t index = 0; index < RULE_COUNT; ++index) {
    source += "||host" + std::to_string(index) + ".example.test^$script\n";
  }

  std::vector<std::uint8_t> dispositions;
  const auto rules = importHosts(source, dispositions);

  check(source.size() > dromyuq::MAX_RULE_BYTES &&
          dispositions.size() == RULE_COUNT,
        "Imported lists can exceed the strict manual-file limit");
  expect(rules, Decision::BLOCK, RULE_COUNT, "host19999.example.test");
  expect(rules, Decision::BLOCK, RULE_COUNT, "sub.HOST19999.example.test");
  expect(rules, Decision::NO_MATCH, 0, "unlisted.example.test");
  expect(rules, Decision::NO_MATCH, 0, "host19999.example.test", "/",
         Resource::IMAGE);
}

Ruleset importFilters(std::string_view text,
                      std::vector<std::uint8_t> &dispositions) {
  dispositions.assign(text.size(), 255);

  std::uint32_t lines = 99;
  auto imported = Ruleset::importFilters(text, dispositions, lines);

  check(imported.has_value(), "Expected successful contextual filter import");
  dispositions.resize(lines);

  return std::move(*imported);
}

void checkContextMatch(dromyuq::Match match, Decision decision, uint32_t line,
                       std::string_view url, dromyuq::Party party,
                       std::string_view host, Resource resource,
                       std::string_view sourceHost,
                       const std::source_location &location) {
  if (match.decision == decision && match.line == line) {
    return;
  }

  std::cerr << location.function_name() << ':' << location.line() << " url=\""
            << url << "\" host=\"" << host << "\" source=\"" << sourceHost
            << "\" resource=" << static_cast<int>(resource)
            << " party=" << static_cast<int>(party)
            << " expected={decision=" << static_cast<int>(decision)
            << ",line=" << line
            << "} got={decision=" << static_cast<int>(match.decision)
            << ",line=" << match.line << "}\n";
  check(false, "Unexpected contextual match decision or line");
}

void expectSite(
  const Ruleset &rules, Decision decision, uint32_t line, std::string_view url,
  dromyuq::Party party, std::string_view sourceHost,
  std::string_view host = "site.test", Resource resource = Resource::SCRIPT,
  const std::source_location &location = std::source_location::current()) {
  std::string_view scheme = "https";
  std::string websocketUrl;

  if (resource == Resource::WEBSOCKET) {
    scheme = "wss";
    if (url.starts_with("https://")) {
      websocketUrl = std::string(scheme) + std::string(url.substr(5));
      url = websocketUrl;
    }
  }

  const auto match = sourceHost.empty()
                       ? rules.matchRequestWithContext({scheme, host, "/asset.js", resource}, url, party)
                       : rules.matchRequestWithSite({scheme, host, "/asset.js", resource}, url, party, sourceHost);

  checkContextMatch(match, decision, line, url, party, host, resource,
                    sourceHost, location);
}

void expectContext(const Ruleset &rules, Decision decision, uint32_t line, std::string_view url, dromyuq::Party party,
                   std::string_view host = "site.test", Resource resource = Resource::SCRIPT,
                   const std::source_location &location = std::source_location::current()) {
  expectSite(rules, decision, line, url, party, {}, host, resource, location);
}

void contextualFilters() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "! source\n&rb=&uuid=$third-party\n"
    "||images.test^$image,third-party\n/other.js$third-party,script\n"
    "@@&rb=&uuid=allowed$script,third-party\n",
    dispositions);

  check(dispositions == std::vector<std::uint8_t>({0, 1, 1, 1, 1}),
        "Contextual modifiers in either order must import");
  expectContext(rules, Decision::BLOCK, 2,
                "https://site.test/asset.js?x&rb=&uuid=", Party::THIRD);
  expectContext(rules, Decision::BLOCK, 2,
                "https://site.test/asset.js?x&RB=&UUID=", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://site.test/asset.js?x&rb=&uuid=", Party::FIRST);
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://site.test/asset.js?x&rb=&uuid=", Party::UNKNOWN);
  expectContext(rules, Decision::EXCEPTION, 5,
                "https://site.test/asset.js?x&rb=&uuid=allowed", Party::THIRD);
  expectContext(rules, Decision::BLOCK, 3, {}, Party::THIRD, "images.test",
                Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0, {}, Party::FIRST, "images.test",
                Resource::IMAGE);
  expectContext(rules, Decision::BLOCK, 4, "https://site.test/OTHER.JS",
                Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/OTHER.JS",
                Party::THIRD, "site.test", Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/other.js#x",
                Party::THIRD);

  const auto legacy = importHosts(
    "&rb=&uuid=$third-party\n||images.test^$third-party\n", dispositions);

  check(dispositions == std::vector<std::uint8_t>({2, 2}),
        "Legacy host import must not accept contextual syntax");
  expect(legacy, Decision::NO_MATCH, 0, "images.test");
  expect(rules, Decision::NO_MATCH, 0, "images.test", "/", Resource::IMAGE);
}

void conditionalImports() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules =
    importFilters("\xEF\xBB\xBF!#if env_legacy && ext_ublock\r\n"
                  "||active.test^$script\r\n!#else\r\n||inactive.test^$script\r\n!#endif\r\n"
                  "!#if unknown_token\n||unknown-a.test^$script\n!#else\n||unknown-b.test^$script\n!#endif\n"
                  "!#if cap_unknown\n||cap.test^$script\n!#else\n||fallback.test^$script\n!#endif\n"
                  "!#if env_legacy &&\n||malformed.test^$script\n!#else\n||also-malformed.test^$script\n!#endif\n"
                  "!#if false\n||active.test^$script,badfilter\n!#endif\n",
                  dispositions);
  expectContext(rules, Decision::BLOCK, 2, "https://active.test/", Party::THIRD, "active.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://inactive.test/", Party::THIRD, "inactive.test");
  expectContext(rules, Decision::BLOCK, 7, "https://unknown-a.test/", Party::THIRD, "unknown-a.test");
  expectContext(rules, Decision::BLOCK, 9, "https://unknown-b.test/", Party::THIRD, "unknown-b.test");
  expectContext(rules, Decision::BLOCK, 14, "https://fallback.test/", Party::THIRD, "fallback.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://malformed.test/", Party::THIRD, "malformed.test");
  check(dispositions[21] == 3, "Inactive cancellation remains a directive disposition");

  for (const auto &[condition, expected] :
       std::array{std::pair{"unknown || false", std::array<std::uint8_t, 2>{3, 1}},
                  std::pair{"unknown || env_legacy", std::array<std::uint8_t, 2>{1, 3}},
                  std::pair{"unknown && false", std::array<std::uint8_t, 2>{1, 1}},
                  std::pair{"env_legacy && unknown || false", std::array<std::uint8_t, 2>{1, 1}},
                  std::pair{"false && unknown || env_legacy", std::array<std::uint8_t, 2>{1, 1}}}) {
    importFilters(std::string("!#if ") + condition + "\n||a.test^$script\n!#else\n||b.test^$script\n!#endif\n",
                  dispositions);
    check(dispositions[1] == expected[0] && dispositions[3] == expected[1],
          "Unknown expressions preserve left-to-right short circuit behavior");
  }

  std::string nested;
  for (std::size_t index = 0; index < 65; ++index)
    nested += "!#if env_legacy\n";
  nested += "||hidden.test^$script\n!#endif\n||visible.test^$script\n";
  for (std::size_t index = 0; index < 64; ++index)
    nested += "!#endif\n";
  const auto bounded = importFilters(nested, dispositions);
  expectContext(bounded, Decision::NO_MATCH, 0, "https://hidden.test/", Party::THIRD, "hidden.test");
  expectContext(bounded, Decision::BLOCK, 68, "https://visible.test/", Party::THIRD, "visible.test");
}

void regexImportFilters() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    R"(/ad[0-9]+\.js(?:\?|$)/$script,third-party
@@/ad42\.js(?:\?|$)/$script,domain=example.test
/path/asset$script
/unsupported(?=x)/$script
/abc/$script,badfilter
/abc/$script,match-case,match-case
)",
    dispositions);

  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 2, 2, 2}),
        "Regex imports preserve scope and reject unsupported syntax");
  expectContext(rules, Decision::BLOCK, 1, "https://site.test/ad12.js?x",
                Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/ad12.js?x",
                Party::FIRST);
  expectSite(rules, Decision::EXCEPTION, 2, "https://site.test/ad42.js",
             Party::THIRD, "example.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/adxx.js",
                Party::THIRD);
  expectContext(rules, Decision::BLOCK, 3, "https://site.test/path/asset",
                Party::UNKNOWN);

  const auto missingUrl = importFilters(
    "||site.test^$script\n@@/ad[0-9]+/$script,domain=example.test\n",
    dispositions);
  const dromyuq::Request request{"https", "site.test", "/asset",
                                 Resource::SCRIPT};
  const auto absent = missingUrl.matchRequestWithSite(
    request, {}, Party::UNKNOWN, "example.test");
  check(absent.decision == Decision::INDETERMINATE && absent.line == 0,
        "An unavailable URL cannot bypass an eligible regex exception");
  const auto oversized = missingUrl.matchRequestWithSite(
    request, std::string(dromyuq::MAX_URL_BYTES + 1, 'a'), Party::UNKNOWN,
    "example.test");
  check(oversized.decision == Decision::INDETERMINATE && oversized.line == 0,
        "An oversized URL cannot bypass an eligible regex exception");
  const auto unrelated =
    missingUrl.matchRequestWithSite(request, {}, Party::UNKNOWN, "other.test");
  check(unrelated.decision == Decision::BLOCK && unrelated.line == 1,
        "An unselected scope retains ordinary host matching");
  const auto onlyBlock =
    importFilters("||site.test^$script\n/ad[0-9]+/$script\n", dispositions);
  const auto fallback =
    onlyBlock.matchRequestWithContext(request, {}, Party::UNKNOWN);
  check(fallback.decision == Decision::BLOCK && fallback.line == 1,
        "An unavailable URL preserves matching when regex rules only block");

  std::string mixedScopes;
  for (std::size_t index = 0; index < dromyuq::MAX_REGEX_RULES; ++index) {
    mixedScopes += index % 2 == 0
                     ? "/bounded[0-9]+/$script\n"
                     : "/bounded[0-9]+/$script,domain=example.test\n";
  }
  mixedScopes += "/over[0-9]+/$script,domain=example.test\n";
  importFilters(mixedScopes, dispositions);
  check(dispositions.size() == dromyuq::MAX_REGEX_RULES + 1 &&
          std::ranges::count(dispositions, 1) == dromyuq::MAX_REGEX_RULES &&
          dispositions.back() == 5,
        "Regex rule limit is shared by global and scoped rules");

  std::string largePrograms;
  for (std::size_t index = 0; index < 32; ++index) {
    largePrograms += index % 2 == 0 ? "/a{200}/$script\n"
                                    : "/a{200}/$script,domain=example.test\n";
  }
  importFilters(largePrograms, dispositions);
  check(dispositions.size() == 32 && dispositions.front() == 1 &&
          std::ranges::count(dispositions, 5) > 0,
        "Regex compiled-state limit is shared by global and scoped rules");

  std::string expensiveRules;
  for (std::size_t index = 0; index < 64; ++index) {
    expensiveRules += "/(a|aa)*z/$script\n";
  }
  const auto costly =
    importFilters(expensiveRules + "/asset$script\n", dispositions);
  const auto longUrl = "https://site.test/asset" + std::string(16000, 'a');
  const auto exhausted = costly.matchRequestWithContext(
    {"https", "site.test", "/asset", Resource::SCRIPT}, longUrl,
    Party::UNKNOWN);
  check(exhausted.decision == Decision::INDETERMINATE && exhausted.line == 0,
        "An incomplete regex scan cannot apply a static block");

  const auto allowed =
    importFilters(expensiveRules + "@@/asset$script\n", dispositions);
  const auto exception = allowed.matchRequestWithContext(
    {"https", "site.test", "/asset", Resource::SCRIPT}, longUrl,
    Party::UNKNOWN);
  check(exception.decision == Decision::EXCEPTION,
        "A known exception remains effective when regex matching exhausts its "
        "budget");

  const auto priority = importFilters(
    expensiveRules + "@@/asset$script\n/asset$script,important\n", dispositions);
  const auto important = priority.matchRequestWithContext(
    {"https", "site.test", "/asset", Resource::SCRIPT}, longUrl, Party::UNKNOWN);

  check(important.decision == Decision::BLOCK && important.line == 66 &&
          important.important,
        "A proven important block cannot be overturned by untested regex exceptions");
}

void popupRegexFilters() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    R"(/^https?:\/\/(35|104)\.(\d){1,3}\.(\d){1,3}\.(\d){1,3}\//$popup,third-party
/^https?:\/\/146\.59\.211\.(\d){1,3}.*/$popup,third-party
/^https?:\/\/.*\.(club|xyz|top|casa)\//$popup,domain=owner.test
@@/^https?:\/\/safe\.club\//$popup,domain=owner.test
/abc/$popup,script
/abc/$document
/abc/$popup,badfilter
)", dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 1, 2, 1, 2}),
        "Regex navigation rules require a supported explicit resource");
  expectSite(rules, Decision::BLOCK, 1, "https://35.1.2.3/", Party::THIRD, "else.test", "35.1.2.3",
             Resource::POPUP);
  expectSite(rules, Decision::NO_MATCH, 0, "https://35.1.2.3/", Party::FIRST, "else.test", "35.1.2.3",
             Resource::POPUP);
  const auto http = rules.matchRequestWithSite({"http", "146.59.211.17", "/path", Resource::POPUP},
                                              "http://146.59.211.17/path", Party::THIRD, "else.test");
  check(http.decision == Decision::BLOCK && http.line == 2, "Popup regexes recognize an HTTP request with an IP host");
  expectSite(rules, Decision::BLOCK, 3, "https://asset.club/", Party::THIRD, "owner.test", "asset.club",
             Resource::POPUP);
  expectSite(rules, Decision::EXCEPTION, 4, "https://safe.club/", Party::THIRD, "owner.test", "safe.club",
             Resource::POPUP);
  expectSite(rules, Decision::NO_MATCH, 0, "https://asset.club/", Party::THIRD, "other.test", "asset.club",
             Resource::POPUP);
  expectSite(rules, Decision::NO_MATCH, 0, "https://asset.club/", Party::THIRD, "owner.test", "asset.club",
             Resource::SCRIPT);

  std::string source = "/popup[0-9]+/$popup\n";
  for (std::size_t index = 0; index < dromyuq::MAX_REGEX_RULES; ++index) {
    source += "/legacy[0-9]+/$script\n";
  }
  importFilters(source, dispositions);
  check(dispositions.front() == 5 && dispositions.back() == 1,
        "Popup regexes cannot displace previously supported regex rules");
}

void documentRegexFilters() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    R"(/\/?h=[a-f0-9]{32}&z=\d+$/$doc
@@/\/safe\?h=/$document
/\/cancelled\?h=/$document
/\/cancelled\?h=/$doc,badfilter
/marker/$doc,frame
/marker/$~doc
/marker/$doc,domain=site.test
)",
    dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 7, 8, 2, 2, 2}),
        "Explicit document regexes retain exact cancellation and report unsupported combinations");

  expectSite(rules, Decision::BLOCK, 1, "https://site.test/watch?h=0123456789abcdef0123456789abcdef&z=7", Party::FIRST,
             "site.test", "site.test", Resource::DOCUMENT);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/watch?h=0123456789abcdef0123456789abcdef&z=7",
             Party::FIRST, "site.test", "site.test", Resource::SUBDOCUMENT);
  expectSite(rules, Decision::EXCEPTION, 2, "https://site.test/safe?h=0123456789abcdef0123456789abcdef&z=7",
             Party::FIRST, "site.test", "site.test", Resource::DOCUMENT);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/cancelled?h=7", Party::FIRST, "site.test", "site.test",
             Resource::DOCUMENT);

  std::string source = "/document[0-9]+/$doc\n";

  for (std::size_t index = 0; index < dromyuq::MAX_REGEX_RULES; ++index) {
    source += "/legacy[0-9]+/$script\n";
  }

  importFilters(source, dispositions);
  check(dispositions.front() == 5 && dispositions.back() == 1,
        "Document regexes use only the capacity remaining after existing regex rules");

  const auto full = importFilters(source + "@@/document7/$document\n", dispositions);
  check(dispositions.front() == 5 && dispositions.back() == 5,
        "When a document exception cannot fit, its corresponding block is withheld");
  expectSite(full, Decision::NO_MATCH, 0, "https://site.test/document7", Party::FIRST, "site.test", "site.test",
             Resource::DOCUMENT);

  source.resize(source.size() - std::string_view("/legacy[0-9]+/$script\n").size());
  source += "@@/document7/$document\n";
  const auto lastSlot = importFilters(source, dispositions);
  check(dispositions.front() == 5 && dispositions.back() == 1,
        "The last available regex slot belongs to the document exception");
  expectSite(lastSlot, Decision::EXCEPTION, dromyuq::MAX_REGEX_RULES + 1, "https://site.test/document7", Party::FIRST,
             "site.test", "site.test", Resource::DOCUMENT);

  for (const auto exception : {"@@/document(?=7)/$doc\n", "@@/(^)?document7/$doc\n"}) {
    const auto unknownException = importFilters(std::string("/document[0-9]+/$doc\n") + exception, dispositions);
    expectSite(unknownException, Decision::NO_MATCH, 0, "https://site.test/document7", Party::FIRST, "site.test",
               "site.test", Resource::DOCUMENT);
  }

  const auto cancelledException =
    importFilters("/document[0-9]+/$doc\n@@/document(?=7)/$doc\n@@/document(?=7)/$document,badfilter\n", dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 7, 8}),
        "An exact cancellation removes the exception before regex compilation");
  expectSite(cancelledException, Decision::BLOCK, 1, "https://site.test/document7", Party::FIRST, "site.test",
             "site.test", Resource::DOCUMENT);
}

void destinationDocumentRegexFilters() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    R"(/^https:\/\/[a-z0-9-]{7,}\.[a-z]{3,6}\/challenge\/(?:movie|show|episode)\/[\/a-z0-9-]+$/$doc,match-case,to=~edu|~gov
/^https:\/\/[a-z0-9-]{7,}\.[a-z]{3,6}\/(?:load|register)\/(?:movie|show|episode)\/)"
    R"([0-9]+(?:\/[0-9]{1,2}){0,2}\/?\?[a-z]+=[a-zA-Z0-9%&]+(?:&[a-z]+=[0-9a-z]+)?$/$doc,match-case,to=~edu|~gov
@@/\/challenge\/movie\/safe$/$document,match-case,to=fictional.test
/\/drop$/$document,match-case,to=~edu|~gov
/\/drop$/$doc,match-case,to=~GOV|~EDU,badfilter
/\/Kept$/$doc,match-case,to=fictional.test
/\/Kept$/$document,to=fictional.test,badfilter
/\/Kept$/$doc,match-case,to=other.test,badfilter
/\/CaseOnly$/$doc,match-case
/\/hostonly$/$doc,to=fictional.test
)",
    dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 7, 8, 1, 8, 8, 1, 1}),
        "Exact destination and case are part of document regex cancellation identity");
  expectSite(rules, Decision::BLOCK, 1, "https://fictional.test/challenge/movie/a-7", Party::FIRST, "fictional.test",
             "fictional.test", Resource::DOCUMENT);
  expectSite(rules, Decision::BLOCK, 2, "https://fictional.test/register/show/123/6/71/?name=Ab2&value=b1",
             Party::FIRST, "fictional.test", "fictional.test", Resource::DOCUMENT);
  expectSite(rules, Decision::EXCEPTION, 3, "https://fictional.test/challenge/movie/safe", Party::FIRST,
             "fictional.test", "fictional.test", Resource::DOCUMENT);
  expectSite(rules, Decision::BLOCK, 1, "https://fictional.govx/challenge/movie/a-7", Party::FIRST, "fictional.govx",
             "fictional.govx", Resource::DOCUMENT);
  for (std::string_view host : {"fictional.edu", "fictional.gov"}) {
    expectSite(rules, Decision::NO_MATCH, 0, "https://" + std::string(host) + "/challenge/movie/a-7", Party::FIRST,
               host, host, Resource::DOCUMENT);
  }
  expectSite(rules, Decision::NO_MATCH, 0, "https://fictional.test/challenge/movie/A-7", Party::FIRST, "fictional.test",
             "fictional.test", Resource::DOCUMENT);
  expectSite(rules, Decision::NO_MATCH, 0, "https://fictional.test/challenge/movie/a-7", Party::FIRST, "fictional.test",
             "fictional.test", Resource::SUBDOCUMENT);
  expectSite(rules, Decision::NO_MATCH, 0, "https://fictional.test/drop", Party::FIRST, "fictional.test",
             "fictional.test", Resource::DOCUMENT);
  expectSite(rules, Decision::BLOCK, 6, "https://fictional.test/Kept", Party::FIRST, "fictional.test", "fictional.test",
             Resource::DOCUMENT);
  expectSite(rules, Decision::BLOCK, 9, "https://fictional.test/CaseOnly", Party::FIRST, "fictional.test",
             "fictional.test", Resource::DOCUMENT);
  expectSite(rules, Decision::BLOCK, 10, "https://fictional.test/HOSTONLY", Party::FIRST, "fictional.test",
             "fictional.test", Resource::DOCUMENT);

  std::string filled = "/\\/overlap$/$doc\n/\\/caseSensitive$/$doc,match-case\n";
  for (std::size_t index = 0; index < dromyuq::MAX_SOURCE_SCOPES; ++index) {
    filled += "/asset.js$script,from=source" + std::to_string(index) + ".test\n";
  }
  const auto withheld = importFilters(filled + "@@/\\/overlap$/$doc,match-case,to=fictional.test\n", dispositions);
  check(dispositions.front() == 1 && dispositions[1] == 5 && dispositions.back() == 5,
        "Scope exhaustion retains legacy admission and withholds new document blocks");
  expectSite(withheld, Decision::INDETERMINATE, 0, "https://fictional.test/overlap", Party::FIRST, "fictional.test",
             "fictional.test", Resource::DOCUMENT);
}

void regexMatchCase() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    R"(/ABC[0-9]+/$script,match-case,third-party
@@/ABC42/$script,match-case,domain=example.test
/plain$match-case
||site.test^$match-case
/abc/$match-case,match-case
/abc/$match-case,badfilter
/abc/$badfilter,match-case
/xyz/$~match-case
/abc/$match-case=1
)",
    dispositions);

  check(dispositions == std::vector<std::uint8_t>({1, 1, 2, 2, 2, 2, 2, 2, 2}),
        "Match-case is accepted once only on regex rules");
  expectContext(rules, Decision::BLOCK, 1, "https://site.test/ABC41",
                Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/abc41",
                Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/ABC41",
                Party::FIRST);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/ABC41",
                Party::THIRD, "site.test", Resource::IMAGE);
  expectSite(rules, Decision::EXCEPTION, 2, "https://site.test/ABC42",
             Party::THIRD, "example.test");
  expectSite(rules, Decision::BLOCK, 1, "https://site.test/ABC42", Party::THIRD,
             "other.test");
}

void contextualPriority() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules =
    importFilters("/asset.js$third-party\n/dir/asset.js$script\n"
                  "@@/asset.js?allow$third-party\n||site.test^$image\n",
                  dispositions);

  expectContext(rules, Decision::BLOCK, 1, "https://site.test/dir/asset.js",
                Party::THIRD);
  expectContext(rules, Decision::BLOCK, 2, "https://site.test/dir/asset.js",
                Party::FIRST);
  expectContext(rules, Decision::BLOCK, 2, "https://site.test/dir/asset.js",
                Party::UNKNOWN);
  expectContext(rules, Decision::EXCEPTION, 3,
                "https://site.test/dir/asset.js?allow", Party::THIRD);

  const auto hostFirst =
    importFilters("||site.test^\n/asset.js\n@@/asset.js?allow\n", dispositions);

  expectContext(hostFirst, Decision::BLOCK, 1, "https://site.test/asset.js",
                Party::UNKNOWN);
  expectContext(hostFirst, Decision::EXCEPTION, 3,
                "https://site.test/asset.js?allow", Party::UNKNOWN);
  expectContext(hostFirst, Decision::BLOCK, 1,
                std::string(dromyuq::MAX_URL_BYTES + 1, 'x'), Party::THIRD);

  const auto fragmentFirst = importFilters(
    "/asset.js\n||site.test^\n@@||site.test^$image\n", dispositions);

  expectContext(fragmentFirst, Decision::BLOCK, 1, "https://site.test/asset.js",
                Party::UNKNOWN);
  expectContext(fragmentFirst, Decision::EXCEPTION, 3,
                "https://site.test/asset.js", Party::THIRD, "site.test",
                Resource::IMAGE);
  expect(fragmentFirst, Decision::BLOCK, 2, "site.test");
}

void subdocumentFilters() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules =
    importFilters("! frames\n&subaffid=%$subdocument,third-party\n"
                  "||frame.test^$third-party,subdocument\n"
                  "@@&subaffid=%25allowed$third-party,subdocument\n",
                  dispositions);

  check(dispositions == std::vector<std::uint8_t>({0, 1, 1, 1}),
        "Explicit subdocument modifiers in either order must import");
  expectContext(rules, Decision::BLOCK, 2,
                "https://site.test/frame?x&subaffid=%25", Party::THIRD,
                "site.test", Resource::SUBDOCUMENT);
  expectContext(rules, Decision::BLOCK, 2,
                "https://site.test/frame?x&SUBAFFID=%2F", Party::THIRD,
                "site.test", Resource::SUBDOCUMENT);
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://site.test/frame?x&subaffid=%25", Party::FIRST,
                "site.test", Resource::SUBDOCUMENT);
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://site.test/frame?x&subaffid=%25", Party::UNKNOWN,
                "site.test", Resource::SUBDOCUMENT);
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://site.test/frame?x&subaffid=%25", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://site.test/frame?x&subaffid=%25", Party::THIRD,
                "site.test", Resource::IMAGE);
  expectContext(rules, Decision::EXCEPTION, 4,
                "https://site.test/frame?x&subaffid=%25allowed", Party::THIRD,
                "site.test", Resource::SUBDOCUMENT);
  expectContext(rules, Decision::BLOCK, 3, {}, Party::THIRD, "frame.test",
                Resource::SUBDOCUMENT);
  expectContext(rules, Decision::NO_MATCH, 0, {}, Party::UNKNOWN, "frame.test",
                Resource::SUBDOCUMENT);
  expect(rules, Decision::NO_MATCH, 0, "frame.test", "/",
         Resource::SUBDOCUMENT);

  const auto unqualified = importFilters(
    "||site.test^\n&subaffid=%\n||other.test^$third-party\n", dispositions);

  expectContext(unqualified, Decision::NO_MATCH, 0,
                "https://site.test/frame?x&subaffid=%25", Party::THIRD,
                "site.test", Resource::SUBDOCUMENT);
  expectContext(unqualified, Decision::BLOCK, 1,
                "https://site.test/frame?x&subaffid=%25", Party::THIRD);
  expectContext(unqualified, Decision::BLOCK, 1,
                "https://site.test/frame?x&subaffid=%25", Party::THIRD,
                "site.test", Resource::IMAGE);
  expectContext(unqualified, Decision::NO_MATCH, 0, {}, Party::THIRD,
                "other.test", Resource::SUBDOCUMENT);

  const auto qualified =
    importFilters("||site.test^$subdocument\n&subaffid=%$subdocument\n"
                  "@@||site.test^$subdocument,third-party\n",
                  dispositions);

  expectContext(qualified, Decision::BLOCK, 1,
                "https://site.test/frame?x&subaffid=%25", Party::FIRST,
                "site.test", Resource::SUBDOCUMENT);
  expectContext(qualified, Decision::BLOCK, 1,
                "https://site.test/frame?x&subaffid=%25", Party::UNKNOWN,
                "site.test", Resource::SUBDOCUMENT);
  expectContext(qualified, Decision::EXCEPTION, 3,
                "https://site.test/frame?x&subaffid=%25", Party::THIRD,
                "site.test", Resource::SUBDOCUMENT);

  const auto invalid = importFilters("&subaffid=%$script,subdocument,\n"
                                     "||site.test^$subdocument,unknown-type\n"
                                     "&subaffid=%$subdocument,subdocument\n",
                                     dispositions);

  check(dispositions == std::vector<std::uint8_t>({2, 2, 2}),
        "A frame restriction must not be dropped from incompatible options");
  expectContext(invalid, Decision::NO_MATCH, 0,
                "https://site.test/frame?x&subaffid=%25", Party::THIRD,
                "site.test", Resource::SUBDOCUMENT);

  const auto legacy = importHosts(
    "||site.test^$subdocument\n&subaffid=%$subdocument,third-party\n",
    dispositions);

  check(dispositions == std::vector<std::uint8_t>({2, 2}),
        "Legacy host import continues to skip frame syntax");
  check(!Ruleset::parse("||site.test^$subdocument"),
        "Manual rule syntax remains unchanged");
  expectContext(legacy, Decision::NO_MATCH, 0,
                "https://site.test/frame?x&subaffid=%25", Party::THIRD,
                "site.test", Resource::SUBDOCUMENT);
}

void contextualGrammarAndLimits() {
  std::vector<std::uint8_t> dispositions;
  const auto unsupported = importFilters(
    "token\n/promo(?=x)/\n/ad(?<=x)/\n||bad.test^$third-party,third-party\n"
    "/x.js$script,unknown-type\n&x=$~unknown-party\n&&?\n"
    "!#if false\n&rb=&uuid=$third-party\n!#endif\n",
    dispositions);

  check(dispositions ==
          std::vector<std::uint8_t>({2, 2, 2, 2, 2, 2, 2, 3, 3, 3}),
        "Ambiguous, unsupported and conditional patterns must be skipped");
  expectContext(
    unsupported, Decision::NO_MATCH, 0,
    "https://site.test/asset.js?x&rb=&uuid=", dromyuq::Party::THIRD);

  const auto longPattern = "/" + std::string(dromyuq::MAX_FRAGMENT_BYTES, 'a');
  const auto tooLong = importFilters(longPattern, dispositions);

  check(dispositions == std::vector<std::uint8_t>({5}),
        "Per-pattern index budget has a distinct disposition");
  expectContext(tooLong, Decision::NO_MATCH, 0, "https://site.test/asset.js",
                dromyuq::Party::THIRD);

  const auto pattern = "/" + std::string(dromyuq::MAX_FRAGMENT_BYTES - 1, 'a');
  std::string source;

  for (std::size_t bytes = 0; bytes <= dromyuq::MAX_FRAGMENT_INDEX_BYTES;
       bytes += pattern.size()) {
    source += pattern + '\n';
  }

  const auto indexed = importFilters(source, dispositions);

  check(dispositions.size() == 65 && dispositions[63] == 1 &&
          dispositions[64] == 5,
        "Combined fragment budget must be bounded and reported");
  expectContext(indexed, Decision::BLOCK, 1, "https://site.test" + pattern,
                dromyuq::Party::UNKNOWN);

  source.clear();

  constexpr std::uint32_t FRAGMENT_COUNT = 4000;

  for (std::uint32_t index = 0; index < FRAGMENT_COUNT; ++index) {
    source += "/campaign-" + std::to_string(index) + ".js$third-party\n";
  }

  const auto many = importFilters(source, dispositions);

  check(
    dispositions.size() == FRAGMENT_COUNT &&
      std::ranges::all_of(dispositions, [](auto value) { return value == 1; }),
    "A large literal set must import into the bounded index");
  expectContext(many, Decision::BLOCK, FRAGMENT_COUNT,
                "https://site.test/campaign-3999.js", dromyuq::Party::THIRD);
  expectContext(many, Decision::NO_MATCH, 0, "https://site.test/absent.js",
                dromyuq::Party::THIRD);
}

void stylesheetExclusionFilters() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules =
    importFilters("! EasyList literal\n-ad-manager/$~stylesheet\n"
                  "@@-ad-manager/allowed$~stylesheet\n",
                  dispositions);

  check(dispositions == std::vector<std::uint8_t>({0, 1, 1}),
        "The exact stylesheet-excluding literal and its exception must import");

  for (const auto resource :
       {Resource::SCRIPT, Resource::IMAGE, Resource::SUBDOCUMENT,
        Resource::XMLHTTPREQUEST}) {
    expectContext(rules, Decision::BLOCK, 2,
                  "https://site.test/vendor-ad-manager/asset", Party::FIRST,
                  "site.test", resource);
    expectContext(rules, Decision::BLOCK, 2,
                  "https://site.test/VENDOR-AD-MANAGER/asset", Party::UNKNOWN,
                  "site.test", resource);
    expectContext(rules, Decision::EXCEPTION, 3,
                  "https://site.test/vendor-ad-manager/allowed", Party::THIRD,
                  "site.test", resource);
  }

  expectContext(rules, Decision::NO_MATCH, 0,
                "https://site.test/vendor-ad-manager2/asset", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://site.test/vendor-ad-manager%2Fasset", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://site.test/vendor-ad-manager/asset.css", Party::THIRD,
                "site.test", Resource::STYLESHEET);
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://site.test/vendor-ad-manager/document", Party::THIRD,
                "site.test", static_cast<Resource>(5));

  const auto gated = importFilters("-ad-manager/$third-party,~stylesheet\n"
                                   "||frame.test^$~stylesheet,third-party\n",
                                   dispositions);

  check(dispositions == std::vector<std::uint8_t>({1, 1}),
        "Third-party and stylesheet exclusion may appear in either order");

  for (const auto resource :
       {Resource::SCRIPT, Resource::IMAGE, Resource::SUBDOCUMENT,
        Resource::XMLHTTPREQUEST}) {
    expectContext(gated, Decision::BLOCK, 1,
                  "https://site.test/vendor-ad-manager/asset", Party::THIRD,
                  "site.test", resource);
    expectContext(gated, Decision::NO_MATCH, 0,
                  "https://site.test/vendor-ad-manager/asset", Party::FIRST,
                  "site.test", resource);
    expectContext(gated, Decision::NO_MATCH, 0,
                  "https://site.test/vendor-ad-manager/asset", Party::UNKNOWN,
                  "site.test", resource);
    expectContext(gated, Decision::BLOCK, 2, {}, Party::THIRD, "frame.test",
                  resource);
  }

  const auto unqualified = importFilters("-ad-manager/", dispositions);

  expectContext(unqualified, Decision::BLOCK, 1,
                "https://site.test/vendor-ad-manager/asset", Party::THIRD);
  expectContext(unqualified, Decision::NO_MATCH, 0,
                "https://site.test/vendor-ad-manager/frame", Party::THIRD,
                "site.test", Resource::SUBDOCUMENT);

  const auto unsupported = importFilters(
    "-ad-manager/$~stylesheet,unknown-type\n-ad-manager/$image,~unknown-type\n"
    "-ad-manager/$~stylesheet,subdocument,\n"
    "-ad-manager/$~stylesheet,~stylesheet\n"
    "-ad-manager/$~\n"
    "admanager\nexample.test\n/ad-manager(?=x)/\n"
    "-ad-manager/##.advert\n-ad-manager\\/\n",
    dispositions);

  check(dispositions == std::vector<std::uint8_t>(10, 2),
        "Incompatible options and ambiguous pattern syntax must stay skipped");
  expectContext(unsupported, Decision::NO_MATCH, 0,
                "https://site.test/vendor-ad-manager/asset", Party::THIRD);

  const auto legacy = importHosts(
    "-ad-manager/$~stylesheet\n||site.test^$~stylesheet\n", dispositions);

  check(dispositions == std::vector<std::uint8_t>({2, 2}),
        "Legacy host import continues to reject stylesheet exclusion");
  check(!Ruleset::parse("||site.test^$~stylesheet") &&
          !Ruleset::parse("-ad-manager/$~stylesheet"),
        "Manual rule syntax remains unchanged");
  expectContext(legacy, Decision::NO_MATCH, 0,
                "https://site.test/vendor-ad-manager/asset", Party::THIRD);

  const auto pathPrefixes =
    importFilters("manager/path\n-manager/path\n_manager/path\n.manager/path\n"
                  "1manager/path\n",
                  dispositions);

  check(dispositions == std::vector<std::uint8_t>(5, 1),
        "Conservative ASCII path prefixes must import");
  expectContext(pathPrefixes, Decision::BLOCK, 1,
                "https://site.test/manager/path", Party::UNKNOWN);
}

void hyphenLedUrlFragments() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules =
    importFilters("-ad-sidebar.$image\n-ad.jpg.pagespeed.$image\n"
                  "-banner-ads-$~script\n-contrib-ads.$~stylesheet\n"
                  "ad-sidebar.$image\n---$image\n",
                  dispositions);

  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 1, 2, 2}),
        "Only eligible literal hyphen-led fragments must import");
  expectContext(rules, Decision::BLOCK, 1, "https://site.test/a-AD-SIDEBAR.png",
                Party::UNKNOWN, "site.test", Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://site.test/a-ad-sidebar-png", Party::UNKNOWN,
                "site.test", Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://site.test/a-ad-sidebar.png", Party::UNKNOWN);
  expectContext(rules, Decision::BLOCK, 2,
                "https://site.test/img?name=a-ad.jpg.pagespeed.webp",
                Party::UNKNOWN, "site.test", Resource::IMAGE);
  expectContext(rules, Decision::BLOCK, 3,
                "https://site.test/a-banner-ads-large.png", Party::UNKNOWN,
                "site.test", Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://site.test/a-banner-ads-large.png", Party::UNKNOWN);
  expectContext(rules, Decision::BLOCK, 4,
                "https://site.test/a-contrib-ads.css", Party::UNKNOWN);
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://site.test/a-contrib-ads.css", Party::UNKNOWN,
                "site.test", Resource::STYLESHEET);
}

void punctuationLedUrlFragments() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    ".120x600.$image\n_728x90_$script\n=336x280,\n@@?safe=336x280,$script\n"
    ".php?ad=$script\n...\n_1\nexample.test\n_728x90*\n"
    "://adsrv.\n@@://adsrv.example.test/allowed.js$script\n:/adsrv.\n://\n",
    dispositions);
  check(dispositions ==
          std::vector<std::uint8_t>({1, 1, 1, 1, 1, 2, 2, 2, 2, 1, 1, 2, 2}),
        "Literal punctuation prefixes preserve the other grammar checks");
  expectContext(rules, Decision::BLOCK, 1, "https://site.test/a.120X600.png",
                Party::UNKNOWN, "site.test", Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/a.120X600.png",
                Party::UNKNOWN);
  expectContext(rules, Decision::BLOCK, 2, "https://site.test/a_728x90_b.js",
                Party::UNKNOWN);
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://site.test/a_728x90-b.js", Party::UNKNOWN);
  expectContext(rules, Decision::BLOCK, 3,
                "https://site.test/b.js?size=336x280,1", Party::UNKNOWN);
  expectContext(rules, Decision::EXCEPTION, 4,
                "https://site.test/b.js?safe=336x280,1", Party::UNKNOWN);
  expectContext(rules, Decision::BLOCK, 5, "https://site.test/x.php?ad=1",
                Party::UNKNOWN);

  const auto httpMatch = rules.matchRequestWithContext(
    {"http", "adsrv.example.test", "/promo.js", Resource::SCRIPT},
    "http://adsrv.example.test/promo.js", Party::UNKNOWN);

  check(httpMatch.decision == Decision::BLOCK && httpMatch.line == 10,
        "Scheme-delimiter literals match HTTP requests");

  expectContext(rules, Decision::BLOCK, 10, "https://adsrv.example.test/promo.js",
                Party::UNKNOWN, "adsrv.example.test");
  expectContext(rules, Decision::BLOCK, 10,
                "https://site.test/promo.js?target=https://adsrv.example.test",
                Party::UNKNOWN);
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://near-adsrv.example.test/promo.js", Party::UNKNOWN,
                "near-adsrv.example.test");
  expectContext(rules, Decision::EXCEPTION, 11,
                "https://adsrv.example.test/allowed.js", Party::UNKNOWN,
                "adsrv.example.test");
}

void queryBracketFilters() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("?[AQB]&ndh=1&t=\n/cdn-cgi/pe/bag2?r[]=*eth-pocket.de\n"
                                   "/bad[path]?x=1\n?x=[bad\n?x=bad]\n?x=[[bad]]\n"
                                   "?x=[a*b]\n?cancel[]=ok\n?cancel[]=ok$badfilter\n"
                                   "|data:text/plain,x?y=[ok]$popup\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 2, 2, 2, 2, 2, 7, 8, 2}),
        "Only balanced literal query brackets are admitted and canceled normally");
  expectContext(rules, Decision::BLOCK, 1, "https://site.test/?[AQB]&ndh=1&t=3", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/?%5BAQB%5D&ndh=1&t=3", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/?[AQX]&ndh=1&t=3", Party::THIRD);
  expectContext(rules, Decision::BLOCK, 2, "https://site.test/cdn-cgi/pe/bag2?r[]=abceth-pocket.de", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/cdn-cgi/pe/bag2?r%5B%5D=abceth-pocket.de",
                Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/?cancel[]=ok", Party::THIRD);
}

void percentEncodedUrlFragments() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("%2Fevent.gif%3F\n%2Fo.gif&\n%2Fopen.aspx%3F\n%2Frw%2Fbeacon_\n"
                                   "@@%2Fevent.gif%3Fallowed$domain=owner.test\n"
                                   "%2Fcancel-target$script,image\n%2fcancel-target$image,badfilter\n"
                                   "%ZAunsupported\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 1, 1, 1, 8, 2}),
        "Leading percent escapes are admitted and invalid leading escapes are skipped");
  expectContext(rules, Decision::BLOCK, 1, "https://site.test/t?url=%2fevent.gif%3f", Party::THIRD);
  expectContext(rules, Decision::BLOCK, 2, "https://site.test/t?url=%2Fo.gif&x=1", Party::THIRD);
  expectContext(rules, Decision::BLOCK, 3, "https://site.test/t?url=%2fopen.aspx%3F", Party::THIRD);
  expectContext(rules, Decision::BLOCK, 4, "https://site.test/t?url=%2frw%2Fbeacon_1", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/event.gif?x=1", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/t?url=%252Fevent.gif%253F", Party::THIRD);
  expectSite(rules, Decision::EXCEPTION, 5, "https://site.test/t?url=%2fevent.gif%3fallowed", Party::THIRD,
             "owner.test", "site.test");
  expectSite(rules, Decision::BLOCK, 1, "https://site.test/t?url=%2fevent.gif%3fallowed", Party::THIRD, "other.test",
             "site.test");
  expectContext(rules, Decision::BLOCK, 6, "https://site.test/%2Fcancel-target", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/%2Fcancel-target", Party::THIRD, "site.test",
                Resource::IMAGE);
}

void stylesheetAndXhrFilters() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules =
    importFilters("! explicit types\n/asset.css$stylesheet\n"
                  "@@/allowed/asset.css$stylesheet\n"
                  "||css.test^$third-party,stylesheet\n"
                  "@@||allow.css.test^$stylesheet,third-party\n"
                  "|https://site.test/fetch*|$xmlhttprequest,third-party\n"
                  "@@*/fetch*allowed|$third-party,xhr\n"
                  "/api/data$xhr\n@@/api/data?allowed$xmlhttprequest\n"
                  "||api.test^$xmlhttprequest\n@@||allow.api.test^$xhr\n",
                  dispositions);

  check(
    dispositions ==
      std::vector<std::uint8_t>({0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1}),
    "Stylesheet, XHR and its alias import across all optimized pattern forms");

  for (const auto resource : dromyuq::SUPPORTED_RESOURCES) {
    const bool css = resource == Resource::STYLESHEET;
    const bool xhr = resource == Resource::XMLHTTPREQUEST;

    expectContext(rules, css ? Decision::BLOCK : Decision::NO_MATCH,
                  css ? 2 : 0, "https://site.test/ASSET.CSS", Party::UNKNOWN,
                  "site.test", resource);
    expectContext(rules, css ? Decision::EXCEPTION : Decision::NO_MATCH,
                  css ? 3 : 0, "https://site.test/allowed/asset.css",
                  Party::FIRST, "site.test", resource);
    expectContext(rules, css ? Decision::BLOCK : Decision::NO_MATCH,
                  css ? 4 : 0, {}, Party::THIRD, "sub.css.test", resource);
    expectContext(rules, css ? Decision::EXCEPTION : Decision::NO_MATCH,
                  css ? 5 : 0, {}, Party::THIRD, "allow.css.test", resource);
    expectContext(rules, xhr ? Decision::BLOCK : Decision::NO_MATCH,
                  xhr ? 6 : 0, "https://site.test/FETCH?data", Party::THIRD,
                  "site.test", resource);
    expectContext(rules, xhr ? Decision::EXCEPTION : Decision::NO_MATCH,
                  xhr ? 7 : 0, "https://site.test/fetch?allowed", Party::THIRD,
                  "site.test", resource);
    expectContext(rules, xhr ? Decision::BLOCK : Decision::NO_MATCH,
                  xhr ? 8 : 0, "https://site.test/API/DATA", Party::UNKNOWN,
                  "site.test", resource);
    expectContext(rules, xhr ? Decision::EXCEPTION : Decision::NO_MATCH,
                  xhr ? 9 : 0, "https://site.test/api/data?allowed",
                  Party::FIRST, "site.test", resource);
    expectContext(rules, xhr ? Decision::BLOCK : Decision::NO_MATCH,
                  xhr ? 10 : 0, {}, Party::UNKNOWN, "sub.api.test", resource);
    expectContext(rules, xhr ? Decision::EXCEPTION : Decision::NO_MATCH,
                  xhr ? 11 : 0, {}, Party::FIRST, "allow.api.test", resource);
  }

  for (const auto party : {Party::FIRST, Party::UNKNOWN}) {
    expectContext(rules, Decision::NO_MATCH, 0, {}, party, "css.test",
                  Resource::STYLESHEET);
    expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/fetch?data",
                  party, "site.test", Resource::XMLHTTPREQUEST);
  }

  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/asset-cssa",
                Party::THIRD, "site.test", Resource::STYLESHEET);
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://site.test/fetch?data#fragment", Party::THIRD,
                "site.test", Resource::XMLHTTPREQUEST);
  expectContext(rules, Decision::NO_MATCH, 0, {}, Party::THIRD, "site.test",
                Resource::XMLHTTPREQUEST);
  expect(rules, Decision::NO_MATCH, 0, "css.test", "/asset.css",
         Resource::STYLESHEET);
  expect(rules, Decision::NO_MATCH, 0, "api.test", "/api/data",
         Resource::XMLHTTPREQUEST);

  const auto excluded = importFilters(
    "/negative.css$~stylesheet\n@@/allowed/negative.css$~stylesheet\n"
    "||negative.test^$~stylesheet\n@@||allow.negative.test^$~stylesheet\n"
    "*/neg-fetch*|$third-party,~stylesheet\n"
    "@@*/neg-fetch*allowed|$~stylesheet,third-party\n",
    dispositions);

  for (const auto resource : dromyuq::SUPPORTED_RESOURCES) {
    const bool nonCss =
      resource != Resource::STYLESHEET &&
      std::ranges::contains(dromyuq::ALL_HTTP_RESOURCES, resource);

    expectContext(excluded, nonCss ? Decision::BLOCK : Decision::NO_MATCH,
                  nonCss ? 1 : 0, "https://site.test/negative.css",
                  Party::UNKNOWN, "site.test", resource);
    expectContext(excluded, nonCss ? Decision::EXCEPTION : Decision::NO_MATCH,
                  nonCss ? 2 : 0, "https://site.test/allowed/negative.css",
                  Party::FIRST, "site.test", resource);
    expectContext(excluded, nonCss ? Decision::BLOCK : Decision::NO_MATCH,
                  nonCss ? 3 : 0, {}, Party::UNKNOWN, "negative.test",
                  resource);
    expectContext(excluded, nonCss ? Decision::EXCEPTION : Decision::NO_MATCH,
                  nonCss ? 4 : 0, {}, Party::FIRST, "allow.negative.test",
                  resource);
    expectContext(excluded, nonCss ? Decision::BLOCK : Decision::NO_MATCH,
                  nonCss ? 5 : 0, "https://site.test/neg-fetch?data",
                  Party::THIRD, "site.test", resource);
    expectContext(excluded, nonCss ? Decision::EXCEPTION : Decision::NO_MATCH,
                  nonCss ? 6 : 0, "https://site.test/neg-fetch?allowed",
                  Party::THIRD, "site.test", resource);
  }

  const auto unqualified =
    importFilters("||site.test^\n/api/data\n*/fetch*|", dispositions);

  for (const auto resource : {Resource::SUBDOCUMENT, Resource::STYLESHEET,
                              Resource::XMLHTTPREQUEST}) {
    expectContext(unqualified, Decision::NO_MATCH, 0,
                  "https://site.test/api/data", Party::THIRD, "site.test",
                  resource);
    expectContext(unqualified, Decision::NO_MATCH, 0,
                  "https://site.test/fetch?data", Party::THIRD, "site.test",
                  resource);
  }

  for (const auto resource : {Resource::SCRIPT, Resource::IMAGE}) {
    expectContext(unqualified, Decision::BLOCK, 1, "https://site.test/api/data",
                  Party::THIRD, "site.test", resource);
  }

  const auto unsupported = importFilters(
    "/asset.css$stylesheet,stylesheet\n/asset.css$stylesheet,script,\n"
    "/api/data$xmlhttprequest,xhr\n/api/data$xhr,xhr\n"
    "/api/data$xmlhttprequest,~unknown-type\n/api/data$subdocument,xhr,\n"
    "/api/data$~stylesheet,xhr,~\n/asset.css$stylesheet,~stylesheet\n"
    "/api/data$~~xhr\n/api/data$fetch\n"
    "!#if false\n/asset.css$stylesheet\n/api/data$xhr\n!#endif\n",
    dispositions);

  check(
    dispositions ==
      std::vector<std::uint8_t>({2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3}),
    "Duplicate, malformed, contradictory or conditional options stay skipped");
  expectContext(unsupported, Decision::NO_MATCH, 0,
                "https://site.test/api/data", Party::THIRD, "site.test",
                Resource::XMLHTTPREQUEST);

  const auto legacy = importHosts(
    "||site.test^$stylesheet\n||site.test^$xmlhttprequest\n||site.test^$xhr",
    dispositions);

  check(dispositions == std::vector<std::uint8_t>({2, 2, 2}),
        "Legacy host import continues to skip new contextual-only options");
  check(!Ruleset::parse("||site.test^$stylesheet") &&
          !Ruleset::parse("/api/data$xmlhttprequest") &&
          !Ruleset::parse("/api/data$xhr"),
        "Manual parser keeps its original two resource options");
  expectContext(legacy, Decision::NO_MATCH, 0, {}, Party::THIRD, "site.test",
                Resource::STYLESHEET);
  expectContext(legacy, Decision::NO_MATCH, 0, {}, Party::THIRD, "site.test",
                Resource::XMLHTTPREQUEST);
}

void combinedResourceOptions() {
  using enum dromyuq::Resource;
  using dromyuq::Decision;
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules =
    importFilters("||site.test^$script,image\n"
                  "/negated-path$~script,~image\n"
                  "/mixed-path^$frame,xhr,~css\n"
                  "/impossible-path$script,css,xhr,~script\n"
                  "/scoped-path$domain=origin.test,frame,xhr,~css\n",
                  dispositions);

  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 2, 1}),
        "Combined resource options accept distinct types and reject a repeated "
        "type");

  for (const auto type : dromyuq::SUPPORTED_RESOURCES) {
    const bool scriptOrImage = type == SCRIPT || type == IMAGE;
    const bool otherHttp =
      !scriptOrImage &&
      std::ranges::contains(dromyuq::ALL_HTTP_RESOURCES, type);
    const bool frameOrXhr = type == SUBDOCUMENT || type == XMLHTTPREQUEST;
    expectContext(rules, scriptOrImage ? Decision::BLOCK : Decision::NO_MATCH,
                  scriptOrImage ? 1 : 0, "https://site.test/content",
                  Party::UNKNOWN, "site.test", type);
    expectContext(rules, otherHttp ? Decision::BLOCK : Decision::NO_MATCH,
                  otherHttp ? 2 : 0, "https://other.test/negated-path",
                  Party::UNKNOWN, "other.test", type);
    expectContext(rules, frameOrXhr ? Decision::BLOCK : Decision::NO_MATCH,
                  frameOrXhr ? 3 : 0, "https://other.test/mixed-path?query",
                  Party::UNKNOWN, "other.test", type);
    expectSite(rules, frameOrXhr ? Decision::BLOCK : Decision::NO_MATCH,
               frameOrXhr ? 5 : 0, "https://other.test/scoped-path",
               Party::UNKNOWN, "sub.origin.test", "other.test", type);
    expectSite(rules, Decision::NO_MATCH, 0, "https://other.test/scoped-path",
               Party::UNKNOWN, "outside.test", "other.test", type);
  }
}

void networkAnchors() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto exact =
    importFilters("|https://site.test/ad.js|$script", dispositions);

  check(dispositions == std::vector<std::uint8_t>({1}),
        "URL end anchors must import into the separate network layer");
  expectContext(exact, Decision::BLOCK, 1, "https://site.test/AD.JS",
                Party::UNKNOWN);

  for (const auto url :
       {"https://site.test/ad.js?query", "https://site.test/ad.jsx",
        "https://site.test/?url=https://site.test/ad.js",
        "http://site.test/ad.js", "https://other.test/ad.js"}) {
    expectContext(exact, Decision::NO_MATCH, 0, url, Party::THIRD);
  }

  expectContext(exact, Decision::NO_MATCH, 0, "https://site.test/ad.js",
                Party::THIRD, "site.test", Resource::IMAGE);
  expect(exact, Decision::NO_MATCH, 0, "site.test", "/ad.js");

  const auto prefix = importFilters("|https://site.test/ad.js", dispositions);

  expectContext(prefix, Decision::BLOCK, 1, "https://site.test/ad.js?query",
                Party::FIRST);
  expectContext(prefix, Decision::NO_MATCH, 0,
                "https://site.test/?url=https://site.test/ad.js", Party::THIRD);

  const auto suffix = importFilters("/ad.js|", dispositions);

  expectContext(suffix, Decision::BLOCK, 1, "https://site.test/dir/ad.js",
                Party::UNKNOWN);
  expectContext(suffix, Decision::NO_MATCH, 0, "https://site.test/ad.js?query",
                Party::THIRD);
}

void networkSeparatorsAndGlobs() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto separators = importFilters("/banner^", dispositions);

  for (const auto suffix :
       {"", "/next", "?query", "=value", ":8080", "&key", "~"}) {
    expectContext(separators, Decision::BLOCK, 1,
                  std::string("https://site.test/banner") + suffix,
                  Party::UNKNOWN);
  }

  for (const auto suffix : {"X", "0", "_", ".", "-", "%20", "%2F"}) {
    expectContext(separators, Decision::NO_MATCH, 0,
                  std::string("https://site.test/banner") + suffix,
                  Party::THIRD);
  }

  const auto glob = importFilters("*/promo/*pixel.gif|$image", dispositions);

  for (const auto url : {"https://site.test/promo/pixel.gif",
                         "https://site.test/PROMO/sub/PIXEL.GIF",
                         "https://site.test/dir/promo/123pixel.gif"}) {
    expectContext(glob, Decision::BLOCK, 1, url, Party::UNKNOWN, "site.test",
                  Resource::IMAGE);
  }

  for (const auto url : {"https://site.test/promo/pixel.gif?query",
                         "https://site.test/promo/pixel.png",
                         "https://site.test/promotional/pixel.gif"}) {
    expectContext(glob, Decision::NO_MATCH, 0, url, Party::THIRD, "site.test",
                  Resource::IMAGE);
  }

  const auto mixed = importFilters("/ad**^*^|", dispositions);

  expectContext(mixed, Decision::BLOCK, 1, "https://site.test/ad",
                Party::UNKNOWN);
  expectContext(mixed, Decision::BLOCK, 1, "https://site.test/ad?x",
                Party::UNKNOWN);
  expectContext(mixed, Decision::BLOCK, 1, "https://site.test/ad?",
                Party::UNKNOWN);
  expectContext(mixed, Decision::NO_MATCH, 0, "https://site.test/absent",
                Party::UNKNOWN);

  const auto pathGlob = importFilters("-ad*manager/", dispositions);

  expectContext(pathGlob, Decision::BLOCK, 1,
                "https://site.test/vendor-ad-manager/asset", Party::UNKNOWN);

  const auto dashPatterns =
    importFilters("-ad-slot^\n@@-ad-slot^$image\n-promo*beacon.js$script\n-ad-"
                  "sidebar.*$image",
                  dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 1}),
        "Unanchored dash patterns import without a slash");
  expectContext(dashPatterns, Decision::BLOCK, 1,
                "https://site.test/vendor-ad-slot?x", Party::THIRD);
  expectContext(dashPatterns, Decision::NO_MATCH, 0,
                "https://site.test/vendor-ad-slot.png", Party::THIRD);
  expectContext(dashPatterns, Decision::NO_MATCH, 0,
                "https://site.test/vendor-ad-slot%20", Party::THIRD);
  expectContext(dashPatterns, Decision::EXCEPTION, 2,
                "https://site.test/vendor-ad-slot?x", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(dashPatterns, Decision::BLOCK, 3,
                "https://site.test/vendor-promobeacon.js", Party::THIRD);
  expectContext(dashPatterns, Decision::BLOCK, 3,
                "https://site.test/vendor-promo/child/beacon.js", Party::THIRD);
  expectContext(dashPatterns, Decision::NO_MATCH, 0,
                "https://site.test/vendor-promo/child/beacon.png",
                Party::THIRD);

  expectContext(dashPatterns, Decision::BLOCK, 4,
                "https://site.test/vendor-ad-sidebar.png", Party::THIRD,
                "site.test", Resource::IMAGE);

  // Exercise shifts crossing every bitset-word boundary and the final word.
  for (const auto offset : {62, 63, 64, 126, 127, 128, 254}) {
    const auto prefix = "/" + std::string(offset - 1, 'a');
    const auto words = importFilters(prefix + "*z|", dispositions);

    check(dispositions == std::vector<std::uint8_t>({1}),
          "Bounded word-boundary glob imports");
    expectContext(words, Decision::BLOCK, 1, "https://site.test" + prefix + "z",
                  Party::FIRST);
    expectContext(words, Decision::BLOCK, 1,
                  "https://site.test" + prefix + "123z", Party::FIRST);
    expectContext(words, Decision::NO_MATCH, 0,
                  "https://site.test" + prefix + "123y", Party::FIRST);

    const auto eof = importFilters(prefix + "^|", dispositions);

    expectContext(eof, Decision::BLOCK, 1, "https://site.test" + prefix,
                  Party::UNKNOWN);
  }
}

void importLimitDiagnostics() {
  using dromyuq::ImportDisposition;
  using dromyuq::ImportLimitReason;

  const auto pattern =
    "/" + std::string(dromyuq::MAX_NETWORK_PATTERN_BYTES, 'a') + "^";
  const auto literal = "/" + std::string(dromyuq::MAX_FRAGMENT_BYTES, 'b');
  const auto source = "! comment\n/ad$script\n" + pattern + "\n" + literal +
                      "\n" + pattern + "$badfilter\n";
  std::array<std::uint8_t, 5> dispositions{};
  std::array<ImportLimitReason, 6> reasons;
  reasons.fill(ImportLimitReason::NETWORK_COUNT);
  std::uint32_t lines = 0;
  auto imported = Ruleset::importFilters(source, dispositions, lines, reasons);

  check(imported && lines == dispositions.size(),
        "Diagnostics preserve successful import and physical lines");
  check(
    dispositions ==
      std::array<std::uint8_t, 5>{
        static_cast<std::uint8_t>(ImportDisposition::IGNORED),
        static_cast<std::uint8_t>(ImportDisposition::IMPORTED),
        static_cast<std::uint8_t>(ImportDisposition::LIMIT),
        static_cast<std::uint8_t>(ImportDisposition::LIMIT),
        static_cast<std::uint8_t>(ImportDisposition::LIMIT)},
    "Diagnostics preserve admission including limited cancellation controls");
  check(reasons == std::array{ImportLimitReason::NONE, ImportLimitReason::NONE,
                              ImportLimitReason::PATTERN_BYTES,
                              ImportLimitReason::LITERAL_BYTES,
                              ImportLimitReason::PATTERN_BYTES,
                              ImportLimitReason::NONE},
        "Only limited physical lines receive their primary diagnostic reason");

  reasons.fill(ImportLimitReason::SCOPE_SETS);
  const auto previousDispositions = dispositions;
  const auto previousReasons = reasons;
  const auto tooShort = Ruleset::importFilters(source, dispositions, lines,
                                               std::span{reasons}.first(1));
  check(!tooShort && lines == 0 && dispositions == previousDispositions &&
          reasons == previousReasons,
        "Insufficient reason capacity leaves both output buffers untouched");

  std::string rules;
  std::uint32_t expectedStates = 0;
  for (std::size_t index = 0; index <= dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    constexpr std::string_view digits = "0123456789abcdefghijklmnopqrstuvwxyz";
    std::string body = "/aa*p";
    body[1] = digits[index / digits.size()];
    body[2] = digits[index % digits.size()];
    rules += body + "|\n";
    if (index < dromyuq::MAX_NETWORK_PATTERNS) {
      expectedStates += static_cast<std::uint32_t>(body.size() + 1);
    }
  }
  std::vector<std::uint8_t> standard(dromyuq::MAX_NETWORK_PATTERNS + 1);
  auto audited = standard;
  std::vector<ImportLimitReason> networkReasons(standard.size());
  std::uint32_t standardLines = 0;
  dromyuq::GenericNetworkCapacity capacity{};
  check(
    Ruleset::importFilters(rules, standard, standardLines).has_value() &&
      Ruleset::importFilters(rules, audited, lines, networkReasons, capacity)
        .has_value(),
    "Both import paths accept identical capacity-limited input");
  check(lines == standardLines && audited == standard &&
          networkReasons.back() == ImportLimitReason::NETWORK_COUNT &&
          std::ranges::count(networkReasons, ImportLimitReason::NONE) ==
            static_cast<std::ptrdiff_t>(dromyuq::MAX_NETWORK_PATTERNS),
        "The diagnostic overload preserves admission at the aggregate network "
        "limit");
  check(
    capacity.admittedPatterns == dromyuq::MAX_NETWORK_PATTERNS &&
      capacity.admittedStates == expectedStates &&
      capacity.countRejectedFittingStates == 1 &&
      capacity.countRejectedExceedingStates == 0 &&
      capacity.minimumRemainingStatesAtCountLimit ==
        dromyuq::MAX_NETWORK_STATES - expectedStates &&
      capacity.maximumRemainingStatesAtCountLimit ==
        capacity.minimumRemainingStatesAtCountLimit,
    "Pattern count can reject a candidate while states are still available");

  const auto admitted = capacity.admittedPatterns;
  const auto rejected = Ruleset::importFilters(
    rules, audited, lines, std::span{networkReasons}.first(1), capacity);
  check(
    !rejected && lines == 0 && capacity.admittedPatterns == admitted,
    "An invalid diagnostic buffer preserves the previous capacity snapshot");

  const auto largerCount =
    static_cast<std::uint32_t>(dromyuq::MAX_NETWORK_PATTERNS + 1);
  const auto replay = Ruleset::measureNetworkPatternLimit(rules, largerCount);
  check(
    replay && replay->capacity.admittedPatterns == largerCount &&
      replay->importedRules == largerCount && replay->limitedRules == 0,
    "An offline replay can fit an extra pattern under the existing state cap");
  check(!Ruleset::measureNetworkPatternLimit(rules, 0),
        "The offline replay rejects an invalid pattern limit");
}

void networkAuthority() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules =
    importFilters("||ads.example.test/banner^$script", dispositions);

  for (const auto host :
       {"ads.example.test", "sub.ads.example.test", "SUB.ADS.EXAMPLE.TEST"}) {
    expectContext(rules, Decision::BLOCK, 1,
                  "https://" + std::string(host) + "/BANNER?x", Party::UNKNOWN,
                  host);
  }

  for (const auto host :
       {"badads.example.test", "ads.example.test.evil", "other.test"}) {
    expectContext(rules, Decision::NO_MATCH, 0,
                  "https://" + std::string(host) + "/banner", Party::THIRD,
                  host);
  }

  for (const auto url :
       {"https://other.test/ads.example.test/banner",
        "https://other.test/?url=https://ads.example.test/banner",
        "https://ads.example.test@other.test/banner"}) {
    expectContext(rules, Decision::NO_MATCH, 0, url, Party::THIRD,
                  "other.test");
  }

  expectContext(rules, Decision::BLOCK, 1,
                "https://user:pass@ads.example.test/banner", Party::FIRST,
                "ads.example.test");
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://ads.example.test:8080/banner", Party::THIRD,
                "ads.example.test");
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://ads.example.test/bannerX", Party::THIRD,
                "ads.example.test");
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://ads.example.test/banner%20", Party::THIRD,
                "ads.example.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://ads.example.test/banner",
                Party::THIRD, "other.test");
  expectContext(rules, Decision::NO_MATCH, 0, {}, Party::THIRD,
                "ads.example.test");
  expect(rules, Decision::NO_MATCH, 0, "ads.example.test", "/banner");

  const auto port =
    importFilters("||ads.example.test:8080/banner^", dispositions);

  expectContext(port, Decision::BLOCK, 1,
                "https://ads.example.test:8080/banner", Party::UNKNOWN,
                "ads.example.test");
  expectContext(port, Decision::NO_MATCH, 0,
                "https://ads.example.test:8081/banner", Party::THIRD,
                "ads.example.test");

  const auto wildcardPort =
    importFilters("||ads.example.test^*/banner^", dispositions);

  expectContext(wildcardPort, Decision::BLOCK, 1,
                "https://ads.example.test:8080/banner?x", Party::UNKNOWN,
                "ads.example.test");
  expectContext(wildcardPort, Decision::NO_MATCH, 0,
                "https://ads.example.test.evil:8080/banner", Party::THIRD,
                "ads.example.test.evil");
  expectContext(wildcardPort, Decision::NO_MATCH, 0,
                "https://ads.example.test:bad/banner", Party::THIRD,
                "ads.example.test");

  const auto ip = importFilters("||127.0.0.1/banner^", dispositions);

  expectContext(ip, Decision::BLOCK, 1, "https://127.0.0.1/banner",
                Party::UNKNOWN, "127.0.0.1");
  expectContext(ip, Decision::NO_MATCH, 0, "https://sub.127.0.0.1/banner",
                Party::THIRD, "sub.127.0.0.1");
}

void networkPriorityAndLimits() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules =
    importFilters("! source\n||site.test/banner^$script,third-party\n/banner\n"
                  "||site.test^$image\n@@*/banner*allowed|$third-party,script\n"
                  "@@/banner^$script,third-party\n",
                  dispositions);

  check(dispositions == std::vector<std::uint8_t>({0, 1, 1, 1, 1, 1}),
        "Host, literal and network patterns keep physical source locations");
  expectContext(rules, Decision::EXCEPTION, 6, "https://site.test/banner?x",
                Party::THIRD);
  expectContext(rules, Decision::EXCEPTION, 5,
                "https://site.test/banner?allowed", Party::THIRD);
  expectContext(rules, Decision::BLOCK, 3, "https://site.test/banner?x",
                Party::UNKNOWN);
  expectContext(rules, Decision::BLOCK, 3, "https://site.test/banner?x",
                Party::FIRST);
  expectContext(rules, Decision::BLOCK, 3, "https://site.test/banner?x",
                Party::THIRD, "site.test", Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/banner?x",
                Party::THIRD, "site.test", Resource::SUBDOCUMENT);

  const auto earlier =
    importFilters("/banner^\n/banner\n||site.test^", dispositions);

  expectContext(earlier, Decision::BLOCK, 1, "https://site.test/banner",
                Party::UNKNOWN);

  const auto frame =
    importFilters("*/banner*|$subdocument,third-party\n"
                  "@@||site.test/banner^$third-party,subdocument\n",
                  dispositions);

  expectContext(frame, Decision::EXCEPTION, 2, "https://site.test/banner?x",
                Party::THIRD, "site.test", Resource::SUBDOCUMENT);
  expectContext(frame, Decision::NO_MATCH, 0, "https://site.test/banner?x",
                Party::FIRST, "site.test", Resource::SUBDOCUMENT);

  const auto unsupported = importFilters(
    "||host.test|\n||*host.test/path\n||-host*.test/path\n|bareword|\n"
    "/(?=regex)/\n/invalid[0-9]^\n/path[bad]\n/path\\escaped*\n"
    "/path^$script,,image\n/path*$third-party,third-party\n"
    "!#if false &&\n/path^\n!#else\n/path*\n!#endif\n",
    dispositions);

  check(dispositions == std::vector<std::uint8_t>(
                          {2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3}),
        "Ambiguous grammar, unsupported options and conditionals stay skipped");
  expectContext(unsupported, Decision::NO_MATCH, 0, "https://site.test/path",
                Party::THIRD);

  const auto legacy =
    importHosts("||site.test/banner^\n/promo/*pixel.gif|\n", dispositions);

  check(dispositions == std::vector<std::uint8_t>({2, 2}),
        "Legacy host-only importer is unchanged");
  check(!Ruleset::parse("||site.test/banner^") &&
          !Ruleset::parse("/promo/*pixel.gif|"),
        "Manual parser rejects the extended network grammar");
  expectContext(legacy, Decision::NO_MATCH, 0, "https://site.test/banner",
                Party::THIRD);

  const auto longPattern =
    "/" + std::string(dromyuq::MAX_NETWORK_PATTERN_BYTES, 'a') + "^";
  const auto tooLong = importFilters(longPattern, dispositions);

  check(dispositions == std::vector<std::uint8_t>({5}),
        "Oversized network bodies report LIMIT");
  expectContext(tooLong, Decision::NO_MATCH, 0, "https://site.test/path",
                Party::UNKNOWN);

  std::string source;

  for (std::size_t index = 0; index <= dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    source += "/i" + std::to_string(index) + "^\n";
  }

  const auto many = importFilters(source, dispositions);

  check(dispositions.size() == dromyuq::MAX_NETWORK_PATTERNS + 1 &&
          dispositions[dromyuq::MAX_NETWORK_PATTERNS - 1] == 1 &&
          dispositions[dromyuq::MAX_NETWORK_PATTERNS] == 1,
        "Network count limit is explicit");
  expectContext(many, Decision::BLOCK, dromyuq::MAX_NETWORK_PATTERNS,
                "https://site.test/i" + std::to_string(dromyuq::MAX_NETWORK_PATTERNS - 1), Party::UNKNOWN);
  expectContext(many, Decision::BLOCK, dromyuq::MAX_NETWORK_PATTERNS + 1,
                "https://site.test/i" + std::to_string(dromyuq::MAX_NETWORK_PATTERNS), Party::UNKNOWN);

  source.clear();

  const auto maximum =
    "/" + std::string(dromyuq::MAX_NETWORK_PATTERN_BYTES - 2, 'a') + "^";

  for (std::size_t index = 0; index < 15; ++index) {
    source += maximum + '\n';
  }
  source += "/end" + std::string(dromyuq::MAX_NETWORK_PATTERN_BYTES - 4, '*') + "\n";

  const auto states = importFilters(source, dispositions);

  check(dispositions.size() == 16 && dispositions[14] == 1 &&
          dispositions[15] == 5,
        "Total token-state budget is independent of count and literal budgets");
  expectContext(states, Decision::BLOCK, 1,
                "https://site.test" + maximum.substr(0, maximum.size() - 1),
                Party::UNKNOWN);
}

void sourceDomains() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "! "
    "scopes\n/"
    "scoped.js$script,domain=example.test|other.test|~blocked.example.test\n"
    "@@/scoped.js?allowed$from=example.test,script\n"
    "||ads.test^$domain=example.test,stylesheet\n"
    "@@||ads.test^$stylesheet,domain=allowed.example.test\n"
    "*/api/*|$xhr,domain=example.test|~blocked.example.test,third-party\n"
    "@@*/api/*allowed|$domain=allowed.example.test,third-party,xmlhttprequest\n"
    "/negative.js$from=~blocked.test|~bad.test\n",
    dispositions);

  check(dispositions == std::vector<std::uint8_t>({0, 1, 1, 1, 1, 1, 1, 1}),
        "Source scopes import with all optimized pattern forms and options");

  for (const auto source : {"example.test", "sub.example.test",
                            "SUB.EXAMPLE.TEST.", "other.test"}) {
    expectSite(rules, Decision::BLOCK, 2, "https://site.test/scoped.js",
               Party::UNKNOWN, source);
  }

  for (const auto source :
       {"blocked.example.test", "sub.blocked.example.test", "badexample.test",
        "example.test.evil", "site.test"}) {
    expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped.js",
               Party::THIRD, source);
  }

  expectSite(rules, Decision::EXCEPTION, 3,
             "https://site.test/scoped.js?allowed", Party::FIRST,
             "sub.example.test");
  expectSite(rules, Decision::BLOCK, 4, {}, Party::UNKNOWN, "sub.example.test",
             "ads.test", Resource::STYLESHEET);
  expectSite(rules, Decision::EXCEPTION, 5, {}, Party::THIRD,
             "allowed.example.test", "ads.test", Resource::STYLESHEET);
  expectSite(rules, Decision::NO_MATCH, 0, {}, Party::THIRD, "ads.test",
             "ads.test", Resource::STYLESHEET);
  expectSite(rules, Decision::BLOCK, 6, "https://site.test/api/data",
             Party::THIRD, "sub.example.test", "site.test",
             Resource::XMLHTTPREQUEST);
  expectSite(rules, Decision::EXCEPTION, 7, "https://site.test/api/allowed",
             Party::THIRD, "allowed.example.test", "site.test",
             Resource::XMLHTTPREQUEST);

  for (const auto party : {Party::FIRST, Party::UNKNOWN}) {
    expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/api/data",
               party, "example.test", "site.test", Resource::XMLHTTPREQUEST);
  }

  for (const auto source : {"good.test", "example.test", "notblocked.test"}) {
    expectSite(rules, Decision::BLOCK, 8, "https://site.test/negative.js",
               Party::UNKNOWN, source);
  }

  for (const auto source : {"blocked.test", "sub.bad.test"}) {
    expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/negative.js",
               Party::THIRD, source);
  }

  for (const auto source :
       {"", "bad_host.test", "example.test:80", "https://example.test/", "[::1]", "exampl\xC3\xA9.test"}) {
    expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped.js",
               Party::THIRD, source);
    expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/negative.js",
               Party::THIRD, source);
  }
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped.js", Party::THIRD, "::1");
  expectSite(rules, Decision::BLOCK, 8, "https://site.test/negative.js", Party::THIRD, "::1");

  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/negative.js",
             Party::THIRD, std::string(dromyuq::MAX_HOST_BYTES + 1, 'a'));
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/negative.js",
             Party::THIRD, std::string_view("example.test\0evil", 17));
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/negative.js",
                Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, {}, Party::THIRD, "ads.test",
                Resource::STYLESHEET);
  expect(rules, Decision::NO_MATCH, 0, "ads.test", "/scoped.js");

  const auto ip = importFilters(
    "/ip.js$domain=127.0.0.1\n/ip-neg.js$domain=~127.0.0.1", dispositions);

  expectSite(ip, Decision::BLOCK, 1, "https://site.test/ip.js", Party::UNKNOWN,
             "127.0.0.1");
  expectSite(ip, Decision::NO_MATCH, 0, "https://site.test/ip.js", Party::THIRD,
             "sub.127.0.0.1");
  expectSite(ip, Decision::NO_MATCH, 0, "https://site.test/ip-neg.js",
             Party::THIRD, "127.0.0.1");
  expectSite(ip, Decision::BLOCK, 2, "https://site.test/ip-neg.js",
             Party::UNKNOWN, "sub.127.0.0.1");
}

void destinationDomains() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "/banner.js$script,to=ads.test|~safe.ads.test\n"
    "||ads.test/fixed.js$script,to=ads.test\n"
    "/ip.js$script,to=127.0.0.1\n"
    "/negative.js$script,to=~ads.test\n"
    "/source.js$script,to=ads.test,from=page.test\n"
    "/source-reordered.js$from=page.test,script,to=ads.test\n"
    "@@/source-exception.js$from=page.test,to=ads.test,script\n",
    dispositions);

  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 1, 1, 1, 1}),
        "Destination and source hostname scopes import with supported patterns");

  for (const auto host : {"ads.test", "sub.ads.test"}) {
    expectContext(rules, Decision::BLOCK, 1,
                  "https://" + std::string(host) + "/banner.js",
                  Party::UNKNOWN, host);
  }

  for (const auto host : {"safe.ads.test", "sub.safe.ads.test", "badads.test",
                          "ads.test.evil", "other.test"}) {
    expectContext(rules, Decision::NO_MATCH, 0,
                  "https://" + std::string(host) + "/banner.js",
                  Party::UNKNOWN, host);
  }

  expectContext(rules, Decision::BLOCK, 2, "https://ads.test/fixed.js",
                Party::UNKNOWN, "ads.test");
  expectContext(rules, Decision::BLOCK, 2,
                "https://sub.ads.test/fixed.js", Party::UNKNOWN,
                "sub.ads.test");

  expectContext(rules, Decision::BLOCK, 3, "https://127.0.0.1/ip.js",
                Party::UNKNOWN, "127.0.0.1");
  expectContext(rules, Decision::NO_MATCH, 0, "https://127.0.0.11/ip.js",
                Party::UNKNOWN, "127.0.0.11");

  expectContext(rules, Decision::NO_MATCH, 0,
                "https://ads.test/negative.js", Party::UNKNOWN, "ads.test");
  expectContext(rules, Decision::BLOCK, 4,
                "https://other.test/negative.js", Party::UNKNOWN,
                "other.test");

  expectSite(rules, Decision::BLOCK, 5, "https://ads.test/source.js",
             Party::THIRD, "page.test", "ads.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://ads.test/source.js",
             Party::THIRD, "other.test", "ads.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://ads.test/source.js",
             Party::THIRD, {}, "ads.test");
  expectSite(rules, Decision::BLOCK, 6,
             "https://ads.test/source-reordered.js", Party::THIRD,
             "sub.page.test", "ads.test");
  expectSite(rules, Decision::EXCEPTION, 7,
             "https://ads.test/source-exception.js", Party::THIRD,
             "page.test", "ads.test");

  std::string domains;

  for (std::size_t index = 0; index < dromyuq::MAX_EXTENDED_SOURCE_DOMAINS; ++index) {
    domains += (index ? "|" : "") + std::string("to") +
               std::to_string(index) + ".test";
  }

  const auto maximum = importFilters(
    "/maximum.js$script,to=" + domains + "\n" +
      "/overflow.js$script,to=" + domains + "|extra.test\n" +
      "/combined.js$script,to=" + domains + ",from=page.test",
    dispositions);

  check(dispositions == std::vector<std::uint8_t>({1, 5, 5}),
        "The existing per-rule hostname entry budget also bounds to= groups");
  expectContext(maximum, Decision::BLOCK, 1, "https://to63.test/maximum.js",
                Party::UNKNOWN, "to63.test");
  expectContext(maximum, Decision::NO_MATCH, 0,
                "https://extra.test/overflow.js", Party::UNKNOWN,
                "extra.test");

  const auto cancellations = importFilters(
    "/same.js$script,to=ads.test,from=page.test\n"
    "/same.js$badfilter,from=PAGE.test,to=ADS.test,script\n"
    "/role.js$script,to=ads.test,from=page.test\n"
    "/role.js$badfilter,to=page.test,from=ads.test,script\n"
    "/source.js$script,to=ads.test,from=page.test\n"
    "/source.js$badfilter,to=ads.test,from=other.test,script\n",
    dispositions);

  check(dispositions == std::vector<std::uint8_t>({7, 8, 1, 8, 1, 8}),
        "badfilter identity canonicalizes each hostname role independently");
  expectSite(cancellations, Decision::NO_MATCH, 0,
             "https://ads.test/same.js", Party::THIRD, "page.test",
             "ads.test");
  expectSite(cancellations, Decision::BLOCK, 3,
             "https://ads.test/role.js", Party::THIRD, "page.test",
             "ads.test");
  expectSite(cancellations, Decision::BLOCK, 5,
             "https://ads.test/source.js", Party::THIRD, "page.test",
             "ads.test");

  std::string groupFilters;
  for (std::size_t index = 0; index <= dromyuq::MAX_SOURCE_SCOPES; ++index) {
    const auto suffix = std::to_string(index) + ".test";

    groupFilters += "/boundary.js$script,from=source" + suffix + ",to=target" + suffix + '\n';
  }

  const auto groups = importFilters(groupFilters, dispositions);
  check(dispositions.size() == dromyuq::MAX_SOURCE_SCOPES + 1 &&
          dispositions.back() == 5,
        "Combined scopes use the existing group cap");

  for (std::size_t index = 0; index < dromyuq::MAX_SOURCE_SCOPES; ++index) {
    const auto suffix = std::to_string(index) + ".test";
    const auto source = "source" + suffix;
    const auto host = "target" + suffix;
    const auto url = "https://" + host + "/boundary.js";

    expectSite(groups, Decision::BLOCK, index + 1, url, Party::THIRD, source, host);
    expectSite(groups, Decision::NO_MATCH, 0, url, Party::THIRD,
               "source" + std::to_string(index + 1) + ".test", host);
  }
}

void extendedScopeBudgets() {
  using dromyuq::Party;
  constexpr auto extraPerGroup = dromyuq::MAX_EXTENDED_SOURCE_DOMAINS - dromyuq::MAX_SOURCE_DOMAINS;
  constexpr auto fittingGroups = dromyuq::MAX_EXTRA_SCOPE_MEMBERSHIPS / extraPerGroup;
  constexpr std::uint32_t groupCount = fittingGroups + 2;
  std::string source;
  for (std::size_t group = 0; group < groupCount; ++group) {
    source += "/large" + std::to_string(group) + "$script,domain=";
    for (std::size_t index = 0; index < dromyuq::MAX_EXTENDED_SOURCE_DOMAINS; ++index) {
      source += (index ? "|" : "") + std::string("g") + std::to_string(group) + "n" + std::to_string(index) + ".test";
    }
    source += "\n";
  }
  source += "/small$script,domain=owner.test|~blocked.owner.test\n";
  std::string duplicates = "owner.test|~blocked.owner.test";
  for (std::size_t index = 0; index < dromyuq::MAX_SOURCE_DOMAINS; ++index) {
    duplicates += "|OWNER.TEST";
  }
  source += "/duplicates$script,domain=" + duplicates + "\n";
  source += "/cancel-large$script,domain=" + duplicates + "\n";
  source += "/cancel-large$script,badfilter,domain=" + duplicates + "\n";
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(source, dispositions);
  check(dispositions[0] == 1 && dispositions[fittingGroups - 1] == 1 && dispositions[fittingGroups] == 5 &&
          dispositions[groupCount] == 1 && dispositions[groupCount + 1] == 1 && dispositions[groupCount + 2] == 7,
        "Extended memberships have an aggregate budget and reuse normalized scopes without charging duplicates");
  expectSite(rules, Decision::BLOCK, groupCount + 1, "https://site.test/small", Party::THIRD, "owner.test",
             "site.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/small", Party::THIRD, "blocked.owner.test", "site.test");
  expectSite(rules, Decision::BLOCK, groupCount + 2, "https://site.test/duplicates", Party::THIRD, "owner.test",
             "site.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/cancel-large", Party::THIRD, "owner.test", "site.test");
}

void denyallowScopes() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "/banner.js$script,from=page.test,denyallow=ads.test\n"
    "/mixed.js$script,to=other.test|ads.test,denyallow=ads.test,domain=page.test\n"
    "/missing.js$script,denyallow=ads.test\n"
    "/invalid.js$script,from=page.test,denyallow=~ads.test\n"
    "/cancel.js$script,from=page.test,denyallow=ads.test\n"
    "/cancel.js$badfilter,denyallow=ADS.test,domain=PAGE.test,script\n"
    "/identity.js$script,from=page.test,denyallow=ads.test\n"
    "/identity.js$script,badfilter,from=page.test,to=~ads.test\n",
    dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 2, 2, 7, 8, 1, 8}),
        "denyallow requires a source and retains its own cancellation identity");
  expectSite(rules, Decision::NO_MATCH, 0, "https://ads.test/banner.js",
             Party::THIRD, "page.test", "ads.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://sub.ads.test/banner.js",
             Party::THIRD, "page.test", "sub.ads.test");
  expectSite(rules, Decision::BLOCK, 1, "https://other.test/banner.js",
             Party::THIRD, "page.test", "other.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://other.test/banner.js",
             Party::THIRD, "other.test", "other.test");
  expectSite(rules, Decision::BLOCK, 2, "https://other.test/mixed.js",
             Party::THIRD, "page.test", "other.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://ads.test/mixed.js",
             Party::THIRD, "page.test", "ads.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://external.test/mixed.js",
             Party::THIRD, "page.test", "external.test");
  expectSite(rules, Decision::BLOCK, 7, "https://other.test/identity.js",
             Party::THIRD, "page.test", "other.test");
}

void scopedWildcards() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "*$script,to=ads.test|~safe.ads.test,from=page.test,important\n"
    "@@/asset.js$script\n"
    "*$image,to=ads.test\n"
    "*$badfilter,to=ads.test,image\n"
    "*$script\n",
    dispositions);

  check(dispositions == std::vector<std::uint8_t>({1, 1, 7, 8, 2}),
        "Bare wildcards require hostname restrictions and use normal cancellation");
  expectSite(rules, Decision::BLOCK, 1, "https://sub.ads.test/asset.js",
             Party::THIRD, "page.test", "sub.ads.test");
  expectSite(rules, Decision::EXCEPTION, 2, "https://safe.ads.test/asset.js",
             Party::THIRD, "page.test", "safe.ads.test");
  expectSite(rules, Decision::EXCEPTION, 2, "https://ads.test/asset.js",
             Party::THIRD, "other.test", "ads.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://ads.test/asset.js",
             Party::THIRD, "page.test", "ads.test", Resource::IMAGE);
  expectSite(rules, Decision::NO_MATCH, 0, "", Party::THIRD, "page.test",
             "ads.test");
}

void sourcePriority() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "/ads.js$domain=one.test\n/ads.js\n||ads.test^$domain=two.test\n"
    "@@/ads.js$domain=one.test\n@@||ads.test^$domain=two.test\n"
    "@@*/ads.js|$domain=three.test",
    dispositions);

  expectSite(rules, Decision::EXCEPTION, 4, "https://site.test/ads.js",
             Party::UNKNOWN, "one.test");
  expectSite(rules, Decision::EXCEPTION, 5, "https://ads.test/ads.js",
             Party::UNKNOWN, "two.test", "ads.test");
  expectSite(rules, Decision::EXCEPTION, 6, "https://site.test/ads.js",
             Party::UNKNOWN, "three.test");
  expectSite(rules, Decision::BLOCK, 2, "https://site.test/ads.js",
             Party::UNKNOWN, {});
  expectSite(rules, Decision::BLOCK, 2, "https://site.test/ads.js",
             Party::UNKNOWN, "[::1]");
  expectContext(rules, Decision::BLOCK, 2, "https://site.test/ads.js",
                Party::UNKNOWN);

  const auto earliest = importFilters(
    "/ads.js$domain=example.test\n@@/ads.js$domain=sub.example.test\n"
    "@@/ads.js$domain=example.test",
    dispositions);

  expectSite(earliest, Decision::EXCEPTION, 2, "https://site.test/ads.js",
             Party::UNKNOWN, "sub.example.test");
  expectSite(earliest, Decision::EXCEPTION, 3, "https://site.test/ads.js",
             Party::UNKNOWN, "example.test");

  const auto veto = importFilters("/ads.js$domain=example.test|deep.blocked."
                                  "example.test|~blocked.example.test\n"
                                  "/ads.js$domain=other.test\n/ads.js",
                                  dispositions);

  expectSite(veto, Decision::BLOCK, 3, "https://site.test/ads.js", Party::THIRD,
             "deep.blocked.example.test");
  expectSite(veto, Decision::BLOCK, 1, "https://site.test/ads.js",
             Party::UNKNOWN, "example.test");
  expectSite(veto, Decision::BLOCK, 2, "https://site.test/ads.js",
             Party::UNKNOWN, "other.test");
}

void sourceGrammarAndLimits() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto unsupported = importFilters(
    "/ad.js$from=\n/ad.js$~from=site.test\n/ad.js$domain=|site.test\n"
    "/ad.js$domain=site.test|\n/ad.js$domain=site.test||other.test\n"
    "/ad.js$domain=*.test\n/ad.js$domain=site.*\n/ad.js$domain=/site/\n"
    "/ad.js$domain=~/(site)/\n/ad.js$domain=site.test:80\n"
    "/ad.js$domain=https://site.test\n/ad.js$domain=site.test.\n"
    "/ad.js$from=site.test,from=other.test\n/"
    "ad.js$from=site.test,domain=other.test\n"
    "!#if "
    "false &&\n/ad.js$domain=site.test\n!#else\n/"
    "ad.js$domain=other.test\n!#endif\n",
    dispositions);

  check(dispositions == std::vector<std::uint8_t>({2, 2, 2, 2, 2, 2, 1, 2, 2, 2,
                                                   2, 2, 2, 2, 3, 3, 3, 3, 3}),
        "Malformed, unsupported and conditional domain syntax stays skipped");
  expectSite(unsupported, Decision::NO_MATCH, 0, "https://site.test/ad.js",
             Party::THIRD, "site.test");
  check(unsupported.matchRequestWithSiteAndEntity({"https", "site.test", "/ad.js", Resource::SCRIPT},
                                                   "https://site.test/ad.js", Party::THIRD, "site.test", "site")
          .line == 7,
        "A slash path with an entity scope uses the authoritative source entity");

  const auto legacy = importHosts(
    "||ads.test^$domain=site.test\n/ad.js$domain=~site.test", dispositions);

  check(dispositions == std::vector<std::uint8_t>({2, 2}),
        "Legacy host import does not accept scopes");
  check(!Ruleset::parse("||ads.test^$domain=site.test"),
        "Manual parser rejects source-domain options");
  expectSite(legacy, Decision::NO_MATCH, 0, {}, Party::THIRD, "site.test",
             "ads.test");

  std::string domains;

  for (std::size_t index = 0; index < dromyuq::MAX_EXTENDED_SOURCE_DOMAINS; ++index) {
    domains += (index ? "|" : "") + std::string("source") +
               std::to_string(index) + ".test";
  }

  const auto names = importFilters(
    "/ad.js$domain=" + domains + "\n/ad.js$domain=" + domains + "|extra.test",
    dispositions);

  check(dispositions == std::vector<std::uint8_t>({1, 5}),
        "Domain entry budget is explicit");
  expectSite(names, Decision::BLOCK, 1, "https://site.test/ad.js",
             Party::UNKNOWN, "source63.test");
  expectSite(names, Decision::NO_MATCH, 0, "https://site.test/ad.js",
             Party::THIRD, "extra.test");

  std::string source;

  for (std::size_t index = 0; index <= dromyuq::MAX_SOURCE_SCOPES; ++index) {
    source += "/budget.js$domain=source" + std::to_string(index) + ".test\n";
  }

  source += "/reuse.js$domain=SOURCE0.TEST|source0.test\n";

  const auto scopes = importFilters(source, dispositions);

  constexpr auto scopeLimit = dromyuq::MAX_SOURCE_SCOPES;
  check(dispositions.size() == scopeLimit + 2 && dispositions[scopeLimit - 1] == 1 &&
          dispositions[scopeLimit] == 5 && dispositions[scopeLimit + 1] == 1,
        "Scope cap preserves existing normalized scopes and reports new excess "
        "sets");

  for (std::size_t index = 0; index < scopeLimit; ++index) {
    expectSite(scopes, Decision::BLOCK, index + 1,
               "https://site.test/budget.js", Party::UNKNOWN,
               "source" + std::to_string(index) + ".test");
  }

  expectSite(scopes, Decision::NO_MATCH, 0, "https://site.test/budget.js",
             Party::UNKNOWN, "source" + std::to_string(scopeLimit) + ".test");
  expectSite(scopes, Decision::BLOCK, scopeLimit + 2, "https://site.test/reuse.js",
             Party::UNKNOWN, "source0.test");

  source.clear();

  for (std::size_t index = 0; index < scopeLimit; ++index) {
    const auto suffix = std::to_string(index);
    const auto domainOption = "$domain=~excluded" + suffix + ".test\n";
    source += "/neg.js" + domainOption;
    source += "/neg-" + suffix + ".js" + domainOption;
  }

  const auto lastExcluded = "excluded" + std::to_string(scopeLimit - 1) + ".test";
  source += "@@/neg.js$domain=~" + lastExcluded + '\n';

  const auto negative = importFilters(source, dispositions);
  for (std::size_t index = 0; index < scopeLimit; ++index) {
    const auto suffix = std::to_string(index);
    const auto url = "https://site.test/neg-" + suffix + ".js";
    expectSite(negative, Decision::BLOCK, index * 2 + 2, url, Party::UNKNOWN, "origin.test");
    expectSite(negative, Decision::NO_MATCH, 0, url, Party::UNKNOWN, "excluded" + suffix + ".test");
  }

  expectSite(negative, Decision::EXCEPTION, scopeLimit * 2 + 1, "https://site.test/neg.js",
             Party::UNKNOWN, "excluded0.test");
  expectSite(negative, Decision::BLOCK, 1, "https://site.test/neg.js",
             Party::UNKNOWN, lastExcluded);
  expectSite(negative, Decision::NO_MATCH, 0, "https://site.test/neg.js",
             Party::UNKNOWN, {});
}

void sharedSourceBudgets() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  std::string source;

  for (std::size_t index = 0; index <= dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    source += "/glob-" + std::to_string(index) + "*$domain=source" +
              std::to_string(index) + ".test\n";
  }

  {
    const auto rules = importFilters(source, dispositions);

    check(dispositions.size() == dromyuq::MAX_NETWORK_PATTERNS + 1 &&
            dispositions[dromyuq::MAX_NETWORK_PATTERNS - 1] == 1 &&
            dispositions[dromyuq::MAX_NETWORK_PATTERNS] == 1,
          "Network pattern budget is shared across scoped matchers");
    const auto last = std::to_string(dromyuq::MAX_NETWORK_PATTERNS - 1);
    const auto beyond = std::to_string(dromyuq::MAX_NETWORK_PATTERNS);

    expectSite(rules, Decision::BLOCK, dromyuq::MAX_NETWORK_PATTERNS,
               "https://site.test/glob-" + last + 'x', Party::UNKNOWN,
               "source" + last + ".test");
    expectSite(rules, Decision::BLOCK, dromyuq::MAX_NETWORK_PATTERNS + 1,
               "https://site.test/glob-" + beyond + 'x', Party::UNKNOWN,
               "source" + beyond + ".test");
  }

  source.clear();

  const auto pattern = "/" + std::string(dromyuq::MAX_FRAGMENT_BYTES - 1, 'a');

  for (std::size_t index = 0;
       index <= dromyuq::MAX_FRAGMENT_INDEX_BYTES / pattern.size(); ++index) {
    source += pattern + "$domain=source" + std::to_string(index) + ".test\n";
  }

  const auto rules = importFilters(source, dispositions);

  check(dispositions.size() == 65 && dispositions[63] == 1 &&
          dispositions[64] == 5,
        "Literal byte budget is shared across scoped matchers");
  expectSite(rules, Decision::BLOCK, 64, "https://site.test" + pattern,
             Party::UNKNOWN, "source63.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test" + pattern,
             Party::UNKNOWN, "source64.test");
}

void sourceLiteralPaths() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules =
    importFilters("/asset.js$script,third-party,domain=single.test\n"
                  "@@/asset.js$script,third-party,domain=except.test\n"
                  "/asset.js$script,third-party,domain=general.test\n"
                  "/never.js$domain=general.test\n"
                  "/asset.js$stylesheet\n*/asset*|$xhr\n"
                  "/asset.js$stylesheet,domain=mixed.test\n"
                  "||site.test^$image,domain=mixed.test\n"
                  "/asset.js$script,domain=network.test\n"
                  "*/asset*|$script,domain=network.test\n",
                  dispositions);

  check(dispositions == std::vector<std::uint8_t>(10, 1),
        "Single and general source indexes retain all imported source lines");

  for (const auto source : {"single.test", "general.test"}) {
    const uint32_t line = std::string_view(source) == "single.test" ? 1 : 3;

    expectSite(rules, Decision::BLOCK, line, "https://site.test/ASSET.JS",
               Party::THIRD, source);
    expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/ASSET.JS",
               Party::FIRST, source);
    expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/ASSET.JS",
               Party::UNKNOWN, source);
    expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/ASSET.JS",
               Party::THIRD, source, "site.test", Resource::IMAGE);
    expectSite(rules, Decision::BLOCK, 5, "https://site.test/ASSET.JS",
               Party::UNKNOWN, source, "site.test", Resource::STYLESHEET);
    expectSite(rules, Decision::BLOCK, 6, "https://site.test/ASSETS",
               Party::UNKNOWN, source, "site.test", Resource::XMLHTTPREQUEST);
    expectSite(rules, Decision::NO_MATCH, 0, {}, Party::THIRD, source);
    expectSite(rules, Decision::NO_MATCH, 0,
               "https://site.test/ASSET.JS#invalid", Party::THIRD, source);
  }

  expectSite(rules, Decision::EXCEPTION, 2, "https://site.test/ASSET.JS",
             Party::THIRD, "except.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/ASSET.JS",
             Party::FIRST, "except.test");
  expectSite(rules, Decision::BLOCK, 8, {}, Party::UNKNOWN, "mixed.test",
             "site.test", Resource::IMAGE);
  expectSite(rules, Decision::NO_MATCH, 0, {}, Party::THIRD, "mixed.test",
             "site.test", Resource::STYLESHEET);
  expectSite(rules, Decision::BLOCK, 10, "https://site.test/ASSETS",
             Party::UNKNOWN, "network.test");

  for (const auto bytes : {128, 129}) {
    const auto pattern = "/" + std::string(bytes - 1, 'a');
    const auto bounded =
      importFilters(pattern + "$domain=boundary.test", dispositions);
    const auto url = "https://site.test/" + std::string(bytes - 1, 'A');

    expectSite(bounded, Decision::BLOCK, 1, url, Party::UNKNOWN,
               "boundary.test");
    expectSite(bounded, Decision::NO_MATCH, 0,
               url.substr(0, url.size() - 1) + 'b', Party::UNKNOWN,
               "boundary.test");
  }
}

void partyAliasPaths() {
  using dromyuq::Party;

  struct Alias {
    std::string_view name;
    Party side;
  };

  constexpr std::array ALIASES{
    Alias{"first-party", Party::FIRST},  Alias{"1p", Party::FIRST},
    Alias{"~third-party", Party::FIRST}, Alias{"~3p", Party::FIRST},
    Alias{"third-party", Party::THIRD},  Alias{"3p", Party::THIRD},
    Alias{"~first-party", Party::THIRD}, Alias{"~1p", Party::THIRD}};

  std::vector<std::uint8_t> dispositions;

  for (const auto &alias : ALIASES) {
    const auto option = std::string(alias.name);
    const auto rules =
      importFilters("! party source\n||party.test^$" + option +
                      ",script\n"
                      "/literal.js$" +
                      option +
                      ",image\n"
                      "*/network*|$xhr," +
                      option +
                      "\n"
                      "/single.js$domain=single.test," +
                      option +
                      ",stylesheet\n"
                      "/multi.js$domain=source.test|~blocked.source.test," +
                      option +
                      ",subdocument\n"
                      "/other.js$domain=source.test|~blocked.source.test," +
                      option +
                      ",subdocument\n"
                      "@@/literal.js?allowed$" +
                      option +
                      ",image\n"
                      "@@/singleton-allow.js$" +
                      option +
                      ",domain=except.test,stylesheet\n"
                      "@@||allowed.party.test^$" +
                      option +
                      ",script\n"
                      "@@*/network*allowed|$" +
                      option + ",xhr\n",
                    dispositions);

    check(dispositions ==
            std::vector<std::uint8_t>({0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1}),
          "All party aliases import with existing resource/domain grammar");

    for (const auto party : {Party::FIRST, Party::THIRD, Party::UNKNOWN}) {
      const bool active = party == alias.side;
      const auto decision = active ? Decision::BLOCK : Decision::NO_MATCH;
      const auto exception = active ? Decision::EXCEPTION : Decision::NO_MATCH;

      expectContext(rules, decision, active ? 2 : 0, {}, party, "party.test");
      expectContext(rules, decision, active ? 3 : 0,
                    "https://site.test/LITERAL.JS", party, "site.test",
                    Resource::IMAGE);
      expectContext(rules, decision, active ? 4 : 0,
                    "https://site.test/NETWORK", party, "site.test",
                    Resource::XMLHTTPREQUEST);
      expectSite(rules, decision, active ? 5 : 0, "https://site.test/SINGLE.JS",
                 party, "single.test", "site.test", Resource::STYLESHEET);
      expectSite(rules, decision, active ? 6 : 0, "https://site.test/MULTI.JS",
                 party, "sub.source.test", "site.test", Resource::SUBDOCUMENT);
      expectContext(rules, exception, active ? 8 : 0,
                    "https://site.test/literal.js?allowed", party, "site.test",
                    Resource::IMAGE);
      expectSite(rules, exception, active ? 9 : 0,
                 "https://site.test/SINGLETON-ALLOW.JS", party, "except.test",
                 "site.test", Resource::STYLESHEET);
      expectContext(rules, exception, active ? 10 : 0, {}, party,
                    "allowed.party.test");
      expectContext(rules, exception, active ? 11 : 0,
                    "https://site.test/network?allowed", party, "site.test",
                    Resource::XMLHTTPREQUEST);
    }

    expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/multi.js",
               alias.side, "blocked.source.test", "site.test",
               Resource::SUBDOCUMENT);
    expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/single.js",
               alias.side, {}, "site.test", Resource::STYLESHEET);
    expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/literal.js",
                  alias.side, "site.test", Resource::SCRIPT);
    expect(rules, Decision::NO_MATCH, 0, "party.test");

    const auto legacy = importHosts("||party.test^$" + option, dispositions);

    check(dispositions == std::vector<std::uint8_t>({2}),
          "Legacy host importer keeps rejecting contextual party options");
    check(!Ruleset::parse("||party.test^$" + option),
          "Manual grammar keeps its original resource-only options");
    expectContext(legacy, Decision::NO_MATCH, 0, {}, alias.side, "party.test");
  }
}

void methodFilters() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("/method-test$xmlhttprequest,method=get|~post\n"
                                   "/method-scope$xmlhttprequest,method=post,domain=owner.test\n"
                                   "/method-cancel$xmlhttprequest,method=get\n"
                                   "/method-cancel$badfilter,xmlhttprequest,method=get\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 7, 8}),
        "HTTP method scopes import and preserve cancellation identity");
  const auto match = [&](std::string_view path, std::string_view method, std::string_view source) {
    return rules.matchRequestWithSite({"https", "site.test", path, Resource::XMLHTTPREQUEST, method},
                                      "https://site.test" + std::string(path), Party::THIRD, source);
  };
  check(match("/method-test", "GET", {}).decision == Decision::BLOCK &&
          match("/method-test", "get", {}).decision == Decision::BLOCK &&
          match("/method-test", "PUT", {}).decision == Decision::BLOCK &&
          match("/method-test", "POST", {}).decision == Decision::NO_MATCH &&
          match("/method-test", "Get", {}).decision == Decision::NO_MATCH &&
          match("/method-test", "", {}).decision == Decision::NO_MATCH,
        "Method filters use reference positive-or-negative semantics and exact spelling");
  check(match("/method-scope", "POST", "owner.test").decision == Decision::BLOCK &&
          match("/method-scope", "POST", {}).decision == Decision::NO_MATCH &&
          match("/method-scope", "GET", "owner.test").decision == Decision::NO_MATCH &&
          match("/method-cancel", "GET", {}).decision == Decision::NO_MATCH,
        "Method and hostname scopes intersect without affecting canceled rules");
  importFilters("/bad-method$method=brew\n"
                "/bad-negative$method=~brew\n"
                "/bad-mixed$method=get|brew\n"
                "/bad-case$method=Get\n",
                dispositions);
  check(dispositions == std::vector<std::uint8_t>({2, 2, 2, 2}),
        "Unknown method names are reported as unsupported even when mixed with known names");
  importFilters("/same-method$script,method=GET\n"
                "/same-method$badfilter,script,method=get\n"
                "/negative-method$script,method=~POST\n",
                dispositions);
  check(dispositions == std::vector<std::uint8_t>({7, 8, 1}),
        "Uppercase and lowercase methods share cancellation identity");
}

void strictPartyFilters() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "/strict-first.js$script,strict1p\n"
    "/strict-third.js$script,strict3p\n"
    "/sibling.js$script,1p,strict3p\n"
    "/both.js$script,strict1p,strict3p\n"
    "/cancel.js$script,strict1p\n"
    "/cancel.js$badfilter,script,strict-first-party\n"
    "/identity.js$script,strict1p\n"
    "/identity.js$script,badfilter,1p\n"
    "/negative.js$script,~strict1p\n"
    "/duplicate.js$script,strict1p,strict-first-party\n",
    dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 1, 7, 8, 1, 8, 2, 2}),
        "Strict party options validate aliases and cancellation identity");

  expectSite(rules, Decision::BLOCK, 1, "https://ads.example.test/strict-first.js",
             Party::FIRST, "ADS.EXAMPLE.TEST.", "ads.example.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://ads.example.test/strict-first.js",
             Party::FIRST, "page.example.test", "ads.example.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://ads.example.test/strict-first.js",
             Party::FIRST, {}, "ads.example.test");
  expectSite(rules, Decision::BLOCK, 2, "https://ads.example.test/strict-third.js",
             Party::FIRST, "page.example.test", "ads.example.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://ads.example.test/strict-third.js",
             Party::FIRST, "ads.example.test", "ads.example.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://ads.example.test/strict-third.js",
             Party::THIRD, {}, "ads.example.test");
  expectSite(rules, Decision::BLOCK, 3, "https://ads.example.test/sibling.js",
             Party::FIRST, "page.example.test", "ads.example.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://ads.example.test/sibling.js",
             Party::THIRD, "other.test", "ads.example.test");
  expectSite(rules, Decision::BLOCK, 4, "https://ads.example.test/both.js",
             Party::UNKNOWN, {}, "ads.example.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://ads.example.test/cancel.js",
             Party::FIRST, "ads.example.test", "ads.example.test");
  expectSite(rules, Decision::BLOCK, 7, "https://ads.example.test/identity.js",
             Party::FIRST, "ads.example.test", "ads.example.test");
}

void partyTokenCombinations() {
  using dromyuq::Party;

  struct Option {
    std::string_view name;
    int token;
    Party side;
  };

  constexpr std::array OPTIONS{
    Option{"first-party", 1, Party::FIRST},  Option{"1p", 1, Party::FIRST},
    Option{"~first-party", 1, Party::THIRD}, Option{"~1p", 1, Party::THIRD},
    Option{"third-party", 3, Party::THIRD},  Option{"3p", 3, Party::THIRD},
    Option{"~third-party", 3, Party::FIRST}, Option{"~3p", 3, Party::FIRST}};

  std::vector<std::uint8_t> dispositions;

  // Duplicate detection uses the source token, not the effective side after
  // negation. Two distinct tokens union their sides before normalization.
  for (const auto &first : OPTIONS) {
    for (const auto &second : OPTIONS) {
      const auto options =
        std::string(first.name) + ',' + std::string(second.name);
      const bool supported = first.token != second.token;
      const bool both = first.side != second.side;
      const auto rules =
        importFilters("||party.test^$script," + options +
                        "\n"
                        "/combination.js$image," +
                        options +
                        "\n"
                        "*/combination*|$xhr," +
                        options +
                        "\n"
                        "/combination.js$css,domain=single.test," +
                        options +
                        "\n"
                        "/combination.js$frame,domain=general.test," +
                        options +
                        "\n"
                        "/dummy.js$frame,domain=general.test," +
                        options,
                      dispositions);

      check(
        dispositions == std::vector<std::uint8_t>(6, supported ? 1 : 2),
        "Aliases and negations retain the exact two-token duplicate contract");

      for (const auto party : {Party::FIRST, Party::THIRD, Party::UNKNOWN}) {
        const bool active = supported && (both || party == first.side);
        const auto decision = active ? Decision::BLOCK : Decision::NO_MATCH;

        expectContext(rules, decision, active ? 1 : 0, {}, party, "party.test");
        expectContext(rules, decision, active ? 2 : 0,
                      "https://site.test/COMBINATION.JS", party, "site.test",
                      Resource::IMAGE);
        expectContext(rules, decision, active ? 3 : 0,
                      "https://site.test/COMBINATION", party, "site.test",
                      Resource::XMLHTTPREQUEST);
        expectSite(rules, decision, active ? 4 : 0,
                   "https://site.test/COMBINATION.JS", party, "single.test",
                   "site.test", Resource::STYLESHEET);
        expectSite(rules, decision, active ? 5 : 0,
                   "https://site.test/COMBINATION.JS", party, "general.test",
                   "site.test", Resource::SUBDOCUMENT);
      }

      expect(rules, supported && both ? Decision::BLOCK : Decision::NO_MATCH,
             supported && both ? 1 : 0, "party.test");
    }
  }

  const auto invalid =
    importFilters("/bad.js$first-party=1\n/bad.js$3p=1\n/bad.js$~~1p\n"
                  "/bad.js$~strict1p\n/bad.js$~strict3p\n/bad.js$unknown-party\n"
                  "!#if false &&\n/bad.js$1p\n!#else\n/bad.js$~1p\n!#endif\n",
                  dispositions);

  check(dispositions ==
          std::vector<std::uint8_t>({2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3}),
        "Unsupported party syntax and conditionals are never broadened");
  expectContext(invalid, Decision::NO_MATCH, 0, "https://site.test/bad.js",
                Party::FIRST);
}

void partyLiteralPriorityAndBudget() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "/same.js$3p\n/same.js$1p\n/same.js\n"
    "@@/same.js?allow$1p\n@@/same.js?allow\n@@/same.js?allow$3p\n",
    dispositions);

  expectContext(rules, Decision::BLOCK, 2, "https://site.test/SAME.JS",
                Party::FIRST);
  expectContext(rules, Decision::BLOCK, 1, "https://site.test/SAME.JS",
                Party::THIRD);
  expectContext(rules, Decision::BLOCK, 3, "https://site.test/SAME.JS",
                Party::UNKNOWN);
  expectContext(rules, Decision::EXCEPTION, 4,
                "https://site.test/same.js?allow", Party::FIRST);
  expectContext(rules, Decision::EXCEPTION, 5,
                "https://site.test/same.js?allow", Party::THIRD);
  expectContext(rules, Decision::EXCEPTION, 5,
                "https://site.test/same.js?allow", Party::UNKNOWN);

  const auto mixed = importFilters(
    "/multi.js$1p,image,css,~script,domain=origin.test|~blocked.origin.test\n"
    "/dummy.js$3p,frame,domain=origin.test|~blocked.origin.test\n"
    "@@*/multi*allowed|$first-party,xhr\n",
    dispositions);

  for (const auto resource : dromyuq::SUPPORTED_RESOURCES) {
    const bool included =
      resource == Resource::IMAGE || resource == Resource::STYLESHEET;

    expectSite(mixed, included ? Decision::BLOCK : Decision::NO_MATCH,
               included ? 1 : 0, "https://site.test/MULTI.JS", Party::FIRST,
               "origin.test", "site.test", resource);
    expectSite(mixed, Decision::NO_MATCH, 0, "https://site.test/multi.js",
               Party::UNKNOWN, "origin.test", "site.test", resource);
    expectSite(mixed, Decision::NO_MATCH, 0, "https://site.test/multi.js",
               Party::FIRST, "blocked.origin.test", "site.test", resource);
  }

  expectContext(mixed, Decision::EXCEPTION, 3,
                "https://site.test/multi?allowed", Party::FIRST, "site.test",
                Resource::XMLHTTPREQUEST);
  expectContext(mixed, Decision::NO_MATCH, 0, "https://site.test/multi?allowed",
                Party::UNKNOWN, "site.test", Resource::XMLHTTPREQUEST);

  const auto pattern = "/" + std::string(dromyuq::MAX_FRAGMENT_BYTES - 1, 'a');
  std::string source;

  for (std::size_t index = 0;
       index <= dromyuq::MAX_FRAGMENT_INDEX_BYTES / pattern.size(); ++index) {
    source += pattern + (index % 2 == 0 ? "$1p\n" : "$3p\n");
  }

  const auto bounded = importFilters(source, dispositions);

  check(dispositions.size() == 65 && dispositions[63] == 1 &&
          dispositions[64] == 5,
        "Both party indexes share the original literal-byte budget");
  expectContext(bounded, Decision::BLOCK, 1, "https://site.test" + pattern,
                Party::FIRST);
  expectContext(bounded, Decision::BLOCK, 2, "https://site.test" + pattern,
                Party::THIRD);
  expectContext(bounded, Decision::NO_MATCH, 0, "https://site.test" + pattern,
                Party::UNKNOWN);
}

void literalHostPrefixes() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "||prefix.test\n||192.0.2.$script\n||full.test^$script\n"
    "@@||prefix.test$image,domain=page.test\n"
    "||cancel.test$image\n||cancel.test^$image,badfilter\n"
    "||typed-prefix.test$image\n",
    dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 1, 7, 8, 1}),
        "Dotted hostname prefixes share cancellation and ordering");

  for (const auto host : {"prefix.test", "prefix.test-suffix.test",
                         "sub.prefix.test.more.test", "prefix.test."}) {
    expectContext(rules, Decision::BLOCK, 1,
                  "https://" + std::string(host) + ":8443/picture.png",
                  Party::THIRD, host, Resource::IMAGE);
  }
  expectContext(rules, Decision::NO_MATCH, 0, "https://nearprefix.test/ad.png",
                Party::THIRD, "nearprefix.test", Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://other.test/?url=https://prefix.test/ad.png",
                Party::THIRD, "other.test", Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://prefix.test@other.test/ad.png", Party::THIRD,
                "other.test", Resource::IMAGE);
  expectContext(rules, Decision::BLOCK, 7, "https://sub.typed-prefix.test/ad.png",
                Party::THIRD, "sub.typed-prefix.test", Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0, "https://typed-prefix.test/ad.png",
                Party::THIRD, "typed-prefix.test", Resource::SCRIPT);
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://typed-prefix.test-extension.test/ad.png", Party::THIRD,
                "typed-prefix.test-extension.test", Resource::IMAGE);
  expectContext(rules, Decision::BLOCK, 2, "https://192.0.2.42/ad.js",
                Party::THIRD, "192.0.2.42");
  expectContext(rules, Decision::BLOCK, 2, "https://sub.192.0.2.test/ad.js",
                Party::THIRD, "sub.192.0.2.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://full.test.more.test/ad.js",
                Party::THIRD, "full.test.more.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://cancel.test/ad.png",
                Party::THIRD, "cancel.test", Resource::IMAGE);
  expectSite(rules, Decision::EXCEPTION, 4, "https://prefix.test/ad.png",
             Party::THIRD, "page.test", "prefix.test", Resource::IMAGE);
}

void underscoreHostnames() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("||fb_servpub-a.akamaihd.net^\n"
                                   "||_leading.test^\n||bad_.test^\n||final.test_^\n"
                                   "||-leading.test^\n||trailing-.test^\n"
                                   "||cancel_name.test^\n||cancel_name.test^$badfilter\n",
                                   dispositions);
  check(dispositions[0] == 1 && dispositions[1] == 2 && dispositions[2] == 1 && dispositions[3] == 2 &&
          dispositions[4] == 2 && dispositions[5] == 2 && dispositions[6] == 7 && dispositions[7] == 8,
        "Underscores are allowed only after the first character in non-final labels");
  expectContext(rules, Decision::BLOCK, 1, "https://fb_servpub-a.akamaihd.net/asset", Party::THIRD,
                "fb_servpub-a.akamaihd.net");
  expectContext(rules, Decision::BLOCK, 1, "https://sub.fb_servpub-a.akamaihd.net/asset", Party::THIRD,
                "sub.fb_servpub-a.akamaihd.net");
  expectContext(rules, Decision::NO_MATCH, 0, "https://xfb_servpub-a.akamaihd.net/asset", Party::THIRD,
                "xfb_servpub-a.akamaihd.net");
  expectContext(rules, Decision::NO_MATCH, 0, "https://cancel_name.test/asset", Party::THIRD, "cancel_name.test");
  const auto scoped = importFilters("||fb_servpub-a.akamaihd.net^$domain=~excluded.test\n"
                                    "||scope.test^$domain=bad_host.test\n",
                                    dispositions);
  check(dispositions[0] == 1 && dispositions[1] == 2, "Destination underscores do not widen source scope syntax");
  expectSite(scoped, Decision::NO_MATCH, 0, "https://fb_servpub-a.akamaihd.net/asset", Party::THIRD, "bad_host.test",
             "fb_servpub-a.akamaihd.net");
  expectSite(scoped, Decision::BLOCK, 1, "https://fb_servpub-a.akamaihd.net/asset", Party::THIRD, "owner.test",
             "fb_servpub-a.akamaihd.net");
}

void numericIPv6() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("||[::1]^$script\n||[::]^$image\n"
                                   "/scoped$script,domain=[::1]|~[::2]\n"
                                   "||[2001:db8::1]^$script\n||[2001:0db8:0:0:0:0:0:1]^$script,badfilter\n"
                                   "||[::ffff:127.0.0.1]^\n||[fe80::1%25eth0]^\n"
                                   "||[1:2:3:4:5:6:7:8::]^\n||[::1].^\n"
                                   "/negative$script,domain=~[::2]\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 7, 8, 2, 2, 2, 2, 1}),
        "Numeric IPv6 host and source aliases are exact and reject unsupported address forms");
  expectSite(rules, Decision::BLOCK, 1, "https://[::1]/asset.js", Party::THIRD, "other.test", "0:0:0:0:0:0:0:1");
  expectSite(rules, Decision::NO_MATCH, 0, "https://[::2]/asset.js", Party::THIRD, "other.test", "::2");
  expectSite(rules, Decision::BLOCK, 1, "https://user:pass@[::1]:8443/asset.js", Party::THIRD, "other.test", "::1");
  expectSite(rules, Decision::NO_MATCH, 0, "https://[1:2:3:4:5:6:7:8::]/asset.js", Party::THIRD, "other.test",
             "1:2:3:4:5:6:7:8::");
  expectSite(rules, Decision::BLOCK, 2, "https://[::]/asset.js", Party::THIRD, "other.test", "0:0:0:0:0:0:0:0",
             Resource::IMAGE);
  const auto source = rules.matchRequestWithSite({"http", "site.test", "/scoped", Resource::SCRIPT},
                                                 "http://site.test/scoped", Party::THIRD, "0:0:0:0:0:0:0:1");
  check(source.decision == Decision::BLOCK && source.line == 3, "IPv6 source aliases select the exact scope");
  const auto bracketed = rules.matchRequestWithSite({"http", "site.test", "/scoped", Resource::SCRIPT},
                                                    "http://site.test/scoped", Party::THIRD, "[::1]");
  check(bracketed.decision == Decision::NO_MATCH, "Bracketed runtime source is unknown");
  const auto excluded = rules.matchRequestWithSite({"http", "site.test", "/scoped", Resource::SCRIPT},
                                                   "http://site.test/scoped", Party::THIRD, "::2");
  check(excluded.decision == Decision::NO_MATCH, "IPv6 negative source scope remains exact");
  for (const auto invalid : {"::1.", "[::1]."}) {
    const auto unknown = rules.matchRequestWithSite({"http", "site.test", "/negative", Resource::SCRIPT},
                                                    "http://site.test/negative", Party::THIRD, invalid);
    check(unknown.decision == Decision::NO_MATCH, "Malformed IPv6 source is unknown, not a DNS root-dot alias");
    const auto target = rules.matchRequestWithSite({"http", invalid, "/asset", Resource::SCRIPT}, "http://[::1]/asset",
                                                   Party::THIRD, "owner.test");
    check(target.decision == Decision::NO_MATCH, "Malformed IPv6 destination is rejected");
  }
}

void fixedHostSemantics() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules =
    importFilters("! fixed source\n||ads.test/banner^$script\n"
                  "@@||ads.test/banner?allow|$script\n||ads.test/plain$script\n"
                  "||ads.test/end|$image\n||ads.test/sep^|$stylesheet\n"
                  "||ads.test:8080/port^$xhr\n||ads.test^|$subdocument\n"
                  "||127.0.0.1/banner^$script\n||ads.test/a^b$script\n"
                  "||ads.test/wild*|$script\n",
                  dispositions);

  check(dispositions ==
          std::vector<std::uint8_t>({0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1}),
        "Fixed host patterns and remaining general patterns retain their "
        "source lines");

  for (const auto host : {"ads.test", "sub.ads.test", "SUB.ADS.TEST"}) {
    expectContext(rules, Decision::BLOCK, 2,
                  "https://" + std::string(host) + "/BANNER?x", Party::UNKNOWN,
                  host);
  }

  for (const auto host : {"badads.test", "ads.test.evil"}) {
    expectContext(rules, Decision::NO_MATCH, 0,
                  "https://" + std::string(host) + "/banner", Party::THIRD,
                  host);
  }

  for (const auto url : {"https://other.test/ads.test/banner",
                         "https://other.test/?url=https://ads.test/banner",
                         "https://ads.test@other.test/banner"}) {
    expectContext(rules, Decision::NO_MATCH, 0, url, Party::THIRD,
                  "other.test");
  }

  expectContext(rules, Decision::BLOCK, 2, "https://user:pass@ads.test/banner",
                Party::FIRST, "ads.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://ads.test/banner",
                Party::THIRD, "other.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://ads.test:8080/banner",
                Party::THIRD, "ads.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://ads.test:bad/banner",
                Party::THIRD, "ads.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://ads.test./banner",
                Party::THIRD, "ads.test.");
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://ads.test/banner#fragment", Party::THIRD, "ads.test");
  expectContext(rules, Decision::NO_MATCH, 0, {}, Party::THIRD, "ads.test");
  expect(rules, Decision::NO_MATCH, 0, "ads.test", "/banner");

  for (const auto suffix :
       {"", "/next", "?query", "=x", "&k", ":8080", "+", ";", "~", "@"}) {
    expectContext(rules, Decision::BLOCK, 2,
                  std::string("https://ads.test/banner") + suffix,
                  Party::UNKNOWN, "ads.test");
  }

  for (const auto suffix : {"X", "1", "_", "-", ".", "%2f"}) {
    expectContext(rules, Decision::NO_MATCH, 0,
                  std::string("https://ads.test/banner") + suffix, Party::THIRD,
                  "ads.test");
  }

  expectContext(rules, Decision::EXCEPTION, 3, "https://ads.test/banner?allow",
                Party::UNKNOWN, "ads.test");
  expectContext(rules, Decision::BLOCK, 2, "https://ads.test/banner?allow&x",
                Party::UNKNOWN, "ads.test");
  expectContext(rules, Decision::BLOCK, 4, "https://ads.test/plain-extension",
                Party::UNKNOWN, "ads.test");
  expectContext(rules, Decision::BLOCK, 5, "https://ads.test/end",
                Party::UNKNOWN, "ads.test", Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0, "https://ads.test/end?x",
                Party::THIRD, "ads.test", Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0, "https://ads.test/end/",
                Party::THIRD, "ads.test", Resource::IMAGE);

  for (const auto suffix : {"", "?", "/"}) {
    expectContext(rules, Decision::BLOCK, 6,
                  std::string("https://ads.test/sep") + suffix, Party::UNKNOWN,
                  "ads.test", Resource::STYLESHEET);
  }

  for (const auto suffix : {"?x", "/next", "X", "%20"}) {
    expectContext(rules, Decision::NO_MATCH, 0,
                  std::string("https://ads.test/sep") + suffix, Party::THIRD,
                  "ads.test", Resource::STYLESHEET);
  }

  expectContext(rules, Decision::BLOCK, 7, "https://ads.test:8080/PORT?x",
                Party::UNKNOWN, "ads.test", Resource::XMLHTTPREQUEST);
  expectContext(rules, Decision::NO_MATCH, 0, "https://ads.test:8081/port",
                Party::THIRD, "ads.test", Resource::XMLHTTPREQUEST);

  for (const auto tail : {"", "/", "?"}) {
    expectContext(rules, Decision::BLOCK, 8,
                  std::string("https://ads.test") + tail, Party::UNKNOWN,
                  "ads.test", Resource::SUBDOCUMENT);
  }

  for (const auto tail : {":8080", "/frame"}) {
    expectContext(rules, Decision::NO_MATCH, 0,
                  std::string("https://ads.test") + tail, Party::THIRD,
                  "ads.test", Resource::SUBDOCUMENT);
  }

  expectContext(rules, Decision::BLOCK, 9, "https://127.0.0.1/banner",
                Party::UNKNOWN, "127.0.0.1");
  expectContext(rules, Decision::NO_MATCH, 0, "https://sub.127.0.0.1/banner",
                Party::THIRD, "sub.127.0.0.1");
  expectContext(rules, Decision::NO_MATCH, 0, "https://127.0.0.10/banner",
                Party::THIRD, "127.0.0.10");
  expectContext(rules, Decision::BLOCK, 10, "https://ads.test/a/b",
                Party::UNKNOWN, "ads.test");
  expectContext(rules, Decision::BLOCK, 11, "https://ads.test/wild-asset",
                Party::UNKNOWN, "ads.test");
}

void fixedHostPriorityAndScope() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto earlierNfa = importFilters(
    "! priority\n@@||ads.test/wild*allowed|$script\n"
    "||ads.test/wild^$script\n@@||ads.test/wild?allowed|$script\n"
    "/wild?other$script\n||ads.test^$script\n@@/wild?allowed$script\n",
    dispositions);

  expectContext(earlierNfa, Decision::EXCEPTION, 2,
                "https://ads.test/wild?allowed", Party::UNKNOWN, "ads.test");
  expectContext(earlierNfa, Decision::BLOCK, 3, "https://ads.test/wild?other",
                Party::UNKNOWN, "ads.test");

  const auto earlierFixed =
    importFilters("@@||ads.test/path^$script\n@@||ads.test/path*|$script\n"
                  "@@/path$script\n||ads.test^$script",
                  dispositions);

  expectContext(earlierFixed, Decision::EXCEPTION, 1, "https://ads.test/path?x",
                Party::UNKNOWN, "ads.test");

  const auto scoped = importFilters(
    "! scoped "
    "fixed\n||ads.test/"
    "gated^$1p,script,domain=origin.test|~blocked.origin.test\n"
    "@@||ads.test/gated?allow|$~3p,script,domain=allow.origin.test\n"
    "/scoped.js$css,domain=origin.test|~blocked.origin.test\n"
    "||ads.test/data^$xhr,3p,domain=origin.test\n",
    dispositions);

  expectSite(scoped, Decision::BLOCK, 2, "https://ads.test/GATED?x",
             Party::FIRST, "origin.test", "ads.test");
  expectSite(scoped, Decision::NO_MATCH, 0, "https://ads.test/gated?x",
             Party::THIRD, "origin.test", "ads.test");
  expectSite(scoped, Decision::NO_MATCH, 0, "https://ads.test/gated?x",
             Party::UNKNOWN, "origin.test", "ads.test");
  expectSite(scoped, Decision::NO_MATCH, 0, "https://ads.test/gated?x",
             Party::FIRST, "blocked.origin.test", "ads.test");
  expectSite(scoped, Decision::EXCEPTION, 3, "https://ads.test/gated?allow",
             Party::FIRST, "allow.origin.test", "ads.test");
  expectSite(scoped, Decision::BLOCK, 2, "https://ads.test/gated?allow",
             Party::FIRST, "origin.test", "ads.test");
  expectSite(scoped, Decision::BLOCK, 4, "https://ads.test/SCOPED.JS",
             Party::UNKNOWN, "origin.test", "ads.test", Resource::STYLESHEET);
  expectSite(scoped, Decision::NO_MATCH, 0, "https://ads.test/scoped.js",
             Party::FIRST, "blocked.origin.test", "ads.test",
             Resource::STYLESHEET);
  expectSite(scoped, Decision::BLOCK, 5, "https://ads.test/DATA?x",
             Party::THIRD, "origin.test", "ads.test", Resource::XMLHTTPREQUEST);
  expectSite(scoped, Decision::NO_MATCH, 0, "https://ads.test/data?x",
             Party::UNKNOWN, "origin.test", "ads.test",
             Resource::XMLHTTPREQUEST);
  expectSite(scoped, Decision::NO_MATCH, 0, {}, Party::FIRST, "origin.test",
             "ads.test");
  expectContext(scoped, Decision::NO_MATCH, 0, "https://ads.test/gated?x",
                Party::FIRST, "ads.test");
}

void fixedHostCoverageAndBudgets() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  std::string source;

  // These remain genuinely NFA rules after fixed hostname patterns move out.
  for (std::size_t index = 0; index < dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    source += "*/nfa-" + std::to_string(index) + "*|$script\n";
  }

  constexpr std::size_t FIXED_COUNT = 512;

  for (std::size_t index = 0; index < FIXED_COUNT; ++index) {
    source += "||fixed.test/path-" + std::to_string(index) + "^$script\n";
  }

  source += "*/last*|$script\n||fixed.test/internal^separator$script\n";

  {
    const auto rules = importFilters(source, dispositions);

    check(
      dispositions.size() == dromyuq::MAX_NETWORK_PATTERNS + FIXED_COUNT + 2 &&
        dispositions[dromyuq::MAX_NETWORK_PATTERNS - 1] == 1 &&
        dispositions[dromyuq::MAX_NETWORK_PATTERNS] == 1 &&
        dispositions[dromyuq::MAX_NETWORK_PATTERNS + FIXED_COUNT - 1] == 1 &&
        dispositions[dromyuq::MAX_NETWORK_PATTERNS + FIXED_COUNT] == 1 &&
        dispositions[dromyuq::MAX_NETWORK_PATTERNS + FIXED_COUNT + 1] == 1,
      "Fixed and hostname-indexed automata retain independent capacities");
    expectContext(
      rules, Decision::BLOCK, dromyuq::MAX_NETWORK_PATTERNS + FIXED_COUNT + 2,
      "https://fixed.test/internal/separator", Party::UNKNOWN, "fixed.test");
    expectContext(
      rules, Decision::BLOCK, dromyuq::MAX_NETWORK_PATTERNS + FIXED_COUNT,
      "https://fixed.test/path-511?x", Party::UNKNOWN, "fixed.test");
    expectContext(rules, Decision::BLOCK, 1, "https://site.test/nfa-0x",
                  Party::UNKNOWN);
    expectContext(rules, Decision::BLOCK, dromyuq::MAX_NETWORK_PATTERNS + FIXED_COUNT + 1,
                  "https://site.test/lastx", Party::UNKNOWN);
  }

  source.clear();

  constexpr auto combined = dromyuq::MAX_FIXED_HOST_RULES + dromyuq::MAX_LATE_SCOPED_FIXED_HOST_RULES;
  for (std::size_t index = 0; index <= combined; ++index) {
    source += "||host" + std::to_string(index) + ".test/path^$domain=" +
              (index % 2 == 0 ? "first.test\n" : "second.test\n");
  }

  {
    const auto rules = importFilters(source, dispositions);

    check(dispositions.size() == combined + 1 && dispositions[combined - 1] == 1 && dispositions[combined] == 5,
          "The fixed rule-count budgets are global across source scopes");
    expectSite(rules, Decision::BLOCK, 4096, "https://host4095.test/path?x",
               Party::UNKNOWN, "second.test", "host4095.test");
    expectSite(rules, Decision::BLOCK, 4097, "https://host4096.test/path?x", Party::UNKNOWN, "first.test",
               "host4096.test");
  }

  source.clear();

  const std::string host = "bytes.test";
  const auto body =
    host + "/" +
    std::string(dromyuq::MAX_NETWORK_PATTERN_BYTES - host.size() - 2, 'a') +
    "^";
  const auto accepted = dromyuq::MAX_FIXED_HOST_BYTES / body.size();

  for (std::size_t index = 0; index <= accepted; ++index) {
    source += "||" + body +
              "$domain=" + (index % 2 == 0 ? "first.test\n" : "second.test\n");
  }

  source += "*/free-nfa*|\n/free-literal.js\n";

  const auto rules = importFilters(source, dispositions);

  check(body.size() == 256 && dispositions.size() == accepted + 3 &&
          dispositions[accepted - 1] == 1 && dispositions[accepted] == 5 &&
          dispositions[accepted + 1] == 1 && dispositions[accepted + 2] == 1,
        "Fixed string bytes are global across scopes, independent of "
        "NFA/literal budgets");
  expectSite(rules, Decision::BLOCK, 1,
             "https://" + body.substr(0, body.size() - 1), Party::UNKNOWN,
             "first.test", host);
  expectSite(rules, Decision::BLOCK, 2,
             "https://" + body.substr(0, body.size() - 1), Party::UNKNOWN,
             "second.test", host);
  expectContext(rules, Decision::BLOCK, static_cast<uint32_t>(accepted + 2),
                "https://site.test/free-nfax", Party::UNKNOWN);
  expectContext(rules, Decision::BLOCK, static_cast<uint32_t>(accepted + 3),
                "https://site.test/free-literal.js", Party::UNKNOWN);

  const auto tooLong =
    importFilters("||long.test/" + std::string(256, 'a'), dispositions);

  check(dispositions == std::vector<std::uint8_t>({5}),
        "Fixed patterns retain the existing per-body byte cap");
  expectContext(tooLong, Decision::NO_MATCH, 0, "https://long.test/path",
                Party::UNKNOWN, "long.test");
}

void anchoredNetworkBudgets() {
  using dromyuq::ImportLimitReason;
  using dromyuq::MAX_KEYED_NETWORK_PATTERNS;
  using dromyuq::MAX_KEYED_REQUEST_PATTERNS;
  using dromyuq::MAX_LATE_KEYED_NETWORK_PATTERNS;

  const auto lastReason = [](const std::string &source, std::size_t count) {
    std::vector<std::uint8_t> dispositions(count);
    std::vector<ImportLimitReason> reasons(count);
    std::uint32_t lines = 0;
    const auto rules = Ruleset::importFilters(source, dispositions, lines, reasons);
    check(rules && lines == count && dispositions.back() == 5 &&
            std::ranges::count(dispositions, 1) == static_cast<std::ptrdiff_t>(count - 1),
          "The hostname budget refuses only the final rule");
    return reasons.back();
  };

  std::string descendants;
  for (std::size_t index = 0; index < MAX_KEYED_REQUEST_PATTERNS; ++index) {
    descendants += "||child.ads.test/*late^$domain=~page" +
                   std::to_string(index) + ".test\n";
  }
  check(lastReason(descendants + "||ads.test/*late^\n",
                   MAX_KEYED_REQUEST_PATTERNS + 1) == ImportLimitReason::KEYED_REQUEST_WORK,
        "A late parent cannot overcommit simultaneously selected descendants and scopes");
  check(lastReason("||ads.test/*late^\n" + descendants,
                   MAX_KEYED_REQUEST_PATTERNS + 1) == ImportLimitReason::KEYED_REQUEST_WORK,
        "A new descendant includes the selected work of its ancestors");

  constexpr auto STORED_PATTERNS = MAX_KEYED_NETWORK_PATTERNS + MAX_LATE_KEYED_NETWORK_PATTERNS;
  std::string distinct;
  for (std::size_t index = 0; index <= STORED_PATTERNS; ++index) {
    distinct += "||ad" + std::to_string(index) + ".test/*late^\n";
  }
  check(lastReason(distinct, STORED_PATTERNS + 1) == ImportLimitReason::KEYED_NETWORK_COUNT,
        "Unrelated hostnames share the stored automaton count budget");

  std::string late = descendants;
  for (std::size_t index = MAX_KEYED_REQUEST_PATTERNS; index < MAX_KEYED_NETWORK_PATTERNS; ++index) {
    late += "||spare" + std::to_string(index) + ".test/*late^\n";
  }
  late += "||spare.test/*late^\n";
  check(lastReason(late + "||ads.test/*late^\n", MAX_KEYED_NETWORK_PATTERNS + 2) ==
          ImportLimitReason::KEYED_REQUEST_WORK,
        "Late storage cannot overcommit simultaneously selected descendants and scopes");

  const auto longTail = "/" + std::string(230, 'p') + "*tail^\n";
  std::string shared;
  for (std::size_t index = 0; index < 4; ++index) {
    shared += "||ads.test" + longTail;
  }
  check(lastReason(shared, 4) == ImportLimitReason::KEYED_REQUEST_WORK,
        "The selected state budget can be reached before the pattern count");

  std::string stored;
  std::size_t charged = 0;
  std::size_t count = 0;
  constexpr auto STORED_STATES = dromyuq::MAX_KEYED_NETWORK_STATES + dromyuq::MAX_LATE_KEYED_NETWORK_STATES;
  while (charged <= STORED_STATES) {
    const auto body = "ad" + std::to_string(count++) + ".test" + longTail;
    charged += body.size(); // The newline takes the place of the accepting state.
    stored += "||" + body;
  }
  check(lastReason(stored, count) == ImportLimitReason::KEYED_NETWORK_STATES,
        "Unrelated hostnames also share the stored state budget");

  std::string labels;
  constexpr auto ALL_LABEL_PATTERNS = dromyuq::MAX_LABEL_NETWORK_PATTERNS + dromyuq::MAX_EXTRA_LABEL_NETWORK_PATTERNS;
  for (std::size_t index = 0; index <= ALL_LABEL_PATTERNS; ++index) {
    labels += "||seed*/label-" + std::to_string(index) + "^$domain=~ignored" + std::to_string(index) + ".test\n";
  }
  check(lastReason(labels, ALL_LABEL_PATTERNS + 1) == ImportLimitReason::LABEL_NETWORK_COUNT,
        "First-label wildcard rule count is shared across scopes");

  constexpr std::string_view LABEL_START = "long.*/";
  constexpr std::size_t STATES_PER_RULE = dromyuq::MAX_NETWORK_PATTERN_BYTES;
  const auto body = std::string(LABEL_START) +
                    std::string(STATES_PER_RULE - LABEL_START.size() - 2, 'p') + '^';
  std::string labelStates;
  const auto labelCount = (dromyuq::MAX_LABEL_NETWORK_STATES / STATES_PER_RULE) + 1;
  for (std::size_t index = 0; index < labelCount; ++index) {
    labelStates += "||" + body + '\n';
  }
  check(lastReason(labelStates, labelCount) == ImportLimitReason::LABEL_NETWORK_STATES,
        "First-label wildcard state exhaustion does not depend on rule count");
}

void firstLabelWildcards() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("||asset.edge.*/promo/\n@@||asset.edge.*/promo/allow$script\n"
                                   "||cas.*.asset.test^$script,important\n||ho*st.test/path\n"
                                   "||filemoon-*/js/baf.js\n||util-*.example.test^\n"
                                   "@@||filemoon-*/js/baf.js?ready$script\n||*.example.test/path\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 1, 1, 1, 1, 2}),
        "A wildcard hostname needs a nonempty first label prefix");
  expectContext(rules, Decision::BLOCK, 4, "https://sub.hostname-st.test/path", Party::THIRD, "sub.hostname-st.test");
  expectContext(rules, Decision::BLOCK, 5, "https://sub.filemoon-abc.test/js/baf.js", Party::THIRD,
                "sub.filemoon-abc.test");
  expectContext(rules, Decision::BLOCK, 6, "https://util-one.example.test/asset", Party::THIRD,
                "util-one.example.test");
  expectContext(rules, Decision::EXCEPTION, 7, "https://filemoon-a.test/js/baf.js?ready", Party::THIRD,
                "filemoon-a.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://notfilemoon-abc.test/js/baf.js", Party::THIRD,
                "notfilemoon-abc.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://filemoon-one@ordinary.test/js/baf.js", Party::THIRD,
                "ordinary.test");
  expectContext(rules, Decision::BLOCK, 1, "https://asset.other.asset.edge.test:8443/promo/a.js", Party::THIRD,
                "asset.other.asset.edge.test");
  expectContext(rules, Decision::BLOCK, 1, "https://asset.edge.test/?next=/promo/a.js", Party::THIRD,
                "asset.edge.test");
  expectContext(rules, Decision::BLOCK, 1, "https://account:pass@asset.edge.test/promo/a.js", Party::THIRD,
                "asset.edge.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://asset.edge.test@other.test/promo/a.js", Party::THIRD,
                "other.test");
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://other.test/asset.edge.test/promo/a.js", Party::THIRD,
                "other.test");
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://nearasset.edge.test/promo/a.js", Party::THIRD,
                "nearasset.edge.test");
  expectContext(rules, Decision::EXCEPTION, 2,
                "https://asset.edge.test/promo/allow.js", Party::THIRD,
                "asset.edge.test");
  expectContext(rules, Decision::BLOCK, 3,
                "https://cas.test/path/.asset.test/a.js", Party::THIRD,
                "cas.test");

  std::string sourceScope;
  constexpr std::size_t EXTENDED_SCOPE_SIZE = 65;
  for (std::size_t index = 0; index < EXTENDED_SCOPE_SIZE; ++index) {
    if (!sourceScope.empty()) {
      sourceScope += '|';
    }
    sourceScope += "owner" + std::to_string(index) + ".test";
  }
  std::string source = "||foo*/x$script,domain=" + sourceScope + "\n";
  for (std::size_t index = 0; index < dromyuq::MAX_LABEL_NETWORK_PATTERNS; ++index) {
    source += "||asset.edge.*/p" + std::to_string(index) + "$script,domain=" + sourceScope + "\n";
  }
  importFilters(source, dispositions);
  const auto expected = std::vector<std::uint8_t>(dromyuq::MAX_LABEL_NETWORK_PATTERNS + 1, 1);
  check(dispositions == expected, "Spare capacity admits the partial label after existing large scoped filters");
}

void extraHostLabelWildcards() {
  using dromyuq::Party;

  std::string source;
  constexpr auto BASE_LIMIT = static_cast<std::uint32_t>(dromyuq::MAX_LABEL_NETWORK_PATTERNS);
  for (std::uint32_t index = 0; index < BASE_LIMIT; ++index) {
    source += "||fill.*/p" + std::to_string(index) + "^\n";
  }
  source += "||asset.edge.*/promo/\n"
            "@@||edge.*/promo/allow$script,domain=owner.test\n"
            "@@||edge.*/promo/force$script\n"
            "||asset.edge.*/promo/force$script,important\n"
            "||asset.edge.*/canceled$script\n"
            "||asset.edge.*/canceled$script,badfilter\n"
            "||edge*/out-of-index\n"
            "||edge.*/tie/item$script,important\n"
            "||asset.edge.*/tie/item$script,important\n"
            "||asset.edge.*/tie/$script,important\n";
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(source, dispositions);
  const auto extra = std::span<const std::uint8_t>(dispositions).subspan(BASE_LIMIT);
  const std::array<std::uint8_t, 10> expected{1, 1, 1, 1, 7, 8, 1, 1, 1, 1};
  check(std::ranges::equal(extra, expected), "Additional label capacity preserves admission, cancellations and limits");

  expectContext(rules, Decision::BLOCK, BASE_LIMIT + 1, "https://asset.other.asset.edge.test:9443/promo/a.js",
                Party::THIRD, "asset.other.asset.edge.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://asset.edge.test@other.test/promo/a.js", Party::THIRD,
                "other.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://other.test/asset.edge.test/promo/a.js", Party::THIRD,
                "other.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://nearasset.edge.test/promo/a.js", Party::THIRD,
                "nearasset.edge.test");
  expectSite(rules, Decision::EXCEPTION, BASE_LIMIT + 2, "https://asset.edge.test/promo/allow.js", Party::THIRD,
             "owner.test", "asset.edge.test");
  expectSite(rules, Decision::BLOCK, BASE_LIMIT + 1, "https://asset.edge.test/promo/allow.js", Party::THIRD,
             "other.test", "asset.edge.test");
  expectContext(rules, Decision::BLOCK, BASE_LIMIT + 4, "https://asset.edge.test/promo/force.js", Party::THIRD,
                "asset.edge.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://asset.edge.test/canceled", Party::THIRD, "asset.edge.test");
  expectContext(rules, Decision::BLOCK, BASE_LIMIT + 7, "https://sub.edgeabc.test/out-of-index", Party::THIRD,
                "sub.edgeabc.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://sub.nearedgeabc.test/out-of-index", Party::THIRD,
                "sub.nearedgeabc.test");
  expectContext(rules, Decision::BLOCK, BASE_LIMIT + 7, "https://edgeabc.edgeabc.test/out-of-index", Party::THIRD,
                "edgeabc.edgeabc.test");

  expectContext(rules, Decision::BLOCK, BASE_LIMIT + 8, "https://asset.edge.test/tie/item", Party::THIRD,
                "asset.edge.test");

  constexpr auto EXTRA_LIMIT = dromyuq::MAX_EXTRA_LABEL_NETWORK_PATTERNS;
  const auto extraEnd = source.find("||asset.edge.*/promo/");
  source.resize(extraEnd);
  source += "||edge*/check/$script\n"
            "@@||edge*/check/allowed^$script,domain=owner.test\n"
            "||edge*/check/forced^$script,important\n"
            "@@||edge*/check/forced^$script\n"
            "||edge*/disabled^$script\n"
            "||edge*/disabled^$script,badfilter\n";
  const auto scoped = importFilters(source, dispositions);
  expectContext(scoped, Decision::BLOCK, BASE_LIMIT + 1, "https://sub.EdGeabc.test:9443/check/file.js", Party::THIRD,
                "sub.edgeabc.test");
  expectContext(scoped, Decision::NO_MATCH, 0, "https://edgeabc.test@other.test/check/file.js", Party::THIRD,
                "other.test");
  expectSite(scoped, Decision::EXCEPTION, BASE_LIMIT + 2, "https://edgeabc.test/check/allowed/file.js", Party::THIRD,
             "owner.test", "edgeabc.test");
  expectSite(scoped, Decision::BLOCK, BASE_LIMIT + 1, "https://edgeabc.test/check/allowed/file.js", Party::THIRD,
             "other.test", "edgeabc.test");
  expectContext(scoped, Decision::BLOCK, BASE_LIMIT + 3, "https://edgeabc.test/check/forced/file.js", Party::THIRD,
                "edgeabc.test");
  expectContext(scoped, Decision::NO_MATCH, 0, "https://edgeabc.test/disabled/file.js", Party::THIRD, "edgeabc.test");

  source.resize(extraEnd);
  for (std::size_t index = 0; index <= EXTRA_LIMIT; ++index) {
    source += "||spare" + std::to_string(index) + ".*/a^\n";
  }
  importFilters(source, dispositions);
  check(dispositions[BASE_LIMIT + EXTRA_LIMIT - 1] == 1 && dispositions.back() == 5,
        "An indexed label cannot exceed the shared extra pattern count");

  source.resize(extraEnd);
  source += "||prefix*/shared^$script\n";
  for (std::size_t index = 0; index < EXTRA_LIMIT; ++index) {
    source += "||complete" + std::to_string(index) + ".*/shared^$script\n";
  }
  importFilters(source, dispositions);
  check(dispositions[BASE_LIMIT] == 5 && dispositions.back() == 1,
        "A partial label does not displace a complete label in the shared bank");

  source.resize(extraEnd);
  constexpr std::string_view LABEL_START = "many.*/";
  constexpr auto STATES_PER_RULE = dromyuq::MAX_NETWORK_PATTERN_BYTES;
  constexpr auto STATE_LIMIT = dromyuq::MAX_EXTRA_LABEL_NETWORK_STATES / STATES_PER_RULE;
  const auto pattern = std::string(LABEL_START) + std::string(STATES_PER_RULE - LABEL_START.size() - 2, 'p') + "^";
  for (std::size_t index = 0; index <= STATE_LIMIT; ++index) {
    source += "||" + pattern + "\n";
  }
  importFilters(source, dispositions);
  check(dispositions[BASE_LIMIT + STATE_LIMIT - 1] == 1 && dispositions.back() == 5,
        "The indexed label state budget applies before the extra pattern count");
}

void lateScopedLabelExceptions() {
  using dromyuq::Party;
  std::string source;
  for (std::size_t index = 0; index < dromyuq::MAX_LABEL_NETWORK_PATTERNS + dromyuq::MAX_EXTRA_LABEL_NETWORK_PATTERNS;
       ++index)
    source += "||fill.*/p" + std::to_string(index) + "^\n";
  std::string sourceGroups;
  for (std::size_t index = 0; index < dromyuq::MAX_SOURCE_SCOPES; ++index)
    sourceGroups += "/budget.js$domain=source" + std::to_string(index) + ".test\n";
  source += sourceGroups;
  const auto first = static_cast<std::uint32_t>(
    dromyuq::MAX_LABEL_NETWORK_PATTERNS + dromyuq::MAX_EXTRA_LABEL_NETWORK_PATTERNS + dromyuq::MAX_SOURCE_SCOPES + 1);
  source += "@@||gtm.idealo.*/gtm.js?$script,domain=owner.test|~blocked.owner.test\n"
            "@@||kilimall.com*/js/sensorsdata.min.js$script,domain=shop.test\n"
            "@@||example.*/three$script,domain=1.2.3.4\n"
            "@@||example.*/four$script,domain=fourth.test\n"
            "@@||example.*/five$script,domain=fifth.test\n"
            "@@||example.*/cancel$script,domain=cancel.test\n"
            "@@||example.*/cancel$script,domain=cancel.test,badfilter\n"
            "||gtm.idealo.test/gtm.js?$script,important\n";
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(source, dispositions);
  check(dispositions[first - 1] == 1 && dispositions[first + 3 - 1] == 1 && dispositions[first + 4 - 1] == 5 &&
          dispositions[first + 5 - 1] == 7 && dispositions[first + 6 - 1] == 8,
        "Late scoped labels have four slots and retain badfilter cancellation");
  expectSite(rules, Decision::EXCEPTION, first, "https://sub.gtm.idealo.example:8443/gtm.js?x=1", Party::THIRD,
             "child.owner.test.", "sub.gtm.idealo.example");
  expectSite(rules, Decision::NO_MATCH, 0, "https://sub.gtm.idealo.example:8443/gtm.js?x=1", Party::THIRD,
             "blocked.owner.test", "sub.gtm.idealo.example");
  expectSite(rules, Decision::NO_MATCH, 0, "https://near-gtm.idealo.example/gtm.js?x=1", Party::THIRD, "owner.test",
             "near-gtm.idealo.example");
  expectContext(rules, Decision::NO_MATCH, 0, "https://sub.gtm.idealo.example/gtm.js?x=1", Party::THIRD,
                "sub.gtm.idealo.example");
  expectSite(rules, Decision::EXCEPTION, first + 1, "https://kilimall.com.example/js/sensorsdata.min.js", Party::THIRD,
             "shop.test", "kilimall.com.example");
  expectSite(rules, Decision::EXCEPTION, first + 2, "https://example.test/three", Party::THIRD, "1.2.3.4.",
             "example.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://example.test/three", Party::THIRD, "5.1.2.3.4", "example.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://example.test/five", Party::THIRD, "fifth.test", "example.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://example.test/cancel", Party::THIRD, "cancel.test", "example.test");
  expectSite(rules, Decision::BLOCK, first + 7, "https://gtm.idealo.test/gtm.js?x=1", Party::THIRD, "owner.test",
             "gtm.idealo.test");

  sourceGroups += "@@||kilimall.com*/js/sensorsdata.min.js$script,domain=shop.test\n"
                  "@@||gtm.idealo.*/gtm.js?$script,domain=~blocked.test\n";
  constexpr auto SCOPE_FIRST = static_cast<std::uint32_t>(dromyuq::MAX_SOURCE_SCOPES + 1);
  const auto scopeOnly = importFilters(sourceGroups, dispositions);
  check(dispositions[SCOPE_FIRST - 2] == 1 && dispositions[SCOPE_FIRST - 1] == 1 && dispositions[SCOPE_FIRST] == 1,
        "Late label exceptions also admit scope overflow when the label index has space");
  expectSite(scopeOnly, Decision::EXCEPTION, SCOPE_FIRST, "https://kilimall.company:8443/js/sensorsdata.min.js",
             Party::THIRD, "shop.test", "kilimall.company");
  expectSite(scopeOnly, Decision::NO_MATCH, 0, "https://kilimall.company@other.test/js/sensorsdata.min.js",
             Party::THIRD, "shop.test", "other.test");
  expectSite(scopeOnly, Decision::NO_MATCH, 0, "https://other.test/kilimall.company/js/sensorsdata.min.js",
             Party::THIRD, "shop.test", "other.test");
  expectSite(scopeOnly, Decision::EXCEPTION, SCOPE_FIRST + 1, "https://gtm.idealo.example/gtm.js?x=1", Party::THIRD,
             "owner.test", "gtm.idealo.example");
  expectSite(scopeOnly, Decision::NO_MATCH, 0, "https://gtm.idealo.example/gtm.js?x=1", Party::THIRD,
             "sub.blocked.test", "gtm.idealo.example");
  expectContext(scopeOnly, Decision::NO_MATCH, 0, "https://gtm.idealo.example/gtm.js?x=1", Party::THIRD,
                "gtm.idealo.example");
}

void largeScopedFixedExceptions() {
  using dromyuq::Party;
  std::vector<std::string> hosts;
  for (std::size_t index = 0; index < 447; ++index)
    hosts.push_back("owner" + std::to_string(index) + ".test");
  hosts.push_back("1.2.3.4");
  hosts.push_back("last.test");
  const auto join = [](const auto &entries) {
    std::string result;
    for (const auto &entry : entries) {
      if (!result.empty())
        result += '|';
      result += entry;
    }
    return result;
  };
  const auto scope = join(hosts);
  std::ranges::reverse(hosts);
  const auto reversed = join(hosts);
  const std::string prefix = "@@||googletagmanager.com/gtm.js$domain=";
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(prefix + scope + "\n", dispositions);
  check(dispositions == std::vector<std::uint8_t>{1}, "A 449-member scope enters the separate fixed-host reserve");
  expectSite(rules, Decision::EXCEPTION, 1, "https://googletagmanager.com/gtm.js", Party::THIRD, "child.last.test.",
             "googletagmanager.com");
  expectSite(rules, Decision::EXCEPTION, 1, "https://googletagmanager.com/gtm.js", Party::THIRD, "1.2.3.4.",
             "googletagmanager.com");
  expectSite(rules, Decision::NO_MATCH, 0, "https://googletagmanager.com/gtm.js", Party::THIRD, "5.1.2.3.4",
             "googletagmanager.com");
  expectContext(rules, Decision::NO_MATCH, 0, "https://googletagmanager.com/gtm.js", Party::THIRD,
                "googletagmanager.com");
  expectSite(rules, Decision::NO_MATCH, 0, "https://near-googletagmanager.com/gtm.js", Party::THIRD, "last.test",
             "near-googletagmanager.com");

  const auto cancelled = importFilters(prefix + scope + "\n" + prefix + reversed + ",badfilter\n", dispositions);
  check(dispositions == std::vector<std::uint8_t>({7, 8}), "Reordered complete large-scope badfilter cancels");
  expectSite(cancelled, Decision::NO_MATCH, 0, "https://googletagmanager.com/gtm.js", Party::THIRD, "last.test",
             "googletagmanager.com");
  std::ranges::reverse(hosts);
  hosts.back() = "different.test";
  const auto different = importFilters(prefix + scope + "\n" + prefix + join(hosts) + ",badfilter\n", dispositions);
  expectSite(different, Decision::EXCEPTION, 1, "https://googletagmanager.com/gtm.js", Party::THIRD, "last.test",
             "googletagmanager.com");
  const auto partial =
    importFilters(prefix + scope + ",script,image\n" + prefix + reversed + ",script,badfilter\n", dispositions);
  expectSite(partial, Decision::NO_MATCH, 0, "https://googletagmanager.com/gtm.js", Party::THIRD, "last.test",
             "googletagmanager.com", Resource::SCRIPT);
  expectSite(partial, Decision::EXCEPTION, 1, "https://googletagmanager.com/gtm.js", Party::THIRD, "last.test",
             "googletagmanager.com", Resource::IMAGE);
  const auto negativeTail = importFilters(prefix + scope + "|~excluded.last.test\n", dispositions);
  expectSite(negativeTail, Decision::EXCEPTION, 1, "https://sub.googletagmanager.com/gtm.js.additional", Party::THIRD,
             "other.last.test", "sub.googletagmanager.com");
  expectSite(negativeTail, Decision::NO_MATCH, 0, "https://sub.googletagmanager.com/gtm.js.additional", Party::THIRD,
             "child.excluded.last.test", "sub.googletagmanager.com");
  const auto allCancelled = importFilters(prefix + scope + "\n" + prefix + reversed + ",all,badfilter\n", dispositions);
  check(dispositions == std::vector<std::uint8_t>({7, 8}), "A complete all-type control cancels the typeless atom");
  expectSite(allCancelled, Decision::NO_MATCH, 0, "https://googletagmanager.com/gtm.js", Party::THIRD, "last.test",
             "googletagmanager.com");
  const auto important = importFilters(prefix + scope + "\n||googletagmanager.com/gtm.js$important\n", dispositions);
  expectSite(important, Decision::BLOCK, 2, "https://googletagmanager.com/gtm.js", Party::THIRD, "last.test",
             "googletagmanager.com");
  std::string crowded = prefix + scope + "\n";
  for (std::size_t index = 0; index <= dromyuq::MAX_LARGE_EXCEPTION_CONTROLS; ++index)
    crowded += prefix + scope + ",badfilter\n";
  const auto rejected = importFilters(crowded, dispositions);
  check(dispositions.front() == 5, "Overflowing the independent control budget disables the late reserve");
  expectSite(rejected, Decision::NO_MATCH, 0, "https://googletagmanager.com/gtm.js", Party::THIRD, "last.test",
             "googletagmanager.com");
}

void shortSchemeWildcards() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("://r.*/s1/$other,subdocument,third-party\n"
                                   "://t.*/s1/$other,subdocument,third-party\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1}), "Both short typed scheme wildcards compile");
  for (const auto type : {Resource::OTHER, Resource::SUBDOCUMENT}) {
    expectContext(rules, Decision::BLOCK, 1, "https://r.asset.test/s1/item", Party::THIRD, "r.asset.test", type);
    expectContext(rules, Decision::BLOCK, 2, "https://t.asset.test/s1/item", Party::THIRD, "t.asset.test", type);
    expectContext(rules, Decision::NO_MATCH, 0, "https://t.asset.test/s1/item", Party::FIRST, "t.asset.test", type);
    expectContext(rules, Decision::NO_MATCH, 0, "https://near-r.asset.test/s1/item", Party::THIRD, "near-r.asset.test",
                  type);
  }
  expectContext(rules, Decision::NO_MATCH, 0, "https://r.asset.test/s1/item", Party::THIRD, "r.asset.test",
                Resource::SCRIPT);
}

void schemeWildcardIndex() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("://assets.*.test:*/promo/*$script,third-party\n"
                                   "@@://assets.*.test:*/promo/allowed^$script,from=owner.test\n"
                                   "://assets.*.test:*/promo/allowed^$script,important,from=force.test\n"
                                   "://cancel.*/promo/*$script\n"
                                   "://cancel.*/promo/*$script,badfilter\n"
                                   "/scoped-fragment$script,from=owner.test\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 7, 8, 1}),
        "Indexed rules share source groups with literals and honor badfilter");

  constexpr std::string_view DIRECT = "https://assets.eu.test:8080/promo/allowed.js";
  constexpr std::string_view ALLOWED = "https://assets.eu.test:8080/promo/allowed";
  constexpr std::string_view QUERY = "https://site.test/?a=https://not-assets.eu.test:8080/promo/"
                                     "&b=HTTPS://ASSETS.EU.TEST:8080/PROMO/file.js";
  expectContext(rules, Decision::BLOCK, 1, DIRECT, Party::THIRD, "assets.eu.test");
  expectContext(rules, Decision::NO_MATCH, 0, DIRECT, Party::FIRST, "assets.eu.test");
  expectContext(rules, Decision::NO_MATCH, 0, DIRECT, Party::THIRD, "assets.eu.test", Resource::IMAGE);
  expectContext(rules, Decision::BLOCK, 1, QUERY, Party::THIRD);
  auto late = std::string("https://site.test/?a=");
  late.append(dromyuq::MAX_URL_BYTES - late.size() - ALLOWED.size(), 'x');
  late += ALLOWED;
  expectContext(rules, Decision::BLOCK, 1, late, Party::THIRD);
  expectSite(rules, Decision::EXCEPTION, 2, ALLOWED, Party::THIRD, "owner.test", "assets.eu.test");
  expectSite(rules, Decision::BLOCK, 3, ALLOWED, Party::THIRD, "force.test", "assets.eu.test");
  expectSite(rules, Decision::BLOCK, 6, "https://site.test/scoped-fragment", Party::THIRD, "owner.test", "site.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://cancel.test/promo/ad.js", Party::THIRD, "cancel.test");

  std::string source;
  for (std::size_t index = 0; index <= dromyuq::MAX_SCHEME_WILDCARD_PATTERNS; ++index) {
    source += "://seed-" + std::to_string(index) + "*/a\n";
  }
  source += "/unkeyed*guard^\n";
  const auto limited = importFilters(source, dispositions);
  check(dispositions.size() == dromyuq::MAX_SCHEME_WILDCARD_PATTERNS + 2 &&
          dispositions[dromyuq::MAX_SCHEME_WILDCARD_PATTERNS] == 5 && dispositions.back() == 1,
        "Exhausting the scheme wildcard budget leaves generic admission available");
  expectContext(limited, Decision::BLOCK, dispositions.size(), "https://site.test/unkeyed/guard?", Party::THIRD);

  source.clear();
  for (std::size_t index = 0; index < dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    source += "/open" + std::to_string(index) + "*guard^\n";
  }
  source += "/over*guard^\n://seed*/a\n";
  const auto independent = importFilters(source, dispositions);
  check(dispositions[dromyuq::MAX_NETWORK_PATTERNS] == 1 && dispositions.back() == 1,
        "Exhausting generic admission leaves room for scheme-delimiter wildcard rules");
  expectContext(independent, Decision::BLOCK, dispositions.size(), "https://seed.test/a", Party::THIRD, "seed.test");

  constexpr std::size_t STATES_PER_RULE = dromyuq::MAX_NETWORK_PATTERN_BYTES;
  constexpr std::size_t FITTING = dromyuq::MAX_SCHEME_WILDCARD_STATES / STATES_PER_RULE;
  source.clear();
  for (std::size_t index = 0; index <= FITTING; ++index) {
    auto pattern = "://long-" + std::to_string(index) + "*/";
    pattern.resize(STATES_PER_RULE - 1, 'a');
    source += pattern + "\n";
  }
  auto expected = std::vector<std::uint8_t>(FITTING, 1);
  expected.push_back(5);
  static_cast<void>(importFilters(source, dispositions));
  check(dispositions == expected, "The scheme-delimiter state cap applies before the count cap");
}

void indexedGenericOverflow() {
  using dromyuq::Party;
  constexpr auto LEGACY = dromyuq::MAX_NETWORK_PATTERNS;
  std::string source;
  for (std::size_t index = 0; index < LEGACY; ++index) {
    source += "/b" + std::to_string(index) + "*/a^\n";
  }
  const auto fullLegacy = source;
  source += "/overflow*ad^$script,third-party\n"
            "@@/overflow/ad$script,from=owner.test\n"
            "/overflow*ad/force^$important,script\n"
            "/overflow*ad^$image,from=isolated.test\n"
            "/sho*xy^$script\n"
            "/cancelled*ad^$script\n"
            "/cancelled*ad^$script,badfilter\n";
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(source, dispositions);
  auto expected = std::vector<std::uint8_t>(LEGACY, 1);
  expected.insert(expected.end(), {1, 1, 1, 1, 1, 7, 8});
  check(dispositions == expected, "Late generic admits the short and scoped patterns after indexed admission");
  expectContext(rules, Decision::BLOCK, LEGACY + 1, "https://site.test/overflow/ad", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/overflow/ad", Party::FIRST);
  expectSite(rules, Decision::EXCEPTION, LEGACY + 2, "https://site.test/overflow/ad", Party::THIRD, "owner.test");
  expectSite(rules, Decision::BLOCK, LEGACY + 3, "https://site.test/overflow/ad/force", Party::THIRD, "owner.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/cancelled/ad", Party::THIRD);

  source = fullLegacy;
  for (std::size_t index = 0; index <= dromyuq::MAX_INDEXED_OVERFLOW_PATTERNS +
                                        dromyuq::MAX_LATE_INDEXED_OVERFLOW_PATTERNS; ++index) {
    source += "/extra-" + std::to_string(index) + "*ad^\n";
  }
  source += "://seed*/a\n";
  const auto countLimited = importFilters(source, dispositions);
  check(dispositions[dispositions.size() - 2] == 5 && dispositions.back() == 1,
        "Exhausting indexed overflow leaves room for scheme-delimiter wildcard rules");
  expectContext(countLimited, Decision::BLOCK, dispositions.size(), "https://seed.test/a", Party::THIRD, "seed.test");

  constexpr auto STATES_PER_RULE = dromyuq::MAX_NETWORK_PATTERN_BYTES;
  constexpr auto FITTING = dromyuq::MAX_INDEXED_OVERFLOW_STATES / STATES_PER_RULE;
  source = fullLegacy;
  for (std::size_t index = 0; index <= FITTING; ++index) {
    auto pattern = "/extra-" + std::to_string(index) + "*";
    pattern.resize(STATES_PER_RULE - 1, 'a');
    source += pattern + "$document\n";
  }
  std::vector<std::uint8_t> states(LEGACY + FITTING + 1);
  std::vector<dromyuq::ImportLimitReason> reasons(states.size());
  std::uint32_t lines = 0;
  const auto stateLimited = Ruleset::importFilters(source, states, lines, reasons);
  check(stateLimited && lines == states.size() && states[states.size() - 2] == 1 &&
          reasons.back() == dromyuq::ImportLimitReason::INDEXED_OVERFLOW_STATES,
        "The indexed overflow state cap applies before the count cap");
}

void keyedNetworkPriority() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "||ads.test/*banner^$script,important\n"
    "||sub.ads.test/*banner^$script,important\n"
    "@@*/allow*mark^$script\n"
    "@@||ads.test/*allow*mark^$script\n"
    "||sub.ads.test/*allow*mark^$script\n"
    "||sub.ads.test/*scoped^$script,domain=page.test\n",
    dispositions);
  check(dispositions == std::vector<std::uint8_t>(6, 1),
        "Keyed and unkeyed patterns keep the same admission path");
  expectContext(rules, Decision::BLOCK, 1,
                "https://sub.ads.test/x/banner?hit", Party::THIRD,
                "sub.ads.test");
  expectContext(rules, Decision::EXCEPTION, 3,
                "https://sub.ads.test/allow/x/mark?hit", Party::THIRD,
                "sub.ads.test");
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://nearads.test/x/banner?hit", Party::THIRD,
                "nearads.test");
  expectSite(rules, Decision::BLOCK, 6, "https://sub.ads.test/x/scoped?hit",
             Party::THIRD, "page.test", "sub.ads.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://sub.ads.test/x/scoped?hit",
             Party::THIRD, "other.test", "sub.ads.test");
}

void sampleKeyedNetworkCost() {
  using Clock = std::chrono::steady_clock;
  constexpr int MATCHES = 10;
  constexpr std::size_t PATH_BYTES = 16000;
  constexpr std::string_view HOST = "h0.t";
  const auto url = "https://" + std::string(HOST) + "/" +
                   std::string(PATH_BYTES, 'x') + "tailx";

  const std::array scenarios{
    std::pair{false, dromyuq::MAX_KEYED_NETWORK_PATTERNS},
    std::pair{false, dromyuq::MAX_KEYED_NETWORK_PATTERNS + dromyuq::MAX_LATE_KEYED_NETWORK_PATTERNS},
    std::pair{true, dromyuq::MAX_KEYED_REQUEST_PATTERNS},
  };
  for (const auto &[sharedHost, limit] : scenarios) {
    std::string source;
    for (std::size_t index = 0; index < limit; ++index) {
      const auto key = sharedHost ? std::string(HOST)
                                  : "h" + std::to_string(index) + ".t";
      source += "||" + key + "/*tail^$script\n";
    }

    std::vector<std::uint8_t> dispositions;
    const auto rules = importFilters(source, dispositions);
    check(dispositions == std::vector<std::uint8_t>(limit, 1),
          "Hostname automaton fixture reaches its stored or per-request cap");
    const auto begin = Clock::now();
    for (int index = 0; index < MATCHES; ++index) {
      expectContext(rules, Decision::NO_MATCH, 0, url, dromyuq::Party::UNKNOWN,
                    HOST);
    }
    const std::chrono::duration<double, std::nano> elapsed = Clock::now() - begin;
    std::cout << "keyed_network_patterns=" << limit
              << " shared_host=" << sharedHost << " url_bytes=" << url.size()
              << " match_calls=" << MATCHES
              << " match_ns=" << elapsed.count() / MATCHES << '\n';
  }
}

void sampleHostPrefixCost() {
  using Clock = std::chrono::steady_clock;
  constexpr int MATCHES = 10;
  constexpr std::size_t PATTERN_BYTES = 63;

  std::string pattern;
  std::string host;
  for (std::size_t bytes = 1; bytes < PATTERN_BYTES; bytes += 2) {
    pattern += "a.";
  }
  pattern += 'z';
  for (std::size_t bytes = 1; bytes + 1 < dromyuq::MAX_HOST_BYTES; bytes += 2) {
    host += "a.";
  }
  host += 'a';
  const auto url = "https://" + host + "/asset.js";

  for (const bool scoped : {false, true}) {
    std::string source;
    for (std::size_t index = 0; index < dromyuq::MAX_FIXED_HOST_RULES; ++index) {
      source += "||" + pattern;
      if (scoped) {
        source += "$domain=~excluded" +
                  std::to_string(index % dromyuq::MAX_SOURCE_SCOPES) + ".test";
      }
      source += '\n';
    }

    std::vector<std::uint8_t> dispositions;
    const auto rules = importFilters(source, dispositions);
    check(dispositions == std::vector<std::uint8_t>(dromyuq::MAX_FIXED_HOST_RULES, 1),
          "Hostname prefix cost fixture reaches the shared fixed-host rule cap");
    const auto begin = Clock::now();
    for (int index = 0; index < MATCHES; ++index) {
      expectSite(rules, Decision::NO_MATCH, 0, url, dromyuq::Party::UNKNOWN,
                 "origin.test", host);
    }
    const std::chrono::duration<double, std::nano> elapsed = Clock::now() - begin;
    std::cout << "hostname_prefix_rules=" << dromyuq::MAX_FIXED_HOST_RULES
              << " scoped=" << scoped << " host_bytes=" << host.size()
              << " match_calls=" << MATCHES
              << " match_ns=" << elapsed.count() / MATCHES << '\n';
  }
}

void sampleFixedHostCost() {
  using Clock = std::chrono::steady_clock;

  constexpr int MATCHES = 100;
  constexpr std::size_t SHARED_PREFIX_BYTES = 40;

  for (const bool sharedHost : {true, false}) {
    std::string source;
    const auto pathPrefix =
      sharedHost ? "/" + std::string(SHARED_PREFIX_BYTES, 'a') + '-'
                 : std::string("/missing-");

    for (std::size_t index = 0; index < dromyuq::MAX_FIXED_HOST_RULES;
         ++index) {
      const auto host =
        sharedHost ? "same.test" : "host" + std::to_string(index) + ".test";

      source += "||" + host + pathPrefix + std::to_string(index) + "^\n";
    }

    std::vector<std::uint8_t> dispositions;
    const auto baseline = importFilters(source, dispositions);
    check(dispositions == std::vector<std::uint8_t>(dromyuq::MAX_FIXED_HOST_RULES, 1),
          "Fixed host cost fixture reaches the shared rule-count budget");
    for (std::size_t index = 0; index <= dromyuq::MAX_LATE_FIXED_HOST_RULES; ++index) {
      const auto host = sharedHost ? "same.test" : "late" + std::to_string(index) + ".test";
      source += "||" + host + pathPrefix + "late" + std::to_string(index) + "^\n";
    }

    const auto reserve = importFilters(source, dispositions);
    const auto extra = sharedHost ? dromyuq::MAX_LATE_FIXED_HOST_RULES_PER_KEY : dromyuq::MAX_LATE_FIXED_HOST_RULES;
    std::vector<std::uint8_t> expected(dromyuq::MAX_FIXED_HOST_RULES + extra, 1);
    expected.resize(dromyuq::MAX_FIXED_HOST_RULES + dromyuq::MAX_LATE_FIXED_HOST_RULES + 1, 5);
    check(dispositions == expected, "The late quota preserves prior admissions and caps extra candidates");
    const auto lateHost = sharedHost ? "same.test" : "late0.test";
    expectContext(reserve, Decision::BLOCK, dromyuq::MAX_FIXED_HOST_RULES + 1,
                  "https://" + std::string(lateHost) + pathPrefix + "late0?x", dromyuq::Party::UNKNOWN, lateHost);

    const std::string host = sharedHost ? "same.test" : "host4095.test";
    const auto url =
      "https://" + host + pathPrefix + 'z' + std::string(16000, 'a');
    for (const auto *rules : {&baseline, &reserve}) {
      const auto begin = Clock::now();
      for (int index = 0; index < MATCHES; ++index) {
        expectContext(*rules, Decision::NO_MATCH, 0, url, dromyuq::Party::UNKNOWN, host);
      }
      const std::chrono::duration<double, std::nano> elapsed = Clock::now() - begin;
      const auto ruleCount = dromyuq::MAX_FIXED_HOST_RULES + (rules == &reserve ? extra : 0);
      std::cout << "fixed_rules=" << ruleCount
                << " scenario=" << (sharedHost ? "same-host-shared-prefix-miss" : "mostly-unrelated-hosts-prefix-miss")
                << " url_bytes=" << url.size() << " match_calls=" << MATCHES
                << " match_ns=" << elapsed.count() / MATCHES << '\n';
    }
  }
}

void scopedFixedHostReserve() {
  using dromyuq::Party;
  std::string source = "@@||scoped0.test/late?allow|$script,domain=allowed.test\n";
  for (std::size_t index = 1; index < dromyuq::MAX_FIXED_HOST_RULES; ++index) {
    source += "||baseline" + std::to_string(index) + ".test/path^\n";
  }

  std::vector<std::uint8_t> dispositions;
  const auto baseline = importFilters(source, dispositions);
  check(dispositions == std::vector<std::uint8_t>(dromyuq::MAX_FIXED_HOST_RULES, 1),
        "The scoped fixed-host fixture fills the original index");
  for (std::size_t index = 0; index <= dromyuq::MAX_LATE_SCOPED_FIXED_HOST_RULES; ++index) {
    source += "||scoped" + std::to_string(index) + ".test/late^$script,domain=allowed.test|~blocked.allowed.test";
    if (index == 0) {
      source += ",to=scoped0.test|~blocked.scoped0.test";
    }
    source += '\n';
  }
  source += "||scoped0.test/unscoped^$script\n";
  const auto rules = importFilters(source, dispositions);
  constexpr auto first = dromyuq::MAX_FIXED_HOST_RULES + 1;
  check(dispositions[first - 1] == 1 && dispositions[first + dromyuq::MAX_LATE_SCOPED_FIXED_HOST_RULES - 2] == 1 &&
          dispositions[first + dromyuq::MAX_LATE_SCOPED_FIXED_HOST_RULES - 1] == 5 && dispositions.back() == 1,
        "Scoped fixed-host rules have a separate count limit");
  expectSite(rules, Decision::BLOCK, first, "https://scoped0.test/late?q", Party::THIRD, "allowed.test",
             "scoped0.test");
  expectSite(rules, Decision::EXCEPTION, 1, "https://scoped0.test/late?allow", Party::THIRD, "allowed.test",
             "scoped0.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://scoped0.test/late?q", Party::THIRD, "blocked.allowed.test",
             "scoped0.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://scoped0.test/late?q", Party::THIRD, "other.test", "scoped0.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://blocked.scoped0.test/late?q", Party::THIRD, "allowed.test",
             "blocked.scoped0.test");
  expectSite(rules, Decision::BLOCK, static_cast<std::uint32_t>(dispositions.size()), "https://scoped0.test/unscoped?q",
             Party::THIRD, "other.test", "scoped0.test");

  constexpr int MATCHES = 100;
  const std::string url = "https://scoped0.test/absent?" + std::string(16000, 'a');
  for (const auto *matcher : {&baseline, &rules}) {
    const auto begin = std::chrono::steady_clock::now();
    for (int index = 0; index < MATCHES; ++index) {
      expectSite(*matcher, Decision::NO_MATCH, 0, url, Party::THIRD, "allowed.test", "scoped0.test");
    }
    const std::chrono::duration<double, std::nano> elapsed = std::chrono::steady_clock::now() - begin;
    std::cout << "scoped_fixed_reserve=" << (matcher == &rules) << " match_calls=" << MATCHES
              << " match_ns=" << elapsed.count() / MATCHES << '\n';
  }
}

void scopedPopupPunctuation() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("/&*^$popup,domain=opener.test\n"
                                   "@@^utm_source=aff^$popup,domain=opener.test\n"
                                   "/&*^$script,domain=opener.test\n"
                                   "@@^utm_source=aff^$popup,domain=~opener.test\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 2, 2}), "Punctuation-only popup forms need a source scope");
  expectSite(rules, Decision::BLOCK, 1, "https://popup.test/&banner?x", Party::THIRD, "opener.test", "popup.test",
             Resource::POPUP);
  expectSite(rules, Decision::NO_MATCH, 0, "https://popup.test/&banner?x", Party::THIRD, "other.test", "popup.test",
             Resource::POPUP);
  expectSite(rules, Decision::EXCEPTION, 2, "https://popup.test/?q=1&utm_source=aff&next=1", Party::THIRD,
             "opener.test", "popup.test", Resource::POPUP);
  expectSite(rules, Decision::NO_MATCH, 0, "https://popup.test/?not_utm_source=aff", Party::THIRD, "opener.test",
             "popup.test", Resource::POPUP);
}

void popupFilters() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "! popup source\n||popup.test^$popup\n@@||allow.popup.test^$popup\n"
    "/popup-literal$popup\n@@/popup-literal?allowed$popup\n"
    "||fixed.test/popup^$popup\n@@||fixed.test/popup?allowed|$popup\n"
    "*/popup-network*|$popup\n@@*/popup-network*allowed|$popup\n"
    "/scoped-single$popup,1p,domain=opener.test|~blocked.opener.test\n"
    "/scoped-general$popup,3p,domain=general.test\n"
    "/scoped-other$popup,3p,domain=general.test\n"
    "@@/scoped-allow$popup,1p,domain=allow.test\n",
    dispositions);

  check(dispositions ==
          std::vector<std::uint8_t>({0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1}),
        "Explicit popup filters import across every matching index");

  for (const auto resource : dromyuq::SUPPORTED_RESOURCES) {
    const bool popup = resource == Resource::POPUP;
    const auto block = popup ? Decision::BLOCK : Decision::NO_MATCH;
    const auto exception = popup ? Decision::EXCEPTION : Decision::NO_MATCH;

    expectContext(rules, block, popup ? 2 : 0, {}, Party::UNKNOWN, "popup.test",
                  resource);
    expectContext(rules, exception, popup ? 3 : 0, {}, Party::UNKNOWN,
                  "allow.popup.test", resource);
    expectContext(rules, block, popup ? 4 : 0,
                  "https://site.test/POPUP-LITERAL", Party::UNKNOWN,
                  "site.test", resource);
    expectContext(rules, exception, popup ? 5 : 0,
                  "https://site.test/popup-literal?allowed", Party::UNKNOWN,
                  "site.test", resource);
    expectContext(rules, block, popup ? 6 : 0, "https://fixed.test/POPUP?x",
                  Party::UNKNOWN, "fixed.test", resource);
    expectContext(rules, exception, popup ? 7 : 0,
                  "https://fixed.test/popup?allowed", Party::UNKNOWN,
                  "fixed.test", resource);
    expectContext(rules, block, popup ? 8 : 0,
                  "https://site.test/POPUP-NETWORK", Party::UNKNOWN,
                  "site.test", resource);
    expectContext(rules, exception, popup ? 9 : 0,
                  "https://site.test/popup-network?allowed", Party::UNKNOWN,
                  "site.test", resource);
  }

  expectSite(rules, Decision::BLOCK, 10, "https://site.test/SCOPED-SINGLE",
             Party::FIRST, "opener.test", "site.test", Resource::POPUP);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped-single",
             Party::THIRD, "opener.test", "site.test", Resource::POPUP);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped-single",
             Party::UNKNOWN, "opener.test", "site.test", Resource::POPUP);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped-single",
             Party::FIRST, "blocked.opener.test", "site.test", Resource::POPUP);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped-single",
             Party::FIRST, {}, "site.test", Resource::POPUP);
  expectSite(rules, Decision::BLOCK, 11, "https://site.test/SCOPED-GENERAL",
             Party::THIRD, "sub.general.test", "site.test", Resource::POPUP);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped-general",
             Party::UNKNOWN, "general.test", "site.test", Resource::POPUP);
  expectSite(rules, Decision::EXCEPTION, 13, "https://site.test/SCOPED-ALLOW",
             Party::FIRST, "allow.test", "site.test", Resource::POPUP);
  expect(rules, Decision::NO_MATCH, 0, "popup.test", "/", Resource::POPUP);
  expect(rules, Decision::NO_MATCH, 0, "popup.test");

  const auto mixed = importFilters(
    "||union.test^$popup,script\n/union-literal$popup,css,image\n"
    "||union-fixed.test/path^$xhr,popup\n*/union-net*|$popup,frame\n",
    dispositions);

  for (const auto resource : dromyuq::SUPPORTED_RESOURCES) {
    const bool host =
      resource == Resource::POPUP || resource == Resource::SCRIPT;
    const bool literal = resource == Resource::POPUP ||
                         resource == Resource::IMAGE ||
                         resource == Resource::STYLESHEET;
    const bool fixed =
      resource == Resource::POPUP || resource == Resource::XMLHTTPREQUEST;
    const bool network =
      resource == Resource::POPUP || resource == Resource::SUBDOCUMENT;

    expectContext(mixed, host ? Decision::BLOCK : Decision::NO_MATCH,
                  host ? 1 : 0, {}, Party::UNKNOWN, "union.test", resource);
    expectContext(mixed, literal ? Decision::BLOCK : Decision::NO_MATCH,
                  literal ? 2 : 0, "https://site.test/UNION-LITERAL",
                  Party::UNKNOWN, "site.test", resource);
    expectContext(mixed, fixed ? Decision::BLOCK : Decision::NO_MATCH,
                  fixed ? 3 : 0, "https://union-fixed.test/path?x",
                  Party::UNKNOWN, "union-fixed.test", resource);
    expectContext(mixed, network ? Decision::BLOCK : Decision::NO_MATCH,
                  network ? 4 : 0, "https://site.test/union-net",
                  Party::UNKNOWN, "site.test", resource);
  }
}

void popupLiteralHostnameOverlap() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "/union$popup,css,image\n||union-fixed.test/path^$popup\n", dispositions);

  // URL literals include the hostname: the second scheme slash begins this
  // match. Preserve that behavior while keeping other fixtures independent.
  expectContext(rules, Decision::BLOCK, 1, "https://union-fixed.test/path",
                Party::UNKNOWN, "union-fixed.test", Resource::IMAGE);
  expectContext(rules, Decision::BLOCK, 1, "https://union-fixed.test/path",
                Party::UNKNOWN, "union-fixed.test", Resource::POPUP);
}

void popupExclusionsAndSummaries() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto ordinary = importFilters(
    "||old.test^\n/unqualified\n||oldfixed.test/plain^\n*/old-net*|\n"
    "||negative.test^$~script\n/negative$~image\n"
    "||negativefixed.test/path^$~css\n*/negative-net*|$~xhr\n"
    "@@/negative-exception$~css\n"
    "/scoped-negative$domain=opener.test,~script\n",
    dispositions);

  expectContext(ordinary, Decision::NO_MATCH, 0, {}, Party::UNKNOWN, "old.test",
                Resource::POPUP);
  expectContext(ordinary, Decision::NO_MATCH, 0,
                "https://site.test/unqualified", Party::UNKNOWN, "site.test",
                Resource::POPUP);
  expectContext(ordinary, Decision::NO_MATCH, 0, "https://oldfixed.test/plain",
                Party::UNKNOWN, "oldfixed.test", Resource::POPUP);
  expectContext(ordinary, Decision::NO_MATCH, 0, "https://site.test/old-net",
                Party::UNKNOWN, "site.test", Resource::POPUP);
  expectContext(ordinary, Decision::NO_MATCH, 0, {}, Party::UNKNOWN,
                "negative.test", Resource::POPUP);
  expectContext(ordinary, Decision::NO_MATCH, 0, "https://site.test/negative",
                Party::UNKNOWN, "site.test", Resource::POPUP);
  expectContext(ordinary, Decision::NO_MATCH, 0,
                "https://negativefixed.test/path", Party::UNKNOWN,
                "negativefixed.test", Resource::POPUP);
  expectContext(ordinary, Decision::NO_MATCH, 0,
                "https://site.test/negative-net", Party::UNKNOWN, "site.test",
                Resource::POPUP);
  expectContext(ordinary, Decision::NO_MATCH, 0,
                "https://site.test/negative-exception", Party::UNKNOWN,
                "site.test", Resource::POPUP);
  expectSite(ordinary, Decision::NO_MATCH, 0,
             "https://site.test/scoped-negative", Party::FIRST, "opener.test",
             "site.test", Resource::POPUP);
  expectContext(ordinary, Decision::BLOCK, 5, {}, Party::UNKNOWN,
                "negative.test", Resource::IMAGE);
  expectContext(ordinary, Decision::BLOCK, 6, "https://site.test/negative",
                Party::UNKNOWN, "site.test", Resource::SCRIPT);

  const auto summaries =
    importFilters("/end$popup\n@@abc/end$popup\nabc/end-more$script\n"
                  "/suffix$popup,3p\n@@xyz/suffix$popup,3p\n",
                  dispositions);

  expectContext(summaries, Decision::EXCEPTION, 2, "https://site.test/abc/END",
                Party::UNKNOWN, "site.test", Resource::POPUP);
  expectContext(summaries, Decision::BLOCK, 1, "https://site.test/other/end",
                Party::UNKNOWN, "site.test", Resource::POPUP);
  expectContext(summaries, Decision::EXCEPTION, 2,
                "https://site.test/abc/end-moreX", Party::UNKNOWN, "site.test",
                Resource::POPUP);
  expectContext(summaries, Decision::BLOCK, 3, "https://site.test/abc/end-more",
                Party::UNKNOWN, "site.test", Resource::SCRIPT);
  expectContext(summaries, Decision::EXCEPTION, 5,
                "https://site.test/xyz/suffix", Party::THIRD, "site.test",
                Resource::POPUP);
  expectContext(summaries, Decision::BLOCK, 4, "https://site.test/other/suffix",
                Party::THIRD, "site.test", Resource::POPUP);
  expectContext(summaries, Decision::NO_MATCH, 0,
                "https://site.test/xyz/suffix", Party::UNKNOWN, "site.test",
                Resource::POPUP);

  const auto inherited =
    importFilters("@@/end$popup\nabc/end$popup", dispositions);

  expectContext(inherited, Decision::EXCEPTION, 1, "https://site.test/abc/end",
                Party::UNKNOWN, "site.test", Resource::POPUP);

  const auto first =
    importFilters("/end$popup,1p\n@@abc/end$popup,1p", dispositions);

  expectContext(first, Decision::EXCEPTION, 2, "https://site.test/abc/end",
                Party::FIRST, "site.test", Resource::POPUP);
  expectContext(first, Decision::BLOCK, 1, "https://site.test/other/end",
                Party::FIRST, "site.test", Resource::POPUP);
  expectContext(first, Decision::NO_MATCH, 0, "https://site.test/abc/end",
                Party::THIRD, "site.test", Resource::POPUP);
  expectContext(first, Decision::NO_MATCH, 0, "https://site.test/abc/end",
                Party::UNKNOWN, "site.test", Resource::POPUP);

  const auto priority = importFilters(
    "@@*/priority*allowed|$popup\n||popup.test/priority^$popup\n"
    "@@||popup.test/priority?allowed|$popup\n@@/priority?allowed$popup\n",
    dispositions);

  expectContext(priority, Decision::EXCEPTION, 1,
                "https://popup.test/priority?allowed", Party::UNKNOWN,
                "popup.test", Resource::POPUP);
}

void popupGrammarAndBudget() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto invalid =
    importFilters("/bad$~popup\n/bad$popup,~popup\n/bad$script,~popup\n"
                  "/bad$popup,popup\n/bad$popunder\n/bad$popup,unknown-type\n"
                  "/bad$popup,~image\n/bad$popup,script,~css\n"
                  "!#if false\n/bad$popup\n!#endif\n",
                  dispositions);

  check(dispositions ==
          std::vector<std::uint8_t>({2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3}),
        "Negated, repeated and unsupported popup options are never broadened");
  expectContext(invalid, Decision::NO_MATCH, 0, "https://site.test/bad",
                Party::UNKNOWN, "site.test", Resource::POPUP);

  const auto legacy = importHosts("||popup.test^$popup", dispositions);

  check(dispositions == std::vector<std::uint8_t>({2}),
        "Legacy importer rejects popup options");
  check(!Ruleset::parse("||popup.test^$popup"),
        "Manual parser rejects popup options");
  expectContext(legacy, Decision::NO_MATCH, 0, {}, Party::UNKNOWN, "popup.test",
                Resource::POPUP);

  const auto pattern = "/" + std::string(dromyuq::MAX_FRAGMENT_BYTES - 1, 'a');
  std::string source;

  for (std::size_t index = 0;
       index <= dromyuq::MAX_FRAGMENT_INDEX_BYTES / pattern.size(); ++index) {
    source +=
      pattern + (index % 2 == 0 ? "$popup,script,1p\n" : "$popup,script,3p\n");
  }

  const auto bounded = importFilters(source, dispositions);

  check(
    dispositions.size() == 65 && dispositions[63] == 1 && dispositions[64] == 5,
    "Popup/type unions and party indexes share the original literal budget");

  for (const auto resource : {Resource::POPUP, Resource::SCRIPT}) {
    expectContext(bounded, Decision::BLOCK, 1, "https://site.test" + pattern,
                  Party::FIRST, "site.test", resource);
    expectContext(bounded, Decision::BLOCK, 2, "https://site.test" + pattern,
                  Party::THIRD, "site.test", resource);
    expectContext(bounded, Decision::NO_MATCH, 0, "https://site.test" + pattern,
                  Party::UNKNOWN, "site.test", resource);
  }
}

void mediaFilters() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "! media source\n||media.test^$media\n@@||allow.media.test^$media\n"
    "/media-literal$media\n@@/media-literal?allowed$media\n"
    "||fixed.test/audio^$media\n@@||fixed.test/audio?allowed|$media\n"
    "*/media-network*|$media\n@@*/media-network*allowed|$media\n"
    "/scoped-single$media,1p,domain=opener.test|~blocked.opener.test\n"
    "/scoped-general$media,3p,domain=general.test\n"
    "/scoped-other$media,3p,domain=general.test\n"
    "/scoped-first$media,1p,domain=first.test\n"
    "/first-other$media,1p,domain=first.test\n"
    "@@/scoped-first?allowed$media,1p,domain=first.test\n"
    "@@/scoped-general?allowed$media,3p,domain=general.test\n",
    dispositions);

  check(dispositions == std::vector<std::uint8_t>(
                          {0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1}),
        "Media filters import across every matching index");

  for (const auto resource : dromyuq::SUPPORTED_RESOURCES) {
    const bool media = resource == Resource::MEDIA;
    const auto block = media ? Decision::BLOCK : Decision::NO_MATCH;
    const auto exception = media ? Decision::EXCEPTION : Decision::NO_MATCH;

    expectContext(rules, block, media ? 2 : 0, {}, Party::UNKNOWN, "media.test",
                  resource);
    expectContext(rules, exception, media ? 3 : 0, {}, Party::UNKNOWN,
                  "allow.media.test", resource);
    expectContext(rules, block, media ? 4 : 0,
                  "https://site.test/MEDIA-LITERAL", Party::UNKNOWN,
                  "site.test", resource);
    expectContext(rules, exception, media ? 5 : 0,
                  "https://site.test/media-literal?allowed", Party::UNKNOWN,
                  "site.test", resource);
    expectContext(rules, block, media ? 6 : 0, "https://fixed.test/AUDIO?x",
                  Party::UNKNOWN, "fixed.test", resource);
    expectContext(rules, exception, media ? 7 : 0,
                  "https://fixed.test/audio?allowed", Party::UNKNOWN,
                  "fixed.test", resource);
    expectContext(rules, block, media ? 8 : 0,
                  "https://site.test/MEDIA-NETWORK", Party::UNKNOWN,
                  "site.test", resource);
    expectContext(rules, exception, media ? 9 : 0,
                  "https://site.test/media-network?allowed", Party::UNKNOWN,
                  "site.test", resource);
  }

  expectSite(rules, Decision::BLOCK, 10, "https://site.test/SCOPED-SINGLE",
             Party::FIRST, "opener.test", "site.test", Resource::MEDIA);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped-single",
             Party::THIRD, "opener.test", "site.test", Resource::MEDIA);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped-single",
             Party::FIRST, "blocked.opener.test", "site.test", Resource::MEDIA);
  expectSite(rules, Decision::BLOCK, 11, "https://site.test/SCOPED-GENERAL",
             Party::THIRD, "general.test", "site.test", Resource::MEDIA);
  expectSite(rules, Decision::EXCEPTION, 16,
             "https://site.test/scoped-general?allowed", Party::THIRD,
             "general.test", "site.test", Resource::MEDIA);
  expectSite(rules, Decision::BLOCK, 13, "https://site.test/SCOPED-FIRST",
             Party::FIRST, "first.test", "site.test", Resource::MEDIA);
  expectSite(rules, Decision::EXCEPTION, 15,
             "https://site.test/scoped-first?allowed", Party::FIRST,
             "first.test", "site.test", Resource::MEDIA);
  expectSite(rules, Decision::NO_MATCH, 0,
             "https://site.test/scoped-first?allowed", Party::UNKNOWN,
             "first.test", "site.test", Resource::MEDIA);
}

void mediaUnionsAndDefaults() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "/negative-media$~media\n||negative.test^$~media\n"
    "||negativefixed.test/path^$~media\n*/negative-net*|$~media\n"
    "/union-positive$media,image\n*/union-network*|$media,css,~script\n"
    "||union-fixed.test/path^$media,xhr\n/keep-media$~script,~image\n"
    "/both-behavioral$media,popup\n@@/both-behavioral$popup\n"
    "@@/both-behavioral?allow$media\n",
    dispositions);

  check(dispositions == std::vector<std::uint8_t>(11, 1),
        "Media positive/negative unions retain the existing type grammar");

  for (const auto resource : dromyuq::SUPPORTED_RESOURCES) {
    const bool otherHttp =
      resource != Resource::MEDIA &&
      std::ranges::contains(dromyuq::ALL_HTTP_RESOURCES, resource);
    const bool mediaOrImage =
      resource == Resource::MEDIA || resource == Resource::IMAGE;
    const bool mediaOrCss =
      resource == Resource::MEDIA || resource == Resource::STYLESHEET;
    const bool mediaOrXhr =
      resource == Resource::MEDIA || resource == Resource::XMLHTTPREQUEST;
    const bool kept =
      std::ranges::contains(dromyuq::ALL_HTTP_RESOURCES, resource) &&
      resource != Resource::SCRIPT && resource != Resource::IMAGE;

    expectContext(rules, otherHttp ? Decision::BLOCK : Decision::NO_MATCH,
                  otherHttp ? 1 : 0, "https://site.test/negative-media",
                  Party::UNKNOWN, "site.test", resource);
    expectContext(rules, otherHttp ? Decision::BLOCK : Decision::NO_MATCH,
                  otherHttp ? 2 : 0, {}, Party::UNKNOWN, "negative.test",
                  resource);
    expectContext(rules, otherHttp ? Decision::BLOCK : Decision::NO_MATCH,
                  otherHttp ? 3 : 0, "https://negativefixed.test/path",
                  Party::UNKNOWN, "negativefixed.test", resource);
    expectContext(rules, otherHttp ? Decision::BLOCK : Decision::NO_MATCH,
                  otherHttp ? 4 : 0, "https://site.test/negative-net",
                  Party::UNKNOWN, "site.test", resource);
    expectContext(rules, mediaOrImage ? Decision::BLOCK : Decision::NO_MATCH,
                  mediaOrImage ? 5 : 0, "https://site.test/union-positive",
                  Party::UNKNOWN, "site.test", resource);
    expectContext(rules, mediaOrCss ? Decision::BLOCK : Decision::NO_MATCH,
                  mediaOrCss ? 6 : 0, "https://site.test/union-network",
                  Party::UNKNOWN, "site.test", resource);
    expectContext(rules, mediaOrXhr ? Decision::BLOCK : Decision::NO_MATCH,
                  mediaOrXhr ? 7 : 0, "https://union-fixed.test/path",
                  Party::UNKNOWN, "union-fixed.test", resource);
    expectContext(rules, kept ? Decision::BLOCK : Decision::NO_MATCH,
                  kept ? 8 : 0, "https://site.test/keep-media", Party::UNKNOWN,
                  "site.test", resource);
  }

  expectContext(rules, Decision::BLOCK, 9, "https://site.test/both-behavioral",
                Party::UNKNOWN, "site.test", Resource::MEDIA);
  expectContext(rules, Decision::EXCEPTION, 10,
                "https://site.test/both-behavioral", Party::UNKNOWN,
                "site.test", Resource::POPUP);
  expectContext(rules, Decision::EXCEPTION, 11,
                "https://site.test/both-behavioral?allow", Party::UNKNOWN,
                "site.test", Resource::MEDIA);
  expectContext(rules, Decision::EXCEPTION, 10,
                "https://site.test/both-behavioral?allow", Party::UNKNOWN,
                "site.test", Resource::POPUP);

  const auto defaults =
    importFilters("||default.test^\n/default-literal\n||defaultfixed.test/"
                  "path^\n*/default-network*|\n",
                  dispositions);

  for (const auto resource : dromyuq::SUPPORTED_RESOURCES) {
    const bool active = resource == Resource::SCRIPT || resource == Resource::IMAGE || resource == Resource::MEDIA ||
                        resource == Resource::FONT || resource == Resource::OBJECT || resource == Resource::PING ||
                        resource == Resource::WEBSOCKET || resource == Resource::OTHER;
    const auto decision = active ? Decision::BLOCK : Decision::NO_MATCH;

    expectContext(defaults, decision, active ? 1 : 0, {}, Party::UNKNOWN,
                  "default.test", resource);
    expectContext(defaults, decision, active ? 2 : 0,
                  "https://site.test/default-literal", Party::UNKNOWN,
                  "site.test", resource);
    expectContext(defaults, decision, active ? 3 : 0,
                  "https://defaultfixed.test/path", Party::UNKNOWN,
                  "defaultfixed.test", resource);
    expectContext(defaults, decision, active ? 4 : 0,
                  "https://site.test/default-network", Party::UNKNOWN,
                  "site.test", resource);
  }

  expect(defaults, Decision::NO_MATCH, 0, "default.test", "/", Resource::MEDIA);
  const auto scopedDefault =
    importFilters("/scoped-default$domain=origin.test,1p", dispositions);
  expectSite(scopedDefault, Decision::BLOCK, 1,
             "https://site.test/SCOPED-DEFAULT", Party::FIRST, "origin.test",
             "site.test", Resource::MEDIA);
  expectSite(scopedDefault, Decision::NO_MATCH, 0,
             "https://site.test/scoped-default", Party::UNKNOWN, "origin.test",
             "site.test", Resource::MEDIA);
  expectSite(scopedDefault, Decision::NO_MATCH, 0,
             "https://site.test/scoped-default", Party::FIRST, "outside.test",
             "site.test", Resource::MEDIA);

  const auto manual = parse("||default.test^");
  expectContext(manual, Decision::NO_MATCH, 0, {}, Party::UNKNOWN,
                "default.test", Resource::MEDIA);
  const auto oldHostImport = importHosts("||default.test^", dispositions);
  expectContext(oldHostImport, Decision::NO_MATCH, 0, {}, Party::UNKNOWN,
                "default.test", Resource::MEDIA);

  const auto invalid = importFilters(
    "/bad$media,media\n/bad$media,~media\n/bad$audio\n/bad$~audio\n"
    "/bad$popup,~media\n!#if false\n/bad$media\n!#endif\n",
    dispositions);
  check(dispositions == std::vector<std::uint8_t>({2, 2, 2, 2, 2, 3, 3, 3}),
        "Media support does not widen duplicate, alias, popup-mix or "
        "conditional syntax");
  const auto legacy = importHosts("||media.test^$media", dispositions);
  check(dispositions == std::vector<std::uint8_t>({2}),
        "Legacy importer rejects media options");
  check(!Ruleset::parse("||media.test^$media"),
        "Manual parser rejects media options");
  expectContext(legacy, Decision::NO_MATCH, 0, {}, Party::UNKNOWN, "media.test",
                Resource::MEDIA);
}

void lateNegativePathFilters() {
  using dromyuq::Party;
  std::string source;
  for (std::size_t index = 0; index < dromyuq::MAX_SOURCE_SCOPES; ++index)
    source += "/scope-fill$domain=source" + std::to_string(index) + ".test\n";
  constexpr auto FIRST = dromyuq::MAX_SOURCE_SCOPES + 1;
  source += "/webtracking/*$~document,~subdocument,domain=~wwwapps.ups.com\n"
            "@@/webtracking/allow/*$~doc,~subdocument,domain=~blocked.test\n"
            "/webtracking/force/*$~document,~subdocument,important,domain=~blocked.test\n"
            "/cancel/*$~doc,~subdocument,domain=~cancel.test\n"
            "/cancel/*$~document,~subdocument,domain=~cancel.test,badfilter\n"
            "/last/*$~document,domain=~last.test\n"
            "/overflow/*$~document,domain=~overflow.test\n";
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(source, dispositions);
  check(dispositions[FIRST - 2] == 1 && dispositions[FIRST - 1] == 1 && dispositions[FIRST] == 1 &&
          dispositions[FIRST + 1] == 1 && dispositions[FIRST + 2] == 7 && dispositions[FIRST + 3] == 8 &&
          dispositions[FIRST + 4] == 1 && dispositions[FIRST + 5] == 5,
        "A separate negative path reserve follows full ordinary scopes and enforces its own cap");
  expectSite(rules, Decision::BLOCK, FIRST, "https://site.test/webtracking/a", Party::THIRD, "owner.test");
  expectSite(rules, Decision::EXCEPTION, FIRST + 1, "https://site.test/webtracking/allow/a", Party::THIRD,
             "owner.test");
  expectSite(rules, Decision::BLOCK, FIRST + 2, "https://site.test/webtracking/force/a", Party::THIRD, "owner.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/webtracking/a", Party::THIRD, "sub.wwwapps.ups.com");
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/webtracking/a", Party::THIRD);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/webtracking/a", Party::THIRD, "owner.test", "site.test",
             Resource::SUBDOCUMENT);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/webtracking/a", Party::THIRD, "owner.test", "site.test",
             Resource::DOCUMENT);
}

void scopedImageSuffixFilters() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(".gif^$image,from=owner.test|~skip.owner.test\n"
                                   "@@.gif^$image,domain=allowed.owner.test\n"
                                   ".png^$image,from=owner.test\n"
                                   ".png^$image,domain=OWNER.test,badfilter\n"
                                   ".gif^$image,important,domain=important.allowed.owner.test\n"
                                   ".gif^$image,to=owner.test\n"
                                   ".gif^$script,from=owner.test\n"
                                   ".gif^$image,from=[2001:db8::1]\n"
                                   ".gif^$image,from=192.0.2.1\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 7, 8, 1, 2, 2, 2, 2}),
        "Short terminal suffixes require positive source scope and the image type");
  for (const auto suffix : {"https://site.test/a.GIF", "https://site.test/a.gif?x", "https://site.test/a.gif/path",
                            "https://site.test/a?q=.gif&v=1", "https://site.test/a.gifx?other=.gif&v=1"}) {
    expectSite(rules, Decision::BLOCK, 1, suffix, Party::THIRD, "sub.owner.test", "site.test", Resource::IMAGE);
  }
  for (const auto suffix : {"https://site.test/a.gifx", "https://site.test/a.gif_", "https://site.test/a.gif-",
                            "https://site.test/a.gif%3F", "https://site.test/a.png"}) {
    expectSite(rules, Decision::NO_MATCH, 0, suffix, Party::THIRD, "owner.test", "site.test", Resource::IMAGE);
  }
  for (const auto source : {"foreign.test", "skip.owner.test", ""}) {
    expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/a.gif", Party::THIRD, source, "site.test",
               Resource::IMAGE);
  }
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/a.gif", Party::THIRD, "owner.test");
  expectSite(rules, Decision::EXCEPTION, 2, "https://site.test/a.gif", Party::THIRD, "allowed.owner.test", "site.test",
             Resource::IMAGE);
  expectSite(rules, Decision::BLOCK, 5, "https://site.test/a.gif", Party::THIRD, "important.allowed.owner.test",
             "site.test", Resource::IMAGE);

  std::string saturated = ".webp^$image,from=owner.test\n@@.gif^$image,from=owner.test\n"
                          "/existing$image\n/priority$image,important\n";
  for (std::size_t index = 0; index < dromyuq::MAX_SOURCE_SCOPES; ++index) {
    saturated += "/scope-fill$domain=source" + std::to_string(index) + ".test\n";
  }

  for (std::size_t index = 0; index < dromyuq::MAX_LATE_NEGATIVE_PATH_RULES; ++index) {
    saturated += "/held-" + std::to_string(index) + "/*$~document,domain=~excluded.test\n";
  }

  const auto full = importFilters(saturated, dispositions);
  check(dispositions[0] == 5 && dispositions[1] == 5 &&
          std::ranges::all_of(std::span(dispositions).subspan(2),
                              [](auto value) {
                                return value == 1;
                              }),
        "Earlier scoped admissions retain every slot before short image suffixes");
  expectSite(full, Decision::INDETERMINATE, 0, "https://site.test/existing.gif", Party::THIRD, "owner.test",
             "site.test", Resource::IMAGE);
  expectSite(full, Decision::BLOCK, 3, "https://site.test/existing.gif", Party::THIRD, "foreign.test", "site.test",
             Resource::IMAGE);
  expectSite(full, Decision::BLOCK, 4, "https://site.test/priority.gif", Party::THIRD, "owner.test", "site.test",
             Resource::IMAGE);

  std::string controls;
  for (std::size_t index = 0; index < dromyuq::MAX_BADFILTER_IDENTITIES; ++index) {
    controls += "||control" + std::to_string(index) + ".test^$badfilter\n";
  }

  controls += ".gif^$image,from=owner.test,badfilter\n.gif^$image,domain=owner.test\n";
  const auto noControls = importFilters(controls, dispositions);
  check(dispositions[dromyuq::MAX_BADFILTER_IDENTITIES - 1] == 8 &&
          dispositions[dromyuq::MAX_BADFILTER_IDENTITIES] == 5 && dispositions.back() == 5,
        "Short image controls cannot claim old cancellation keys or leave new blockers active");
  expectSite(noControls, Decision::NO_MATCH, 0, "https://site.test/a.gif", Party::THIRD, "owner.test", "site.test",
             Resource::IMAGE);

  std::string exclusions;
  for (std::size_t index = 0; index < dromyuq::MAX_EXTENDED_SOURCE_DOMAINS; ++index) {
    if (!exclusions.empty())
      exclusions += '|';
    exclusions += "~excluded" + std::to_string(index) + ".test";
  }

  for (const auto &scope : {"owner.test|" + exclusions, exclusions + "|owner.test"}) {
    const auto limited = importFilters(".gif^$image,from=owner.test\n@@.gif^$image,from=" + scope + "\n", dispositions);
    check(dispositions == std::vector<std::uint8_t>({1, 5}),
          "An oversized suffix exception protects images even if the positive source follows the retained entries");
    expectSite(limited, Decision::INDETERMINATE, 0, "https://site.test/a.gif", Party::THIRD, "owner.test", "site.test",
               Resource::IMAGE);
  }
}

void scopedMediaKeywordFilters() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("*pre-roll$media,from=owner.test|~skip.owner.test\n"
                                   "@@pre-roll$media,domain=allowed.owner.test\n"
                                   "*pre-roll$media,important,domain=important.allowed.owner.test\n"
                                   "*mid-roll$media,from=owner.test\n"
                                   "*mid-roll$media,domain=OWNER.test,badfilter\n"
                                   "pre-roll$script,from=owner.test\n"
                                   "pre-roll$media,to=owner.test\n"
                                   "pre-roll$media,from=192.0.2.1\n"
                                   "pre-roll$media,from=~skip.owner.test\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 7, 8, 2, 2, 2, 2}),
        "Bare media keywords require a positive DNS source and preserve exact cancellation");
  for (const auto source : {"owner.test", "nested.owner.test"}) {
    expectSite(rules, Decision::BLOCK, 1, "https://other.test/control?q=myPRE-ROLL.ts", Party::THIRD, source,
               "other.test", Resource::MEDIA);
  }
  for (const auto source : {"outside.test", "skip.owner.test", ""}) {
    expectSite(rules, Decision::NO_MATCH, 0, "https://other.test/pre-roll.mp4", Party::THIRD, source, "other.test",
               Resource::MEDIA);
  }
  expectSite(rules, Decision::NO_MATCH, 0, "https://other.test/mid-roll.mp4", Party::THIRD, "owner.test", "other.test",
             Resource::MEDIA);
  expectSite(rules, Decision::NO_MATCH, 0, "https://other.test/pre-roll.mp4", Party::THIRD, "owner.test");
  expectSite(rules, Decision::EXCEPTION, 2, "https://other.test/pre-roll.mp4", Party::THIRD, "allowed.owner.test",
             "other.test", Resource::MEDIA);
  expectSite(rules, Decision::BLOCK, 3, "https://other.test/pre-roll.mp4", Party::THIRD, "important.allowed.owner.test",
             "other.test", Resource::MEDIA);

  const auto saturated = importFilters("@@*pre-roll$media,from=owner.test\n"
                                       ".gif^$image,from=owner.test\n"
                                       ".jpg^$image,from=owner.test\n"
                                       ".png^$image,from=owner.test\n"
                                       ".webp^$image,from=owner.test\n"
                                       "/pre-roll\n/critical$media,important\n",
                                       dispositions);
  check(dispositions == std::vector<std::uint8_t>({5, 1, 1, 1, 1, 1, 1}),
        "Media admission preserves previously admitted image rules even if media appears first");
  expectSite(saturated, Decision::INDETERMINATE, 0, "https://other.test/pre-roll.mp4", Party::THIRD, "owner.test",
             "other.test", Resource::MEDIA);
  expectSite(saturated, Decision::BLOCK, 6, "https://other.test/pre-roll.mp4", Party::THIRD, "owner.test", "other.test",
             Resource::IMAGE);
  expectSite(saturated, Decision::BLOCK, 7, "https://other.test/critical/pre-roll.mp4", Party::THIRD, "owner.test",
             "other.test", Resource::MEDIA);
}

void firstPartyNavigationSeparatorFilters() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("://nav.site.test^$frame,popup,1p\n"
                                   "://nav.site.test^$popup,first-party,badfilter\n"
                                   "://priority.site.test^$frame,popup,1p\n"
                                   "@@://priority.site.test^$subdocument,first-party\n"
                                   "://priority.site.test^$popup,first-party,important\n"
                                   "://nav.site.test^$frame,3p\n"
                                   "://nav.site.test^$script,1p\n"
                                   "://192.0.2.1^$frame,1p\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 8, 1, 1, 1, 2, 2, 2}),
        "The unanchored scheme literal accepts first-party navigation and cancels exact resource atoms");
  for (const auto url : {"https://nav.site.test", "https://nav.site.test:8080/path", "https://nav.site.test/?x=1"}) {
    expectSite(rules, Decision::BLOCK, 1, url, Party::FIRST, "owner.site.test", "nav.site.test", Resource::SUBDOCUMENT);
    expectSite(rules, Decision::NO_MATCH, 0, url, Party::FIRST, "owner.site.test", "nav.site.test", Resource::POPUP);
  }
  expectSite(rules, Decision::BLOCK, 1, "https://alt.site.test/?url=http://NAV.SITE.TEST/child", Party::FIRST,
             "owner.site.test", "alt.site.test", Resource::SUBDOCUMENT);
  for (const std::string_view host : {"evil.nav.site.test", "nav.site.test.evil", "nav.site.test-other"}) {
    const auto url = std::string("https://") + std::string(host) + '/';
    expectSite(rules, Decision::NO_MATCH, 0, url, Party::FIRST, "owner.site.test", host, Resource::SUBDOCUMENT);
  }
  for (const auto party : {Party::THIRD, Party::UNKNOWN}) {
    expectSite(rules, Decision::NO_MATCH, 0, "https://nav.site.test/path", party, "other.test", "nav.site.test",
               Resource::SUBDOCUMENT);
  }
  expectSite(rules, Decision::EXCEPTION, 4, "https://priority.site.test/path", Party::FIRST, "owner.site.test",
             "priority.site.test", Resource::SUBDOCUMENT);
  expectSite(rules, Decision::BLOCK, 5, "https://priority.site.test/path", Party::FIRST, "owner.site.test",
             "priority.site.test", Resource::POPUP);
  expectSite(rules, Decision::NO_MATCH, 0, "https://priority.site.test/path", Party::FIRST, "owner.site.test",
             "priority.site.test", Resource::DOCUMENT);

  std::string filled = "@@://nav.site.test^$frame,1p\n/blocked$frame,popup\n";
  for (std::size_t index = 0; index < dromyuq::MAX_LATE_LITERAL_RULES; ++index) {
    filled += "^image" + std::to_string(index) + "suffix^$image\n";
  }
  const auto limited = importFilters(filled, dispositions);
  check(dispositions[0] == 5 && dispositions[1] == 1 && dispositions.back() == 1,
        "The late navigation family does not replace earlier literals and preserves omitted exceptions");
  expectSite(limited, Decision::INDETERMINATE, 0, "https://nav.site.test/blocked", Party::FIRST, "owner.site.test",
             "nav.site.test", Resource::SUBDOCUMENT);
  expectSite(limited, Decision::BLOCK, 2, "https://nav.site.test/blocked", Party::FIRST, "owner.site.test",
             "nav.site.test", Resource::POPUP);
}

void negativeDocumentPathFilters() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("/webtracking/*$~document,~subdocument,domain=~wwwapps.ups.com\n"
                                   "/cancel/*$~document,~subdocument,domain=~wwwapps.ups.com\n"
                                   "/cancel/*$~document,~subdocument,domain=~wwwapps.ups.com,badfilter\n"
                                   "/nope/*$~popup\n/nope/*$~inline-script\n"
                                   "/nope/*$document,~subdocument\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 7, 8, 2, 2, 2}),
        "Only the bounded negative document path syntax is admitted");
  expectSite(rules, Decision::BLOCK, 1, "https://site.test/webtracking/a", Party::THIRD, "owner.test", "site.test",
             Resource::SCRIPT);
  expectSite(rules, Decision::BLOCK, 1, "https://site.test/webtracking/a", Party::THIRD, "owner.test", "site.test",
             Resource::IMAGE);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/webtracking/a", Party::THIRD, "owner.test", "site.test",
             Resource::DOCUMENT);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/webtracking/a", Party::THIRD, "owner.test", "site.test",
             Resource::SUBDOCUMENT);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/webtracking/a", Party::THIRD, "wwwapps.ups.com",
             "site.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/webtracking/a", Party::THIRD);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/cancel/a", Party::THIRD, "owner.test", "site.test");
  std::string source;
  for (std::size_t index = 1; index < dromyuq::MAX_BADFILTER_IDENTITIES; ++index)
    source += "||old" + std::to_string(index) + ".test^$badfilter\n";
  source += "/later/*$~document,badfilter\n/ordinary$script,badfilter\n"
            "/ordinary$script\n/later/*$~document\n";
  const auto saturated = importFilters(source, dispositions);
  const auto first = dromyuq::MAX_BADFILTER_IDENTITIES - 1;
  check(dispositions[first] == 5 && dispositions[first + 1] == 8 && dispositions[first + 2] == 7 &&
          dispositions[first + 3] == 5,
        "Negative document controls do not displace earlier control families");
  expectContext(saturated, Decision::NO_MATCH, 0, "https://site.test/ordinary", Party::THIRD);
}

void documentFilters() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "! document source\n||doc.test^$document\n@@||allow.doc.test^$doc\n"
    "/document-literal$doc\n@@/document-literal?allowed$document\n"
    "||fixed.test/document^$document\n@@||fixed.test/document?allowed|$doc\n"
    "*/document-network*|$doc\n@@*/document-network*allowed|$document\n"
    "/scoped-single$document,1p,domain=owner.test|~blocked.owner.test\n"
    "/scoped-general$doc,3p,domain=general.test\n"
    "/scoped-other$document,3p,domain=general.test\n"
    "@@/scoped-general?allowed$doc,3p,domain=general.test\n"
    "/scoped-first$doc,1p,domain=first.test\n"
    "/first-other$document,1p,domain=first.test\n",
    dispositions);

  check(dispositions == std::vector<std::uint8_t>(
                          {0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1}),
        "Document aliases import across every matching index");

  for (const auto resource : dromyuq::SUPPORTED_RESOURCES) {
    const bool document = resource == Resource::DOCUMENT;
    const auto block = document ? Decision::BLOCK : Decision::NO_MATCH;
    const auto exception = document ? Decision::EXCEPTION : Decision::NO_MATCH;

    expectContext(rules, block, document ? 2 : 0, {}, Party::UNKNOWN,
                  "doc.test", resource);
    expectContext(rules, exception, document ? 3 : 0, {}, Party::UNKNOWN,
                  "allow.doc.test", resource);
    expectContext(rules, block, document ? 4 : 0,
                  "https://site.test/DOCUMENT-LITERAL", Party::UNKNOWN,
                  "site.test", resource);
    expectContext(rules, exception, document ? 5 : 0,
                  "https://site.test/document-literal?allowed", Party::UNKNOWN,
                  "site.test", resource);
    expectContext(rules, block, document ? 6 : 0,
                  "https://fixed.test/DOCUMENT?x", Party::UNKNOWN, "fixed.test",
                  resource);
    expectContext(rules, exception, document ? 7 : 0,
                  "https://fixed.test/document?allowed", Party::UNKNOWN,
                  "fixed.test", resource);
    expectContext(rules, block, document ? 8 : 0,
                  "https://site.test/DOCUMENT-NETWORK", Party::UNKNOWN,
                  "site.test", resource);
    expectContext(rules, exception, document ? 9 : 0,
                  "https://site.test/document-network?allowed", Party::UNKNOWN,
                  "site.test", resource);
  }

  expectSite(rules, Decision::BLOCK, 10, "https://site.test/SCOPED-SINGLE",
             Party::FIRST, "owner.test", "site.test", Resource::DOCUMENT);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped-single",
             Party::THIRD, "owner.test", "site.test", Resource::DOCUMENT);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped-single",
             Party::FIRST, "blocked.owner.test", "site.test",
             Resource::DOCUMENT);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped-single",
             Party::FIRST, {}, "site.test", Resource::DOCUMENT);
  expectSite(rules, Decision::BLOCK, 11, "https://site.test/SCOPED-GENERAL",
             Party::THIRD, "general.test", "site.test", Resource::DOCUMENT);
  expectSite(rules, Decision::EXCEPTION, 13,
             "https://site.test/scoped-general?allowed", Party::THIRD,
             "general.test", "site.test", Resource::DOCUMENT);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped-general",
             Party::UNKNOWN, "general.test", "site.test", Resource::DOCUMENT);
  expectSite(rules, Decision::BLOCK, 14, "https://site.test/SCOPED-FIRST",
             Party::FIRST, "first.test", "site.test", Resource::DOCUMENT);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped-first",
             Party::UNKNOWN, "first.test", "site.test", Resource::DOCUMENT);

  const auto unions = importFilters(
    "||doc-union.test^$document,script\n/doc-union-literal$doc,media,image\n"
    "||doc-union-fixed.test/path^$xhr,document\n*/doc-union-net*|$doc,frame\n",
    dispositions);

  for (const auto resource : dromyuq::SUPPORTED_RESOURCES) {
    const bool host =
      resource == Resource::DOCUMENT || resource == Resource::SCRIPT;
    const bool literal = resource == Resource::DOCUMENT ||
                         resource == Resource::MEDIA ||
                         resource == Resource::IMAGE;
    const bool fixed =
      resource == Resource::DOCUMENT || resource == Resource::XMLHTTPREQUEST;
    const bool network =
      resource == Resource::DOCUMENT || resource == Resource::SUBDOCUMENT;

    expectContext(unions, host ? Decision::BLOCK : Decision::NO_MATCH,
                  host ? 1 : 0, {}, Party::UNKNOWN, "doc-union.test", resource);
    expectContext(unions, literal ? Decision::BLOCK : Decision::NO_MATCH,
                  literal ? 2 : 0, "https://site.test/DOC-UNION-LITERAL",
                  Party::UNKNOWN, "site.test", resource);
    expectContext(unions, fixed ? Decision::BLOCK : Decision::NO_MATCH,
                  fixed ? 3 : 0, "https://doc-union-fixed.test/path",
                  Party::UNKNOWN, "doc-union-fixed.test", resource);
    expectContext(unions, network ? Decision::BLOCK : Decision::NO_MATCH,
                  network ? 4 : 0, "https://site.test/doc-union-net",
                  Party::UNKNOWN, "site.test", resource);
  }
}

void documentNavigationSummaries() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules =
    importFilters("/end$popup\n@@abc/end$document\nabc/end-more$script\n"
                  "/end$doc\n@@xyz/end$popup\n",
                  dispositions);

  expectContext(rules, Decision::EXCEPTION, 2, "https://site.test/abc/END",
                Party::UNKNOWN, "site.test", Resource::DOCUMENT);
  expectContext(rules, Decision::BLOCK, 1, "https://site.test/abc/end",
                Party::UNKNOWN, "site.test", Resource::POPUP);
  expectContext(rules, Decision::BLOCK, 4, "https://site.test/other/end",
                Party::UNKNOWN, "site.test", Resource::DOCUMENT);
  expectContext(rules, Decision::BLOCK, 1, "https://site.test/other/end",
                Party::UNKNOWN, "site.test", Resource::POPUP);
  expectContext(rules, Decision::EXCEPTION, 5, "https://site.test/xyz/end",
                Party::UNKNOWN, "site.test", Resource::POPUP);
  expectContext(rules, Decision::BLOCK, 4, "https://site.test/xyz/end",
                Party::UNKNOWN, "site.test", Resource::DOCUMENT);
  expectContext(rules, Decision::BLOCK, 3, "https://site.test/abc/end-more",
                Party::UNKNOWN, "site.test", Resource::SCRIPT);

  const auto priority = importFilters(
    "@@*/priority*allowed|$doc\n||doc.test/priority^$document\n"
    "@@||doc.test/priority?allowed|$doc\n@@/priority?allowed$document\n",
    dispositions);
  expectContext(priority, Decision::EXCEPTION, 1,
                "https://doc.test/priority?allowed", Party::UNKNOWN, "doc.test",
                Resource::DOCUMENT);

  const auto pattern = "/" + std::string(dromyuq::MAX_FRAGMENT_BYTES - 1, 'a');
  std::string source;

  for (std::size_t index = 0;
       index <= dromyuq::MAX_FRAGMENT_INDEX_BYTES / pattern.size(); ++index) {
    source += pattern + (index % 2 == 0 ? "$document,popup,media,1p\n"
                                        : "$doc,popup,media,3p\n");
  }
  const auto bounded = importFilters(source, dispositions);

  check(dispositions.size() == 65 && dispositions[63] == 1 &&
          dispositions[64] == 5,
        "Navigation/type mixes and party indexes share the original literal "
        "budget");
  for (const auto resource :
       {Resource::DOCUMENT, Resource::POPUP, Resource::MEDIA}) {
    expectContext(bounded, Decision::BLOCK, 1, "https://site.test" + pattern,
                  Party::FIRST, "site.test", resource);
    expectContext(bounded, Decision::BLOCK, 2, "https://site.test" + pattern,
                  Party::THIRD, "site.test", resource);
    expectContext(bounded, Decision::NO_MATCH, 0, "https://site.test" + pattern,
                  Party::UNKNOWN, "site.test", resource);
  }
}

void documentDefaultsAndGrammar() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto ordinary =
    importFilters("||ordinary.test^\n/ordinary-literal\n||ordinaryfixed.test/"
                  "path^\n*/ordinary-net*|\n"
                  "||negative.test^$~script\n/negative-literal$~image\n"
                  "||negativefixed.test/path^$~media\n*/negative-net*|$~xhr\n"
                  "/explicit-document$document\n",
                  dispositions);

  expectContext(ordinary, Decision::NO_MATCH, 0, {}, Party::UNKNOWN,
                "ordinary.test", Resource::DOCUMENT);
  expectContext(ordinary, Decision::NO_MATCH, 0,
                "https://site.test/ordinary-literal", Party::UNKNOWN,
                "site.test", Resource::DOCUMENT);
  expectContext(ordinary, Decision::NO_MATCH, 0,
                "https://ordinaryfixed.test/path", Party::UNKNOWN,
                "ordinaryfixed.test", Resource::DOCUMENT);
  expectContext(ordinary, Decision::NO_MATCH, 0,
                "https://site.test/ordinary-net", Party::UNKNOWN, "site.test",
                Resource::DOCUMENT);
  expectContext(ordinary, Decision::NO_MATCH, 0, {}, Party::UNKNOWN,
                "negative.test", Resource::DOCUMENT);
  expectContext(ordinary, Decision::NO_MATCH, 0,
                "https://site.test/negative-literal", Party::UNKNOWN,
                "site.test", Resource::DOCUMENT);
  expectContext(ordinary, Decision::NO_MATCH, 0,
                "https://negativefixed.test/path", Party::UNKNOWN,
                "negativefixed.test", Resource::DOCUMENT);
  expectContext(ordinary, Decision::NO_MATCH, 0,
                "https://site.test/negative-net", Party::UNKNOWN, "site.test",
                Resource::DOCUMENT);
  expect(ordinary, Decision::NO_MATCH, 0, "ordinary.test", "/",
         Resource::DOCUMENT);

  const auto invalid = importFilters(
    "/bad$~document\n/bad$~doc\n/bad$doc,document\n/bad$document,document\n"
    "/bad$document,~image\n/bad$doc,media,~script\n"
    "/bad$script,~document\n/bad$document,~popup\n"
    "!#if false\n/bad$doc\n!#endif\n",
    dispositions);
  check(dispositions ==
          std::vector<std::uint8_t>({1, 1, 2, 2, 2, 2, 1, 2, 3, 3, 3}),
        "Document aliases admit bounded path negation and preserve duplicate and conditional grammar");

  const auto legacy =
    importHosts("||doc.test^$document\n||doc.test^$doc", dispositions);
  check(dispositions == std::vector<std::uint8_t>({2, 2}),
        "Legacy importer rejects both document aliases");
  check(!Ruleset::parse("||doc.test^$document") && !Ruleset::parse("/page$doc"),
        "Manual grammar rejects document aliases");
  expectContext(legacy, Decision::NO_MATCH, 0, {}, Party::UNKNOWN, "doc.test",
                Resource::DOCUMENT);
}

void fontFilters() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "! font source\n||font.test^$font\n@@||allow.font.test^$font\n"
    "/font-literal$font\n@@/font-literal?allowed$font\n"
    "||fixed.test/font-resource^$font\n@@||fixed.test/"
    "font-resource?allowed|$font\n"
    "*/font-network*|$font\n@@*/font-network*allowed|$font\n"
    "/scoped-single$font,1p,domain=owner.test|~blocked.owner.test\n"
    "/scoped-general$font,3p,domain=general.test\n"
    "/scoped-other$font,3p,domain=general.test\n"
    "@@/scoped-general?allowed$font,3p,domain=general.test\n"
    "/scoped-first$font,1p,domain=first.test\n"
    "/first-other$font,1p,domain=first.test\n",
    dispositions);

  check(dispositions == std::vector<std::uint8_t>(
                          {0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1}),
        "Font filters import across every matching index");

  for (const auto resource : dromyuq::SUPPORTED_RESOURCES) {
    const bool font = resource == Resource::FONT;
    const auto block = font ? Decision::BLOCK : Decision::NO_MATCH;
    const auto exception = font ? Decision::EXCEPTION : Decision::NO_MATCH;

    expectContext(rules, block, font ? 2 : 0, {}, Party::UNKNOWN, "font.test",
                  resource);
    expectContext(rules, exception, font ? 3 : 0, {}, Party::UNKNOWN,
                  "allow.font.test", resource);
    expectContext(rules, block, font ? 4 : 0, "https://site.test/FONT-LITERAL",
                  Party::UNKNOWN, "site.test", resource);
    expectContext(rules, exception, font ? 5 : 0,
                  "https://site.test/font-literal?allowed", Party::UNKNOWN,
                  "site.test", resource);
    expectContext(rules, block, font ? 6 : 0,
                  "https://fixed.test/FONT-RESOURCE?x", Party::UNKNOWN,
                  "fixed.test", resource);
    expectContext(rules, exception, font ? 7 : 0,
                  "https://fixed.test/font-resource?allowed", Party::UNKNOWN,
                  "fixed.test", resource);
    expectContext(rules, block, font ? 8 : 0, "https://site.test/FONT-NETWORK",
                  Party::UNKNOWN, "site.test", resource);
    expectContext(rules, exception, font ? 9 : 0,
                  "https://site.test/font-network?allowed", Party::UNKNOWN,
                  "site.test", resource);
  }

  expectSite(rules, Decision::BLOCK, 10, "https://site.test/SCOPED-SINGLE",
             Party::FIRST, "owner.test", "site.test", Resource::FONT);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped-single",
             Party::UNKNOWN, "owner.test", "site.test", Resource::FONT);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped-single",
             Party::FIRST, "blocked.owner.test", "site.test", Resource::FONT);
  expectSite(rules, Decision::BLOCK, 11, "https://site.test/SCOPED-GENERAL",
             Party::THIRD, "general.test", "site.test", Resource::FONT);
  expectSite(rules, Decision::EXCEPTION, 13,
             "https://site.test/scoped-general?allowed", Party::THIRD,
             "general.test", "site.test", Resource::FONT);
  expectSite(rules, Decision::BLOCK, 14, "https://site.test/SCOPED-FIRST",
             Party::FIRST, "first.test", "site.test", Resource::FONT);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped-first",
             Party::UNKNOWN, "first.test", "site.test", Resource::FONT);

  const auto priority = importFilters(
    "@@*/priority*allowed|$font\n||font.test/priority^$font\n"
    "@@||font.test/priority?allowed|$font\n@@/priority?allowed$font\n",
    dispositions);
  expectContext(priority, Decision::EXCEPTION, 1,
                "https://font.test/priority?allowed", Party::UNKNOWN,
                "font.test", Resource::FONT);
}

void fontUnionsAndLegacy() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "/negative-font$~font\n||negative.test^$~font\n"
    "||negativefixed.test/path^$~font\n*/negative-stream-net*|$~font\n"
    "/font-union-literal$font,image\n*/font-union-net*|$font,media,~script\n"
    "||font-union-fixed.test/path^$font,xhr\n/keep-font$~script,~image\n"
    "/font-navigation$font,popup,document\n@@/font-navigation$popup\n"
    "@@/font-navigation$doc\n@@/font-navigation?allowed$font\n",
    dispositions);
  check(dispositions == std::vector<std::uint8_t>(12, 1),
        "Font unions retain the existing positive/negative resource grammar");

  for (const auto resource : dromyuq::SUPPORTED_RESOURCES) {
    const bool http =
      std::ranges::contains(dromyuq::ALL_HTTP_RESOURCES, resource);
    const bool otherHttp = http && resource != Resource::FONT;
    const bool fontOrImage =
      resource == Resource::FONT || resource == Resource::IMAGE;
    const bool fontOrMedia =
      resource == Resource::FONT || resource == Resource::MEDIA;
    const bool fontOrXhr =
      resource == Resource::FONT || resource == Resource::XMLHTTPREQUEST;
    const bool kept =
      http && resource != Resource::SCRIPT && resource != Resource::IMAGE;

    expectContext(rules, otherHttp ? Decision::BLOCK : Decision::NO_MATCH,
                  otherHttp ? 1 : 0, "https://site.test/negative-font",
                  Party::UNKNOWN, "site.test", resource);
    expectContext(rules, otherHttp ? Decision::BLOCK : Decision::NO_MATCH,
                  otherHttp ? 2 : 0, {}, Party::UNKNOWN, "negative.test",
                  resource);
    expectContext(rules, otherHttp ? Decision::BLOCK : Decision::NO_MATCH,
                  otherHttp ? 3 : 0, "https://negativefixed.test/path",
                  Party::UNKNOWN, "negativefixed.test", resource);
    expectContext(rules, otherHttp ? Decision::BLOCK : Decision::NO_MATCH,
                  otherHttp ? 4 : 0, "https://site.test/negative-stream-net",
                  Party::UNKNOWN, "site.test", resource);
    expectContext(rules, fontOrImage ? Decision::BLOCK : Decision::NO_MATCH,
                  fontOrImage ? 5 : 0, "https://site.test/font-union-literal",
                  Party::UNKNOWN, "site.test", resource);
    expectContext(rules, fontOrMedia ? Decision::BLOCK : Decision::NO_MATCH,
                  fontOrMedia ? 6 : 0, "https://site.test/font-union-net",
                  Party::UNKNOWN, "site.test", resource);
    expectContext(rules, fontOrXhr ? Decision::BLOCK : Decision::NO_MATCH,
                  fontOrXhr ? 7 : 0, "https://font-union-fixed.test/path",
                  Party::UNKNOWN, "font-union-fixed.test", resource);
    expectContext(rules, kept ? Decision::BLOCK : Decision::NO_MATCH,
                  kept ? 8 : 0, "https://site.test/keep-font", Party::UNKNOWN,
                  "site.test", resource);
  }

  expectContext(rules, Decision::BLOCK, 9, "https://site.test/font-navigation",
                Party::UNKNOWN, "site.test", Resource::FONT);
  expectContext(rules, Decision::EXCEPTION, 10,
                "https://site.test/font-navigation", Party::UNKNOWN,
                "site.test", Resource::POPUP);
  expectContext(rules, Decision::EXCEPTION, 11,
                "https://site.test/font-navigation", Party::UNKNOWN,
                "site.test", Resource::DOCUMENT);
  expectContext(rules, Decision::EXCEPTION, 12,
                "https://site.test/font-navigation?allowed", Party::UNKNOWN,
                "site.test", Resource::FONT);

  const auto defaults =
    importFilters("||default-font.test^\n/"
                  "default-font-literal\n||default-font-fixed.test/path^\n"
                  "*/default-font-net*|\n",
                  dispositions);
  expectContext(defaults, Decision::BLOCK, 1, {}, Party::UNKNOWN,
                "default-font.test", Resource::FONT);
  expectContext(defaults, Decision::BLOCK, 2,
                "https://site.test/default-font-literal", Party::UNKNOWN,
                "site.test", Resource::FONT);
  expectContext(defaults, Decision::BLOCK, 3,
                "https://default-font-fixed.test/path", Party::UNKNOWN,
                "default-font-fixed.test", Resource::FONT);
  expectContext(defaults, Decision::BLOCK, 4,
                "https://site.test/default-font-net", Party::UNKNOWN,
                "site.test", Resource::FONT);
  expect(defaults, Decision::NO_MATCH, 0, "default-font.test", "/",
         Resource::FONT);

  const auto legacy =
    importHosts("||font.test^$font\n||default-font.test^", dispositions);
  check(dispositions == std::vector<std::uint8_t>({2, 1}),
        "Legacy importer retains its original type grammar");
  expectContext(legacy, Decision::NO_MATCH, 0, {}, Party::UNKNOWN,
                "default-font.test", Resource::FONT);
  const auto manual = parse("||default-font.test^");
  expectContext(manual, Decision::NO_MATCH, 0, {}, Party::UNKNOWN,
                "default-font.test", Resource::FONT);
  check(!Ruleset::parse("/font-file$font"),
        "Manual parser rejects font options");

  const auto invalid = importFilters(
    "/bad$font,font\n/bad$font,~font\n/bad$webfont\n/bad$popup,~font\n"
    "/bad$doc,~font\n!#if false\n/bad$font\n!#endif\n",
    dispositions);
  check(dispositions == std::vector<std::uint8_t>({2, 2, 2, 2, 2, 3, 3, 3}),
        "Font support does not widen duplicates, aliases, navigation mixtures "
        "or conditionals");
  expectContext(invalid, Decision::NO_MATCH, 0, "https://site.test/bad",
                Party::UNKNOWN, "site.test", Resource::FONT);
}

void objectFilters() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("/object-slot$object,third-party\n"
                                   "@@/object-slot/allowed$object-subrequest,from=owner.test\n"
                                   "/non-object-slot$~object\n"
                                   "/cancel-object$object\n"
                                   "/cancel-object$object-subrequest,badfilter\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 7, 8}),
        "Object aliases share matching and badfilter identity");
  expectContext(rules, Decision::BLOCK, 1, "https://site.test/object-slot", Party::THIRD, "site.test",
                Resource::OBJECT);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/object-slot", Party::FIRST, "site.test",
                Resource::OBJECT);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/object-slot", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectSite(rules, Decision::EXCEPTION, 2, "https://site.test/object-slot/allowed", Party::THIRD, "owner.test",
             "site.test", Resource::OBJECT);
  expectContext(rules, Decision::BLOCK, 3, "https://site.test/non-object-slot", Party::THIRD, "site.test",
                Resource::SUBDOCUMENT);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/non-object-slot", Party::THIRD, "site.test",
                Resource::OBJECT);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/cancel-object", Party::THIRD, "site.test",
                Resource::OBJECT);

  std::string fullGeneric;
  for (std::size_t index = 0; index < dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    fullGeneric += "/b" + std::to_string(index) + "*/a^\n";
  }
  const auto prioritized =
    importFilters("/priority*marker^$object,important\n" + fullGeneric + "/priority*marker^$important\n", dispositions);
  expectContext(prioritized, Decision::BLOCK, 1, "https://site.test/priority/marker", Party::THIRD, "site.test",
                Resource::OBJECT);

  auto fullIndex = "/object-front*asset$object\n" + fullGeneric;
  for (std::size_t index = 0; index < dromyuq::MAX_INDEXED_OVERFLOW_PATTERNS; ++index) {
    fullIndex += "/extra-" + std::to_string(index) + "*ad^\n";
  }
  static_cast<void>(importFilters(fullIndex, dispositions));
  auto expected =
    std::vector<std::uint8_t>(1 + dromyuq::MAX_NETWORK_PATTERNS + dromyuq::MAX_INDEXED_OVERFLOW_PATTERNS, 1);
  check(dispositions == expected, "New object options leave previous wildcard admissions available");

  std::string controls;
  for (std::size_t index = 0; index < dromyuq::MAX_BADFILTER_IDENTITIES; ++index) {
    controls += "/object-control-" + std::to_string(index) + "$object,badfilter\n";
  }
  controls += "/previous-control$script\n/previous-control$script,badfilter\n";
  const auto preserved = importFilters(controls, dispositions);
  check(dispositions[dispositions.size() - 3] == 5 && dispositions[dispositions.size() - 2] == 7 &&
          dispositions.back() == 8,
        "Object cancellation keys leave the previous badfilter budget available");
  expectContext(preserved, Decision::NO_MATCH, 0, "https://site.test/previous-control", Party::THIRD);
}

void extendedNetworkCharacters() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules =
    importFilters(".js?i=*&referrer_url=\n.js?rh=*&bh=\n/addyn|*;adtech;\n/addyn|*|adtech;\n"
                  "/adiframe|*|adtech;\n/ads/!rotator/*\n/cancel|*|adtech;\n/cancel|*|adtech;$badfilter\n"
                  "!comment|*|adtech;\n|/anchored*tail|\n",
                  dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 1, 1, 1, 7, 8, 0, 1}),
        "URL query fragments and interior punctuation retain cancellation and comment syntax");
  expectContext(rules, Decision::BLOCK, 1, "https://site.test/a.js?i=3&referrer_url=x", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/a.js?i=3&referrer=x", Party::THIRD);
  expectContext(rules, Decision::BLOCK, 2, "https://site.test/a.js?rh=3&bh=4", Party::THIRD);
  expectContext(rules, Decision::BLOCK, 3, "https://site.test/addyn|x;adtech;", Party::THIRD);
  expectContext(rules, Decision::BLOCK, 4, "https://site.test/addyn|x|adtech;", Party::THIRD);
  expectContext(rules, Decision::BLOCK, 5, "https://site.test/adiframe|x|adtech;", Party::THIRD);
  expectContext(rules, Decision::BLOCK, 6, "https://site.test/ads/!rotator/x", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/addyn/x/adtech;", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/cancel|x|adtech;", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/anchored/abc/tail", Party::THIRD);

  std::string saturated = "*.js?i=*&r=\n/n|*|end;\n";
  std::string key;
  for (std::size_t index = 0; index < dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    key = "/b";
    key += static_cast<char>('a' + index / 26);
    key += static_cast<char>('a' + index % 26);
    saturated += key + "*/a^\n";
  }
  const auto bounded = importFilters(saturated, dispositions);
  check(dispositions[0] == 1 && dispositions[1] == 1 && dispositions.back() == 1,
        "New grammar cannot consume an earlier generic automaton budget");
  expectContext(bounded, Decision::BLOCK, dispositions.size(), "https://site.test" + key + "/x/a?", Party::THIRD);

  std::string fullGeneric;
  for (std::size_t index = 0; index < dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    fullGeneric += "/b" + std::to_string(index) + "*/a^\n";
  }
  std::string extendedPopups;
  for (std::size_t index = 0; index <= dromyuq::MAX_POPUP_INDEXED_OVERFLOW_PATTERNS; ++index) {
    extendedPopups += "/extended" + std::to_string(index) + "|*|marker;$popup\n";
  }
  const auto ordinarySpace = importFilters(fullGeneric + extendedPopups, dispositions);
  check(dispositions.back() == 1, "Extended popup patterns use ordinary indexed capacity before the popup reserve");
  expectContext(ordinarySpace, Decision::BLOCK, dispositions.size(), "https://site.test/extended16|x|marker;",
                Party::THIRD, "site.test", Resource::POPUP);

  for (std::size_t index = 0; index < dromyuq::MAX_INDEXED_OVERFLOW_PATTERNS; ++index) {
    fullGeneric += "/extra-" + std::to_string(index) + "*ad^\n";
  }
  const auto fullIndex = importFilters(fullGeneric + extendedPopups, dispositions);
  check(dispositions[dispositions.size() - 2] == 1 && dispositions.back() == 5,
        "Extended popup patterns respect the popup reserve after ordinary indexed capacity is full");
  expectContext(fullIndex, Decision::BLOCK, dispositions.size() - 1, "https://site.test/extended15|x|marker;",
                Party::THIRD, "site.test", Resource::POPUP);
  expectContext(fullIndex, Decision::NO_MATCH, 0, "https://site.test/extended16|x|marker;", Party::THIRD, "site.test",
                Resource::POPUP);
}

void lateGenericOverflow() {
  using dromyuq::Party;
  std::string source = "/newfirst*tail$domain=owner.test,third-party\n";
  for (std::size_t index = 0; index < dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    constexpr std::string_view digits = "0123456789abcdefghijklmnopqrstuvwxyz";
    std::string pattern = "/gaa*/a^\n";
    pattern[2] = digits[index / digits.size()];
    pattern[3] = digits[index % digits.size()];
    source += pattern;
  }
  for (std::size_t index = 0; index < dromyuq::MAX_LATE_GENERIC_PATTERNS; ++index) {
    source += "/late" + std::to_string(index) + "*tail$domain=owner.test,third-party\n";
  }
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(source, dispositions);
  check(dispositions.front() == 1 && dispositions[dromyuq::MAX_NETWORK_PATTERNS] == 1 &&
          dispositions[dispositions.size() - 2] == 1 && dispositions.back() == 5,
        "Late generic reservation retains earlier admissions and caps its own rules");
  expectSite(rules, Decision::BLOCK, 1, "https://site.test/newfirstXtail", Party::THIRD, "owner.test", "site.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/newfirstXtail", Party::FIRST, "owner.test", "site.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/newfirstXtail", Party::THIRD, "other.test", "site.test");
  expectContext(rules, Decision::BLOCK, dromyuq::MAX_NETWORK_PATTERNS + 1, "https://site.test/g5b/x/a?", Party::THIRD);
}

void lateIndexedOverflow() {
  using dromyuq::Party;
  std::string source;
  for (std::size_t index = 0; index < dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    source += "/b" + std::to_string(index) + "*/a^\n";
  }
  for (std::size_t index = 0; index < dromyuq::MAX_INDEXED_OVERFLOW_PATTERNS; ++index) {
    source += "/extra-" + std::to_string(index) + "*ad^\n";
  }
  const auto popupLine = dromyuq::MAX_NETWORK_PATTERNS + dromyuq::MAX_INDEXED_OVERFLOW_PATTERNS + 1;
  source += "/popup-reserved*tail$popup\n";
  for (std::size_t index = 0; index <= dromyuq::MAX_LATE_INDEXED_OVERFLOW_PATTERNS; ++index) {
    source += "/ord-" + std::to_string(index) + "*tail$script\n";
  }
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(source, dispositions);
  check(dispositions[popupLine - 1] == 1 && dispositions[dispositions.size() - 2] == 1 && dispositions.back() == 5,
        "Late ordinary index preserves the popup reserve and has a separate eight-rule limit");
  expectContext(rules, Decision::BLOCK, popupLine, "https://site.test/popup-reserved/x/tail", Party::THIRD, "site.test",
                Resource::POPUP);
  expectContext(rules, Decision::BLOCK, popupLine + 8, "https://site.test/ord-7/x/tail", Party::THIRD, "site.test",
                Resource::SCRIPT);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/ord-8/x/tail", Party::THIRD, "site.test",
                Resource::SCRIPT);

  for (int index = 0; index < 5; ++index) {
    source += "/shared-key-" + std::to_string(index) + "*tail$script\n";
  }
  const auto cardinality = dromyuq::MAX_EXTRA_INDEXED_OVERFLOW_PATTERNS - 4;
  for (std::size_t index = 0; index <= cardinality; ++index) {
    source += "/" + std::to_string(100000 + 10 * index) + "-extra*tail$script\n";
  }
  const auto expanded = importFilters(source, dispositions);
  const auto firstExtra = popupLine + dromyuq::MAX_LATE_INDEXED_OVERFLOW_PATTERNS + 2;
  check(dispositions[firstExtra - 1] == 1 && dispositions[firstExtra + 3] == 5 && dispositions.back() == 5,
        "Late indexed storage has independent four-per-key and aggregate limits");
  expectContext(expanded, Decision::BLOCK, firstExtra, "https://site.test/shared-key-0/asset/tail", Party::THIRD,
                "site.test", Resource::SCRIPT);
  expectContext(expanded, Decision::NO_MATCH, 0, "https://site.test/shared-key-4/asset/tail", Party::THIRD, "site.test",
                Resource::SCRIPT);
  expectContext(expanded, Decision::BLOCK, popupLine, "https://site.test/popup-reserved/x/tail", Party::THIRD,
                "site.test", Resource::POPUP);

  constexpr int MATCHES = 20;
  const auto miss = "https://site.test/shared-key-4/" + std::string(16000, 'x');
  for (const auto *matcher : {&rules, &expanded}) {
    const auto begin = std::chrono::steady_clock::now();
    for (int index = 0; index < MATCHES; ++index) {
      expectContext(*matcher, Decision::NO_MATCH, 0, miss, Party::THIRD, "site.test", Resource::SCRIPT);
    }
    const std::chrono::duration<double, std::nano> elapsed = std::chrono::steady_clock::now() - begin;
    std::cout << "extra_indexed=" << (matcher == &expanded) << " match_calls=" << MATCHES
              << " match_ns=" << elapsed.count() / MATCHES << '\n';
  }
}

void finalIndexedWildcards() {
  using dromyuq::Party;
  std::string source;
  for (std::size_t index = 0; index < dromyuq::MAX_NETWORK_PATTERNS; ++index)
    source += "/b" + std::to_string(index) + "*/a^\n";
  for (std::size_t index = 0; index < dromyuq::MAX_INDEXED_OVERFLOW_PATTERNS; ++index)
    source += "/extra-" + std::to_string(index) + "*ad^\n";
  for (std::size_t index = 0; index < dromyuq::MAX_LATE_INDEXED_OVERFLOW_PATTERNS; ++index)
    source += "/ord-" + std::to_string(index) + "*tail$script\n";
  for (std::size_t index = 0; index < dromyuq::MAX_EXTRA_INDEXED_OVERFLOW_PATTERNS; ++index)
    source += "/" + std::to_string(100000 + 10 * index) + "-extra*tail$script\n";
  const auto base = source;
  constexpr std::uint32_t FIRST = dromyuq::MAX_NETWORK_PATTERNS + dromyuq::MAX_INDEXED_OVERFLOW_PATTERNS +
                                  dromyuq::MAX_LATE_INDEXED_OVERFLOW_PATTERNS +
                                  dromyuq::MAX_EXTRA_INDEXED_OVERFLOW_PATTERNS + 1;
  for (std::size_t index = 0; index <= dromyuq::MAX_FINAL_INDEXED_OVERFLOW_PATTERNS; ++index) {
    source += "/final-" + std::to_string(index) +
              (index == 1   ? "*middle^"
               : index == 2 ? "*middle*tail"
                            : "^*tail") +
              (index + 1 == dromyuq::MAX_FINAL_INDEXED_OVERFLOW_PATTERNS ? "$image,third-party,important\n"
                                                                         : "$image,third-party\n");
  }
  source += "@@/final-7*$image,third-party\n";
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(source, dispositions);
  constexpr auto LIMIT = dromyuq::MAX_FINAL_INDEXED_OVERFLOW_PATTERNS;
  check(dispositions[FIRST - 1] == 1 && dispositions[FIRST + LIMIT - 2] == 1 && dispositions[FIRST + LIMIT - 1] == 5 &&
          dispositions.back() == 1,
        "Final indexed reserve admits eight complex patterns without expanding existing banks");
  expectContext(rules, Decision::BLOCK, FIRST, "https://site.test/final-0/path/tail", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/final-0suffix/tail", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/final-0/path/tail", Party::FIRST, "site.test",
                Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/final-0/path/tail", Party::THIRD);
  expectContext(rules, Decision::BLOCK, FIRST + 1, "https://site.test/final-1/path/middle/", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/final-1/path/middlex", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(rules, Decision::BLOCK, FIRST + 2, "https://site.test/final-2/a/middle/b/tail", Party::THIRD,
                "site.test", Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/final-2/a/tail/b/middle", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(rules, Decision::BLOCK, FIRST + 1, "https://site.test/final-1/path/middle", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(rules, Decision::BLOCK, FIRST + LIMIT - 1, "https://site.test/final-7/path/tail", Party::THIRD,
                "site.test", Resource::IMAGE);
  expectContext(rules, Decision::EXCEPTION, FIRST + LIMIT + 1, "https://site.test/final-7/other", Party::THIRD,
                "site.test", Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/final-8/path/tail", Party::THIRD, "site.test",
                Resource::IMAGE);

  source = base;
  source += "/reserve-a" + std::string(120, 'a') + "^*tail$image\n";
  source += "/reserve-b" + std::string(120, 'b') + "^*tail$image\n";
  source += "/cancel-final^*tail$image\n/cancel-final^*tail$image,badfilter\n";
  const auto capped = importFilters(source, dispositions);
  check(dispositions[FIRST - 1] == 1 && dispositions[FIRST] == 5,
        "Final indexed reserve enforces its independent raw state cap");
  check(dispositions[FIRST + 1] == 7 && dispositions[FIRST + 2] == 8,
        "Badfilter cancels a complex original before late indexing");
  expectContext(capped, Decision::NO_MATCH, 0, "https://site.test/cancel-final/path/tail", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(capped, Decision::BLOCK, FIRST, "https://site.test/reserve-a" + std::string(120, 'a') + "/tail",
                Party::THIRD, "site.test", Resource::IMAGE);

  source = base;
  source += "/repeatkey*repeatkey^*go$image\n"
            "/orderedkey*go*tail$image\n"
            "/samekey^*go*tail$image\n"
            "@@/samekey*$image\n";
  const auto ordered = importFilters(source, dispositions);
  check(dispositions[FIRST - 1] == 1 && dispositions[FIRST] == 1 && dispositions[FIRST + 1] == 1 &&
          dispositions[FIRST + 2] == 1,
        "Ordered prechecks preserve final and direct indexed admissions");
  expectContext(ordered, Decision::BLOCK, FIRST, "https://site.test/repeatkeyrepeatkey/go", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(ordered, Decision::NO_MATCH, 0, "https://site.test/repeatkey/go", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(ordered, Decision::BLOCK, FIRST + 1, "https://site.test/orderedkey/go/tail", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(ordered, Decision::NO_MATCH, 0, "https://site.test/orderedkey/tail/go", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(ordered, Decision::NO_MATCH, 0, "https://site.test/orderedkey/tail", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(ordered, Decision::EXCEPTION, FIRST + 3, "https://site.test/samekey/go/tail", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(ordered, Decision::EXCEPTION, FIRST + 3, "https://site.test/samekey/other", Party::THIRD, "site.test",
                Resource::IMAGE);

  source = base;
  source += ".umusic-online.com^*/o.gif\n"
            "/p/rp/*?mi_u=*=&sap_id=$image\n"
            "/prod-puc-all/*/open^$image\n"
            "/us.list-manage.com^*?e=*&c2id=$image\n"
            "/us.list-manage.com^*?i=$image\n";
  const auto pinned = importFilters(source, dispositions);
  check(std::ranges::all_of(std::span<const std::uint8_t>(dispositions).subspan(FIRST - 1),
                            [](auto outcome) {
                              return outcome == 1;
                            }),
        "The five pinned EasyPrivacy patterns remain admitted");
  expectContext(pinned, Decision::BLOCK, FIRST, "https://x.umusic-online.com/a/o.gif", Party::THIRD,
                "x.umusic-online.com", Resource::IMAGE);
  expectContext(pinned, Decision::BLOCK, FIRST + 1, "https://site.test/p/rp/a?mi_u=b=&sap_id=", Party::THIRD,
                "site.test", Resource::IMAGE);
  expectContext(pinned, Decision::BLOCK, FIRST + 2, "https://site.test/prod-puc-all/a/open/", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(pinned, Decision::BLOCK, FIRST + 3, "https://site.test/us.list-manage.com/a?e=b&c2id=", Party::THIRD,
                "site.test", Resource::IMAGE);
  expectContext(pinned, Decision::BLOCK, FIRST + 4, "https://site.test/us.list-manage.com/a?i=b", Party::THIRD,
                "site.test", Resource::IMAGE);
}

void directIndexedWildcards() {
  using dromyuq::Party;
  std::string source;
  for (std::size_t index = 0; index < dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    source += "/b" + std::to_string(index) + "*/a^\n";
  }
  for (std::size_t index = 0; index < dromyuq::MAX_INDEXED_OVERFLOW_PATTERNS; ++index) {
    source += "/extra-" + std::to_string(index) + "*ad^\n";
  }
  for (std::size_t index = 0; index < dromyuq::MAX_LATE_INDEXED_OVERFLOW_PATTERNS; ++index) {
    source += "/ord-" + std::to_string(index) + "*tail$script\n";
  }
  for (std::size_t index = 0; index < dromyuq::MAX_EXTRA_INDEXED_OVERFLOW_PATTERNS; ++index) {
    source += "/" + std::to_string(100000 + 10 * index) + "-extra*tail$script\n";
  }

  constexpr std::uint32_t FIRST = dromyuq::MAX_NETWORK_PATTERNS + dromyuq::MAX_INDEXED_OVERFLOW_PATTERNS +
                                  dromyuq::MAX_LATE_INDEXED_OVERFLOW_PATTERNS +
                                  dromyuq::MAX_EXTRA_INDEXED_OVERFLOW_PATTERNS + 1;
  const auto baseSize = source.size();
  source += "/direct-tail/*$third-party\n"
            "*/direct-end.js|$script\n"
            "|https://site.test/direct-prefix*\n"
            "|https://site.test/direct-exact|\n"
            "*/direct-middle/*$image\n"
            "@@*/direct-middle/allow*$image\n"
            "@@*/direct-middle/force*$image\n"
            "*/direct-middle/force*$image,important\n"
            "|*/direct-flex/*|\n"
            "/direct-separator^\n"
            "|https://site.test/direct-locked^|$script\n"
            "|https://site.test^$ping\n"
            "@@/direct-separator/allow^\n"
            "/direct-separator/force^$important\n"
            "@@/direct-separator/force^\n"
            "/cancel-separator^$script\n"
            "/cancel-separator^$script,badfilter\n";
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(source, dispositions);
  const auto late = std::span<const std::uint8_t>(dispositions).subspan(FIRST - 1);
  const std::array<std::uint8_t, 17> expected{1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 7, 8};
  check(std::ranges::equal(late, expected),
        "Direct indexes extend saturated wildcard banks with established separator semantics");

  expectContext(rules, Decision::BLOCK, FIRST, "https://site.test/direct-tail/p", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/direct-tail/p", Party::FIRST);
  expectContext(rules, Decision::BLOCK, FIRST + 1, "https://site.test/shared/direct-end.js", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/shared/direct-end.js?extra", Party::THIRD);
  expectContext(rules, Decision::BLOCK, FIRST + 2, "https://site.test/direct-prefix-extra", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://other.test/x/https://site.test/direct-prefix-extra",
                Party::THIRD, "other.test");
  expectContext(rules, Decision::BLOCK, FIRST + 3, "https://site.test/direct-exact", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/direct-exact/extra", Party::THIRD);
  expectContext(rules, Decision::BLOCK, FIRST + 4, "https://site.test/sub/direct-middle/a", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/sub/direct-middle/a", Party::THIRD);
  expectContext(rules, Decision::EXCEPTION, FIRST + 5, "https://site.test/sub/direct-middle/allow", Party::THIRD,
                "site.test", Resource::IMAGE);
  expectContext(rules, Decision::BLOCK, FIRST + 7, "https://site.test/sub/direct-middle/force", Party::THIRD,
                "site.test", Resource::IMAGE);
  expectContext(rules, Decision::BLOCK, FIRST + 8, "https://site.test/sub/direct-flex/a", Party::THIRD);

  expectContext(rules, Decision::BLOCK, FIRST + 9, "https://site.test/direct-separator", Party::THIRD);
  expectContext(rules, Decision::BLOCK, FIRST + 9, "https://site.test/direct-separator/path", Party::THIRD);
  expectContext(rules, Decision::BLOCK, FIRST + 9, "https://site.test/direct-separator?q=1", Party::THIRD);
  expectContext(rules, Decision::BLOCK, FIRST + 9, "https://site.test/direct-separatorx/direct-separator/a",
                Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/direct-separator-suffix", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/direct-separator%2F", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/direct-separator.css", Party::THIRD);
  expectContext(rules, Decision::BLOCK, FIRST + 10, "https://site.test/direct-locked", Party::THIRD);
  expectContext(rules, Decision::BLOCK, FIRST + 10, "https://site.test/direct-locked/", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/direct-locked/path", Party::THIRD);
  expectContext(rules, Decision::BLOCK, FIRST + 11, "https://site.test:8443/path", Party::THIRD, "site.test",
                Resource::PING);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.tests/path", Party::THIRD, "site.tests", Resource::PING);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test:8443/path", Party::THIRD);

  expectContext(rules, Decision::EXCEPTION, FIRST + 12, "https://site.test/direct-separator/allow/asset", Party::THIRD);
  expectContext(rules, Decision::BLOCK, FIRST + 13, "https://site.test/direct-separator/force/asset", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/cancel-separator/asset", Party::THIRD);

  source.resize(baseSize);
  constexpr auto LIMIT = dromyuq::MAX_DIRECT_OVERFLOW_PATTERNS;
  for (std::size_t index = 0; index <= LIMIT; ++index) {
    source += "/same-direct-" + std::to_string(index) + "/*\n";
  }
  const auto capped = importFilters(source, dispositions);
  check(dispositions[FIRST + LIMIT - 2] == 1 && dispositions.back() == 5,
        "Direct indexed patterns share an independent count limit");
  expectContext(capped, Decision::BLOCK, FIRST + LIMIT - 1, "https://site.test/same-direct-127/a", Party::THIRD);
  expectContext(capped, Decision::NO_MATCH, 0, "https://site.test/same-direct-128/a", Party::THIRD);

  constexpr auto SEPARATOR_LIMIT = dromyuq::MAX_DIRECT_SEPARATOR_PATTERNS;
  constexpr std::uint32_t FIRST_SEPARATOR = FIRST + LIMIT + 1;
  for (std::size_t index = 0; index <= SEPARATOR_LIMIT; ++index) {
    source += "/same-separator-" + std::to_string(index) + "^\n";
  }
  const auto separatorCapped = importFilters(source, dispositions);
  check(dispositions[FIRST + LIMIT - 1] == 5 && dispositions[FIRST_SEPARATOR + SEPARATOR_LIMIT - 2] == 1 &&
          dispositions.back() == 5,
        "Terminal separators have their own bounded capacity after existing direct patterns");
  expectContext(separatorCapped, Decision::BLOCK, FIRST + LIMIT - 1, "https://site.test/same-direct-127/a",
                Party::THIRD);
  expectContext(separatorCapped, Decision::BLOCK, FIRST_SEPARATOR + SEPARATOR_LIMIT - 1,
                "https://site.test/same-separator-15/a", Party::THIRD);
  expectContext(separatorCapped, Decision::NO_MATCH, 0, "https://site.test/same-separator-16/a", Party::THIRD);

  const auto previousSize = source.size();
  const auto pairStart = static_cast<std::uint32_t>(dispositions.size() + 1);
  source += "/pair-alpha*omega$image\n"
            "@@/pair-alpha*omega$image\n"
            "/pair-alpha*omega$image,important\n"
            "/pair-cancel*omega$image\n"
            "/pair-cancel*omega$image,badfilter\n";
  const auto pairs = importFilters(source, dispositions);
  check(dispositions[pairStart - 1] == 1 && dispositions[pairStart] == 1 && dispositions[pairStart + 1] == 1 &&
          dispositions[pairStart + 2] == 7 && dispositions[pairStart + 3] == 8,
        "Late paired literals preserve priority and cancellation");
  expectContext(pairs, Decision::BLOCK, pairStart + 2, "https://site.test/pair-alpha-middle-omega", Party::THIRD,
                "site.test", Resource::IMAGE);
  expectContext(pairs, Decision::BLOCK, pairStart + 2, "https://site.test/pair-alphaomega", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(pairs, Decision::NO_MATCH, 0, "https://site.test/omega-pair-alpha", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(pairs, Decision::NO_MATCH, 0, "https://site.test/pair-alpha-middle-omega", Party::THIRD);

  source.resize(previousSize);
  source += "/overlap*lap-end\n"
            "/o*whole-right-fragment/*\n";
  constexpr auto PAIR_LIMIT = dromyuq::MAX_DIRECT_PAIR_PATTERNS;
  for (std::size_t index = 0; index < PAIR_LIMIT - 1; ++index) {
    source += "/o*pair-last-" + std::to_string(10 + index) + ".png$image\n";
  }
  const auto boundedPairs = importFilters(source, dispositions);
  const auto lateDispositions = std::span<const std::uint8_t>(dispositions).subspan(pairStart - 1);
  check(lateDispositions.size() == PAIR_LIMIT + 1 &&
          std::ranges::all_of(lateDispositions.first(PAIR_LIMIT),
                              [](auto outcome) {
                                return outcome == 1;
                              }) &&
          lateDispositions.back() == 5,
        "Late paired literals preserve the combined index and exact pattern cap");
  expectContext(boundedPairs, Decision::NO_MATCH, 0, "https://site.test/overlap-end", Party::THIRD);
  expectContext(boundedPairs, Decision::BLOCK, pairStart, "https://site.test/overlaplap-end", Party::THIRD,
                "site.test");
  expectContext(boundedPairs, Decision::BLOCK, pairStart + 1, "https://site.test/O-middle-WHOLE-RIGHT-FRAGMENT/path",
                Party::THIRD, "site.test");
  const auto lastAccepted = "https://site.test/o-pair-last-" + std::to_string(10 + PAIR_LIMIT - 3) + ".png";
  const auto firstRejected = "https://site.test/o-pair-last-" + std::to_string(10 + PAIR_LIMIT - 2) + ".png";
  expectContext(boundedPairs, Decision::BLOCK, pairStart + PAIR_LIMIT - 1, lastAccepted, Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(boundedPairs, Decision::NO_MATCH, 0, firstRejected, Party::THIRD, "site.test", Resource::IMAGE);
}

void disjointWildcardIndexRanges() {
  using dromyuq::Party;
  std::string source;
  for (std::size_t index = 0; index < dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    source += "/b" + std::to_string(index) + "*/a^\n";
  }
  for (std::size_t index = 0; index < dromyuq::MAX_INDEXED_OVERFLOW_PATTERNS; ++index) {
    source += "/extra-" + std::to_string(index) + "*ad^\n";
  }
  constexpr auto POPUP_LINE = dromyuq::MAX_NETWORK_PATTERNS + dromyuq::MAX_INDEXED_OVERFLOW_PATTERNS + 1;
  source += "/pop-reserved-a*tail$popup\n/pop-reserved-b*tail$popup\n";
  for (std::size_t index = 0; index < dromyuq::MAX_LATE_INDEXED_OVERFLOW_PATTERNS; ++index) {
    source += "/ord-" + std::to_string(index) + "*tail$script\n";
  }
  for (std::size_t index = 0; index < dromyuq::MAX_SCHEME_WILDCARD_PATTERNS; ++index) {
    source += "://s" + std::to_string(index) + ".*/tail$inline-script\n";
  }

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(source, dispositions);
  check(std::ranges::all_of(dispositions,
                            [](auto state) {
                              return state == 1;
                            }),
        "The wildcard range fixture fills every earlier allocation");
  for (std::size_t index = 0; index < dromyuq::MAX_SCHEME_WILDCARD_PATTERNS; ++index) {
    const auto url = "https://site.test/pop-reserved-b/path/tail?value=://s" + std::to_string(index) + ".test/tail";
    expectContext(rules, Decision::BLOCK, POPUP_LINE + 1, url, Party::THIRD, "site.test", Resource::POPUP);
  }
  expectContext(rules, Decision::BLOCK, POPUP_LINE, "https://site.test/pop-reserved-a/path/tail", Party::THIRD,
                "site.test", Resource::POPUP);
}

void sourceEntityUnanchoredFragments() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("||asset.slreamplay.co.uk^$frame\n"
                                   "@@player*.html$frame,1p,domain=slreamplay.*\n"
                                   "ext=$script,1p,domain=slreamplay.*\n"
                                   "@@preview*.html$frame,1p,domain=slreamplay.*\n"
                                   "@@preview*.html$subdocument,first-party,from=SLREAMPLAY.*,badfilter\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 7, 8}),
        "Unanchored first-party entity shapes are admitted with exact cancellation");
  const auto match = [&](std::string_view path, Resource resource, Party party = Party::FIRST,
                         std::string_view source = "www.slreamplay.co.uk", std::string_view entity = "www.slreamplay") {
    const auto url = "https://asset.slreamplay.co.uk" + std::string(path);
    return rules.matchRequestWithSiteAndEntity({"https", "asset.slreamplay.co.uk", path, resource}, url, party, source,
                                               entity);
  };
  for (const auto path : {"/player.html", "/player/child.html", "/player-q.htmlx?first=1"}) {
    check(match(path, Resource::SUBDOCUMENT).decision == Decision::EXCEPTION,
          "Unanchored entity frame exception matches empty gaps, slash and suffix continuation");
  }
  for (const auto path : {"/viewer.html", "/player.txt", "/preview-clip.html"}) {
    check(match(path, Resource::SUBDOCUMENT).decision == Decision::BLOCK,
          "Near matches and cancelled frame exceptions do not allow a blocked frame");
  }
  check(match("/player-a.html", Resource::SUBDOCUMENT, Party::THIRD, "other.test", "other").decision ==
            Decision::BLOCK &&
          match("/player-a.html", Resource::SUBDOCUMENT, Party::FIRST, "www.slreamplay.co.uk", "").decision ==
            Decision::BLOCK,
        "First-party entity attribution is required before the frame exception matches");
  for (const auto path : {"/ext=1/media.js", "/script.js?ext=1", "/script.js?next=1"}) {
    check(match(path, Resource::SCRIPT).line == 3, "Unanchored assignment fragment matches the entire escaped URL");
  }
  check(match("/script.js?ext", Resource::SCRIPT).decision == Decision::NO_MATCH &&
          match("/script.js?ext=1", Resource::IMAGE).decision == Decision::NO_MATCH &&
          match("/script.js?ext=1", Resource::SCRIPT, Party::UNKNOWN).decision == Decision::NO_MATCH,
        "Literal source-entity admission requires the separator, resource and known first party");
}

void sourceEntityScriptRegex() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    R"(/\/[0-9a-f]{12}\.js$/$script,1p,domain=camvideos.org|camwhores.*
@@/\/allow\/[0-9a-f]{12}\.js$/$script,first-party,from=camwhores.*
/\/veto\/[0-9a-f]{12}\.js$/$script,1p,domain=sample.*|partner.example|~blocked.sample.co.uk
/\/cancel-[0-9a-f]{12}\.js$/$script,1p,domain=sample.*|partner.example
/\/cancel-[0-9a-f]{12}\.js$/$script,badfilter,first-party,from=PARTNER.example|SAMPLE.*
)",
    dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 7, 8}),
        "Entity script regexes retain exact cancellation and distinguish source scopes");
  const auto match = [](const Ruleset &ruleset, std::string_view path, std::string_view host, std::string_view entity,
                        Party party = Party::FIRST, Resource resource = Resource::SCRIPT) {
    const auto url = "https://" + std::string(host) + std::string(path);
    return ruleset.matchRequestWithSiteAndEntity({"https", host, path, resource}, url, party, host, entity);
  };
  constexpr std::string_view simple = "/0123456789ab.js";
  constexpr std::string_view veto = "/veto/0123456789ab.js";
  check(match(rules, simple, "camvideos.org", "").line == 1 &&
          match(rules, simple, "www.camwhores.co.uk", "www.camwhores").line == 1,
        "Pinned script regex matches a DNS positive or authoritative entity");
  check(match(rules, "/allow/0123456789ab.js", "www.camwhores.co.uk", "www.camwhores").decision == Decision::EXCEPTION,
        "Scoped entity regex exception wins over its blocker");
  check(match(rules, veto, "sub.partner.example", "other").line == 3 &&
          match(rules, veto, "blocked.sample.co.uk", "blocked.sample").decision == Decision::NO_MATCH,
        "Mixed source scope retains a DNS positive and an entity veto");
  check(match(rules, simple, "www.camwhores.co.uk", "").decision == Decision::NO_MATCH &&
          match(rules, simple, "www.camwhores.co.uk", "wrong").decision == Decision::NO_MATCH &&
          match(rules, simple, "camvideos.org", "", Party::THIRD).decision == Decision::NO_MATCH &&
          match(rules, simple, "camvideos.org", "", Party::UNKNOWN).decision == Decision::NO_MATCH &&
          match(rules, simple, "camvideos.org", "", Party::FIRST, Resource::IMAGE).decision == Decision::NO_MATCH &&
          match(rules, "/0123456789ab.js?x=1", "camvideos.org", "").decision == Decision::NO_MATCH &&
          match(rules, "/cancel-0123456789ab.js", "sub.partner.example", "partner").decision == Decision::NO_MATCH,
        "Entity, party, resource, end anchor and cancellation boundaries preserve pass-through");

  std::string full = "/\\/[0-9a-f]{12}\\.js$/$script,1p,domain=sample.*\n";
  for (std::size_t index = 0; index < dromyuq::MAX_REGEX_RULES; ++index) {
    full += "/legacy[0-9]+/$image\n";
  }
  const auto exhausted = importFilters(full, dispositions);
  check(dispositions.front() == 5 && dispositions.back() == 1 &&
          match(exhausted, simple, "sample.co.uk", "sample").decision == Decision::NO_MATCH,
        "New entity expressions do not displace existing regex programs");

  std::string controls = "/old[0-9]+/$script\n";
  for (std::size_t index = 1; index < dromyuq::MAX_REGEX_RULES; ++index) {
    controls += "/legacy[0-9]+/$image\n";
  }
  const auto missingException = importFilters(controls + "@@/old7/$script,1p,domain=sample.*\n", dispositions);
  check(dispositions.front() == 1 && dispositions.back() == 5 &&
          match(missingException, "/old7", "sample.co.uk", "sample").decision == Decision::INDETERMINATE &&
          match(missingException, "/old7", "sample.co.uk", "sample", Party::THIRD).decision == Decision::BLOCK,
        "An omitted entity exception leaves otherwise matching first-party script blocks unresolved");

  const auto cancelledException = importFilters(controls + "@@/old(?=7)/$script,1p,domain=sample.*\n"
                                                           "@@/old(?=7)/$script,first-party,badfilter,from=SAMPLE.*\n",
                                                dispositions);
  check(dispositions[dispositions.size() - 2] == 7 && dispositions.back() == 8 &&
          match(cancelledException, "/old7", "sample.co.uk", "sample").decision == Decision::BLOCK,
        "An exact cancellation disarms an exception before spending regex capacity");

  for (const auto scope : {R"(from=/^sample\.co\.uk$/)", R"(from=sample.*,to=/^sample\.co\.uk$/)",
                           R"(from=/^(?:sample,unused|sample)\.co\.uk$/)"}) {
    const auto uncertain = importFilters(std::string("/overlap/$script\n/marked/$script,1p,from=sample.*\n"
                                                     "@@/overlap/$script,1p,") +
                                           scope + '\n',
                                         dispositions);
    check(match(uncertain, "/overlap", "sample.co.uk", "sample").decision == Decision::INDETERMINATE &&
            match(uncertain, "/marked", "sample.co.uk", "sample").decision == Decision::NO_MATCH,
          "An anchor in an unsupported hostname regex does not hide a protective exception");
  }

  std::string oversized = "@@/old7/$script,1p,domain=sample.*";
  while (oversized.size() <= dromyuq::MAX_ENTITY_SCOPE_BYTES) {
    oversized += "|partner.example";
  }
  const auto limitedException = importFilters("/old7/$script\n" + oversized + '\n', dispositions);
  check(dispositions.front() == 1 && dispositions.back() == 5 &&
          match(limitedException, "/old7", "sample.co.uk", "sample").decision == Decision::INDETERMINATE,
        "An oversized source scope retains protective exception uncertainty within the bounded import");

  for (const auto control : {R"(badfilter,from=/^sample\.co\.uk$/)", R"(from=/^sample\.co\.uk$/,badfilter)",
                             R"(from=/^(?:sample,unused|sample)\.co\.uk$/,badfilter)"}) {
    const auto controlOnly = importFilters(std::string("/old7/$script\n/marked/$script,1p,from=sample.*\n"
                                                       "@@/old7/$script,1p,") +
                                             control + '\n',
                                           dispositions);
    check(match(controlOnly, "/old7", "sample.co.uk", "sample").decision == Decision::BLOCK,
          "An unsupported cancellation is never mistaken for a live exception regardless of option order");
  }
}

void sourceEntityPaths() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("/script.js$script,domain=shop.*\n/prefix/*$image,domain=shop.*|partner.example|~blocked.shop.co.uk\n"
                                   "/api/events$xmlhttprequest,domain=shop.*\n/api/monkey$ping,domain=shop.*\n"
                                   "/cancel.js$script,domain=shop.*\n/cancel.js$script,from=shop.*,badfilter\n"
                                   "/abc/def/$script,domain=shop.*\n/a*b/c$script,domain=shop.*\n"
                                   "/a^b$script,domain=shop.*\n/path|$script,domain=shop.*\n", dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 1, 7, 8, 2, 2, 2, 2}),
        "Entity paths admit literals and one trailing wildcard, preserving controls and exclusions");
  const auto match = [&](std::string_view path, Resource type, std::string_view source, std::string_view entity) {
    return rules.matchRequestWithSiteAndEntity({"https", "assets.test", path, type},
                                               "https://assets.test" + std::string(path), Party::THIRD, source, entity);
  };
  check(match("/script.js", Resource::SCRIPT, "shop.org", "shop").line == 1 &&
          match("/prefix/a", Resource::IMAGE, "shop.org", "shop").line == 2 &&
          match("/api/events", Resource::XMLHTTPREQUEST, "shop.org", "shop").line == 3 &&
          match("/api/monkey", Resource::PING, "shop.org", "shop").line == 4,
        "Entity paths preserve resource matching");
  check(match("/prefix/a", Resource::IMAGE, "blocked.shop.co.uk", "blocked.shop").decision == Decision::NO_MATCH &&
          match("/prefix/a", Resource::IMAGE, "shop.org", "").decision == Decision::NO_MATCH &&
          match("/cancel.js", Resource::SCRIPT, "shop.org", "shop").decision == Decision::NO_MATCH,
        "Veto, unknown entity and badfilter stay effective");
}

void sourceEntityDenyallow() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules =
    importFilters("*$subdocument,denyallow=safe.test,domain=shop.*|partner.example|~blocked.shop.org\n", dispositions);
  check(dispositions == std::vector<std::uint8_t>({1}), "Typed entity catch-all retains a destination veto");
  const auto match = [&](std::string_view host, Resource resource, Party party, std::string_view source,
                         std::string_view entity) {
    const auto url = "https://" + std::string(host) + "/asset";
    return rules.matchRequestWithSiteAndEntity({"https", host, "/asset", resource}, url, party, source, entity);
  };
  check(match("other.test", Resource::SUBDOCUMENT, Party::THIRD, "sub.shop.co.uk", "sub.shop").decision ==
          Decision::BLOCK,
        "A typed catch-all uses its established parent entity source");
  check(match("safe.test", Resource::SUBDOCUMENT, Party::THIRD, "shop.org", "shop").decision == Decision::NO_MATCH &&
          match("sub.safe.test", Resource::SUBDOCUMENT, Party::THIRD, "shop.org", "shop").decision ==
            Decision::NO_MATCH,
        "denyallow vetoes the exact destination and its subdomains");
  check(match("other.test", Resource::SCRIPT, Party::THIRD, "shop.org", "shop").decision == Decision::NO_MATCH &&
          match("other.test", Resource::SUBDOCUMENT, Party::THIRD, "other.org", "other").decision ==
            Decision::NO_MATCH &&
          match("other.test", Resource::SUBDOCUMENT, Party::THIRD, "blocked.shop.org", "blocked.shop").decision ==
            Decision::NO_MATCH,
        "Resource, source entity and ordinary source exclusions remain effective");
  check(match("other.test", Resource::SUBDOCUMENT, Party::THIRD, "partner.example", "").decision == Decision::BLOCK,
        "A mixed ordinary hostname positive does not require entity context");
  const auto thirdParty = importFilters("*$xhr,frame,3p,domain=shop.*,denyallow=safe.test\n", dispositions);
  check(dispositions == std::vector<std::uint8_t>({1}),
        "Catch-all accepts the pinned multi-resource and party aliases");
  const dromyuq::Request xhr{"https", "other.test", "/asset", Resource::XMLHTTPREQUEST};
  check(thirdParty.matchRequestWithSiteAndEntity(xhr, "https://other.test/asset", Party::THIRD, "shop.org", "shop")
              .decision == Decision::BLOCK &&
          thirdParty.matchRequestWithSiteAndEntity(xhr, "https://other.test/asset", Party::FIRST, "shop.org", "shop")
              .decision == Decision::NO_MATCH,
        "Catch-all party restrictions use the existing request relationship");
  const auto cancelled = importFilters("*$frame,denyallow=safe.test,domain=shop.*\n"
                                       "*$subdocument,from=shop.*,denyallow=SAFE.test,badfilter\n",
                                       dispositions);
  check(dispositions == std::vector<std::uint8_t>({7, 8}),
        "Entity catch-all controls preserve source alias and denyallow cancellation identity");
  const auto invalid = importFilters("*$frame,denyallow=safe.test\n"
                                     "*$denyallow=safe.test,domain=shop.*\n"
                                     "*$frame,domain=shop.*\n"
                                     "*$frame,denyallow=~safe.test,domain=shop.*\n"
                                     "*$frame,denyallow=safe.test,domain=shop.*,to=other.test\n"
                                     "/asset$frame,denyallow=safe.test,domain=shop.*\n",
                                     dispositions);
  check(dispositions == std::vector<std::uint8_t>({2, 2, 2, 2, 2, 2}),
        "The private source context does not broaden ordinary imports or unsupported entity forms");
  const auto priority = importFilters("@@*$frame,denyallow=safe.test,domain=shop.*\n"
                                      "*$frame,denyallow=safe.test,domain=shop.*,important\n",
                                      dispositions);
  check(priority
            .matchRequestWithSiteAndEntity({"https", "other.test", "/asset", Resource::SUBDOCUMENT},
                                           "https://other.test/asset", Party::THIRD, "shop.org", "shop")
            .decision == Decision::BLOCK,
        "Important entity catch-all takes precedence over an ordinary exception");
  std::string full;
  for (std::size_t index = 0; index < dromyuq::MAX_ENTITY_SCOPE_LINES; ++index) {
    full += "||old.test^$script,domain=shop.*\n";
  }
  std::vector<std::uint8_t> before;
  const auto old = importFilters(full, before);
  const auto oldLines = before.size();
  full += "*$frame,denyallow=safe.test,domain=shop.*\n";
  const auto additional = importFilters(full, dispositions);
  check(std::equal(before.begin(), before.end(), dispositions.begin()) && dispositions.back() == 1,
        "A full original entity bank retains every admission beside the independent catch-all reserve");
  for (std::size_t index = 0; index < dromyuq::MAX_ENTITY_DENYALLOW_LINES; ++index) {
    full += "*$frame,denyallow=safe.test,domain=shop.*\n";
  }
  const auto overflow = importFilters(full, dispositions);
  check(std::equal(before.begin(), before.end(), dispositions.begin()) &&
          std::ranges::all_of(std::span(dispositions).subspan(oldLines),
                              [](auto item) {
                                return item == 5;
                              }),
        "Overflow withholds only the catch-all family and keeps earlier entity dispositions");
  check(overflow
            .matchRequestWithSiteAndEntity({"https", "old.test", "/asset", Resource::SCRIPT}, "https://old.test/asset",
                                           Party::THIRD, "shop.org", "shop")
            .decision == Decision::BLOCK,
        "The earlier entity bank still matches after the catch-all reserve overflows");
  std::string exceptedOverflow = "||protected.test^$frame,domain=shop.*\n/ordinary$script\n";
  for (std::size_t index = 0; index < dromyuq::MAX_ENTITY_DENYALLOW_LINES; ++index) {
    exceptedOverflow += "*$frame,denyallow=safe.test,domain=shop.*\n";
  }
  exceptedOverflow += "@@*$frame,denyallow=safe.test,domain=shop.*\n";
  const auto protectedRules = importFilters(exceptedOverflow, dispositions);
  check(dispositions[0] == 5 && dispositions[1] == 1 && dispositions.back() == 5,
        "A withheld catch-all exception visibly withholds the earlier entity bank and preserves ordinary rules");
  check(protectedRules
            .matchRequestWithSiteAndEntity({"https", "protected.test", "/asset", Resource::SUBDOCUMENT},
                                           "https://protected.test/asset", Party::THIRD, "shop.org", "shop")
            .decision == Decision::NO_MATCH,
        "An omitted catch-all exception cannot leave a protected earlier entity blocker active");
  check(protectedRules
            .matchRequestWithSiteAndEntity({"https", "other.test", "/ordinary", Resource::SCRIPT},
                                           "https://other.test/ordinary", Party::THIRD, "shop.org", "shop")
            .decision == Decision::BLOCK,
        "Entity exception capacity failure preserves unrelated ordinary filtering");
}

void sourceEntityScopes() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules =
    importFilters("! physical line\n||assets.test^$script,domain=shop.*|partner.example|~blocked.shop.co.uk\n"
                  "@@||assets.test^$script,from=sub.shop.*\n||assets.test^$script,domain=bad.*\n"
                  "||assets.test^$script,from=bad.*,badfilter\n||assets.test^$script,domain=~shop.*\n",
                  dispositions);
  check(dispositions == std::vector<std::uint8_t>({0, 1, 1, 7, 8, 2}),
        "Entity aliases share cancellation and preserve physical line dispositions");
  const dromyuq::Request request{"https", "assets.test", "/track.js", Resource::SCRIPT};
  const auto match = [&](std::string_view host, std::string_view entity) {
    return rules.matchRequestWithSiteAndEntity(request, "https://assets.test/track.js", Party::THIRD, host, entity);
  };
  check(match("shop.org", "shop").decision == Decision::BLOCK && match("shop.org", "shop").line == 2,
        "Public suffix context selects an entity and returns the original physical line");
  check(match("sub.shop.co.uk", "sub.shop").decision == Decision::EXCEPTION,
        "Entity suffixes preserve initiator subdomains and exceptions");
  check(match("blocked.shop.co.uk", "blocked.shop").decision == Decision::NO_MATCH,
        "An ordinary negative hostname vetoes an entity positive");
  check(match("shop.fake.org", "shop.fake").decision == Decision::NO_MATCH &&
          match("xshop.org", "xshop").decision == Decision::NO_MATCH,
        "Entity matching uses label boundaries");
  check(match("shop.org", "shop.org").decision == Decision::NO_MATCH &&
          match("shop.org", "other").decision == Decision::NO_MATCH &&
          match("shop.org", "").decision == Decision::NO_MATCH,
        "Missing, whole-host and unrelated entity contexts cannot enable entity rules");
  check(
    rules.matchRequestWithSite(request, "https://assets.test/track.js", Party::THIRD, "sub.partner.example").decision ==
      Decision::BLOCK,
    "Legacy callers retain the ordinary hostname positive of a mixed scope");
  std::string saturated;
  for (std::size_t index = 0; index < 700; ++index) {
    saturated += "||assets.test^$script,domain=scope" + std::to_string(index) + ".test\n";
  }
  std::vector<std::uint8_t> before;
  const auto ordinary = importFilters(saturated, before);
  saturated += "||assets.test^$script,domain=shop.*\n";
  const auto extra = importFilters(saturated, dispositions);
  check(std::equal(before.begin(), before.end(), dispositions.begin()) && dispositions.back() == 1,
        "Entity reserve preserves all ordinary scope dispositions after saturation");
  check(extra.matchRequestWithSiteAndEntity(request, "https://assets.test/track.js", Party::THIRD, "shop.org", "shop")
            .decision == Decision::BLOCK,
        "Entity reserve remains available after ordinary scopes are exhausted");
  std::string full;
  for (std::size_t index = 0; index < dromyuq::MAX_ENTITY_SCOPE_LINES + 1; ++index) {
    full += "||assets.test^$script,domain=shop.*\n";
  }
  const auto limited = importFilters(full, dispositions);
  check(std::ranges::all_of(dispositions,
                            [](auto item) {
                              return item == 5;
                            }),
        "An overflow withholds the entire entity bank including possible exceptions");
  check(limited.matchRequestWithSiteAndEntity(request, "https://assets.test/track.js", Party::THIRD, "shop.org", "shop")
            .decision == Decision::NO_MATCH,
        "Entity capacity failure leaves no blocker active");
  const auto malformed = importFilters("||assets.test^$script,domain=,from=shop.*\n"
                                       "||assets.test^$script,domain=shop.*,\n"
                                       "||assets.test^$script,,domain=shop.*\n",
                                       dispositions);
  check(dispositions == std::vector<std::uint8_t>({2, 2, 2}),
        "Entity options reject empty sources, repeated aliases, empty options and a trailing comma");
  const auto shortAnchor = importFilters("||assets.x$domain=shop.*\n||x$domain=shop.*\n"
                                         "||127.0.0.1/dns-query$xmlhttprequest,domain=shop.*\n", dispositions);
  check(dispositions == std::vector<std::uint8_t>({2, 2, 1}),
        "Bare short-label anchors remain unsupported while explicit IPv4 paths retain their semantics");
  const auto bare = importFilters("||assets.test$domain=shop.*\n", dispositions);
  const auto bareMatch = [&](std::string_view host, std::string_view url) {
    return bare.matchRequestWithSiteAndEntity({"https", host, "/file.js", Resource::SCRIPT}, url, Party::THIRD,
                                              "shop.org", "shop");
  };
  check(bareMatch("assets.test", "https://assets.test/file.js").decision == Decision::BLOCK &&
          bareMatch("sub.assets.test", "https://sub.assets.test/file.js").decision == Decision::BLOCK &&
          bareMatch("assets.test.invalid", "https://assets.test.invalid/file.js").decision == Decision::NO_MATCH,
        "A source-only domain anchor preserves its exact destination hostname boundary");
  const auto cancelled = importFilters("||assets.test$domain=shop.*\n"
                                       "||assets.test^$from=shop.*,badfilter\n",
                                       dispositions);
  check(
    dispositions == std::vector<std::uint8_t>({7, 8}) &&
      cancelled.matchRequestWithSiteAndEntity(request, "https://assets.test/track.js", Party::THIRD, "shop.org", "shop")
          .decision == Decision::NO_MATCH,
    "Source-only anchors preserve domain/from cancellation across equivalent hostname spellings");
  const auto websocket = importFilters("||assets.test^$websocket,domain=shop.*\n", dispositions);
  check(dispositions == std::vector<std::uint8_t>({1}) &&
          websocket
              .matchRequestWithSiteAndEntity({"wss", "assets.test", "/socket", Resource::WEBSOCKET},
                                             "wss://assets.test/socket", Party::THIRD, "shop.org", "shop")
              .decision == Decision::BLOCK,
        "An admitted entity-scoped websocket uses the same validated request path");
}

void dddataPopupRules() {
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("|dddata:text$popup\n@@|dddata:text$popup\n"
                                   "|dddata:text$popup,important\n|dddata:text$popup,badfilter\n"
                                   "|dddata:other$popup\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({7, 1, 1, 8, 2}),
        "Exact dddata prefix has independent cancellation and priority");
  check(rules.matchOpaquePopup("DDDAtA:TEXT payload", "owner.test").decision == Decision::BLOCK,
        "Popup scheme and prefix matching ignore ASCII case");
  check(rules.matchOpaquePopup("dddata:other", "owner.test").decision == Decision::NO_MATCH,
        "Other dddata prefixes remain unsupported");
  check(rules.matchOpaquePopup("unknown:text", "owner.test").decision == Decision::NO_MATCH,
        "Other opaque schemes remain unsupported");
  const auto scoped = importFilters("|dddata:text$popup,first-party,important\n|dddata:text$popup,third-party\n"
                                    "@@|dddata:text$popup,third-party\n|dddata:text$popup,match-case\n",
                                    dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 2}), "dddata accepts party scope and folds ASCII case");
  check(scoped.matchOpaquePopup("dddata:text/plain,x", "owner.test").decision == Decision::EXCEPTION,
        "A hostless popup is third-party to the opener and honors a third-party exception");
}

void opaquePopupRules() {
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("|about:blank$popup,domain=owner.test\n"
                                   "|blob:$popup,domain=owner.test\n"
                                   "@@$popup,domain=except.test\n"
                                   "|blob:$popup,domain=blocked.test,to=~bad.test\n"
                                   "|blob:$popup,domain=strict.test,strict3p\n"
                                   "@@|about:blank$popup,domain=owner.test\n"
                                   "@@|about:blank$popup,domain=owner.test,badfilter\n"
                                   "|javascript:*setTimeout$popup\n"
                                   "@@|javascript:*setTimeout$popup,domain=script-allowed.test\n"
                                   "|data:text$popup,domain=~clker.test\n"
                                   "@@|data:text^$popup,domain=allowed.test\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 1, 1, 7, 8, 1, 1, 1, 1}),
        "Opaque popup rules compile with scoped cancellation");
  check(rules.matchOpaquePopup("about:blank", "owner.test").decision == Decision::BLOCK,
        "About blank matches its scoped blocking rule");
  check(rules.matchOpaquePopup("blob:https://site.test/id", "owner.test").decision == Decision::BLOCK,
        "Blob popup matches its scoped blocking rule");
  check(rules.matchOpaquePopup("about:blank", "except.test").decision == Decision::EXCEPTION,
        "A source-scoped empty popup exception matches an opaque popup");
  for (const auto source : {"blocked.test", "strict.test", "", "bad host"}) {
    check(rules.matchOpaquePopup("blob:https://site.test/id", source).decision == Decision::NO_MATCH,
          "Unknown destination and invalid sources exclude constrained rules");
  }
  for (const auto url : {"about:config", "about:blank?x", "blob:", "blob:bad url"}) {
    check(rules.matchOpaquePopup(url, "owner.test").decision == Decision::NO_MATCH,
          "Unsupported or malformed popup URLs do not match");
  }
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/", dromyuq::Party::THIRD, "owner.test", "site.test",
             Resource::POPUP);

  std::string saturated = "@@$popup,domain=example.test\n";
  for (std::size_t index = 1; index < dromyuq::MAX_SOURCE_SCOPES; ++index) {
    saturated += "/existing" + std::to_string(index) + "$script,domain=source" + std::to_string(index) + ".test\n";
  }
  saturated += "|about:$popup,domain=owner.example.test\n";
  saturated += "|blob:$popup,domain=owner.test|~blocked.owner.test\n";
  saturated += "|about:$popup,domain=cancel.test\n|about:$popup,domain=cancel.test,badfilter\n";
  saturated += "|data:text$popup,domain=~clker.test\n";
  saturated += "@@|data:text^$popup,domain=allowed.test\n";
  const auto full = importFilters(saturated, dispositions);
  const auto first = dromyuq::MAX_SOURCE_SCOPES + 1;
  check(dispositions[dromyuq::MAX_SOURCE_SCOPES - 1] == 1 && dispositions[first - 1] == 1 && dispositions[first] == 1 &&
          dispositions[first + 1] == 7 && dispositions[first + 2] == 8 && dispositions[first + 3] == 1 &&
          dispositions[first + 4] == 1,
        "Opaque scheme fallback preserves existing groups and cancellation");
  check(full.matchOpaquePopup("about:blank", "owner.example.test").decision == Decision::EXCEPTION,
        "An existing broad source exception overrides the reserved prefix");
  check(rules.matchOpaquePopup("javascript:void(setTimeout(f, 1))", "origin.test").decision == Decision::BLOCK &&
          rules.matchOpaquePopup("javascript:void(setTimeout(f, 1))", "script-allowed.test").decision ==
            Decision::EXCEPTION,
        "JavaScript popup anchors preserve scoped exceptions");
  check(full.matchOpaquePopup("data:text/html,Example", "origin.test").decision == Decision::BLOCK &&
          full.matchOpaquePopup("data:text/html,Example", "clker.test").decision == Decision::NO_MATCH &&
          full.matchOpaquePopup("data:text/html,Example", "allowed.test").decision == Decision::EXCEPTION &&
          full.matchOpaquePopup("data:textual,Example", "allowed.test").decision == Decision::BLOCK,
        "Data popup anchors preserve excluded sources and separator exceptions");
  const auto matched = full.matchOpaquePopup("blob:https://site.test/id", "owner.test");
  check(matched.decision == Decision::BLOCK && matched.line == first + 1,
        "Reserved blob prefix matches its source and retains its physical line");
  check(full.matchOpaquePopup("blob:https://site.test/id", "blocked.owner.test").decision == Decision::NO_MATCH &&
          full.matchOpaquePopup("blob:https://site.test/id", "other.test").decision == Decision::NO_MATCH &&
          full.matchOpaquePopup("about:blank", "cancel.test").decision == Decision::NO_MATCH,
        "Reserved rules preserve exclusions, unrelated sources and badfilter");

  std::string capped = saturated;
  for (std::size_t index = 0; index < dromyuq::MAX_OPAQUE_POPUP_RULES; ++index) {
    capped += "|blob:$popup,domain=reserve" + std::to_string(index) + ".test\n";
  }
  importFilters(capped, dispositions);
  check(dispositions[dispositions.size() - 3] == 1 && dispositions[dispositions.size() - 2] == 5 &&
          dispositions.back() == 5,
        "Opaque source fallback has a finite rule limit");

  std::string membershipBound = saturated;
  for (std::size_t group = 0; group < 4; ++group) {
    membershipBound += "|blob:$popup,domain=";
    for (std::size_t index = 0; index < dromyuq::MAX_EXTENDED_SOURCE_DOMAINS; ++index) {
      membershipBound +=
        (index ? "|" : "") + std::string("g") + std::to_string(group) + "n" + std::to_string(index) + ".test";
    }
    membershipBound += '\n';
  }
  importFilters(membershipBound, dispositions);
  check(dispositions[dispositions.size() - 2] == 1 && dispositions.back() == 5,
        "Opaque source fallback caps aggregate normalized memberships");
}

void popupIndexedOverflow() {
  using dromyuq::Party;
  std::string source;
  for (std::size_t index = 0; index < dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    source += "/b" + std::to_string(index) + "*/a^\n";
  }
  for (std::size_t index = 0; index < dromyuq::MAX_INDEXED_OVERFLOW_PATTERNS; ++index) {
    source += "/extra-" + std::to_string(index) + "*ad^\n";
  }
  const auto fullIndex = source;
  source += "/popup-overflow0*tail$popup\n";
  for (std::size_t index = 1; index <= dromyuq::MAX_POPUP_INDEXED_OVERFLOW_PATTERNS; ++index) {
    source += "/popup-overflow" + std::to_string(index) + "*tail$popup\n";
  }
  source += "@@/popup-overflow0*tail$popup\n";
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(source, dispositions);
  const auto popupLine = dromyuq::MAX_NETWORK_PATTERNS + dromyuq::MAX_INDEXED_OVERFLOW_PATTERNS + 1;
  check(dispositions[popupLine - 1] == 1 && dispositions[dromyuq::MAX_NETWORK_PATTERNS] == 1 &&
          dispositions[dispositions.size() - 2] == 5 && dispositions.back() == 5,
        "Popup overflow uses its reserved count after ordinary indexed admissions");
  expectContext(rules, Decision::BLOCK, popupLine, "https://site.test/popup-overflow0/other/tail", Party::THIRD,
                "site.test", Resource::POPUP);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/popup-overflow0/other/tail", Party::THIRD, "site.test",
                Resource::SCRIPT);

  const auto special = importFilters(fullIndex + "/tr?id=*&tk=$popup\n"
                                                 "/cancelid=*suffix$popup\n"
                                                 "/cancelid=*suffix$popup,badfilter\n"
                                                 "@@/important=*suffix$popup\n"
                                                 "/important=*suffix$popup,important\n",
                                     dispositions);
  const auto firstSpecial = dromyuq::MAX_NETWORK_PATTERNS + dromyuq::MAX_INDEXED_OVERFLOW_PATTERNS + 1;
  check(dispositions[firstSpecial - 1] == 1 && dispositions[firstSpecial] == 7 && dispositions[firstSpecial + 1] == 8 &&
          dispositions[firstSpecial + 2] == 1 && dispositions[firstSpecial + 3] == 1,
        "Six-byte popup literals preserve cancellation and important exception precedence");
  expectContext(special, Decision::BLOCK, firstSpecial, "https://site.test/tr?id=123&tk=", Party::THIRD, "site.test",
                Resource::POPUP);
  expectContext(special, Decision::NO_MATCH, 0, "https://site.test/cancelid=123suffix", Party::THIRD, "site.test",
                Resource::POPUP);
  expectContext(special, Decision::BLOCK, firstSpecial + 4, "https://site.test/important=123suffix", Party::THIRD,
                "site.test", Resource::POPUP);
}

void lateLiteralForms() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("=aWQ9R1RNL*apiKey=$script,~third-party\n"
                                   "=aWQ9R1RNL*page=$script,~third-party\n"
                                   "^endpoint=track^$image\nimg.promio-connect.com$image\n"
                                   "omni.soundestlink.com$image\n", dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 1, 1}), "Five bounded literal forms import");
  expectContext(rules, Decision::BLOCK, 1, "https://site.test/a?token=awq9r1rnl&apikey=demo", Party::FIRST);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/a?token=awq9r1rnl&apikey=demo", Party::THIRD);
  expectContext(rules, Decision::BLOCK, 3, "https://site.test/a?endpoint=track&x=1", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/a?myendpoint=track&x=1", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/a?endpoint=tracker", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(rules, Decision::BLOCK, 4, "https://sub.img.promio-connect.com/a", Party::THIRD,
                "sub.img.promio-connect.com", Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/img.promio-connect.com", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(rules, Decision::NO_MATCH, 0, "https://img.promio-connect.com.evil/a", Party::THIRD,
                "img.promio-connect.com.evil", Resource::IMAGE);
  const auto cancelled = importFilters("^endpoint=track^$image\n^endpoint=track^$image,badfilter\n", dispositions);
  check(dispositions == std::vector<std::uint8_t>({7, 8}), "Late literal badfilter identity remains exact");
  expectContext(cancelled, Decision::NO_MATCH, 0, "https://site.test/?endpoint=track", Party::THIRD, "site.test",
                Resource::IMAGE);
  const auto anchoredCancelled = importFilters("||img.promio-connect.com^$image\n"
                                                "img.promio-connect.com$image,badfilter\n", dispositions);
  check(dispositions == std::vector<std::uint8_t>({7, 8}), "Bare badfilter cancels equivalent anchored hostname");
  expectContext(anchoredCancelled, Decision::NO_MATCH, 0, "https://img.promio-connect.com/a", Party::THIRD,
                "img.promio-connect.com", Resource::IMAGE);
  const auto bareCancelled = importFilters("img.promio-connect.com$image\n"
                                            "||img.promio-connect.com^$image,badfilter\n", dispositions);
  check(dispositions == std::vector<std::uint8_t>({7, 8}), "Anchored badfilter cancels equivalent bare hostname");
  expectContext(bareCancelled, Decision::NO_MATCH, 0, "https://img.promio-connect.com/a", Party::THIRD,
                "img.promio-connect.com", Resource::IMAGE);
  const auto priority = importFilters("^endpoint=track^$image\n@@^endpoint=track^$image\n"
                                     "^endpoint=track^$image,important\n", dispositions);
  expectContext(priority, Decision::BLOCK, 3, "https://site.test/?endpoint=track", Party::THIRD, "site.test",
                Resource::IMAGE);
  std::string source;
  for (std::size_t index = 0; index <= dromyuq::MAX_LATE_LITERAL_RULES; ++index)
    source += "^endpoint" + std::to_string(index) + "=track^$image\n";
  importFilters(source, dispositions);
  check(dispositions[dromyuq::MAX_LATE_LITERAL_RULES - 1] == 1 && dispositions.back() == 5,
        "Late literal forms have their own bounded reserve");
  source.clear();
  const auto fullFragment = "/" + std::string(dromyuq::MAX_FRAGMENT_BYTES - 1, 'a');
  constexpr auto FRAGMENTS = dromyuq::MAX_FRAGMENT_INDEX_BYTES / dromyuq::MAX_FRAGMENT_BYTES;
  for (std::size_t index = 0; index <= FRAGMENTS; ++index) source += fullFragment + '\n';
  source += "=aWQ9R1RNL*apiKey=$script,~third-party\n^endpoint=track^$image\nimg.promio-connect.com$image\n";
  const auto afterFullFragments = importFilters(source, dispositions);
  check(dispositions[FRAGMENTS - 1] == 1 && dispositions[FRAGMENTS] == 5 && dispositions[FRAGMENTS + 1] == 1 &&
          dispositions[FRAGMENTS + 2] == 1 && dispositions[FRAGMENTS + 3] == 1,
        "Late literal reserve remains independent of the saturated fragment byte budget");
  expectContext(afterFullFragments, Decision::BLOCK, FRAGMENTS + 2,
                "https://site.test/?t=aWQ9R1RNL&apiKey=demo", Party::FIRST);
  expectContext(afterFullFragments, Decision::BLOCK, FRAGMENTS + 3, "https://site.test/?endpoint=track", Party::THIRD,
                "site.test", Resource::IMAGE);
}

void dotSeparatorFilters() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(".1.1.1.l80.js^$third-party\n.n.2.1.js^$third-party\n"
                                   ".n.2.1.l50.js^$third-party\n.n.2.1.l60.js^$third-party\n"
                                   ".cancel.js^$script\n.cancel.js^$script,badfilter\n"
                                   ".bad*name^\n.bad^name^\n|.badname^\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 1, 7, 8, 2, 2, 2}),
        "Only bounded unanchored dot separator literals are admitted");
  expectContext(rules, Decision::BLOCK, 1, "https://site.test/a.1.1.1.L80.JS?x=1", Party::THIRD);
  expectContext(rules, Decision::BLOCK, 2, "https://site.test/a.n.2.1.js", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/a.n.2.1.jsx", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/a.n.2.1.js-extra", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/a.n.2.1.js", Party::FIRST);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/a.n.2.1.js", Party::UNKNOWN);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/a.cancel.js?x=1", Party::THIRD);
}

void slashSuffixFilters() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("/fdn/bootstrap/|$script\n@@/allow/bootstrap/|$script\n"
                                   "/cancel/bootstrap/|$script\n/cancel/bootstrap/|$script,badfilter\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 7, 8}), "Slash suffix preserves exceptions and cancellation");
  expectContext(rules, Decision::BLOCK, 1, "https://site.test/fdn/BOOTSTRAP/", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/fdn/bootstrap/?x=1", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/fdn/bootstrap/x", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/fdn/bootstrap/", Party::THIRD, "site.test",
                Resource::IMAGE);
  expectContext(rules, Decision::EXCEPTION, 2, "https://site.test/allow/bootstrap/", Party::THIRD);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/cancel/bootstrap/", Party::THIRD);

  std::string source;
  for (std::size_t index = 0; index + 2 < dromyuq::MAX_BADFILTER_IDENTITIES; ++index)
    source += "/earlier-" + std::to_string(index) + "$script,badfilter\n";
  source += "/late/suffix/|$script,badfilter\n/old-rule$script,badfilter\n"
            "/method-old$script,method=get,badfilter\n/old-rule$script\n/late/suffix/|$script\n";
  const auto saturated = importFilters(source, dispositions);
  const auto first = dromyuq::MAX_BADFILTER_IDENTITIES - 2;
  check(dispositions[first] == 5 && dispositions[first + 1] == 8 && dispositions[first + 2] == 8 &&
          dispositions[first + 3] == 7 && dispositions[first + 4] == 5,
        "Slash suffix controls cannot displace ordinary or method cancellations");
  expectContext(saturated, Decision::NO_MATCH, 0, "https://site.test/old-rule", Party::THIRD);
  expectContext(saturated, Decision::NO_MATCH, 0, "https://site.test/late/suffix/", Party::THIRD);
}

void pingWildcardFilters() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules =
    importFilters("*$ping,third-party\n@@*$beacon,third-party\n*$ping,third-party,important\n", dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1}), "Ping wildcards retain exception and important priority");
  expectContext(rules, Decision::BLOCK, 3, "https://site.test/a", Party::THIRD, "site.test", Resource::PING);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/a", Party::FIRST, "site.test", Resource::PING);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/a", Party::UNKNOWN, "site.test", Resource::PING);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/a", Party::THIRD, "site.test",
                Resource::XMLHTTPREQUEST);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/a", Party::THIRD, "site.test", Resource::POPUP);
  const auto cancelled = importFilters("*$ping,third-party\n*$beacon,third-party,badfilter\n", dispositions);
  check(dispositions == std::vector<std::uint8_t>({7, 8}), "Ping and beacon wildcard identities cancel");
  expectContext(cancelled, Decision::NO_MATCH, 0, "https://site.test/a", Party::THIRD, "site.test", Resource::PING);

  std::string source;
  for (std::size_t index = 0; index <= dromyuq::MAX_PING_WILDCARDS; ++index)
    source += "*$ping,third-party\n";
  source += "*\n||site.test^$ping\n";
  const auto full = importFilters(source, dispositions);
  check(dispositions.front() == 1 && dispositions[dromyuq::MAX_PING_WILDCARDS - 1] == 1 &&
          dispositions[dromyuq::MAX_PING_WILDCARDS] == 5 && dispositions[dromyuq::MAX_PING_WILDCARDS + 1] == 2 &&
          dispositions.back() == 1,
        "Unscoped ping wildcards keep a separate admission limit");
  expectContext(full, Decision::BLOCK, 1, "https://other.test/a", Party::THIRD, "other.test", Resource::PING);
  expectContext(full, Decision::NO_MATCH, 0, "https://other.test/a", Party::THIRD, "other.test", Resource::SCRIPT);

  source.clear();
  for (std::size_t index = 0; index < dromyuq::MAX_NETWORK_PATTERNS; ++index)
    source += "*$ping,strict1p\n";
  source += "/a*$ping\n";
  const auto ordinary = importFilters(source, dispositions);
  check(dispositions.front() == 2 && dispositions[dromyuq::MAX_NETWORK_PATTERNS - 1] == 2 && dispositions.back() == 1,
        "An unsupported strict-only star cannot consume the existing ping automaton budget");
  expectContext(ordinary, Decision::BLOCK, dispositions.size(), "https://site.test/a", Party::FIRST, "site.test",
                Resource::PING);

  source.clear();
  for (std::size_t index = 1; index < dromyuq::MAX_BADFILTER_IDENTITIES; ++index)
    source += "||cancel" + std::to_string(index) + ".test^$badfilter\n";
  source += "*$ping,badfilter\n/a*$ping,badfilter\n/a*$ping\n*$ping\n";
  const auto controls = importFilters(source, dispositions);
  constexpr auto LIMIT = dromyuq::MAX_BADFILTER_IDENTITIES;
  check(dispositions[LIMIT - 1] == 5 && dispositions[LIMIT] == 8 && dispositions[LIMIT + 1] == 7 &&
          dispositions.back() == 5,
        "An unscoped ping control uses only spare cancellation capacity and disables its reserve if rejected");
  expectContext(controls, Decision::NO_MATCH, 0, "https://site.test/a", Party::THIRD, "site.test", Resource::PING);

  source.clear();
  for (std::size_t index = 2; index < LIMIT; ++index)
    source += "||cancel" + std::to_string(index) + ".test^$badfilter\n";
  source += "*$ping,badfilter\n/method-late$script,method=get,badfilter\n"
            "/slash/late/|$script,badfilter\n/slash/late/|$script\n*$ping\n";
  const auto lateControls = importFilters(source, dispositions);
  check(dispositions[LIMIT - 2] == 5 && dispositions[LIMIT - 1] == 8 && dispositions[LIMIT] == 8 &&
          dispositions[LIMIT + 1] == 7 && dispositions.back() == 5,
        "An unscoped ping control cannot displace method or slash suffix cancellations");
  expectContext(lateControls, Decision::NO_MATCH, 0, "https://site.test/slash/late/", Party::THIRD);

  source.clear();
  for (std::size_t index = 1; index < LIMIT; ++index)
    source += "||cancel" + std::to_string(index) + ".test^$badfilter\n";
  source += ".late.js^$script,badfilter\n*$ping,badfilter\n*$ping\n.late.js^$script\n";
  const auto dotControls = importFilters(source, dispositions);
  check(dispositions[LIMIT - 1] == 5 && dispositions[LIMIT] == 8 && dispositions[LIMIT + 1] == 7 &&
          dispositions[LIMIT + 2] == 5,
        "A dot separator control cannot displace an existing ping wildcard cancellation");
  expectContext(dotControls, Decision::NO_MATCH, 0, "https://site.test/a", Party::THIRD, "site.test", Resource::PING);
}

void pingFilters() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("/send$ping\n"
                                   "@@/send/allowed$beacon,from=owner.test\n"
                                   "/negative$~beacon\n"
                                   "/cancel$beacon\n"
                                   "/cancel$ping,badfilter\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 7, 8}),
        "Ping and beacon share a resource and badfilter atom");
  expectContext(rules, Decision::BLOCK, 1, "https://site.test/send", Party::THIRD, "site.test", Resource::PING);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/send", Party::THIRD, "site.test",
                Resource::XMLHTTPREQUEST);
  expectSite(rules, Decision::EXCEPTION, 2, "https://site.test/send/allowed", Party::THIRD, "owner.test", "site.test",
             Resource::PING);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/negative", Party::THIRD, "site.test", Resource::PING);
  expectContext(rules, Decision::BLOCK, 3, "https://site.test/negative", Party::THIRD, "site.test",
                Resource::XMLHTTPREQUEST);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/cancel", Party::THIRD, "site.test", Resource::PING);

  std::string source;
  for (std::size_t index = 0; index < dromyuq::MAX_BADFILTER_IDENTITIES; ++index) {
    source += "/ping-control-" + std::to_string(index) + "$ping,badfilter\n";
  }
  source += "/object-control$object\n/object-control$object,badfilter\n";
  const auto saturated = importFilters(source, dispositions);
  check(dispositions[dispositions.size() - 3] == 5 && dispositions[dispositions.size() - 2] == 7 &&
          dispositions.back() == 8,
        "Ping directives leave existing object cancellations available");
  expectContext(saturated, Decision::NO_MATCH, 0, "https://site.test/object-control", Party::THIRD, "site.test",
                Resource::OBJECT);
}

void inlineScriptScopePriority() {
  std::string source;
  for (std::size_t index = 0; index + 1 < dromyuq::MAX_SOURCE_SCOPES; ++index) {
    source += "/filler" + std::to_string(index) + "$script,domain=source" + std::to_string(index) + ".test\n";
  }
  source += "||ad*.example.test^$script,domain=old.test\n";
  source += "/inline!path$inline-script,domain=new.test\n";

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(source, dispositions);
  check(dispositions.size() == dromyuq::MAX_SOURCE_SCOPES + 1 &&
          dispositions[dromyuq::MAX_SOURCE_SCOPES - 1] == 1 && dispositions.back() == 5,
        "An inline-script pattern cannot displace an existing hostname scope");
  check(rules.inlinePolicyTypes() == 0, "A rejected inline-script rule does not enable response processing");
}

void allResourceFilters() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("||target.test/all^$all\n"
                                   "|https://target.test/excluded?$all,~script,~inline-font\n"
                                   "||target.test/typed^$all\n"
                                   "||target.test/typed^$script,badfilter\n"
                                   "||target.test/typed^$popup,badfilter\n"
                                   "||target.test/common^$all\n"
                                   "||target.test/common^$badfilter\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 8, 8, 1, 8}),
        "All-resource rules retain separate ordinary and explicit cancellation atoms");
  for (const auto resource : dromyuq::SUPPORTED_RESOURCES) {
    // uBO's $all includes popup, document and inline contexts, but not popunder or hiding.
    const bool outsideAll = resource == Resource::GENERICHIDE || resource == Resource::SPECIFICHIDE ||
                            resource == Resource::POPUNDER;
    const auto decision = outsideAll ? Decision::NO_MATCH : Decision::BLOCK;
    expectContext(rules, decision, outsideAll ? 0 : 1, "https://target.test/all?q", Party::FIRST, "target.test",
                  resource);
  }
  expectContext(rules, Decision::NO_MATCH, 0, "https://target.test/excluded?q", Party::FIRST, "target.test",
                Resource::SCRIPT);
  expectContext(rules, Decision::NO_MATCH, 0, "https://target.test/excluded?q", Party::FIRST, "target.test",
                Resource::INLINE_FONT);
  expectContext(rules, Decision::BLOCK, 2, "https://target.test/excluded?q", Party::FIRST, "target.test",
                Resource::DOCUMENT);
  expectContext(rules, Decision::BLOCK, 3, "https://target.test/typed?q", Party::FIRST, "target.test", Resource::SCRIPT);
  expectContext(rules, Decision::NO_MATCH, 0, "https://target.test/typed?q", Party::FIRST, "target.test",
                Resource::POPUP);
  expectContext(rules, Decision::NO_MATCH, 0, "https://target.test/common?q", Party::FIRST, "target.test",
                Resource::SCRIPT);
  expectContext(rules, Decision::BLOCK, 6, "https://target.test/common?q", Party::FIRST, "target.test", Resource::POPUP);
}

void leadingWildcardLiterals() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("||*ontent.steamplay.*^$all\n"
                                   "||*cancel.wildcard.*^$all\n"
                                   "||*CANCEL.WILDCARD.*^$all,badfilter\n"
                                   "||*except.wildcard.*^$all\n"
                                   "@@||*except.wildcard.*^$script\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 7, 8, 1, 1}),
        "Leading wildcard literals keep typed exceptions and badfilter identities");
  for (const auto resource : dromyuq::SUPPORTED_RESOURCES) {
    const bool outsideAll = resource == Resource::GENERICHIDE || resource == Resource::SPECIFICHIDE ||
                            resource == Resource::POPUNDER;
    expectContext(rules, outsideAll ? Decision::NO_MATCH : Decision::BLOCK, outsideAll ? 0 : 1,
                  "https://content.steamplay.example/x", Party::THIRD, "content.steamplay.example", resource);
  }
  expectContext(rules, Decision::BLOCK, 1, "https://other.test/content.steamplay.example/x", Party::THIRD,
                "other.test");
  expectContext(rules, Decision::BLOCK, 1, "https://other.test/?target=ontent.steamplay.example", Party::THIRD,
                "other.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://content.steamplay-example.test/x", Party::THIRD,
                "content.steamplay-example.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://cancel.wildcard.test/x", Party::THIRD, "cancel.wildcard.test");
  expectContext(rules, Decision::EXCEPTION, 5, "https://except.wildcard.test/x", Party::THIRD, "except.wildcard.test");
  expectContext(rules, Decision::BLOCK, 4, "https://except.wildcard.test/x", Party::THIRD, "except.wildcard.test",
                Resource::DOCUMENT);
}

void otherFilters() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("/mixed$other,subdocument,third-party\n"
                                   "/other-only$other\n"
                                   "@@/other-only?pass$other\n"
                                   "/except-other$~other\n"
                                   "||ordinary.test^\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>(5, 1),
        "Other resource rules compile with unions, exceptions and exclusions");

  for (const auto type : {Resource::OTHER, Resource::SUBDOCUMENT}) {
    expectContext(rules, Decision::BLOCK, 1, "https://target.test/mixed", Party::THIRD, "target.test", type);
    expectContext(rules, Decision::NO_MATCH, 0, "https://target.test/mixed", Party::FIRST, "target.test", type);
  }
  expectContext(rules, Decision::NO_MATCH, 0, "https://target.test/mixed", Party::THIRD, "target.test",
                Resource::SCRIPT);
  expectContext(rules, Decision::BLOCK, 2, "https://target.test/other-only", Party::FIRST, "target.test",
                Resource::OTHER);
  expectContext(rules, Decision::EXCEPTION, 3, "https://target.test/other-only?pass", Party::FIRST, "target.test",
                Resource::OTHER);
  expectContext(rules, Decision::NO_MATCH, 0, "https://target.test/except-other", Party::FIRST, "target.test",
                Resource::OTHER);
  expectContext(rules, Decision::BLOCK, 4, "https://target.test/except-other", Party::FIRST, "target.test",
                Resource::SCRIPT);
  expectContext(rules, Decision::BLOCK, 5, "https://ordinary.test/resource", Party::FIRST, "ordinary.test",
                Resource::OTHER);
}

void websocketFilters() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters("$websocket,domain=owner.test\n"
                                   "|ws://asset.test/socket$websocket\n"
                                   "@@|wss://asset.test/allowed$websocket\n"
                                   "/negative$~websocket\n",
                                   dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 1}), "WebSocket URLs and scoped empty patterns compile");

  const auto socket = [&](std::string_view scheme, std::string_view path, std::string_view owner) {
    const auto url = std::string(scheme) + "://asset.test" + std::string(path);
    return rules.matchRequestWithSite({scheme, "asset.test", path, Resource::WEBSOCKET}, url, Party::THIRD, owner);
  };
  check(socket("wss", "/socket", "owner.test").line == 1, "The empty pattern covers the scoped WebSocket");
  check(socket("ws", "/socket", "other.test").line == 2, "An anchored ws rule uses the logical URL");
  check(socket("wss", "/socket", "other.test").decision == Decision::NO_MATCH, "ws and wss remain distinct");
  check(socket("wss", "/allowed", "owner.test").decision == Decision::EXCEPTION, "A wss exception wins");
  check(socket("http", "/socket", "owner.test").decision == Decision::NO_MATCH,
        "The socket resource requires ws or wss");
  expectSite(rules, Decision::NO_MATCH, 0, "https://asset.test/socket", Party::THIRD, "owner.test", "asset.test",
             Resource::XMLHTTPREQUEST);
  expectSite(rules, Decision::BLOCK, 4, "https://asset.test/negative", Party::THIRD, "owner.test", "asset.test",
             Resource::XMLHTTPREQUEST);

  std::string saturated;
  for (std::size_t index = 0; index < dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    saturated += "/open" + std::to_string(index) + "*guard^\n";
  }
  const auto genericOnly = saturated;
  saturated += "$websocket,domain=owner.test\n";
  saturated += "@@$websocket,domain=except.test\n";
  saturated += "$websocket,domain=cancel.test\n$websocket,domain=cancel.test,badfilter\n";
  const auto bounded = importFilters(saturated, dispositions);
  const auto first = dromyuq::MAX_NETWORK_PATTERNS + 1;
  check(dispositions[first - 1] == 1 && dispositions[first] == 1 && dispositions[first + 1] == 7,
        "Scoped WebSocket wildcard admission and cancellation survive a full generic index");
  expectSite(bounded, Decision::BLOCK, first, "https://asset.test/socket", Party::THIRD, "owner.test", "asset.test",
             Resource::WEBSOCKET);
  expectSite(bounded, Decision::EXCEPTION, first + 1, "https://asset.test/socket", Party::THIRD, "except.test",
             "asset.test", Resource::WEBSOCKET);
  expectSite(bounded, Decision::NO_MATCH, 0, "https://asset.test/socket", Party::THIRD, "cancel.test", "asset.test",
             Resource::WEBSOCKET);
  expectSite(bounded, Decision::NO_MATCH, 0, "https://asset.test/socket", Party::THIRD, "owner.test", "asset.test",
             Resource::XMLHTTPREQUEST);
  expectSite(bounded, Decision::NO_MATCH, 0, "https://asset.test/socket", Party::THIRD, "other.test", "asset.test",
             Resource::WEBSOCKET);

  saturated = genericOnly;
  for (std::size_t index = 0; index <= dromyuq::MAX_SCOPED_TYPED_WILDCARDS; ++index) {
    saturated += "$websocket,domain=owner.test\n";
  }
  dispositions.resize(dromyuq::MAX_NETWORK_PATTERNS + dromyuq::MAX_SCOPED_TYPED_WILDCARDS + 1);
  std::vector<dromyuq::ImportLimitReason> reasons(dispositions.size());
  std::uint32_t importedLines = 0;
  dromyuq::GenericNetworkCapacity capacity;
  const auto atLimit = dromyuq::Ruleset::importFilters(saturated, dispositions, importedLines, reasons, capacity);
  check(atLimit && importedLines == dispositions.size() && dispositions[dispositions.size() - 2] == 1 &&
          dispositions.back() == 5 && reasons.back() == dromyuq::ImportLimitReason::SCOPED_TYPED_WILDCARD_COUNT &&
          capacity.admittedPatterns == dromyuq::MAX_NETWORK_PATTERNS && capacity.countRejectedFittingStates == 0,
        "The separate scoped WebSocket limit preserves the generic capacity accounting");
  expectSite(*atLimit, Decision::BLOCK, first, "https://asset.test/socket", Party::THIRD, "owner.test", "asset.test",
             Resource::WEBSOCKET);

  saturated = genericOnly + "$websocket,domain=overflow.test\n";
  for (std::size_t index = 0; index < dromyuq::MAX_SOURCE_SCOPES; ++index) {
    saturated += "/socket$websocket,domain=owner" + std::to_string(index) + ".test\n";
  }
  const auto fullScopes = importFilters(saturated, dispositions);
  check(dispositions[first - 1] == 5 && dispositions.back() == 1,
        "An overflow wildcard cannot claim the last scope group before ordinary WebSocket rules");
  const auto lastOwner = "owner" + std::to_string(dromyuq::MAX_SOURCE_SCOPES - 1) + ".test";
  expectSite(fullScopes, Decision::BLOCK, first + dromyuq::MAX_SOURCE_SCOPES, "https://asset.test/socket", Party::THIRD,
             lastOwner, "asset.test", Resource::WEBSOCKET);
}

void scopedTypedEmptyFilters() {
  using dromyuq::Party;
  std::string source;
  for (std::size_t index = 0; index < dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    source += "/open" + std::to_string(index) + "*guard^\n";
  }
  const auto first = dromyuq::MAX_NETWORK_PATTERNS + 1;
  source += "$third-party,xmlhttprequest,domain=owner.test\n";
  source += "$popup,domain=popup.test\n";
  source += "@@$generichide,domain=cosmetic.test\n";
  source += "$popup,domain=cancel.test\n*$popup,domain=cancel.test,badfilter\n";
  source += "$popup\n$~popup,domain=owner.test\n";
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(source, dispositions);
  check(dispositions[first - 1] == 1 && dispositions[first] == 1 && dispositions[first + 1] == 1 &&
          dispositions[first + 2] == 7 && dispositions[first + 4] == 2 && dispositions[first + 5] == 2,
        "Scoped typed empty rules compile and preserve cancellation and syntax boundaries");
  expectSite(rules, Decision::BLOCK, first, "https://asset.test/path", Party::THIRD, "owner.test", "asset.test",
             Resource::XMLHTTPREQUEST);
  expectSite(rules, Decision::NO_MATCH, 0, "https://asset.test/path", Party::FIRST, "owner.test", "asset.test",
             Resource::XMLHTTPREQUEST);
  expectSite(rules, Decision::NO_MATCH, 0, "https://asset.test/path", Party::THIRD, "other.test", "asset.test",
             Resource::XMLHTTPREQUEST);
  expectSite(rules, Decision::BLOCK, first + 1, "https://asset.test/path", Party::THIRD, "popup.test", "asset.test",
             Resource::POPUP);
  expectSite(rules, Decision::EXCEPTION, first + 2, "https://asset.test/path", Party::THIRD, "cosmetic.test",
             "asset.test", Resource::GENERICHIDE);
  expectSite(rules, Decision::NO_MATCH, 0, "https://asset.test/path", Party::THIRD, "cancel.test", "asset.test",
             Resource::POPUP);
  expectSite(rules, Decision::NO_MATCH, 0, "https://asset.test/path", Party::THIRD, "popup.test", "asset.test",
             Resource::XMLHTTPREQUEST);

  source.clear();
  for (std::size_t index = 0; index < dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    source += "/open" + std::to_string(index) + "*guard^\n";
  }
  source += "$popup,domain=popup.test\n";
  for (std::size_t index = 0; index < dromyuq::MAX_SCOPED_TYPED_WILDCARDS; ++index) {
    source += "$websocket,domain=socket.test\n";
  }
  const auto priorityRules = importFilters(source, dispositions);
  check(dispositions[first - 1] == 5 && dispositions.back() == 1,
        "Earlier WebSocket wildcard admission retains its shared budget before typed empty rules");
  expectSite(priorityRules, Decision::BLOCK, first + 1, "https://asset.test/path", Party::THIRD, "socket.test",
             "asset.test", Resource::WEBSOCKET);
}

void cosmeticExceptionFilters() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "! synthetic cosmetic contexts\n"
    "@@||generic.test^$ghide\n@@||specific.test^$specifichide\n"
    "@@/generic-literal$generichide\n@@/specific-literal$shide\n"
    "@@||fixed.test/generic^$ghide\n@@||fixed.test/specific^$shide\n"
    "@@*/generic-network*|$ghide\n@@*/specific-network*|$shide\n"
    "@@/both-literal$ehide\n@@/both-other$elemhide\n"
    "@@/scoped-single$ghide,1p,domain=owner.test|~blocked.owner.test\n"
    "@@/scoped-third$shide,3p,domain=general.test\n"
    "@@/third-other$ghide,3p,domain=general.test\n"
    "@@/scoped-first$elemhide,1p,domain=first.test\n"
    "@@/first-other$ghide,1p,domain=first.test\n"
    "@@||scoped.test^$ehide,3p,domain=scoped-owner.test\n"
    "@@||scoped-fixed.test/path^$ghide,domain=scoped-owner.test\n"
    "@@*/scoped-net*|$shide,domain=scoped-owner.test\n",
    dispositions);

  check(dispositions.front() == 0 &&
          std::ranges::all_of(dispositions | std::views::drop(1),
                              [](auto value) { return value == 1; }) &&
          dispositions.size() == 19 && rules.cosmeticExceptions() == 3,
        "Cosmetic exceptions retain imported disposition across all indexes");

  for (const auto resource : dromyuq::SUPPORTED_RESOURCES) {
    const bool generic = resource == Resource::GENERICHIDE;
    const bool specific = resource == Resource::SPECIFICHIDE;
    const bool cosmetic = generic || specific;
    const auto genericDecision =
      generic ? Decision::EXCEPTION : Decision::NO_MATCH;
    const auto specificDecision =
      specific ? Decision::EXCEPTION : Decision::NO_MATCH;
    const auto bothDecision =
      cosmetic ? Decision::EXCEPTION : Decision::NO_MATCH;

    expectContext(rules, genericDecision, generic ? 2 : 0, {}, Party::UNKNOWN,
                  "generic.test", resource);
    expectContext(rules, specificDecision, specific ? 3 : 0, {}, Party::UNKNOWN,
                  "specific.test", resource);
    expectContext(rules, genericDecision, generic ? 4 : 0,
                  "https://site.test/GENERIC-LITERAL", Party::UNKNOWN,
                  "site.test", resource);
    expectContext(rules, specificDecision, specific ? 5 : 0,
                  "https://site.test/SPECIFIC-LITERAL", Party::UNKNOWN,
                  "site.test", resource);
    expectContext(rules, genericDecision, generic ? 6 : 0,
                  "https://fixed.test/GENERIC?x", Party::UNKNOWN, "fixed.test",
                  resource);
    expectContext(rules, specificDecision, specific ? 7 : 0,
                  "https://fixed.test/SPECIFIC", Party::UNKNOWN, "fixed.test",
                  resource);
    expectContext(rules, genericDecision, generic ? 8 : 0,
                  "https://site.test/GENERIC-NETWORK", Party::UNKNOWN,
                  "site.test", resource);
    expectContext(rules, specificDecision, specific ? 9 : 0,
                  "https://site.test/SPECIFIC-NETWORK", Party::UNKNOWN,
                  "site.test", resource);
    expectContext(rules, bothDecision, cosmetic ? 10 : 0,
                  "https://site.test/BOTH-LITERAL", Party::UNKNOWN, "site.test",
                  resource);
    expectContext(rules, bothDecision, cosmetic ? 11 : 0,
                  "https://site.test/BOTH-OTHER", Party::UNKNOWN, "site.test",
                  resource);
  }

  expectSite(rules, Decision::EXCEPTION, 12, "https://site.test/scoped-single",
             Party::FIRST, "sub.owner.test", "site.test",
             Resource::GENERICHIDE);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped-single",
             Party::UNKNOWN, "owner.test", "site.test", Resource::GENERICHIDE);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped-single",
             Party::FIRST, "blocked.owner.test", "site.test",
             Resource::GENERICHIDE);
  expectSite(rules, Decision::EXCEPTION, 13, "https://site.test/scoped-third",
             Party::THIRD, "general.test", "site.test", Resource::SPECIFICHIDE);
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped-third",
             Party::FIRST, "general.test", "site.test", Resource::SPECIFICHIDE);

  for (const auto resource : {Resource::GENERICHIDE, Resource::SPECIFICHIDE}) {
    expectSite(rules, Decision::EXCEPTION, 15, "https://site.test/scoped-first",
               Party::FIRST, "first.test", "site.test", resource);
    expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/scoped-first",
               Party::UNKNOWN, "first.test", "site.test", resource);
    expectSite(rules, Decision::EXCEPTION, 17, {}, Party::THIRD,
               "scoped-owner.test", "scoped.test", resource);
    expectSite(rules, Decision::NO_MATCH, 0, {}, Party::UNKNOWN,
               "scoped-owner.test", "scoped.test", resource);
    expectContext(rules, Decision::NO_MATCH, 0, {}, Party::THIRD, "scoped.test",
                  resource);
  }

  expectSite(rules, Decision::EXCEPTION, 18, "https://scoped-fixed.test/path",
             Party::UNKNOWN, "scoped-owner.test", "scoped-fixed.test",
             Resource::GENERICHIDE);
  expectSite(rules, Decision::EXCEPTION, 19, "https://site.test/scoped-net",
             Party::UNKNOWN, "scoped-owner.test", "site.test",
             Resource::SPECIFICHIDE);

  const auto priority =
    importFilters("@@*/priority*allowed|$ghide\n@@||site.test/priority^$ghide\n"
                  "@@/priority?allowed$ghide\n",
                  dispositions);
  expectContext(priority, Decision::EXCEPTION, 1,
                "https://site.test/priority?allowed", Party::UNKNOWN,
                "site.test", Resource::GENERICHIDE);

  // A terminal reached through failure links must keep both synthetic kinds.
  const auto inherited = importFilters(
    "@@/end$ghide\n@@abc/end$shide\nabc/end-more$script\n", dispositions);
  expectContext(inherited, Decision::EXCEPTION, 1, "https://site.test/abc/end",
                Party::UNKNOWN, "site.test", Resource::GENERICHIDE);
  expectContext(inherited, Decision::EXCEPTION, 2, "https://site.test/abc/end",
                Party::UNKNOWN, "site.test", Resource::SPECIFICHIDE);
}

void cosmeticExceptionGrammar() {
  using dromyuq::Party;

  std::vector<std::uint8_t> dispositions;
  for (const auto option : {"ghide", "generichide", "shide", "specifichide",
                            "ehide", "elemhide", "ghide,shide"}) {
    const auto rules =
      importFilters("@@||site.test^$" + std::string(option), dispositions);
    const std::string_view name = option;
    const auto expected = name == "ghide" || name == "generichide"    ? 1u
                          : name == "shide" || name == "specifichide" ? 2u
                                                                      : 3u;
    check(dispositions == std::vector<std::uint8_t>{1} &&
            rules.cosmeticExceptions() == expected,
          "Cosmetic aliases report precise adopted kinds");
  }

  const auto invalid = importFilters(
    "||site.test^$ghide\n@@/bad$~ghide\n@@/bad$~shide\n@@/bad$~elemhide\n"
    "@@/bad$ghide,script\n@@/bad$font,shide\n@@/bad$ehide,popup\n"
    "@@/bad$doc,ghide\n@@/bad$ghide,~image\n@@/bad$ghide,generichide\n"
    "@@/bad$specifichide,shide\n@@/bad$ehide,ghide\n@@/bad$elemhide,ehide\n"
    "@@/bad$gh\n@@/bad$sh\n!#if false\n@@/bad$elemhide\n!#endif\n",
    dispositions);
  check(dispositions == std::vector<std::uint8_t>({2, 2, 2, 2, 2, 2, 2, 2, 2, 2,
                                                   2, 2, 2, 2, 2, 3, 3, 3}) &&
          invalid.cosmeticExceptions() == 0,
        "Rejected cosmetic clauses and conditionals report no kinds");

  const auto ordinary = importFilters(
    "||site.test^\n/default-path\n||fixed.test/path^\n*/default-network*|\n"
    "/negative$~script\n@@/http-exception$script\n",
    dispositions);
  check(ordinary.cosmeticExceptions() == 0,
        "Ordinary filters have no cosmetic exception work");
  for (const auto resource : {Resource::GENERICHIDE, Resource::SPECIFICHIDE}) {
    expectContext(ordinary, Decision::NO_MATCH, 0, {}, Party::UNKNOWN,
                  "site.test", resource);
    expectContext(ordinary, Decision::NO_MATCH, 0,
                  "https://other.test/default-path", Party::UNKNOWN,
                  "other.test", resource);
    expectContext(ordinary, Decision::NO_MATCH, 0, "https://fixed.test/path",
                  Party::UNKNOWN, "fixed.test", resource);
    expectContext(ordinary, Decision::NO_MATCH, 0,
                  "https://other.test/default-network", Party::UNKNOWN,
                  "other.test", resource);
    expectContext(ordinary, Decision::NO_MATCH, 0,
                  "https://other.test/negative", Party::UNKNOWN, "other.test",
                  resource);
    expectContext(ordinary, Decision::NO_MATCH, 0,
                  "https://other.test/http-exception", Party::UNKNOWN,
                  "other.test", resource);
  }

  const auto legacy =
    importHosts("@@||site.test^$ehide\n||site.test^", dispositions);
  check(dispositions == std::vector<std::uint8_t>({2, 1}) &&
          legacy.cosmeticExceptions() == 0,
        "Legacy import retains its original grammar");
  const auto cosmetic = importFilters("@@||site.test^$elemhide", dispositions);
  for (const auto resource : {Resource::GENERICHIDE, Resource::SPECIFICHIDE}) {
    expect(cosmetic, Decision::NO_MATCH, 0, "site.test", "/", resource);
    expectContext(legacy, Decision::NO_MATCH, 0, {}, Party::UNKNOWN,
                  "site.test", resource);
  }
  check(!Ruleset::parse("@@||site.test^$ghide"),
        "Strict manual grammar rejects cosmetic options");
  check(parse("||site.test^").cosmeticExceptions() == 0,
        "Manual rules have no cosmetic kinds");
}

void cosmeticExceptionBudgets() {
  std::vector<std::uint8_t> dispositions;
  std::string source;

  for (std::size_t index = 0; index < dromyuq::MAX_SOURCE_SCOPES; ++index) {
    source += "||ad.test^$domain=scope" + std::to_string(index) + ".test\n";
  }

  source += "@@||ad.test^$ghide,domain=overflow.test\n"
            "@@||ad.test^$shide,domain=scope0.test\n";
  const auto scopes = importFilters(source, dispositions);
  constexpr auto scopeLimit = dromyuq::MAX_SOURCE_SCOPES;
  check(dispositions[scopeLimit] == 5 && dispositions[scopeLimit + 1] == 1 &&
          scopes.cosmeticExceptions() == 2,
        "Only adopted source scopes contribute cosmetic kind bits");

  source.clear();
  for (std::size_t index = 0; index < dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    source += "*/network-" + std::to_string(index) + "*|$script\n";
  }
  source += "@@*/cos*|$shide\n";
  const auto network = importFilters(source, dispositions);
  check(dispositions.back() == 5 && network.cosmeticExceptions() == 0,
        "A skipped network pattern never contributes cosmetic kind bits");

  source.clear();
  for (std::size_t index = 0; index < dromyuq::MAX_FIXED_HOST_RULES; ++index) {
    source += "||fixed.test/file" + std::to_string(index) + "^$script\n";
  }
  source += "@@||fixed.test/cosmetic^$ghide\n";
  const auto fixed = importFilters(source, dispositions);
  check(dispositions.back() == 5 && fixed.cosmeticExceptions() == 0,
        "A skipped fixed-host pattern never contributes cosmetic kind bits");

  source.clear();
  const std::string literal =
    "/" + std::string(dromyuq::MAX_FRAGMENT_BYTES - 1, 'a');
  for (std::size_t index = 0;
       index < dromyuq::MAX_FRAGMENT_INDEX_BYTES / literal.size(); ++index) {
    source += literal + "$script\n";
  }
  source += "@@/cosmetic-literal$ehide\n";
  const auto fragments = importFilters(source, dispositions);
  check(dispositions.back() == 5 && fragments.cosmeticExceptions() == 0,
        "A skipped literal never contributes cosmetic kind bits");
}

void badfilterAtoms() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "||ad.test^$image,script\n||ad.test^$script,badfilter\n"
    "||ad.test^$script\n@@||allow.test^$script\n"
    "@@||allow.test^$badfilter,script\n||allow.test^$script\n"
    "/typeless\n/typeless$script,badfilter\n"
    "/typed$script,image,media,font\n/typed$font,badfilter,image\n"
    "@@/cosmetic$elemhide\n@@/cosmetic$ghide,badfilter\n"
    "@@/allcosmetic$elemhide\n@@/allcosmetic$elemhide,badfilter\n"
    "/unmatched$script,badfilter\n",
    dispositions);

  check(dispositions == std::vector<std::uint8_t>(
                          {1, 8, 7, 7, 8, 1, 1, 8, 1, 8, 1, 8, 7, 8, 8}),
        "Controls cancel duplicate and partial atoms independently of source "
        "order");
  check(rules.cosmeticExceptions() == 2,
        "Only surviving cosmetic atoms contribute accepted-kind bits");
  for (const auto resource : dromyuq::SUPPORTED_RESOURCES) {
    const bool image = resource == Resource::IMAGE;
    const bool script = resource == Resource::SCRIPT;
    const bool typed = script || resource == Resource::MEDIA;
    const bool unqualified = typed || image || resource == Resource::FONT || resource == Resource::OBJECT ||
                             resource == Resource::PING || resource == Resource::WEBSOCKET ||
                             resource == Resource::OTHER;
    expectContext(rules, image ? Decision::BLOCK : Decision::NO_MATCH, image ? 1 : 0, {}, Party::UNKNOWN, "ad.test",
                  resource);
    expectContext(rules, script ? Decision::BLOCK : Decision::NO_MATCH,
                  script ? 6 : 0, {}, Party::UNKNOWN, "allow.test", resource);
    expectContext(rules, unqualified ? Decision::BLOCK : Decision::NO_MATCH,
                  unqualified ? 7 : 0, "https://site.test/typeless",
                  Party::UNKNOWN, "site.test", resource);
    expectContext(rules, typed ? Decision::BLOCK : Decision::NO_MATCH,
                  typed ? 9 : 0, "https://site.test/typed", Party::UNKNOWN,
                  "site.test", resource);
    const bool specific = resource == Resource::SPECIFICHIDE;
    expectContext(rules, specific ? Decision::EXCEPTION : Decision::NO_MATCH,
                  specific ? 11 : 0, "https://site.test/cosmetic",
                  Party::UNKNOWN, "site.test", resource);
    expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/allcosmetic",
                  Party::UNKNOWN, "site.test", resource);
  }
}

void importantFilters() {
  using dromyuq::Party;
  constexpr std::string_view URL = "https://ads.test/page/spot.js";
  constexpr std::array MATCHERS{
    "||ads.test^",
    "||ads.test/page/spot.js",
    "|https://ads.test/*/spot.js|",
    "/spot.js",
    "/spot[.]js/",
  };
  std::vector<std::uint8_t> dispositions;

  for (const auto *pattern : MATCHERS) {
    const std::string rule = std::string(pattern) + "$script";
    const auto rules = importFilters(
      rule + "\n@@" + rule + "\n" + rule + ",important\n" +
        rule + ",important\n", dispositions);

    check(dispositions == std::vector<std::uint8_t>({1, 1, 1, 1}),
          "Every network index imports important blocks and ordinary exceptions");
    expectContext(rules, Decision::BLOCK, 3, URL, Party::THIRD, "ads.test");
    expectContext(rules, Decision::NO_MATCH, 0, URL, Party::THIRD, "ads.test",
                  Resource::IMAGE);
  }

  const auto priority = importFilters(
    "/page/spot.js$script\n@@/page/spot.js$script\n"
    "/spot.js$script,important\n"
    "/tab$document\n@@/tab$document\n/tab$document,important\n",
    dispositions);
  expectContext(priority, Decision::BLOCK, 3, URL, Party::THIRD, "ads.test");
  expectContext(priority, Decision::BLOCK, 6, "https://ads.test/tab",
                Party::FIRST, "ads.test", Resource::DOCUMENT);

  const auto scoped = importFilters(
    "||ads.test^$script\n@@||ads.test^$script\n"
    "/spot.js$script,important,third-party,domain=owner.test\n", dispositions);
  expectSite(scoped, Decision::BLOCK, 3, URL, Party::THIRD, "owner.test", "ads.test");
  expectSite(scoped, Decision::EXCEPTION, 2, URL, Party::FIRST, "owner.test", "ads.test");
  expectSite(scoped, Decision::EXCEPTION, 2, URL, Party::THIRD, "other.test", "ads.test");

  const auto canceled = importFilters(
    "/first$script,important\n/first$script,badfilter\n"
    "/second$script,important\n/second$badfilter,important,script\n"
    "/third$script\n/third$important,badfilter,script\n"
    "@@/bad$script,important\n/bad$script,~important\n", dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 8, 7, 8, 1, 8, 2, 2}),
        "Cancellation distinguishes important from ordinary rules");
  expectContext(canceled, Decision::BLOCK, 1, "https://ads.test/first", Party::THIRD);
  expectContext(canceled, Decision::NO_MATCH, 0, "https://ads.test/second", Party::THIRD);
  expectContext(canceled, Decision::BLOCK, 5, "https://ads.test/third", Party::THIRD);
}

void badfilterIdentity() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "||fixed.test/path^$script,domain=OWNER.test|other.test|~blocked.test\n"
    "||fixed.test/"
    "path^$from=~blocked.test|other.test|owner.test,badfilter,script\n"
    "/duplicates$script,domain=owner.test|owner.test\n"
    "/duplicates$script,domain=owner.test,badfilter\n"
    "/same-duplicates$script,domain=owner.test|owner.test\n"
    "/same-duplicates$badfilter,script,domain=OWNER.test|owner.test\n"
    "/party$script,first-party\n/party$badfilter,script,~3p\n"
    "/other-party$script,3p\n/other-party$badfilter,script,1p\n"
    "/negative-unit$script\n/negative-unit$script,~image,badfilter\n"
    "/same-negative$script,~image\n/same-negative$~image,badfilter,script\n"
    "*/longpattern*|$script\n/longpattern$script,badfilter\n"
    "/a**$script\n/a*$badfilter,script\n"
    "/internal*tail|$xhr\n/internal*tail|$badfilter,xmlhttprequest\n"
    "@@/realm$script\n/realm$badfilter,script\n",
    dispositions);
  check(dispositions ==
          std::vector<std::uint8_t>(
            {7, 8, 1, 8, 7, 8, 7, 8, 1, 8, 1, 8, 7, 8, 7, 8, 7, 8, 7, 8, 1, 8}),
        "Cancellation preserves compiled domain/party/type/unit and pattern "
        "identity");
  expectSite(rules, Decision::NO_MATCH, 0, "https://fixed.test/path",
             Party::UNKNOWN, "owner.test", "fixed.test");
  expectSite(rules, Decision::BLOCK, 3, "https://site.test/duplicates",
             Party::UNKNOWN, "owner.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://site.test/same-duplicates",
             Party::UNKNOWN, "owner.test");
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/party",
                Party::FIRST);
  expectContext(rules, Decision::BLOCK, 9, "https://site.test/other-party",
                Party::THIRD);
  expectContext(rules, Decision::BLOCK, 11, "https://site.test/negative-unit",
                Party::UNKNOWN);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/same-negative",
                Party::UNKNOWN);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/longpattern",
                Party::UNKNOWN);
  expectContext(rules, Decision::NO_MATCH, 0, "https://site.test/internal-tail",
                Party::UNKNOWN, "site.test", Resource::XMLHTTPREQUEST);
  expectContext(rules, Decision::EXCEPTION, 21, "https://site.test/realm",
                Party::UNKNOWN);
}

void badfilterGrammarAndLines() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(
    "\xEF\xBB\xBF! list\r\n||site.test^$script\r\n"
    "||site.test^$script,badfilter,unknown\n"
    "||site.test^$script,badfilter,badfilter\n"
    "||site.test^$script,~badfilter\n||site.test^$script,badfilter=value\n"
    "!#if false &&\n||site.test^$script,badfilter\n!#if nested\n"
    "||site.test^$badfilter,script\n!#endif\n!#else\n"
    "||site.test^$script,badfilter\n!#endif\n"
    "||site.test^$script,badfilter\xFF\n"
    "!#if\xFF\n||site.test^$script,badfilter\n!#endif\n",
    dispositions);
  check(dispositions == std::vector<std::uint8_t>({0, 1, 2, 2, 2, 2, 3, 3, 3, 3,
                                                   3, 3, 3, 3, 4, 4, 3, 3}),
        "Both passes share BOM, CRLF, invalid bytes and nested conditional "
        "classification");
  expectContext(rules, Decision::BLOCK, 2, {}, Party::UNKNOWN, "site.test");

  const std::string longPattern = "/" + std::string(1024, 'a');
  const auto bounded =
    importFilters(longPattern + "$script\n" + longPattern + "$script,badfilter",
                  dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 2}),
        "Controls outside the pinned normalized-pattern bound are unsupported");
  expectContext(bounded, Decision::BLOCK, 1, "https://site.test" + longPattern,
                Party::UNKNOWN);

  const std::string networkPattern = "/" + std::string(256, 'n') + "*tail";
  importFilters(networkPattern + "$script\n" + networkPattern +
                  "$script,badfilter",
                dispositions);
  check(dispositions == std::vector<std::uint8_t>({5, 5}),
        "Individual native pattern limits also apply to cancellation controls");

  std::string scopedControl = "||site.test^$script,badfilter,domain=";
  for (std::size_t index = 0; index <= dromyuq::MAX_EXTENDED_SOURCE_DOMAINS; ++index) {
    scopedControl += (index == 0 ? "" : "|") + std::string("scope") +
                     std::to_string(index) + ".test";
  }
  importFilters(scopedControl + "\n||site.test^$script", dispositions);
  check(dispositions == std::vector<std::uint8_t>({5, 1}),
        "A scope-limited control has no cancellation effect");

  const auto domains = scopedControl.substr(scopedControl.find("domain=") + 7);
  importFilters("||site.test^$script,domain=" + domains +
                  "\n||site.test^$script,badfilter,domain=" +
                  domains.substr(0, domains.rfind('|')),
                dispositions);
  check(dispositions == std::vector<std::uint8_t>({5, 8}),
        "A target with a truncated scope stays LIMIT rather than canceled by a "
        "prefix key");

  const auto justOrigin =
    importFilters("|https://$script,domain=owner.test|other.test\n"
                  "|HTTPS://$script,domain=other.test|owner.test,badfilter\n"
                  "|http://$script,domain=owner.test\n"
                  "|http://$script,badfilter,domain=owner.test\n",
                  dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 2, 1, 2}),
        "Just-origin shapes retain ordinary matching but cannot act as control "
        "or target");
  expectSite(justOrigin, Decision::BLOCK, 1, "https://site.test/path",
             Party::UNKNOWN, "owner.test");

  const auto legacy = importHosts(
    "||site.test^$script\n||site.test^$script,badfilter", dispositions);
  check(dispositions == std::vector<std::uint8_t>({1, 2}),
        "Legacy host import never executes cancellation");
  expect(legacy, Decision::BLOCK, 1, "site.test");
  check(!Ruleset::parse("||site.test^$script,badfilter"),
        "Strict manual rules keep their existing option grammar");
}

void badfilterBudgets() {
  using dromyuq::Party;
  std::vector<std::uint8_t> dispositions;
  std::string source;
  for (std::size_t index = 0; index + 1 < dromyuq::MAX_BADFILTER_IDENTITIES; ++index)
    source += "/earlier-" + std::to_string(index) + "$script,badfilter\n";
  source += "/method-late$method=get,script,badfilter\n"
            "/ordinary-last$script,badfilter\n"
            "/ordinary-last$script\n"
            "/method-late$method=get,script\n";
  const auto protectedOrdinary = importFilters(source, dispositions);
  const auto start = dromyuq::MAX_BADFILTER_IDENTITIES - 1;
  check(dispositions[start] == 5 && dispositions[start + 1] == 8 && dispositions[start + 2] == 7 &&
          dispositions[start + 3] == 5,
        "Method controls cannot displace ordinary cancellations");
  expectContext(protectedOrdinary, Decision::NO_MATCH, 0, "https://site.test/ordinary-last", Party::THIRD);
  check(protectedOrdinary
            .matchRequestWithSite({"https", "site.test", "/method-late", Resource::SCRIPT, "GET"},
                                  "https://site.test/method-late", Party::THIRD, "owner.test")
            .decision == Decision::NO_MATCH,
        "A missing method control withholds method rules");
  source.clear();
  for (std::size_t index = 0; index < dromyuq::MAX_BADFILTER_IDENTITIES;
       ++index) {
    source += "/cancel-" + std::to_string(index) + "$script,badfilter\n";
  }
  source += "/overflow$script,badfilter\n/cancel-0$script,badfilter\n"
            "/cancel-0$script\n/overflow$script\n";
  const auto countLimited = importFilters(source, dispositions);
  check(dispositions[4096] == 5 && dispositions[4097] == 8 &&
          dispositions[4098] == 7 && dispositions[4099] == 1,
        "Control identity cap has no partial effects and still accepts "
        "duplicate controls");
  expectContext(countLimited, Decision::BLOCK, 4100,
                "https://site.test/overflow", Party::UNKNOWN);
  expectContext(countLimited, Decision::NO_MATCH, 0,
                "https://site.test/cancel-0", Party::UNKNOWN);

  source.clear();
  const std::string prefix = "/" + std::string(980, 'a');
  constexpr std::size_t CONTROL_ROWS = 1100;
  for (std::size_t index = 0; index < CONTROL_ROWS; ++index) {
    source += prefix + std::to_string(index) + "$image,badfilter\n";
  }
  source += prefix + "0$image\n" + prefix + "1099$image\n";
  const auto bytesLimited = importFilters(source, dispositions);
  check(std::ranges::count(dispositions, 5) != 0 &&
          dispositions[CONTROL_ROWS] == 7 && dispositions.back() == 1,
        "Serialized key payload cap bounds temporary memory without truncated "
        "cancellation");
  expectContext(bytesLimited, Decision::BLOCK, CONTROL_ROWS + 2,
                "https://site.test" + prefix + "1099", Party::UNKNOWN,
                "site.test", Resource::IMAGE);

  source.clear();
  for (std::size_t index = 0; index < dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    source += "/network-" + std::to_string(index) + "*tail|$script\n";
  }
  for (std::size_t index = 0; index < dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    source += "/network-" + std::to_string(index) + "*tail|$script,badfilter\n";
  }
  source += "/released*tail|$script\n";
  const auto released = importFilters(source, dispositions);
  check(std::ranges::count(dispositions, 7) ==
            static_cast<std::ptrdiff_t>(dromyuq::MAX_NETWORK_PATTERNS) &&
          std::ranges::count(dispositions, 8) ==
            static_cast<std::ptrdiff_t>(dromyuq::MAX_NETWORK_PATTERNS) &&
          dispositions.back() == 1,
        "Cancellation runs before runtime budgets so later genuine NFA rules "
        "can load");
  expectContext(released, Decision::BLOCK,
                2 * dromyuq::MAX_NETWORK_PATTERNS + 1,
                "https://site.test/released-tail", Party::UNKNOWN);
}

void samplePopupCost() {
  using Clock = std::chrono::steady_clock;

  constexpr std::size_t RULES = 4000;
  constexpr int MATCHES = 100;

  std::string source;

  for (std::size_t index = 0; index < RULES; ++index) {
    source += "/popup-" + std::to_string(index) + ".js$popup,script\n";
  }

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(source, dispositions);
  const auto url = "https://site.test/" + std::string(16000, 'a');

  check(dispositions == std::vector<std::uint8_t>(RULES, 1),
        "Popup/type cost fixture shares literal trie states");

  for (const auto resource : {Resource::POPUP, Resource::SCRIPT}) {
    const auto begin = Clock::now();

    for (int index = 0; index < MATCHES; ++index) {
      expectContext(rules, Decision::NO_MATCH, 0, url, dromyuq::Party::UNKNOWN,
                    "site.test", resource);
    }

    const std::chrono::duration<double, std::nano> elapsed =
      Clock::now() - begin;

    std::cout << "popup_literal_rules=" << RULES << " resource="
              << (resource == Resource::POPUP ? "popup" : "script")
              << " url_bytes=" << url.size() << " match_calls=" << MATCHES
              << " match_ns=" << elapsed.count() / MATCHES << '\n';
  }
}

void hostKeyedScopeReserve() {
  using dromyuq::Party;
  constexpr auto scopeLimit = dromyuq::MAX_SOURCE_SCOPES;
  std::string source;
  for (std::size_t index = 0; index < scopeLimit; ++index) {
    source += "/existing.js$script,domain=scope" + std::to_string(index) + ".test\n";
  }

  source += "||ads.reserve.test/banner.js$script,domain=owner.test|~skip.owner.test\n";
  source += "||ads.reserve.test/static/*/counter.js$script,domain=owner.test|~skip.owner.test\n";
  source += "@@||ads.reserve.test/banner.js$script,domain=except.owner.test\n";
  source += "/unanchored.js$script,domain=new.test\n";
  for (std::size_t index = 0; index < dromyuq::MAX_KEYED_REQUEST_PATTERNS; ++index) {
    source += "||shared.reserve.test/slot.js$script,domain=owner" + std::to_string(index) + ".test\n";
  }
  source += "||child.shared.reserve.test/blocked.js$script,domain=extra.test\n";
  source += "||child.other.test/allowed.js$script,domain=extra.test\n";

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(source, dispositions);
  check(dispositions[scopeLimit - 1] == 1 && dispositions[scopeLimit] == 1 && dispositions[scopeLimit + 1] == 1 &&
          dispositions[scopeLimit + 2] == 1 && dispositions[scopeLimit + 3] == 5 &&
          dispositions[dispositions.size() - 2] == 5 && dispositions.back() == 1,
        "Late scope admission preserves ordinary capacity and bounds an overlapping destination chain");

  expectSite(rules, Decision::BLOCK, scopeLimit + 1, "https://child.ads.reserve.test/banner.js", Party::THIRD,
             "owner.test", "child.ads.reserve.test");
  expectSite(rules, Decision::BLOCK, scopeLimit + 2, "https://ads.reserve.test/static/v1/counter.js", Party::THIRD,
             "owner.test", "ads.reserve.test");
  expectSite(rules, Decision::EXCEPTION, scopeLimit + 3, "https://ads.reserve.test/banner.js", Party::THIRD,
             "except.owner.test", "ads.reserve.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://ads.reserve.test/banner.js", Party::THIRD, "skip.owner.test",
             "ads.reserve.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://lookalike-ads.reserve.test/banner.js", Party::THIRD, "owner.test",
             "lookalike-ads.reserve.test");
  expectSite(rules, Decision::NO_MATCH, 0, "https://ads.reserve.test/banner.js", Party::THIRD, "owner.test",
             "ads.reserve.test", Resource::IMAGE);
  expectSite(rules, Decision::BLOCK, dispositions.size(), "https://child.other.test/allowed.js", Party::THIRD,
             "extra.test", "child.other.test");
}

void sampleSourceCost() {
  using Clock = std::chrono::steady_clock;

  constexpr int MATCHES = 10;

  std::string source;

  for (std::size_t index = 0; index < dromyuq::MAX_SOURCE_SCOPES; ++index) {
    source +=
      "/unmatched.js$domain=~excluded" + std::to_string(index) + ".test\n";
  }

  std::vector<std::uint8_t> dispositions;
  const auto rules = importFilters(source, dispositions);
  const auto url = "https://site.test/" + std::string(16000, 'a');
  const auto begin = Clock::now();

  check(dispositions ==
          std::vector<std::uint8_t>(dromyuq::MAX_SOURCE_SCOPES, 1),
        "Source cost fixture reaches the overlapping negative-only scope cap");

  for (int index = 0; index < MATCHES; ++index) {
    expectSite(rules, Decision::NO_MATCH, 0, url, dromyuq::Party::UNKNOWN,
               "origin.test");
  }

  const std::chrono::duration<double, std::nano> elapsed = Clock::now() - begin;

  std::cout << "source_scope_groups=" << dromyuq::MAX_SOURCE_SCOPES
            << " applicable_scope_groups=" << dromyuq::MAX_SOURCE_SCOPES
            << " url_bytes=" << url.size() << " match_calls=" << MATCHES
            << " match_ns=" << elapsed.count() / MATCHES << '\n';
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

void sampleNetworkCost() {
  using Clock = std::chrono::steady_clock;

  constexpr std::size_t PATTERNS = 128;
  constexpr std::size_t BODY_BYTES = 31;
  constexpr int MATCHES = 100;

  std::string source;

  for (std::size_t index = 0; index < PATTERNS; ++index) {
    auto body = "/budget-" + std::to_string(index) + "/";

    body.append(BODY_BYTES - body.size() - 1, 'x');
    source += body + "*\n";
  }

  source += "/cap*\n";
  std::vector<std::uint8_t> dispositions(PATTERNS + 1);
  std::vector<dromyuq::ImportLimitReason> reasons(dispositions.size());
  std::uint32_t lines = 0;
  dromyuq::GenericNetworkCapacity capacity{};
  const auto rules =
    Ruleset::importFilters(source, dispositions, lines, reasons, capacity);
  check(
    rules && lines == dispositions.size() &&
      capacity.admittedPatterns == PATTERNS &&
      capacity.admittedStates == dromyuq::MAX_NETWORK_STATES &&
      reasons.back() == dromyuq::ImportLimitReason::NETWORK_STATES &&
      capacity.countRejectedFittingStates == 0 &&
      capacity.countRejectedExceedingStates == 0 &&
      capacity.maximumRemainingStatesAtCountLimit == 0,
    "The fixed 128-pattern cost fixture exhausts states before the count cap");

  const auto replay = Ruleset::measureNetworkPatternLimit(
    source, static_cast<std::uint32_t>(dromyuq::MAX_NETWORK_PATTERNS + 1));
  check(
    replay && replay->capacity.admittedPatterns == PATTERNS &&
      replay->countLimited == 0 && replay->stateLimited == 1,
    "Replaying an expanded count still rejects candidates over the state cap");

  const auto scoped =
    importFilters(source + "@@$websocket,domain=owner.test\n$websocket,domain=owner.test,important\n", dispositions);
  check(dispositions[PATTERNS] == 5 && dispositions[PATTERNS + 1] == 1 && dispositions[PATTERNS + 2] == 1,
        "Scoped WebSocket wildcards use their own budget after all automaton states are used");
  expectSite(scoped, Decision::BLOCK, PATTERNS + 3, "wss://asset.test/socket", dromyuq::Party::THIRD, "owner.test",
             "asset.test", Resource::WEBSOCKET);
  for (const std::string_view invalid : {"", "wss://asset.test/fragment#marker"}) {
    expectSite(scoped, Decision::NO_MATCH, 0, invalid, dromyuq::Party::THIRD, "owner.test", "asset.test",
               Resource::WEBSOCKET);
  }

  const auto url = "https://site.test/" + std::string(16000, 'a');
  const auto begin = Clock::now();
  for (int index = 0; index < MATCHES; ++index) {
    expectContext(*rules, Decision::NO_MATCH, 0, url, dromyuq::Party::UNKNOWN);
  }

  const std::chrono::duration<double, std::nano> elapsed = Clock::now() - begin;

  std::cout << "network_patterns=" << PATTERNS
            << " network_states=" << PATTERNS * (BODY_BYTES + 1)
            << " url_bytes=" << url.size() << " match_calls=" << MATCHES
            << " match_ns=" << elapsed.count() / MATCHES << '\n';
}

void sampleSchemeWildcardCost() {
  using Clock = std::chrono::steady_clock;
  constexpr std::size_t MATCHES = 20;
  constexpr std::string_view ORIGIN = "https://site.test/?";
  constexpr std::string_view SUFFIX = "*/ad^";

  // Both spellings have the same state charge and use the same matcher. Only the indexed spelling starts with ://.
  for (const std::string_view prefix : {"://", "x//"}) {
    std::string source;
    std::string dense(ORIGIN);
    for (std::size_t index = 0; index < dromyuq::MAX_SCHEME_WILDCARD_PATTERNS; ++index) {
      auto key = std::string(prefix);
      key += static_cast<char>('a' + index / 26);
      key += static_cast<char>('a' + index % 26);
      key += "0";
      source += key + std::string(SUFFIX) + "\n";
      dense += key;
    }

    std::vector<std::uint8_t> dispositions;
    const auto rules = importFilters(source, dispositions);
    check(dispositions == std::vector<std::uint8_t>(dromyuq::MAX_SCHEME_WILDCARD_PATTERNS, 1),
          "The scheme cost fixture fits both wildcard budgets");
    const auto sample = [&](std::string url, std::string_view shape, std::size_t size) {
      url.resize(size, 'z');
      const auto begin = Clock::now();
      for (std::size_t index = 0; index < MATCHES; ++index) {
        expectContext(rules, Decision::NO_MATCH, 0, url, dromyuq::Party::THIRD);
      }
      const std::chrono::duration<double, std::nano> elapsed = Clock::now() - begin;
      std::cout << "scheme_wildcard_cost=" << (prefix == "://" ? "indexed" : "generic") << " shape=" << shape
                << " url_bytes=" << size << " match_ns=" << elapsed.count() / MATCHES << '\n';
    };

    sample(std::string(ORIGIN), "missing-keys", 128);
    sample(std::string(ORIGIN), "missing-keys", dromyuq::MAX_URL_BYTES);
    sample(std::move(dense), "all-keys", dromyuq::MAX_URL_BYTES);
  }
}

void sampleGenericOverflowCost() {
  using Clock = std::chrono::steady_clock;
  constexpr std::size_t MATCHES = 5;
  constexpr auto LEGACY = dromyuq::MAX_NETWORK_PATTERNS;
  constexpr auto EXPANDED = LEGACY + dromyuq::MAX_INDEXED_OVERFLOW_PATTERNS;
  constexpr std::string_view ORIGIN = "https://site.test/?a=";

  std::string source;
  auto dense = std::string(ORIGIN);
  for (std::size_t index = 0; index < EXPANDED; ++index) {
    auto key = std::string("/ctx-");
    key += static_cast<char>('a' + index / 26);
    key += static_cast<char>('a' + index % 26);
    key += '/';
    source += key + "*99^\n";
    dense += key;

    if (index + 1 != LEGACY && index + 1 != EXPANDED) {
      continue;
    }

    std::vector<std::uint8_t> dispositions;
    const auto rules = importFilters(source, dispositions);
    check(dispositions == std::vector<std::uint8_t>(index + 1, 1),
          "The generic overflow cost fixture fits both independent budgets");
    const auto sample = [&](std::string url, std::string_view shape) {
      url.resize(dromyuq::MAX_URL_BYTES, 'z');
      const auto begin = Clock::now();
      for (std::size_t match = 0; match < MATCHES; ++match) {
        expectContext(rules, Decision::NO_MATCH, 0, url, dromyuq::Party::THIRD);
      }
      const std::chrono::duration<double, std::nano> elapsed = Clock::now() - begin;
      std::cout << "generic_overflow_cost=" << (index + 1) << " shape=" << shape << " url_bytes=" << url.size()
                << " match_ns=" << elapsed.count() / MATCHES << '\n';
    };
    sample(std::string(ORIGIN), "missing-keys");
    sample(dense, "all-keys");
  }
}

void sampleLateGenericCost() {
  using Clock = std::chrono::steady_clock;
  constexpr std::size_t MATCHES = 3;
  constexpr auto BASELINE = dromyuq::MAX_NETWORK_PATTERNS;
  constexpr auto TOTAL = BASELINE + dromyuq::MAX_LATE_GENERIC_PATTERNS;
  constexpr std::string_view DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";
  constexpr std::string_view ORIGIN = "https://site.test/?a=";

  std::string filters;
  std::string dense(ORIGIN);
  std::size_t baselineEnd = 0;
  std::vector<std::uint8_t> dispositions;
  for (std::size_t index = 0; index < TOTAL; ++index) {
    std::string key = "/gaa";
    key[2] = DIGITS[index / DIGITS.size()];
    key[3] = DIGITS[index % DIGITS.size()];
    filters += key + "*tail^\n";
    dense += key;
    if (index + 1 == BASELINE) {
      baselineEnd = filters.size();
    }
  }
  const auto baseline = importFilters(filters.substr(0, baselineEnd), dispositions);
  check(dispositions == std::vector<std::uint8_t>(BASELINE, 1), "The baseline measurement admits every ordinary rule");
  const auto reserve = importFilters(filters, dispositions);
  check(dispositions == std::vector<std::uint8_t>(TOTAL, 1), "The reserve measurement fills both generic phases");

  const auto sample = [&](std::string url, std::string_view shape) {
    url.resize(dromyuq::MAX_URL_BYTES, 'z');
    for (const auto *rules : {&baseline, &reserve}) {
      const auto begin = Clock::now();
      for (std::size_t match = 0; match < MATCHES; ++match) {
        expectContext(*rules, Decision::NO_MATCH, 0, url, dromyuq::Party::THIRD);
      }
      const std::chrono::duration<double, std::nano> elapsed = Clock::now() - begin;
      std::cout << "late_generic_cost=" << (rules == &reserve ? TOTAL : BASELINE) << " shape=" << shape
                << " url_bytes=" << url.size() << " match_ns=" << elapsed.count() / MATCHES << '\n';
    }
  };
  sample(std::string(ORIGIN), "missing-keys");
  sample(dense, "all-keys");
}

void sampleNetworkCandidateCost() {
  using Clock = std::chrono::steady_clock;

  constexpr int MATCHES = 3;
  constexpr std::size_t BASELINE_PATTERNS = 128;
  constexpr std::string_view ORIGIN = "https://site.test";
  constexpr std::string_view SUFFIX = "/tail.js";
  std::string prefixes;

  for (std::size_t index = 0; index < dromyuq::MAX_NETWORK_PATTERNS; ++index) {
    prefixes += "/c" + std::to_string(index) + "/";
  }

  const auto urlEndingWith = [&](std::string_view tail,
                                 bool includePrefixes = true) {
    auto url = std::string(ORIGIN);
    url += includePrefixes ? prefixes : "/";
    check(url.size() + tail.size() <= dromyuq::MAX_URL_BYTES,
          "The network cost fixture fits the URL budget");
    url.append(dromyuq::MAX_URL_BYTES - url.size() - tail.size(), 'x');
    url += tail;

    return url;
  };

  // Use identical maximum-length URLs for both counts in this process.
  // The suffix is longer than every prefix, so its presence makes each
  // longest-literal precheck pass before the NFA performs the actual work.
  const auto missingLiteral = urlEndingWith("/other.js");
  const auto nearSuffix = urlEndingWith("/tail.jx");
  const auto lateMiss = urlEndingWith(std::string(SUFFIX) + "?x");
  const auto prefixMiss = urlEndingWith(SUFFIX, false);
  const auto lateException = urlEndingWith(SUFFIX);

  for (const auto count : {BASELINE_PATTERNS, dromyuq::MAX_NETWORK_PATTERNS}) {
    std::string source;
    std::size_t chargedStates = 0;

    for (std::size_t index = 0; index < count; ++index) {
      const auto body =
        "/c" + std::to_string(index) + "/*" + std::string(SUFFIX);
      if (index + 1 == count) {
        source += "@@";
      }
      source += body + "|\n";
      chargedStates += body.size() + 1;
    }

    check(chargedStates < dromyuq::MAX_NETWORK_STATES,
          "Both count comparison fixtures fit independently of the state cap");
    std::vector<std::uint8_t> dispositions;
    const auto rules = importFilters(source, dispositions);
    check(dispositions == std::vector<std::uint8_t>(count, 1),
          "The count comparison fixture admits every wildcard candidate");

    const auto sample = [&](std::string_view scenario, const std::string &url,
                            Decision decision, std::uint32_t line) {
      const auto begin = Clock::now();
      for (int index = 0; index < MATCHES; ++index) {
        expectContext(rules, decision, line, url, dromyuq::Party::UNKNOWN);
      }
      const std::chrono::duration<double, std::nano> elapsed =
        Clock::now() - begin;

      std::cout << "network_candidate_cost=" << scenario
                << " network_patterns=" << count
                << " network_states=" << chargedStates
                << " url_bytes=" << url.size() << " match_calls=" << MATCHES
                << " match_ns=" << elapsed.count() / MATCHES << '\n';
    };

    sample("missing-literal", missingLiteral, Decision::NO_MATCH, 0);
    sample("near-suffix-miss", nearSuffix, Decision::NO_MATCH, 0);
    sample("all-candidates-late-miss", lateMiss, Decision::NO_MATCH, 0);
    sample("all-candidates-prefix-miss", prefixMiss, Decision::NO_MATCH, 0);
    sample("all-candidates-late-exception", lateException, Decision::EXCEPTION,
           static_cast<std::uint32_t>(count));
  }
}

} // namespace

int main() {
  hosts();
  paths();
  invalidRules();
  byteOrderMark();
  importedLines();
  importBoundaries();
  importedIndex();
  contextualFilters();
  hyphenLedUrlFragments();
  punctuationLedUrlFragments();
  percentEncodedUrlFragments();
  queryBracketFilters();
  conditionalImports();
  regexImportFilters();
  popupRegexFilters();
  documentRegexFilters();
  destinationDocumentRegexFilters();
  regexMatchCase();
  contextualPriority();
  subdocumentFilters();
  contextualGrammarAndLimits();
  stylesheetExclusionFilters();
  stylesheetAndXhrFilters();
  combinedResourceOptions();
  networkAnchors();
  networkSeparatorsAndGlobs();
  importLimitDiagnostics();
  networkAuthority();
  networkPriorityAndLimits();
  sourceDomains();
  destinationDomains();
  extendedScopeBudgets();
  denyallowScopes();
  scopedWildcards();
  sourcePriority();
  sourceGrammarAndLimits();
  sharedSourceBudgets();
  sourceLiteralPaths();
  partyAliasPaths();
  methodFilters();
  strictPartyFilters();
  partyTokenCombinations();
  partyLiteralPriorityAndBudget();
  literalHostPrefixes();
  fixedHostSemantics();
  numericIPv6();
  underscoreHostnames();
  keyedNetworkPriority();
  firstLabelWildcards();
  extraHostLabelWildcards();
  lateScopedLabelExceptions();
  largeScopedFixedExceptions();
  schemeWildcardIndex();
  shortSchemeWildcards();
  indexedGenericOverflow();
  anchoredNetworkBudgets();
  fixedHostPriorityAndScope();
  fixedHostCoverageAndBudgets();
  popupFilters();
  scopedPopupPunctuation();
  popupLiteralHostnameOverlap();
  popupExclusionsAndSummaries();
  popupGrammarAndBudget();
  mediaFilters();
  mediaUnionsAndDefaults();
  documentFilters();
  negativeDocumentPathFilters();
  lateNegativePathFilters();
  scopedImageSuffixFilters();
  scopedMediaKeywordFilters();
  firstPartyNavigationSeparatorFilters();
  documentNavigationSummaries();
  documentDefaultsAndGrammar();
  fontFilters();
  fontUnionsAndLegacy();
  objectFilters();
  extendedNetworkCharacters();
  lateGenericOverflow();
  lateIndexedOverflow();
  finalIndexedWildcards();
  directIndexedWildcards();
  disjointWildcardIndexRanges();
  opaquePopupRules();
  sourceEntityDenyallow();
  sourceEntityScopes();
  sourceEntityPaths();
  sourceEntityScriptRegex();
  sourceEntityUnanchoredFragments();
  dddataPopupRules();
  popupIndexedOverflow();
  pingFilters();
  slashSuffixFilters();
  dotSeparatorFilters();
  lateLiteralForms();
  pingWildcardFilters();
  otherFilters();
  allResourceFilters();
  leadingWildcardLiterals();
  inlineScriptScopePriority();
  websocketFilters();
  scopedTypedEmptyFilters();
  cosmeticExceptionFilters();
  cosmeticExceptionGrammar();
  cosmeticExceptionBudgets();
  badfilterAtoms();
  importantFilters();
  badfilterIdentity();
  badfilterGrammarAndLines();
  badfilterBudgets();
  sampleCost();
  sampleNetworkCost();
  sampleNetworkCandidateCost();
  sampleSchemeWildcardCost();
  sampleGenericOverflowCost();
  sampleLateGenericCost();
  hostKeyedScopeReserve();
  sampleSourceCost();
  sampleFixedHostCost();
  scopedFixedHostReserve();
  sampleHostPrefixCost();
  sampleKeyedNetworkCost();
  samplePopupCost();
}
