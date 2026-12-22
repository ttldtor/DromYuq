// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["CosmeticFilters"];

const { classes: Cc, interfaces: Ci, utils: Cu } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
const { HostnameScopes } = Cu.import("chrome://dromyuq/content/hostname-scopes.jsm", {});
const { ProceduralText } = Cu.import("chrome://dromyuq/content/procedural-text.jsm", {});
const { ProceduralXPath } = Cu.import("chrome://dromyuq/content/procedural-xpath.jsm", {});

const MAX_RULES = 32768;
const MAX_SELECTOR_BYTES = 4096;
const MAX_TEXT_SUBJECT_LENGTH = 256;
const MAX_TEXT_ARGUMENT_LENGTH = 512;
const MAX_ANCHORED_ALTERNATIVES = 32;
const MAX_HAS_LEVELS = 4;
const HAS_OPERATOR = ":has(";
const TEXT_OPERATOR = ":has-text(";
const MIN_LENGTH_OPERATOR = ":min-text-length(";
const XPATH_OPERATOR = ":xpath(";
const UPWARD_OPERATOR = ":upward(";
const PATH_OPERATOR = ":matches-path(";
const ATTRIBUTE_OPERATOR = ":matches-attr(";
const COMPUTED_STYLE_OPERATOR = ":matches-css(";
const STYLESHEET_PROPERTIES_OPERATOR = ":-abp-properties(";
const MAX_STYLESHEET_PATTERN_PARTS = 8;
const BEFORE_CONTENT_OPERATOR = ":matches-css-before(";
const AFTER_CONTENT_OPERATOR = ":matches-css-after(";
// Display and used dimensions depend on our owned display:none and need separate measurement semantics.
const COMPUTED_STYLE_PROPERTIES = new Set(["position", "visibility", "opacity", "z-index", "background-image"]);
const MAX_UPWARD_DISTANCE = 255;
const STYLE_OPERATOR = ":style(";
const REMOVE_OPERATOR = ":remove(";
const REMOVE_ATTR_OPERATOR = ":remove-attr(";
const REMOVE_CLASS_OPERATOR = ":remove-class(";
const MAX_ACTION_NAME_LENGTH = 128;
const STYLE_FUNCTIONS = new Set([
  "calc", "min", "max", "clamp", "rgb", "rgba", "hsl", "hsla",
  "matrix", "matrix3d", "perspective", "rotate", "rotatex", "rotatey", "rotatez", "rotate3d",
  "scale", "scalex", "scaley", "scalez", "scale3d", "skew", "skewx", "skewy",
  "translate", "translatex", "translatey", "translatez", "translate3d",
]);
const TEXT_LENGTH_UPPER_BOUND = 0x7FFFFFFF;
const MAX_TOTAL_SELECTOR_BYTES = 2 * 1024 * 1024;
const MAX_DOMAINS = 64;
const MAX_EXPANDED_DOMAINS = 320;
const MAX_EXPANDED_MEMBERSHIPS = 4096;
const MAX_SHEET_URI_BYTES = 96 * 1024;
const MAX_CACHE_ENTRIES = 32;
const MAX_CACHE_BYTES = 8 * 1024 * 1024;
const SHEET_PREFIX = "data:text/css;charset=utf-8,";
const HIDE_DECLARATION = "{display:none!important;}\n";
const DOCUMENT_TOPIC = "document-element-inserted";
const ENTITY_SUFFIX = HostnameScopes.entitySuffix;

let active = null;
let cosmeticPolicy = null;
let reportEffect = null;
// These are also the bits returned by dromyuqCosmeticExceptions.
const GENERIC = 1;
const SPECIFIC = 2;
const ALL_HIDING = GENERIC | SPECIFIC;
let observing = false;
let documents = new WeakMap();
const live = new Set();
const cache = new Map();
let cacheBytes = 0;

function selectorBytes(selector) {
  // The importer only supplies UTF-8 already validated by the native parser.
  return encodeURIComponent(selector).replace(/%[0-9A-F]{2}/g, "x").length;
}

function isSafeSelector(selector, simple = false, compound = false) {
  if (!selector || /[\x00-\x1F\x7F]/.test(selector)) {
    return false;
  }
  let quote = "";
  let escaped = false;
  let attribute = false;
  for (let index = 0; index < selector.length; ++index) {
    const character = selector.charAt(index);
    // Quoted and escaped punctuation cannot delimit the surrounding rule.
    if (!quote && !escaped && ("{};@".includes(character) || (simple && ":,".includes(character)) ||
        (character === "/" && selector.charAt(index + 1) === "*"))) {
      return false;
    }
    if (!quote && !escaped && compound && !attribute && " >+~|".includes(character)) {
      return false;
    }
    if (escaped) {
      escaped = false;
    } else if (character === "\\") {
      escaped = true;
    } else if (quote) {
      if (character === quote) {
        quote = "";
      }
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === "[") {
      attribute = true;
    } else if (character === "]") {
      attribute = false;
    }
  }
  return !quote && !escaped;
}

function isValidSelector(fragment, selector) {
  try {
    fragment.querySelector(selector);
    return true;
  } catch (error) {
    return false;
  }
}

