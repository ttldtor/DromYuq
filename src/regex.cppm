// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0

module;

#include <array>
#include <cstddef>
#include <cstdint>
#include <expected>
#include <limits>
#include <string_view>
#include <utility>
#include <vector>

export module dromyuq.regex;

export namespace dromyuq::regex {

/// Maximum ASCII regex body length in bytes.
inline constexpr std::size_t MAX_PATTERN_BYTES = 256;
/// Maximum states per compiled program, including the accepting state.
inline constexpr std::size_t MAX_STATES = 4096;
/// Maximum parenthesis nesting depth.
inline constexpr std::size_t MAX_NESTING = 16;
/// Maximum explicit repetition count.
inline constexpr std::size_t MAX_REPEAT = 256;
/// Maximum input length in bytes, matching the network URL bound.
inline constexpr std::size_t MAX_INPUT_BYTES = 17000;

/// A compilation failure, independent of allocation failures.
enum class CompileError { INVALID, UNSUPPORTED, LIMIT };
/// An exhausted request budget cannot establish either matching outcome.
enum class Result { NO_MATCH, MATCH, INDETERMINATE };

/** An immutable, owning ASCII Thompson NFA.
 * Programs retain no references to their source. Matching uses bounded stack
 * storage and does not allocate or recurse. Independent calls are thread-safe.
 */
class Program {
public:
  /// Construct an empty program whose match result is INDETERMINATE.
  Program() = default;
  /** Copy the owning state array.
   * @param other Source program, retaining its original storage.
   */
  Program(const Program &other) = default;
  /** Replace the owning state array with a deep copy.
   * @param other Source program, retaining its original storage.
   * @return This owning program.
   */
  Program &operator=(const Program &other) = default;
  /** Transfer states and leave the source empty.
   * @param other Source program, reset to an empty state.
   */
  Program(Program &&other) noexcept
      : states(std::move(other.states)),
        start(std::exchange(other.start, NONE)) {}
  /** Transfer states and leave the source empty, preserving self-assignment.
   * @param other Source program, reset to an empty state unless it is this.
   * @return This owning program.
   */
  Program &operator=(Program &&other) noexcept {
    if (this != &other) {
      states = std::move(other.states);
      start = std::exchange(other.start, NONE);
    }

    return *this;
  }

  /** Compile a regex body without its slash delimiters or resource modifiers.
   * @param body ASCII pattern. Unsupported constructs are rejected in full.
   * @param matchCase True for case-sensitive matching, false for ASCII folding.
   * @param maxStates Per-program cap, from 1 through MAX_STATES.
   * @return Owning program, or the syntax/support/limit failure category.
   * @throws std::bad_alloc If bounded compiler storage cannot be allocated.
   */
  static std::expected<Program, CompileError>
  compile(std::string_view body, bool matchCase = false,
          std::size_t maxStates = MAX_STATES);

  /** Search an ASCII escaped URL without decoding it.
   * @param input Borrowed ASCII bytes, at most MAX_INPUT_BYTES long.
   * @param budget Shared remaining state-visit budget for the complete request.
   * Every closure visit and consuming-state check deducts one operation.
   * Exhaustion leaves zero and returns INDETERMINATE. Callers must propagate
   * this outcome when an unchecked exception could override a static block.
   * @return Match outcome, or INDETERMINATE on exhausted budget/invalid input.
   */
  Result match(std::string_view input, std::uint64_t &budget) const noexcept;

  /// @return Number of stored states, including the accepting state.
  std::size_t stateCount() const noexcept { return states.size(); }

  /// @return Allocated state payload in bytes, excluding vector object
  /// overhead.
  std::size_t storageBytes() const noexcept {
    return states.capacity() * sizeof(State);
  }

private:
  using Index = std::uint16_t;
  static constexpr Index NONE = std::numeric_limits<Index>::max();
  enum class Op : std::uint8_t {
    CHARACTER,
    SPLIT,
    EMPTY,
    BEGIN,
    END,
    WORD_BOUNDARY,
    NON_WORD_BOUNDARY,
    ACCEPT
  };

