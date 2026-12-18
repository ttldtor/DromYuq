// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["AttributeScriptlets"];

const { classes: Cc, interfaces: Ci } = Components;
const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
const MAX_SELECTOR_LENGTH = 512;
const MAX_ATTRIBUTE_LENGTH = 64;
const MAX_ATTRIBUTE_INTEGER = 32767;
const MAX_VISITED_ELEMENTS = 8192;
const MAX_SELECTOR_CHECKS = 32768;
const MAX_MUTATION_RECORDS = 256;
const SAFE_ATTRIBUTES = new Set([
  "class", "id", "title", "hidden", "disabled", "checked", "selected", "readonly", "required", "multiple",
  "open", "tabindex", "role",
]);

let validationFragment = null;

function parse(args) {
  if (args.length < 2 || args.length > 3) {
    return null;
  }
  const selector = args[0];
  const attr = args[1].toLowerCase();
  if (!selector || selector.length > MAX_SELECTOR_LENGTH || /[\x00-\x1f\x7f]/.test(selector) ||
      attr.length > MAX_ATTRIBUTE_LENGTH ||
      (!SAFE_ATTRIBUTES.has(attr) && !/^(?:aria|data)-[a-z0-9][a-z0-9_.-]*$/.test(attr))) {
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
  try {
    if (!validationFragment) {
      const parser = Cc["@mozilla.org/xmlextras/domparser;1"].createInstance(Ci.nsIDOMParser);
      const document = parser.parseFromString("<!doctype html>", "text/html");
      validationFragment = document.createDocumentFragment();
    }
    validationFragment.querySelector(selector);
  } catch (_) {
    return null;
  }
  return { selector, attr, value };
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
  if (typeof matches !== "function") {
    return null;
  }
  let observer = null;
  let timer = null;
  let stopped = false;
  let started = false;
  let visits = MAX_VISITED_ELEMENTS;
  let checks = MAX_SELECTOR_CHECKS;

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

  function scan() {
    if (stopped) {
      return;
    }
    try {
      // Recheck the bounded document so contextual selectors also see new siblings and ancestors.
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
        for (const rule of rules) {
          if (checks === 0) {
            stop();
            return;
          }
          checks--;
          if (Reflect.apply(matches, element, [rule.selector]) &&
              Reflect.apply(getAttribute, element, [rule.attr]) !== rule.value) {
            Reflect.apply(setAttribute, element, [rule.attr, rule.value]);
            // Synchronous DOM mutation listeners may reload rules and stop this pass.
            if (stopped) {
              return;
            }
          }
        }
      }
    } catch (_) {
      stop();
    }
  }

  function mutated(records) {
    if (stopped) {
      return;
    }
    if (records.length > MAX_MUTATION_RECORDS) {
      stop();
      return;
    }
    if (timer || !records.some(record => record.addedNodes.length !== 0)) {
      return;
    }
    try {
      timer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
      timer.initWithCallback({ notify() { timer = null; scan(); } }, 0, Ci.nsITimer.TYPE_ONE_SHOT);
    } catch (_) {
      stop();
    }
  }

  function ready() {
    // The pinned default runAt=idle is document.readyState=complete.
    if (stopped || started || document.readyState !== "complete") {
      return;
    }
    started = true;
    document.removeEventListener("readystatechange", ready, true);
    try {
      observer = new window.MutationObserver(mutated);
      observer.observe(document, { childList: true, subtree: true });
      scan();
    } catch (_) {
      stop();
    }
  }

  document.addEventListener("readystatechange", ready, true);
  ready();
  return stop;
}

var AttributeScriptlets = { parse, start };