function parseTextArgument(argument) {
  if (!argument || /[\x00-\x1F\x7F]/.test(argument)) {
    return null;
  }
  const quote = argument.charAt(0);
  let needle = argument;
  if (quote === '"' || quote === "'") {
    if (argument.length < 2 || !argument.endsWith(quote)) {
      return null;
    }
    needle = "";
    for (let index = 1; index < argument.length - 1; ++index) {
      const character = argument.charAt(index);
      if (character === quote) {
        return null;
      }
      if (character !== "\\") {
        needle += character;
        continue;
      }
      const escaped = argument.charAt(++index);
      if (index >= argument.length - 1 || (escaped !== quote && escaped !== "\\")) {
        return null;
      }
      needle += escaped;
    }
  } else if (!argument.startsWith("/") && /[(),"'\\]/.test(argument)) {
    return null;
  }
  return needle;
}

function parseTextRegex(argument) {
  let escaped = false;
  let inClass = false;
  for (let index = 1; index < argument.length; ++index) {
    const character = argument.charAt(index);
    if (escaped) {
      escaped = false;
    } else if (character === "\\") {
      escaped = true;
    } else if (character === "[") {
      inClass = true;
    } else if (character === "]") {
      inClass = false;
    } else if (character === "/" && !inClass) {
      const flags = argument.slice(index + 1);
      return flags === "" || flags === "i" ?
        { pattern: argument.slice(1, index), ignoreCase: flags === "i" } : null;
    }
  }
  return null;
}

function parseQuotedContentAlternatives({pattern, ignoreCase}) {
  const leading = "^\\s*", trailing = "\\s*$";
  if (ignoreCase || !pattern.startsWith(leading) || !pattern.endsWith(trailing)) return null;
  const quoted = pattern.slice(leading.length, -trailing.length);
  const first = quoted.startsWith('\\"') ? 2 : quoted.startsWith('"') ? 1 : 0;
  const last = quoted.endsWith('\\"') ? 2 : quoted.endsWith('"') ? 1 : 0;
  if (!first || !last) return null;
  const group = quoted.slice(first, -last);
  const opening = group.startsWith("(?:") ? 3 : group.startsWith("(") ? 1 : 0;
  if (!opening || !group.endsWith(")")) return null;
  const choices = group.slice(opening, -1).split("|");
  if (choices.length > MAX_ANCHORED_ALTERNATIVES) return null;
  const branches = [];
  let unicode = false;
  for (const choice of choices) {
    const tail = choice.endsWith(".+");
    const literal = tail ? choice.slice(0, -2) : choice;
    if (!literal) return null;
    for (let index = 0; index < literal.length; ++index) {
      const character = literal.charAt(index), code = literal.charCodeAt(index);
      if (code < 0x20 || code === 0x7F || code === 0x2028 || code === 0x2029 ||
          '^$.*+?()[]{}\\"'.includes(character)) return null;
      unicode = unicode || code > 0x7F;
    }
    branches.push({literal, tail});
  }
  // Preserve every previously supported ASCII native pattern, including matches across CSSOM string lists.
  // Matching normalizes only the delimiters; exact exceptions retain the original expression spelling.
  return unicode ? {branches, source: pattern} : null;
}

function parseExactUnicodeAlternatives(pattern) {
  const group = /^\^\(\?:([^()]+)\)\$$/.exec(pattern);
  if (!group) {
    return null;
  }

  const values = [];
  for (const alternative of group[1].split("|")) {
    const choice = /^([^\^$.*+?()[\]{}\\]*)(?:\[([^\[\]\\^\-\uD800-\uDFFF]+)\]([^\^$.*+?()[\]{}\\]*))?$/.exec(alternative);
    if (!choice || !alternative) {
      return null;
    }
    const [, prefix, characters, suffix] = choice;
    if (values.length + (characters ? characters.length : 1) > MAX_ANCHORED_ALTERNATIVES) {
      return null;
    }
    if (!characters) {
      values.push(prefix);
      continue;
    }
    for (const character of characters) {
      values.push(prefix + character + suffix);
    }
  }
  // Preserve the expression identity for exceptions across equivalent expansions.
  return { values, longest: Math.max(...values.map(value => value.length)), exact: true, source: pattern };
}

function parseWhitespaceAlternatives({ pattern, ignoreCase }) {
  if (ignoreCase) return null;
  const wrapped = /^\^\\s\*\((?:\?:)?(.+)\)\\s\*\$$/.exec(pattern);
  if (!wrapped) return null;
  const alternatives = parseExactUnicodeAlternatives("^(?:" + wrapped[1] + ")$");
  if (!alternatives || alternatives.values.some(value => !value || /\s/.test(value))) return null;
  return { alternatives: { ...alternatives, whitespace: true, source: pattern } };
}

function parseUnicodeAlternatives({ pattern, ignoreCase }) {
  if (!ignoreCase && pattern.startsWith("^")) {
    const alternatives = parseExactUnicodeAlternatives(pattern);
    return alternatives ? { alternatives } : null;
  }
  const padded = /^\((?:\?:)?(.+)\)\[\\u200b-\\u200d\\ufeff\]\*\$$/i.exec(pattern);
  const choices = padded ? padded[1] : pattern;
  if (ignoreCase || /[\\^$.*+?()[\]{}]/.test(choices)) {
    return null;
  }
  const values = choices.split("|");
  if (values.some(value => !value)) {
    return null;
  }
  const longest = Math.max(...values.map(value => value.length));
  return { alternatives: { values, longest, padded: Boolean(padded) } };
}

function selectorTokenAt(selector, operator, topLevel = false, minimumIndex = 0) {
  let quote = "";
  let attribute = false;
  let depth = 0;
  for (let index = 0; index < selector.length; ++index) {
    const character = selector.charAt(index);
    if (character === "\\") {
      ++index;
    } else if (quote) {
      if (character === quote) {
        quote = "";
      }
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === "[") {
      attribute = true;
    } else if (character === "]") {
      attribute = false;
    } else if (!attribute) {
      if (index >= minimumIndex && (!topLevel || depth === 0) && character === operator.charAt(0) &&
          selector.startsWith(operator, index)) {
        return index;
      }
      if (character === "(") {
        ++depth;
      } else if (character === ")") {
        --depth;
      }
    }
  }
  return -1;
}

function isTextSubject(fragment, subject, compound = false) {
  return subject === subject.trim() && subject.length <= MAX_TEXT_SUBJECT_LENGTH &&
    isSafeSelector(subject, true, compound) && isValidSelector(fragment, subject);
}

function parseTextRelation(fragment, relative, level = 1, scopedDescendant = false) {
  const direct = relative.startsWith(">");
  const selector = direct ? relative.slice(1).trim() : relative;
  const child = selectorTokenAt(selector, ">", true);
  const descendant = direct || child >= 0 ? selectorTokenAt(selector, " ", true) : -1;
  const separator = descendant >= 0 && (child < 0 || descendant < child) ? descendant : child;
  const subject = separator < 0 ? selector : selector.slice(0, separator).trimEnd();
  const lastChild = ":last-child";
  const structuralSubject = subject.endsWith(lastChild) ? subject.slice(0, -lastChild.length) : subject;
  if (subject.length > MAX_TEXT_SUBJECT_LENGTH || !isTextSubject(fragment, structuralSubject, direct || scopedDescendant) ||
      (structuralSubject !== subject && !isValidSelector(fragment, subject))) {
    return null;
  }
  if (separator < 0) {
    return { subject, direct };
  }
  if (level >= MAX_HAS_LEVELS) {
    return null;
  }
  const remainder = selector.slice(separator).trimStart();
  // A compound prevents matches() from using an ancestor outside the selected child.
  const relation = parseTextRelation(fragment, remainder, level + 1, !remainder.startsWith(">"));
  return relation ? { subject, direct, relation } : null;
}

function parseTextSelector(selector, fragment, operator, separator) {
  if (separator <= 0) {
    return null;
  }
  const prefix = selector.slice(0, separator);
  const relationAt = selectorTokenAt(prefix, HAS_OPERATOR);
  const nested = relationAt >= 0;
  const suffix = selector.slice(separator);
  const siblingAt = !nested && operator === TEXT_OPERATOR ? selectorTokenAt(suffix, "+", true) : -1;
  const predicate = siblingAt < 0 ? selector : selector.slice(0, separator + siblingAt).trimEnd();
  if (!predicate.endsWith(")") || (nested && operator !== TEXT_OPERATOR)) {
    return null;
  }
  const textSelector = nested ? predicate.slice(0, -1).trimEnd() : predicate;
  if (!textSelector.endsWith(")")) {
    return null;
  }
  let subject = nested ? prefix.slice(0, relationAt) : prefix;
  const trimmedSubject = subject.trimEnd();
  if (!nested && operator === TEXT_OPERATOR && trimmedSubject &&
      selectorTokenAt(trimmedSubject, ">", true, trimmedSubject.length - 1) === trimmedSubject.length - 1) {
    subject = subject.trimEnd() + " *";
  }
  if (!isTextSubject(fragment, subject)) {
    return null;
  }
  const rule = { subject };
  if (siblingAt >= 0) {
    const sibling = suffix.slice(siblingAt + 1).trim();
    if (!isTextSubject(fragment, sibling, true)) {
      return null;
    }
    rule.sibling = sibling;
  }
  if (nested) {
    const relative = prefix.slice(relationAt + HAS_OPERATOR.length).trim();
    if (relative) {
      const relation = parseTextRelation(fragment, relative);
      if (!relation) {
        return null;
      }
      rule.relation = relation;
    }
  }

  const argument = textSelector.slice(separator + operator.length, -1).trim();
  if (argument.length > MAX_TEXT_ARGUMENT_LENGTH) {
    return null;
  }
  if (operator === MIN_LENGTH_OPERATOR) {
    const minimum = Number(argument);
    return /^\d+$/.test(argument) && minimum < TEXT_LENGTH_UPPER_BOUND ?
      { ...rule, minimum } : null;
  }
  const needle = parseTextArgument(argument);
  if (needle === null) {
    return null;
  }
  // uBO only treats a slash-delimited needle with a nonempty body as regex.
  if (needle.startsWith("/") && needle.lastIndexOf("/") > 1) {
    const regex = parseTextRegex(needle);
    if (!regex) {
      return null;
    }
    const whitespace = parseWhitespaceAlternatives(regex);
    if (whitespace) return { ...rule, ...whitespace };
    const unicode = /[^\x00-\x7F]|\\u200b/i.test(regex.pattern);
    const predicate = unicode ? parseUnicodeAlternatives(regex) : { regex };
    return predicate ? { ...rule, ...predicate } : null;
  }
  return { ...rule, needle };
}

function parseAdjacentRelation(relative, fragment) {
  const selector = relative.slice(1).trim();
  const separator = selectorTokenAt(selector, " ", true);
  const subject = separator < 0 ? selector : selector.slice(0, separator);
  if (!isTextSubject(fragment, subject, true)) {
    return null;
  }

  if (separator < 0) {
    return { subject, adjacent: true };
  }

  const descendant = selector.slice(separator + 1).trim();
  const negation = ":not(";
  const position = selectorTokenAt(descendant, negation, true);
  const valid = position < 0 ? isTextSubject(fragment, descendant, true) :
    descendant.endsWith(")") && descendant.length <= MAX_TEXT_SUBJECT_LENGTH &&
    isTextSubject(fragment, descendant.slice(0, position), true) &&
    isTextSubject(fragment, descendant.slice(position + negation.length, -1), true) &&
    isValidSelector(fragment, descendant);
  return valid ? { subject, adjacent: true, relation: { subject: descendant, direct: false } } : null;
}

function parseHasRelation(relative, fragment, level) {
  if (relative.startsWith("+")) {
    return parseAdjacentRelation(relative, fragment);
  }
  const direct = relative.startsWith(">");
  const selector = direct ? relative.slice(1).trim() : relative;
  const position = selectorTokenAt(selector, HAS_OPERATOR, true);
  const subject = position < 0 ? selector : selector.slice(0, position);
  if (!isTextSubject(fragment, subject, true)) {
    return null;
  }
  if (position < 0) {
    return { subject, direct };
  }
  if (level >= MAX_HAS_LEVELS || !selector.endsWith(")")) {
    return null;
  }
  const relation = parseHasRelation(
    selector.slice(position + HAS_OPERATOR.length, -1).trim(), fragment, level + 1);
  return relation ? { subject, direct, relation } : null;
}

function parseNestedHas(selector, fragment, allowChildChain = false) {
  const position = selectorTokenAt(selector, HAS_OPERATOR, true);
  const subject = selector.slice(0, position);
  if (position <= 0 || !selector.endsWith(")") || !isTextSubject(fragment, subject)) {
    return null;
  }
  const relative = selector.slice(position + HAS_OPERATOR.length, -1).trim();
  const relation = parseHasRelation(relative, fragment, 1) ||
    (allowChildChain && relative.startsWith(">") ? parseTextRelation(fragment, relative) : null);
  return relation ? { subject, relation } : null;
}

function parseHasConjunction(selector, fragment) {
  const first = selectorTokenAt(selector, HAS_OPERATOR, true);
  if (first <= 0) {
    return null;
  }
  const second = selectorTokenAt(selector, HAS_OPERATOR, true, first + HAS_OPERATOR.length);
  if (second < 0 || selector.charAt(second - 1) !== ")") {
    return null;
  }
  const left = selector.slice(0, second);
  const right = selector.slice(0, first) + selector.slice(second);
  const leftText = selectorTokenAt(left, TEXT_OPERATOR);
  const rightText = selectorTokenAt(right, TEXT_OPERATOR);
  if ((leftText < 0) === (rightText < 0)) {
    return null;
  }
  const structuralFirst = leftText < 0;
  const structural = parseNestedHas(structuralFirst ? left : right, fragment);
  const text = parseTextSelector(structuralFirst ? right : left, fragment, TEXT_OPERATOR,
                                 structuralFirst ? rightText : leftText);
  if (!structural || !text || text.sibling) {
    return null;
  }
  // Selector identity retains the original clause order for exact exceptions.
  return { ...text, requiredRelation: structural.relation, structuralFirst };
}

function styleDeclarations(source, declaration) {
  // Keep imported styles declarative. CSS functions with resource lookups,
  // deferred substitution, or legacy bindings must never reach a user sheet.
  if (/[\\{}@\x00-\x1F\x7F]|\/\*|\*\/|\/\//.test(source)) {
    return null;
  }
  const tokens = /"[^"]*"|'[^']*'|([a-z_-][a-z0-9_-]*)(?=\()|;|["']/gi;
  const properties = [];
  let start = 0;
  let token;
  while ((token = tokens.exec(source))) {
    if (token[1] && !STYLE_FUNCTIONS.has(token[1].toLowerCase())) {
      return null;
    }
    if (token[0] === '"' || token[0] === "'") {
      return null;
    }
    if (token[0] === ";") {
      properties.push(source.slice(start, token.index));
      start = tokens.lastIndex;
    }
  }
  properties.push(source.slice(start));
  for (const property of properties) {
    if (!property.trim()) {
      continue;
    }
    const name = /^([a-z][a-z0-9-]*|-[a-z][a-z0-9-]*)\s*:/i.exec(property.trim());
    if (!name || /^(?:-moz-binding|behavior)$/i.test(name[1])) {
      return null;
    }
    declaration.cssText = property;
    if (!declaration.cssText) {
      return null;
    }
  }
  declaration.cssText = source;
  return declaration.cssText || null;
}

