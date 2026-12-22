// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["ProceduralText"];

const { classes: Cc, interfaces: Ci, utils: Cu } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
const { ProceduralXPath } = Cu.import("chrome://dromyuq/content/procedural-xpath.jsm", {});

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const CDATA_SECTION_NODE = 4;
const SHOW_ALL = 0xFFFFFFFF;
const UPDATE_DELAY_MS = 100;
const MAX_RULES_PER_DOCUMENT = 64;
const MAX_NODE_VISITS = 32768;
const MAX_OWNED_MARKERS = MAX_NODE_VISITS;
const MAX_SELECTOR_CHECKS = 65536;
const MAX_TEXT_UNITS = 512 * 1024;
// Match the native text regex ABI limits for ASCII subjects.
const MAX_REGEX_TEXT_UNITS = 17000;
const MAX_REGEX_OPERATIONS = 1000000;
const MAX_ATTRIBUTES_PER_ELEMENT = 64;
const MAX_COMPUTED_STYLE_READS = 256;
const MAX_AUTHOR_STYLESHEETS = 64;
const MAX_AUTHOR_STYLE_RULES = 2048;
const MAX_STYLE_DECLARATIONS = 64;
const MAX_STYLE_DECLARATION_UNITS = 32768;
const MAX_STYLE_SELECTOR_UNITS = 4096;
const MAX_STYLE_MATCHES = 1024;
const MAX_STYLE_PATTERN_WORK = 4 * 1024 * 1024;
const JS_WHITESPACE = /\s/;

const sessions = new WeakMap();

function matchesText(document, element, rule, budget) {
  const { match, needle, minimum, alternatives } = rule;
  if (minimum === 0 || (minimum === undefined && !match && !needle && !alternatives)) {
    return true;
  }
  const walker = document.createTreeWalker(element, SHOW_ALL, null, false);
  let remaining = minimum;
  let tail = "";
  let beforePadding = "";
  const padded = alternatives && alternatives.padded;
  const exact = alternatives && alternatives.exact;
  const whitespace = alternatives && alternatives.whitespace;
  let trailingWhitespace = false;
  const tailLength = (alternatives ? alternatives.longest : (needle || "").length) - (padded ? 0 : 1);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (--budget.nodes < 0) {
      return null;
    }
    if (node.nodeType !== TEXT_NODE && node.nodeType !== CDATA_SECTION_NODE) {
      continue;
    }
    if (minimum !== undefined) {
      // CharacterData.length counts UTF-16 code units without copying the text.
      remaining -= node.length;
      if (remaining <= 0) {
        return true;
      }
      continue;
    }
    budget.text -= node.length;
    if (budget.text < 0) {
      return null;
    }
    if (match) {
      if (tail.length + node.length > MAX_REGEX_TEXT_UNITS || /[^\x00-\x7F]/.test(node.data)) {
        return false;
      }
      tail += node.data;
      continue;
    }
    if (whitespace) {
      // Only a bounded literal survives between the leading and trailing JS-whitespace runs.
      // State crosses text-node boundaries, including empty nodes and split UTF-16 literals.
      const text = node.data;
      for (let index = 0; index < text.length; index++) {
        const character = text.charAt(index);
        if (JS_WHITESPACE.test(character)) {
          trailingWhitespace = trailingWhitespace || tail.length > 0;
        } else {
          if (trailingWhitespace || tail.length >= alternatives.longest) return false;
          tail += character;
        }
      }
      continue;
    }
    if (exact) {
      if (tail.length + node.length > alternatives.longest) {
        return false;
      }
      tail += node.data;
      continue;
    }
    const text = tail + node.data;
    if (padded) {
      // Retain a possible match before final zero-width code units while preserving interior padding.
      let end = text.length;
      while (end > tail.length) {
        const unit = text.charCodeAt(end - 1);
        if ((unit < 0x200B || unit > 0x200D) && unit !== 0xFEFF) {
          break;
        }
        --end;
      }
      if (end > tail.length) {
        beforePadding = text.slice(Math.max(0, end - tailLength), end);
      }
    } else if (alternatives) {
      // Charge for each literal search, including the carried boundary text.
      budget.text -= (alternatives.values.length - 1) * text.length + tail.length;
      if (budget.text < 0) {
        return null;
      }
      if (alternatives.values.some(value => text.includes(value))) {
        return true;
      }
    } else if (text.includes(needle)) {
      return true;
    }
    // Preserve matches spanning adjacent text nodes without retaining the subtree.
    tail = tailLength > 0 ? text.slice(-tailLength) : "";
  }
  if (padded) {
    budget.text -= tailLength * alternatives.values.length;
    return budget.text < 0 ? null : alternatives.values.some(value => beforePadding.endsWith(value));
  }
  if (exact) {
    budget.text -= tail.length * alternatives.values.length;
    return budget.text < 0 ? null : alternatives.values.includes(tail);
  }
  return match ? match(tail, budget) : false;
}

