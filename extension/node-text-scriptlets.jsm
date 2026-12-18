// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["NodeTextScriptlets"];

const MAX_NODE_TEXT = 64 * 1024;
const MAX_DOCUMENT_TEXT = 4 * 1024 * 1024;
const MAX_TEXT_CHILDREN = 256;
const MAX_ADDED_NODES = 8192;
const MAX_DEFERRED_MUTATIONS = 256;
const MAX_DYNAMIC_CHECK_NODES = 256;
const MAX_ANCESTORS = 64;
const SCRIPT_EVENT = "beforescriptexecute";
const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";

function matchesPredicate(predicate, text) {
  return predicate.all || (predicate.regex ? predicate.regex.test(text) : text.includes(predicate.literal));
}

function start(document, rules) {
  const window = document.defaultView;
  if (!window || document.readyState !== "loading") {
    return null;
  }
  const filters = new Map();
  for (const rule of rules) {
    if (!filters.has(rule.nodeName)) {
      filters.set(rule.nodeName, []);
    }
    filters.get(rule.nodeName).push(rule);
  }

  let pending = [];
  let timer = null;
  let budget = MAX_ADDED_NODES;
  let textBudget = MAX_DOCUMENT_TEXT;
  let observing = true;
  let attached = true;
  let finalDrain = false;

  function matches(node) {
    if (node.namespaceURI !== HTML_NAMESPACE || !filters.has(node.nodeName)) {
      return false;
    }
    let count = 0;
    let size = 0;
    const parts = [];
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (++count > MAX_TEXT_CHILDREN) {
        return false;
      }
      if (child.nodeType === window.Node.COMMENT_NODE) {
        continue;
      }
      if (child.nodeType !== window.Node.TEXT_NODE && child.nodeType !== window.Node.CDATA_SECTION_NODE) {
        return false;
      }
      const length = child.length;
      if (length > MAX_NODE_TEXT - size || length > textBudget) {
        return false;
      }
      size += length;
      textBudget -= length;
      parts.push(child.data);
    }
    const text = parts.join("");
    return text.length !== 0 && filters.get(node.nodeName)
      .some(rule => matchesPredicate(rule, text) && (!rule.excludes || !matchesPredicate(rule.excludes, text)));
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
    if (node.ownerDocument === document && matches(node) && observing) {
      node.setAttribute("data-dryq341-observer", "matched");
    }
    return true;
  }

  function apply(records) {
    if (!readsAllowed() || records.length > budget) {
      stop();
      return;
    }
    budget -= records.length;
    for (const record of records) {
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
    if (!budget || !textBudget) {
      stop();
      return;
    }
    --budget;
    if (!matches(node)) {
      return;
    }
    node.setAttribute("data-dryq341-event", "entered");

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
      node.setAttribute("data-dryq341-event", "dynamic");
      return;
    }
    // Measure whether this browser executes the newly assigned source or an earlier snapshot.
    node.textContent = node.textContent.split("D341_ORIGINAL").join("D341_MODIFIED");
    node.setAttribute("data-dryq341-event", "updated");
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
  observer.observe(document, { childList: true, subtree: true });
  if (filters.has("SCRIPT")) {
    document.addEventListener(SCRIPT_EVENT, before, true);
  }
  document.addEventListener("readystatechange", ready);
  if (document.documentElement) {
    const walker = document.createTreeWalker(document.documentElement, window.NodeFilter.SHOW_ELEMENT);
    for (let node = walker.nextNode(); node && applyNode(node); node = walker.nextNode()) {
      // The tree walker sees nodes that were inserted before the observer started.
    }
  }
  return stop;
}

var NodeTextScriptlets = Object.freeze({ start });
