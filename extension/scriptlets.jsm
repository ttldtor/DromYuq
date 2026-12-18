// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["ScriptletFilters"];

const { interfaces: Ci, utils: Cu } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
const { HostnameScopes } = Cu.import("chrome://dromyuq/content/hostname-scopes.jsm", {});
const DOCUMENT_TOPIC = "document-element-inserted";
const MAX_RULES = 128;
const MAX_DOMAINS = 16;
const MAX_DOCUMENTS = 128;
const MAX_INTEGER_MAGNITUDE = 0x7FFF;
const RESERVED = new Set(("await break case catch class const continue debugger default delete do else enum export " +
  "extends false finally for function if implements import in instanceof interface let new null package private " +
  "protected public return static super switch this throw true try typeof var void while with yield " +
  "__proto__ prototype constructor undefined NaN Infinity eval arguments Components ChromeUtils").split(" "));
const VALUES = new Map([["true", true], ["false", false], ["null", null], ["undefined", undefined],
                        ["''", ""], ["", ""]]);
const CALLABLES = new Map([
  ["noopFunc", () => undefined],
  ["trueFunc", () => true],
  ["falseFunc", () => false],
  ["throwFunc", () => { throw ""; }],
]);

let active = [];
let hasEntityScopes = false;
let registered = false;
let documents = new Set();
let owned = new WeakMap();
let seen = new WeakSet();

