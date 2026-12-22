// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["AttributeScriptlets"];

const { classes: Cc, interfaces: Ci } = Components;
const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
const MAX_SELECTOR_LENGTH = 512;
const MAX_ATTRIBUTE_LENGTH = 64;
const MAX_REMOVED_ATTRIBUTES = 8;
const MAX_ATTRIBUTE_INTEGER = 32767;
const MAX_TRUSTED_VALUE_LENGTH = 1024;
const MAX_VISITED_ELEMENTS = 8192;
const MAX_MUTATION_RECORDS = 256;
const MAX_ADDED_NODE_CHECKS = 1024;
const MAX_QUIT_AFTER_SECONDS = 1000;
const SAFE_ATTRIBUTES = new Set([
  "class", "id", "title", "hidden", "disabled", "checked", "selected", "readonly", "required", "multiple",
  "open", "tabindex", "role",
]);

let validationFragment = null;
let generation = 0;
const timedSessions = new Set();

function parse(args) {
  if (args.length < 2 || args.length > 3) {
    return null;
  }
  const selector = args[0];
  const attr = args[1].toLowerCase();
  if (!validAttribute(attr) || !validSelector(selector)) {
    return null;
  }
  let value = args.length === 3 ? args[2] : "";
  if (/^\d+$/.test(value)) {
    const number = Number(value);
    if (number > MAX_ATTRIBUTE_INTEGER) {
      return null;
    }
    value = String(number);
  } else if (!/^(?:true|false)?$/i.test(value)) {
    return null;
  }
  return { selector, attr, value };
}

function validAttribute(attr) {
  return attr.length <= MAX_ATTRIBUTE_LENGTH &&
    (SAFE_ATTRIBUTES.has(attr) || /^(?:aria|data)-[a-z0-9][a-z0-9_.-]*$/.test(attr));
}

function parseTrusted(args) {
  if (args.length < 2 || args.length > 3) return null;
  const selector = args[0];
  const attr = args[1].toLowerCase();
  const value = args.length === 3 ? args[2] : "";
  if (!validAttribute(attr) || !validSelector(selector) || value.length > MAX_TRUSTED_VALUE_LENGTH ||
      /[\x00-\x1f\x7f]/.test(value) || /^\[.*\]$/.test(value)) return null;
  return { selector, attr, value, requiresTrust: true };
}

function validSelector(selector) {
  if (!selector || selector.length > MAX_SELECTOR_LENGTH || /[\x00-\x1f\x7f]/.test(selector)) {
    return false;
  }
  try {
    if (!validationFragment) {
      const parser = Cc["@mozilla.org/xmlextras/domparser;1"].createInstance(Ci.nsIDOMParser);
      const document = parser.parseFromString("<!doctype html>", "text/html");
      validationFragment = document.createDocumentFragment();
    }
    validationFragment.querySelector(selector);
    return true;
  } catch (_) {
    return false;
  }
}

function parseRemoval(args) {
  const timed = args.length === 5;
  if (!args.length || (args.length > 3 && !timed) || !args[0] || args[0].length > MAX_SELECTOR_LENGTH) {
    return null;
  }
  let quitAfter = null;
  if (timed) {
    if (args[2] !== "asap" || args[3] !== "quitAfter" || !/^\d{1,4}$/.test(args[4])) return null;
    quitAfter = Number(args[4]);
    if (quitAfter < 1 || quitAfter > MAX_QUIT_AFTER_SECONDS) return null;
  }
  const attributes = args[0].split(/\s*\|\s*/).map(attr => attr.toLowerCase());
  if (attributes.length > MAX_REMOVED_ATTRIBUTES ||
      !attributes.every(attr => attr === "style" || attr === "onerror" || validAttribute(attr))) {
    return null;
  }
  const behavior = args[2] || "";
  const immediate = behavior === "" || behavior === "asap" || behavior === "loading" || behavior === "stay";
  if (!immediate && behavior !== "complete" && behavior !== "idle" && behavior !== "3") {
    return null;
  }
  const base = args[1] || "";
  const selector = attributes.map(attr => {
    const suffix = "[" + attr.replace(/\./g, "\\.") + "]";
    return base.includes(suffix) ? base : base + suffix;
  }).join(",");
  return validSelector(selector) ? { selector, attributes, immediate, stay: behavior === "stay", quitAfter } : null;
}