function attributePredicate(text, predicate, budget) {
  if (--budget.selectors < 0 || text.length > MAX_REGEX_TEXT_UNITS) return null;
  budget.text -= text.length;
  if (budget.text < 0) return null;
  if (!predicate.match) return predicate.literal === "" || text === predicate.literal;
  return /[^\x00-\x7F]/.test(text) ? false : predicate.match(text, budget);
}

function matchesAttributes(element, predicates, budget, ownedMarker) {
  const attributes = Cu.unwaiveXrays(Cu.unwaiveXrays(element).attributes);
  // One extra entry permits the owned hiding marker, which must not sustain its own predicate.
  if (attributes.length > MAX_ATTRIBUTES_PER_ELEMENT + 1) return null;
  const marker = attributes.getNamedItem(ownedMarker);
  if (attributes.length > MAX_ATTRIBUTES_PER_ELEMENT + (marker ? 1 : 0)) return null;
  let visited = 0;
  for (let index = 0; index < attributes.length; index++) {
    if (--budget.nodes < 0) return null;
    const attribute = Cu.unwaiveXrays(attributes.item(index));
    if (!attribute || Cu.waiveXrays(attribute.ownerElement) !== Cu.waiveXrays(element)) return null;
    const name = attribute.name;
    if (name === ownedMarker) continue;
    if (++visited > MAX_ATTRIBUTES_PER_ELEMENT) return null;
    const matchedName = attributePredicate(name, predicates.name, budget);
    if (matchedName === null) return null;
    if (!matchedName) continue;
    // Both predicates apply to this same qualified Attr.name/value pair, never separate attributes.
    const matchedValue = attributePredicate(attribute.value, predicates.value, budget);
    if (matchedValue !== false) return matchedValue;
  }
  return false;
}

function matchesQuotedContent(value, alternatives, budget) {
  // trim() uses ECMAScript whitespace, just like the admitted leading/trailing \s* tokens.
  const quoted = value.trim();
  budget.regex -= value.length * 2 + Math.max(1, quoted.length) * alternatives.branches.length;
  if (budget.regex < 0) return null;
  if (quoted.length < 2 || quoted.charAt(0) !== '"' || !quoted.endsWith('"')) return false;
  const end = quoted.length - 1;
  for (let index = 1; index < end; ++index) {
    const character = quoted.charAt(index), code = quoted.charCodeAt(index);
    if (code < 0x20 || code === 0x7F || code === 0x2028 || code === 0x2029 || character === '"') return false;
    if (character !== "\\") continue;
    if (++index >= end) return false;
    const escaped = quoted.charCodeAt(index);
    if (escaped < 0x20 || escaped === 0x7F || escaped === 0x2028 || escaped === 0x2029) return false;
  }
  // Keep CSSOM escapes raw and accept only one quoted value, never a list or generated-content function.
  const content = quoted.slice(1, -1);
  return alternatives.branches.some(({literal, tail}) => tail ?
    content.length > literal.length && content.startsWith(literal) : content === literal);
}