function parse(source) {
  const match = /^([^#]+)(#@?#)\+js\(([^()]*)\)$/.exec(source);
  if (!match) {
    return null;
  }
  const positive = [];
  const negative = [];
  const scopes = match[1].split(",");
  if (scopes.length > MAX_DOMAINS) {
    return { limit: true };
  }
  for (const raw of scopes) {
    const text = raw.trim();
    const excluded = text.startsWith("~");
    const host = (excluded ? text.slice(1) : text).toLowerCase();
    const suffix = HostnameScopes.entitySuffix;
    const name = host.endsWith(suffix) ? host.slice(0, -suffix.length) : host;
    if (name.length > 253 || !name.split(".").every(label =>
        /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
      return null;
    }
    (excluded ? negative : positive).push(host);
  }
  const exception = match[2] === "#@#";
  if (exception && !positive.length) {
    return null;
  }
  if (exception && !match[3].trim()) {
    return { positive, negative, exception, broad: true };
  }
  const args = match[3].split(",").map(value => value.trim());
  if (args.length !== 3 || !["set-constant", "set"].includes(args[0]) ||
      !/^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/.test(args[1]) ||
      RESERVED.has(args[1])) {
    return null;
  }
  const token = args[2];
  let value;
  let container, callable;
  if (VALUES.has(token)) {
    value = VALUES.get(token);
  } else if (CALLABLES.has(token)) {
    callable = token;
  } else if (token === "[]" || token === "emptyArr") {
    container = "array";
  } else if (token === "{}" || token === "emptyObj") {
    container = "object";
  } else if (/^-?\d+$/.test(token) && Math.abs(Number(token)) <= MAX_INTEGER_MAGNITUDE) {
    value = Number(token);
  } else {
    return null;
  }
  return { positive, negative, exception, name: args[1], value, container, callable, key: args[1] + ":" + token };
}

function compile(sources) {
  const rules = [];
  const acceptedLines = [];
  const limitedLines = [];
  for (const source of sources) {
    const rule = parse(source.text);
    if (!rule) {
      continue;
    }
    if (rule.limit || rules.length >= MAX_RULES) {
      limitedLines.push(source.line);
    } else {
      rules.push(rule);
      acceptedLines.push(source.line);
    }
  }
  // Withheld exceptions must not leave their corresponding positive rules active.
  return { rules: limitedLines.length ? [] : rules, acceptedLines: limitedLines.length ? [] : acceptedLines,
           limitedLines: limitedLines.length ? acceptedLines.concat(limitedLines) : [] };
}


function constantForPage(rule, page) {
  if (rule.callable) {
    const invoke = CALLABLES.get(rule.callable);
    // Export one page-owned wrapper per property without passing website input.
    return Cu.exportFunction(() => invoke(), page);
  }
  return rule.container ? Cu.cloneInto(rule.container === "array" ? [] : {}, page) : rule.value;
}

function clear() {
  for (const reference of documents) {
    const document = reference.get();
    if (!document) {
      continue;
    }
    try {
      const page = Cu.waiveXrays(document.defaultView);
      for (const record of owned.get(document) || []) {
        const descriptor = Object.getOwnPropertyDescriptor(page, record.name);
        if (descriptor && descriptor.get === record.get && descriptor.set === record.set && descriptor.configurable) {
          delete page[record.name];
        }
      }
    } catch (error) {
      // Closed documents and page-owned descriptor replacements are left alone.
    }
  }
  documents.clear();
  owned = new WeakMap();
}

const observer = {
  observe(subject) {
    if (!active.length) {
      return;
    }
    try {
      const document = subject.QueryInterface(Ci.nsIDOMDocument);
      const window = document.defaultView;
      const uri = document.nodePrincipal.URI;
      // The initial supported scope is a new top-level HTTP(S) document.
      if (!window || window.top !== window || !uri || (uri.scheme !== "http" && uri.scheme !== "https") ||
          seen.has(document)) {
        return;
      }
      seen.add(document);
      for (const reference of documents) {
        if (!reference.get()) {
          documents.delete(reference);
        }
      }
      if (documents.size >= MAX_DOCUMENTS) {
        return;
      }
      const host = uri.asciiHost.toLowerCase().replace(/\.$/, "");
      const keys = new Set(HostnameScopes.keys(host, hasEntityScopes));
      const selected = [];
      const exceptions = new Set();
      for (const rule of active) {
        const positive = rule.positive.some(domain => keys.has(domain));
        if (rule.exception) {
          if (positive && rule.broad) {
            return;
          }
          if (positive) {
            exceptions.add(rule.key);
          }
          continue;
        }
        // A negative entry exempts the same scriptlet across matching lines.
        if (rule.negative.some(domain => keys.has(domain))) {
          exceptions.add(rule.key);
        }
        if (positive) {
          selected.push(rule);
        }
      }
      const applicable = selected.filter(rule => !exceptions.has(rule.key));
      if (!applicable.length) {
        return;
      }
      const page = Cu.waiveXrays(window);
      const records = [];
      owned.set(document, records);
      documents.add(Cu.getWeakReference(document));
      for (const rule of applicable) {
        if (rule.name in page) {
          continue;
        }
        // Empty containers belong to this page. The setter never calls or coerces page input.
        const value = constantForPage(rule, page);
        const getter = Cu.exportFunction(() => value, page);
        let ownedGetter;
        let ownedSetter;
        const name = rule.name;
        const setter = Cu.exportFunction(assigned => {
          if (value === null || value === undefined || assigned === null || assigned === undefined ||
              typeof assigned === typeof value) {
            return;
          }
          const current = Object.getOwnPropertyDescriptor(page, name);
          if (current && current.get === ownedGetter && current.set === ownedSetter && current.configurable) {
            Object.defineProperty(page, name,
              { configurable: true, enumerable: true, writable: true, value: assigned });
          }
        }, page);
        Object.defineProperty(page, rule.name, { configurable: true, enumerable: true, get: getter, set: setter });
        const descriptor = Object.getOwnPropertyDescriptor(page, rule.name);
        ownedGetter = descriptor.get;
        ownedSetter = descriptor.set;
        records.push({ name: rule.name, get: descriptor.get, set: descriptor.set });
      }
    } catch (error) {
      // A detached page or a rejected property definition does not escape into browser callbacks.
    }
  }
};

function start() {
  if (!registered) {
    Services.obs.addObserver(observer, DOCUMENT_TOPIC, false);
    registered = true;
  }
}

function replace(rules) {
  clear();
  active = rules || [];
  const entity = domain => domain.endsWith(HostnameScopes.entitySuffix);
  hasEntityScopes = active.some(rule => rule.positive.some(entity) || rule.negative.some(entity));
  // Existing documents are intentionally not revisited after a rule replacement.
}

function stop() {
  active = [];
  hasEntityScopes = false;
  try {
    if (registered) {
      Services.obs.removeObserver(observer, DOCUMENT_TOPIC);
    }
  } finally {
    registered = false;
    clear();
    seen = new WeakSet();
  }
}

var ScriptletFilters = Object.freeze({ compile, replace, start, stop });