function parseClassRemoval(args) {
  if (!args.length || args.length > 3 || !args[0] || args[0].length > MAX_SELECTOR_LENGTH) {
    return null;
  }
  const classes = args[0].split(/\s*\|\s*/);
  if (classes.length > MAX_REMOVED_ATTRIBUTES ||
      !classes.every(token => token.length <= MAX_ATTRIBUTE_LENGTH && /^-?[_a-zA-Z][_a-zA-Z0-9-]*$/.test(token))) {
    return null;
  }
  const behavior = args[2] || "";
  if (!["", "complete", "stay", "complete stay", "stay complete"].includes(behavior)) {
    return null;
  }
  const base = args[1] || "";
  const selector = classes.map(token => base + "." + token).join(",");
  return validSelector(selector) ? { selector, classes, immediate: !behavior.includes("complete"),
    stay: behavior.includes("stay") } : null;
}

function start(document, rules, stillTrusted = () => false) {
  const window = document.defaultView;
  if (!window) {
    return null;
  }
  // Keep the native Xray view: page-defined methods and accessors are not called.
  const elementPrototype = window.Element.prototype;
  const matches = elementPrototype.matches || elementPrototype.mozMatchesSelector;
  const getAttribute = elementPrototype.getAttribute;
  const setAttribute = elementPrototype.setAttribute;
  const contains = window.Node.prototype.contains;
  const removeAttribute = elementPrototype.removeAttribute;
  const classList = Object.getOwnPropertyDescriptor(elementPrototype, "classList").get;
  const removeClass = window.DOMTokenList.prototype.remove;
  if (typeof matches !== "function") {
    return null;
  }
  const installedGeneration = generation;
  const initialRules = rules.filter(rule => rule.immediate);
  const readyRules = rules.filter(rule => !rule.immediate);
  const persistentRules = readyRules.filter(rule => !rule.attributes);
  const persistentAttributes = persistentRules.filter(rule => !rule.classes);
  const stayRemovals = rules.filter(rule => rule.attributes && rule.stay);
  const classActive = new Set();
  const classPending = new Set();
  let observer = null;
  let timer = null;
  let pendingStay = false;
  let pendingChildren = false;
  let classObserver = null;
  let classTimer = null;
  let stopped = false;
  let started = false;
  let visits = MAX_VISITED_ELEMENTS;
  const timedRules = new Map();
  const timedStarted = new Set();
  // Timed rules share one work allowance without consuming the legacy families' visit budget.
  let timedWork = MAX_VISITED_ELEMENTS;
  let timedStopped = false;
  let clock = null;
  if (rules.some(rule => rule.quitAfter)) {
    try {
      const performance = window.performance, now = performance.now;
      if (typeof now === "function") clock = () => Reflect.apply(now, performance, []);
    } catch (_) {}
  }

  function unlinkTimed() {
    if (timedRules.size) return;
    timedSessions.delete(stopTimed);
    try { window.removeEventListener("pagehide", stopTimed, true); } catch (_) {}
  }

  function expire(rule, state) {
    if (timedRules.get(rule) !== state) return;
    timedRules.delete(rule);
    try { if (state.observer) state.observer.disconnect(); } catch (_) {}
    try { if (state.timer) state.timer.cancel(); } catch (_) {}
    state.observer = state.timer = null;
    unlinkTimed();
  }

  function stopTimed() {
    timedStopped = true;
    for (const [rule, state] of timedRules) expire(rule, state);
    unlinkTimed();
  }

  function ruleActive(rule) {
    if (!rule.quitAfter) return true;
    const state = timedRules.get(rule);
    if (timedStopped || !state) return false;
    try {
      if (live() && (state.deadline === null || clock() < state.deadline)) return true;
    } catch (_) {}
    expire(rule, state);
    return false;
  }

  function timedStep() {
    if (timedStopped) return false;
    if (timedWork === 0) { stopTimed(); return false; }
    --timedWork;
    return true;
  }

  function stop() {
    if (stopped) {
      return;
    }
    stopped = true;
    stopTimed();
    document.removeEventListener("readystatechange", ready, true);
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (timer) {
      timer.cancel();
      timer = null;
    }
    if (classObserver) {
      classObserver.disconnect();
      classObserver = null;
    }
    if (classTimer) {
      classTimer.cancel();
      classTimer = null;
    }
    // Attribute writes belong to the page after application; cleanup only stops future writes.
  }

  function live() {
    return !stopped && installedGeneration === generation;
  }

  function scan(activeRules, roots = null, rootOnly = false) {
    if (!live()) {
      return;
    }
    try {
      for (const rule of activeRules) {
        if (!live()) {
          return;
        }
        if (!ruleActive(rule)) continue;
        if (rule.requiresTrust && !stillTrusted()) continue;
        // Snapshot each rule before writing: an attribute write can change later selector matches.
        // A fresh bounded walk preserves rule order; at most MAX_VISITED_ELEMENTS references survive a pass.
        const targets = [];
        if (roots) {
          const seen = new Set();
          for (const root of roots) {
            if (!ruleActive(rule)) break;
            if (root.ownerDocument !== document || !Reflect.apply(contains, document, [root])) continue;
            const walker = document.createTreeWalker(root, window.NodeFilter.SHOW_ELEMENT);
            for (let element = rootOnly ? root : walker.nextNode(); element;
                 element = rootOnly ? null : walker.nextNode()) {
              if (!ruleActive(rule)) break;
              if (!timedStep()) break;
              if (element.namespaceURI === HTML_NAMESPACE && !seen.has(element) &&
                  Reflect.apply(matches, element, [rule.selector])) {
                seen.add(element);
                targets.push(element);
              }
            }
          }
        } else {
          const walker = document.createTreeWalker(document, window.NodeFilter.SHOW_ELEMENT);
          for (let element = walker.nextNode(); element; element = walker.nextNode()) {
            if (rule.quitAfter && !ruleActive(rule)) break;
            if (rule.quitAfter) {
              if (!timedStep()) break;
            } else {
              if (visits === 0) {
                stop();
                return;
              }
              visits--;
            }
            if (element.namespaceURI !== HTML_NAMESPACE) {
              continue;
            }
            if (Reflect.apply(matches, element, [rule.selector])) {
              targets.push(element);
            }
          }
        }
        for (const element of targets) {
          if (!live()) {
            return;
          }
          if (!ruleActive(rule)) break;
          if (rule.requiresTrust && !stillTrusted()) break;
          if (rule.classes) {
            const list = Reflect.apply(classList, element, []);
            Reflect.apply(removeClass, list, rule.classes);
            if (!live()) {
              return;
            }
          } else if (rule.attributes) {
            for (const attr of rule.attributes) {
              if (rule.quitAfter && (!ruleActive(rule) || !timedStep() || window.document !== document ||
                  element.ownerDocument !== document || !Reflect.apply(contains, document, [element]))) break;
              if (Reflect.apply(getAttribute, element, [attr]) !== null) {
                Reflect.apply(removeAttribute, element, [attr]);
                if (!live()) {
                  return;
                }
              }
            }
          } else if (Reflect.apply(getAttribute, element, [rule.attr]) !== rule.value) {
            // An earlier attribute write can synchronously detach or adopt a later target.
            if (rule.requiresTrust && (!stillTrusted() || window.document !== document ||
                element.ownerDocument !== document || !Reflect.apply(contains, document, [element]))) continue;
            Reflect.apply(setAttribute, element, [rule.attr, rule.value]);
          }
        }
      }
    } catch (_) {
      if (activeRules.every(rule => rule.quitAfter)) stopTimed();
      else stop();
    }
  }

  function startTimed(rule) {
    if (!live() || timedStopped || !clock || timedStarted.has(rule)) return;
    timedStarted.add(rule);
    const state = {observer: null, timer: null, deadline: null};
    timedRules.set(rule, state);
    try {
      timedSessions.add(stopTimed);
      window.addEventListener("pagehide", stopTimed, true);
      scan([rule]);
      if (!ruleActive(rule)) return;
      state.observer = new window.MutationObserver(records => {
        if (!ruleActive(rule)) return;
        if (records.length > MAX_MUTATION_RECORDS) { expire(rule, state); return; }
        let checks = MAX_ADDED_NODE_CHECKS;
        const roots = [];
        for (const record of records) {
          if (!timedStep()) return;
          // Pinned ASAP ignores attribute-only records; detached removals are outside this subset.
          for (const node of record.addedNodes) {
            if (!timedStep()) return;
            if (checks-- === 0) { expire(rule, state); return; }
            if (node.nodeType === window.Node.ELEMENT_NODE) roots.push(node);
          }
        }
        for (const root of roots) {
          if (!ruleActive(rule)) break;
          // Match the added root first, then take the descendant snapshot after any root mutation.
          scan([rule], [root], true);
          if (ruleActive(rule) && root.ownerDocument === document &&
              Reflect.apply(contains, document, [root]) && root.childElementCount) scan([rule], [root]);
        }
      });
      state.observer.observe(document, {childList: true, subtree: true});
      // The pinned ASAP countdown starts at observation, independent of the document's load milestone.
      state.deadline = clock() + rule.quitAfter * 1000;
      state.timer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
      state.timer.initWithCallback({notify() { expire(rule, state); }}, rule.quitAfter * 1000,
        Ci.nsITimer.TYPE_ONE_SHOT);
    } catch (_) { expire(rule, state); }
  }

  function mutated(records) {
    if (!live()) {
      return;
    }
    if (records.length > MAX_MUTATION_RECORDS) {
      stop();
      return;
    }
    // Text-only additions do not trigger the pinned scriptlet's rescan or consume its scan budget.
    let remaining = MAX_ADDED_NODE_CHECKS;
    let attributesChanged = false;
    let addedElement = false;
    for (const record of records) {
      if (record.type === "attributes" && stayRemovals.length) {
        attributesChanged = true;
        continue;
      }
      for (let index = 0; index < record.addedNodes.length; index++) {
        if (remaining === 0) {
          stop();
          return;
        }
        remaining--;
        if (record.addedNodes[index].nodeType === window.Node.ELEMENT_NODE) {
          addedElement = true;
          break;
        }
      }
    }
    pendingStay = pendingStay || attributesChanged || (addedElement && stayRemovals.length !== 0);
    pendingChildren = pendingChildren || addedElement;
    if ((!pendingStay && !pendingChildren) || timer) {
      return;
    }
    try {
      timer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
      timer.initWithCallback({ notify() {
        timer = null;
        const scanStay = pendingStay;
        const scanChildren = pendingChildren;
        pendingStay = pendingChildren = false;
        scan(rules.filter(rule => (scanStay && rule.attributes && rule.stay) ||
          (scanChildren && started && persistentAttributes.includes(rule))));
      } }, 0, Ci.nsITimer.TYPE_ONE_SHOT);
    } catch (_) {
      stop();
    }
  }

  function classMutated(records) {
    if (!live()) {
      return;
    }
    if (records.length > MAX_MUTATION_RECORDS) {
      stop();
      return;
    }
    let remaining = MAX_ADDED_NODE_CHECKS;
    let relevant = false;
    for (const record of records) {
      if (record.type === "attributes") {
        relevant = true;
        break;
      }
      for (const nodes of [record.addedNodes, record.removedNodes]) {
        for (const node of nodes) {
          if (remaining-- === 0) {
            stop();
            return;
          }
          if (node.nodeType === window.Node.ELEMENT_NODE) {
            relevant = true;
            break;
          }
        }
        if (relevant) break;
      }
      if (relevant) break;
    }
    if (!relevant) return;
    for (const rule of classActive) {
      classPending.add(rule);
    }
    if (!classPending.size || classTimer) return;
    try {
      classTimer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
      classTimer.initWithCallback({ notify() {
        classTimer = null;
        const pending = Array.from(classPending).filter(rule => classActive.has(rule));
        classPending.clear();
        scan(pending);
        if (document.readyState === "complete") {
          for (const rule of pending) {
            if (!rule.stay) classActive.delete(rule);
          }
          if (!classActive.size && classObserver) {
            classObserver.disconnect();
            classObserver = null;
          }
        }
      } }, 0, Ci.nsITimer.TYPE_ONE_SHOT);
    } catch (_) {
      stop();
    }
  }

  function observeClasses() {
    if (live() && !classObserver && classActive.size) {
      classObserver = new window.MutationObserver(classMutated);
      classObserver.observe(document, { attributes: true, attributeFilter: ["class"], childList: true, subtree: true });
    }
  }

  function startRules(activeRules) {
    for (const rule of activeRules) {
      if (!live()) return;
      if (rule.quitAfter) { startTimed(rule); continue; }
      scan([rule]);
      if (!live()) return;
      if (rule.classes) {
        if (classObserver) classMutated(classObserver.takeRecords());
        if (!live()) return;
        classActive.add(rule);
        observeClasses();
      }
    }
  }

  function ready() {
    // The pinned default runAt=idle is document.readyState=complete.
    if (!live() || started || document.readyState !== "complete") {
      return;
    }
    started = true;
    document.removeEventListener("readystatechange", ready, true);
    try {
      if (persistentAttributes.length && !observer) {
        observer = new window.MutationObserver(mutated);
        observer.observe(document, { childList: true, subtree: true, attributes: stayRemovals.length !== 0 });
      }
      startRules(readyRules);
    } catch (_) {
      stop();
    }
  }

  try {
    if (stayRemovals.length) {
      observer = new window.MutationObserver(mutated);
      observer.observe(document, { childList: true, subtree: true, attributes: true });
    }
    startRules(initialRules);
  } catch (_) {
    stop();
  }
  if (live() && readyRules.length) {
    document.addEventListener("readystatechange", ready, true);
    ready();
  }
  return stop;
}

function clear() {
  generation++;
  for (const stop of timedSessions) stop();
}

var AttributeScriptlets = { parse, parseTrusted, parseRemoval, parseClassRemoval, start, clear };