  struct State {
    std::array<std::uint64_t, 2> characters{};
    Index next = NONE;
    Index other = NONE;
    Op op = Op::EMPTY;
  };

  class Compiler;
  std::vector<State> states;
  Index start = NONE;
};

} // namespace dromyuq::regex

namespace dromyuq::regex {

namespace {

bool digit(char value) noexcept { return value >= '0' && value <= '9'; }

unsigned char folded(unsigned char value) noexcept {
  return value >= 'A' && value <= 'Z' ? value + ('a' - 'A') : value;
}

bool wordCharacter(unsigned char value) noexcept {
  const auto lower = folded(value);

  return (value >= '0' && value <= '9') || (lower >= 'a' && lower <= 'z') || value == '_';
}

struct Failure {
  CompileError error;
};

} // namespace

class Program::Compiler {
public:
  Compiler(std::string_view body, bool matchCase, std::size_t limit)
      : body(body), matchCase(matchCase), limit(limit) {}

  Program run() {
    const auto root = expression(0);
    if (position != body.size()) {
      throw Failure{CompileError::INVALID};
    }

    const auto accept = addState({{}, NONE, NONE, Op::ACCEPT});
    output.start = emit(root, accept);
    return std::move(output);
  }

private:
  enum class Kind : std::uint8_t { ATOM, CONCAT, ALTERNATE, REPEAT };
  struct Node {
    State atom;
    std::size_t left = 0;
    std::size_t right = 0;
    std::size_t minimum = 0;
    std::size_t maximum = 0;
    bool unlimited = false;
    Kind kind = Kind::ATOM;
  };

  std::string_view body;
  bool matchCase;
  std::size_t limit;
  std::size_t position = 0;
  std::vector<Node> nodes;
  Program output;
  std::size_t emissionWork = 0;

  std::size_t addNode(Node node) {
    if (nodes.size() == MAX_PATTERN_BYTES * 2 + 1) {
      throw Failure{CompileError::LIMIT};
    }

    nodes.push_back(std::move(node));
    return nodes.size() - 1;
  }

  bool take(char value) noexcept {
    if (position == body.size() || body[position] != value) {
      return false;
    }

    ++position;
    return true;
  }

  std::size_t expression(std::size_t depth) {
    auto left = sequence(depth);
    while (take('|')) {
      Node node;
      node.kind = Kind::ALTERNATE;
      node.left = left;
      node.right = sequence(depth);
      left = addNode(node);
    }

    return left;
  }

  std::size_t sequence(std::size_t depth) {
    bool empty = true;
    std::size_t left = 0;
    while (position < body.size() && body[position] != ')' &&
           body[position] != '|') {
      const auto right = quantified(depth);
      if (empty) {
        left = right;
        empty = false;
      } else {
        Node node;
        node.kind = Kind::CONCAT;
        node.left = left;
        node.right = right;
        left = addNode(node);
      }
    }

    return empty ? addNode({}) : left;
  }

  std::size_t number() {
    if (position == body.size() || !digit(body[position])) {
      throw Failure{CompileError::INVALID};
    }

    std::size_t value = 0;
    while (position < body.size() && digit(body[position])) {
      value = value * 10 + static_cast<unsigned>(body[position++] - '0');
      if (value > MAX_REPEAT) {
        throw Failure{CompileError::LIMIT};
      }
    }

    return value;
  }