function parseAction(selector, position, operator, marker, domains, fragment, declaration) {
  let subject = selector.slice(0, position).trim();
  const end = operator === "{" ? "}" : ")";
  const value = selector.slice(position + operator.length, -1).trim();
  const removal = (operator === REMOVE_OPERATOR && !value) ||
    (operator === "{" && /^remove\s*:\s*true\s*;?$/.test(value));
  const isAttributeRemoval = operator === REMOVE_ATTR_OPERATOR;
  const isClassRemoval = operator === REMOVE_CLASS_OPERATOR;
  let watchedAttribute;
  if (isClassRemoval) {
    const watchAt = Math.max(selectorTokenAt(subject, ":watch-attr(", true),
                             selectorTokenAt(subject, ":watch-attrs(", true));
    if (watchAt >= 0) {
      const watch = /^:watch-attrs?\(\s*([A-Za-z_][A-Za-z0-9_.:-]{0,63})\s*\)$/
        .exec(subject.slice(watchAt));
      if (!watch) return null;
      // The existing observer already watches all attributes in the document.
      watchedAttribute = watch[1];
      subject = subject.slice(0, watchAt);
      if (!isTextSubject(fragment, subject)) return null;
    }
  }
  let edit;
  if (isAttributeRemoval || isClassRemoval) {
    const name = parseTextArgument(value);
    const validName = isAttributeRemoval ? /^[a-z_][a-z0-9_.:-]*$/i : /^-?[a-z_][a-z0-9_-]*$/i;
    if (!name || name.length > MAX_ACTION_NAME_LENGTH || !validName.test(name)) {
      return null;
    }
    // Upstream exceptions distinguish the spelling of otherwise equivalent action arguments.
    edit = { attribute: isAttributeRemoval, name, source: value };
    if (watchedAttribute) edit.watchedAttribute = watchedAttribute;
  }
  const action = edit ? { edit } : { remove: true };
  const alias = ":-abp-contains(";
  const aliasAt = subject.includes(alias) ? selectorTokenAt(subject, alias, true) : -1;
  const normalized = aliasAt < 0 ? subject : subject.slice(0, aliasAt) + TEXT_OPERATOR +
    subject.slice(aliasAt + alias.length);
  const textAt = normalized.includes(TEXT_OPERATOR) ? selectorTokenAt(normalized, TEXT_OPERATOR, true) : -1;
  if ((removal || edit) && selector.endsWith(end) && textAt > 0 && !marker.includes("$") &&
      (domains.limit || domains.positive.length)) {
    const bytes = selectorBytes(selector);
    if (bytes > MAX_SELECTOR_BYTES || domains.limit) {
      return { limit: true };
    }
    const procedural = parseTextSelector(normalized, fragment, TEXT_OPERATOR, textAt);
    if (!procedural || procedural.relation || procedural.sibling) {
      return null;
    }
    return { domains, selector: { ...procedural, ...action }, bytes, exception: marker.includes("@") };
  }
  if (marker.includes("?") || !selector.endsWith(end) ||
      (marker.includes("$") && operator !== "{") ||
      (!domains.limit && !domains.positive.length) ||
      !isSafeSelector(subject) || !isValidSelector(fragment, subject)) {
    return null;
  }
  const bytes = selectorBytes(selector);
  if (bytes > MAX_SELECTOR_BYTES || domains.limit) {
    return { limit: true };
  }
  const exception = marker.includes("@");
  if (removal || edit) {
    return { domains, selector: { subject, ...action }, bytes, exception };
  }
  if (operator === REMOVE_OPERATOR) {
    return null;
  }
  const style = styleDeclarations(value, declaration);
  return style ? { domains, selector: { subject, style }, bytes, exception } : null;
}

