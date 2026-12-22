// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["NodeTextScriptlets"];

const MAX_NODE_TEXT = 64 * 1024;
const MAX_INLINE_POLICY_JSON = 64 * 1024;
const MAX_DOCUMENT_TEXT = 4 * 1024 * 1024;
const MAX_EXPANDED_REMOVAL_WORK = 16 * 1024 * 1024;
const MAX_TEXT_CHILDREN = 256;
const MAX_ADDED_NODES = 8192;
const MAX_DEFERRED_MUTATIONS = 256;
const MAX_DYNAMIC_CHECK_NODES = 256;
const MAX_ANCESTORS = 64;
const MAX_REPLACEMENT_MATCHES = 128;
const SCRIPT_EVENT = "beforescriptexecute";
const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";

function matchesPredicate(predicate, text) {
  return predicate.all || (predicate.regex ? predicate.regex.test(text) : text.includes(predicate.literal));
}

function allowsTextReplacement(document) {
  try {
    const policyJSON = document.nodePrincipal.cspJSON;
    if (typeof policyJSON !== "string" || policyJSON.length > MAX_INLINE_POLICY_JSON) return false;
    const parsed = JSON.parse(policyJSON);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
    const policies = parsed["csp-policies"];
    if (policies === undefined) return Object.keys(parsed).length === 0;
    if (!Array.isArray(policies)) return false;

    // The parser may already have approved the original source by hash before this event.
    // Keep that source intact whenever an inline-script policy includes a hash.
    return policies.every(policy => policy && typeof policy === "object" && !Array.isArray(policy) &&
      ["script-src-elem", "script-src", "default-src"].every(directive => {
        const sources = policy[directive];
        return sources === undefined || (Array.isArray(sources) &&
          sources.every(source => typeof source === "string" && !/^'?sha(?:256|384|512)-/i.test(source)));
      }));
  } catch (_) {
    return false;
  }
}

function start(document, rules, isTrusted) {
  const window = document.defaultView;
  if (!window || document.readyState !== "loading") {
    return null;
  }
  const filters = new Map();
  const replacements = rules.filter(rule => rule.family === "textReplace")
    .map(rule => ({ rule, remaining: rule.sedCount }));
  for (const rule of rules.filter(rule => rule.family !== "textReplace")) {
    if (!filters.has(rule.nodeName)) {
      filters.set(rule.nodeName, []);
    }
    filters.get(rule.nodeName).push(rule);
  }

  const includesTextNodes = filters.has("#TEXT");
  const includesNoscript = filters.has("NOSCRIPT");
  let pending = [];
  let timer = null;
  let budget = MAX_ADDED_NODES;
  let textBudget = MAX_DOCUMENT_TEXT;
  let expandedRemovalWork = MAX_EXPANDED_REMOVAL_WORK;
  let replacementTextBudget = MAX_DOCUMENT_TEXT;
  let replacementBudget = MAX_ADDED_NODES;
  let replacementWork = MAX_DOCUMENT_TEXT;
  let observing = true;
  let attached = true;
  let finalDrain = false;

  function readText(node, replacementOnly = false) {
    if (node.namespaceURI !== HTML_NAMESPACE) return null;
    let count = 0;
    let size = 0;
    const parts = [];
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (++count > MAX_TEXT_CHILDREN) {
        return null;
      }
      if (child.nodeType === window.Node.COMMENT_NODE) {
        continue;
      }
      if (child.nodeType !== window.Node.TEXT_NODE && child.nodeType !== window.Node.CDATA_SECTION_NODE) {
        return null;
      }
      const length = child.length;
      if (length > MAX_NODE_TEXT - size || length > (replacementOnly ? replacementTextBudget : textBudget)) {
        return null;
      }
      size += length;
      if (replacementOnly) replacementTextBudget -= length;
      else textBudget -= length;
      parts.push(child.data);
    }
    return parts.join("");
  }

  function removes(name, text) {
    return text !== null && text.length !== 0 && filters.has(name) && filters.get(name).some(rule => {
      if (rule.removalAlternatives) {
        const cost = text.length * rule.removalAlternatives;
        if (cost > expandedRemovalWork) return false;
        expandedRemovalWork -= cost;
      }
      return matchesPredicate(rule, text) && (!rule.excludes || !matchesPredicate(rule.excludes, text));
    });
  }

  function matches(node) {
    return filters.has(node.nodeName) && removes(node.nodeName, readText(node));
  }

  function trusted() {
    try { return typeof isTrusted === "function" && isTrusted() && observing && attached; }
    catch (_) { return false; }
  }

  function replaceDelay(text, span) {
    const {prefix, marker, before, after, digits, replacement} = span;
    replacementWork -= text.length * (prefix.length + marker.length + before.length + after.length + digits);
    if (replacementWork < 0) return null;
    const start = text.indexOf(prefix);
    const middle = start < 0 ? -1 : text.indexOf(marker, start + prefix.length);
    if (middle < 0) return {text, matched: false};
    for (let at = text.indexOf(before, middle + marker.length); at >= 0; at = text.indexOf(before, at + 1)) {
      const first = at + before.length;
      let number = first;
      while (number < text.length && /\s/.test(text[number])) ++number;
      const end = number + digits;
      if (end > text.length || !/^[0-9]+$/.test(text.slice(number, end)) || !text.startsWith(after, end)) continue;
      if (text.length - (end - first) + replacement.length > MAX_NODE_TEXT) return null;
      return {text: text.slice(0, first) + replacement + text.slice(end), matched: true};
    }
    return {text, matched: false};
  }

  function transform(text, rule) {
    if (rule.pattern.delaySpan) return replaceDelay(text, rule.pattern.delaySpan);
    if (rule.pattern.booleanDeclarations) {
      const pattern = rule.pattern.booleanDeclarations;
      replacementWork -= text.length * pattern.source.length;
      if (replacementWork < 0) return null;
      pattern.lastIndex = 0;
      let cursor = 0, matches = 0, output = "";
      for (let match; (match = pattern.exec(text));) {
        if (++matches > MAX_REPLACEMENT_MATCHES || text.length + matches > MAX_NODE_TEXT) return null;
        output += text.slice(cursor, match.index) + "const " + match[1] + " = false;";
        cursor = pattern.lastIndex;
      }
      return {text: output + text.slice(cursor), matched: matches !== 0};
    }
    if (rule.pattern.commaSpan) {
      const prefix = rule.pattern.commaSpan;
      replacementWork -= text.length * prefix.length;
      if (replacementWork < 0) return null;
      // The first qualifying line takes the earliest literal prefix through its final comma.
      const lines = /[^\r\n\u2028\u2029]+/g;
      for (let line; (line = lines.exec(text));) {
        const start = line[0].indexOf(prefix);
        const end = line[0].lastIndexOf(",");
        if (start >= 0 && start + prefix.length <= end) {
          return {text: text.slice(0, line.index + start) + text.slice(line.index + end + 1), matched: true};
        }
      }
      return {text, matched: false};
    }
    if (rule.pattern.regex) {
      replacementWork -= text.length * Math.max(1, rule.pattern.regex.source.length);
      if (replacementWork < 0) return null;
      const match = rule.pattern.regex.exec(text);
      if (!match) return { text, matched: false };
      if (text.length - match[0].length + rule.replacement.length > MAX_NODE_TEXT) return null;
      return { text: text.slice(0, match.index) + rule.replacement + text.slice(match.index + match[0].length),
        matched: true };
    }
    let cursor = 0, output = "", matches = 0;
    for (;;) {
      replacementWork -= (text.length - cursor) * Math.max(1, rule.pattern.literal.length);
      if (replacementWork < 0) return null;
      const at = text.indexOf(rule.pattern.literal, cursor);
      if (at < 0) break;
      if (++matches > MAX_REPLACEMENT_MATCHES ||
          output.length + at - cursor + rule.replacement.length > MAX_NODE_TEXT) return null;
      output += text.slice(cursor, at) + rule.replacement;
      cursor = at + rule.pattern.literal.length;
    }
    if (output.length + text.length - cursor > MAX_NODE_TEXT) return null;
    return { text: output + text.slice(cursor), matched: matches !== 0 };
  }

  function replace(node, text) {
    if (!trusted() || replacementWork <= 0) return;
    let output = text;
    const applied = [];
    for (const entry of replacements) {
      const rule = entry.rule;
      if (!entry.remaining) continue;
      replacementWork -= output.length;
      for (const predicate of [rule.includes, rule.excludes]) {
        if (predicate) replacementWork -= output.length *
          Math.max(1, predicate.regex ? predicate.regex.source.length : predicate.literal.length);
      }
      if (replacementWork < 0) return;
      if ((rule.includes && !matchesPredicate(rule.includes, output)) ||
          (rule.excludes && matchesPredicate(rule.excludes, output))) continue;
      const result = transform(output, rule);
      if (!result) return;
      output = result.text;
      if (result.matched) applied.push(entry);
    }
    // Recheck the live digest after every read and transformation, immediately before the native mutation.
    if (!applied.length || !readsAllowed() || node.ownerDocument !== document ||
        document.currentScript || node.hasAttribute("src")) return;
    if (!allowsTextReplacement(document) || !trusted()) return;
    node.textContent = output;
    if (!observing) return;
    for (const entry of applied) entry.remaining--;
  }

  function readsAllowed() {
    if (!observing) {
      return false;
    }
    if (!finalDrain && document.readyState !== "loading") {
      stop();
      return false;
    }
    return true;
  }

  function applyNode(node) {
    if (!readsAllowed() || !budget) {
      stop();
      return false;
    }
    --budget;
    if (node.ownerDocument !== document) return true;
    if (includesTextNodes && node.nodeType === window.Node.TEXT_NODE) {
      const parent = node.parentNode;
      if (parent && parent.namespaceURI === HTML_NAMESPACE &&
          parent.nodeName !== "SCRIPT" && parent.nodeName !== "STYLE" && parent.nodeName !== "NOSCRIPT" &&
          node.length && node.length <= MAX_NODE_TEXT && node.length <= textBudget) {
        textBudget -= node.length;
        if (removes("#TEXT", node.data) && observing) node.data = "";
      }
    } else if (matches(node) && observing) {
      node.textContent = "";
    }
    return true;
  }

  function apply(records) {
    if (!filters.size) return;
    if (!readsAllowed() || records.length > budget) {
      stop();
      return;
    }
    budget -= records.length;
    for (const record of records) {
      // The parser can append raw noscript text after the element was first observed.
      const owner = record.type === "characterData" ? record.target.parentNode : record.target;
      if (includesNoscript && owner && owner.nodeName === "NOSCRIPT" && !applyNode(owner)) return;
      if (record.type === "characterData" && includesTextNodes && !applyNode(record.target)) return;
      for (const node of record.addedNodes) {
        if (!applyNode(node)) {
          return;
        }
      }
    }
  }

  function couldBeDynamic(node) {
    if (!pending.length) {
      return false;
    }
    const ancestors = new Set();
    for (let current = node; current; current = current.parentNode) {
      if (ancestors.size >= MAX_ANCESTORS) {
        return true;
      }
      ancestors.add(current);
    }
    let remaining = MAX_DYNAMIC_CHECK_NODES;
    for (const record of pending) {
      if (record.target === node) {
        return true;
      }
      for (const added of record.addedNodes) {
        if (!remaining || ancestors.has(added)) {
          return true;
        }
        --remaining;
      }
    }
    return false;
  }

  function flush() {
    timer = null;
    const records = pending;
    pending = [];
    if (observing) {
      apply(records);
    }
  }

  function before(event) {
    const node = event.target;
    if (!attached || !readsAllowed() || !event.isTrusted || !event.cancelable || !node ||
        node.ownerDocument !== document ||
        node.nodeName !== "SCRIPT" || node.hasAttribute("src")) {
      return;
    }
    const removal = filters.has("SCRIPT");
    const substitution = replacements.length && trusted();
    if (!removal && !substitution) return;
    if (removal ? !budget || !textBudget : !replacementBudget || !replacementTextBudget) {
      if (removal) stop();
      return;
    }
    if (removal) --budget;
    else --replacementBudget;
    const text = readText(node, !removal);
    if (text === null) return;
    const remove = removes(node.nodeName, text);
    if (!remove && !substitution) return;

    // Dynamic inline scripts run before their insertion is delivered to the observer.
    const queued = observer.takeRecords();
    if (queued.length > MAX_DEFERRED_MUTATIONS - pending.length) {
      stop();
      return;
    }
    if (queued.length) {
      pending.push(...queued);
      if (timer === null) {
        timer = window.setTimeout(flush, 0);
      }
    }
    if (document.currentScript || couldBeDynamic(node)) {
      return;
    }
    if (remove) {
      event.preventDefault();
      node.textContent = "";
    } else {
      replace(node, text);
    }
  }

  function detach() {
    if (!attached) {
      return;
    }
    attached = false;
    observer.disconnect();
    document.removeEventListener(SCRIPT_EVENT, before, true);
    document.removeEventListener("readystatechange", ready);
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  }

  function stop() {
    observing = false;
    detach();
    pending = [];
  }

  function ready() {
    if (!attached || document.readyState === "loading") {
      return;
    }
    const remaining = observer.takeRecords();
    if (remaining.length > budget - pending.length) {
      stop();
      return;
    }
    const queued = pending.concat(remaining);
    pending = [];
    detach();
    // A replacement may stop this instance during a synchronous mutation callback.
    finalDrain = true;
    try {
      apply(queued);
    } finally {
      stop();
    }
  }

  const observer = new window.MutationObserver(records => {
    if (attached) {
      apply(records);
    }
  });
  observer.observe(document, { childList: true, subtree: true, characterData: includesTextNodes || includesNoscript });
  if (filters.has("SCRIPT") || replacements.length) {
    document.addEventListener(SCRIPT_EVENT, before, true);
  }
  document.addEventListener("readystatechange", ready);
  if (document.documentElement && filters.size) {
    const visible = window.NodeFilter.SHOW_ELEMENT | (includesTextNodes ? window.NodeFilter.SHOW_TEXT : 0);
    const walker = document.createTreeWalker(document.documentElement, visible);
    for (let node = walker.nextNode(); node && applyNode(node); node = walker.nextNode()) {
      // The tree walker sees nodes that were inserted before the observer started.
    }
  }
  return stop;
}

var NodeTextScriptlets = Object.freeze({ start });