function matchesComputedContent(document, element, predicate, budget) {
  if (--budget.styles < 0) return null;
  let value;
  try {
    // Keep both DOM calls behind Xrays; page replacements of either binding are not consulted.
    const window = Cu.unwaiveXrays(Cu.unwaiveXrays(document).defaultView);
    const style = window && window.getComputedStyle(Cu.unwaiveXrays(element), predicate.pseudo);
    if (!style) return null;
    value = Cu.unwaiveXrays(style).getPropertyValue(predicate.name || "content");
  } catch (_) { return null; }
  if (typeof value !== "string" || value.length > MAX_REGEX_TEXT_UNITS) return null;
  budget.text -= value.length;
  if (budget.text < 0) return null;
  if (predicate.quotedAlternatives) return matchesQuotedContent(value, predicate.quotedAlternatives, budget);
  if (!predicate.match) return value === predicate.literal;
  return /[^\x00-\x7F]/.test(value) ? false : predicate.match(value, budget);
}

function stylesheetSelectors(document, rules, budget, ownedMarker) {
  const result = new Map(rules.filter(rule => rule.stylesheetProperties).map(rule => [rule, []]));
  if (!result.size) return result;
  const sheets = Cu.unwaiveXrays(document).styleSheets;
  if (sheets.length > MAX_AUTHOR_STYLESHEETS) return null;
  let remaining = MAX_AUTHOR_STYLE_RULES;
  let work = MAX_STYLE_PATTERN_WORK;
  let matches = MAX_STYLE_MATCHES;
  for (let sheetIndex = 0; sheetIndex < sheets.length; sheetIndex++) {
    const sheet = Cu.unwaiveXrays(sheets.item(sheetIndex));
    const rawMedia = sheet.media.mediaText;
    if (rawMedia.length > MAX_STYLE_SELECTOR_UNITS) continue;
    const media = rawMedia.trim().toLowerCase();
    if (sheet.disabled || (media && media !== "all" && media !== "screen")) continue;
    let entries;
    try {
      const href = sheet.href;
      if (href) {
        if (href.length > MAX_REGEX_TEXT_UNITS) continue;
        const uri = Services.io.newURI(href, null, null);
        if (uri.prePath !== document.nodePrincipal.URI.prePath) continue;
      }
      entries = Cu.unwaiveXrays(sheet.cssRules);
    } catch (_) {
      // Cross-origin stylesheet declarations remain outside the accessible CSSOM.
      continue;
    }
    if (entries.length > remaining) return null;
    remaining -= entries.length;
    for (let index = 0; index < entries.length; index++) {
      const entry = Cu.unwaiveXrays(entries.item(index));
      // Grouping rules and imported stylesheets require their own applicability semantics.
      if (entry.type !== 1) continue;
      const selector = entry.selectorText;
      if (!selector || selector.length > MAX_STYLE_SELECTOR_UNITS || selector.includes(ownedMarker) ||
          selector.includes("::")) continue;
      const style = Cu.unwaiveXrays(entry.style);
      if (style.length > MAX_STYLE_DECLARATIONS) return null;
      const declarations = [];
      let size = 0;
      for (let propertyIndex = 0; propertyIndex < style.length; propertyIndex++) {
        const name = style.item(propertyIndex);
        const value = style.getPropertyValue(name);
        const priority = style.getPropertyPriority(name);
        if (name.length + value.length + priority.length + 5 > MAX_STYLE_DECLARATION_UNITS - size) return null;
        const declaration = name + ": " + value + (priority ? " !" + priority : "") + ";";
        size += declaration.length;
        if (size > MAX_STYLE_DECLARATION_UNITS) return null;
        declarations.push(declaration);
      }
      const text = declarations.sort().join(" ").toLowerCase();
      budget.text -= text.length;
      if (budget.text < 0) return null;
      for (const [rule, selectors] of result) {
        const parts = rule.stylesheetProperties.parts;
        work -= Math.max(1, text.length) * parts.length;
        if (work < 0) return null;
        let from = 0;
        const matched = parts.every(part => {
          const index = text.indexOf(part, from);
          if (index < 0) return false;
          from = index + part.length;
          return true;
        });
        if (matched) {
          if (--matches < 0) return null;
          selectors.push(selector);
        }
      }
    }
  }
  return result;
}