  std::size_t quantified(std::size_t depth) {
    const auto child = atom(depth);
    if (position == body.size()) {
      return child;
    }

    Node repeat;
    repeat.kind = Kind::REPEAT;
    repeat.left = child;
    if (take('*')) {
      repeat.unlimited = true;
    } else if (take('+')) {
      repeat.minimum = 1;
      repeat.unlimited = true;
    } else if (take('?')) {
      repeat.maximum = 1;
    } else if (take('{')) {
      repeat.minimum = number();
      repeat.maximum = repeat.minimum;
      if (take(',')) {
        repeat.unlimited = position < body.size() && body[position] == '}';
        if (!repeat.unlimited) {
          repeat.maximum = number();
        }
      }

      if (!take('}') ||
          (!repeat.unlimited && repeat.maximum < repeat.minimum)) {
        throw Failure{CompileError::INVALID};
      }
    } else {
      return child;
    }

    // Lazy/capture behavior has no observable effect on Boolean matching, but
    // rejecting lazy/possessive forms keeps this initial grammar explicit.
    if (nodes[child].kind == Kind::ATOM) {
      const auto op = nodes[child].atom.op;

      if (op == Op::BEGIN || op == Op::END || op == Op::WORD_BOUNDARY || op == Op::NON_WORD_BOUNDARY) {
        throw Failure{CompileError::INVALID};
      }
    }

    if (position < body.size() && std::string_view("*+?{").find(
                                    body[position]) != std::string_view::npos) {
      throw Failure{CompileError::UNSUPPORTED};
    }

    return addNode(repeat);
  }

  void set(std::array<std::uint64_t, 2> &bits, unsigned value) const noexcept {
    bits[value / 64] |= std::uint64_t{1} << (value % 64);
    if (!matchCase && value >= 'a' && value <= 'z') {
      const auto upper = value - ('a' - 'A');
      bits[upper / 64] |= std::uint64_t{1} << (upper % 64);
    } else if (!matchCase && value >= 'A' && value <= 'Z') {
      const auto lower = folded(static_cast<unsigned char>(value));
      bits[lower / 64] |= std::uint64_t{1} << (lower % 64);
    }
  }

  struct Character {
    std::array<std::uint64_t, 2> bits{};
    int literal = -1;
  };

  Character character(bool inClass) {
    if (position == body.size()) {
      throw Failure{CompileError::INVALID};
    }

    const auto value = static_cast<unsigned char>(body[position++]);
    Character result;
    if (value != '\\') {
      result.literal = value;
      set(result.bits, value);
      return result;
    }

    if (position == body.size()) {
      throw Failure{CompileError::INVALID};
    }

    const char escape = body[position++];
    if (std::string_view("dDwWsS").find(escape) != std::string_view::npos) {
      for (unsigned byte = 0; byte < 128; ++byte) {
        const bool decimal = byte >= '0' && byte <= '9';
        const bool word = wordCharacter(static_cast<unsigned char>(byte));
        const bool space = byte == ' ' || (byte >= '\t' && byte <= '\r');
        const char lower = static_cast<char>(folded(escape));
        const bool selected = lower == 'd'   ? decimal
                              : lower == 'w' ? word
                                             : space;
        const bool negative = escape >= 'A' && escape <= 'Z';
        if (selected != negative) {
          set(result.bits, byte);
        }
      }

      return result;
    }

    if (escape == 'x') {
      unsigned byte = 0;
      for (unsigned index = 0; index < 2; ++index) {
        if (position == body.size()) {
          throw Failure{CompileError::INVALID};
        }

        const auto digitValue = folded(body[position++]);
        const int hex =
          digitValue >= '0' && digitValue <= '9'   ? digitValue - '0'
          : digitValue >= 'a' && digitValue <= 'f' ? digitValue - 'a' + 10
                                                   : -1;
        if (hex < 0) {
          throw Failure{CompileError::INVALID};
        }
        byte = byte * 16 + hex;
      }

      if (byte > 127) {
        throw Failure{CompileError::UNSUPPORTED};
      }
      result.literal = byte;
    } else {
      switch (escape) {
      case 'n':
        result.literal = '\n';
        break;
      case 'r':
        result.literal = '\r';
        break;
      case 't':
        result.literal = '\t';
        break;
      case 'f':
        result.literal = '\f';
        break;
      case 'v':
        result.literal = '\v';
        break;
      case 'b':
        if (!inClass) {
          throw Failure{CompileError::UNSUPPORTED};
        }
        result.literal = '\b';
        break;
      default:
        if (std::string_view("^$\\.*+?()[]{}|/-").find(escape) ==
            std::string_view::npos) {
          throw Failure{CompileError::UNSUPPORTED};
        }
        result.literal = static_cast<unsigned char>(escape);
      }
    }

    set(result.bits, result.literal);
    return result;
  }