function flattenNestedTextHas(selector, fragment) {
  if (!selector.endsWith(")))")) {
    return null;
  }
  const outer = selectorTokenAt(selector, HAS_OPERATOR, true);
  if (outer < 0) {
    return null;
  }
  const offset = outer + HAS_OPERATOR.length;
  const outerBody = selector.slice(offset).trimStart();
  const inner = selectorTokenAt(outerBody, HAS_OPERATOR, true);
  if (!outerBody.startsWith(">") || inner < 0) {
    return null;
  }
  const direct = outerBody.slice(1, inner).trim();
  const innerBody = outerBody.slice(inner + HAS_OPERATOR.length);
  const text = selectorTokenAt(innerBody, TEXT_OPERATOR, true);
  if (text < 0) {
    return null;
  }
  const descendant = innerBody.slice(0, text).trim();
  if (!isTextSubject(fragment, direct, true) || !isTextSubject(fragment, descendant, true)) {
    return null;
  }
  // Existing relation evaluation can traverse the same two bounded steps.
  return selector.slice(0, offset) + ">" + direct + " " + descendant + innerBody.slice(text, -1);
}

function parseUpward(selector, position, fragment) {
  if (!selector.endsWith(")")) {
    return null;
  }
  const subject = selector.slice(0, position).trimEnd();
  const argument = selector.slice(position + UPWARD_OPERATOR.length, -1).trim();
  let upward;
  if (/^\d+$/.test(argument)) {
    upward = Number(argument);
    if (upward < 1 || upward > MAX_UPWARD_DISTANCE) {
      return null;
    }
  } else {
    if (!isTextSubject(fragment, argument)) {
      return null;
    }
    upward = argument;
  }
  const textAt = selectorTokenAt(subject, TEXT_OPERATOR, true);
  const lengthAt = selectorTokenAt(subject, MIN_LENGTH_OPERATOR, true);
  const predicate = textAt >= 0 ? parseTextSelector(subject, fragment, TEXT_OPERATOR, textAt) :
    lengthAt >= 0 ? parseTextSelector(subject, fragment, MIN_LENGTH_OPERATOR, lengthAt) :
    isTextSubject(fragment, subject) ? { subject } : null;
  return predicate && !predicate.sibling ? { ...predicate, upward } : null;
}

function parsePathSelector(selector, fragment) {
  const negated = selector.startsWith(":not(" + PATH_OPERATOR);
  const leading = negated || selector.startsWith(PATH_OPERATOR);
  const position = negated ? ":not(".length : selectorTokenAt(selector, PATH_OPERATOR, true);
  if (position < 0) return null;
  const start = position + PATH_OPERATOR.length;
  let depth = 1, escaped = false, inClass = false;
  const first = selector.slice(start).trimStart().charAt(0);
  let quote = first === '"' || first === "'" ? first : "";
  let quoteStarted = false, end = -1;
  for (let index = start; index < selector.length; ++index) {
    const character = selector[index];
    if (escaped) { escaped = false; continue; }
    if (character === "\\") { escaped = true; continue; }
    if (quote) {
      if (character === quote) {
        if (quoteStarted) quote = "";
        else quoteStarted = true;
      }
      continue;
    }
    if (first === "/") {
      if (character === "[") inClass = true;
      if (character === "]") inClass = false;
    }
    if (inClass) continue;
    if (character === "(") depth++;
    if (character === ")" && --depth === 0) { end = index; break; }
  }
  if (end < 0 || (negated && selector[end + 1] !== ")")) return null;
  const subject = (leading ? selector.slice(end + (negated ? 2 : 1)) : selector.slice(0, position)).trim();
  if (!leading && end !== selector.length - 1) return null;
  const structural = isTextSubject(fragment, subject) ? { subject } :
    leading ? parseNestedHas(subject, fragment, true) : null;
  if (!structural) return null;
  const argument = selector.slice(start, end).trim();
  if (argument.length > MAX_TEXT_ARGUMENT_LENGTH) return null;
  const decoded = argument === "" ? "" : parseTextArgument(argument);
  if (decoded === null) return null;
  let needle = "";
  try {
    for (const character of decoded) {
      needle += character.charCodeAt(0) > 127 ? encodeURIComponent(character) : character;
    }
  } catch (_) { return null; }
  if (needle.length > MAX_TEXT_ARGUMENT_LENGTH) return null;
  const regexForm = /^\/(.+)\/([imu]*)$/.exec(needle);
  const regex = regexForm ? parseTextRegex(needle) : null;
  if (regexForm && !regex) return null;
  return { ...structural, path: regex ? { regex, negated } : { needle, negated } };
}