function matchesRule(document, element, rule, budget, ownedMarker) {
  if (rule.stylesheetProperties) {
    for (const selector of budget.stylesheetSelectors.get(rule)) {
      if (--budget.selectors < 0) return null;
      if (Cu.unwaiveXrays(element).matches(selector)) return true;
    }
    return false;
  }
  if (rule.computedContent) return matchesComputedContent(document, element, rule.computedContent, budget);
  if (rule.attributes) return matchesAttributes(element, rule.attributes, budget, ownedMarker);
  if (rule.xpath) {
    return ProceduralXPath.matches(document, element, rule.xpath, budget);
  }
  if (rule.requiredRelation) {
    const required = matchesRelation(document, element, rule.requiredRelation, null, budget);
    if (required !== true) {
      return required;
    }
  }
  return rule.relation ? matchesRelation(document, element, rule.relation, rule, budget) :
    matchesText(document, element, rule, budget);
}

function matchesRelation(document, element, relation, rule, budget) {
  const { direct, subject, adjacent } = relation;
  if (adjacent) {
    for (let sibling = element.nextSibling; sibling; sibling = sibling.nextSibling) {
      if (--budget.nodes < 0) {
        return null;
      }
      if (sibling.nodeType !== ELEMENT_NODE) {
        continue;
      }
      if (--budget.selectors < 0) {
        return null;
      }
      if (!sibling.matches(subject)) {
        return false;
      }
      return relation.relation ? matchesRelation(document, sibling, relation.relation, rule, budget) : true;
    }
    return false;
  }
  const walker = direct ? null : document.createTreeWalker(element, SHOW_ALL, null, false);
  for (let child = direct ? element.firstChild : walker.nextNode(); child;
       child = direct ? child.nextSibling : walker.nextNode()) {
    if (--budget.nodes < 0) {
      return null;
    }
    if (child.nodeType !== ELEMENT_NODE) {
      continue;
    }
    if (--budget.selectors < 0) {
      return null;
    }
    if (child.matches(subject)) {
      const match = relation.relation ?
        matchesRelation(document, child, relation.relation, rule, budget) :
        (!rule || matchesText(document, child, rule, budget));
      if (match !== false) {
        return match;
      }
    }
  }
  return false;
}

function selectAncestor(node, upward, budget) {
  const selector = typeof upward === "string" ? upward : null;
  let distance = 0;
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    if (--budget.nodes < 0 || (selector && --budget.selectors < 0)) {
      return null;
    }
    if (selector ? parent.matches(selector) : ++distance === upward) {
      return parent;
    }
  }
  return undefined;
}

function collect(document, session) {
  const hidden = new Map();
  const removed = new Map();
  const edits = [];
  const budget = { nodes: MAX_NODE_VISITS, selectors: MAX_SELECTOR_CHECKS,
                   text: MAX_TEXT_UNITS, regex: MAX_REGEX_OPERATIONS,
                   styles: MAX_COMPUTED_STYLE_READS, xpathRoots: new WeakMap() };
  budget.stylesheetSelectors = stylesheetSelectors(document, session.rules, budget, session.attribute);
  if (!budget.stylesheetSelectors) return null;
  let rules = session.rules;
  if (session.hasPath) {
    // The document and Location stay protected; page-defined properties and hash text are not consulted.
    const location = Cu.unwaiveXrays(document).location;
    const path = location.pathname + location.search;
    if (path.length > MAX_REGEX_TEXT_UNITS || /[^\x00-\x7F]/.test(path)) return null;
    rules = [];
    for (const rule of session.rules) {
      if (!rule.path) { rules.push(rule); continue; }
      budget.text -= Math.max(1, path.length);
      if (budget.text < 0) return null;
      const matched = rule.path.match ? rule.path.match(path, budget) : path.includes(rule.path.needle);
      if (matched === null) return null;
      if (matched !== rule.path.negated) rules.push(rule);
    }
  }
  const walker = document.createTreeWalker(document, SHOW_ALL, null, false);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (--budget.nodes < 0) {
      return null;
    }
    if (node.nodeType !== ELEMENT_NODE) {
      continue;
    }
    for (const rule of rules) {
      if (--budget.selectors < 0) {
        return null;
      }
      if (!node.matches(rule.subject)) {
        continue;
      }
      const match = matchesRule(document, node, rule, budget, session.attribute);
      if (match === null) {
        return null;
      }
      if (!match) {
        continue;
      }
      if (rule.remove) {
        if (!removed.has(node)) removed.set(node, rule.line);
        hidden.delete(node);
        if (!session.hasRetargeting) {
          break;
        }
        continue;
      }
      if (rule.edit) {
        edits.push({ node, line: rule.line, ...rule.edit });
        continue;
      }
      let target = node;
      if (rule.upward !== undefined) {
        target = selectAncestor(node, rule.upward, budget);
        if (target === null) {
          return null;
        }
        if (!target) {
          continue;
        }
      } else if (rule.sibling) {
        target = node.nextElementSibling;
        if (!target) {
          continue;
        }
        if (--budget.selectors < 0) {
          return null;
        }
        if (!target.matches(rule.sibling)) {
          continue;
        }
      }
      if (!removed.has(target)) {
        if (!hidden.has(target)) hidden.set(target, rule.line);
        if (hidden.size > MAX_OWNED_MARKERS) return null;
      }
      if (!session.hasRemoval && !session.hasRetargeting && !session.hasEdits) {
        break;
      }
    }
  }
  return { hidden, removed, edits };
}

