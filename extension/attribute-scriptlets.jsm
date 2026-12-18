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
const MAX_VISITED_ELEMENTS = 8192;
const MAX_MUTATION_RECORDS = 256;
const MAX_ADDED_NODE_CHECKS = 1024;
const SAFE_ATTRIBUTES = new Set([
  "class", "id", "title", "hidden", "disabled", "checked", "selected", "readonly", "required", "multiple",
  "open", "tabindex", "role",
]);

let validationFragment = null;
let generation = 0;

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
  if (!args.length || args.length > 3 || !args[0] || args[0].length > MAX_SELECTOR_LENGTH) {
    return null;
  }
  const attributes = args[0].split(/\s*\|\s*/).map(attr => attr.toLowerCase());
  if (attributes.length > MAX_REMOVED_ATTRIBUTES || !attributes.every(validAttribute)) {
    return null;
  }
  const behavior = args[2] || "";
  const immediate = behavior === "" || behavior === "asap" || behavior === "loading";
  if (!immediate && behavior !== "complete" && behavior !== "idle" && behavior !== "3") {
    return null;
  }
  const base = args[1] || "";
  const selector = attributes.map(attr => {
    const suffix = "[" + attr.replace(/\./g, "\\.") + "]";
    return base.includes(suffix) ? base : base + suffix;
  }).join(",");
  return validSelector(selector) ? { selector, attributes, immediate } : null;
}

function start(document, rules) {
  const window = document.defaultView;
  if (!window) {
    return null;
  }
  // Keep the native Xray view: page-defined methods and accessors are not called.
  const elementPrototype = window.Element.prototype;
  const matches = elementPrototype.matches || elementPrototype.mozMatchesSelector;
  const getAttribute = elementPrototype.getAttribute;
  const setAttribute = elementPrototype.setAttribute;
  const removeAttribute = elementPrototype.removeAttribute;
  if (typeof matches !== "function") {
    return null;
  }
  const installedGeneration = generation;
  const initialRules = rules.filter(rule => rule.immediate);
  const readyRules = rules.filter(rule => !rule.immediate);
  const persistentRules = readyRules.filter(rule => !rule.attributes);
  let observer = null;
  let timer = null;
  let stopped = false;
  let started = false;
  let visits = MAX_VISITED_ELEMENTS;

  function stop() {
    if (stopped) {
      return;
    }
    stopped = true;
    document.removeEventListener("readystatechange", ready, true);
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (timer) {
      timer.cancel();
      timer = null;
    }
    // Attribute writes belong to the page after application; cleanup only stops future writes.
  }

  function live() {
    return !stopped && installedGeneration === generation;
  }

  function scan(activeRules) {
    if (!live()) {
      return;
    }
    try {
      for (const rule of activeRules) {
        if (!live()) {
          return;
        }
        // Snapshot each rule before writing: an attribute write can change later selector matches.
        // A fresh bounded walk preserves rule order; at most MAX_VISITED_ELEMENTS references survive a pass.
        const targets = [];
        const walker = document.createTreeWalker(document, window.NodeFilter.SHOW_ELEMENT);
        for (let element = walker.nextNode(); element; element = walker.nextNode()) {
          if (visits === 0) {
            stop();
            return;
          }
          visits--;
          if (element.namespaceURI !== HTML_NAMESPACE) {
            continue;
          }
          if (Reflect.apply(matches, element, [rule.selector])) {
            targets.push(element);
          }
        }
        for (const element of targets) {
          if (!live()) {
            return;
          }
          if (rule.attributes) {
            for (const attr of rule.attributes) {
              if (Reflect.apply(getAttribute, element, [attr]) !== null) {
                Reflect.apply(removeAttribute, element, [attr]);
                if (!live()) {
                  return;
                }
              }
            }
          } else if (Reflect.apply(getAttribute, element, [rule.attr]) !== rule.value) {
            Reflect.apply(setAttribute, element, [rule.attr, rule.value]);
          }
        }
      }
    } catch (_) {
      stop();
    }
  }

  function mutated(records) {
    if (!live()) {
      return;
    }
    if (records.length > MAX_MUTATION_RECORDS) {
      stop();
      return;
    }
    if (timer) {
      return;
    }
    // Text-only additions do not trigger the pinned scriptlet's rescan or consume its scan budget.
    let remaining = MAX_ADDED_NODE_CHECKS;
    let addedElement = false;
    for (const record of records) {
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
      if (addedElement) {
        break;
      }
    }
    if (!addedElement) {
      return;
    }
    try {
      timer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
      timer.initWithCallback({ notify() { timer = null; scan(persistentRules); } }, 0, Ci.nsITimer.TYPE_ONE_SHOT);
    } catch (_) {
      stop();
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
      if (persistentRules.length) {
        observer = new window.MutationObserver(mutated);
        observer.observe(document, { childList: true, subtree: true });
      }
      scan(readyRules);
    } catch (_) {
      stop();
    }
  }

  scan(initialRules);
  if (live() && readyRules.length) {
    document.addEventListener("readystatechange", ready, true);
    ready();
  }
  return stop;
}

function clear() {
  generation++;
}

var AttributeScriptlets = { parse, parseRemoval, start, clear };