function parseAttributePredicate(value, name, wholeQuoted = false) {
  if (value.length > MAX_TEXT_ARGUMENT_LENGTH) return null;
  const decoded = value === "" ? "" : parseTextArgument(value);
  if (decoded === null) return null;
  const form = /^\/(.+)\/([imu]*)$/.exec(decoded);
  if (form) {
    const regex = parseTextRegex(decoded);
    return regex ? { regex } : null;
  }
  if (!wholeQuoted && value[0] !== '"' && value[0] !== "'" && /[(),"']/.test(decoded)) return null;
  if (name && !/^[A-Za-z_][A-Za-z0-9_.:-]*$/.test(decoded)) return null;
  return { literal: decoded };
}

function parseAttributeSelector(selector, position, fragment) {
  if (!selector.endsWith(")")) return null;
  const subject = selector.slice(0, position).trim();
  if (!isTextSubject(fragment, subject)) return null;
  let argument = selector.slice(position + ATTRIBUTE_OPERATOR.length, -1).trim();
  if (!argument || argument.length > MAX_TEXT_ARGUMENT_LENGTH) return null;
  let name, value;
  let wholeQuoted = false;
  const quote = argument[0];
  if (quote === '"' || quote === "'") {
    let end = -1;
    for (let index = 1; index < argument.length; index++) {
      if (argument[index] === "\\") { index++; continue; }
      if (argument[index] === quote) { end = index; break; }
    }
    if (end < 0) return null;
    if (end === argument.length - 1) {
      argument = parseTextArgument(argument);
      if (argument === null) return null;
      wholeQuoted = true;
    } else {
      if (argument[end + 1] !== "=") return null;
      name = argument.slice(0, end + 1);
      value = argument.slice(end + 2);
    }
  }
  if (name === undefined) {
    const equal = argument.indexOf("=");
    name = equal < 0 ? argument : argument.slice(0, equal);
    value = equal < 0 ? "" : argument.slice(equal + 1);
  }
  const attrName = parseAttributePredicate(name, true, wholeQuoted);
  const attrValue = parseAttributePredicate(value, false, wholeQuoted);
  return attrName && attrValue ? { subject, attributes: { name: attrName, value: attrValue } } : null;
}

function parseComputedStyle(selector, position, operator, fragment) {
  if (!selector.endsWith(")")) return null;
  const subject = selector.slice(0, position).trim();
  if (!isTextSubject(fragment, subject)) return null;
  const argument = selector.slice(position + operator.length, -1).trim();
  const colon = argument.indexOf(":");
  if (argument.length > MAX_TEXT_ARGUMENT_LENGTH || colon < 0) return null;
  const name = argument.slice(0, colon).trim();
  const ordinary = operator === COMPUTED_STYLE_OPERATOR;
  if (ordinary ? !COMPUTED_STYLE_PROPERTIES.has(name) : name !== "content") return null;
  const value = argument.slice(colon + 1).trim();
  if (!value || /[\x00-\x1F\x7F]/.test(value)) return null;
  const properties = ordinary ? { pseudo: null, name } :
    { pseudo: operator === BEFORE_CONTENT_OPERATOR ? "::before" : "::after" };
  if (value.startsWith("/")) {
    const regex = parseTextRegex(value);
    const quotedAlternatives = !ordinary && regex && parseQuotedContentAlternatives(regex);
    if (quotedAlternatives) return {subject, computedContent: {...properties, quotedAlternatives}};
    return regex ? { subject, computedContent: { ...properties, regex } } : null;
  }
  if (ordinary && name === "background-image") return null;
  // Validate the bounded literal without decoding it: CSSOM quotes and escapes are significant.
  if (parseTextArgument(value) === null) return null;
  return { subject, computedContent: { ...properties, literal: value } };
}

function parseStylesheetProperties(selector, position, fragment) {
  const argumentsText = selector.slice(position + STYLESHEET_PROPERTIES_OPERATOR.length);
  if (!argumentsText.endsWith(")") || selectorTokenAt(argumentsText, ")", true) !== argumentsText.length - 1) {
    return null;
  }
  const subject = selector.slice(0, position) || "*";
  if (!isTextSubject(fragment, subject)) return null;
  const source = argumentsText.slice(0, -1);
  if (!source || source.length > MAX_TEXT_ARGUMENT_LENGTH || /[^\x20-\x7E]/.test(source) ||
      source.startsWith("/") || source.includes(STYLESHEET_PROPERTIES_OPERATOR)) return null;
  const parts = source.toLowerCase().split("*").filter(part => part.length);
  if (!parts.length || parts.length > MAX_STYLESHEET_PATTERN_PARTS) return null;
  return { subject, stylesheetProperties: { source, parts } };
}

function parseCosmetic(text, fragment, declaration) {
  const separator = /^([^#]*)(#@?[?$]?#)/.exec(text);
  if (!separator) {
    return null;
  }
  const [, domainList, marker] = separator;
  const domains = HostnameScopes.parseDomains(domainList, MAX_EXPANDED_DOMAINS);
  if (!domains) {
    return null;
  }
  const original = text.slice(separator[0].length).trim();
  const propertiesAt = selectorTokenAt(original, STYLESHEET_PROPERTIES_OPERATOR, true);
  if (propertiesAt >= 0) {
    if (marker.includes("$") || (!domains.limit && !domains.positive.length)) return null;
    const bytes = selectorBytes(original);
    if (domains.limit || bytes > MAX_SELECTOR_BYTES) return { limit: true };
    const selector = parseStylesheetProperties(original, propertiesAt, fragment);
    return selector ? { domains, selector, bytes, exception: marker.includes("@") } : null;
  }
  const flattened = flattenNestedTextHas(original, fragment);
  const selector = flattened || original;
  for (const operator of [COMPUTED_STYLE_OPERATOR, BEFORE_CONTENT_OPERATOR, AFTER_CONTENT_OPERATOR]) {
    const position = selectorTokenAt(selector, operator, true);
    if (position < 0) continue;
    if (marker.includes("$") || (!domains.limit && !domains.positive.length)) return null;
    const bytes = selectorBytes(original);
    if (domains.limit || bytes > MAX_SELECTOR_BYTES) return { limit: true };
    const rule = parseComputedStyle(selector, position, operator, fragment);
    return rule ? { domains, selector: rule, bytes, exception: marker.includes("@") } : null;
  }
  const attributeAt = selectorTokenAt(selector, ATTRIBUTE_OPERATOR, true);
  if (attributeAt >= 0) {
    if (marker.includes("$") || (!domains.limit && !domains.positive.length)) return null;
    const bytes = selectorBytes(original);
    if (domains.limit || bytes > MAX_SELECTOR_BYTES) return { limit: true };
    const rule = parseAttributeSelector(selector, attributeAt, fragment);
    return rule ? { domains, selector: rule, bytes, exception: marker.includes("@") } : null;
  }
  if (selectorTokenAt(selector, PATH_OPERATOR, true) >= 0 || selector.startsWith(":not(" + PATH_OPERATOR)) {
    if (marker.includes("$") || (!domains.limit && !domains.positive.length)) return null;
    const bytes = selectorBytes(original);
    if (domains.limit || bytes > MAX_SELECTOR_BYTES) return { limit: true };
    const rule = parsePathSelector(selector, fragment);
    return rule ? { domains, selector: rule, bytes, exception: marker.includes("@") } : null;
  }
  for (const operator of ["{", STYLE_OPERATOR, REMOVE_OPERATOR, REMOVE_ATTR_OPERATOR, REMOVE_CLASS_OPERATOR]) {
    if (selector.includes(operator)) {
      const position = selectorTokenAt(selector, operator, true);
      if (position >= 0) {
        return parseAction(selector, position, operator, marker, domains, fragment, declaration);
      }
    }
  }
  if (marker.includes("$")) {
    return null;
  }
  const mediaOperator = ":matches-media(";
  const mediaAt = selectorTokenAt(selector, mediaOperator, true);
  if (mediaAt >= 0) {
    if ((!domains.limit && !domains.positive.length) || !selector.endsWith(")")) return null;
    const bytes = selectorBytes(original);
    if (domains.limit || bytes > MAX_SELECTOR_BYTES) return { limit: true };
    const subject = selector.slice(0, mediaAt);
    const argument = selector.slice(mediaAt + mediaOperator.length, -1);
    if (!isTextSubject(fragment, subject)) return null;
    let media = null;
    if (/^(?:all|screen|print)$/.test(argument)) {
      media = argument;
    } else {
      const feature = /^\((min-width|max-width):[ \t]*(\d{1,5})px\)$/.exec(argument);
      if (feature && Number(feature[2]) <= 10000)
        media = "(" + feature[1] + ": " + Number(feature[2]) + "px)";
    }
    return media ? { domains, selector: { subject, media, mediaIdentity: argument }, bytes,
      exception: marker.includes("@") } : null;
  }
  const upwardAt = selector.includes(UPWARD_OPERATOR) ? selectorTokenAt(selector, UPWARD_OPERATOR, true) : -1;
  if (upwardAt >= 0) {
    if (!domains.limit && !domains.positive.length) {
      return null;
    }
    const bytes = selectorBytes(original);
    if (domains.limit || bytes > MAX_SELECTOR_BYTES) {
      return { limit: true };
    }
    const rule = parseUpward(selector, upwardAt, fragment);
    return rule ? { domains, selector: rule, bytes, exception: marker.includes("@") } : null;
  }
  const xpathAt = selector.includes(XPATH_OPERATOR) ? selectorTokenAt(selector, XPATH_OPERATOR, true) : -1;
  if (xpathAt >= 0) {
    const subject = selector.slice(0, xpathAt);
    if ((!domains.limit && !domains.positive.length) || !selector.endsWith(")") ||
        !isTextSubject(fragment, subject)) {
      return null;
    }
    const bytes = selectorBytes(original);
    if (bytes > MAX_SELECTOR_BYTES || domains.limit) {
      return { limit: true };
    }
    const xpath = ProceduralXPath.compile(selector.slice(xpathAt + XPATH_OPERATOR.length, -1));
    return xpath ? { domains, selector: { subject, xpath }, bytes, exception: marker.includes("@") } : null;
  }

  const textAt = selector.includes(TEXT_OPERATOR) ? selectorTokenAt(selector, TEXT_OPERATOR) : -1;
  const lengthAt = selector.includes(MIN_LENGTH_OPERATOR) ?
    selectorTokenAt(selector, MIN_LENGTH_OPERATOR) : -1;
  const useLength = lengthAt >= 0 && (textAt < 0 || lengthAt < textAt);
  const position = useLength ? lengthAt : textAt;
  const staticCandidate = position < 0 && !marker.includes("?") && isSafeSelector(selector);
  const hasCandidate = position < 0 && selector.includes(HAS_OPERATOR);
  if (!staticCandidate && ((!hasCandidate && position < 0) ||
      (!domains.limit && !domains.positive.length))) {
    return null;
  }
  const bytes = selectorBytes(original);
  if (bytes > MAX_SELECTOR_BYTES || domains.limit) {
    return { limit: true };
  }
  const exception = marker.includes("@");
  if (staticCandidate && isValidSelector(fragment, selector)) {
    return { domains, selector, bytes, exception };
  }
  if (!domains.positive.length) {
    return null;
  }
  const procedural = (!useLength && position >= 0 && parseHasConjunction(selector, fragment)) ||
    (hasCandidate ? parseNestedHas(selector, fragment) :
      parseTextSelector(selector, fragment, useLength ? MIN_LENGTH_OPERATOR : TEXT_OPERATOR, position));
  if (procedural && flattened) {
    // Keep exception identity distinct from a single has() with a flat relative selector.
    procedural.nestedHas = true;
  }
  return procedural ? { domains, selector: procedural, bytes, exception } : null;
}

function compile(lines, compileRegex) {
  // The import is restored before Pale Moon has a hidden or visible window.
  const parser = Cc["@mozilla.org/xmlextras/domparser;1"].createInstance(Ci.nsIDOMParser);
  const document = parser.parseFromString("<!doctype html>", "text/html");
  const fragment = document.createDocumentFragment();
  const declaration = document.createElement("span").style;
  const selectors = [];
  const selectorIds = new Map();
  const rules = [];
  const generic = [];
  const domains = new Map();
  const excludedDomains = new Set();
  let hasEntityScopes = false;
  const acceptedLines = [];
  const limitedLines = [];
  let totalBytes = 0;
  let hasHidingRules = false;
  let expandedMemberships = 0;
  function* byScopeBudget(sources) {
    const expanded = [];
    for (const source of sources) {
      const separator = source.text.indexOf("#");
      const domainCount = separator < 0 ? 0 : source.text.slice(0, separator).split(",").length;
      if (domainCount <= MAX_DOMAINS) {
        yield source;
      } else {
        expanded.push(source);
      }
    }
    yield* expanded;
  }

  const sourceLines = [];
  for (const source of byScopeBudget(lines)) {
    const parsed = parseCosmetic(source.text, fragment, declaration);
    if (!parsed) {
      continue;
    }
    const memberships = parsed.limit ? 0 : parsed.domains.positive.length + parsed.domains.negative.length;
    const expanded = memberships > MAX_DOMAINS;
    if (parsed.limit || (expanded && expandedMemberships + memberships > MAX_EXPANDED_MEMBERSHIPS) ||
        rules.length >= MAX_RULES ||
        totalBytes + parsed.bytes > MAX_TOTAL_SELECTOR_BYTES) {
      limitedLines.push(source.line);
      continue;
    }
    const key = typeof parsed.selector === "string" ? "css:" + parsed.selector :
      JSON.stringify(parsed.selector);
    let selector = selectorIds.get(key);
    if (selector === undefined) {
      let compiled = parsed.selector;
      if (compiled.regex) {
        const match = compileRegex(compiled.regex.pattern, compiled.regex.ignoreCase);
        if (!match) {
          continue;
        }
        compiled = { ...compiled, match };
      }
      if (compiled.path && compiled.path.regex) {
        const match = compileRegex(compiled.path.regex.pattern, compiled.path.regex.ignoreCase);
        if (!match) continue;
        compiled = { ...compiled, path: { ...compiled.path, match } };
      }
      if (compiled.attributes) {
        const predicates = {};
        for (const name of ["name", "value"]) {
          const predicate = compiled.attributes[name];
          const match = predicate.regex && compileRegex(predicate.regex.pattern, predicate.regex.ignoreCase);
          if (predicate.regex && !match) break;
          predicates[name] = match ? { ...predicate, match } : predicate;
        }
        if (!predicates.name || !predicates.value) continue;
        compiled = { ...compiled, attributes: predicates };
      }
      if (compiled.computedContent && compiled.computedContent.regex) {
        const predicate = compiled.computedContent;
        const match = compileRegex(predicate.regex.pattern, predicate.regex.ignoreCase);
        if (!match) continue;
        compiled = { ...compiled, computedContent: { ...predicate, match } };
      }
      selector = selectors.length;
      selectorIds.set(key, selector);
      selectors.push(compiled);
    }
    totalBytes += parsed.bytes;
    if (expanded) {
      expandedMemberships += memberships;
    }
    sourceLines.push(source.line);
    const id = rules.length;
    const isGeneric = !parsed.domains.positive.length;
    rules.push({ selector, exception: parsed.exception, excluded: parsed.domains.negative,
                 mode: isGeneric ? GENERIC : SPECIFIC, line: source.line });
    hasHidingRules = hasHidingRules || !parsed.exception;
    acceptedLines.push(source.line);
    if (isGeneric) {
      generic.push(id);
    }
    for (const domain of parsed.domains.positive) {
      if (!domains.has(domain)) {
        domains.set(domain, []);
      }
      domains.get(domain).push(id);
      hasEntityScopes = hasEntityScopes || domain.endsWith(ENTITY_SUFFIX);
    }
    for (const domain of parsed.domains.negative) {
      excludedDomains.add(domain);
      hasEntityScopes = hasEntityScopes || domain.endsWith(ENTITY_SUFFIX);
    }
  }
  // Restore physical rule order after admitting existing-size scopes first.
  const order = sourceLines.map((line, id) => ({ line, id })).sort((left, right) => left.line - right.line);
  const remap = [];
  const sortedRules = order.map(({ id }, index) => {
    remap[id] = index;
    return rules[id];
  });
  const remapIds = ids => ids.map(id => remap[id]).sort((left, right) => left - right);
  const sortedGeneric = remapIds(generic);
  for (const [domain, ids] of domains) {
    domains.set(domain, remapIds(ids));
  }
  acceptedLines.sort((left, right) => left - right);
  limitedLines.sort((left, right) => left - right);
  const cosmetics = rules.length ?
    { selectors, rules: sortedRules, generic: sortedGeneric, domains, excludedDomains, hasEntityScopes, hasHidingRules } : null;
  return { cosmetics, acceptedLines, limitedLines };
}

function sheetChunks(selectors) {
  const sheets = [];
  let chunk = SHEET_PREFIX;
  for (const selector of selectors) {
    const rule = encodeURIComponent(typeof selector === "string" ? selector + HIDE_DECLARATION :
      selector.media ? "@media " + selector.media + "{" + selector.subject + HIDE_DECLARATION + "}\n" :
      selector.subject + "{" + selector.style + "}\n");
    if (chunk.length + rule.length > MAX_SHEET_URI_BYTES) {
      sheets.push(chunk);
      chunk = SHEET_PREFIX;
    }
    chunk += rule;
  }
  if (chunk.length > SHEET_PREFIX.length) {
    sheets.push(chunk);
  }
  return sheets;
}

function effectsForHost(host, modes) {
  const labels = HostnameScopes.keys(host, active.hasEntityScopes);
  // Include negative domains in the key: they can change generic rules too.
  const key = modes + ":" + labels.filter(domain => active.domains.has(domain) ||
    active.excludedDomains.has(domain)).join(",");
  if (cache.has(key)) {
    const entry = cache.get(key);
    cache.delete(key);
    cache.set(key, entry);
    return entry;
  }
  const applicable = new Set(active.generic);
  for (const domain of labels) {
    for (const id of active.domains.get(domain) || []) {
      applicable.add(id);
    }
  }
  const hidden = new Map();
  const styled = new Map();
  const exceptions = new Set();
  for (const id of applicable) {
    const rule = active.rules[id];
    if (rule.excluded.some(domain => labels.includes(domain))) {
      continue;
    }
    if (rule.exception) {
      exceptions.add(rule.selector);
    } else if (modes & rule.mode) {
      if (active.selectors[rule.selector].style) {
        const previous = styled.get(rule.selector);
        if (previous === undefined || id > previous) {
          styled.set(rule.selector, id);
        }
      } else if (!hidden.has(rule.selector)) {
        hidden.set(rule.selector, rule.line);
      }
    }
  }
  for (const selector of exceptions) {
    hidden.delete(selector);
    styled.delete(selector);
  }
  const selectors = Array.from(hidden.keys(), id => active.selectors[id]);
  const styles = Array.from(styled).sort((left, right) => left[1] - right[1])
    .map(([id]) => active.selectors[id]);
  const sheets = sheetChunks(
    selectors.filter(selector => typeof selector === "string" || selector.media).concat(styles));
  const procedural = [];
  for (const [id, line] of hidden) {
    const selector = active.selectors[id];
    if (typeof selector !== "string" && !selector.media) procedural.push({...selector, line});
  }
  const bytes = sheets.reduce((sum, sheet) => sum + sheet.length, 0) +
    procedural.reduce((sum, rule) => {
      sum += rule.subject.length + (rule.needle || "").length + (rule.sibling || "").length;
      if (rule.path) sum += (rule.path.needle || "").length + (rule.path.regex ? rule.path.regex.pattern.length : 0);
      if (rule.attributes) {
        for (const predicate of [rule.attributes.name, rule.attributes.value]) {
          sum += predicate.regex ? predicate.regex.pattern.length : predicate.literal.length;
        }
      }
      if (rule.stylesheetProperties) sum += rule.stylesheetProperties.source.length;
      if (rule.computedContent) {
        const predicate = rule.computedContent;
        sum += (predicate.pseudo || "").length + (predicate.name || "").length;
        if (predicate.quotedAlternatives) {
          sum += predicate.quotedAlternatives.source.length + predicate.quotedAlternatives.branches.reduce(
            (length, branch) => length + branch.literal.length, 0);
        } else {
          sum += predicate.regex ? predicate.regex.pattern.length : predicate.literal.length;
        }
      }
      if (typeof rule.upward === "string") {
        sum += rule.upward.length;
      }
      if (rule.edit) {
        sum += rule.edit.name.length + rule.edit.source.length;
      }
      if (rule.xpath) {
        sum += rule.xpath.source.length;
      }
      if (rule.alternatives) {
        sum += (rule.alternatives.source || "").length +
          rule.alternatives.values.reduce((length, value) => length + value.length, 0);
      }
      for (const root of [rule.relation, rule.requiredRelation]) {
        for (let relation = root; relation; relation = relation.relation) {
          sum += relation.subject.length;
        }
      }
      return sum;
    }, 0);
  const effects = { sheets, procedural, bytes };
  if (bytes <= MAX_CACHE_BYTES) {
    while (cache.size && (cache.size >= MAX_CACHE_ENTRIES ||
                         cacheBytes + bytes > MAX_CACHE_BYTES)) {
      const oldest = cache.keys().next().value;
      cacheBytes -= cache.get(oldest).bytes;
      cache.delete(oldest);
    }
    cache.set(key, effects);
    cacheBytes += bytes;
  }
  return effects;
}

function eligibleHost(document) {
  try {
    const uri = document.documentURIObject || Services.io.newURI(document.documentURI, null, null);
    if (!uri.schemeIs("http") && !uri.schemeIs("https")) {
      return null;
    }
    return uri.asciiHost.toLowerCase().replace(/\.$/, "");
  } catch (error) {
    return null;
  }
}

function windowUtils(document) {
  return document.defaultView.QueryInterface(Ci.nsIInterfaceRequestor)
    .getInterface(Ci.nsIDOMWindowUtils);
}

function removeSheets(state) {
  const document = state.document.deref();
  if (document) {
    ProceduralText.stop(document);
  }
  if (document && state.sheets.length) {
    try {
      const utils = windowUtils(document);
      for (const sheet of state.sheets) {
        try {
          utils.removeSheetUsingURIString(sheet, Ci.nsIDOMWindowUtils.USER_SHEET);
        } catch (error) {
          // A destroyed presentation can have removed its own sheets already.
        }
      }
    } catch (error) {
      // The window can disappear between notification and cleanup.
    }
  }
  state.sheets = [];
}

function apply(state) {
  removeSheets(state);
  const document = state.document.deref();
  if (!document) {
    live.delete(state);
    return;
  }
  if (!active || !active.hasHidingRules || state.hidden) {
    return;
  }
  const host = eligibleHost(document);
  if (host === null) {
    return;
  }
  try {
    const modes = cosmeticPolicy(document);
    if (!modes) {
      return;
    }
    const utils = windowUtils(document);
    const { sheets, procedural } = effectsForHost(host, modes);
    const marker = ProceduralText.start(document, procedural, reportEffect);
    const documentSheets = marker ? sheets.concat(sheetChunks([marker])) : sheets;
    for (const sheet of documentSheets) {
      utils.loadSheetUsingURIString(sheet, Ci.nsIDOMWindowUtils.USER_SHEET);
      state.sheets.push(sheet);
    }
  } catch (error) {
    removeSheets(state);
  }
}

function forget(state) {
  removeSheets(state);
  const document = state.document.deref();
  if (document) {
    documents.delete(document);
    try {
      const window = document.defaultView;
      if (window) {
        window.removeEventListener("pagehide", state.pagehide, true);
        window.removeEventListener("pageshow", state.pageshow, true);
      }
    } catch (error) {
      // The window can have been destroyed by an earlier teardown callback.
    }
  }
  live.delete(state);
}

function lifecycle(state) {
  // These callbacks retain only a WeakRef-backed state, never a document/window.
  state.pagehide = event => {
    if (event.target !== state.document.deref()) {
      return;
    }
    state.hidden = true;
    removeSheets(state);
    if (!event.persisted) {
      forget(state);
    }
  };
  state.pageshow = event => {
    // The initial document already received its rules when it was tracked.
    if ((state.hidden || !state.sheets.length) && event.target === state.document.deref()) {
      state.hidden = false;
      apply(state);
    }
  };
}

function track(document) {
  try {
    if (eligibleHost(document) === null || !document.defaultView) {
      return;
    }
    let state = documents.get(document);
    if (!state) {
      state = { document: new WeakRef(document), sheets: [], hidden: false };
      lifecycle(state);
      documents.set(document, state);
      live.add(state);
      const window = document.defaultView;
      window.addEventListener("pagehide", state.pagehide, true);
      window.addEventListener("pageshow", state.pageshow, true);
    }
    apply(state);
  } catch (error) {
    // One closed or inaccessible content window must not interrupt replacement.
  }
}

function visit(document) {
  track(document);
  try {
    const frames = document.defaultView.frames;
    for (let index = 0; index < frames.length; ++index) {
      try {
        visit(frames[index].document);
      } catch (error) {
        // A frame can navigate while existing documents are enumerated.
      }
    }
  } catch (error) {
    // A closing document has no usable frame tree.
  }
}

function visitExisting() {
  const windows = Services.wm.getEnumerator("navigator:browser");
  while (windows.hasMoreElements()) {
    const window = windows.getNext();
    try {
      for (const browser of window.gBrowser.browsers) {
        try {
          visit(browser.contentDocument);
        } catch (error) {
          // Other tabs and frames still need their styles.
        }
      }
    } catch (error) {
      // A browser window can close during enumeration.
    }
  }
}

const observer = {
  observe(subject, topic) {
    if (topic === DOCUMENT_TOPIC && active) {
      track(subject);
    }
  }
};

function stop() {
  reportEffect = null;
  if (observing) {
    Services.obs.removeObserver(observer, DOCUMENT_TOPIC);
    observing = false;
  }
  active = null;
  cosmeticPolicy = null;
  for (const state of live) {
    forget(state);
  }
  documents = new WeakMap();
  cache.clear();
  cacheBytes = 0;
}

function refresh() {
  for (const state of live) {
    apply(state);
  }
}

function replace(cosmetics, policy, activity) {
  reportEffect = activity || null;
  if (!cosmetics || !cosmetics.hasHidingRules) {
    stop();
    return;
  }
  active = cosmetics;
  cosmeticPolicy = policy;
  cache.clear();
  cacheBytes = 0;
  if (!observing) {
    Services.obs.addObserver(observer, DOCUMENT_TOPIC, false);
    observing = true;
  }
  refresh();
  visitExisting();
}

var CosmeticFilters = Object.freeze({ ALL_HIDING, compile, refresh, replace, stop });