function ownsSession(document, session) {
  return !session.stopped && sessions.get(document) === session;
}

function detachWindowListeners(session, window) {
  if (!window) return;
  for (const [type, listener] of [["pagehide", session.onPagehide], ["popstate", session.onPopstate]]) {
    try { if (listener) window.removeEventListener(type, listener, true); } catch (_) { }
  }
  try {
    if (session.onStyleLoad) window.document.removeEventListener("load", session.onStyleLoad, true);
  } catch (_) { }
}

function retire(session, window) {
  if (session.stopped) {
    // A later pagehide can supply the Window that was unavailable when the weak document was lost.
    detachWindowListeners(session, window);
    return;
  }
  session.stopped = true;
  session.pending = false;
  // Detach ownership before any native mutation can reenter stop or replace this document's session.
  const marked = session.marked;
  session.marked = new Set();
  try { session.observer.disconnect(); } catch (_) { }
  try { session.timer.cancel(); } catch (_) { }
  detachWindowListeners(session, window);
  for (const node of marked) {
    marked.delete(node);
    try { node.removeAttribute(session.attribute); } catch (_) { }
  }
  marked.clear();
}

function sessionWindow(document) {
  try { return document.defaultView; } catch (_) { return null; }
}

function activeSession(document, session) {
  if (ownsSession(document, session)) return true;
  retire(session, sessionWindow(document));
  return false;
}

function reportEffect(session, document, outcome, line) {
  if (!session.reportEffect || !ownsSession(document, session)) return;
  try { session.reportEffect(document, outcome, line); }
  catch (_) { /* Activity recording cannot affect the procedural pass. */ }
}

function setHidden(document, session, hidden) {
  if (!activeSession(document, session)) return false;
  for (const node of session.marked) {
    if (!activeSession(document, session)) return false;
    if (hidden.delete(node) && document.contains(node)) continue;
    node.removeAttribute(session.attribute);
    if (!activeSession(document, session)) return false;
    session.marked.delete(node);
  }
  for (const [node, line] of hidden) {
    if (!activeSession(document, session)) return false;
    if (!document.contains(node)) continue;
    if (session.marked.size >= MAX_OWNED_MARKERS && !session.marked.has(node)) {
      stop(document);
      return false;
    }
    // Keep an actual Element until its marker is removed; a weak JS wrapper can vanish around a live native node.
    session.marked.add(node);
    node.setAttribute(session.attribute, "");
    if (!activeSession(document, session)) return false;
    if (document.contains(node) && node.hasAttribute(session.attribute)) {
      reportEffect(session, document, "Hidden element", line);
    }
  }
  return ownsSession(document, session);
}

function stop(document) {
  const session = sessions.get(document);
  if (!session) return;
  sessions.delete(document);
  retire(session, sessionWindow(document));
}

