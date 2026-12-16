// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0

#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdlib>
#include <expected>
#include <iostream>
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
                             "||ads.example.test^$script\n";
  std::vector<std::uint8_t> dispositions;
  const auto rules = importHosts(source, dispositions);
  const std::vector<std::uint8_t> expected = {0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3,
                                              3, 3, 3, 3, 3, 3, 3, 4, 1, 1};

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
  expect(rules, Decision::NO_MATCH, 0, "sub.127.0.0.1");

  const auto conditional =
    importHosts("!#if test\n!#endif-extra\n||still-conditional.test^\n!#endif\n"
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

void expectContext(const Ruleset &rules, Decision decision, uint32_t line,
                   std::string_view url, dromyuq::Party party,
                   std::string_view host = "site.test",
                   Resource resource = Resource::SCRIPT) {
  const auto match = rules.matchRequestWithContext(
    {"https", host, "/asset.js", resource}, url, party);

  check(match.decision == decision && match.line == line,
        "Unexpected contextual match decision or line");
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

  const auto invalid = importFilters("&subaffid=%$script,subdocument\n"
                                     "||site.test^$subdocument,image\n"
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
    "token\n/promo/\n/ad[0-9]/\n||bad.test^$third-party,third-party\n"
    "/x.js$script,image\n&x=$~third-party\n&&?\n"
    "!#if condition\n&rb=&uuid=$third-party\n!#endif\n",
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
       {Resource::SCRIPT, Resource::IMAGE, Resource::SUBDOCUMENT}) {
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
                "site.test", static_cast<Resource>(3));
  expectContext(rules, Decision::NO_MATCH, 0,
                "https://site.test/vendor-ad-manager/document", Party::THIRD,
                "site.test", static_cast<Resource>(4));

  const auto gated = importFilters("-ad-manager/$third-party,~stylesheet\n"
                                   "||frame.test^$~stylesheet,third-party\n",
                                   dispositions);

  check(dispositions == std::vector<std::uint8_t>({1, 1}),
        "Third-party and stylesheet exclusion may appear in either order");

  for (const auto resource :
       {Resource::SCRIPT, Resource::IMAGE, Resource::SUBDOCUMENT}) {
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
    "-ad-manager/$~stylesheet,script\n-ad-manager/$image,~stylesheet\n"
    "-ad-manager/$~stylesheet,subdocument\n"
    "-ad-manager/$~stylesheet,~stylesheet\n"
    "-ad-manager/$stylesheet\n-ad-manager/$~image\n"
    "admanager\nexample.test\n/ad-manager/\n-ad*manager/\n"
    "-ad-manager/##.advert\n-ad-manager\\/\n",
    dispositions);

  check(dispositions == std::vector<std::uint8_t>(12, 2),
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
  importedLines();
  importBoundaries();
  importedIndex();
  contextualFilters();
  contextualPriority();
  subdocumentFilters();
  contextualGrammarAndLimits();
  stylesheetExclusionFilters();
  sampleCost();
}