  std::size_t atom(std::size_t depth) {
    Node node;
    if (take('(')) {
      if (depth == MAX_NESTING) {
        throw Failure{CompileError::LIMIT};
      }

      if (take('?') && !take(':')) {
        throw Failure{CompileError::UNSUPPORTED};
      }

      const auto child = expression(depth + 1);
      if (!take(')')) {
        throw Failure{CompileError::INVALID};
      }

      return child;
    }

    if (take('^')) {
      node.atom.op = Op::BEGIN;
    } else if (take('$')) {
      node.atom.op = Op::END;
    } else if (body.substr(position).starts_with("\\b")) {
      position += 2;
      node.atom.op = Op::WORD_BOUNDARY;
    } else if (body.substr(position).starts_with("\\B")) {
      position += 2;
      node.atom.op = Op::NON_WORD_BOUNDARY;
    } else if (take('.')) {
      node.atom.op = Op::CHARACTER;
      node.atom.characters = {~std::uint64_t{0}, ~std::uint64_t{0}};
      node.atom.characters[0] &=
        ~((std::uint64_t{1} << '\n') | (std::uint64_t{1} << '\r'));
    } else if (take('[')) {
      node.atom.op = Op::CHARACTER;
      const bool negative = take('^');
      while (position < body.size() && body[position] != ']') {
        const auto first = character(true);
        if (position + 1 < body.size() && body[position] == '-' &&
            body[position + 1] != ']') {
          ++position;
          const auto last = character(true);
          if (first.literal < 0 || last.literal < first.literal) {
            throw Failure{CompileError::INVALID};
          }

          for (int value = first.literal; value <= last.literal; ++value) {
            set(node.atom.characters, value);
          }
        } else {
          node.atom.characters[0] |= first.bits[0];
          node.atom.characters[1] |= first.bits[1];
        }
      }

      if (!take(']')) {
        throw Failure{CompileError::INVALID};
      }
      if (negative) {
        node.atom.characters[0] = ~node.atom.characters[0];
        node.atom.characters[1] = ~node.atom.characters[1];
      }
    } else {
      if (position == body.size() ||
          std::string_view("*+?{}]").find(body[position]) !=
            std::string_view::npos) {
        throw Failure{CompileError::INVALID};
      }

      node.atom.op = Op::CHARACTER;
      node.atom.characters = character(false).bits;
    }

    return addNode(node);
  }

  Index addState(State state) {
    if (output.states.size() == limit) {
      throw Failure{CompileError::LIMIT};
    }

    output.states.push_back(state);
    return static_cast<Index>(output.states.size() - 1);
  }