function schedule(reference, session) {
  if (session.stopped || session.pending) {
    return;
  }
  session.pending = true;
  session.timer.initWithCallback({
    notify() {
      session.pending = false;
      const document = reference.deref();
      if (!document) {
        retire(session);
        return;
      }
      if (!activeSession(document, session)) {
        return;
      }
      try {
        // Only a complete pass may apply effects. Stop stale hiding on exhaustion.
        const effects = collect(document, session);
        if (!activeSession(document, session)) {
          return;
        }
        if (!setHidden(document, session, effects ? effects.hidden : new Map())) return;
        if (effects) {
          for (const [node, line] of effects.removed) {
            // Legacy mutation events can stop this session during remove().
            if (!activeSession(document, session)) {
              return;
            }
            if (document.contains(node)) {
              node.remove();
              if (!document.contains(node)) reportEffect(session, document, "Removed element", line);
            }
          }
          for (const { node, attribute, name, line } of effects.edits) {
            if (!activeSession(document, session)) {
              return;
            }
            if (!document.contains(node)) {
              continue;
            }
            if (attribute) {
              const target = node.getAttributeNode(name);
              if (target && target.name === name) {
                node.removeAttributeNode(target);
                if (!node.hasAttribute(name)) reportEffect(session, document, "Removed attribute", line);
              }
            } else if (node.classList.contains(name)) {
              node.classList.remove(name);
              if (!node.classList.contains(name)) reportEffect(session, document, "Removed class", line);
            }
          }
        }
      } catch (error) {
        if (sessions.get(document) === session) {
          stop(document);
        }
      }
    },
  }, UPDATE_DELAY_MS, Ci.nsITimer.TYPE_ONE_SHOT);
}

function start(document, rules, reportEffect) {
  if (!rules.length || rules.length > MAX_RULES_PER_DOCUMENT) {
    return null;
  }
  try {
    const uuid = Cc["@mozilla.org/uuid-generator;1"].getService(Ci.nsIUUIDGenerator);
    const attribute = "data-dromyuq-" + uuid.generateUUID().toString().slice(1, -1);
    const reference = new WeakRef(document);
    const session = {
      rules, attribute, reportEffect, marked: new Set(), pending: false, stopped: false,
      hasRemoval: rules.some(rule => rule.remove),
      hasRetargeting: rules.some(rule => rule.sibling || rule.upward !== undefined),
      hasEdits: rules.some(rule => rule.edit),
      hasPath: rules.some(rule => rule.path),
      hasStylesheets: rules.some(rule => rule.stylesheetProperties),
      timer: Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer),
    };
    session.observer = new document.defaultView.MutationObserver(records => {
      if (session.stopped) return;
      if (records.length > MAX_NODE_VISITS ||
          records.some(record => record.type !== "attributes" || record.attributeName !== attribute)) {
        schedule(reference, session);
      }
    });
    sessions.set(document, session);
    session.onPagehide = event => {
      if (!event.isTrusted) return;
      const target = Cu.unwaiveXrays(event.target);
      const window = target && target.defaultView;
      if (!window || Cu.waiveXrays(window) !== Cu.waiveXrays(event.currentTarget)) return;
      // An old listener may see a recreated document wrapper: release only its captured session, never a successor.
      if (sessions.get(event.target) === session) sessions.delete(event.target);
      retire(session, event.currentTarget);
    };
    document.defaultView.addEventListener("pagehide", session.onPagehide, true);
    session.observer.observe(document, {
      subtree: true, childList: true, attributes: true, characterData: true,
    });
    if (session.hasPath) {
      session.onPopstate = () => {
        const current = reference.deref();
        if (current && sessions.get(current) === session) schedule(reference, session);
      };
      document.defaultView.addEventListener("popstate", session.onPopstate, true);
    }
    if (session.hasStylesheets) {
      session.onStyleLoad = event => {
        if (!event.isTrusted) return;
        const current = event.currentTarget;
        if (!current || sessions.get(current) !== session) return;
        const target = Cu.unwaiveXrays(event.target);
        if (target && target.localName === "link" &&
            Cu.waiveXrays(target.ownerDocument) === Cu.waiveXrays(current)) {
          schedule(new WeakRef(current), session);
        }
      };
      // Element load events must be captured on the document itself.
      document.addEventListener("load", session.onStyleLoad, true);
    }
    schedule(reference, session);
    return "[" + attribute + "]";
  } catch (error) {
    stop(document);
    return null;
  }
}

var ProceduralText = Object.freeze({ start, stop });
