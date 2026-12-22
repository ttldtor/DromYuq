// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0

#include <cstdint>
#include <cstdlib>
#include <expected>
#include <initializer_list>
#include <iostream>
#include <string>
#include <string_view>
#include <utility>

import dromyuq.regex;

namespace {

using dromyuq::regex::CompileError;
using dromyuq::regex::Program;
using dromyuq::regex::Result;

void check(bool condition, std::string_view message) {
  if (!condition) {
    std::cerr << message << '\n';
    std::exit(EXIT_FAILURE);
  }
}

void expect(std::string_view body, std::string_view text, Result expected,
            bool matchCase = false) {
  const auto program = Program::compile(body, matchCase);
  check(program.has_value(), "Expected successful regex compilation");

  std::uint64_t budget = 1000000;
  if (program->match(text, budget) != expected) {
    std::cerr << "body=" << body << " input=" << text << '\n';
    check(false, "Unexpected regex match outcome");
  }
  check(budget < 1000000, "A match must consume the shared operation budget");
}

void semantics() {
  expect(R"(\/path(?:-id)?\/banner[0-9]{2}\.js(?:\?|$))",
         "https://site.test/path/banner42.js", Result::MATCH);
  expect(R"(\/path(?:-id)?\/banner[0-9]{2}\.js(?:\?|$))",
         "https://site.test/path-id/banner09.js?v=2", Result::MATCH);
  expect(R"(\/path(?:-id)?\/banner[0-9]{2}\.js(?:\?|$))",
         "https://site.test/path-id/banner9.js?v=2", Result::NO_MATCH);
  expect(R"(\/path(?:-id)?\/banner[0-9]{2}\.js(?:\?|$))",
         "https://site.test/path/banner42.jsx", Result::NO_MATCH);
  expect(R"(\/CDN\/ad\d+\.js(?:\?|$))", "/cdn/Ad12.JS", Result::MATCH);
  expect(R"(\/CDN\/ad\d+\.js(?:\?|$))", "/cdn/Adxx.JS", Result::NO_MATCH);
  expect(R"(\/CDN\/ad\d+\.js(?:\?|$))", "/CDN/ad12.js", Result::MATCH, true);
  expect(R"(\/CDN\/ad\d+\.js(?:\?|$))", "/cdn/ad12.js", Result::NO_MATCH, true);
  expect(R"(\/CDN\/ad\d+\.js(?:\?|$))", "/CDN/AD12.js", Result::NO_MATCH, true);
  expect(R"(\/asset%2Ftag(?:\?|$))", "/asset%2Ftag", Result::MATCH);
  expect(R"(\/asset%2Ftag(?:\?|$))", "/asset/tag", Result::NO_MATCH);
  expect(R"(\/asset%2Ftag(?:\?|$))", "/asset%252Ftag", Result::NO_MATCH);
  expect(R"(^https?:\/\/assets\.other\.test(?::18443)?\/vendor\.(?:js|css)$)",
         "https://assets.other.test:18443/vendor.css", Result::MATCH);
  expect(R"(^https?:\/\/assets\.other\.test(?::18443)?\/vendor\.(?:js|css)$)",
         "https://assets.other.test:18444/vendor.css", Result::NO_MATCH);
  expect("^ab{2,4}c$", "abbbc", Result::MATCH);
  expect("^ab{2,4}c$", "abc", Result::NO_MATCH);
  expect("^ab{2,4}c$", "abbbbbc", Result::NO_MATCH);
  expect("^ab{2,}c$", "abbbbbc", Result::MATCH);
  expect("^(ab|cd)+e?$", "abcdabe", Result::MATCH);
  expect("^(ab|cd)+e?$", "abcdabex", Result::NO_MATCH);
  expect("^(a?)*$", "", Result::MATCH);
  expect("^(a?)*$", "aaa", Result::MATCH);
  expect("^(a?)*$", "aaab", Result::NO_MATCH);
  expect("^(ab){0}c$", "c", Result::MATCH);
  expect("^$", "", Result::MATCH);
  expect("", "something", Result::MATCH);
  expect("a|", "", Result::MATCH);
  expect("[]", "a", Result::NO_MATCH);
  expect("[^]", "a", Result::MATCH);
  expect("[^A-Z]+", "AAA", Result::NO_MATCH);
  expect("[^A-Z]+", "aaa", Result::NO_MATCH);
  expect("[^A-Z]+", "aaa", Result::MATCH, true);
  expect(R"(^\D\W\S$)", "a!x", Result::MATCH);
  expect(R"(^\D\W\S$)", "1!x", Result::NO_MATCH);
  expect(R"(^[a-c\d_]+$)", "Ab3_", Result::MATCH);
  expect(R"(^[a-c\d_]+$)", "d", Result::NO_MATCH);
  expect(R"(^\x41\t\n$)", "a\t\n", Result::MATCH);
  expect(".", "\n", Result::NO_MATCH);

  expect(R"(\bAd\b)", "ad", Result::MATCH);
  expect(R"(\bAd\b)", "/ad?track", Result::MATCH);
  expect(R"(\bAd\b)", "_Ad", Result::NO_MATCH);
  expect(R"(\bAd\b)", "/Ad2", Result::NO_MATCH);
  expect(R"(\bAd\b)", "/ad?track", Result::NO_MATCH, true);
  expect(R"(\b)", "", Result::NO_MATCH);
  expect(R"(\B)", "", Result::MATCH);
  expect(R"(Ad\B)", "/Ad_2", Result::MATCH);
  expect(R"(Ad\B)", "/Ad", Result::NO_MATCH);
  expect(R"(^[\b]$)", "\b", Result::MATCH);
}

void failuresAndBounds() {
  for (const auto pattern : {"(", "[a", "[z-a]", "a{2,1}", "a{2", "*a", "a\\", R"(\b?)", R"(\B{2})"}) {
    const auto value = Program::compile(pattern);
    check(!value && value.error() == CompileError::INVALID,
          "Invalid regex must fail compilation");
  }
  for (const auto pattern :
       {R"((a)\1)", "(?=a)", "(?<=a)", "(?i:a)", R"(\p{L})", R"(\u0041)", R"([\B])", "a*?", "a++", R"(\q)"}) {
    const auto value = Program::compile(pattern);
    check(!value && value.error() == CompileError::UNSUPPORTED,
          "Unsupported regex must fail compilation");
  }
  check(!Program::compile(std::string(257, 'a')),
        "Pattern body cap must apply");
  check(!Program::compile("a{257}"), "Explicit repetition cap must apply");
  check(!Program::compile(std::string(17, '(') + "a" + std::string(17, ')')),
        "Parenthesis nesting cap must apply");
  const auto exploded = Program::compile("(a{256}){256}");
  check(!exploded && exploded.error() == CompileError::LIMIT,
        "Expanded repetitions must hit the state cap during compilation");
  const auto emptyExplosion = Program::compile("((a{0}){256}){256}");
  check(!emptyExplosion && emptyExplosion.error() == CompileError::LIMIT,
        "Nullable repeated bodies must consume bounded compiler work");
  check(!Program::compile("a", false, 1),
        "Caller state cap includes accept state");

  auto input = std::string("abc");
  auto program = Program::compile(input);
  check(program.has_value(), "Owning program fixture must compile");
  input.assign("zzz");
  std::uint64_t budget = 1000;
  check(program->match("abc", budget) == Result::MATCH,
        "Program must own its source representation");
  check(program->stateCount() <= dromyuq::regex::MAX_STATES,
        "State count must respect the hard limit");
  check(program->storageBytes() <= 512 * 1024,
        "Persistent state payload must remain bounded");

  const auto copied = *program;
  auto moved = std::move(*program);
  budget = 1000;
  check(copied.match("abc", budget) == Result::MATCH &&
          moved.match("abc", budget) == Result::MATCH,
        "Copied and moved programs retain owning matcher state");
  check(program->match("abc", budget) == Result::INDETERMINATE,
        "A moved-from program cannot access transferred state storage");
  *program = std::move(moved);

  budget = 0;
  check(program->match("abc", budget) == Result::INDETERMINATE && budget == 0,
        "Zero request budget is indeterminate");
  budget = 1;
  check(program->match("abc", budget) == Result::INDETERMINATE && budget == 0,
        "Consumed budget must propagate without becoming no-match");
  budget = 100;
  check(program->match(std::string(17001, 'a'), budget) ==
          Result::INDETERMINATE,
        "Oversize input is indeterminate");
  check(program->match(std::string(1, char(0xFF)), budget) ==
          Result::INDETERMINATE,
        "Non-ASCII input is indeterminate");

  const auto hostile = Program::compile("^(a+)+b$");
  check(hostile.has_value(), "Nested regular repetition remains regular");
  budget = 1000000;
  check(hostile->match(std::string(17000, 'a'), budget) == Result::NO_MATCH,
        "Adversarial nonmatch must complete without backtracking");
  const auto large = Program::compile("(a?){256}b");
  check(large.has_value(), "Large nullable pattern must compile under the cap");
  budget = 100;
  check(large->match(std::string(17000, 'a'), budget) ==
            Result::INDETERMINATE &&
          budget == 0,
        "Shared operation limit must bound hostile closure work");
  budget = 50;
  check(hostile->match(std::string(100, 'a'), budget) == Result::INDETERMINATE,
        "First program exhausts the shared request allowance");
  check(program->match("abc", budget) == Result::INDETERMINATE,
        "A later exception shares the exhausted allowance");
}

} // namespace

int main() {
  semantics();
  failuresAndBounds();
  std::cout << "Bounded ASCII regex semantics and limits passed\n";
}