  Index emit(std::size_t index, Index next) {
    // Empty repeated bodies must also consume compiler work even when they
    // emit no states. Nested {0} expressions cannot bypass the state cap.
    if (++emissionWork > MAX_STATES * 4) {
      throw Failure{CompileError::LIMIT};
    }

    const auto &node = nodes[index];
    if (node.kind == Kind::ATOM) {
      auto state = node.atom;
      state.next = next;
      return addState(state);
    }
    if (node.kind == Kind::CONCAT) {
      return emit(node.left, emit(node.right, next));
    }
    if (node.kind == Kind::ALTERNATE) {
      const auto left = emit(node.left, next);
      const auto right = emit(node.right, next);
      return addState({{}, left, right, Op::SPLIT});
    }

    auto tail = next;
    if (node.unlimited) {
      const auto split = addState({{}, NONE, next, Op::SPLIT});
      const auto child = emit(node.left, split);
      output.states[split].next = child;
      tail = split;
    } else {
      for (auto count = node.maximum; count > node.minimum; --count) {
        const auto child = emit(node.left, tail);
        tail = addState({{}, child, tail, Op::SPLIT});
      }
    }

    for (std::size_t count = 0; count < node.minimum; ++count) {
      tail = emit(node.left, tail);
    }

    return tail;
  }
};

std::expected<Program, CompileError>
Program::compile(std::string_view body, bool matchCase, std::size_t maxStates) {
  if (body.size() > MAX_PATTERN_BYTES || maxStates == 0 ||
      maxStates > MAX_STATES) {
    return std::unexpected(CompileError::LIMIT);
  }

  for (const unsigned char value : body) {
    if (value > 127 || value == '\n' || value == '\r') {
      return std::unexpected(CompileError::UNSUPPORTED);
    }
  }

  try {
    return Compiler(body, matchCase, maxStates).run();
  } catch (const Failure &failure) {
    return std::unexpected(failure.error);
  }
}

Result Program::match(std::string_view input,
                      std::uint64_t &budget) const noexcept {
  if (start >= states.size() || input.size() > MAX_INPUT_BYTES) {
    return Result::INDETERMINATE;
  }

  for (const unsigned char value : input) {
    if (value > 127) {
      return Result::INDETERMINATE;
    }
  }

  // Each position shares a visited set across all seeds and the search-start
  // injection. Every state enters closure once, including nullable loops.
  std::array<Index, MAX_STATES> first{};
  std::array<Index, MAX_STATES> second{};
  auto *current = &first;
  auto *next = &second;
  std::array<Index, MAX_STATES> stack{};
  std::array<std::uint32_t, MAX_STATES> seen{};
  std::uint32_t generation = 1;
  std::size_t currentCount = 0;

  const auto charge = [&]() noexcept {
    if (budget == 0) {
      return false;
    }
    --budget;
    return true;
  };

  const auto closure = [&](Index seed, std::size_t position,
                           std::array<Index, MAX_STATES> &destination,
                           std::size_t &count) noexcept {
    std::size_t pending = 0;
    const auto enqueue = [&](Index index) noexcept {
      if (seen[index] != generation) {
        seen[index] = generation;
        stack[pending++] = index;
      }
    };

    enqueue(seed);
    while (pending != 0) {
      if (!charge()) {
        return false;
      }

      const auto index = stack[--pending];
      const auto &state = states[index];
      switch (state.op) {
      case Op::SPLIT:
        enqueue(state.other);
        enqueue(state.next);
        break;
      case Op::EMPTY:
        enqueue(state.next);
        break;
      case Op::BEGIN:
        if (position == 0) {
          enqueue(state.next);
        }
        break;
      case Op::END:
        if (position == input.size()) {
          enqueue(state.next);
        }
        break;
      case Op::WORD_BOUNDARY:
      case Op::NON_WORD_BOUNDARY: {
        const bool left = position > 0 && wordCharacter(static_cast<unsigned char>(input[position - 1]));
        const bool right = position < input.size() && wordCharacter(static_cast<unsigned char>(input[position]));
        const bool boundary = left != right;

        if (boundary == (state.op == Op::WORD_BOUNDARY)) {
          enqueue(state.next);
        }

        break;
      }
      case Op::CHARACTER:
      case Op::ACCEPT:
        destination[count++] = index;
        break;
      }
    }

    return true;
  };

  for (std::size_t position = 0; position <= input.size(); ++position) {
    if (!closure(start, position, *current, currentCount)) {
      return Result::INDETERMINATE;
    }

    for (std::size_t index = 0; index < currentCount; ++index) {
      if (states[(*current)[index]].op == Op::ACCEPT) {
        return Result::MATCH;
      }
    }

    if (position == input.size()) {
      return Result::NO_MATCH;
    }

    ++generation;
    std::size_t nextCount = 0;
    const auto byte = static_cast<unsigned char>(input[position]);
    for (std::size_t index = 0; index < currentCount; ++index) {
      if (!charge()) {
        return Result::INDETERMINATE;
      }

      const auto &state = states[(*current)[index]];
      if ((state.characters[byte / 64] & (std::uint64_t{1} << (byte % 64))) !=
            0 &&
          !closure(state.next, position + 1, *next, nextCount)) {
        return Result::INDETERMINATE;
      }
    }

    std::swap(current, next);
    currentCount = nextCount;
  }

  return Result::NO_MATCH;
}

} // namespace dromyuq::regex
