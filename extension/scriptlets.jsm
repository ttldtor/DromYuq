// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["ScriptletFilters"];

const { classes: Cc, interfaces: Ci, utils: Cu } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
const { HostnameScopes } = Cu.import("chrome://dromyuq/content/hostname-scopes.jsm", {});
const { NodeTextScriptlets } = Cu.import("chrome://dromyuq/content/node-text-scriptlets.jsm", {});
const { AttributeScriptlets } = Cu.import("chrome://dromyuq/content/attribute-scriptlets.jsm", {});
const { XHRScriptlets } = Cu.import("chrome://dromyuq/content/xhr-scriptlets.jsm", {});
const JSON_SHAPE_PARSE = JSON.parse;
const JSON_RESPONSE_STRINGIFY = JSON.stringify;
const JSON_RESPONSE_SPLICE = Array.prototype.splice;
const DOCUMENT_TOPIC = "document-element-inserted";
const GLOBAL_TOPIC = "content-document-global-created";
const NO_WEBRTC_APP_ID = "{8de7fcbb-c55c-4fbe-bfc5-fc555c87dbc4}";
const NO_WEBRTC_APP_VERSION = "35.1.0";
const NATIVE_HANDLER_PATHS = new Map([
  ["HTMLScriptElement.prototype.onerror", "HTMLScriptElement"],
  ["HTMLScriptElement.prototype.onload", "HTMLScriptElement"],
  ["HTMLImageElement.prototype.onerror", "HTMLImageElement"],
]);
const TRUSTED_LIST_PREF = "extensions.dromyuq.trustedListSHA256";
const MAX_RULES_PER_FAMILY = 128;
const MAX_DOMAINS = 16;
const MAX_EXPANDED_DOMAINS = 128;
const MAX_EXPANDED_RULES_PER_FAMILY = 16;
const MAX_EXPANDED_MEMBERSHIPS = 4096;
const MAX_METHOD_PREDICATE_LENGTH = 128;
const MAX_SELECTOR_INPUT = 4096;
const MAX_SELECTOR_PROTOTYPES = 8;
const SELECTOR_ARGUMENT_TARGETS = new Map([
  ["document.querySelector", "querySelector"],
  ["document.getElementById", "getElementById"],
  ["Document.prototype.getElementById", "getElementById"],
  ["document.getElementsByClassName", "getElementsByClassName"],
]);
const COMPUTED_STYLE_VALUES = new Map([["display", "block"], ["visibility", "visible"], ["top", "0px"]]);
const MAX_SCRIPTLET_ARGUMENT_TEXT_LENGTH = 4096;
const MAX_REGEX_ALTERNATIVES = 16;
const MAX_CALLBACK_SOURCE_LENGTH = 16 * 1024;
const MAX_CURRENT_SCRIPT_CHILDREN = 256;
const MAX_CURRENT_SCRIPT_TOTAL_TEXT = 4 * 1024 * 1024;
const MAX_CURRENT_SCRIPT_CHECKS = 8192;
const MAX_CURRENT_SCRIPT_PATTERN_WORK = 16 * 1024 * 1024;
const MAX_NODE_TEXT_OPTION_PAIRS = 8;
const MAX_NODE_TEXT_CHANGES = 128;
const MAX_SCRIPT_REMOVAL_PATTERN_LENGTH = 512;
const MAX_SCRIPT_REMOVAL_ALTERNATIVES = 32;
const MAX_NODE_TEXT_FIXED_LETTERS = 32;
const MAX_NODE_TEXT_DELAY_DIGITS = 8;
const MAX_INERT_HTML_SELECTOR_LENGTH = 256;
const MAX_INERT_HTML_LOOKUPS = 128;
const MAX_INERT_HTML_WAIT_MS = 20000;
// UTF-8 needs at most three bytes per UTF-16 unit, bounding this read to 48 KiB without another value copy.
const MAX_COOKIE_TEXT_UNITS = 16 * 1024;
const MAX_COOKIE_ENTRIES = 128;
const MAX_COOKIE_MATCHES = 32;
const MAX_COOKIE_NAME_LENGTH = 128;
const MAX_COOKIE_PASSES = 2;
const MAX_COOKIE_SET_WRITES = 32;
const MAX_COOKIE_RELOAD_TABS = 128;
const MAX_COOKIE_RELOAD_KEYS_PER_TAB = 32;
const MAX_COOKIE_RELOAD_KEYS = 1024;
const COOKIE_NAME = /^[!#$%&'*+\-.0-9A-Z^_`a-z|~]+$/;
const MAX_STACK_TEXT_LENGTH = 16 * 1024;
const MAX_STACK_CHECKS = 8192;
const MAX_STACK_PATTERN_WORK = 16 * 1024 * 1024;
const STACK_EMPTY_PAGE_GLOBAL = "admiral";
const STACK_TARGETS = new Set(["Promise", "ResizeObserver", "Math.floor", "Promise.all", "decodeURI",
  STACK_EMPTY_PAGE_GLOBAL]);
const STACK_WITHOUT_SCRIPT_FILE = "/(?=^(?!.*\\.js))/";
const STACK_HTML_INSERT_TARGET = "HTMLElement.prototype.insertBefore";
const STACK_DOCUMENT_CREATE_TARGET = "document.createElement";
const STACK_ELEMENT_REMOVE_TARGET = "Element.prototype.remove";
const STACK_HTML_REMOVE_TARGET = "HTMLElement.prototype.remove";
const STACK_HTML_INSERT_NEEDLE = "/[A-Z] .+chunks\\/\\d{4}\\./";
const MAX_FETCH_URL_LENGTH = 16 * 1024;
const MAX_FETCH_THROTTLE_MS = 1000;
const MAX_JSON_PARSE_TEXT_LENGTH = 1024 * 1024;
const MAX_JSON_ARGUMENT_RENAME_WORK = 4 * MAX_JSON_PARSE_TEXT_LENGTH;
const MAX_JSON_PATHS_PER_LIST = 16;
const MAX_JSON_PATH_DEPTH = 8;
const MAX_JSON_PATH_SEGMENT_LENGTH = 64;
const MAX_JSON_DESCRIPTOR_STEPS = 8192;
const MAX_JSON_RESPONSE_TEXT_LENGTH = 16 * 1024;
const MAX_JSON_LITERAL_INSERTIONS = 16;
const MAX_JSON_RESPONSE_SERIALIZATION_WORK = 16 * MAX_JSON_RESPONSE_TEXT_LENGTH;
const MAX_JSON_DESCENDANT_TEXT_LENGTH = 256 * 1024;
const MAX_JSON_DESCENDANT_NODES = 1024;
const MAX_JSON_DESCENDANT_DEPTH = 64;
const MAX_JSON_DESCENDANT_TARGETS = 256;
const MAX_TRUSTED_CONSTANT_DEPTH = 8;
const MAX_TRUSTED_CONSTANT_VALUES = 256;
const UNSAFE_JSON_NAMES = new Set(["__proto__", "prototype", "constructor"]);
const FETCH_INIT_KEYS = ["method", "headers", "body", "referrer", "referrerPolicy", "mode", "credentials",
                         "cache", "redirect", "integrity", "keepalive", "signal", "window", "duplex", "priority", "url"];
const MAX_OPEN_ARGUMENTS = 16;
const MAX_OPEN_ARGUMENT_LENGTH = 4096;
const WINDOW_OPEN_ALIASES = new Set(["prevent-window-open", "no-window-open-if", "nowoif", "window.open-defuser"]);
const LISTENER_ALIASES = new Set(["prevent-addEventListener", "addEventListener-defuser", "aeld"]);
const NUMERIC_ARGUMENT_METHODS = new Set(["parseInt", "parseFloat", "Number"]);
const MAX_NUMERIC_ARGUMENT_UNITS = 64;
const STRING_ARGUMENT_METHODS = new Map([["String.prototype.startsWith", "startsWith"],
  ["String.prototype.indexOf", "indexOf"]]);
const MAX_STRING_ARGUMENT_UNITS = 4096;
const MAX_OUTBOUND_TEXT_UNITS = 4096;
const TEXT_DECODER_TARGET = "TextDecoder.prototype.decode";
const SHARED_HTML_AD_PATTERN = String.raw`/^\{"version":1,"type":"shared","html":"<template[ "<>=\\a-z-]+?` +
  String.raw`assistant-ads.+?\[\{\\"adDataToken\\":\\"eyJ[0-9A-Za-z]+$/`;
const SHARED_BODY_AD_PATTERN = String.raw`/^[0-9A-Za-z]+==\\",\\"body\\".+?hideThisAd.+?<\/template><\/span><\/template>"\}\n/`;
const CURRENT_SCRIPT_ALIASES = new Set(["abort-current-script", "abort-current-inline-script", "acs", "acis"]);
const CURRENT_STATIC_TARGETS = new Map([["Date.now", "Date"], ["Object.defineProperty", "Object"]]);
const CURRENT_EVENT_TARGET = "EventTarget.prototype.addEventListener";
const CURRENT_WINDOW_ONLOAD = "onload";
const PROTOTYPE_CONSTANTS = new Map([["adBlockerPop", "undefined"], ["adblockPlugin", "undefined"], ["special", "true"]]);
const CURRENT_DOCUMENT_METHODS = new Set(["createElement", "getElementsByTagName", "addEventListener", "write"]);
const PROPERTY_ABORTS = new Map([
  ["abort-on-property-read", "read"], ["aopr", "read"],
  ["abort-on-property-write", "write"], ["aopw", "write"],
]);
const TIMER_METHODS = new Map([
  ["prevent-setTimeout", "setTimeout"], ["no-setTimeout-if", "setTimeout"],
  ["setTimeout-defuser", "setTimeout"], ["nostif", "setTimeout"],
  ["prevent-setInterval", "setInterval"], ["no-setInterval-if", "setInterval"],
  ["setInterval-defuser", "setInterval"], ["nosiif", "setInterval"],
]);
const ANIMATION_FRAME_ALIASES = new Set([
  "prevent-requestAnimationFrame", "no-requestAnimationFrame-if", "norafif"
]);
const TIMER_ADJUSTMENTS = new Map([
  ["adjust-setTimeout", "setTimeout"], ["nano-setTimeout-booster", "setTimeout"], ["nano-stb", "setTimeout"],
  ["adjust-setInterval", "setInterval"], ["nano-setInterval-booster", "setInterval"], ["nano-sib", "setInterval"],
]);
const ANY_TIMER_DELAY = -1;
const DEFAULT_ADJUSTED_TIMER_DELAY = 1000;
const DEFAULT_TIMER_MULTIPLIER = 0.05;
const MIN_TIMER_MULTIPLIER = 0.001;
const MAX_TIMER_MULTIPLIER = 50;
const MAX_DOCUMENTS = 128;
const MAX_SCRIPTLET_ANCESTORS = 12;
const MAX_INTEGER_MAGNITUDE = 0x7FFF;
const MAX_CHAIN_ASSIGNMENTS = 64;
const MAX_STORAGE_KEY_LENGTH = 256;
const MAX_TRUSTED_STORAGE_VALUE_UNITS = 4 * 1024;
const STORAGE_METHODS = new Map([
  ["set-local-storage-item", "localStorage"],
  ["set-session-storage-item", "sessionStorage"],
]);
const TRUSTED_STORAGE_METHODS = new Map([
  ["trusted-set-local-storage-item", "localStorage"],
  ["trusted-set-session-storage-item", "sessionStorage"],
]);
const STORAGE_VALUES = new Set((
  "undefined null {} [] accept reject accepted rejected notaccepted allow disallow deny allowed denied approved " +
  "disapproved checked unchecked dismiss dismissed enable disable enabled disabled essential nonessential forbidden " +
  "forever hide hidden necessary required ok on off true t false f yes y no n all none functional granted done " +
  "decline declined closed next mandatory disagree agree set unset given"
).split(" ").concat("", '""', "$remove$"));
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
let jsonResponsesActive = false;
let trustedDigest = null;
let hasEntityScopes = false;
let hasAncestorScopes = false;
let registered = false;
let documents = new Set();
let owned = new WeakMap();
let xhrCaptured = new WeakMap();
let xhrCapturedPrototypes = new WeakMap();
let consoleClearSnapshots = new WeakMap();
let nativeConsoleAbortActive = false;

function xhrRealmView(window) {
  const document = window.document;
  const utils = window.QueryInterface(Ci.nsIInterfaceRequestor).getInterface(Ci.nsIDOMWindowUtils);
  const inner = utils.currentInnerWindowID;
  if (!document || !Number.isSafeInteger(inner) || inner <= 0) {
    return null;
  }
  const prototype = Cu.waiveXrays(window.XMLHttpRequest.prototype);
  if (Cu.isProxy(prototype)) {
    return null;
  }
  const constructor = Object.getOwnPropertyDescriptor(Cu.waiveXrays(window), "XMLHttpRequest");
  if (!constructor || !Object.prototype.hasOwnProperty.call(constructor, "value") ||
      typeof constructor.value !== "function" || Cu.isProxy(constructor.value)) {
    return null;
  }
  const methods = [];
  for (const name of ["open", "send", "abort"]) {
    const descriptor = Object.getOwnPropertyDescriptor(prototype, name);
    if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value") ||
        typeof descriptor.value !== "function" || Cu.isProxy(descriptor.value)) {
      methods.push(null);
      continue;
    }
    methods.push(Object.freeze({ value: Cu.waiveXrays(descriptor.value), configurable: descriptor.configurable,
      writable: descriptor.writable, enumerable: descriptor.enumerable }));
  }
  const events = XHRScriptlets.captureEventNatives(window);
  if (!events) return null;
  return { document: Cu.waiveXrays(document), prototype, inner, methods, events,
    constructor: Object.freeze({ value: Cu.waiveXrays(constructor.value), configurable: constructor.configurable,
      writable: constructor.writable, enumerable: constructor.enumerable }) };
}

const xhrGlobalObserver = {
  observe(subject) {
    try {
      const window = subject.QueryInterface(Ci.nsIDOMWindow);
      if (window.top !== window) return;
      const view = xhrRealmView(window);
      if (view && !xhrCaptured.has(view.document)) {
        if (!xhrCapturedPrototypes.has(view.prototype)) {
          xhrCapturedPrototypes.set(view.prototype, Object.freeze({ methods: Object.freeze(view.methods),
            constructor: view.constructor, events: view.events }));
        }
        xhrCaptured.set(view.document, { prototype: view.prototype, inner: view.inner });
      }
    } catch (_) {
      // Unsupported or unavailable realms keep native XHR behavior.
    }
  }
};

function xhrCaptureMatches(window, document) {
  try {
    const view = xhrRealmView(window);
    const key = Cu.waiveXrays(document);
    const captured = xhrCaptured.get(key);
    const original = view && xhrCapturedPrototypes.get(view.prototype);
    const same = (left, right) => left && right && left.value === right.value &&
      left.configurable === right.configurable && left.writable === right.writable &&
      left.enumerable === right.enumerable;
    if (!view || !captured || view.document !== key || captured.prototype !== view.prototype ||
        captured.inner !== view.inner || !original || !same(original.constructor, view.constructor) ||
        !original.methods.every((value, index) => same(value, view.methods[index])) ||
        !XHRScriptlets.sameEventNatives(original.events, view.events)) {
      return null;
    }
    return Object.freeze({ prototype: view.prototype, methods: original.methods, constructor: original.constructor,
      events: original.events, document: Cu.getWeakReference(view.document), inner: view.inner });
  } catch (_) {
    return null;
  }
}
let seen = new WeakSet();
let jsonPruneGeneration = 0;
let nativeJSONCaptureActive = false;
let jsonParseSnapshots = new WeakMap();
let fetchGeneration = 0;
let currentScriptGeneration = 0;
let stackGeneration = 0;
let cookieGeneration = 0;
// Numeric identities and bounded keys only; ordinary rule replacement must not reopen a reload loop.
const cookieReloads = new Map();
let cookieReloadKeys = 0;
let animationFrameGeneration = 0;
let stackSnapshots = new WeakMap();
let stackPrototypes = new WeakMap();
let stackInners = new Map();
let stackDocuments = new Set();
let handlerSnapshots = new WeakMap();
let handlerBaseSnapshots = new WeakMap();
let handlerDocuments = new Set();
let innerHTMLSnapshots = new WeakMap();
let innerHTMLOwners = new WeakMap();
let innerHTMLDocuments = new Set();
let gpcSnapshots = new WeakMap();
let gpcPrototypeOwners = new WeakMap();
let gpcDocuments = new Set();
const MAX_INNER_HTML_VALUE = 16 * 1024;
const MAX_INNER_HTML_TOTAL_TEXT = 1024 * 1024;

function handlerInner(window) {
  const utils = window.QueryInterface(Ci.nsIInterfaceRequestor).getInterface(Ci.nsIDOMWindowUtils);
  const inner = utils.currentInnerWindowID;
  return Number.isSafeInteger(inner) && inner > 0 ? inner : null;
}

function handlerDescriptor(owner, name) {
  if (!owner || Cu.isProxy(owner)) return null;
  const descriptor = Object.getOwnPropertyDescriptor(owner, name);
  if (!descriptor) return null;
  for (const key of ["value", "get", "set"]) {
    const value = descriptor[key];
    if (value !== null && ["object", "function"].includes(typeof value)) {
      if (Cu.isProxy(value)) return null;
      descriptor[key] = Cu.waiveXrays(value);
    }
  }
  return descriptor;
}

function sameHandlerDescriptor(actual, expected) {
  return Boolean(actual && expected && ["value", "get", "set", "configurable", "enumerable", "writable"]
    .every(key => actual[key] === expected[key]));
}

function handlerConstructor(page, name) {
  const slot = handlerDescriptor(page, name);
  if (!slot || typeof slot.value !== "function" || !Object.prototype.hasOwnProperty.call(slot, "value")) return null;
  const prototype = handlerDescriptor(slot.value, "prototype");
  if (!prototype || !prototype.value || typeof prototype.value !== "object" ||
      !Object.prototype.hasOwnProperty.call(prototype, "value")) return null;
  return { slot, prototype, target: prototype.value };
}

function handlerAccessor(owner, name) {
  const descriptor = handlerDescriptor(owner, name);
  return descriptor && typeof descriptor.get === "function" && typeof descriptor.set === "function" &&
    !Object.prototype.hasOwnProperty.call(descriptor, "value") ? descriptor : null;
}

function handlerParent(target, parent) {
  const prototype = Object.getPrototypeOf(target);
  return prototype && !Cu.isProxy(prototype) && Cu.waiveXrays(prototype) === parent;
}

const handlerGlobalObserver = {
  observe(subject) {
    try {
      const window = subject.QueryInterface(Ci.nsIDOMWindow);
      if (window.top !== window) return;
      const currentDocument = window.document;
      if (!currentDocument) return;
      const document = Cu.waiveXrays(currentDocument);
      if (handlerSnapshots.has(document)) return;
      // A failed earliest capture must not authorize a later, potentially modified view of this document.
      handlerSnapshots.set(document, null);
      const inner = handlerInner(window);
      if (inner === null) return;
      for (const reference of handlerDocuments) {
        if (!reference.get()) handlerDocuments.delete(reference);
      }
      if (handlerDocuments.size >= MAX_DOCUMENTS) return;
      const page = Cu.waiveXrays(window);
      const base = handlerConstructor(page, "HTMLElement");
      const inherited = base && handlerAccessor(base.target, "onerror");
      if (!base || handlerBaseSnapshots.has(base.target)) return;
      const targets = new Map();
      if (inherited && inherited.configurable) {
        for (const name of NATIVE_HANDLER_PATHS.values()) {
          const target = handlerConstructor(page, name);
          if (target && handlerParent(target.target, base.target) &&
              !Object.getOwnPropertyDescriptor(target.target, "onerror")) targets.set(name, target);
        }
      }
      const loadInherited = handlerAccessor(base.target, "onload");
      const scriptTarget = handlerConstructor(page, "HTMLScriptElement");
      const loadTarget = loadInherited && loadInherited.configurable && scriptTarget &&
        handlerParent(scriptTarget.target, base.target) &&
        !Object.getOwnPropertyDescriptor(scriptTarget.target, "onload") ? scriptTarget : null;
      if (!targets.size && !loadTarget) return;
      const reference = Cu.getWeakReference(document);
      const snapshot = { document: reference, inner, base, inherited, targets, loadInherited, loadTarget };
      handlerSnapshots.set(document, snapshot);
      handlerBaseSnapshots.set(base.target, snapshot);
      handlerDocuments.add(reference);
    } catch (_) {
      // Unavailable early descriptors disable this family; no inherited accessor is invoked as a fallback.
    }
  },
};

function sameHandlerConstructor(page, name, captured) {
  return sameHandlerDescriptor(handlerDescriptor(page, name), captured.slot) &&
    sameHandlerDescriptor(handlerDescriptor(captured.slot.value, "prototype"), captured.prototype);
}

function installNativeHandlers(page, document, window, rules, records) {
  try {
    const key = Cu.waiveXrays(document);
    const snapshot = handlerSnapshots.get(key);
    const referent = snapshot && snapshot.document.get();
    if (!snapshot || !referent || Cu.waiveXrays(referent) !== key || Cu.waiveXrays(window.document) !== key ||
        snapshot.inner !== handlerInner(window) ||
        handlerBaseSnapshots.get(snapshot.base.target) !== snapshot ||
        !sameHandlerConstructor(page, "HTMLElement", snapshot.base)) return;
    const names = new Set(rules.filter(rule => rule.valueToken !== "noopFunc").map(rule => rule.constructorName));
    for (const name of names) {
      try {
        const captured = snapshot.targets.get(name);
        if (!captured || !sameHandlerDescriptor(handlerAccessor(snapshot.base.target, "onerror"), snapshot.inherited) ||
            !sameHandlerConstructor(page, name, captured) ||
            !handlerParent(captured.target, snapshot.base.target) ||
            Object.getOwnPropertyDescriptor(captured.target, "onerror")) continue;
        const target = captured.target;
        let installed = null;
        Object.defineProperty(target, "onerror", { configurable: true, enumerable: false,
          get: Cu.exportFunction(() => undefined, page), set: Cu.exportFunction(() => {}, page) });
        records.push({ stop() {
          if (sameHandlerDescriptor(handlerAccessor(target, "onerror"), installed)) {
            Reflect.deleteProperty(target, "onerror");
          }
        } });
        // These are actual installed page accessors, not the differently wrapped exportFunction results.
        const descriptor = handlerAccessor(target, "onerror");
        if (descriptor && descriptor.configurable && !descriptor.enumerable &&
            sameHandlerDescriptor(handlerAccessor(target, "onerror"), descriptor)) installed = descriptor;
      } catch (_) {
        // Reject one changed derived slot without touching its siblings or the inherited native handler.
      }
    }
    for (const rule of rules.filter(item => item.valueToken === "noopFunc")) {
      try {
        const event = rule.event;
        const captured = event === "onload" ? snapshot.loadTarget : snapshot.targets.get("HTMLScriptElement");
        const inherited = event === "onload" ? snapshot.loadInherited : snapshot.inherited;
        if (!captured || !inherited || !sameHandlerConstructor(page, "HTMLScriptElement", captured) ||
            !handlerParent(captured.target, snapshot.base.target) ||
            !sameHandlerDescriptor(handlerAccessor(snapshot.base.target, event), inherited) ||
            Object.getOwnPropertyDescriptor(captured.target, event)) continue;
        const target = captured.target;
        const noop = Cu.exportFunction(() => undefined, page);
        let installed = null, live = true;
        const ownsSlot = () => live && sameHandlerDescriptor(handlerAccessor(target, event), installed);
        Object.defineProperty(target, event, { configurable: true, enumerable: false,
          get: Cu.exportFunction(function () {
            return ownsSlot() ? noop : Reflect.apply(inherited.get, this, []);
          }, page),
          set: Cu.exportFunction(function (value) {
            if (!ownsSlot()) Reflect.apply(inherited.set, this, [value]);
          }, page) });
        records.push({ stop() {
          live = false;
          if (sameHandlerDescriptor(handlerAccessor(target, event), installed)) Reflect.deleteProperty(target, event);
        } });
        installed = handlerAccessor(target, event);
      } catch (_) {
        // A changed or unavailable handler slot is left native.
      }
    }
  } catch (_) {
    // Missing realm provenance leaves native behavior intact.
  }
}


function innerHTMLGetter(owner, name) {
  const descriptor = handlerDescriptor(owner, name);
  return descriptor && typeof descriptor.get === "function" && !Cu.isProxy(descriptor.get) ? descriptor : null;
}

const innerHTMLGlobalObserver = {
  observe(subject) {
    try {
      const window = subject.QueryInterface(Ci.nsIDOMWindow);
      if (window.top !== window || !window.document) return;
      const document = Cu.waiveXrays(window.document);
      if (innerHTMLSnapshots.has(document)) return;
      innerHTMLSnapshots.set(document, null);
      for (const reference of innerHTMLDocuments) {
        if (!reference.get()) innerHTMLDocuments.delete(reference);
      }
      if (innerHTMLDocuments.size >= MAX_DOCUMENTS) return;
      const page = Cu.waiveXrays(window);
      const node = handlerConstructor(page, "Node"), element = handlerConstructor(page, "Element");
      const html = handlerConstructor(page, "HTMLElement"), inner = handlerInner(window);
      if (!node || !element || !html || inner === null) return;
      const ownerDocument = innerHTMLGetter(node.target, "ownerDocument");
      const nodeType = innerHTMLGetter(node.target, "nodeType");
      const namespace = innerHTMLGetter(element.target, "namespaceURI") || innerHTMLGetter(node.target, "namespaceURI");
      const ownerName = handlerAccessor(element.target, "innerHTML") ? "Element" : "HTMLElement";
      const owner = ownerName === "Element" ? element.target : html.target;
      const descriptor = handlerAccessor(owner, "innerHTML");
      if (!ownerDocument || !nodeType || !namespace || !descriptor || !descriptor.configurable ||
          Cu.isProxy(descriptor.get) || Cu.isProxy(descriptor.set) || innerHTMLOwners.has(owner)) return;
      const reference = Cu.getWeakReference(document);
      const snapshot = {document: reference, inner, node, element, html, ownerName, owner, descriptor,
        ownerDocument, nodeType, namespace, namespaceOwner: innerHTMLGetter(element.target, "namespaceURI")
          ? element.target : node.target};
      innerHTMLSnapshots.set(document, snapshot);
      innerHTMLOwners.set(owner, snapshot);
      innerHTMLDocuments.add(reference);
    } catch (_) {
      // Only a successful pre-content capture can authorize these fixed native accessors.
    }
  },
};

function installInnerHTML(page, document, window, rules, records) {
  try {
    const key = Cu.waiveXrays(document), snapshot = innerHTMLSnapshots.get(key);
    if (!snapshot || typeof Cu.getGlobalForObject !== "function") return;
    const pageGlobal = Cu.waiveXrays(Cu.getGlobalForObject(page));
    const {owner, descriptor} = snapshot;
    const currentRealm = () => {
      const referent = snapshot.document.get();
      return referent && Cu.waiveXrays(referent) === key && Cu.waiveXrays(window.document) === key &&
        window.top === window && snapshot.inner === handlerInner(window) && innerHTMLOwners.get(owner) === snapshot &&
        sameHandlerConstructor(page, "Node", snapshot.node) &&
        sameHandlerConstructor(page, "Element", snapshot.element) &&
        sameHandlerConstructor(page, "HTMLElement", snapshot.html) &&
        sameHandlerDescriptor(innerHTMLGetter(snapshot.node.target, "ownerDocument"), snapshot.ownerDocument) &&
        sameHandlerDescriptor(innerHTMLGetter(snapshot.node.target, "nodeType"), snapshot.nodeType) &&
        sameHandlerDescriptor(innerHTMLGetter(snapshot.namespaceOwner, "namespaceURI"), snapshot.namespace);
    };
    if (!currentRealm() || !sameHandlerDescriptor(handlerAccessor(owner, "innerHTML"), descriptor)) return;
    const generation = currentScriptGeneration;
    const work = {checks: MAX_STACK_CHECKS, text: MAX_INNER_HTML_TOTAL_TEXT, patterns: MAX_STACK_PATTERN_WORK};
    let live = true, installed = null;
    const owns = () => sameHandlerDescriptor(handlerAccessor(owner, "innerHTML"), installed);
    Object.defineProperty(owner, "innerHTML", {configurable: descriptor.configurable, enumerable: descriptor.enumerable,
      get: Cu.exportFunction(function () { return Reflect.apply(descriptor.get, this, []); }, page),
      set: Cu.exportFunction(function (value) {
        let prevent = false;
        try {
          if (live && generation === currentScriptGeneration && typeof value === "string" && work.checks > 0 &&
              value.length <= MAX_INNER_HTML_VALUE && value.length <= work.text && owns() && currentRealm() &&
              this && !Cu.isProxy(this)) {
            --work.checks;
            const receiver = Cu.waiveXrays(this);
            if (!Cu.isProxy(receiver) && Cu.waiveXrays(Cu.getGlobalForObject(receiver)) === pageGlobal &&
                Cu.waiveXrays(Reflect.apply(snapshot.ownerDocument.get, receiver, [])) === key &&
                Reflect.apply(snapshot.nodeType.get, receiver, []) === 1 &&
                Reflect.apply(snapshot.namespace.get, receiver, []) === "http://www.w3.org/1999/xhtml") {
              const cost = Math.max(1, value.length) * rules.length;
              if (cost <= work.patterns) {
                work.text -= value.length;
                work.patterns -= cost;
                prevent = rules.some(rule => patternMatches(rule, value));
              }
            }
          }
        } catch (_) { }
        if (!prevent) return Reflect.apply(descriptor.set, this, [value]);
      }, page)});
    installed = handlerAccessor(owner, "innerHTML");
    records.push({stop() {
      live = false;
      if (owns()) Object.defineProperty(owner, "innerHTML", descriptor);
    }});
  } catch (_) {
    // Missing or changed native provenance leaves assignments entirely native.
  }
}

function gpcGetter(owner, name) {
  const descriptor = handlerDescriptor(owner, name);
  return descriptor && typeof descriptor.get === "function" && descriptor.set === undefined &&
    !Object.prototype.hasOwnProperty.call(descriptor, "value") && descriptor.configurable ? descriptor : null;
}

const gpcGlobalObserver = {
  observe(subject) {
    try {
      const window = subject.QueryInterface(Ci.nsIDOMWindow);
      if (window.top !== window || !window.document) return;
      const document = Cu.waiveXrays(window.document);
      if (gpcSnapshots.has(document)) return;
      gpcSnapshots.set(document, null);
      for (const reference of gpcDocuments) {
        if (!reference.get()) gpcDocuments.delete(reference);
      }
      if (gpcDocuments.size >= MAX_DOCUMENTS) return;
      const page = Cu.waiveXrays(window), inner = handlerInner(window);
      const constructor = handlerConstructor(page, "Navigator");
      const nativeConstructor = handlerConstructor(window, "Navigator");
      const typeError = handlerConstructor(page, "TypeError");
      const windowGetter = gpcGetter(page, "navigator"), nativeWindowGetter = gpcGetter(window, "navigator");
      if (inner === null || !constructor || !nativeConstructor || !typeError || !windowGetter || !nativeWindowGetter ||
          constructor.target !== nativeConstructor.target || gpcPrototypeOwners.has(constructor.target)) return;
      // Only the standard Xray binding is invoked; no page navigator getter participates in capture.
      const navigator = Cu.waiveXrays(Reflect.apply(nativeWindowGetter.get, window, []));
      const descriptor = gpcGetter(constructor.target, "globalPrivacyControl");
      const nativeGetter = gpcGetter(window.Navigator.prototype, "globalPrivacyControl");
      if (!navigator || Cu.isProxy(navigator) || !handlerParent(navigator, constructor.target) || !descriptor ||
          !nativeGetter || Object.getOwnPropertyDescriptor(navigator, "globalPrivacyControl") ||
          typeof Reflect.apply(nativeGetter.get, navigator, []) !== "boolean") return;
      const reference = Cu.getWeakReference(document);
      const snapshot = {document: reference, inner, constructor, typeError, windowGetter, navigator,
        descriptor, nativeGetter};
      gpcSnapshots.set(document, snapshot);
      gpcPrototypeOwners.set(constructor.target, snapshot);
      gpcDocuments.add(reference);
    } catch (_) {
      // Missing standard bindings or a failed earliest capture cannot authorize a later page replacement.
    }
  },
};

function installNativeGPC(page, document, window, rules, records) {
  try {
    const key = Cu.waiveXrays(document), snapshot = gpcSnapshots.get(key);
    if (!snapshot) return;
    const {navigator, constructor, typeError, descriptor, nativeGetter} = snapshot;
    const generation = currentScriptGeneration;
    const slots = [];
    const currentRealm = () => {
      const referent = snapshot.document.get();
      const prototypeSlot = slots.find(slot => slot.owner === constructor.target);
      const instanceSlot = slots.find(slot => slot.owner === navigator);
      return referent && Cu.waiveXrays(referent) === key && Cu.waiveXrays(window.document) === key &&
        window.top === window && snapshot.inner === handlerInner(window) &&
        gpcPrototypeOwners.get(constructor.target) === snapshot &&
        sameHandlerConstructor(page, "Navigator", constructor) && handlerParent(navigator, constructor.target) &&
        sameHandlerDescriptor(gpcGetter(page, "navigator"), snapshot.windowGetter) &&
        sameHandlerDescriptor(gpcGetter(constructor.target, "globalPrivacyControl"),
          prototypeSlot ? prototypeSlot.installed : descriptor) &&
        (instanceSlot ? sameHandlerDescriptor(gpcGetter(navigator, "globalPrivacyControl"), instanceSlot.installed)
          : !Object.getOwnPropertyDescriptor(navigator, "globalPrivacyControl"));
    };
    if (!currentRealm()) return;
    let live = true;
    const owns = slot => sameHandlerDescriptor(gpcGetter(slot.owner, "globalPrivacyControl"), slot.installed);
    const stop = () => {
      live = false;
      for (const slot of slots) {
        try {
          if (!owns(slot)) continue;
          if (slot.previous) Object.defineProperty(slot.owner, "globalPrivacyControl", slot.previous);
          else Reflect.deleteProperty(slot.owner, "globalPrivacyControl");
        } catch (_) {
          // A closed or replaced target must not prevent the other owned slot from retiring.
        }
      }
    };
    records.push({stop});
    // Prototype and instance requests retain distinct keys and do not install the other target implicitly.
    try {
      for (const target of new Set(rules.map(rule => rule.target))) {
        const owner = target === "prototype" ? constructor.target : navigator;
        const previous = target === "prototype" ? descriptor : null;
        const slot = {owner, previous, installed: null};
        slots.push(slot);
        Object.defineProperty(owner, "globalPrivacyControl", {configurable: true, enumerable: descriptor.enumerable,
          get: Cu.exportFunction(function () {
            let nativeValue;
            try {
              nativeValue = Reflect.apply(nativeGetter.get, this, []);
            } catch (_) {
              // A native receiver failure crosses the Xray boundary as a privileged object.
              // Expose a page-owned TypeError with no privileged source or stack.
              const message = "Invalid receiver for Navigator.globalPrivacyControl";
              const error = new typeError.slot.value(message, "", 0);
              for (const [name, value] of [["name", "TypeError"], ["message", message],
                ["stack", "TypeError: " + message], ["fileName", ""], ["lineNumber", 0], ["columnNumber", 0]]) {
                Object.defineProperty(error, name, {configurable: false, enumerable: false, writable: false, value});
              }
              throw error;
            }
            try {
              if (live && generation === currentScriptGeneration && owns(slot) && currentRealm() && this &&
                  !Cu.isProxy(this) && Cu.waiveXrays(this) === navigator) return false;
            } catch (_) { }
            return nativeValue;
          }, page)});
        // Authenticate the actual installed Page accessor, rather than an exportFunction wrapper view.
        slot.installed = gpcGetter(owner, "globalPrivacyControl");
        if (!slot.installed || !owns(slot)) {
          stop();
          return;
        }
      }
    } catch (_) {
      stop();
    }
  } catch (_) {
    // Unknown provenance and page-owned descriptor changes leave the native policy untouched.
  }
}

function configuredTrustDigest() {
  try {
    const value = Services.prefs.getCharPref(TRUSTED_LIST_PREF).trim().toLowerCase();
    return /^[a-f0-9]{64}$/.test(value) ? value : null;
  } catch (error) {
    return null;
  }
}

function readArgument(body, from, delimiter) {
  let value = "";
  let segment = from;
  let escaped = false;
  for (let cursor = from; cursor < body.length; cursor++) {
    if (body[cursor] === delimiter) {
      if (!escaped) {
        return { value: value + body.slice(segment, cursor), end: cursor };
      }
      value += body.slice(segment, cursor - 1);
      segment = cursor;
    }
    escaped = body[cursor] === "\\" && !escaped;
  }
  return { value: value + body.slice(segment), end: body.length };
}

function scriptletArguments(body, mustQuote) {
  const args = [];
  let from = 0;
  while (from < body.length) {
    const start = from + /^\s*/.exec(body.slice(from))[0].length;
    const quote = body[start];
    if (quote === "'" || quote === '"' || quote === "\u0060") {
      const field = readArgument(body, start + 1, quote);
      if (field.end < body.length) {
        const after = field.end + 1;
        const next = after + /^\s*/.exec(body.slice(after))[0].length;
        if (next === body.length || body[next] === ",") {
          if (mustQuote && next < body.length && !body.slice(next + 1).trim()) return null;
          args.push(field.value);
          from = next + 1;
          continue;
        }
      }
    }
    if (mustQuote) return null;
    const field = readArgument(body, start, ",");
    args.push(field.value.trimEnd());
    from = field.end + 1;
  }
  return args;
}

function methodPredicate(pattern, singleDot = false) {
  const negated = pattern.startsWith("!");
  const value = negated ? pattern.slice(1) : pattern;
  const parsed = parseFinitePattern(value, singleDot ? "dot" : undefined);
  if (!parsed || (negated && !value)) {
    return null;
  }
  return Object.assign(parsed, { negated });
}

function hasPattern(pattern) {
  return pattern.regex !== undefined || pattern.literal !== "";
}

function patternMatches(pattern, value, exact = false) {
  if (pattern.regex) {
    return pattern.regex.test(value);
  }
  return exact ? pattern.literal === value : value.includes(pattern.literal);
}

function parseTimer(args, method) {
  const predicate = timerPredicate(args[1] || "");
  const delay = args[2] || "";
  if (args.length > 3 || !predicate) {
    return null;
  }
  const key = method + ":" + JSON.stringify(args.slice(1));
  if (!delay) {
    return Object.assign(predicate, { family: "timer", method, key });
  }
  const delayNegated = delay.startsWith("!");
  const range = delayNegated ? delay.slice(1) : delay;
  if (!/^(?:\d+|\d+-\d*|-\d+)$/.test(range)) {
    return null;
  }
  const [minText, maxText] = range.split("-");
  const min = Number(minText);
  const max = maxText === undefined ? min : Number(maxText) || Number.MAX_SAFE_INTEGER;
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max)) {
    return null;
  }
  return Object.assign(predicate, { family: "timer", method, key, min, max, delayNegated });
}

function parseScriptRemovalAlternatives(value) {
  const expression = /^\/(.+)\/$/.exec(value);
  if (!expression || expression[1].length > MAX_SCRIPT_REMOVAL_PATTERN_LENGTH) return null;
  const body = expression[1];
  const branches = body.match(/(?:\\.|[^\\|])+/g) || [];
  if (branches.length < 2 || branches.length > MAX_SCRIPT_REMOVAL_ALTERNATIVES ||
      branches.join("|") !== body) return null;
  // Only fixed-width literal branches. Unescaped braces are literal unless they start a repetition.
  const literal = /^(?:(?![\\^$.*+?()[\]|/]|{[0-9,])[ -~]|\\[\\^$.*+?()[\]{}|/'",nrt-])+$/;
  if (branches.some(branch => !literal.test(branch))) return null;
  return {regex: new RegExp(body), removalAlternatives: branches.length};
}

function parseNodeText(args) {
  const nodeName = args[1] || "";
  const optionCount = args.length - 3;
  if (optionCount < 0 || optionCount % 2 || optionCount > MAX_NODE_TEXT_OPTION_PAIRS * 2 ||
      !/^(?:script|style|noscript|#text)$/i.test(nodeName)) return null;
  const options = new Map();
  for (let index = 3; index < args.length; index += 2) {
    if (args[index] !== "includes" && args[index] !== "excludes") return null;
    options.set(args[index], args[index + 1]);
  }
  // Upstream coerces decimal named values to numbers; this slice keeps only nonempty string predicates.
  if (Array.from(options.values()).some(value => !value || /^\d+$/.test(value))) return null;
  const excludes = options.has("excludes") ? parseFinitePattern(options.get("excludes")) : null;
  if (options.has("excludes") && (!excludes || !hasPattern(excludes))) return null;
  // Named includes replaces the positional include, including otherwise unsupported positional syntax.
  const include = options.has("includes") ? options.get("includes") : args[2];
  const text = include === "/^/gms" && excludes ? { all: true } : parseFinitePattern(include) ||
    (/^script$/i.test(nodeName) ? parseScriptRemovalAlternatives(include) : null);
  if (!text || (!text.all && !hasPattern(text))) return null;
  return Object.assign(text, { family: "text", nodeName: nodeName.toUpperCase(), excludes,
    key: "text:" + JSON.stringify(args.slice(1)) });
}

function parseNodeTextFixedLetters(value) {
  if (value.length > MAX_METHOD_PREDICATE_LENGTH) return null;
  const match = /^\/([a-zA-Z0-9_ =;]+)\\?'\[a-zA-Z\]\{([1-9][0-9]?)\}\\?'([a-zA-Z0-9_ =;]*)\/$/.exec(value);
  if (!match || Number(match[2]) > MAX_NODE_TEXT_FIXED_LETTERS) return null;
  // Literal context and one fixed-width class introduce no captures or variable-length search.
  return {regex: new RegExp(`${match[1]}'[a-zA-Z]{${match[2]}}'${match[3]}`)};
}

function parseNodeTextDelay(expression, replacement) {
  const value = /^\$1 ([0-9]{1,4})\$2$/.exec(replacement);
  if (!value || expression.length > MAX_METHOD_PREDICATE_LENGTH) return null;
  const parts = expression.split("[\\s\\S]*?");
  if (parts.length !== 3 || !parts[0].startsWith("/(")) return null;
  const ending = /^(.+)\)\\s\*\\d\{([1-9][0-9]?)\}\((.+)\)\/$/.exec(parts[2]);
  if (!ending || Number(ending[2]) > MAX_NODE_TEXT_DELAY_DIGITS) return null;
  const literal = /^(?:[A-Za-z0-9_'", =:;-]|\\[\\^$.*+?()[\]{}|/,'"-])+$/;
  const raw = [parts[0].slice(2), parts[1], ending[1], ending[3]];
  if (raw.some(part => !literal.test(part))) return null;
  const [prefix, marker, before, after] = raw.map(part => part.replace(/\\(.)/g, "$1"));
  // The delimiter at the left of the whitespace run cannot occur within that run.
  if (/\s$/.test(before)) return null;
  return {prefix, marker, before, after, digits: Number(ending[2]), replacement: " " + value[1]};
}

function parseBooleanNodeText(expression, replacement) {
  if (replacement !== "const $1 = false;" || expression.length > MAX_METHOD_PREDICATE_LENGTH) return null;
  const match = /^\/const \(([A-Za-z_][A-Za-z0-9_]*(?:\|[A-Za-z_][A-Za-z0-9_]*)+)\) = true;\/g$/.exec(expression);
  if (!match || match[1].split("|").length > MAX_REGEX_ALTERNATIVES) return null;
  return new RegExp("const (" + match[1] + ") = true;", "g");
}

function parseReplaceNodeText(args) {
  if (args.length < 3 || !/^script$/i.test(args[1])) return null;
  const replacement = args.length >= 4 ? args[3] : "";
  const commaSpan = replacement === "" && /^\/([a-zA-Z_][a-zA-Z0-9_]*)\.\*(?:\\)?,\/$/.exec(args[2]);
  const prefix = commaSpan && commaSpan[1].length <= MAX_METHOD_PREDICATE_LENGTH ? commaSpan[1] : null;
  const delaySpan = parseNodeTextDelay(args[2], replacement);
  const booleanDeclarations = parseBooleanNodeText(args[2], replacement);
  const pattern = prefix ? {commaSpan: prefix} : delaySpan ? {delaySpan} : booleanDeclarations ? {booleanDeclarations} :
    parseFinitePattern(args[2]) || parseNodeTextFixedLetters(args[2]);
  if (!pattern || (!prefix && !delaySpan && !booleanDeclarations && !hasPattern(pattern)) ||
      replacement.length > MAX_SCRIPTLET_ARGUMENT_TEXT_LENGTH ||
      (!delaySpan && !booleanDeclarations && replacement.includes("$"))) return null;
  const optionCount = Math.max(0, args.length - 4);
  if (optionCount % 2 || optionCount > MAX_NODE_TEXT_OPTION_PAIRS * 2) return null;
  const options = new Map();
  for (let index = 4; index < args.length; index += 2) {
    if (!["includes", "condition", "excludes", "sedCount"].includes(args[index])) return null;
    options.set(args[index], args[index + 1]);
  }
  // The pinned scriptlet uses condition as a fallback for includes.
  if (options.has("condition") && !options.get("includes")) options.set("includes", options.get("condition"));
  const predicates = {};
  for (const name of ["includes", "excludes"]) {
    if (!options.has(name)) continue;
    const raw = options.get(name);
    const predicate = raw && !/^\d+$/.test(raw) && parseFinitePattern(raw);
    if (!predicate || !hasPattern(predicate)) return null;
    predicates[name] = predicate;
  }
  const count = options.has("sedCount") ? options.get("sedCount") : String(MAX_NODE_TEXT_CHANGES);
  if (!/^\d+$/.test(count) || Number(count) < 1 || Number(count) > MAX_NODE_TEXT_CHANGES) return null;
  return { family: "textReplace", nodeName: "SCRIPT", pattern, replacement, ...predicates,
    sedCount: Number(count), requiresTrust: true, key: prefix ?
      "delete-comma-span:" + JSON.stringify([prefix, ...args.slice(4)]) : "replace-text:" + JSON.stringify(args.slice(1)) };
}

function parseFetch(args, fetchOptions = false) {
  const properties = args.length === 2 ? args[1] : null;
  if (!properties) {
    return null;
  }
  const predicates = new Map();
  for (const token of properties.trim().split(/\s+/)) {
    const colon = token.indexOf(":");
    const property = colon < 0 ? "url" : token.slice(0, colon);
    if ((property !== "url" && property !== "method" && (!fetchOptions || property !== "mode")) ||
        predicates.has(property) ||
        (colon >= 0 && token.indexOf(":", colon + 1) >= 0)) {
      return null;
    }
    // Inner quotes belong to the property value. Only the complete argument is unquoted.
    const value = colon < 0 ? token : token.slice(colon + 1);
    if (property === "mode" && value !== "no-cors") return null;
    const predicate = methodPredicate(value, fetchOptions && property === "url");
    if (!predicate || !hasPattern(predicate)) {
      return null;
    }
    predicates.set(property, predicate);
  }
  return { family: "fetch", predicates, key: "fetch:" + properties };
}

function parseFinitePattern(pattern, extraToken) {
  const expression = /^\/(.+)\/([gimsu]*)$/.exec(pattern);
  if (!expression) {
    return pattern.length <= MAX_METHOD_PREDICATE_LENGTH ? { literal: pattern } : null;
  }

  const [, body, flags] = expression;
  if (body.length > MAX_METHOD_PREDICATE_LENGTH || (flags && flags !== "i")) {
    return null;
  }
  const branches = body.match(/(?:\\.|[^\\|])+/g) || [];
  // The listener-only class consumes one character, so each accepted alternative has fixed width.
  const finite = extraToken === "asciiClass" ?
    /^\^?(?:\[a-z\]|(?![\\^$.*+?()\[\]{}|\/])[ -~]|\\[\\^$.*+?()\[\]{}|\/nrt-])+\$?$/ : extraToken === "dot" ?
    /^\^?(?:(?![\\^$*+?()\[\]{}|\/])[ -~]|\\[\\^$.*+?()\[\]{}|\/nrt-])+\$?$/ :
    /^\^?(?:(?![\\^$.*+?()\[\]{}|\/])[ -~]|\\[\\^$.*+?()\[\]{}|\/nrt-])+\$?$/;
  if (branches.length > MAX_REGEX_ALTERNATIVES || branches.join("|") !== body ||
      branches.some(branch => !finite.test(branch))) {
    return null;
  }
  return { regex: new RegExp(body, flags) };
}

function timerPredicate(pattern) {
  const finite = methodPredicate(pattern);
  if (finite) return finite;
  const negated = pattern.startsWith("!"), value = negated ? pattern.slice(1) : pattern;
  if (value[0] !== "/" || !value.endsWith("/") || value.length - 2 > MAX_METHOD_PREDICATE_LENGTH) return null;
  const body = value.slice(1, -1), punctuation = "\\^$.*+?()[]{}|/-", operators = "\\^$.*+?()[]|/";
  let compiled = "", previous = null, classes = 0, repeated = false;
  for (let index = 0; index < body.length;) {
    const character = body[index];
    if (character === "[") {
      if (body.slice(index, index + 5) !== "[a-z]") return null;
      index += 5;
      const repeat = body[index] === "+";
      if (repeat && (repeated || previous === null || (previous >= "a" && previous <= "z"))) return null;
      compiled += "[a-z]" + (repeat ? "+" : "");
      if (repeat) { repeated = true; ++index; }
      ++classes;
      previous = null;
      continue;
    }
    let literal = character;
    if (character === "\\") {
      literal = body[++index];
      if (literal === undefined || !punctuation.includes(literal)) return null;
    } else if (character.charCodeAt(0) < 0x20 || character.charCodeAt(0) > 0x7e ||
        operators.includes(character) || (character === "{" && /[0-9,]/.test(body[index + 1] || ""))) {
      return null;
    }
    compiled += (punctuation.includes(literal) ? "\\" : "") + literal;
    previous = literal;
    ++index;
  }
  // A repeated run cannot contain its immediate left delimiter; all other tokens have fixed length.
  // Each run is therefore scanned/backtracked only once, with at most a bounded fixed-length suffix.
  return classes ? {regex: new RegExp(compiled), negated} : null;
}

function popupPredicate(pattern) {
  const finite = methodPredicate(pattern);
  if (finite) return finite;
  const negated = pattern.startsWith("!"), value = negated ? pattern.slice(1) : pattern;
  if (value.length - 2 > MAX_METHOD_PREDICATE_LENGTH) return null;
  const expression = /^\/\^(.+)\[([A-Za-z0-9-]+)\]\+\$\/$/.exec(value);
  if (!expression) return null;
  const [, prefix, characters] = expression;
  const literal = /^(?:(?![\\^$.*+?()\[\]{}|\/])[ -~]|\\[\\^$.*+?()\[\]{}|\/-])+$/;
  if (!literal.test(prefix)) return null;
  for (let index = 0; index < characters.length;) {
    const range = characters.slice(index, index + 3);
    if (range === "0-9" || range === "a-z" || range === "A-Z") index += 3;
    else if (/^[A-Za-z0-9]$/.test(characters[index])) ++index;
    else return null;
  }
  // A fixed prefix and one terminal class quantifier have only linear backtracking.
  // Without m, neither native anchor can skip a leading or trailing line terminator.
  return {regex: new RegExp(value.slice(1, -1)), negated};
}

function parseCurrentScriptPattern(pattern) {
  const finite = parseFinitePattern(pattern);
  if (finite) return finite;
  const expression = /^\/(.+)\/$/.exec(pattern);
  if (!expression || expression[1].length > MAX_METHOD_PREDICATE_LENGTH) return null;
  const body = expression[1], branches = body.match(/(?:\\.|[^\\|])+/g) || [];
  if (branches.length > MAX_REGEX_ALTERNATIVES || branches.join("|") !== body) return null;
  if (body.includes("\\s+") && branches.every(branch => /^[A-Za-z0-9_]+(?:\\s\+[A-Za-z0-9_]+)?$/.test(branch))) {
    // The delimiter before each quantified whitespace run is literal and cannot occur within the run.
    return {regex: new RegExp(body)};
  }
  const literals = [], ordered = [];
  for (const branch of branches) {
    const parts = branch.split(".+?");
    if (parts.length > 2 || parts.some(part => !/^(?:[A-Za-z0-9_ -]|\\[\\^$.*+?()[\]{}|/-])+$/.test(part))) {
      return null;
    }
    const decoded = parts.map(part => part.replace(/\\(.)/g, "$1"));
    if (decoded.length === 1) literals.push(decoded[0]);
    else ordered.push(decoded);
  }
  return ordered.length ? {literals, ordered} : null;
}

function matchesCurrentScript(rule, text) {
  if (!rule.ordered) return patternMatches(rule, text);
  if (rule.literals.some(value => text.includes(value))) return true;
  // The gap can contain one or more characters except ECMAScript line terminators.
  return text.split(/[\n\r\u2028\u2029]/).some(line => rule.ordered.some(([prefix, suffix]) => {
    const start = line.indexOf(prefix);
    return start >= 0 && line.includes(suffix, start + prefix.length + 1);
  }));
}

function parseStorage(args, storage, trusted) {
  const name = args[1];
  if (args.length < 2 || args.length > 3 || !name || name.length > MAX_STORAGE_KEY_LENGTH) {
    return null;
  }

  const raw = args[2] || "";
  const value = raw === "emptyArr" ? "[]" : raw === "emptyObj" ? "{}" : raw;
  if (value.length > MAX_METHOD_PREDICATE_LENGTH) {
    return null;
  }
  const normalized = value.toLowerCase();
  const doubleQuoted = normalized.length > 2 && normalized.startsWith('"') && normalized.endsWith('"');
  const comparable = doubleQuoted ? normalized.slice(1, -1) : normalized;
  if (!trusted && !STORAGE_VALUES.has(comparable) &&
      !(/^-?\d+$/.test(comparable) && Math.abs(Number(comparable)) <= MAX_INTEGER_MAGNITUDE)) {
    return null;
  }

  const remove = value === "$remove$";
  if (remove && /^\/.+\/[gimsu]*$/.test(name)) {
    return null;
  }
  return { family: "storage", storage, name, value, remove, requiresTrust: trusted,
           key: "storage:" + JSON.stringify([storage, trusted, ...args.slice(1)]) };
}

function validPropertyName(name) {
  return typeof name === "string" && /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/.test(name) && !RESERVED.has(name);
}

function parseTimerAdjustment(args, method) {
  const predicate = parseFinitePattern(args[1] || "");
  const delayText = args[2] || "";
  const boostText = args[3] || "";
  if (args.length > 4 || !predicate ||
      (delayText && delayText !== "*" && !/^(?:-1|\d+)$/.test(delayText)) ||
      (boostText && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(boostText))) {
    return null;
  }
  const delay = delayText === "*" ? ANY_TIMER_DELAY : delayText ? Number(delayText) : DEFAULT_ADJUSTED_TIMER_DELAY;
  const multiplier = boostText ? Number(boostText) : DEFAULT_TIMER_MULTIPLIER;
  if (!Number.isSafeInteger(delay) || !Number.isFinite(multiplier)) {
    return null;
  }
  return Object.assign(predicate, { family: "timerAdjustment", method, delay,
    multiplier: Math.min(Math.max(multiplier, MIN_TIMER_MULTIPLIER), MAX_TIMER_MULTIPLIER),
    key: "adjust:" + method + ":" + JSON.stringify(args.slice(1)) });
}

function jsonPaths(text, allowWildcard = false) {
  if (text === "") {
    return [];
  }
  // Pruning may allow standalone wildcard segments. Other traversal operators need separate handling.
  const paths = text.split(/ +/);
  if (paths.length > MAX_JSON_PATHS_PER_LIST) {
    return null;
  }
  const parsed = [];
  for (const path of paths) {
    const segments = path.split(".");
    if (segments.length > MAX_JSON_PATH_DEPTH || segments.some(segment =>
        !segment || segment.length > MAX_JSON_PATH_SEGMENT_LENGTH ||
        (!(allowWildcard && segment === "*") && !/^[A-Za-z0-9_$-]+$/.test(segment)) ||
        UNSAFE_JSON_NAMES.has(segment))) {
      return null;
    }
    parsed.push(segments);
  }
  return parsed;
}

function parseJsonPrune(args) {
  if (args.length < 2 || args.length > 3) {
    return null;
  }
  const prunePaths = jsonPaths(args[1], true);
  const requiredPaths = jsonPaths(args[2] || "", true);
  if (!prunePaths || !prunePaths.length || !requiredPaths) {
    return null;
  }
  const steps = prunePaths.concat(requiredPaths).reduce((total, path) => total + path.length, 0);
  const wildcard = prunePaths.concat(requiredPaths).some(path => path.includes("*"));
  return { family: "jsonPrune", prunePaths, requiredPaths, wildcard, steps: wildcard ? 0 : steps,
    key: "jsonPrune:" + JSON.stringify(args.slice(1)) };
}

function jsonResponseURL(args, option) {
  if (args.length <= option) return "";
  const needle = args[option + 1];
  return args.length === option + 2 && args[option] === "propsToMatch" && needle && !needle.startsWith("!") &&
    !/^\/(.+)\/([gimsu]*)$/.test(needle) && !/[\s:\0]/.test(needle) ? needle : null;
}

function parseJSONResponse(args, transport) {
  if (args.length !== 2 && args.length !== 3 && args.length !== 5) return null;
  const prunePaths = jsonPaths(args[1] || "", true);
  const requiredPaths = jsonPaths(args[2] || "", true);
  if (!prunePaths || !prunePaths.length || !requiredPaths) return null;
  const urlNeedle = jsonResponseURL(args, 3);
  if (urlNeedle === null) return null;
  const paths = prunePaths.concat(requiredPaths);
  const wildcard = paths.some(path => path.includes("*"));
  return { family: transport === "fetch" ? "jsonFetchResponse" : "jsonXHRResponse", prunePaths, requiredPaths,
    urlNeedle, wildcard, steps: wildcard ? 0 : paths.reduce((total, path) => total + path.length, 0),
    key: "json-response:" + transport + ":" + JSON.stringify(args.slice(1)) };
}

function parseTrustedFetchLiteralResponse(args) {
  if (args.length !== 4) return null;
  const array = /^\/("([A-Za-z_][A-Za-z0-9_-]*)":)\\\[\/$/.exec(args[1]);
  const path = /^\/((?:[A-Za-z0-9_-]|\\[/.])+)\/$/.exec(args[3]);
  if (!array || !path || array[2].length > MAX_JSON_PATH_SEGMENT_LENGTH || UNSAFE_JSON_NAMES.has(array[2])) return null;
  const prefix = array[1] + "[";
  const replacement = args[2];
  if (!replacement.startsWith(prefix) || !replacement.endsWith(",")) return null;
  const urlNeedle = path[1].replace(/\\([/.])/g, "$1");
  if (!urlNeedle.startsWith("/") || urlNeedle.length > MAX_METHOD_PREDICATE_LENGTH) return null;
  try {
    const values = JSON_SHAPE_PARSE("[" + replacement.slice(prefix.length, -1) + "]");
    if (!values.length || values.length > MAX_JSON_LITERAL_INSERTIONS ||
        values.some(value => typeof value !== "string" || value.length > MAX_JSON_PATH_SEGMENT_LENGTH ||
          !/^[A-Za-z0-9_.-]+$/.test(value))) return null;
    return {family: "jsonFetchLiteralResponse", prefix, replacement, urlNeedle, requiresTrust: true, steps: values.length,
      key: "json-literal-response:" + JSON.stringify(args.slice(1))};
  } catch (_) {
    return null;
  }
}

function parseJSONChildFilter(query, prefix, allowStringSearch = false) {
  const at = query.indexOf(".*[?.");
  if (!query.startsWith(prefix) || at <= prefix.length) return null;
  const paths = jsonPaths(query.slice(prefix.length, at));
  if (!paths || paths.length !== 1 || paths[0].some(name => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))) return null;
  const tail = query.slice(at + 5), field = /^([A-Za-z_][A-Za-z0-9_]*)(==|[\^$*]=)/.exec(tail);
  if (!field || field[1].length > MAX_JSON_PATH_SEGMENT_LENGTH || UNSAFE_JSON_NAMES.has(field[1])) return null;
  const operator = field[2];
  if (operator !== "==" && !allowStringSearch) return null;
  const literal = tail.slice(field[0].length);
  const primitive = /^"(?:[^"\\]|\\.)*"/.exec(literal) ||
    /^(?:true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/.exec(literal);
  if (!primitive || literal.slice(primitive[0].length) !== "]") return null;
  let value;
  try { value = JSON_SHAPE_PARSE(primitive[0]); } catch (_) { return null; }
  if ((operator !== "==" && typeof value !== "string") ||
      (typeof value === "number" && !Number.isFinite(value))) return null;
  return {selectionPath: paths[0], condition: {name: field[1], operator, value}};
}

function parseJSONDescendantDelete(query) {
  const match = /^((?:\.[A-Za-z_][A-Za-z0-9_]*)*)\.\.([A-Za-z_][A-Za-z0-9_]*)(\.\*)?$/.exec(query);
  if (!match || match[2].length > MAX_JSON_PATH_SEGMENT_LENGTH || UNSAFE_JSON_NAMES.has(match[2])) return null;
  const paths = match[1] ? jsonPaths(match[1].slice(1)) : [[]];
  if (!paths || paths.length !== 1 || paths[0].length + 1 > MAX_JSON_PATH_DEPTH) return null;
  return {prefixPath: paths[0], descendantName: match[2], children: Boolean(match[3])};
}

function parseJSONFilterResponse(args, transport) {
  if (args.length !== 2 && args.length !== 4) return null;
  const filter = parseJSONChildFilter(args[1] || "", ".", true);
  if (!filter) return null;
  const urlNeedle = jsonResponseURL(args, 2);
  if (urlNeedle === null) return null;
  return {family: transport === "fetch" ? "jsonFetchFilterResponse" : "jsonXHRFilterResponse",
    selectionPath: filter.selectionPath, condition: filter.condition, steps: filter.selectionPath.length, urlNeedle,
    key: "json-filter-response:" + transport + ":" + JSON.stringify(args.slice(1))};
}

function parseJSONEditResponse(args, transport) {
  if (args.length !== 2 && args.length !== 4) return null;
  if (!args[1]) return null;
  // The pinned grammar accepts an explicit root before descendant selection; retain raw argv in the exception key.
  const query = args[1].startsWith("$..") ? args[1].slice(1) : args[1];
  if (!query.startsWith(".")) return null;
  const edit = parseJsonEdit([args[0], query], true);
  const urlNeedle = jsonResponseURL(args, 2);
  if (!edit || edit.predicate || urlNeedle === null ||
      (typeof edit.value === "string" && edit.value.includes("${"))) return null;
  return { family: transport === "fetch" ? "jsonFetchEditResponse" : "jsonXHREditResponse",
    path: edit.path, value: edit.value, descendant: edit.descendant, steps: edit.steps, urlNeedle, requiresTrust: true,
    key: "json-edit-response:" + transport + ":" + JSON.stringify(args.slice(1)) };
}

function parseJsonEdit(args, allowDescendantPath = false) {
  if (args.length !== 2 || !args[1] || args[1].length > MAX_SCRIPTLET_ARGUMENT_TEXT_LENGTH) return null;
  let query = args[1];
  let predicate = null;
  if (query.startsWith("[")) {
    const filter = /^\[\?\.([A-Za-z_][A-Za-z0-9_]*)==/.exec(query);
    if (!filter || filter[1].length > MAX_JSON_PATH_SEGMENT_LENGTH || UNSAFE_JSON_NAMES.has(filter[1])) return null;
    const tail = query.slice(filter[0].length);
    const primitive = /^"(?:[^"\\]|\\.)*"/.exec(tail) ||
      /^(?:true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/.exec(tail);
    if (!primitive || !tail.slice(primitive[0].length).startsWith("].")) return null;
    let value;
    try { value = JSON_SHAPE_PARSE(primitive[0]); } catch (_) { return null; }
    if (typeof value === "number" && !Number.isFinite(value)) return null;
    predicate = { name: filter[1], value };
    query = tail.slice(primitive[0].length + 1);
  }
  const equal = query.indexOf("=");
  if (equal < 2 || query[0] !== ".") return null;
  const descendant = query.startsWith("..");
  if (predicate && descendant) return null;
  const paths = jsonPaths(query.slice(descendant ? 2 : 1, equal));
  if (!paths || paths.length !== 1 || paths[0].some(segment => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(segment))) {
    return null;
  }
  if (descendant && !allowDescendantPath && paths[0].length !== 1) return null;
  let value;
  try {
    value = JSON.parse(query.slice(equal + 1));
  } catch (_) {
    return null;
  }
  if ((value !== null && typeof value === "object") || (typeof value === "number" && !Number.isFinite(value)) ||
      (typeof value === "string" && value.includes("${now}"))) {
    return null;
  }
  return { family: "jsonEdit", path: paths[0], value, descendant, predicate,
    steps: descendant || predicate ? 0 : paths[0].length,
    requiresTrust: true,
    key: "json-edit:" + JSON.stringify(args.slice(1)) };
}

function browserHasNoWebRTC() {
  try {
    // The official Pale Moon 35.1.0 main build omits WebRTC. This identity gate does not attest custom rebuilds.
    return Services.appinfo.ID === NO_WEBRTC_APP_ID && Services.appinfo.version === NO_WEBRTC_APP_VERSION;
  } catch (_) { return false; }
}

function parseJSONArgumentRename(args) {
  if (args.length !== 6 || args[2] !== "0" || args[4] !== "condition") return null;
  const names = /^repl:\/"([A-Za-z_][A-Za-z0-9_]*)":\/"([A-Za-z_][A-Za-z0-9_]*)":\/$/.exec(args[3]);
  if (!names || names[1] !== args[5] || names[1] === names[2] ||
      names.slice(1).some(name => name.length > MAX_JSON_PATH_SEGMENT_LENGTH || UNSAFE_JSON_NAMES.has(name))) {
    return null;
  }
  return {family: "jsonArgumentRename", from: '"' + names[1] + '":', to: '"' + names[2] + '":',
    requiresTrust: true, key: "json-argument-rename:" + JSON.stringify(args.slice(1))};
}

function parseNumericArgument(args) {
  const [, method, position, replacement, option, pattern] = args;
  if (args.length !== 6 || !NUMERIC_ARGUMENT_METHODS.has(method) || position !== "0" || option !== "condition") {
    return null;
  }
  const text = /^json:"(-?[0-9]{1,24})"$/.exec(replacement);
  const bounded = /^\/\^([0-9]{1,12})\\d\{([1-9][0-9]?)\}\$\/$/.exec(pattern) ||
    /^\/\^\(([0-9]{1,12})\\d\{([1-9][0-9]?)\}\|null\)\$\/$/.exec(pattern);
  if (!text || !bounded || bounded[1].length + Number(bounded[2]) > MAX_NUMERIC_ARGUMENT_UNITS) return null;
  const condition = new RegExp(pattern.slice(1, -1));
  return {family: "numericArgument", target: method, replacement: text[1], condition: {regex: condition}, requiresTrust: true,
    key: "numeric-argument:" + JSON.stringify(args.slice(1))};
}

function parseStringArgument(args) {
  const [, target, position, raw, option, pattern] = args;
  if (args.length !== 6 || position !== "0" || option !== "condition" ||
      raw.length > MAX_METHOD_PREDICATE_LENGTH) return null;
  const condition = parseFinitePattern(pattern);
  if (!condition || !hasPattern(condition)) return null;
  let replacement = "";
  if (raw !== "") {
    if (!raw.startsWith("json:")) return null;
    try {
      replacement = JSON.parse(raw.slice(5));
    } catch (_) {
      return null;
    }
  }
  if (typeof replacement !== "string" || /[^ -~]/.test(replacement)) return null;
  return {family: "stringArgument", target, replacement, condition, requiresTrust: true,
    key: "string-argument:" + JSON.stringify(args.slice(1))};
}

function parseDecodedSpan(pattern) {
  if (!pattern.startsWith("/") || !pattern.endsWith("/")) return null;
  const parts = pattern.slice(1, -1).split(".+?");
  const regexLiteral = /^(?:[^\\^$.*+?()[\]{}|/]|\\[\\^$.*+?()[\]{}|/-])+$/;
  if (parts.length !== 2 || !parts.every(part => regexLiteral.test(part))) return null;
  const [prefix, suffix] = parts.map(part => part.replace(/\\([\\^$.*+?()[\]{}|/-])/g, "$1"));
  return {prefix, suffix};
}

function parseOutboundText(args) {
  const [, target, pattern, replacement = ""] = args;
  if ((args.length !== 3 && args.length !== 4) || !pattern || pattern.length > MAX_METHOD_PREDICATE_LENGTH ||
      replacement.length > MAX_METHOD_PREDICATE_LENGTH || /[^ -~]|\$/.test(replacement)) return null;
  if (target === TEXT_DECODER_TARGET) {
    if (/[^ -~]/.test(pattern)) return null;
    if (pattern.startsWith("/")) {
      const transform = pattern === SHARED_HTML_AD_PATTERN ? removeSharedHTMLAd :
        pattern === SHARED_BODY_AD_PATTERN ? removeSharedBodyAd : null;
      if (replacement === "" && transform) {
        return {family: "outboundDecodedSpan", target, transform,
          condition: {literal: transform === removeSharedHTMLAd ? "assistant-ads" : "hideThisAd"},
          requiresTrust: true, key: "outbound-span:" + pattern};
      }
      const span = replacement === "" && parseDecodedSpan(pattern);
      return span ? {family: "outboundDecodedSpan", target, span, condition: {literal: span.prefix},
        requiresTrust: true, key: "outbound-span:" + pattern} : null;
    }
    if (args.length !== 4) return null;
    return {family: "outboundDecodedText", target, replacement, condition: {literal: pattern}, requiresTrust: true,
      key: "outbound-decoded:" + JSON.stringify(args.slice(1))};
  }
  if (target !== "atob" || args.length !== 4) return null;
  const urlStart = "/^https:\\/\\/";
  const suffix = ".+/";
  if (!pattern.startsWith(urlStart) || !pattern.endsWith(suffix)) return null;
  const host = pattern.slice(urlStart.length, -suffix.length);
  if (!/^[a-z0-9-]+(?:\\\.[a-z0-9-]+)+$/.test(host)) return null;
  const condition = {regex: new RegExp(pattern.slice(1, -1))};
  return {family: "outboundText", target, replacement, condition, requiresTrust: true,
    key: "outbound-text:" + JSON.stringify(args.slice(1))};
}

function parseSelectorArgument(args) {
  const target = args[1];
  const method = SELECTOR_ARGUMENT_TARGETS.get(target);
  const raw = args[3] || "";
  if (!method || args[2] !== "0" || (args.length !== 4 && args.length !== 6) ||
      !raw.startsWith("json:") || raw.length > MAX_METHOD_PREDICATE_LENGTH) return null;
  let replacement;
  try {
    replacement = JSON.parse(raw.slice(5));
  } catch (_) {
    return null;
  }
  if (typeof replacement !== "string") return null;
  let condition = null;
  if (args.length === 6) {
    if (args[4] !== "condition" || !args[5]) return null;
    const pattern = args[5];
    const asciiLength = /^\/\^\[a-zA-Z\]\{([1-9][0-9]?)\}\$\/$/.exec(pattern);
    condition = asciiLength ? { asciiLength: Number(asciiLength[1]) } : parseFinitePattern(pattern);
    if (!condition || (!asciiLength && (!hasPattern(condition) || (pattern.startsWith("/") && !condition.regex)))) {
      return null;
    }
  }
  return { family: "selectorArgument", target, method, replacement, condition, requiresTrust: true,
    key: "selector-argument:" + JSON.stringify(args.slice(1)) };
}

function parseTrustedObjectConstant(args) {
  if (args.length !== 3 || !args[2].startsWith("json:")) return null;
  const segments = args[1].split(".");
  if (segments.length !== 3 || !segments.every(validPropertyName)) return null;
  let count = 0;
  const safeValue = (value, depth) => {
    if (++count > MAX_TRUSTED_CONSTANT_VALUES || depth > MAX_TRUSTED_CONSTANT_DEPTH) return false;
    if (value === null || typeof value !== "object") return typeof value !== "number" || Number.isFinite(value);
    return Object.keys(value).every(name => !UNSAFE_JSON_NAMES.has(name) && safeValue(value[name], depth + 1));
  };
  try {
    const jsonObject = JSON_SHAPE_PARSE(args[2].slice(5));
    if (!jsonObject || typeof jsonObject !== "object" || Array.isArray(jsonObject) || !safeValue(jsonObject, 0)) {
      return null;
    }
    const [root, intermediate, leaf] = segments;
    return { family: "constant", root, intermediate, leaf, name: args[1], jsonObject, requiresTrust: true,
      key: "trusted-constant:" + JSON.stringify(args.slice(1)) };
  } catch (_) { return null; }
}

function parseInertHTML(args) {
  if (args.length !== 3 || !args[1] || args[1].length > MAX_INERT_HTML_SELECTOR_LENGTH) return null;
  const selector = args[1];
  const segments = selector.split(/ *> */);
  if (segments.length > 4 || segments.some(segment =>
    !/^(?:[#.][a-zA-Z_][\w-]*|[a-z][a-z0-9]*(?:\[data-[a-z0-9-]+\])?)$/.test(segment))) return null;
  const div = /^<div id="([a-zA-Z_][\w-]{0,127})"><\/div>$/.exec(args[2]);
  if (!div && args[2] !== "<iframe></iframe>") return null;
  const tag = div ? "div" : "iframe", id = div ? div[1] : "";
  return {family: "inertHTML", selector, tag, id, requiresTrust: true,
    key: "trusted-inert-html:" + JSON.stringify(args.slice(1))};
}

function parseComputedStyle(args) {
  const selector = args[1];
  if ((args.length !== 4 && args.length !== 6) || !selector || selector.length > MAX_METHOD_PREDICATE_LENGTH ||
      !/^(?:\.[a-zA-Z_][\w-]*|div\[id\^="[a-zA-Z_][\w-]*"\])$/.test(selector)) return null;
  const values = new Map();
  for (let index = 2; index < args.length; index += 2) {
    const property = args[index];
    if (values.has(property) || COMPUTED_STYLE_VALUES.get(property) !== args[index + 1]) return null;
    values.set(property, args[index + 1]);
  }
  return {family: "computedStyle", selector, values, key: "computed-style:" + JSON.stringify(args.slice(1))};
}

function parseLinkClickOverride(args) {
  if (args.length !== 3 || args[1] !== "HTMLElement.prototype.click" ||
      !args[2] || args[2].length > MAX_METHOD_PREDICATE_LENGTH) return null;
  const match = /^\[href\^="(https:\/\/[a-z0-9.-]+(?:\/[a-z0-9._/~-]*)?)"\]$/.exec(args[2]);
  if (!match) return null;
  const host = match[1].slice("https://".length).split("/", 1)[0];
  if (!host.includes(".") || !host.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    return null;
  }
  return {family: "linkClickOverride", prefix: match[1], requiresTrust: true, key: "link-click:" + match[1]};
}

function parseAction(body, exception, trustedSource, mustQuote) {
  if (exception && !mustQuote && !body.trim()) {
    return { family: "all", broad: true };
  }
  const args = scriptletArguments(body, mustQuote);
  if (!args) return null;
  const token = (args[0] || "").replace(/\.js$/, "");
  if (token === "trusted-replace-argument") {
    if (!trustedSource && !exception) return null;
    if (NUMERIC_ARGUMENT_METHODS.has(args[1])) return parseNumericArgument(args);
    if (STRING_ARGUMENT_METHODS.has(args[1])) return parseStringArgument(args);
    return args[1] === "JSON.parse" ? parseJSONArgumentRename(args) : parseSelectorArgument(args);
  }
  if (token === "trusted-replace-outbound-text") {
    return trustedSource || exception ? parseOutboundText(args) : null;
  }
  if (token === "trusted-create-html") {
    return trustedSource || exception ? parseInertHTML(args) : null;
  }
  if (token === "spoof-css") return parseComputedStyle(args);
  if (token === "multiup") return args.length === 1 ? {family: "multiup", key: "multiup"} : null;
  if (token === "trusted-override-element-method") {
    return trustedSource || exception ? parseLinkClickOverride(args) : null;
  }
  if (token === "nowebrtc") {
    return args.length === 1 && browserHasNoWebRTC() ? { family: "browserSatisfied", key: "nowebrtc" } : null;
  }
  if (token === "remove-cookie" || token === "cookie-remover") {
    const needle = args[1];
    return args.length === 2 && needle && needle.length <= MAX_COOKIE_NAME_LENGTH && COOKIE_NAME.test(needle) ?
      { family: "cookie", needle, key: "cookie:" + JSON.stringify(args.slice(1)) } : null;
  }
  if (token === "trusted-set-cookie-reload") {
    const [ , name, value ] = args;
    if ((!trustedSource && !exception) || args.length !== 3 || !name ||
        name.length > MAX_COOKIE_NAME_LENGTH || !COOKIE_NAME.test(name) || !value ||
        value.length > MAX_METHOD_PREDICATE_LENGTH || !/^[A-Za-z0-9._,-]+$/.test(value)) return null;
    return {family: "cookieSet", name, value, reload: true, requiresTrust: true,
      key: "trusted-cookie-reload:" + JSON.stringify([name, value])};
  }
  if (token === "set-cookie" || token === "set-cookie-reload") {
    const name = args[1], value = args[2], path = args[3] || "";
    const alias = token === "set-cookie-reload";
    const explicitReload = !alias && args.length === 6 && args[4] === "reload" && args[5] === "1";
    if ((!explicitReload && args.length !== 3 && args.length !== 4) ||
        !name || name.length > MAX_COOKIE_NAME_LENGTH || !COOKIE_NAME.test(name) ||
        !value || value.length > MAX_METHOD_PREDICATE_LENGTH || !/^-?\d+$/.test(value) ||
        Math.abs(Number(value)) > MAX_INTEGER_MAGNITUDE || (path !== "" && path !== "/")) return null;
    const reload = alias || explicitReload;
    return { family: "cookieSet", name, value, reload,
      key: "cookie-set:" + JSON.stringify([name, value, "/", reload]) };
  }
  if (WINDOW_OPEN_ALIASES.has(token)) {
    const predicate = popupPredicate(args[1] || "");
    if (args.length > 2 || !predicate || predicate.literal === "debug") {
      return null;
    }
    return Object.assign(predicate, { family: "popup", key: "open:" + JSON.stringify(args.slice(1)) });
  }
  if (TIMER_METHODS.has(token)) {
    return parseTimer(args, TIMER_METHODS.get(token));
  }
  if (ANIMATION_FRAME_ALIASES.has(token)) {
    const predicate = methodPredicate(args[1] || "");
    // The upstream argument-free form is a logger, outside this prevention-only slice.
    return args.length === 2 && predicate && hasPattern(predicate) ?
      Object.assign(predicate, { family: "animationFrame", key: "animation-frame:" + JSON.stringify(args.slice(1)) }) :
      null;
  }
  if (TIMER_ADJUSTMENTS.has(token)) {
    return parseTimerAdjustment(args, TIMER_ADJUSTMENTS.get(token));
  }
  if (token === "rmnt" || token === "remove-node-text") {
    return parseNodeText(args);
  }
  if (["trusted-rpnt", "trusted-replace-node-text", "replace-node-text", "rpnt"].includes(token)) {
    return trustedSource || exception ? parseReplaceNodeText(args) : null;
  }
  if (token === "set-attr") {
    const attribute = AttributeScriptlets.parse(args.slice(1));
    return attribute ? Object.assign(attribute, { family: "attribute",
      key: "attribute:" + JSON.stringify(args.slice(1)) }) : null;
  }
  if (token === "trusted-set-attr") {
    const attribute = (trustedSource || exception) && AttributeScriptlets.parseTrusted(args.slice(1));
    return attribute ? Object.assign(attribute, { family: "attribute", requiresTrust: true,
      key: "trusted-attribute:" + JSON.stringify(args.slice(1)) }) : null;
  }
  if (token === "remove-attr" || token === "ra") {
    const attribute = AttributeScriptlets.parseRemoval(args.slice(1));
    return attribute ? Object.assign(attribute, { family: "attribute",
      key: "remove-attribute:" + JSON.stringify(args.slice(1)) }) : null;
  }
  if (token === "remove-class" || token === "rc") {
    const attribute = AttributeScriptlets.parseClassRemoval(args.slice(1));
    return attribute ? Object.assign(attribute, { family: "attribute",
      key: "remove-class:" + JSON.stringify(args.slice(1)) }) : null;
  }
  if (token === "prevent-fetch" || token === "no-fetch-if") {
    if (args.length === 6 && args[2] === "" && args[3] === "" && args[4] === "throttle" &&
        /^[1-9][0-9]{0,3}$/.test(args[5])) {
      const delay = Number(args[5]);
      const request = delay <= MAX_FETCH_THROTTLE_MS && parseFetch(args.slice(0, 2), true);
      return request ? Object.assign(request, {delay, key: "fetch-throttle:" + JSON.stringify([args[1], delay])}) : null;
    }
    if (args.length !== 2 && args.length !== 3) return null;
    // uBlock Origin 1.77.4 returns an empty body for this pinned resource directive.
    const localEmpty = args[1] === "adsbygoogle" && args[2] === "war:googlesyndication_adsbygoogle.js";
    const body = args.length === 3 ? XHRScriptlets.parseResponseLength(args[2]) : null;
    if (args.length === 3 && !body && !localEmpty) return null;
    const request = parseFetch(args.slice(0, 2), true);
    return request ? Object.assign(request, {body,
      key: body || localEmpty ? "fetch-body:" + JSON.stringify(args.slice(1)) : request.key}) : null;
  }
  if (token === "prevent-xhr" || token === "no-xhr-if") {
    if (args.length !== 2 && args.length !== 3) return null;
    const body = args.length === 3 ? XHRScriptlets.parseResponseLength(args[2]) : null;
    if (args.length === 3 && !body) return null;
    const request = parseFetch(args.slice(0, 2));
    return request ? Object.assign(request, { family: "xhr", body,
      key: body ? "xhr-body:" + JSON.stringify(args.slice(1)) : "xhr:" + args[1] }) : null;
  }
  if (token === "trusted-prevent-xhr" || token === "trusted-prevent-fetch") {
    if ((!trustedSource && !exception) || args.length !== 3) return null;
    const fetch = token === "trusted-prevent-fetch";
    const family = fetch ? "fetch" : "xhr";
    const body = XHRScriptlets.parseLiteralResponse(args[2]);
    const request = body && parseFetch(args.slice(0, 2), fetch);
    return request ? Object.assign(request, { family, body, requiresTrust: true,
      key: `trusted-${family}-body:` + JSON.stringify(args.slice(1)) }) : null;
  }
  if (token === "trusted-json-edit") {
    return trustedSource || exception ? parseJsonEdit(args) : null;
  }
  if (token === "json-edit") {
    if (args.length !== 2 || !args[1] || args[1].length > MAX_SCRIPTLET_ARGUMENT_TEXT_LENGTH) return null;
    const filter = parseJSONChildFilter(args[1], "..");
    if (filter) return {family: "jsonDescendantFilter", selectionPath: filter.selectionPath,
      condition: filter.condition, steps: 0, key: "json-descendant-filter:" + JSON.stringify(args.slice(1))};
    const deletion = parseJSONDescendantDelete(args[1]);
    return deletion ? Object.assign(deletion, {family: "jsonDescendantDelete", steps: 0,
      key: "json-descendant-delete:" + JSON.stringify(args.slice(1))}) : null;
  }
  if (token === "json-prune") {
    return parseJsonPrune(args);
  }
  if (token === "json-prune-fetch-response" || token === "json-prune-xhr-response") {
    return parseJSONResponse(args, token === "json-prune-fetch-response" ? "fetch" : "xhr");
  }
  if (token === "json-edit-fetch-response" || token === "json-edit-xhr-response") {
    return parseJSONFilterResponse(args, token === "json-edit-fetch-response" ? "fetch" : "xhr");
  }
  if (token === "trusted-replace-fetch-response" || token === "trusted-rpfr") {
    return trustedSource || exception ? parseTrustedFetchLiteralResponse(args) : null;
  }
  if (token === "trusted-json-edit-fetch-response" || token === "trusted-json-edit-xhr-response") {
    return trustedSource || exception ?
      parseJSONEditResponse(args, token === "trusted-json-edit-fetch-response" ? "fetch" : "xhr") : null;
  }
  if (token === "prevent-innerHTML") {
    const needle = args[2] || "";
    const predicate = parseFinitePattern(needle);
    return args.length === 3 && args[1] === "*" && needle && !needle.startsWith("!") &&
      predicate && hasPattern(predicate) ? Object.assign(predicate, {family: "innerHTML",
        key: "inner-html:" + JSON.stringify(args.slice(1))}) : null;
  }
  if (LISTENER_ALIASES.has(token)) {
    const eventType = parseFinitePattern(args[1] || "");
    const handler = parseFinitePattern(args[2] || "", "asciiClass");
    const protect = args.length === 5 && args[3] === "protect" && args[4] === "1";
    if ((args.length > 3 && !protect) || !eventType || !handler) {
      return null;
    }
    return { family: "listener", eventType, handler, protect, key: "listener:" + JSON.stringify(args.slice(1)) };
  }
  if (STORAGE_METHODS.has(token)) {
    return parseStorage(args, STORAGE_METHODS.get(token), false);
  }
  if (TRUSTED_STORAGE_METHODS.has(token)) {
    return trustedSource || exception ? parseStorage(args, TRUSTED_STORAGE_METHODS.get(token), true) : null;
  }
  if (token === "abort-on-stack-trace" || token === "aost") {
    const name = args[1];
    const needle = args[2];
    if (args.length === 3 && name === STACK_HTML_INSERT_TARGET && needle === STACK_HTML_INSERT_NEEDLE) {
      return {family: "stackAbort", name, htmlInsertStack: true, key: "stack-abort:" + JSON.stringify(args.slice(1))};
    }
    if (args.length === 3 && name === "decodeURI" && needle === STACK_WITHOUT_SCRIPT_FILE) {
      return {family: "stackAbort", name, withoutScriptFile: true, key: "stack-abort:" + JSON.stringify(args.slice(1))};
    }
    const nativeDOM = name === STACK_DOCUMENT_CREATE_TARGET || name === STACK_ELEMENT_REMOVE_TARGET ||
      name === STACK_HTML_REMOVE_TARGET;
    if (args.length !== 3 || (!STACK_TARGETS.has(name) && !nativeDOM) || !needle ||
        needle.length > MAX_METHOD_PREDICATE_LENGTH || /^[!/]/.test(needle) || /[\r\n\0]/.test(needle)) {
      return null;
    }
    return { family: "stackAbort", name, needle, key: "stack-abort:" + JSON.stringify(args.slice(1)) };
  }
  if (CURRENT_SCRIPT_ALIASES.has(token)) {
    const target = args[1] || "";
    const documentProperty = target.startsWith("document.");
    const eventPrototype = target === CURRENT_EVENT_TARGET;
    const windowOnload = target === CURRENT_WINDOW_ONLOAD;
    const root = CURRENT_STATIC_TARGETS.get(target);
    const name = eventPrototype ? "addEventListener" :
      root ? target.slice(root.length + 1) : documentProperty ? target.slice("document.".length) : target;
    const allowedDocumentMethod = documentProperty && CURRENT_DOCUMENT_METHODS.has(name);
    if ((allowedDocumentMethod || windowOnload) && (args.length === 2 || (args.length === 3 && args[2] === ""))) {
      return { family: "currentScriptAbort", target, name, documentProperty, windowOnload, anyScript: true,
        key: "current-script:" + JSON.stringify([target]) };
    }
    const pattern = parseCurrentScriptPattern(args[2] || "");
    if (args.length !== 3 || !pattern || (!pattern.ordered && !hasPattern(pattern)) ||
        (documentProperty ? !allowedDocumentMethod : !validPropertyName(name))) {
      return null;
    }
    return Object.assign(pattern, { family: "currentScriptAbort", target, name, documentProperty, eventPrototype,
      windowOnload, root,
      key: "current-script:" + JSON.stringify(args.slice(1)) });
  }
  if (PROPERTY_ABORTS.has(token)) {
    const name = args[1];
    const operation = PROPERTY_ABORTS.get(token);
    const segments = (name || "").split(".");
    const nativeConsole = name === "console.clear" && operation === "read";
    if (args.length !== 2 || !segments.every(validPropertyName) || segments.length > 3 ||
        (segments.length > 1 && (operation !== "read" || (segments[0] === "console" && !nativeConsole)))) {
      return null;
    }
    return { family: "propertyAbort", name, operation, nativeConsole, key: "abort:" + operation + ":" + name,
      root: segments.length > 1 ? segments[0] : null,
      leaf: segments.length > 1 ? segments[segments.length - 1] : null,
      intermediate: segments.length === 3 ? segments[1] : null };
  }
  if (["set-constant", "set"].includes(token) && args.length === 3 && NATIVE_HANDLER_PATHS.has(args[1]) &&
      ((args[2] === "undefined" && args[1].endsWith(".onerror")) ||
       (args[2] === "noopFunc" && args[1].startsWith("HTMLScriptElement.")))) {
    return { family: "nativeHandler", constructorName: NATIVE_HANDLER_PATHS.get(args[1]),
      event: args[1].endsWith(".onload") ? "onload" : "onerror", valueToken: args[2],
      key: "set:" + args[1] + ":" + args[2] };
  }
  if (["set-constant", "set"].includes(token) && args.length === 3 && args[2] === "false" &&
      ["navigator.globalPrivacyControl", "Navigator.prototype.globalPrivacyControl"].includes(args[1])) {
    return {family: "nativeGPC", target: args[1].startsWith("Navigator.") ? "prototype" : "instance",
      key: "set:" + args[1] + ":false"};
  }
  if (token === "trusted-set-constant" || token === "trusted-set") {
    return trustedSource || exception ? parseTrustedObjectConstant(args) : null;
  }
  if ((token === "set-constant" || token === "set") && args.length === 3 &&
      args[1].startsWith("Object.prototype.")) {
    const name = args[1].slice("Object.prototype.".length);
    return PROTOTYPE_CONSTANTS.get(name) === args[2] ? {family: "prototypeConstant", name,
      value: args[2] === "true" ? true : undefined, key: "set:" + args[1] + ":" + args[2]} : null;
  }
  const segments = (args[1] || "").split(".");
  if (args.length < 2 || args.length > 3 || !["set-constant", "set"].includes(token) || segments.length > 3 ||
      !segments.every(validPropertyName)) {
    return null;
  }

  const valueToken = args[2] ?? "";
  let value;
  let container, callable;
  if (VALUES.has(valueToken)) {
    value = VALUES.get(valueToken);
  } else if (CALLABLES.has(valueToken)) {
    callable = valueToken;
  } else if (valueToken === "[]" || valueToken === "emptyArr") {
    container = "array";
  } else if (valueToken === "{}" || valueToken === "emptyObj") {
    container = "object";
  } else if (/^-?\d+$/.test(valueToken) && Math.abs(Number(valueToken)) <= MAX_INTEGER_MAGNITUDE) {
    value = Number(valueToken);
  } else {
    return null;
  }
  // Omitted and explicit empty values behave alike but retain distinct exception keys.
  const key = "set:" + (args.length === 2 ? args[1] : args[1] + ":" + valueToken);
  return { family: "constant", name: args[1], root: segments.length > 1 ? segments[0] : null,
           leaf: segments.length > 1 ? segments[segments.length - 1] : null,
           intermediate: segments.length === 3 ? segments[1] : null,
           value, container, callable, key };
}

function limitedScope(action, exception, text) {
  return Object.assign(action, { limit: true, exception, hasNegative: /(?:^|,)\s*~/.test(text) });
}

function parse(source, trustedSource) {
  const quoted = /^([^#]*)(#@?%#)\/\/scriptlet\((.*)\)$/.exec(source);
  const match = quoted || /^([^#]*)(#@?#)\+js\((.*)\)$/.exec(source);
  if (!match || match[3].length > MAX_SCRIPTLET_ARGUMENT_TEXT_LENGTH) {
    return null;
  }
  const exception = match[2].startsWith("#@");
  const global = match[1] === "";
  const action = parseAction(match[3], exception, trustedSource, Boolean(quoted));
  if (!action || (global && !exception)) {
    return null;
  }
  if (global) {
    return Object.assign(action, { positive: [], negative: [], exception, global });
  }

  const scopeText = match[1];
  const ancestor = scopeText.endsWith(">>") && !scopeText.includes(",");
  if (ancestor && !action.broad &&
      !(action.family === "popup" && !hasPattern(action)) &&
      !(action.family === "textReplace" && action.pattern.literal)) return null;
  const scopes = ancestor ? [scopeText.slice(0, -2)] : scopeText.split(",", MAX_EXPANDED_DOMAINS + 1);
  if (scopes.length > MAX_EXPANDED_DOMAINS) {
    return limitedScope(action, exception, scopeText);
  }
  const positive = [];
  const negative = [];
  for (const raw of scopes) {
    const text = raw.trim();
    const excluded = text.startsWith("~");
    const host = (excluded ? text.slice(1) : text).toLowerCase();
    const suffix = HostnameScopes.entitySuffix;
    const name = host.endsWith(suffix) ? host.slice(0, -suffix.length) : host;
    if (ancestor && (excluded || name !== host)) return null;
    if (name.length > 253 || !name.split(".").every(label =>
        /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
      return scopes.length > MAX_DOMAINS ? limitedScope(action, exception, scopeText) : null;
    }
    (excluded ? negative : positive).push(host);
  }
  if (exception && !positive.length) {
    return scopes.length > MAX_DOMAINS ? limitedScope(action, exception, scopeText) : null;
  }
  return Object.assign(action, { positive, negative, exception, ancestor, hasNegative: negative.length !== 0 });
}

function stackScopeOverlap() {
  let remaining = MAX_STACK_CHECKS;
  const pairs = new Map();
  const entities = new Map();
  const suffix = HostnameScopes.entitySuffix;
  const related = (left, right) => left === right || left.endsWith("." + right) || right.endsWith("." + left);
  const entityForDNS = host => {
    if (entities.has(host)) return entities.get(host);
    if (remaining === 0) return null;
    --remaining;
    let entity = null;
    try {
      const keys = HostnameScopes.keys(host, true);
      if (Array.isArray(keys) && keys.length <= host.length * 2) {
        for (const key of keys) {
          if (typeof key !== "string" || !key.endsWith(suffix)) continue;
          const name = key.slice(0, -suffix.length);
          if (name && name.length < host.length && host.startsWith(name + ".") &&
              (!entity || name.length > entity.length)) entity = name;
        }
      }
    } catch (_) {
      // Unknown hosts and public suffixes cannot prove that two imported scopes are disjoint.
    }
    entities.set(host, entity);
    return entity;
  };
  const overlap = (left, right) => {
    if (remaining === 0) return true;
    --remaining;
    const key = left < right ? left + "\n" + right : right + "\n" + left;
    if (pairs.has(key)) return pairs.get(key);
    const leftEntity = left.endsWith(suffix), rightEntity = right.endsWith(suffix);
    let result;
    if (leftEntity === rightEntity) {
      result = related(leftEntity ? left.slice(0, -suffix.length) : left,
        rightEntity ? right.slice(0, -suffix.length) : right);
    } else {
      const entity = (leftEntity ? left : right).slice(0, -suffix.length);
      const dnsEntity = entityForDNS(leftEntity ? right : left);
      // Either prefix can gain left labels; an unavailable public-suffix result cannot prove disjointness.
      result = dnsEntity === null || related(entity, dnsEntity);
    }
    pairs.set(key, result);
    return result;
  };
  return (left, right) => {
    if (left.global || right.global || left.negative.length || right.negative.length ||
        !left.positive.length || !right.positive.length) return true;
    return left.positive.some(a => right.positive.some(b => overlap(a, b)));
  };
}

function compile(sources, trustedSource = false) {
  const candidates = [];
  const counts = new Map();
  const expandedCounts = new Map();
  let expandedMemberships = 0;
  const withheldExceptions = new Map();
  const limitedLines = [];
  for (const source of sources) {
    const rule = parse(source.text, trustedSource);
    if (!rule) {
      continue;
    }
    const memberships = rule.limit ? 0 : rule.positive.length + rule.negative.length;
    const expanded = memberships > MAX_DOMAINS;
    const pool = expanded ? expandedCounts : counts;
    const count = pool.get(rule.family) || 0;
    const familyLimit = expanded ? MAX_EXPANDED_RULES_PER_FAMILY : MAX_RULES_PER_FAMILY;
    if (!rule.limit && count < familyLimit &&
        (!expanded || expandedMemberships + memberships <= MAX_EXPANDED_MEMBERSHIPS)) {
      pool.set(rule.family, count + 1);
      if (expanded) expandedMemberships += memberships;
      // Separate quotas retain input order without letting wide scopes displace the existing small-rule pool.
      candidates.push({ rule, line: source.line });
      continue;
    }

    limitedLines.push(source.line);
    if (rule.exception || rule.hasNegative) {
      const previous = withheldExceptions.get(rule.family);
      if (previous === null) {
        continue;
      }
      const withheld = previous || new Set();
      withheld.add(rule.key);
      // A null set withholds the whole family when its exception keys exceed the budget.
      if (rule.broad || withheld.size > MAX_RULES_PER_FAMILY) {
        withheldExceptions.set(rule.family, null);
      } else {
        withheldExceptions.set(rule.family, withheld);
      }
    }
  }

  const rules = [];
  const acceptedLines = [];
  // This initial stack slice never silently replaces another property's trapping contract.
  const competingTraps = candidates.filter(({ rule }) => !rule.exception &&
    ["propertyAbort", "currentScriptAbort", "constant"].includes(rule.family));
  const conflictingStackNames = new Set(competingTraps.map(({ rule }) => rule.root || rule.name));
  const scopeChecked = name => name === STACK_EMPTY_PAGE_GLOBAL || name === "decodeURI";
  const competingPageGlobals = competingTraps.map(({ rule }) => rule)
    .filter(rule => scopeChecked(rule.root || rule.name));
  const conflictingStackRoots = new Set(conflictingStackNames);
  const stackRoots = new Map();
  const scopesOverlap = stackScopeOverlap();
  for (const { rule } of candidates) {
    if (rule.exception) continue;
    if (rule.family === "stackAbort" && !rule.name.includes(".")) {
      if (!stackRoots.has(rule.name)) stackRoots.set(rule.name, []);
      stackRoots.get(rule.name).push(rule);
    }
    if (rule.family === "nativeHandler") conflictingStackRoots.add(rule.constructorName);
  }
  const hasStackConflict = rule => {
    if (rule.family !== "stackAbort" || rule.exception) return false;
    if (scopeChecked(rule.name)) {
      return competingPageGlobals.some(other => (other.root || other.name) === rule.name &&
        !(rule.name === "decodeURI" && other.family === "currentScriptAbort" && other.target === "decodeURI") &&
        scopesOverlap(rule, other));
    }
    if (conflictingStackNames.has(rule.name)) return true;
    const dot = rule.name.indexOf(".");
    if (dot < 0) return false;
    const root = rule.name.slice(0, dot);
    return conflictingStackRoots.has(root) || (stackRoots.get(root) || []).some(other => scopesOverlap(rule, other));
  };
  for (const { rule, line } of candidates) {
    const withheld = withheldExceptions.get(rule.family);
    // A discarded positive rule does not invalidate unrelated scriptlets.
    if (withheldExceptions.has("all") || withheld === null || (withheld && withheld.has(rule.key)) ||
        hasStackConflict(rule)) {
      limitedLines.push(line);
    } else {
      rules.push(rule);
      acceptedLines.push(line);
    }
  }
  return { rules, acceptedLines, limitedLines };
}

function isJSONResponse(rule) {
  return ["jsonFetchResponse", "jsonXHRResponse", "jsonFetchFilterResponse", "jsonXHRFilterResponse",
    "jsonFetchEditResponse", "jsonXHREditResponse", "jsonFetchLiteralResponse"].includes(rule.family);
}

function matchesJSONResponseProperty(value, condition) {
  if (condition.operator === "==") return value === condition.value;
  // The response is an intrinsic JSON tree. Its scalar and array text is independent of page scripts.
  const text = String(value);
  if (condition.operator === "^=") return text.startsWith(condition.value);
  if (condition.operator === "$=") return text.endsWith(condition.value);
  return text.includes(condition.value);
}

function pruneJSONResponseChildren(root, rule, work) {
  const found = jsonPathTarget(root, rule.selectionPath);
  const container = found && found.descriptor.value;
  if (container === null || typeof container !== "object") return true;
  const targets = [];
  let enumerated = 0;
  const keysFor = owner => {
    if (work.remaining < 1) return null;
    --work.remaining;
    // Only the captured native parser's private tree owns enumeration.
    const keys = Object.keys(owner);
    if (keys.length > MAX_JSON_DESCENDANT_NODES - enumerated || keys.length > work.remaining) return null;
    enumerated += keys.length;
    work.remaining -= keys.length;
    return keys;
  };
  const collect = (owner, key) => {
    if (UNSAFE_JSON_NAMES.has(key)) return true;
    if (work.remaining < 2) return false;
    work.remaining -= 2;
    const slot = Object.getOwnPropertyDescriptor(owner, key);
    if (!slot || !slot.enumerable || !slot.configurable ||
        !Object.prototype.hasOwnProperty.call(slot, "value")) return true;
    const child = slot.value;
    if (child === null || typeof child !== "object") return true;
    const condition = Object.getOwnPropertyDescriptor(child, rule.condition.name);
    if (!condition || !Object.prototype.hasOwnProperty.call(condition, "value") ||
        !matchesJSONResponseProperty(condition.value, rule.condition)) return true;
    if (targets.length >= MAX_JSON_DESCENDANT_TARGETS - work.changed) return false;
    const array = Array.isArray(owner), target = array ? Number(key) : key;
    if (array && (!Number.isSafeInteger(target) || target < 0 || String(target) !== key || target >= owner.length)) {
      return false;
    }
    targets.push({owner, key: target, array});
    return true;
  };
  const keys = keysFor(container);
  if (!keys) return false;
  for (const key of keys) {
    if (UNSAFE_JSON_NAMES.has(key)) continue;
    if (work.remaining < 1) return false;
    --work.remaining;
    const slot = Object.getOwnPropertyDescriptor(container, key);
    if (!slot || !Object.prototype.hasOwnProperty.call(slot, "value")) continue;
    if (Array.isArray(slot.value)) {
      // Legacy predicates expand this selected array once; nested arrays are not expanded again.
      const nested = keysFor(slot.value);
      if (!nested) return false;
      for (const name of nested) if (!collect(slot.value, name)) return false;
    } else if (!collect(container, key)) return false;
  }
  // Reverse selection order preserves array indices. Account native splice shifting before each mutation.
  for (let index = targets.length - 1; index >= 0; --index) {
    const {owner, key, array} = targets[index], cost = array ? owner.length - key : 1;
    if (cost > work.remaining) return false;
    work.remaining -= cost;
    if (array) Reflect.apply(JSON_RESPONSE_SPLICE, owner, [key, 1]);
    else if (!Reflect.deleteProperty(owner, key)) return false;
    ++work.changed;
  }
  return true;
}

function hasJSONResponses() {
  return jsonResponsesActive;
}

function jsonResponseDescendantEdits(root, rule, work) {
  const targets = [], pending = [{value: root, depth: 0}];
  while (pending.length) {
    if (work.remaining < 1) return null;
    --work.remaining;
    const {value, depth} = pending.pop();
    if (++work.nodes > MAX_JSON_DESCENDANT_NODES || depth > MAX_JSON_DESCENDANT_DEPTH) return null;
    // Every value comes from the captured parser's private tree, never a Page object or parser replacement.
    let owner = value;
    for (let index = 0; index < rule.path.length; index++) {
      if (owner === null || typeof owner !== "object") break;
      if (work.remaining < 1) return null;
      --work.remaining;
      const name = rule.path[index];
      const descriptor = Object.getOwnPropertyDescriptor(owner, name);
      if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value")) break;
      if (index !== rule.path.length - 1) {
        owner = descriptor.value;
        continue;
      }
      if (!descriptor.enumerable || !descriptor.writable || Object.is(descriptor.value, rule.value)) break;
      if (targets.length >= MAX_JSON_DESCENDANT_TARGETS - work.changed || work.remaining < 1) return null;
      --work.remaining;
      targets.push({target: owner, name});
    }
    if (work.remaining < 1) return null;
    --work.remaining;
    const keys = Object.keys(value);
    if (keys.length > MAX_JSON_DESCENDANT_NODES || keys.length > work.remaining) return null;
    work.remaining -= keys.length;
    // Reverse-push descendants so complete paths are selected at root, then in native-key pre-order.
    for (let index = keys.length - 1; index >= 0; index--) {
      const name = keys[index];
      if (UNSAFE_JSON_NAMES.has(name)) continue;
      if (work.remaining < 1) return null;
      --work.remaining;
      const descriptor = Object.getOwnPropertyDescriptor(value, name);
      if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value")) continue;
      const child = descriptor.value;
      if (child === null || typeof child !== "object") continue;
      if (pending.length >= MAX_JSON_DESCENDANT_NODES) return null;
      pending.push({value: child, depth: depth + 1});
    }
  }
  return targets;
}

function compactJSONWhitespace(text) {
  let output = "";
  let quoted = false, escaped = false;
  for (const character of text) {
    if (quoted) {
      output += character;
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') quoted = false;
    } else if (character === '"') {
      quoted = true;
      output += character;
    } else if (character !== " " && character !== "\t" && character !== "\n" && character !== "\r") {
      output += character;
    }
  }
  return output;
}

function selectJSONResponse(host, transport, url) {
  if (!jsonResponsesActive || (transport !== "fetch" && transport !== "xhr") || typeof host !== "string" ||
      !host || host.length > 253 || typeof url !== "string" || url.length > MAX_FETCH_URL_LENGTH) return null;
  const normalized = host.toLowerCase().replace(/\.$/, "");
  if (!normalized.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
  const family = transport === "fetch" ? "jsonFetchResponse" : "jsonXHRResponse";
  const filterFamily = transport === "fetch" ? "jsonFetchFilterResponse" : "jsonXHRFilterResponse";
  const editFamily = transport === "fetch" ? "jsonFetchEditResponse" : "jsonXHREditResponse";
  const snapshot = active, generation = jsonPruneGeneration;
  const digest = trustedDigest;
  const keys = new Set(HostnameScopes.keys(normalized, hasEntityScopes));
  const selected = [], exceptions = new Set();
  for (const rule of snapshot) {
    if (rule.family !== family && rule.family !== filterFamily && rule.family !== editFamily && rule.family !== "all" &&
        (transport !== "fetch" || rule.family !== "jsonFetchLiteralResponse")) continue;
    const positive = rule.global || rule.positive.some(domain => keys.has(domain));
    if (rule.exception) {
      if (positive && rule.broad) return null;
      if (positive) exceptions.add(rule.key);
      continue;
    }
    if (rule.negative.some(domain => keys.has(domain))) exceptions.add(rule.key);
    if (positive && (!rule.urlNeedle || url.includes(rule.urlNeedle))) selected.push(rule);
  }
  const rules = selected.filter(rule => !exceptions.has(rule.key));
  if (!rules.length) return null;
  const currentGeneration = () => active === snapshot && generation === jsonPruneGeneration;
  const mayEdit = () => digest !== null && digest === trustedDigest && digest === configuredTrustDigest();
  let transformed = false, trustedOutput = false;
  const isCurrent = () => currentGeneration() && (!trustedOutput || mayEdit());
  return Object.freeze({ isCurrent, transform(text) {
    // Each native channel owns one plan and one transform attempt; trust then follows its pending output.
    if (transformed) return null;
    transformed = true;
    if (!currentGeneration() || typeof text !== "string" || text.length > MAX_JSON_RESPONSE_TEXT_LENGTH) return null;
    try {
      let result = JSON_SHAPE_PARSE(text);
      if (result === null || typeof result !== "object") return null;
      const work = {remaining: MAX_JSON_DESCRIPTOR_STEPS, changed: 0, nodes: 0};
      let trustedWrites = false, output = null, serialized = 0;
      for (let index = 0; index < rules.length; ++index) {
        const rule = rules[index];
        if (rule.requiresTrust && !mayEdit()) continue;
        // The entire response is private until serialization, so any later overflow rejects every edit.
        if (rule.steps > work.remaining) return null;
        work.remaining -= rule.steps;
        if (rule.family === "jsonFetchLiteralResponse") {
          if (work.changed >= MAX_JSON_DESCENDANT_TARGETS) return null;
          const input = output === null ? text : output;
          const start = input.indexOf(rule.prefix);
          if (start < 0) continue;
          let next = input.slice(0, start) + rule.replacement + input.slice(start + rule.prefix.length);
          // The native response keeps its declared length. Only insignificant JSON whitespace can make room.
          if (next.length > text.length) next = compactJSONWhitespace(next);
          if (next.length > text.length) continue;
          if (next.length > MAX_JSON_RESPONSE_SERIALIZATION_WORK - serialized) return null;
          try {
            result = JSON_SHAPE_PARSE(next);
          } catch (_) {
            continue;
          }
          output = next;
          serialized += next.length;
          work.changed++;
          trustedWrites = true;
          continue;
        }
        const before = work.changed;
        if (rule.requiresTrust) {
          if (rule.descendant) {
            const targets = jsonResponseDescendantEdits(result, rule, work);
            if (!targets) return null;
            if (!mayEdit()) continue;
            // Selected parent slots must remain objects until their deeper selections have been updated.
            for (let target = targets.length - 1; target >= 0; --target) {
              if (!currentGeneration() || !mayEdit()) return null;
              const found = targets[target];
              Object.defineProperty(found.target, found.name, {value: rule.value});
              ++work.changed;
              trustedWrites = true;
            }
          } else {
            const found = jsonPathTarget(result, rule.path);
            if (!found || !found.descriptor.enumerable || !found.descriptor.writable ||
                Object.is(rule.value, found.descriptor.value)) continue;
            if (work.changed >= MAX_JSON_DESCENDANT_TARGETS) return null;
            if (!currentGeneration()) return null;
            if (!mayEdit()) continue;
            Object.defineProperty(found.target, found.name, {value: rule.value});
            ++work.changed;
            trustedWrites = true;
          }
        } else if (rule.selectionPath) {
          if (!pruneJSONResponseChildren(result, rule, work)) return null;
        } else if (rule.wildcard) {
          // The channel transform owns this intrinsic parse. It serves as both the target and its traversal shape.
          const targets = jsonWildcardPruneTargets(result, result, rule, work);
          if (!targets || targets.length > MAX_JSON_DESCENDANT_TARGETS - work.changed) return null;
          for (const { target, name } of targets) {
            if (!Reflect.deleteProperty(target, name)) return null;
            ++work.changed;
          }
        } else {
          if (!rule.requiredPaths.every(path => jsonPathTarget(result, path))) continue;
          for (const path of rule.prunePaths) {
            const found = jsonPathTarget(result, path);
            if (!found || !found.descriptor.enumerable || !found.descriptor.configurable) continue;
            if (work.changed >= MAX_JSON_DESCENDANT_TARGETS) return null;
            if (Reflect.deleteProperty(found.target, found.name)) ++work.changed;
          }
        }
        if (work.changed !== before) {
          if (!currentGeneration() || (trustedWrites && !mayEdit())) return null;
          output = JSON_RESPONSE_STRINGIFY(result);
          if (typeof output !== "string" || output.length > MAX_JSON_RESPONSE_TEXT_LENGTH ||
              output.length > MAX_JSON_RESPONSE_SERIALIZATION_WORK - serialized) return null;
          serialized += output.length;
          // Separate response wrappers expose compact JSON to the next rule, including null array holes.
          if (index + 1 < rules.length) result = JSON_SHAPE_PARSE(output);
        }
      }
      if (!work.changed || !currentGeneration() || (trustedWrites && !mayEdit())) return null;
      trustedOutput = trustedWrites;
      return output;
    } catch (_) {
      return null;
    }
  } });
}

function constantForPage(rule, page) {
  if (rule.jsonObject) return Cu.cloneInto(rule.jsonObject, page);
  if (rule.callable) {
    const invoke = CALLABLES.get(rule.callable);
    // Export one page-owned wrapper per property without passing website input.
    return Cu.exportFunction(() => invoke(), page);
  }
  return rule.container ? Cu.cloneInto(rule.container === "array" ? [] : {}, page) : rule.value;
}

const MAX_CHAIN_PROTOTYPES = 8;

function samePageChainObject(target, page) {
  return target !== null && typeof target === "object" && !Cu.isProxy(target) &&
    Cu.getClassName(target, true) === "Object" && typeof Cu.getGlobalForObject === "function" &&
    Cu.waiveXrays(Cu.getGlobalForObject(target)) === Cu.waiveXrays(Cu.getGlobalForObject(page));
}

function chainLeafDescriptor(target, name, page) {
  if (target === null || typeof target !== "object") {
    return null;
  }
  let descriptor;
  let current = target;
  for (let depth = 0; current !== null; ++depth) {
    // Both utilities inspect internal engine state without invoking scripted Proxy traps.
    if (depth >= MAX_CHAIN_PROTOTYPES || Cu.isProxy(current) || Cu.getClassName(current, true) !== "Object") {
      return null;
    }
    if (page && !samePageChainObject(current, page)) return null;
    // Exported setter arguments arrive through Xrays. Reflect only after the native guards pass.
    current = Cu.waiveXrays(current);
    const ownDescriptor = Object.getOwnPropertyDescriptor(current, name);
    if (depth === 0) {
      descriptor = ownDescriptor;
    } else if (ownDescriptor) {
      return null;
    }
    current = Object.getPrototypeOf(current);
  }
  if (descriptor && (!Object.prototype.hasOwnProperty.call(descriptor, "value") ||
      !descriptor.configurable || !descriptor.writable)) {
    return null;
  }
  return { descriptor, target: Cu.waiveXrays(target) };
}

function matchingAccessor(record) {
  if (!record.target) {
    return null;
  }
  const descriptor = Object.getOwnPropertyDescriptor(record.target, record.name);
  return descriptor && descriptor.get === record.get && descriptor.set === record.set ? descriptor : null;
}

function ownedAccessor(record) {
  const descriptor = matchingAccessor(record);
  return !record.surrendered && descriptor && descriptor.configurable && descriptor.enumerable === record.enumerable;
}

function refreshChainOwnership(record) {
  const descriptor = matchingAccessor(record);
  if (!descriptor && record.chain && !record.surrendered) {
    record.surrendered = true;
    clearChainLeaves(record);
  }
  if (descriptor && (!descriptor.configurable || descriptor.enumerable !== record.enumerable)) {
    record.surrendered = true;
    if (record.chain) {
      clearChainLeaves(record);
    }
  }
  return descriptor;
}

function restoreChainProperty(record) {
  refreshChainOwnership(record);
  if (!ownedAccessor(record)) {
    return;
  }
  if (record.previous || record.assigned) {
    Object.defineProperty(record.target, record.name, {
      configurable: true, enumerable: record.previous ? record.previous.enumerable : true,
      writable: record.previous ? record.previous.writable : true, value: record.value
    });
  } else {
    delete record.target[record.name];
  }
}

function clearChainLeaves(slot) {
  for (const leaf of slot.leaves) {
    try {
      if (leaf.shared) {
        const shared = leaf.shared;
        if (shared.owners) shared.owners.delete(slot);
        if (--shared.references === 0) {
          restoreChainProperty(shared);
          slot.budget.leaves.delete(shared);
        }
        continue;
      }
      if (leaf.view) {
        clearChainLeaves(leaf);
        continue;
      }
      if (leaf.chain) {
        clearChainLeaves(leaf);
      } else if (leaf.references) {
        if (leaf.owners) leaf.owners.delete(slot);
        if (--leaf.references !== 0) {
          continue;
        }
        slot.budget.leaves.delete(leaf);
      }
      restoreChainProperty(leaf);
    } catch (error) {
      // Page-owned changes to a leaf do not prevent cleaning its siblings.
    }
  }
  slot.leaves.length = 0;
}

function chainAncestorsOwned(leaf) {
  let live = false;
  // There are at most two parent slots per path and one owner per admitted rule.
  for (const owner of Array.from(leaf.owners)) {
    let slot = owner;
    let owned = true;
    for (let depth = 0; slot && depth < 2; depth++) {
      if (slot.view) {
        const descriptor = Object.getOwnPropertyDescriptor(slot.target, slot.name);
        owned = Boolean(descriptor && descriptor.configurable && descriptor.writable && descriptor.value === slot.value);
      } else {
        refreshChainOwnership(slot);
        owned = Boolean(ownedAccessor(slot));
      }
      if (!owned) {
        break;
      }
      slot = slot.parent;
    }
    if (owned && !slot && leaf.owners.has(owner)) live = true;
  }
  return live;
}

function attachChainLeaves(slot, page, rules) {
  const mayUseTrusted = slot.budget.mayUseTrusted;
  if (mayUseTrusted && !mayUseTrusted()) rules = rules.filter(rule => !rule.jsonObject);
  const terminals = new Set(rules.filter(rule => !rule.intermediate).map(rule => rule.leaf));
  const branches = new Map();
  for (const rule of rules) {
    if (rule.intermediate && !terminals.has(rule.intermediate)) {
      if (!branches.has(rule.intermediate)) {
        branches.set(rule.intermediate, []);
      }
      branches.get(rule.intermediate).push({ ...rule, intermediate: null });
    }
  }
  for (const rule of rules) {
    if (rule.intermediate) {
      continue;
    }
    try {
      const target = slot.value && !Cu.isProxy(slot.value) ? Cu.waiveXrays(slot.value) : null;
      const shared = target && Array.from(slot.budget.leaves).find(record =>
        record.target === target && record.name === rule.leaf && ownedAccessor(record));
      if (shared) {
        // Different traps cannot both own the same property. Keep the
        // earlier installation and do not claim the conflicting chain.
        if (shared.rule.family !== rule.family ||
            shared.rule.container !== rule.container || shared.rule.callable !== rule.callable ||
            shared.rule.jsonObject !== rule.jsonObject ||
            !Object.is(shared.rule.value, rule.value)) {
          continue;
        }
        shared.references++;
        if (shared.owners) shared.owners.add(slot);
        slot.leaves.push({ shared });
        continue;
      }
      const readAbort = rule.family === "propertyAbort";
      const eligible = chainLeafDescriptor(slot.value, rule.leaf, readAbort || rule.jsonObject ? page : null);
      if (!eligible || slot.leaves.some(record => record.name === rule.leaf)) {
        continue;
      }
      const previous = eligible.descriptor;
      const value = readAbort ? undefined : constantForPage(rule, page);
      if (!readAbort && !rule.jsonObject && previous && previous.value !== null && previous.value !== undefined &&
          value !== null && value !== undefined && typeof previous.value !== typeof value) {
        continue;
      }
      const leaf = { target: eligible.target, name: rule.leaf, value: previous ? previous.value : undefined,
        previous: previous ? { enumerable: previous.enumerable, writable: previous.writable } : null, assigned: false };
      if (readAbort || rule.jsonObject) leaf.owners = new Set([slot]);
      const getter = Cu.exportFunction(() => {
        refreshChainOwnership(leaf);
        if (readAbort) {
          if (slot.budget.active !== false && chainAncestorsOwned(leaf) && ownedAccessor(leaf)) rule.signal.throwError();
          return leaf.value;
        }
        if (leaf.surrendered || (rule.jsonObject &&
            (!mayUseTrusted() || !chainAncestorsOwned(leaf) || !ownedAccessor(leaf)))) return leaf.value;
        return value;
      }, page);
      const setter = Cu.exportFunction(assigned => {
        if (!refreshChainOwnership(leaf)) {
          return;
        }
        leaf.value = assigned;
        leaf.assigned = true;
        if (leaf.surrendered) {
          return;
        }
        if (!readAbort && !rule.jsonObject && value !== null && value !== undefined && assigned !== null &&
            assigned !== undefined && typeof assigned !== typeof value) {
          restoreChainProperty(leaf);
          leaf.target = null;
          leaf.value = undefined;
        }
      }, page);
      Object.defineProperty(leaf.target, leaf.name, { configurable: true,
        enumerable: previous ? previous.enumerable : true, get: getter, set: setter });
      const installed = Object.getOwnPropertyDescriptor(leaf.target, leaf.name);
      leaf.get = installed.get;
      leaf.set = installed.set;
      leaf.enumerable = installed.enumerable;
      leaf.rule = rule;
      leaf.references = 1;
      slot.budget.leaves.add(leaf);
      slot.leaves.push(leaf);
    } catch (error) {
      // Inaccessible, exotic and Proxy targets keep their original properties.
    }
  }
  for (const [name, branch] of branches) {
    try {
      const readAbort = branch.some(rule => rule.family === "propertyAbort");
      const trusted = branch.some(rule => rule.jsonObject);
      let children = branch;
      let eligible = chainLeafDescriptor(slot.value, name, readAbort || trusted ? page : null);
      if (!eligible && trusted && !readAbort) {
        children = branch.filter(rule => !rule.jsonObject);
        if (!children.length) continue;
        eligible = chainLeafDescriptor(slot.value, name, null);
      }
      if (!eligible) {
        continue;
      }
      const current = eligible.descriptor && eligible.descriptor.value;
      if (!readAbort && current !== null && typeof current === "object" && !Cu.isProxy(current) &&
          Cu.getClassName(current, true) === "Object") {
        const view = { view: true, value: current, budget: slot.budget, leaves: [] };
        if (children.some(rule => rule.jsonObject)) {
          view.target = eligible.target;
          view.name = name;
          view.parent = slot;
        }
        attachChainLeaves(view, page, children);
        slot.leaves.push(view);
        continue;
      }
      const child = installConstantChain(page, name, children, eligible.target, slot.budget, eligible.descriptor);
      if (child) {
        if (readAbort || children.some(rule => rule.jsonObject)) child.parent = slot;
        slot.leaves.push(child);
      }
    } catch (error) {
      // Inaccessible intermediate objects do not affect sibling chains.
    }
  }
}

function inheritedChainName(page, name) {
  let current = Object.getPrototypeOf(page);
  for (let depth = 0; current !== null; ++depth) {
    if (depth >= MAX_CHAIN_PROTOTYPES || Cu.isProxy(current) || Object.getOwnPropertyDescriptor(current, name)) {
      return true;
    }
    current = Object.getPrototypeOf(current);
  }
  return false;
}

function installConstantChain(page, name, rules, target = page, budget = { assignments: 0, leaves: new Set() }, ownPrevious) {
  const previous = target === page ? Object.getOwnPropertyDescriptor(page, name) : ownPrevious;
  if ((!previous && target === page && inheritedChainName(page, name)) || (previous && (!previous.configurable || !previous.writable ||
      !Object.prototype.hasOwnProperty.call(previous, "value") || typeof previous.value === "function"))) {
    return null;
  }
  const slot = { chain: true, target, name, value: previous ? previous.value : undefined,
    previous: previous ? { enumerable: previous.enumerable, writable: previous.writable } : null,
    assigned: false, budget, leaves: [] };
  const getter = Cu.exportFunction(() => {
    refreshChainOwnership(slot);
    return slot.value;
  }, page);
  const setter = Cu.exportFunction(assigned => {
    if (!refreshChainOwnership(slot)) {
      return;
    }
    clearChainLeaves(slot);
    slot.value = assigned;
    slot.assigned = true;
    if (slot.surrendered || budget.active === false) {
      return;
    }
    if (++budget.assignments >= MAX_CHAIN_ASSIGNMENTS) {
      if (budget.retire) {
        budget.retire();
        return;
      }
      // Keep the latest page value when the bounded root watcher retires.
      restoreChainProperty(slot);
      slot.value = undefined;
      return;
    }
    attachChainLeaves(slot, page, rules);
  }, page);
  Object.defineProperty(target, name, { configurable: true,
    enumerable: previous ? previous.enumerable : true, get: getter, set: setter });
  const installed = Object.getOwnPropertyDescriptor(target, name);
  slot.get = installed.get;
  slot.set = installed.set;
  slot.enumerable = installed.enumerable;
  attachChainLeaves(slot, page, rules);
  return slot;
}

function wrapPageMethod(page, name, apply, target = page, inherited) {
  const previous = Object.getOwnPropertyDescriptor(target, name);
  if (previous && (!previous.configurable || !Object.prototype.hasOwnProperty.call(previous, "value"))) {
    return null;
  }
  const original = previous ? previous.value : inherited === undefined ? target[name] : inherited;
  if (typeof original !== "function") {
    return null;
  }

  const wrapped = Cu.exportFunction(function (...args) {
    return apply(original, this, args);
  }, page);
  Object.defineProperty(target, name, {
    configurable: true, enumerable: previous ? previous.enumerable : true,
    writable: previous ? previous.writable : true, value: wrapped
  });
  return { name, target, previous, installed: Object.getOwnPropertyDescriptor(target, name) };
}

function installComputedStyle(page, window, document, rules) {
  const generation = currentScriptGeneration;
  const ProxyConstructor = page.Proxy;
  if (typeof ProxyConstructor !== "function" || Cu.isProxy(ProxyConstructor)) {
    return null;
  }
  const current = element => generation === currentScriptGeneration && !window.closed && window.document === document &&
    element.ownerDocument === document && document.documentElement && document.documentElement.contains(element);
  return wrapPageMethod(page, "getComputedStyle", (original, receiver, args) => {
    const result = Reflect.apply(original, receiver, args);
    if (generation !== currentScriptGeneration || (args[1] !== undefined && args[1] !== null && args[1] !== "")) {
      return result;
    }
    try {
      const element = Cu.unwaiveXrays(args[0]);
      if (!current(element)) return result;
      const matched = rules.filter(rule => element.matches(rule.selector));
      if (!matched.length) return result;
      const style = Cu.waiveXrays(result);
      const selected = key => {
        try {
          if (!COMPUTED_STYLE_VALUES.has(key) || !current(element)) return undefined;
          const descriptor = Reflect.getOwnPropertyDescriptor(style, key);
          if (descriptor && !descriptor.configurable) return undefined;
          let value;
          for (const rule of matched) {
            if (rule.values.has(key) && element.matches(rule.selector)) value = rule.values.get(key);
          }
          return value;
        } catch (_) { return undefined; }
      };
      const handler = Cu.waiveXrays(Cu.cloneInto({}, page));
      let proxy = null;
      Object.setPrototypeOf(handler, null);
      handler.get = Cu.exportFunction((target, key, receiver) => {
        if (Cu.waiveXrays(receiver) !== proxy) return Reflect.get(style, key, receiver);
        const own = selected(key);
        if (own !== undefined) return own;
        const value = Reflect.get(style, key, style);
        if (typeof value !== "function" || key === "constructor") return value;
        const descriptor = Reflect.getOwnPropertyDescriptor(style, key);
        if (descriptor && !descriptor.configurable) return value;
        return Cu.exportFunction(function (...methodArgs) {
          const ownReceiver = this && Cu.waiveXrays(this) === proxy;
          const real = Reflect.apply(value, ownReceiver ? style : this, methodArgs);
          return ownReceiver && key === "getPropertyValue" && typeof methodArgs[0] === "string" ?
            selected(methodArgs[0]) ?? real : real;
        }, page);
      }, page);
      handler.getOwnPropertyDescriptor = Cu.exportFunction((target, key) => {
        const descriptor = Reflect.getOwnPropertyDescriptor(style, key);
        const value = descriptor || Reflect.isExtensible(style) ? selected(key) : undefined;
        if (value !== undefined) return Cu.cloneInto({value, configurable: true,
          enumerable: descriptor ? descriptor.enumerable : true, writable: true}, page);
        return descriptor ? Object.assign(Cu.waiveXrays(Cu.cloneInto({}, page)), descriptor) : undefined;
      }, page);
      proxy = Cu.waiveXrays(new ProxyConstructor(style, handler));
      return proxy;
    } catch (_) {
      // An inaccessible element or computed style retains the original result.
      return result;
    }
  });
}

function selectorBinding(target, name) {
  for (let depth = 0; target && depth < MAX_SELECTOR_PROTOTYPES; depth++, target = Object.getPrototypeOf(target)) {
    const descriptor = Object.getOwnPropertyDescriptor(target, name);
    if (descriptor) return typeof descriptor.value === "function" ? descriptor.value : null;
  }
  return null;
}

function installSelectorArguments(page, window, document, rules, records) {
  const element = Cu.waiveXrays(document);
  const prototype = Cu.waiveXrays(window.Document.prototype);
  const generation = currentScriptGeneration;
  const digest = trustedDigest;
  const groups = new Map();
  for (const rule of rules) {
    const group = groups.get(rule.target) || [];
    group.push(rule);
    groups.set(rule.target, group);
  }

  // Capture document methods before changing their prototype's bindings.
  const bindings = Array.from(groups.values(), group => {
    const { target, method } = group[0];
    const owner = target.startsWith("Document.") ? prototype : element;
    const selectors = owner === element && method === "getElementById" ?
      rules.filter(rule => rule.method === method) : group;
    return { owner, method, selectors, original: selectorBinding(owner, method) };
  });
  for (const { owner, method, selectors, original } of bindings) {
    if (!original) continue;
    try {
      const record = wrapPageMethod(page, method, (native, receiver, args) => {
        if (typeof args[0] === "string" && args[0].length <= MAX_SELECTOR_INPUT &&
            receiver && typeof receiver === "object" && Cu.waiveXrays(receiver) === element &&
            generation === currentScriptGeneration && digest !== null && digest === trustedDigest &&
            digest === configuredTrustDigest()) {
          // A later wrapper receives the call before the binding it wrapped.
          for (let index = selectors.length - 1; index >= 0; index--) {
            const { condition, replacement } = selectors[index];
            const value = args[0];
            if (!condition || (condition.asciiLength ?
                value.length === condition.asciiLength && /^[A-Za-z]+$/.test(value) :
                patternMatches(condition, value))) {
              args[0] = replacement;
            }
          }
        }
        return Reflect.apply(native, receiver, args);
      }, owner, original);
      if (record) records.push(record);
    } catch (_) {
      // A locked method leaves that binding unchanged.
    }
  }
}

function removeSharedHTMLAd(text) {
  const prefix = '{"version":1,"type":"shared","html":"<template';
  const marker = "assistant-ads";
  const ending = '[{\\"adDataToken\\":\\"eyJ';
  if (!text.startsWith(prefix) || /[\r\n\u2028\u2029]/.test(text)) return text;
  const start = text.indexOf(marker, prefix.length + 1);
  if (start < 0 || !/^[ "<>=\\a-z-]+$/.test(text.slice(prefix.length, start))) return text;
  const end = text.lastIndexOf(ending);
  if (end <= start + marker.length || !/^[0-9A-Za-z]+$/.test(text.slice(end + ending.length))) return text;
  return "";
}

function removeSharedBodyAd(text) {
  const beginning = /^[0-9A-Za-z]+/.exec(text);
  const header = '==\\",\\"body\\"';
  const marker = "hideThisAd";
  const ending = '</template></span></template>"}\n';
  if (!beginning || !text.startsWith(header, beginning[0].length)) return text;
  const body = beginning[0].length + header.length;
  const start = text.indexOf(marker, body + 1);
  if (start < 0) return text;
  const end = text.indexOf(ending, start + marker.length + 1);
  if (end < 0 || /[\r\n\u2028\u2029]/.test(text.slice(body, end))) return text;
  return text.slice(end + ending.length);
}

function removeDecodedSpan(text, {prefix, suffix}) {
  let start = 0;
  const lineEnd = /[\n\r\u2028\u2029]/g;
  for (;;) {
    const separator = lineEnd.exec(text);
    const end = separator ? separator.index : text.length;
    const line = text.slice(start, end);
    const first = line.indexOf(prefix);
    if (first >= 0) {
      const last = line.indexOf(suffix, first + prefix.length + 1);
      if (last >= 0) return text.slice(0, start + first) + text.slice(start + last + suffix.length);
    }
    if (!separator) return text;
    start = end + 1;
  }
}

function installNativeTransforms(page, window, document, rules, records, mayUseTrusted) {
  const snapshot = verifiedDocumentSnapshot(document, window);
  const generation = currentScriptGeneration;
  if (!snapshot || !snapshot.argumentProxy || !sameStackDescriptor(page, "Proxy", snapshot.argumentProxy)) return;
  for (const [target, binding] of snapshot.argumentTargets) {
    const applicable = rules.filter(rule => rule.target === target);
    const {owner, method, previous, rootName, root, output} = binding;
    const sameRoot = () => !root || (sameStackDescriptor(page, rootName, root.slot) &&
      sameStackDescriptor(root.value, "prototype", root.prototype));
    if (!applicable.length || !sameRoot() || !sameStackDescriptor(owner, method, previous)) continue;
    const maximumLength = root ? MAX_STRING_ARGUMENT_UNITS : MAX_NUMERIC_ARGUMENT_UNITS;
    let installed = null;
    const owns = () => {
      const current = Object.getOwnPropertyDescriptor(owner, method);
      return current && installed && current.value === installed.value && current.writable === installed.writable &&
        current.configurable === installed.configurable && current.enumerable === installed.enumerable;
    };
    const active = () => generation === currentScriptGeneration && !window.closed && window.document === document &&
      sameRoot() && owns() && mayUseTrusted();
    function replaceArgument(args) {
      if (args.length === 0) return;
      const value = args[0];
      if (typeof value === "string" || (!root && (typeof value === "number" || value === null))) {
        const text = String(value);
        try {
          if (text.length <= maximumLength && applicable.some(rule => patternMatches(rule.condition, text)) && active()) {
            for (let index = applicable.length - 1; index >= 0; index--) {
              const rule = applicable[index];
              if (patternMatches(rule.condition, String(args[0]))) args[0] = rule.replacement;
            }
          }
        } catch (_) {
          args[0] = value;
        }
      }
    }
    const handler = Cu.waiveXrays(Cu.cloneInto({}, page));
    Object.setPrototypeOf(handler, null);
    handler.apply = output ?
      Cu.exportFunction((_target, receiver, args) => {
        const original = Reflect.apply(previous.value, receiver, args);
        if (typeof original !== "string" || original.length > MAX_OUTBOUND_TEXT_UNITS ||
            !applicable.some(rule => patternMatches(rule.condition, original))) return original;
        try {
          if (!active()) return original;
          let result = original;
          for (const rule of applicable) {
            if (rule.transform) {
              result = rule.transform(result);
              continue;
            }
            result = rule.span ? removeDecodedSpan(result, rule.span) :
              result.replace(rule.condition.regex || rule.condition.literal, rule.replacement);
          }
          return result;
        } catch (_) {
          return original;
        }
      }, page) :
      Cu.exportFunction((_target, receiver, args) => {
        replaceArgument(args);
        return Reflect.apply(previous.value, receiver, args);
      }, page);
    if (method === "Number") {
      handler.construct = Cu.exportFunction((_target, args, newTarget) => {
        replaceArgument(args);
        return Reflect.construct(previous.value, args, newTarget);
      }, page);
    }
    const wrapped = new snapshot.argumentProxy.value(previous.value, handler);
    Object.defineProperty(owner, method, {...previous, value: wrapped});
    installed = Object.getOwnPropertyDescriptor(owner, method);
    records.push({stop() {
      if (owns()) Object.defineProperty(owner, method, previous);
    }});
  }
}

function installLinkClickOverride(page, window, document, rules, mayUseTrusted) {
  try {
    const target = Cu.waiveXrays(window.HTMLElement.prototype);
    const descriptor = Object.getOwnPropertyDescriptor(target, "click");
    if (!descriptor || typeof descriptor.value !== "function" || Cu.isProxy(descriptor.value) ||
        !/^function click\(\)\s*\{\s*\[native code\]\s*\}$/.test(Function.prototype.toString.call(descriptor.value))) {
      return null;
    }
    const generation = currentScriptGeneration;
    return wrapPageMethod(page, "click", (original, receiver, args) => {
      if (generation === currentScriptGeneration && mayUseTrusted() && receiver && typeof receiver === "object") {
        try {
          const element = !Cu.isProxy(receiver) && Cu.unwaiveXrays(receiver);
          if (element && Cu.getClassName(element, true) === "HTMLAnchorElement" &&
              window.document === document && element.ownerDocument === document &&
              document.documentElement && document.documentElement.contains(element)) {
            const href = element.getAttribute("href");
            if (href && rules.some(rule => href.startsWith(rule.prefix))) return undefined;
          }
        } catch (_) {
          // A receiver outside the owned document keeps the browser's original call path.
        }
      }
      return Reflect.apply(original, receiver, args);
    }, target);
  } catch (_) {
    return null;
  }
}

function installMultiupNavigation(window, document) {
  const generation = currentScriptGeneration;
  const onClick = event => {
    if (generation !== currentScriptGeneration || window.document !== document || !event.isTrusted ||
        event.defaultPrevented || !event.cancelable || event.button !== 0 ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target;
    if (!target || Cu.getClassName(target, true) !== "HTMLButtonElement" || target.ownerDocument !== document ||
        !target.parentElement || Cu.getClassName(target.parentElement, true) !== "HTMLFormElement" ||
        !document.documentElement || !document.documentElement.contains(target)) return;
    const link = (target.getAttribute("link") || "").trim();
    if (!link) return;
    let url;
    try {
      const base = Services.io.newURI(document.baseURI, null, null);
      url = Services.io.newURI(link, null, base);
      if ((!url.schemeIs("https") && !url.schemeIs("http")) || url.userPass) return;
    } catch (_) {
      return;
    }
    // Use the document's native link activation for policy and referrer handling.
    const anchor = document.createElementNS("http://www.w3.org/1999/xhtml", "a");
    anchor.setAttribute("href", url.spec);
    anchor.setAttribute("target", "_self");
    event.preventDefault();
    event.stopPropagation();
    anchor.click();
  };
  document.addEventListener("click", onClick, true);
  return {stop() { document.removeEventListener("click", onClick, true); }};
}

function preventWindowOpen(page, rules, stillScoped = null) {
  const blockAll = rules.some(rule => !hasPattern(rule));
  return wrapPageMethod(page, "open", (original, receiver, args) => {
    if (stillScoped && !stillScoped()) return Reflect.apply(original, receiver, args);
    if (blockAll) {
      return null;
    }
    // Preserve native coercion of page objects on the original call path.
    if (args.length <= MAX_OPEN_ARGUMENTS && args.every(arg => arg === null || arg === undefined ||
        typeof arg === "boolean" || typeof arg === "number" ||
        (typeof arg === "string" && arg.length <= MAX_OPEN_ARGUMENT_LENGTH))) {
      const joined = args.join(" ");
      if (rules.some(rule => patternMatches(rule, joined) !== rule.negated)) {
        return null;
      }
    }
    return Reflect.apply(original, receiver, args);
  });
}

function filterTimer(page, method, prevention, adjustments) {
  const active = prevention.filter(rule => hasPattern(rule) || rule.min !== undefined);
  if (!active.length && !adjustments.length) {
    return null;
  }
  const needsSource = active.some(hasPattern) || adjustments.some(hasPattern);
  const noop = active.length ? Cu.exportFunction(() => undefined, page) : null;
  return wrapPageMethod(page, method, (original, receiver, args) => {
    const callback = args[0];
    let rawDelay = args[1];
    // Objects keep the browser's own coercion and may have observable conversion.
    if ((typeof callback === "function" || typeof callback === "string") &&
        (rawDelay === null || rawDelay === undefined || typeof rawDelay === "string" ||
         typeof rawDelay === "number" || typeof rawDelay === "boolean")) {
      let source = "";
      if (needsSource) {
        try {
          source = typeof callback === "string" ? callback : Function.prototype.toString.call(callback);
        } catch (error) {
          return Reflect.apply(original, receiver, args);
        }
      }
      if (adjustments.length && typeof rawDelay === "number" && Number.isFinite(rawDelay)) {
        // Apply later rules first, as with nested page wrappers, while retaining one owned descriptor.
        for (let index = adjustments.length - 1; index >= 0; index--) {
          const rule = adjustments[index];
          if ((rule.delay === ANY_TIMER_DELAY || rawDelay === rule.delay) &&
              (!hasPattern(rule) || (source.length <= MAX_CALLBACK_SOURCE_LENGTH && patternMatches(rule, source)))) {
            rawDelay *= rule.multiplier;
          }
        }
        args[1] = rawDelay;
      }
      const delay = Math.min(Math.max(Number(rawDelay) || 0, 0), Number.MAX_SAFE_INTEGER);
      if (active.some(rule =>
        (!hasPattern(rule) || (source.length <= MAX_CALLBACK_SOURCE_LENGTH && patternMatches(rule, source) !== rule.negated)) &&
        (rule.min === undefined || (delay >= rule.min && delay <= rule.max) !== rule.delayNegated))) {
        args[0] = noop;
      }
    }
    return Reflect.apply(original, receiver, args);
  });
}

function filterAnimationFrames(page, rules) {
  const generation = animationFrameGeneration;
  const noop = Cu.exportFunction(() => undefined, page);
  let record;
  record = wrapPageMethod(page, "requestAnimationFrame", (original, receiver, args) => {
    const callback = args[0];
    let suppress = false;
    try {
      const current = record && Object.getOwnPropertyDescriptor(record.target, record.name);
      const installed = record && record.installed;
      if (generation === animationFrameGeneration && current && installed &&
          current.configurable === installed.configurable && current.enumerable === installed.enumerable &&
          current.writable === installed.writable && current.value === installed.value &&
          current.get === installed.get && current.set === installed.set &&
          typeof callback === "function" && !Cu.isProxy(callback)) {
        // Never consult a page-defined callback.toString or coerce non-functions.
        const source = Function.prototype.toString.call(callback);
        suppress = source.length <= MAX_CALLBACK_SOURCE_LENGTH &&
          rules.some(rule => patternMatches(rule, source) !== rule.negated);
      }
    } catch (_) {
      // Unsupported source inspection keeps the original callback and its native error/scheduling path.
    }
    if (suppress) args[0] = noop;
    return Reflect.apply(original, receiver, args);
  });
  return record;
}

function ordinaryPrototypeIncludes(receiver, owner) {
  for (let prototype = Object.getPrototypeOf(receiver); prototype; prototype = Object.getPrototypeOf(prototype)) {
    if (Cu.isProxy(prototype)) return false;
    prototype = Cu.waiveXrays(prototype);
    if (Cu.isProxy(prototype)) return false;
    if (prototype === owner) return true;
  }
  return false;
}

function assignInheritedDataProperty(receiver, owner, name, value, assignOwner, ordinaryReceiver = false) {
  try {
    const callable = ordinaryReceiver && typeof receiver === "function";
    if (!receiver || (typeof receiver !== "object" && !callable) || Cu.isProxy(receiver)) return;
    receiver = Cu.waiveXrays(receiver);
    if (receiver === owner) {
      assignOwner(value);
    } else if (Cu.waiveXrays(Cu.getGlobalForObject(receiver)) === Cu.waiveXrays(Cu.getGlobalForObject(owner)) &&
               (ordinaryReceiver ? ordinaryPrototypeIncludes(receiver, owner) : stackPrototypeIncludes(receiver, owner))) {
      const slot = Object.getOwnPropertyDescriptor(receiver, name);
      if (slot ? slot.writable === true : Object.isExtensible(receiver)) {
        Object.defineProperty(receiver, name, slot ? {value} : {value, configurable: true, enumerable: true, writable: true});
      }
    }
  } catch (_) {
    // A foreign or detached receiver cannot establish its own listener slot here.
  }
}

function protectEventListenerRecord(page, record, protection) {
  const {target, name, previous, installed} = record;
  let accessor = null;
  const owns = () => Boolean(accessor && sameStackDescriptor(target, name, accessor));
  const get = Cu.exportFunction(() => protection.current() ? installed.value : previous.value, page);
  const set = Cu.exportFunction(function (next) {
    if (protection.current() || !owns()) return;
    assignInheritedDataProperty(this, target, name, next, value => {
      Object.defineProperty(target, name, {...previous, value});
    });
  }, page);
  Object.defineProperty(target, name, {configurable: installed.configurable, enumerable: installed.enumerable, get, set});
  accessor = stackDescriptor(target, name);
  protection.owns = owns;
  return {target, name, previous, installed: accessor, protection, listenerValue: installed.value,
    stop() {
      if (owns()) Object.defineProperty(target, name, previous);
    }};
}

function preventEventListeners(page, document, window, rules) {
  const generation = currentScriptGeneration;
  const name = "addEventListener";
  const eventTarget = page.EventTarget && page.EventTarget.prototype;
  let protection = null;
  if (rules.some(rule => rule.protect && (hasPattern(rule.eventType) || hasPattern(rule.handler)))) {
    const snapshot = verifiedDocumentSnapshot(document, window);
    const capture = snapshot && snapshot.currentStaticTargets.get(CURRENT_EVENT_TARGET);
    if (capture && capture.eventTarget.owner === eventTarget &&
        sameStackDescriptor(page, "EventTarget", capture.eventTarget.slot) &&
        sameStackDescriptor(capture.eventTarget.value, "prototype", capture.eventTarget.prototype) &&
        sameStackDescriptor(eventTarget, name, capture.method)) {
      protection = {owns: () => false, current() {
        try {
          return generation === currentScriptGeneration && !window.closed && window.document === document &&
            verifiedDocumentSnapshot(document, window) === snapshot && this.owns() &&
            sameStackDescriptor(page, "EventTarget", capture.eventTarget.slot) &&
            sameStackDescriptor(capture.eventTarget.value, "prototype", capture.eventTarget.prototype);
        } catch (_) {
          return false;
        }
      }};
    }
  }
  const active = rules.filter(rule => (!rule.protect || protection) && (hasPattern(rule.eventType) || hasPattern(rule.handler)));
  const nativeRemove = eventTarget && Object.getOwnPropertyDescriptor(eventTarget, "removeEventListener");
  if (!active.length || !nativeRemove || typeof nativeRemove.value !== "function") {
    return [];
  }
  const block = (original, receiver, args) => {
    if (generation !== currentScriptGeneration) return Reflect.apply(original, receiver, args);
    const [type, handler] = args;
    if (typeof type === "string" && typeof handler === "function") {
      const protectedActive = protection && protection.current();
      const matching = active.filter(({ eventType, protect }) => (!protect || protectedActive) &&
        (!hasPattern(eventType) ||
          ((!eventType.regex || type.length <= MAX_CALLBACK_SOURCE_LENGTH) && patternMatches(eventType, type, true))));
      let suppress = matching.some(rule => !hasPattern(rule.handler));
      try {
        if (!suppress && matching.length) {
          const source = Function.prototype.toString.call(handler);
          suppress = source.length <= MAX_CALLBACK_SOURCE_LENGTH && matching.some(rule => patternMatches(rule.handler, source));
        }
        if (suppress) {
          // A null removal checks the native receiver without examining page-defined prototypes.
          Reflect.apply(nativeRemove.value, receiver, [type, null]);
          return undefined;
        }
      } catch (error) {
        // Preserve the original registration and its native receiver error.
      }
    }
    return Reflect.apply(original, receiver, args);
  };

  const owners = [eventTarget, page.document, page];
  return owners.filter(owner => owner && Object.prototype.hasOwnProperty.call(owner, name))
    .map(owner => {
      const record = wrapPageMethod(page, name, block, owner);
      return record && protection && owner === eventTarget ? protectEventListenerRecord(page, record, protection) : record;
    }).filter(Boolean);
}

function fetchMethod(options, objectPrototype) {
  if (options === undefined || options === null) {
    return { method: undefined };
  }
  if (typeof options !== "object" || Cu.isProxy(options) || Cu.getClassName(options, true) !== "Object") {
    return null;
  }
  const init = Cu.waiveXrays(options);
  if (Cu.isProxy(init)) return null;
  const prototype = Object.getPrototypeOf(init);
  if (prototype !== null && prototype !== objectPrototype) {
    return null;
  }
  let method, mode;
  for (const key of FETCH_INIT_KEYS) {
    // Exotic options, including inherited RequestInit properties, keep native fetch behavior.
    if (prototype && Object.getOwnPropertyDescriptor(prototype, key)) {
      return null;
    }
    const descriptor = Object.getOwnPropertyDescriptor(init, key);
    if (!descriptor) {
      continue;
    }
    if ((key !== "method" && key !== "mode") || typeof descriptor.value !== "string") {
      return null;
    }
    if (key === "method") method = descriptor.value;
    else mode = descriptor.value;
  }
  return { method, mode };
}

function fetchMatches(rule, url, method, mode) {
  let matched = false;
  for (const [property, predicate] of rule.predicates) {
    const value = property === "url" ? url : property === "mode" ? mode : method;
    if (value === undefined) {
      if (property === "mode") return false;
      continue;
    }
    if ((predicate.regex && value.length > MAX_FETCH_URL_LENGTH) ||
        patternMatches(predicate, value, property === "mode") === predicate.negated) {
      return false;
    }
    matched = true;
  }
  return matched;
}

function preventFetch(page, window, rules, mayUseTrusted) {
  const { Request, Response, Promise, Object: PageObject } = page;
  if (typeof Request !== "function" || typeof Response !== "function" || !Promise || !PageObject) {
    return null;
  }
  const objectPrototype = Cu.waiveXrays(PageObject.prototype);
  const resolve = Promise.resolve;
  const schedule = rules.some(rule => rule.delay !== undefined) ? window.setTimeout.bind(window) : null;
  const generation = fetchGeneration;
  const headers = Cu.waiveXrays(Cu.cloneInto({ "content-length": "0" }, page));
  Object.setPrototypeOf(headers, null);
  const responseInit = Cu.waiveXrays(Cu.cloneInto({}, page));
  Object.setPrototypeOf(responseInit, null);
  responseInit.headers = headers;

  return wrapPageMethod(page, "fetch", (original, receiver, args) => {
    const [url, options] = args;
    if (generation === fetchGeneration && typeof url === "string" &&
        url.length <= MAX_FETCH_URL_LENGTH && args.length <= 2) {
      try {
        const ownCall = receiver === undefined || Cu.waiveXrays(receiver) === page;
        const details = ownCall ? fetchMethod(options, objectPrototype) : null;
        let selected = null, delayed = null, conflict = false, conflictingDelay = false;
        if (details) {
          for (const rule of rules) {
            if (rule.requiresTrust && !mayUseTrusted()) continue;
            if ((details.mode !== undefined && !rule.predicates.has("mode")) ||
                !fetchMatches(rule, url, details.method, details.mode)) continue;
            if (rule.delay !== undefined) {
              if (!delayed) delayed = rule;
              else if (delayed.delay !== rule.delay) conflictingDelay = true;
              continue;
            }
            // Previously supported empty substitutions retain precedence over explicit bodies.
            if (!rule.body) { selected = rule; conflict = false; break; }
            if (!selected) selected = rule;
            else if (!XHRScriptlets.sameResponseBody(selected.body, rule.body)) {
              conflict = true;
            }
          }
        }
        if (!selected && !conflictingDelay) selected = delayed;
        if (selected && !conflict) {
          // Validate the same literal method and mode before substituting the response.
          if (details.method === undefined && details.mode === undefined) {
            new Request(url);
          } else {
            const fields = {};
            if (details.method !== undefined) fields.method = details.method;
            if (details.mode !== undefined) fields.mode = details.mode;
            const requestInit = Cu.waiveXrays(Cu.cloneInto(fields, page));
            Object.setPrototypeOf(requestInit, null);
            new Request(url, requestInit);
          }
          if (generation !== fetchGeneration || (selected.requiresTrust && !mayUseTrusted())) {
            return Reflect.apply(original, receiver, args);
          }
          const text = selected.body ? XHRScriptlets.generateResponseText(selected.body) : "";
          let init = responseInit;
          if (selected.body) {
            // Per-response fields cannot change the shared default-empty initialization or another response.
            const fields = Cu.waiveXrays(Cu.cloneInto({"content-length": String(text.length)}, page));
            Object.setPrototypeOf(fields, null);
            init = Cu.waiveXrays(Cu.cloneInto({}, page));
            Object.setPrototypeOf(init, null);
            init.headers = fields;
          }
          const response = new Response(text, init);
          Object.defineProperties(Cu.waiveXrays(response), {
            url: { value: url },
            statusText: { value: "OK" },
          });
          if (selected.delay !== undefined) {
            // Finish an already classified call in its own window, without retaining or replaying request arguments.
            const executor = Cu.exportFunction(resolveResponse => {
              schedule(Cu.exportFunction(() => resolveResponse(response), page), selected.delay);
            }, page);
            return new Promise(executor);
          }
          return Reflect.apply(resolve, Promise, [response]);
        }
      } catch (error) {
        // Leave URL conversion errors and inaccessible objects to native fetch.
      }
    }
    return Reflect.apply(original, receiver, args);
  });
}

function jsonPathTarget(root, path) {
  let value = root;
  for (let index = 0; index < path.length; index++) {
    if (value === null || typeof value !== "object" || Cu.isProxy(value)) {
      return null;
    }
    const kind = Cu.getClassName(value, true);
    if (kind !== "Object" && kind !== "Array") {
      return null;
    }
    // Exported calls return Xray-wrapped page values. Inspect only guarded own data descriptors.
    const target = Cu.waiveXrays(value);
    const descriptor = Object.getOwnPropertyDescriptor(target, path[index]);
    if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value")) {
      return null;
    }
    if (index === path.length - 1) {
      return { target, name: path[index], descriptor };
    }
    value = descriptor.value;
  }
  return null;
}

function jsonPairedSlot(value, shape, name, work, enumerable = true) {
  if (work.remaining < 1) return false;
  --work.remaining;
  if (shape === null || typeof shape !== "object" || !Object.prototype.hasOwnProperty.call(shape, name) ||
      value === null || typeof value !== "object" || Cu.isProxy(value)) return null;
  const kind = Cu.getClassName(value, true);
  if (kind !== "Object" && kind !== "Array") return null;
  const target = Cu.waiveXrays(value);
  if (Cu.isProxy(target)) return null;
  const descriptor = Object.getOwnPropertyDescriptor(target, name);
  return descriptor && (!enumerable || descriptor.enumerable) &&
    Object.prototype.hasOwnProperty.call(descriptor, "value")
    ? { target, name, descriptor, shape: shape[name] } : null;
}

function jsonWildcardPruneTargets(root, shape, rule, work) {
  const targets = [], seen = new WeakMap();
  const visit = (path, prune) => {
    const pending = [{value: root, shape, index: 0}];
    let nodes = 0;
    while (pending.length) {
      if (work.remaining < 1 || ++nodes > MAX_JSON_DESCENDANT_NODES) return null;
      --work.remaining;
      const current = pending.pop();
      // Earlier paths and earlier sibling visits remove edges virtually until this whole rule can commit.
      const removed = current.owner && seen.get(current.owner);
      if (removed && removed.has(current.name)) continue;
      const name = path[current.index], final = current.index === path.length - 1;
      const wildcard = name === "*" && (!final || prune);
      let keys = [name];
      if (wildcard) {
        if (current.shape === null || typeof current.shape !== "object") continue;
        if (work.remaining < 1) return null;
        --work.remaining;
        // Only the private intrinsic shape owns enumeration, including final array-index deletion.
        keys = Object.keys(current.shape);
        if (keys.length > work.remaining) return null;
        work.remaining -= keys.length;
      }
      for (let offset = 0; offset < keys.length; ++offset) {
        // Reverse-push intermediate frames so the stack visits native Object.keys order.
        const key = keys[final ? offset : keys.length - 1 - offset];
        if (UNSAFE_JSON_NAMES.has(key)) continue;
        const found = jsonPairedSlot(current.value, current.shape, key, work, wildcard);
        if (found === false) return null;
        if (!found) continue;
        let names = seen.get(found.target);
        if (names && names.has(key)) continue;
        if (!final) {
          if (pending.length >= MAX_JSON_DESCENDANT_NODES) return null;
          pending.push({value: found.descriptor.value, shape: found.shape, index: current.index + 1,
            owner: found.target, name: key});
          continue;
        }
        // A final required '*' is an ordinary own key, not an enumeration instruction.
        if (!prune) return true;
        if (!found.descriptor.enumerable || !found.descriptor.configurable) continue;
        if (!names) { names = new Map(); seen.set(found.target, names); }
        if (targets.length >= MAX_JSON_DESCENDANT_TARGETS) return null;
        const target = {target: found.target, name: key, depth: current.index + 1};
        names.set(key, target);
        targets.push(target);
      }
    }
    return false;
  };
  for (const path of rule.requiredPaths) {
    const found = visit(path, false);
    if (found === null) return null;
    if (!found) return [];
  }
  for (const path of rule.prunePaths) {
    if (visit(path, true) === null) return null;
  }
  return targets.sort((left, right) => right.depth - left.depth);
}

function jsonPredicateTargets(root, shape, rule, work) {
  if (shape === null || typeof shape !== "object") return [];
  const array = Array.isArray(shape);
  let keys = null;
  if (array) {
    if (work.remaining < 1) return null;
    --work.remaining;
    // The intrinsic shadow alone owns enumeration; extra page-parser array entries are never inspected.
    keys = Object.keys(shape);
    if (keys.length > MAX_JSON_DESCENDANT_NODES || keys.length > work.remaining) return null;
    work.remaining -= keys.length;
  }
  const targets = [];
  for (let index = 0; index < (array ? keys.length : 1); ++index) {
    let value = root, node = shape;
    if (array) {
      const item = jsonPairedSlot(root, shape, keys[index], work);
      if (item === false) return null;
      if (!item) continue;
      value = item.descriptor.value;
      node = item.shape;
    }
    const condition = jsonPairedSlot(value, node, rule.predicate.name, work);
    if (condition === false) return null;
    if (!condition || condition.descriptor.value !== rule.predicate.value) continue;
    let found = null;
    for (const name of rule.path) {
      found = jsonPairedSlot(value, node, name, work);
      if (found === false) return null;
      if (!found) break;
      value = found.descriptor.value;
      node = found.shape;
    }
    if (found && found.descriptor.writable) {
      if (targets.length >= MAX_JSON_DESCENDANT_TARGETS) return null;
      targets.push(found);
    }
  }
  return targets;
}

function jsonDescendantTargets(root, shape, name, work) {
  if (shape === null || typeof shape !== "object") return [];
  const pending = [{ value: root, shape, depth: 0 }];
  const seen = new WeakSet();
  const targets = [];
  let nodes = 0;
  while (pending.length) {
    if (work.remaining < 1) return null;
    --work.remaining;
    const { value, shape: node, depth } = pending.pop();
    if (value === null || typeof value !== "object" || Cu.isProxy(value)) continue;
    const kind = Cu.getClassName(value, true);
    if (kind !== "Object" && kind !== "Array") continue;
    const target = Cu.waiveXrays(value);
    if (Cu.isProxy(target) || seen.has(target)) continue;
    seen.add(target);
    if (++nodes > MAX_JSON_DESCENDANT_NODES || depth > MAX_JSON_DESCENDANT_DEPTH || work.remaining < 1) {
      return null;
    }
    --work.remaining;
    // Enumerate only the private native-JSON shape: a page-supplied parser may return unrelated large objects.
    const keys = Object.keys(node);
    if (keys.length > work.remaining) return null;
    work.remaining -= keys.length;
    for (let index = keys.length - 1; index >= 0; --index) {
      const key = keys[index];
      if (UNSAFE_JSON_NAMES.has(key)) continue;
      if (work.remaining < 1) return null;
      --work.remaining;
      const descriptor = Object.getOwnPropertyDescriptor(target, key);
      if (!descriptor || !descriptor.enumerable || !Object.prototype.hasOwnProperty.call(descriptor, "value")) {
        continue;
      }
      if (key === name && descriptor.writable) {
        if (targets.length >= MAX_JSON_DESCENDANT_TARGETS) return null;
        targets.push({ target, name, descriptor });
      }
      const child = node[key];
      if (child !== null && typeof child === "object" &&
          descriptor.value !== null && typeof descriptor.value === "object") {
        if (pending.length >= MAX_JSON_DESCENDANT_NODES) return null;
        pending.push({ value: descriptor.value, shape: child, depth: depth + 1 });
      }
    }
  }
  return targets;
}

function jsonParseBinding(page) {
  if (!page || Cu.isProxy(page)) return null;
  const ownerSlot = Object.getOwnPropertyDescriptor(page, "JSON");
  if (!ownerSlot || !ownerSlot.value || Cu.isProxy(ownerSlot.value)) return null;
  const owner = Cu.waiveXrays(ownerSlot.value);
  if (Cu.isProxy(owner) || Cu.getClassName(owner, true) !== "JSON") return null;
  const parse = Object.getOwnPropertyDescriptor(owner, "parse");
  return parse && typeof parse.value === "function" && !Cu.isProxy(parse.value)
    ? {owner, parse: Cu.waiveXrays(parse.value)} : null;
}

function jsonInnerID(window) {
  return window.QueryInterface(Ci.nsIInterfaceRequestor).getInterface(Ci.nsIDOMWindowUtils).currentInnerWindowID;
}

const jsonParseGlobalObserver = {
  observe(subject) {
    if (!nativeJSONCaptureActive) return;
    try {
      const window = subject.QueryInterface(Ci.nsIDOMWindow);
      if (window.top !== window || !window.document) return;
      const document = Cu.waiveXrays(window.document);
      const inner = jsonInnerID(window), binding = jsonParseBinding(Cu.waiveXrays(window));
      if (inner > 0 && binding && !jsonParseSnapshots.has(document)) {
        jsonParseSnapshots.set(document, {inner, owner: binding.owner, parse: binding.parse});
      }
    } catch (_) {
      // A missing early capture leaves delete-only filters disabled for this document.
    }
  }
};

function planNativeJSONDescendantFilter(root, rule, work) {
  const targets = [], pending = [{value: root, depth: 0}];
  const keysFor = owner => {
    // Only an authenticated native parse of a bounded string reaches this enumeration.
    const keys = Object.keys(owner);
    if (keys.length >= work.remaining) throw new Error("JSON filter step limit");
    work.remaining -= keys.length + 1;
    return keys.filter(key => !UNSAFE_JSON_NAMES.has(key));
  };
  const record = (owner, key, child) => {
    const value = nativeJSONContainer(child);
    if (!value || nativeJSONSlot(value, rule.condition.name)?.value !== rule.condition.value) return;
    if (targets.length >= MAX_JSON_DESCENDANT_TARGETS) throw new Error("JSON filter target limit");
    targets.push({owner, key});
  };
  let nodes = 0;
  while (pending.length) {
    const current = pending.pop(), owner = nativeJSONContainer(current.value);
    if (!owner) continue;
    if (++nodes > MAX_JSON_DESCENDANT_NODES || current.depth > MAX_JSON_DESCENDANT_DEPTH || work.remaining < 1) {
      return null;
    }
    --work.remaining;
    let container = owner;
    for (const name of rule.selectionPath) {
      if (work.remaining < 1) return null;
      --work.remaining;
      container = nativeJSONContainer(nativeJSONSlot(container, name)?.value);
      if (!container) break;
    }
    if (container) {
      for (const key of keysFor(container)) {
        const child = nativeJSONSlot(container, key).value;
        const array = nativeJSONContainer(child);
        if (array && Array.isArray(array)) {
          for (const index of keysFor(array)) record(array, index, nativeJSONSlot(array, index).value);
        } else {
          record(container, key, child);
        }
      }
    }
    const keys = keysFor(owner);
    for (let index = keys.length - 1; index >= 0; --index) {
      const child = nativeJSONSlot(owner, keys[index]).value;
      if (child === null || typeof child !== "object") continue;
      if (pending.length >= MAX_JSON_DESCENDANT_NODES) return null;
      pending.push({value: child, depth: current.depth + 1});
    }
  }
  return planNativeJSONDeletions(targets, work);
}

function planNativeJSONDescendantDelete(root, rule, work) {
  // The authenticated no-reviver parse tree is private and unaliased until the wrapper returns.
  // Select every own target before descriptor/array preflight, including targets below a selected ancestor.
  let subtree = nativeJSONContainer(root);
  for (const name of rule.prefixPath) {
    if (!subtree) return [];
    if (work.remaining < 1) return null;
    --work.remaining;
    subtree = nativeJSONContainer(nativeJSONSlot(subtree, name)?.value);
  }
  if (!subtree) return [];
  const targets = [], pending = [{value: subtree, depth: rule.prefixPath.length}];
  const keysFor = owner => {
    const keys = Object.keys(owner);
    if (keys.length >= work.remaining) throw new Error("JSON deletion step limit");
    work.remaining -= keys.length + 1;
    return keys;
  };
  const record = (owner, key) => {
    if (work.remaining < 1) throw new Error("JSON deletion step limit");
    --work.remaining;
    const slot = nativeJSONSlot(owner, key);
    if (!slot || !slot.enumerable) return;
    if (targets.length >= MAX_JSON_DESCENDANT_TARGETS) throw new Error("JSON deletion target limit");
    targets.push({owner, key});
  };
  let nodes = 0;
  while (pending.length) {
    const current = pending.pop(), owner = nativeJSONContainer(current.value);
    if (++nodes > MAX_JSON_DESCENDANT_NODES || current.depth > MAX_JSON_DESCENDANT_DEPTH || work.remaining < 1) {
      return null;
    }
    --work.remaining;
    const selected = nativeJSONSlot(owner, rule.descendantName);
    if (selected && selected.enumerable) {
      if (rule.children) {
        const container = nativeJSONContainer(selected.value);
        if (container) {
          // Wildcards delete immediate own slots, including harmless special-name data slots, never prototypes.
          for (const key of keysFor(container)) record(container, key);
        }
      } else record(owner, rule.descendantName);
    }
    const keys = keysFor(owner);
    // Select root first, then descendants in native-key pre-order; the shared planner reverses their effects.
    for (let index = keys.length - 1; index >= 0; --index) {
      const key = keys[index];
      if (UNSAFE_JSON_NAMES.has(key)) continue;
      const child = nativeJSONSlot(owner, key).value;
      if (child === null || typeof child !== "object") continue;
      if (pending.length >= MAX_JSON_DESCENDANT_NODES) return null;
      pending.push({value: child, depth: current.depth + 1});
    }
  }
  return planNativeJSONDeletions(targets, work);
}

function nativeJSONContainer(value) {
  if (value === null || typeof value !== "object") return null;
  if (Cu.isProxy(value)) throw new Error("Proxy in native JSON result");
  const owner = Cu.waiveXrays(value);
  if (Cu.isProxy(owner)) throw new Error("Proxy in native JSON result");
  return owner;
}

function nativeJSONSlot(owner, name) {
  const slot = Object.getOwnPropertyDescriptor(owner, name);
  if (!slot) return null;
  if (!Object.prototype.hasOwnProperty.call(slot, "value")) throw new Error("Accessor in native JSON result");
  return slot;
}

function planNativeJSONDeletions(targets, work) {
  const arrays = new Map(), operations = [];
  for (let index = targets.length - 1; index >= 0; --index) {
    const {owner, key} = targets[index];
    const slot = nativeJSONSlot(owner, key);
    if (!slot || !slot.configurable) return null;
    if (!Array.isArray(owner)) {
      operations.push({owner, key});
      continue;
    }
    let removed = arrays.get(owner);
    if (!removed) {
      removed = new Set();
      arrays.set(owner, removed);
    }
    const offset = Number(key);
    if (!Number.isSafeInteger(offset) || offset < 0 || String(offset) !== key) return null;
    removed.add(offset);
  }
  for (const [owner, removed] of arrays) {
    const length = nativeJSONSlot(owner, "length"), first = Math.min(...removed);
    if (!length || !length.writable || !Object.isExtensible(owner) || first >= length.value ||
        length.value - first > work.remaining) return null;
    work.remaining -= length.value - first;
    let write = first;
    for (let read = first; read < length.value; ++read) {
      const slot = nativeJSONSlot(owner, String(read));
      if (slot && (!slot.configurable || !slot.writable || !slot.enumerable)) return null;
      if (removed.has(read)) {
        if (!slot) return null;
        continue;
      }
      operations.push({owner, key: String(write++), slot});
    }
    operations.push({owner, key: "length", slot: {value: write}});
  }
  return operations;
}

function nativeJSONShape(value, work, depth = 0) {
  const owner = nativeJSONContainer(value);
  if (!owner) return value;
  const keys = Object.keys(owner);
  if (depth > MAX_JSON_DESCENDANT_DEPTH || keys.length >= work.remaining) throw new Error("JSON shape limit");
  work.remaining -= keys.length + 1;
  const shape = Array.isArray(owner) ? [] : Object.create(null);
  for (const key of keys) {
    if (UNSAFE_JSON_NAMES.has(key)) continue;
    Object.defineProperty(shape, key, {enumerable: true, configurable: true, writable: true,
      value: nativeJSONShape(nativeJSONSlot(owner, key).value, work, depth + 1)});
  }
  return shape;
}

function renameJSONArgument(text, rules) {
  let remaining = MAX_JSON_ARGUMENT_RENAME_WORK;
  // The reference applies the outermost, most recently installed wrapper first.
  for (let index = rules.length - 1; index >= 0; --index) {
    const {from, to} = rules[index];
    remaining -= text.length;
    if (remaining < 0) break;
    const at = text.indexOf(from);
    if (at < 0 || text.length - from.length + to.length > MAX_JSON_PARSE_TEXT_LENGTH) continue;
    text = text.slice(0, at) + to + text.slice(at + from.length);
  }
  return text;
}

function pruneJSON(page, document, window, rules) {
  const owner = Object.getOwnPropertyDescriptor(page, "JSON");
  if (!owner || !Object.prototype.hasOwnProperty.call(owner, "value") || owner.value === null ||
      typeof owner.value !== "object" || Cu.isProxy(owner.value)) {
    return null;
  }
  const kind = Cu.getClassName(owner.value, true);
  if (kind !== "JSON" && kind !== "Object") {
    return null;
  }
  const target = Cu.waiveXrays(owner.value);
  const method = Object.getOwnPropertyDescriptor(target, "parse");
  if (!method || !Object.prototype.hasOwnProperty.call(method, "value") ||
      typeof method.value !== "function" || Cu.isProxy(method.value)) {
    return null;
  }
  const generation = jsonPruneGeneration;
  const digest = trustedDigest;
  const mayEdit = () => generation === jsonPruneGeneration && digest !== null && digest === trustedDigest &&
    digest === configuredTrustDigest();
  const captured = jsonParseSnapshots.get(Cu.waiveXrays(document));
  let installed;
  const capturedParseStillOwned = original => {
    if (!captured || !installed || captured.owner !== target || Cu.waiveXrays(original) !== captured.parse ||
        window.document !== document || jsonInnerID(window) !== captured.inner || generation !== jsonPruneGeneration) {
      return false;
    }
    const binding = jsonParseBinding(page);
    return binding && binding.owner === target && binding.parse === Cu.waiveXrays(installed.installed.value);
  };
  const argumentRenames = rules.filter(rule => rule.family === "jsonArgumentRename");
  const contentRules = rules.filter(rule => rule.family !== "jsonArgumentRename");
  installed = wrapPageMethod(page, "parse", (original, receiver, args) => {
    if (argumentRenames.length && typeof args[0] === "string" && args[0].length <= MAX_JSON_PARSE_TEXT_LENGTH) {
      try {
        if (mayEdit() && capturedParseStillOwned(original)) args[0] = renameJSONArgument(args[0], argumentRenames);
      } catch (_) {
        // Unknown ownership leaves the original argument untouched.
      }
    }
    // The original call owns argument conversion, receiver handling, reviver calls and exceptions.
    const result = Reflect.apply(original, receiver, args);
    if (!contentRules.length || generation !== jsonPruneGeneration || typeof args[0] !== "string" ||
        args[0].length > MAX_JSON_PARSE_TEXT_LENGTH || args.length > 2 || args[1] !== undefined ||
        result === null || typeof result !== "object") {
      return result;
    }
    try {
      const work = { remaining: MAX_JSON_DESCRIPTOR_STEPS };
      let shape, shapeReady = false, shapeFailed = false, shapeNeedsRefresh = false;
      for (const rule of contentRules) {
        // Reserve the entire rule before mutating, so the step budget cannot interrupt its deletions.
        if (rule.steps > work.remaining) {
          break;
        }
        work.remaining -= rule.steps;
        if (rule.family === "jsonDescendantFilter" || rule.family === "jsonDescendantDelete") {
          if (args[0].length > MAX_JSON_DESCENDANT_TEXT_LENGTH || !capturedParseStillOwned(original)) continue;
          let operations;
          try {
            operations = rule.family === "jsonDescendantDelete"
              ? planNativeJSONDescendantDelete(result, rule, work) : planNativeJSONDescendantFilter(result, rule, work);
          } catch (_) {
            continue;
          }
          if (operations && operations.length && capturedParseStillOwned(original)) {
            for (const {owner, key, slot} of operations) {
              if (slot) Object.defineProperty(owner, key, slot);
              else Reflect.deleteProperty(owner, key);
            }
            shapeNeedsRefresh = true;
            shapeReady = false;
          }
          continue;
        }
        if (rule.family === "jsonEdit" && !mayEdit()) continue;
        const needsShape = rule.wildcard || (rule.family === "jsonEdit" && (rule.descendant || rule.predicate));
        if (needsShape) {
          if (args[0].length > MAX_JSON_DESCENDANT_TEXT_LENGTH || work.remaining < 1) continue;
          if (!shapeReady) {
            shapeReady = true;
            try {
              // One extra bounded parse isolates enumeration from page-owned JSON.parse replacements.
              shape = shapeNeedsRefresh ? nativeJSONShape(result, work) : JSON_SHAPE_PARSE(args[0]);
              shapeFailed = false;
            } catch (_) {
              shapeFailed = true;
            }
          }
          if (shapeFailed) continue;
        }
        if (rule.family === "jsonEdit") {
          if (!mayEdit()) continue;
          if (rule.descendant || rule.predicate) {
            const targets = rule.predicate ? jsonPredicateTargets(result, shape, rule, work) :
              jsonDescendantTargets(result, shape, rule.path[0], work);
            if (targets && mayEdit()) {
              // Collect the complete result before writing; replace children before any matched parent slot.
              for (let index = targets.length - 1; index >= 0; --index) {
                const found = targets[index];
                Object.defineProperty(found.target, found.name, { value: rule.value });
              }
            }
            continue;
          }
          const found = jsonPathTarget(result, rule.path);
          if (found && found.descriptor.writable && found.descriptor.enumerable && mayEdit()) {
            // Updating a guarded own data slot preserves its flags and never creates missing keys.
            Object.defineProperty(found.target, found.name, { value: rule.value });
          }
          continue;
        }
        if (rule.wildcard) {
          const targets = jsonWildcardPruneTargets(result, shape, rule, work);
          if (targets && generation === jsonPruneGeneration) {
            for (const found of targets) Reflect.deleteProperty(found.target, found.name);
          }
          continue;
        }
        if (!rule.requiredPaths.every(path => jsonPathTarget(result, path))) {
          continue;
        }
        for (const path of rule.prunePaths) {
          const found = jsonPathTarget(result, path);
          if (found && found.descriptor.configurable) {
            Reflect.deleteProperty(found.target, found.name);
          }
        }
      }
    } catch (_) {
      // Rejected traversal adds no exception and never replaces the original result.
    }
    return result;
  }, target);
  return installed;
}

function stackInner(window) {
  const utils = window.QueryInterface(Ci.nsIInterfaceRequestor).getInterface(Ci.nsIDOMWindowUtils);
  const inner = utils.currentInnerWindowID;
  return typeof inner === "number" && Number.isSafeInteger(inner) && inner > 0 ? inner : null;
}

function stackReferent(reference) {
  const value = reference && reference.get();
  return value ? Cu.waiveXrays(value) : null;
}

function stackDescriptor(owner, name) {
  if (!owner || Cu.isProxy(owner)) {
    return null;
  }
  const descriptor = Object.getOwnPropertyDescriptor(owner, name);
  if (!descriptor) {
    return null;
  }
  for (const key of ["value", "get", "set"]) {
    const value = descriptor[key];
    if (value !== null && (typeof value === "object" || typeof value === "function")) {
      if (Cu.isProxy(value)) {
        return null;
      }
      descriptor[key] = Cu.waiveXrays(value);
    }
  }
  return descriptor;
}

function sameStackDescriptor(owner, name, captured) {
  const descriptor = stackDescriptor(owner, name);
  return Boolean(descriptor && ["value", "get", "set", "enumerable", "configurable", "writable"]
    .every(key => descriptor[key] === captured[key]));
}

function stackConstructor(page, name) {
  const slot = stackDescriptor(page, name);
  if (!slot || typeof slot.value !== "function") {
    return null;
  }
  const prototype = stackDescriptor(slot.value, "prototype");
  if (!prototype || !prototype.value || typeof prototype.value !== "object") {
    return null;
  }
  return { slot, prototype, value: slot.value, owner: prototype.value };
}

function stackHTMLInsertChain(captured) {
  const {html, element, node} = captured;
  return Object.getPrototypeOf(html.owner) === element.owner && Object.getPrototypeOf(element.owner) === node.owner;
}

function captureStackHTMLInsert(page) {
  try {
    // Capture the measured inherited binding before content, without changing its native declaring owner.
    if (typeof Cu.getGlobalForObject !== "function") return null;
    const html = stackConstructor(page, "HTMLElement"), element = stackConstructor(page, "Element");
    const node = stackConstructor(page, "Node");
    if (!html || !element || !node || [html, element, node].some(item => Cu.isProxy(item.owner))) return null;
    const captured = {html, element, node};
    if (!stackHTMLInsertChain(captured) || Object.getOwnPropertyDescriptor(html.owner, "insertBefore") ||
        Object.getOwnPropertyDescriptor(element.owner, "insertBefore") || !Object.isExtensible(html.owner)) return null;
    const method = stackDescriptor(node.owner, "insertBefore");
    const ownerDocument = stackDescriptor(node.owner, "ownerDocument"), nodeType = stackDescriptor(node.owner, "nodeType");
    const namespaceOwner = Object.getOwnPropertyDescriptor(element.owner, "namespaceURI") ? element.owner : node.owner;
    const namespace = stackDescriptor(namespaceOwner, "namespaceURI");
    if (!method || typeof method.value !== "function" || Cu.isProxy(method.value) || !method.configurable ||
        !method.enumerable || !method.writable || !ownerDocument || typeof ownerDocument.get !== "function" ||
        !nodeType || typeof nodeType.get !== "function" || !namespace || typeof namespace.get !== "function") return null;
    if ([ownerDocument.get, nodeType.get, namespace.get].some(getter => Cu.isProxy(getter))) return null;
    return Object.assign(captured, {method, ownerDocument, nodeType, namespaceOwner, namespace});
  } catch (_) { return null; }
}

function sameStackHTMLInsert(page, captured) {
  return stackHTMLInsertChain(captured) &&
    [["HTMLElement", captured.html], ["Element", captured.element], ["Node", captured.node]].every(([name, item]) =>
      sameStackDescriptor(page, name, item.slot) && sameStackDescriptor(item.value, "prototype", item.prototype)) &&
    !Object.getOwnPropertyDescriptor(captured.element.owner, "insertBefore") &&
    sameStackDescriptor(captured.node.owner, "insertBefore", captured.method) &&
    sameStackDescriptor(captured.node.owner, "ownerDocument", captured.ownerDocument) &&
    sameStackDescriptor(captured.node.owner, "nodeType", captured.nodeType) &&
    sameStackDescriptor(captured.namespaceOwner, "namespaceURI", captured.namespace);
}

function stackHTMLInsertReceiver(receiver, page, document, captured) {
  return Cu.waiveXrays(Cu.getGlobalForObject(receiver)) === Cu.waiveXrays(Cu.getGlobalForObject(page)) &&
    Cu.waiveXrays(Reflect.apply(captured.ownerDocument.get, receiver, [])) === Cu.waiveXrays(document) &&
    Reflect.apply(captured.nodeType.get, receiver, []) === 1 &&
    Reflect.apply(captured.namespace.get, receiver, []) === "http://www.w3.org/1999/xhtml";
}

function captureStackDocumentCreate(page, document) {
  const constructor = stackConstructor(page, "Document");
  if (!constructor || Cu.isProxy(constructor.owner)) return null;
  const chain = [];
  for (let owner = document; owner && chain.length < MAX_CHAIN_PROTOTYPES; owner = Object.getPrototypeOf(owner)) {
    if (Cu.isProxy(owner)) return null;
    chain.push(owner);
    if (owner === constructor.owner) {
      if (chain.length < 2 || !Object.isExtensible(document)) return null;
      const method = stackDescriptor(owner, "createElement");
      if (!method || typeof method.value !== "function" || !method.configurable || !method.writable) return null;
      return { constructor, chain, method };
    }
    if (Object.getOwnPropertyDescriptor(owner, "createElement")) return null;
  }
  return null;
}

function stackDocumentCreateChain(captured) {
  return captured.chain.every((owner, index) => index + 1 === captured.chain.length ||
    Object.getPrototypeOf(owner) === captured.chain[index + 1]);
}

function sameStackDocumentCreate(page, captured) {
  const { constructor, chain, method } = captured;
  return sameStackDescriptor(page, "Document", constructor.slot) &&
    sameStackDescriptor(constructor.value, "prototype", constructor.prototype) &&
    stackDocumentCreateChain(captured) &&
    chain.slice(1, -1).every(owner => !Object.getOwnPropertyDescriptor(owner, "createElement")) &&
    sameStackDescriptor(constructor.owner, "createElement", method);
}

function captureStackElementRemove(page) {
  const element = stackConstructor(page, "Element"), html = stackConstructor(page, "HTMLElement");
  const node = stackConstructor(page, "Node");
  if (!element || !html || !node || [element, html, node].some(entry => Cu.isProxy(entry.owner)) ||
      Object.getPrototypeOf(html.owner) !== element.owner || Object.getPrototypeOf(element.owner) !== node.owner ||
      Object.getOwnPropertyDescriptor(html.owner, "remove")) return null;
  const method = stackDescriptor(element.owner, "remove");
  if (!method || typeof method.value !== "function" || !method.configurable || !method.writable) return null;
  return { element, html, method };
}

function stackElementRemoveOwner(page, captured) {
  const { element } = captured;
  return sameStackDescriptor(page, "Element", element.slot) &&
    sameStackDescriptor(element.value, "prototype", element.prototype);
}

function stackHTMLElementRemoveReceiver(page, receiver, captured) {
  const { html, element } = captured;
  if (!sameStackDescriptor(page, "HTMLElement", html.slot) ||
      !sameStackDescriptor(html.value, "prototype", html.prototype) ||
      Object.getPrototypeOf(html.owner) !== element.owner) return false;
  return stackPrototypeIncludes(receiver, html.owner);
}

function stackPrototypeIncludes(receiver, prototype) {
  for (let owner = receiver, depth = 0; owner && depth < MAX_CHAIN_PROTOTYPES; depth++) {
    if (typeof owner !== "object" || Cu.isProxy(owner)) return false;
    // Content receivers passed to an exported getter can arrive with Xrays.
    owner = Cu.waiveXrays(owner);
    if (Cu.isProxy(owner)) return false;
    if (owner === prototype) return true;
    owner = Object.getPrototypeOf(owner);
  }
  return false;
}

function stackElementRemoveAssignment(receiver, page, captured) {
  return typeof Cu.getGlobalForObject === "function" &&
    Cu.waiveXrays(Cu.getGlobalForObject(receiver)) === Cu.waiveXrays(Cu.getGlobalForObject(page)) &&
    stackPrototypeIncludes(receiver, captured.element.owner);
}

const stackCreationObserver = {
  observe(subject) {
    try {
      const window = subject.QueryInterface(Ci.nsIDOMWindow);
      if (window.top !== window) {
        return;
      }
      const document = window.document;
      const key = document && Cu.waiveXrays(document);
      const inner = stackInner(window);
      if (!key || inner === null || stackSnapshots.has(key)) {
        return;
      }
      for (const reference of stackDocuments) {
        if (!stackReferent(reference)) {
          stackDocuments.delete(reference);
        }
      }
      for (const [id, reference] of stackInners) {
        if (!stackReferent(reference)) {
          stackInners.delete(id);
        }
      }
      if (stackDocuments.size >= MAX_DOCUMENTS || stackInners.has(inner)) {
        return;
      }
      const page = Cu.waiveXrays(window);
      const error = stackConstructor(page, "Error");
      const referenceError = stackConstructor(page, "ReferenceError");
      const getter = error && stackDescriptor(error.owner, "stack");
      if (!error || !referenceError || !getter || typeof getter.get !== "function" ||
          Cu.waiveXrays(Object.getPrototypeOf(referenceError.owner)) !== error.owner ||
          stackPrototypes.has(error.owner)) {
        return;
      }
      const reference = Cu.getWeakReference(key);
      const targets = new Map();
      for (const path of STACK_TARGETS) {
        if (path === STACK_EMPTY_PAGE_GLOBAL) {
          const slot = currentScriptProperty(page, path, false);
          if (slot && slot.descriptor === null) targets.set(path, {owner: page, name: path, descriptor: null});
          continue;
        }
        const dot = path.indexOf(".");
        const rootName = dot < 0 ? null : path.slice(0, dot);
        const rootSlot = rootName ? stackDescriptor(page, rootName) : null;
        if (rootName && (!rootSlot || !rootSlot.configurable || !rootSlot.writable || !rootSlot.value ||
            (typeof rootSlot.value !== "object" && typeof rootSlot.value !== "function"))) continue;
        const owner = rootSlot ? rootSlot.value : page;
        const name = dot < 0 ? path : path.slice(dot + 1);
        const descriptor = stackDescriptor(owner, name);
        if (descriptor && typeof descriptor.value === "function" && descriptor.configurable && descriptor.writable) {
          targets.set(path, { owner, name, descriptor, rootName, rootSlot });
        }
      }
      const htmlInsert = captureStackHTMLInsert(page);
      if (htmlInsert) targets.set(STACK_HTML_INSERT_TARGET, {owner: htmlInsert.html.owner, name: "insertBefore",
        descriptor: null, htmlInsert, inheritedValue: htmlInsert.method.value});
      const documentCreate = captureStackDocumentCreate(page, key);
      if (documentCreate) {
        targets.set(STACK_DOCUMENT_CREATE_TARGET, {owner: key, name: "createElement",
          descriptor: null, documentCreate, inheritedValue: documentCreate.method.value});
      }
      const elementRemove = captureStackElementRemove(page);
      if (elementRemove) {
        targets.set(STACK_ELEMENT_REMOVE_TARGET, {owner: elementRemove.element.owner, name: "remove",
          descriptor: elementRemove.method, elementRemove, rootName: "Element"});
      }
      const currentStaticTargets = new Map();
      for (const [path, root] of CURRENT_STATIC_TARGETS) {
        const captured = captureCurrentStaticTarget(page, root, path.slice(root.length + 1));
        if (captured) currentStaticTargets.set(path, captured);
      }
      const eventTarget = stackConstructor(page, "EventTarget");
      const addListener = eventTarget && stackDescriptor(eventTarget.owner, "addEventListener");
      if (addListener && addListener.configurable && addListener.writable &&
          pageNativeFunction(page, addListener.value, "addEventListener")) {
        currentStaticTargets.set(CURRENT_EVENT_TARGET, {eventTarget, method: addListener});
      }
      const onload = stackDescriptor(page, CURRENT_WINDOW_ONLOAD);
      if (onload && onload.configurable && pageNativeFunction(page, onload.get, "get onload") &&
          pageNativeFunction(page, onload.set, "set onload")) {
        currentStaticTargets.set(CURRENT_WINDOW_ONLOAD, onload);
      }
      const proxy = stackDescriptor(page, "Proxy");
      const argumentProxy = proxy && pageNativeFunction(page, proxy.value, "Proxy") ? proxy : null;
      const argumentTargets = new Map();
      for (const method of NUMERIC_ARGUMENT_METHODS) {
        const previous = stackDescriptor(page, method);
        if (previous && previous.configurable && previous.writable && pageNativeFunction(page, previous.value, method)) {
          argumentTargets.set(method, {owner: page, method, previous});
        }
      }
      const atob = stackDescriptor(page, "atob");
      if (atob && atob.configurable && atob.writable && pageNativeFunction(page, atob.value, "atob")) {
        argumentTargets.set("atob", {owner: page, method: "atob", previous: atob, output: true});
      }
      const decoder = stackConstructor(page, "TextDecoder");
      const decode = decoder && stackDescriptor(decoder.owner, "decode");
      if (decode && decode.configurable && decode.writable &&
          pageNativeFunction(page, decoder.value, "TextDecoder") && pageNativeFunction(page, decode.value, "decode")) {
        argumentTargets.set(TEXT_DECODER_TARGET, {owner: decoder.owner, method: "decode", previous: decode,
          rootName: "TextDecoder", root: decoder, output: true});
      }
      const stringRoot = stackConstructor(page, "String");
      if (stringRoot && pageNativeFunction(page, stringRoot.value, "String")) {
        for (const [target, method] of STRING_ARGUMENT_METHODS) {
          const previous = stackDescriptor(stringRoot.owner, method);
          if (previous && previous.configurable && previous.writable && pageNativeFunction(page, previous.value, method)) {
            argumentTargets.set(target, {owner: stringRoot.owner, method, previous, rootName: "String", root: stringRoot});
          }
        }
      }
      const prototypeRoot = stackConstructor(page, "Object");
      const prototypeNames = new Set();
      if (prototypeRoot && Object.getPrototypeOf(prototypeRoot.owner) === null &&
          pageNativeFunction(page, prototypeRoot.value, "Object")) {
        for (const name of PROTOTYPE_CONSTANTS.keys()) {
          if (!Object.getOwnPropertyDescriptor(prototypeRoot.owner, name)) prototypeNames.add(name);
        }
      }
      const snapshot = {error, referenceError, getter, targets, currentStaticTargets, argumentProxy, argumentTargets,
        prototypeRoot, prototypeNames, inner, document: reference};
      // Only this pre-content observer seeds provenance. Later observers can merely verify it.
      stackSnapshots.set(key, snapshot);
      stackPrototypes.set(error.owner, snapshot);
      stackInners.set(inner, reference);
      stackDocuments.add(reference);
    } catch (_) {
      // Missing early capabilities disable this family for the document, without a late capture.
    }
  },
};

function verifiedDocumentSnapshot(document, window) {
  const key = Cu.waiveXrays(document);
  const snapshot = stackSnapshots.get(key);
  if (!snapshot || stackReferent(snapshot.document) !== key || snapshot.inner !== stackInner(window) ||
      stackPrototypes.get(snapshot.error.owner) !== snapshot ||
      stackReferent(stackInners.get(snapshot.inner)) !== key) {
    return null;
  }
  return snapshot;
}

function verifiedStackSnapshot(page, document, window) {
  const snapshot = verifiedDocumentSnapshot(document, window);
  if (!snapshot) return null;
  for (const [name, captured] of [["Error", snapshot.error], ["ReferenceError", snapshot.referenceError]]) {
    if (!sameStackDescriptor(page, name, captured.slot) ||
        !sameStackDescriptor(captured.value, "prototype", captured.prototype)) {
      return null;
    }
  }
  if (!sameStackDescriptor(snapshot.error.owner, "stack", snapshot.getter) ||
      Cu.waiveXrays(Object.getPrototypeOf(snapshot.referenceError.owner)) !== snapshot.error.owner) {
    return null;
  }
  return snapshot;
}

function stackWithoutScriptFile(text, document) {
  if (typeof document.documentURI !== "string") return false;
  const pageURL = document.documentURI.replace(/#.*$/, "");
  let hasContentFrame = false;
  for (const line of text.split(/[\n\r]+/)) {
    const frame = /^([^@]*)@(\S+):\d+:\d+$/.exec(line.trim());
    if (!frame) {
      if (line.includes(".js")) return false;
      continue;
    }
    hasContentFrame = true;
    // Inline and injected frames are represented by names in the reference stack.
    const url = frame[2].replace(/#.*$/, "") === pageURL ? "inlineScript" :
      frame[2].startsWith("<anonymous>") ? "injectedScript" : frame[2];
    if (frame[1].includes(".js") || url.includes(".js")) return false;
  }
  return hasContentFrame;
}

function stackHTMLInsertFrames(text, document) {
  const pageURL = document.documentURI.replace(/#.*$/, "");
  const digits = value => {
    if (!value) return false;
    for (let index = 0; index < value.length; ++index) {
      const code = value.charCodeAt(index);
      if (code < 48 || code > 57) return false;
    }
    return true;
  };
  const frames = [];
  let frameLength = 0;
  for (const raw of text.split("\n")) {
    const line = raw.trim(), at = line.indexOf("@"), last = line.lastIndexOf(":");
    const column = line.lastIndexOf(":", last - 1);
    if (at < 0 || column <= at || !digits(line.slice(last + 1)) || !digits(line.slice(column + 1, last))) continue;
    const source = line.slice(at + 1, column);
    const url = source.replace(/#.*$/, "") === pageURL ? "inlineScript" :
      source.startsWith("<anonymous>") ? "injectedScript" : source;
    const frame = line.slice(0, at) + " " + url;
    frameLength += frame.length + (frames.length ? 1 : 0);
    if (frameLength > MAX_STACK_TEXT_LENGTH) return false;
    frames.push(frame);
  }
  // The reference joins frames with TAB, which the admitted pattern's dot can cross.
  const normalized = frames.join("\t");
  let gap = -1;
  for (let index = 0; index < normalized.length; ++index) {
    const code = normalized.charCodeAt(index);
    if (code === 10 || code === 13 || code === 0x2028 || code === 0x2029) {
      gap = -1;
      continue;
    }
    if (gap < 0 && code >= 65 && code <= 90 && normalized[index + 1] === " ") gap = index + 2;
    if (gap >= 0 && index > gap && normalized.startsWith("chunks/", index) &&
        digits(normalized.slice(index + 7, index + 11)) && normalized[index + 11] === ".") return true;
  }
  return false;
}

function installStackAborts(page, document, window, rules, currentRules, currentWork, records) {
  let snapshot;
  try {
    snapshot = verifiedStackSnapshot(page, document, window);
  } catch (_) { }
  if (!snapshot) {
    return;
  }
  const generation = stackGeneration;
  const work = { checks: MAX_STACK_CHECKS, patterns: MAX_STACK_PATTERN_WORK };
  const currentDecodeRules = currentRules.filter(rule => rule.target === "decodeURI");
  const matchesDecodeScript = currentDecodeRules.length ? currentScriptMatcher(document, currentDecodeRules, currentWork) :
    null;
  const currentCreateRules = currentRules.filter(rule => rule.target === STACK_DOCUMENT_CREATE_TARGET);
  const matchesCreateScript = currentCreateRules.length ? currentScriptMatcher(document, currentCreateRules, currentWork) :
    null;
  const generator = Cc["@mozilla.org/uuid-generator;1"].getService(Ci.nsIUUIDGenerator);
  const token = generator.generateUUID().toString();
  const grouped = new Map();
  for (const rule of rules) {
    // HTMLElement normally inherits the same native function. Install one owner and select by receiver.
    const name = rule.name === STACK_HTML_REMOVE_TARGET ? STACK_ELEMENT_REMOVE_TARGET : rule.name;
    if (!grouped.has(name)) {
      grouped.set(name, []);
    }
    grouped.get(name).push(rule);
  }
  let hasActiveTrap = false;
  for (const [name, group] of grouped) {
    try {
      const captured = snapshot.targets.get(name);
      if (!captured) continue;
      const owner = captured.owner;
      const property = captured.name;
      const inherited = captured.htmlInsert || captured.documentCreate;
      const sameRoot = () => captured.htmlInsert ? sameStackHTMLInsert(page, captured.htmlInsert) :
        captured.documentCreate ? sameStackDocumentCreate(page, captured.documentCreate) :
        captured.elementRemove ? stackElementRemoveOwner(page, captured.elementRemove) :
        !captured.rootName || sameStackDescriptor(page, captured.rootName, captured.rootSlot);
      const current = inherited ?
        (Object.getOwnPropertyDescriptor(owner, property) ? null : {descriptor: null}) :
        currentScriptProperty(owner, property, false);
      if (!sameRoot() || !current || current.inherited) continue;
      if (captured.descriptor) {
        if (!current.descriptor || typeof current.descriptor.value !== "function" ||
            Cu.isProxy(current.descriptor.value) || !sameStackDescriptor(owner, property, captured.descriptor)) continue;
      } else if (current.descriptor !== null) {
        continue;
      }
      const previous = current.descriptor;
      const enumerable = previous ? previous.enumerable : !captured.documentCreate;
      let value = previous ? previous.value : captured.inheritedValue;
      let assigned = false;
      let live = true;
      let installed = null;
      let get, set;
      const owns = () => installed !== null && sameStackDescriptor(owner, property, installed);
      function retireInherited() {
        live = false;
        if (!owns()) return;
        if (assigned) {
          Object.defineProperty(owner, property, {configurable: true, enumerable: true, writable: true, value});
        } else {
          Reflect.deleteProperty(owner, property);
        }
      }
      function inheritedValue() {
        try {
          // Never call a page accessor while retiring a stale shadow. The next read uses normal lookup.
          const candidates = [owner];
          if (captured.htmlInsert && stackHTMLInsertChain(captured.htmlInsert)) {
            candidates.push(captured.htmlInsert.element.owner, captured.htmlInsert.node.owner);
          } else if (captured.documentCreate && stackDocumentCreateChain(captured.documentCreate)) {
            candidates.push(...captured.documentCreate.chain.slice(1));
          }
          for (const candidate of candidates) {
            const descriptor = stackDescriptor(candidate, property);
            if (!descriptor) continue;
            if (!Object.prototype.hasOwnProperty.call(descriptor, "value")) break;
            const next = descriptor.value;
            if (next !== null && (typeof next === "object" || typeof next === "function") && Cu.isProxy(next)) break;
            return next;
          }
        } catch (_) {
          // Unknown ownership permits only the captured native value for this one retained access.
        }
        return captured.inheritedValue;
      }
      function currentInherited() {
        try {
          if (live && generation === stackGeneration && owns() && sameRoot()) {
            const verified = captured.documentCreate ? verifiedDocumentSnapshot(document, window) :
              verifiedStackSnapshot(page, document, window);
            if (verified === snapshot) return true;
          }
          retireInherited();
        } catch (_) {
          live = false;
        }
        return false;
      }
      const baseRemoveRules = captured.elementRemove ? group.filter(rule => rule.name === STACK_ELEMENT_REMOVE_TARGET) :
        group;
      function selectedRules(receiver) {
        if (!captured.elementRemove || baseRemoveRules.length === group.length) return group;
        try {
          return stackHTMLElementRemoveReceiver(page, receiver, captured.elementRemove) ? group : baseRemoveRules;
        } catch (_) {
          return baseRemoveRules;
        }
      }
      function matchesStack(selected) {
        if (work.checks === 0) return false;
        work.checks--;
        // The captured page-native getter renders content-principal frames only. Never throw this probe.
        const probe = new snapshot.error.value();
        const text = Reflect.apply(snapshot.getter.get, probe, []);
        if (typeof text !== "string" || text.length > MAX_STACK_TEXT_LENGTH) return false;
        const cost = Math.max(1, text.length) * selected.length;
        if (cost > work.patterns) return false;
        work.patterns -= cost;
        return selected.some(rule => rule.htmlInsertStack ? stackHTMLInsertFrames(text, document) :
          rule.withoutScriptFile ? stackWithoutScriptFile(text, document) :
          text.includes(rule.needle));
      }
      function validate(selected) {
        let failure = null;
        try {
          if (!selected.length || !live || generation !== stackGeneration || !owns() || !sameRoot()) {
            return;
          }
          const inline = (name === "decodeURI" && matchesDecodeScript && matchesDecodeScript()) ||
            (name === STACK_DOCUMENT_CREATE_TARGET && matchesCreateScript && matchesCreateScript());
          if (!inline && (verifiedStackSnapshot(page, document, window) !== snapshot || !matchesStack(selected))) return;
          // A separate page-native error never carries the probe object or a rendered privileged trace.
          failure = new snapshot.referenceError.value(token, "", 0);
          for (const [field, safe] of [["name", "ReferenceError"], ["message", token],
              ["stack", "ReferenceError: " + token], ["fileName", ""],
              ["lineNumber", 0], ["columnNumber", 0]]) {
            Object.defineProperty(failure, field, { configurable: false, enumerable: false,
              writable: false, value: safe });
          }
        } catch (_) {
          // Capability/sanitization failure must never export a privileged exception to the page.
          return;
        }
        throw failure;
      }
      get = Cu.exportFunction(function () {
        if (inherited && !currentInherited()) return inheritedValue();
        validate(selectedRules(this));
        return value;
      }, page);
      set = Cu.exportFunction(function (next) {
        if (!captured.rootName && previous) {
          validate(group);
          value = next;
          return;
        }
        let receiver, descriptor;
        const activeInherited = inherited ? currentInherited() : false;
        try {
          if (!this || (typeof this !== "object" && typeof this !== "function") || Cu.isProxy(this)) return;
          receiver = Cu.waiveXrays(this);
          if (Cu.isProxy(receiver)) return;
          if (receiver !== owner) {
            if (captured.htmlInsert ? !stackHTMLInsertReceiver(receiver, page, document, captured.htmlInsert) :
                captured.elementRemove ? !stackElementRemoveAssignment(receiver, page, captured.elementRemove) :
                !samePageChainObject(receiver, page)) return;
            descriptor = Object.getOwnPropertyDescriptor(receiver, property);
            if (descriptor ? !Object.prototype.hasOwnProperty.call(descriptor, "value") || !descriptor.writable :
                !Object.isExtensible(receiver)) return;
          } else if (inherited && !activeInherited) {
            descriptor = Object.getOwnPropertyDescriptor(receiver, property);
            if (descriptor ? !Object.prototype.hasOwnProperty.call(descriptor, "value") || !descriptor.writable :
                !Object.isExtensible(receiver)) return;
          }
        } catch (_) {
          return;
        }
        validate(selectedRules(receiver));
        if (receiver === owner && (!inherited || activeInherited)) {
          value = next;
          assigned = true;
          return;
        }
        try {
          // A writable own data field keeps its flags; a missing field receives ordinary assignment flags.
          Reflect.defineProperty(receiver, property, descriptor ? { value: next } :
            { configurable: true, enumerable: true, writable: true, value: next });
        } catch (_) {
          // Guarded receiver failure leaves the captured owner untouched.
        }
      }, page);
      Object.defineProperty(owner, property, { configurable: true, enumerable, get, set });
      records.push({ target: owner, name: property, stop() {
        live = false;
        if (!owns()) return;
        if (previous) {
          Object.defineProperty(owner, property, Object.assign({}, previous, { value }));
        } else if (assigned) {
          Object.defineProperty(owner, property, { configurable: true, enumerable: true, writable: true, value });
        } else {
          Reflect.deleteProperty(owner, property);
        }
      } });
      try {
        // Defining and reading this captured native data slot invokes no page callbacks. Authenticate access
        // with these actual page accessors, not the differently wrapped exportFunction return values.
        const descriptor = stackDescriptor(owner, property);
        if (!descriptor || typeof descriptor.get !== "function" || typeof descriptor.set !== "function" ||
            !descriptor.configurable || descriptor.enumerable !== enumerable ||
            Object.prototype.hasOwnProperty.call(descriptor, "value")) {
          live = false;
          continue;
        }
        installed = descriptor;
        if (!owns()) {
          installed = null;
          live = false;
          continue;
        }
        hasActiveTrap = true;
      } catch (_) {
        installed = null;
        live = false;
        // Uncertain identity permits neither aborting nor restoration of a possibly page-owned slot.
      }
    } catch (_) {
      // An unavailable global does not prevent independent property traps.
    }
  }
  if (hasActiveTrap) {
    const suppress = event => {
      if (event.isTrusted && typeof event.message === "string" && event.message.includes(token)) {
        event.preventDefault();
      }
    };
    window.addEventListener("error", suppress, true);
    records.push({ stop: () => window.removeEventListener("error", suppress, true) });
  }
}

function scriptAbortSignal(page, window) {
  const PageReferenceError = page.ReferenceError;
  if (typeof PageReferenceError !== "function") {
    return null;
  }
  const generator = Cc["@mozilla.org/uuid-generator;1"].getService(Ci.nsIUUIDGenerator);
  const token = generator.generateUUID().toString();
  return {
    throwError() { throw new PageReferenceError(token); },
    listen() {
      const suppress = event => {
        if (event.isTrusted && typeof event.message === "string" && event.message.includes(token)) {
          event.preventDefault();
        }
      };
      window.addEventListener("error", suppress, true);
      return { stop: () => window.removeEventListener("error", suppress, true) };
    },
  };
}

function installPropertyAborts(page, signal, rules, records) {
  const fail = Cu.exportFunction(() => signal.throwError(), page);
  const ignore = Cu.exportFunction(() => undefined, page);
  for (const { name, operation } of rules) {
    try {
      const previous = Object.getOwnPropertyDescriptor(page, name);
      if (previous ? !previous.configurable || !previous.writable : name in page) {
        continue;
      }
      const installed = {
        configurable: true,
        enumerable: previous ? previous.enumerable : false,
        get: operation === "read" ? fail : undefined,
        set: operation === "write" ? fail : ignore,
      };
      Object.defineProperty(page, name, installed);
      records.push({ name, previous, installed });
    } catch (error) {
      // An unavailable property does not prevent other supported traps.
    }
  }
}

function installNestedReadAborts(page, signal, rules, records, conflictingRoots) {
  const groups = new Map();
  for (const rule of rules) {
    if (!rule.root || conflictingRoots.has(rule.root)) continue;
    if (!groups.has(rule.root)) groups.set(rule.root, []);
    groups.get(rule.root).push({ ...rule, signal });
  }
  for (const [name, group] of groups) {
    try {
      const previous = Object.getOwnPropertyDescriptor(page, name);
      if (previous && Object.prototype.hasOwnProperty.call(previous, "value") &&
          previous.value !== null && typeof previous.value === "object" &&
          !samePageChainObject(previous.value, page)) continue;
      const budget = { assignments: 0, leaves: new Set(), active: true };
      const slot = installConstantChain(page, name, group, page, budget);
      if (slot) {
        slot.stop = budget.retire = () => {
          budget.active = false;
          clearChainLeaves(slot);
          restoreChainProperty(slot);
        };
        records.push(slot);
      }
    } catch (_) {
      // Rejected realm, accessor and exotic slots do not prevent independent read traps.
    }
  }
}

function captureConsoleClear(subject) {
  if (!nativeConsoleAbortActive) return;
  try {
    const window = subject.QueryInterface(Ci.nsIDOMWindow);
    const document = Cu.waiveXrays(window.document);
    const target = Cu.waiveXrays(window.console);
    if (!document || !target || Cu.isProxy(target) || consoleClearSnapshots.has(document)) return;
    const descriptor = Object.getOwnPropertyDescriptor(target, "clear");
    if (!descriptor || !descriptor.configurable || typeof descriptor.value !== "function" ||
        Cu.isProxy(descriptor.value) || !/^function clear\(\)\s*\{\s*\[native code\]\s*\}$/.test(
          Function.prototype.toString.call(descriptor.value))) return;
    consoleClearSnapshots.set(document, {target, descriptor});
  } catch (_) {
    // An unavailable native method leaves this document's console alone.
  }
}

function installConsoleClearAbort(page, window, document, signal, records) {
  try {
    const captured = consoleClearSnapshots.get(Cu.waiveXrays(document));
    if (!captured) return;
    const target = Cu.waiveXrays(window.console);
    if (target !== captured.target) return;
    const name = "clear";
    const previous = Object.getOwnPropertyDescriptor(target, name);
    const original = captured.descriptor;
    if (!previous || !previous.configurable || previous.value !== original.value ||
        previous.writable !== original.writable || previous.enumerable !== original.enumerable) return;
    const generation = currentScriptGeneration;
    let installed = null;
    const get = Cu.exportFunction(() => {
      if (generation === currentScriptGeneration && installed) {
        const current = Object.getOwnPropertyDescriptor(target, name);
        if (current && current.get === installed.get && current.set === installed.set && current.configurable &&
            current.enumerable === installed.enumerable) signal.throwError();
      }
      return previous.value;
    }, page);
    const set = Cu.exportFunction(() => undefined, page);
    Object.defineProperty(target, name, {configurable: true, enumerable: previous.enumerable, get, set});
    installed = Object.getOwnPropertyDescriptor(target, name);
    records.push({target, name, previous, installed});
  } catch (_) {
    // Only a configurable native console method is eligible for this trap.
  }
}

function currentScriptText(script, work) {
  if (script.hasAttribute("src")) {
    return null;
  }
  const parts = [];
  let length = 0;
  let children = 0;
  for (let child = script.firstChild; child; child = child.nextSibling) {
    if (++children > MAX_CURRENT_SCRIPT_CHILDREN) {
      return null;
    }
    if (child.nodeType === 3 || child.nodeType === 4) {
      const size = child.length;
      if (size > MAX_CALLBACK_SOURCE_LENGTH - length || size > work.text) {
        return null;
      }
      length += size;
      work.text -= size;
      parts.push(child.data);
    }
  }
  return parts.join("");
}

function currentScriptProperty(target, name, allowInherited) {
  let owner = target;
  for (let depth = 0; owner !== null && depth < MAX_CHAIN_PROTOTYPES; depth++) {
    if (Cu.isProxy(owner)) {
      return null;
    }
    const descriptor = Object.getOwnPropertyDescriptor(owner, name);
    if (descriptor) {
      if (!descriptor.writable || (depth === 0 ? !descriptor.configurable : !allowInherited)) {
        return null;
      }
      return { descriptor, inherited: depth !== 0 };
    }
    owner = Object.getPrototypeOf(owner);
  }
  return owner === null && !allowInherited ? { descriptor: null, inherited: false } : null;
}

function currentScriptMatcher(document, group, work) {
  const generation = currentScriptGeneration;
  const anyScript = group.some(rule => rule.anyScript);
  const scans = group.reduce((total, rule) => total +
    (rule.ordered ? rule.literals.length + rule.ordered.length + 1 : 1), 0);
  return () => {
    if (generation !== currentScriptGeneration || work.checks === 0 || (!anyScript && work.text === 0)) return false;
    work.checks--;
    let text;
    try {
      const script = document.currentScript;
      if (!script || script.ownerDocument !== document || script.namespaceURI !== "http://www.w3.org/1999/xhtml" ||
          script.localName !== "script") return false;
      if (anyScript) return true;
      text = currentScriptText(script, work);
    } catch (_) {
      return false;
    }
    if (text === null) return false;
    const cost = Math.max(1, text.length) * scans;
    if (cost > work.patterns) return false;
    work.patterns -= cost;
    return group.some(rule => matchesCurrentScript(rule, text));
  };
}

function pageNativeFunction(page, value, name) {
  if (typeof value !== "function" || Cu.isProxy(value) || Cu.waiveXrays(Cu.getGlobalForObject(value)) !== page) {
    return false;
  }
  const source = /^function ((?:(?:get|set) )?[A-Za-z]+)\(\)\s*\{\s*\[native code\]\s*\}$/
    .exec(Function.prototype.toString.call(value));
  return source !== null && source[1] === name;
}

function captureCurrentStaticTarget(page, root, name) {
  try {
    const owner = stackDescriptor(page, root);
    if (!owner || !pageNativeFunction(page, owner.value, root)) return null;
    const method = stackDescriptor(owner.value, name);
    return method && pageNativeFunction(page, method.value, name) ? {owner, method} : null;
  } catch (_) {
    return null;
  }
}

function verifyCurrentStaticTarget(page, root, name, captured) {
  if (!captured || !sameStackDescriptor(page, root, captured.owner) ||
      !sameStackDescriptor(captured.owner.value, name, captured.method)) return null;
  return captured.owner.value;
}

function installCurrentEventTargetAbort(page, document, window, signal, group, work, records) {
  const snapshot = verifiedDocumentSnapshot(document, window);
  const captured = snapshot && snapshot.currentStaticTargets.get(CURRENT_EVENT_TARGET);
  if (!captured) return;
  const {eventTarget, method} = captured;
  const {owner} = eventTarget;
  const name = "addEventListener";
  const sameOwner = () => sameStackDescriptor(page, "EventTarget", eventTarget.slot) &&
    sameStackDescriptor(eventTarget.value, "prototype", eventTarget.prototype);
  if (!sameOwner()) return;

  const wrapperIndex = records.findIndex(record => record.target === owner && record.name === name);
  const wrapper = records[wrapperIndex];
  const current = stackDescriptor(owner, name);
  const dataFields = ["value", "configurable", "enumerable", "writable"];
  const sameData = (left, right) => left && right && dataFields.every(field =>
    left[field] === (field === "value" ? Cu.waiveXrays(right.value) : right[field]));
  // Accept an existing listener filter only when both its installed slot and its saved native method match.
  const protection = wrapper && wrapper.protection;
  const wrapperOwned = wrapper && sameData(method, wrapper.previous) && (protection ?
    sameStackDescriptor(owner, name, wrapper.installed) : sameData(current, wrapper.installed));
  if (wrapper ? !wrapperOwned : !sameStackDescriptor(owner, name, method)) return;

  let value = protection ? wrapper.listenerValue : current.value;
  let assigned = false;
  let installed = null;
  const generation = currentScriptGeneration;
  const matches = currentScriptMatcher(document, group, work);
  const owns = () => installed && sameStackDescriptor(owner, name, installed);
  function validate() {
    if ((protection ? protection.current() : owns() && sameOwner()) && matches()) signal.throwError();
  }
  const get = Cu.exportFunction(() => {
    validate();
    const retired = protection ? !protection.current() : generation !== currentScriptGeneration;
    return wrapperIndex !== -1 && !assigned && retired ? method.value : value;
  }, page);
  const set = Cu.exportFunction(function (next) {
    if (!owns()) return;
    validate();
    if (protection && protection.current()) return;
    assignInheritedDataProperty(this, owner, name, next, valueAfterWrite => {
      if (protection) Object.defineProperty(owner, name, {...method, value: valueAfterWrite});
      value = valueAfterWrite;
      assigned = true;
    });
  }, page);
  Object.defineProperty(owner, name, {configurable: method.configurable, enumerable: method.enumerable, get, set});
  installed = stackDescriptor(owner, name);
  if (protection) protection.owns = owns;
  if (wrapperIndex !== -1) records.splice(wrapperIndex, 1);
  records.push({target: owner, name, stop() {
    if (!assigned && wrapperIndex !== -1) value = method.value;
    if (owns()) Object.defineProperty(owner, name, Object.assign({}, method, {value: assigned ? value : method.value}));
  }});
}

function installCurrentWindowOnloadAbort(page, document, window, signal, group, work, records) {
  const name = CURRENT_WINDOW_ONLOAD;
  const snapshot = verifiedDocumentSnapshot(document, window);
  const previous = snapshot && snapshot.currentStaticTargets.get(name);
  if (!previous || !sameStackDescriptor(page, name, previous) ||
      records.some(record => record.target === page && record.name === name)) return;
  const matches = currentScriptMatcher(document, group, work);
  let installed = null;
  const owns = () => installed && sameStackDescriptor(page, name, installed);
  const validate = receiver => {
    if (receiver && typeof receiver === "object" && Cu.waiveXrays(receiver) === page &&
        !window.closed && window.document === document &&
        owns() && matches()) signal.throwError();
  };
  const get = Cu.exportFunction(function () {
    validate(this);
    return Reflect.apply(previous.get, this, []);
  }, page);
  const set = Cu.exportFunction(function (value) {
    validate(this);
    return Reflect.apply(previous.set, this, [value]);
  }, page);
  Object.defineProperty(page, name, {configurable: previous.configurable, enumerable: previous.enumerable, get, set});
  installed = stackDescriptor(page, name);
  records.push({target: page, name, stop() {
    if (owns()) Object.defineProperty(page, name, previous);
  }});
}

function installPrototypeConstants(page, document, window, rules, records) {
  const snapshot = verifiedDocumentSnapshot(document, window);
  const root = snapshot && snapshot.prototypeRoot;
  if (!root || !snapshot.prototypeNames.size) return;
  const {owner} = root;
  const generation = currentScriptGeneration;
  const sameRoot = () => sameStackDescriptor(page, "Object", root.slot) &&
    sameStackDescriptor(root.value, "prototype", root.prototype) && Object.getPrototypeOf(owner) === null;
  if (!sameRoot()) return;
  for (const {name, value} of rules) {
    if (!snapshot.prototypeNames.has(name) || Object.getOwnPropertyDescriptor(owner, name)) continue;
    let installed = null;
    let released = false;
    let current = value;
    const owns = () => installed && sameStackDescriptor(owner, name, installed);
    const get = Cu.exportFunction(() => current, page);
    const set = Cu.exportFunction(function (next) {
      if (!owns()) return;
      if (generation === currentScriptGeneration && !window.closed && window.document === document && sameRoot()) {
        if (value === undefined || (!released && (next == null || typeof next === "boolean"))) return;
        try {
          if (!this || (typeof this !== "object" && typeof this !== "function") || Cu.isProxy(this)) return;
          const receiver = Cu.waiveXrays(this);
          if (receiver !== owner && (Cu.waiveXrays(Cu.getGlobalForObject(receiver)) !== page ||
              !ordinaryPrototypeIncludes(receiver, owner) || Object.getOwnPropertyDescriptor(receiver, name))) return;
          // The reference setter shares an incompatible write across all inheriting objects.
          released = true;
          current = next;
        } catch (_) {
          // A borrowed setter must leave the shared value alone for a foreign receiver.
        }
        return;
      }
      assignInheritedDataProperty(this, owner, name, next, value => {
        Object.defineProperty(owner, name, {configurable: true, enumerable: true, writable: true, value});
      }, true);
    }, page);
    Object.defineProperty(owner, name, {configurable: true, enumerable: false, get, set});
    installed = stackDescriptor(owner, name);
    records.push({target: owner, name, stop() {
      if (!owns()) return;
      if (released) {
        Object.defineProperty(owner, name, {configurable: true, enumerable: false, writable: true, value: current});
      } else {
        Reflect.deleteProperty(owner, name);
      }
    }});
  }
}

function installCurrentScriptAborts(page, document, window, signal, rules, work, records) {
  const grouped = new Map();
  for (const rule of rules) {
    if (grouped.has(rule.target)) {
      grouped.get(rule.target).push(rule);
    } else {
      grouped.set(rule.target, [rule]);
    }
  }
  for (const group of grouped.values()) {
    const {name, documentProperty, eventPrototype, windowOnload, root, target: path} = group[0];
    try {
      if (eventPrototype) {
        installCurrentEventTargetAbort(page, document, window, signal, group, work, records);
        continue;
      }
      if (windowOnload) {
        installCurrentWindowOnloadAbort(page, document, window, signal, group, work, records);
        continue;
      }
      const snapshot = root ? verifiedDocumentSnapshot(document, window) : null;
      const captured = snapshot && snapshot.currentStaticTargets.get(path);
      const target = root ? verifyCurrentStaticTarget(page, root, name, captured) :
        documentProperty ? Cu.waiveXrays(document) : page;
      if (!target || records.some(record => (record.target || page) === target && record.name === name)) continue;
      const current = currentScriptProperty(target, name, documentProperty);
      if (!current) {
        continue;
      }
      const { descriptor, inherited } = current;
      let value = descriptor ? descriptor.value : undefined;
      let assigned = false;
      let installed = null;
      const matches = currentScriptMatcher(document, group, work);
      function validate() {
        if (root) {
          const owner = Object.getOwnPropertyDescriptor(page, root);
          const slot = Object.getOwnPropertyDescriptor(target, name);
          if (!owner || owner.value !== target || !slot || !installed || slot.get !== installed.get ||
              slot.set !== installed.set || !slot.configurable || slot.enumerable !== installed.enumerable) return;
        }
        if (matches()) signal.throwError();
      }
      const get = Cu.exportFunction(() => {
        validate();
        return value;
      }, page);
      const set = Cu.exportFunction(next => {
        validate();
        value = next;
        assigned = true;
      }, page);
      const enumerable = inherited ? false : !!(descriptor && descriptor.enumerable);
      Object.defineProperty(target, name, { configurable: true, enumerable, get, set });
      installed = root ? Object.getOwnPropertyDescriptor(target, name) : {get, set};
      records.push({ target, name, stop() {
        const owned = Object.getOwnPropertyDescriptor(target, name);
        if (!owned || !installed || !owned.configurable || owned.enumerable !== enumerable ||
            owned.get !== installed.get || owned.set !== installed.set) {
          return;
        }
        if (descriptor && !inherited) {
          Object.defineProperty(target, name, Object.assign({}, descriptor, { value }));
        } else if (assigned) {
          Object.defineProperty(target, name, { configurable: true, enumerable: true, writable: true, value });
        } else {
          Reflect.deleteProperty(target, name);
        }
      } });
    } catch (_) {
      // An unavailable property must not affect other configured targets.
    }
  }
}

function nativeCookieBinding(document) {
  let owner = Object.getPrototypeOf(Cu.unwaiveXrays(document));
  for (let depth = 0; owner && depth < MAX_CHAIN_PROTOTYPES; depth++) {
    if (Cu.isProxy(owner)) return null;
    const descriptor = Object.getOwnPropertyDescriptor(owner, "cookie");
    if (descriptor) {
      if (typeof descriptor.get !== "function" || typeof descriptor.set !== "function" ||
          Cu.isProxy(descriptor.get) || Cu.isProxy(descriptor.set)) return null;
      return descriptor;
    }
    owner = Object.getPrototypeOf(owner);
  }
  return null;
}

function cookieValue(document, binding, name) {
  const text = Reflect.apply(binding.get, Cu.unwaiveXrays(document), []);
  if (typeof text !== "string" || text.length > MAX_COOKIE_TEXT_UNITS) return null;
  const entries = text.split(";", MAX_COOKIE_ENTRIES + 1);
  if (entries.length > MAX_COOKIE_ENTRIES) return null;
  let value;
  let found = false;
  for (const entry of entries) {
    const equal = entry.indexOf("=");
    if (equal < 1 || entry.slice(0, equal).trim() !== name) continue;
    if (found) return null;
    found = true;
    value = entry.slice(equal + 1);
  }
  return { value };
}

function reserveCookieReload(document, window, name) {
  if (window.top !== window) return false;
  const outer = window.QueryInterface(Ci.nsIInterfaceRequestor).getInterface(Ci.nsIDOMWindowUtils).outerWindowID;
  const uri = document.nodePrincipal.URI;
  if (!Number.isSafeInteger(outer) || outer <= 0 || !uri || uri.asciiHost.length > 253 ||
      (uri.scheme !== "http" && uri.scheme !== "https")) return false;
  const port = uri.port < 0 ? (uri.scheme === "https" ? 443 : 80) : uri.port;
  const key = uri.scheme + "://" + uri.asciiHost.toLowerCase() + ":" + port + " " + name + " /";
  let keys = cookieReloads.get(outer);
  if ((keys && (keys.has(key) || keys.size >= MAX_COOKIE_RELOAD_KEYS_PER_TAB)) ||
      (!keys && cookieReloads.size >= MAX_COOKIE_RELOAD_TABS) ||
      cookieReloadKeys >= MAX_COOKIE_RELOAD_KEYS) return false;
  if (!keys) { keys = new Set(); cookieReloads.set(outer, keys); }
  keys.add(key);
  cookieReloadKeys++;
  return true;
}

function setCookies(document, window, rules, records, mayUseTrusted) {
  const binding = nativeCookieBinding(document);
  if (!binding) return;
  const generation = cookieGeneration;
  const inner = handlerInner(window);
  if (!inner) return;
  const current = () => generation === cookieGeneration && owned.get(document) === records &&
    handlerInner(window) === inner && Cu.waiveXrays(window.document) === Cu.waiveXrays(document);
  const permitted = rule => !rule.requiresTrust || (mayUseTrusted() && document.nodePrincipal.URI.scheme === "https");
  let writes = 0;
  for (const rule of rules) {
    try {
      if (!current() || writes >= MAX_COOKIE_SET_WRITES) return;
      if (!permitted(rule)) continue;
      const before = cookieValue(document, binding, rule.name);
      if (!before || !current() || !permitted(rule)) continue;
      if (rule.reload && before.value === rule.value) continue;
      writes++;
      const attributes = rule.requiresTrust ? "; Path=/; Secure" : "; Path=/";
      Reflect.apply(binding.set, Cu.unwaiveXrays(document), [rule.name + "=" + rule.value + attributes]);
      if (!current()) return;
      const after = cookieValue(document, binding, rule.name);
      if (rule.reload && after && after.value === rule.value && before.value !== rule.value && current() && permitted(rule) &&
          reserveCookieReload(document, window, rule.name)) {
        // Reserve before calling native reload; neither a failed reload nor a server reset refunds this key.
        try { Cu.unwaiveXrays(Cu.unwaiveXrays(window).location).reload(); } catch (_) { }
        return;
      }
    } catch (_) {
      // Native refusal or uncertain readback authorizes no reload and grants no cookie privileges.
    }
  }
}

function removeCookies(document, window, rules) {
  const binding = nativeCookieBinding(document);
  if (!binding) return null;
  const reference = Cu.getWeakReference(document);
  const inner = handlerInner(window);
  if (!inner) return null;
  const generation = cookieGeneration;
  let live = true;
  let passes = 0;
  function current() {
    if (!live || generation !== cookieGeneration) return null;
    const document = reference.get();
    const window = document && document.defaultView;
    if (!window || handlerInner(window) !== inner ||
        Cu.waiveXrays(window.document) !== Cu.waiveXrays(document)) return null;
    const uri = document.nodePrincipal.URI;
    return uri && (uri.scheme === "http" || uri.scheme === "https") ? document : null;
  }
  function run() {
    try {
      const document = current();
      if (!document || passes >= MAX_COOKIE_PASSES) return;
      passes++;
      const text = Reflect.apply(binding.get, Cu.unwaiveXrays(document), []);
      if (typeof text !== "string" || text.length > MAX_COOKIE_TEXT_UNITS) return;
      const entries = text.split(";");
      if (entries.length > MAX_COOKIE_ENTRIES) return;
      const names = new Set();
      for (const entry of entries) {
        const equal = entry.indexOf("=");
        if (equal < 1) continue;
        const name = entry.slice(0, equal).trim();
        if (name.length <= MAX_COOKIE_NAME_LENGTH && COOKIE_NAME.test(name) &&
            rules.some(rule => name.includes(rule.needle))) names.add(name);
        if (names.size > MAX_COOKIE_MATCHES) return;
      }
      const host = document.nodePrincipal.URI.asciiHost;
      const safeHost = host.length <= 253 && host.split(".").every(label =>
        /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
      const domains = safeHost ? ["", "; Domain=" + host, "; Domain=." + host] : [""];
      for (const name of names) {
        for (const domain of domains) {
          for (const path of ["", "; Path=/"]) {
            // A native setter can notify observers synchronously; do not write after a reentrant clear.
            const target = current();
            if (!target) return;
            Reflect.apply(binding.set, Cu.unwaiveXrays(target), [name + "=" + domain + path +
              "; Max-Age=-1000; Expires=Thu, 01 Jan 1970 00:00:00 GMT"]);
          }
        }
      }
    } catch (_) {
      // Cookie policy and unavailable native bindings retain the browser's refusal without privilege changes.
    }
  }
  const before = event => { if (event.isTrusted) run(); };
  Cu.unwaiveXrays(window).addEventListener("beforeunload", before, false);
  return { run, stop() {
    live = false;
    try {
      const document = reference.get();
      const window = document && document.defaultView;
      if (window && handlerInner(window) === inner) {
        Cu.unwaiveXrays(window).removeEventListener("beforeunload", before, false);
      }
    } catch (_) { }
  } };
}

function clear() {
  cookieGeneration++;
  XHRScriptlets.clear();
  // A page may retain a wrapper after its owned method descriptor has been restored or replaced.
  jsonPruneGeneration++;
  fetchGeneration++;
  currentScriptGeneration++;
  stackGeneration++;
  animationFrameGeneration++;
  AttributeScriptlets.clear();
  for (const reference of documents) {
    const document = reference.get();
    if (!document) {
      continue;
    }
    try {
      const page = Cu.waiveXrays(document.defaultView);
      const records = owned.get(document) || [];
      for (const record of records) {
        if (record.chain) {
          clearChainLeaves(record);
        }
      }
      for (const record of records) {
        if (record.stop) {
          record.stop();
          continue;
        }
        if (record.chain) {
          restoreChainProperty(record);
          continue;
        }
        const target = record.target || page;
        const descriptor = Object.getOwnPropertyDescriptor(target, record.name);
        if (!descriptor || !descriptor.configurable) {
          continue;
        }
        if (record.installed) {
          const installed = record.installed;
          if (descriptor.value === installed.value && descriptor.writable === installed.writable &&
              descriptor.enumerable === installed.enumerable && descriptor.get === installed.get &&
              descriptor.set === installed.set) {
            if (record.previous) {
              Object.defineProperty(target, record.name, record.previous);
            } else {
              delete target[record.name];
            }
          }
        } else if (descriptor.get === record.get && descriptor.set === record.set) {
          delete target[record.name];
        }
      }
    } catch (error) {
      // Closed documents and page-owned descriptor replacements are left alone.
    }
  }
  documents.clear();
  owned = new WeakMap();
}

function applyStorageRule(window, rule) {
  try {
    if (rule.requiresTrust && (trustedDigest === null || trustedDigest !== configuredTrustDigest())) return;
    // Use the unwaived content window and its native Storage methods.
    const storage = window[rule.storage];
    const native = window.Storage.prototype;
    if (rule.remove) {
      Reflect.apply(native.removeItem, storage, [rule.name]);
    } else {
      let value = rule.value;
      if (rule.requiresTrust) {
        // All clock tokens in this assignment share one module-realm snapshot, never the page's Date.
        const clock = new Date();
        const tokens = { "$now$": String(clock.getTime()), "$currentDate$": clock.toString(),
          "$currentISODate$": clock.toISOString() };
        value = value.replace(/\$(?:now|currentDate|currentISODate)\$/g, token => tokens[token]);
        if (value.length > MAX_TRUSTED_STORAGE_VALUE_UNITS) return;
      }
      if (Reflect.apply(native.getItem, storage, [rule.name]) === value) return;
      if (rule.requiresTrust && (trustedDigest === null || trustedDigest !== configuredTrustDigest())) return;
      Reflect.apply(native.setItem, storage, [rule.name, value]);
    }
  } catch (error) {
    // Browsers can deny storage access for an otherwise eligible origin.
  }
}

function startInertHTML(document, window, rules, stillTrusted) {
  const namespace = "http://www.w3.org/1999/xhtml";
  const pending = new Set(rules);
  const deadline = Date.now() + MAX_INERT_HTML_WAIT_MS;
  let live = true, remaining = MAX_INERT_HTML_LOOKUPS, expiry = null, observer = null;
  const current = () => live && Date.now() < deadline && stillTrusted() && !window.closed &&
    window.document === document;
  const stop = () => {
    if (!live) return;
    live = false;
    if (observer) observer.disconnect();
    if (expiry) expiry.cancel();
    pending.clear();
    try { window.removeEventListener("pagehide", stop, true); } catch (_) { }
  };
  const apply = () => {
    try {
      for (const rule of pending) {
        if (!current() || remaining === 0) { stop(); return; }
        --remaining;
        const parent = document.querySelector(rule.selector);
        if (!parent || parent.namespaceURI !== namespace || parent.ownerDocument !== document ||
            !document.documentElement || !document.documentElement.contains(parent)) continue;
        const child = document.createElementNS(namespace, rule.tag);
        if (rule.id) child.setAttribute("id", rule.id);
        pending.delete(rule);
        if (!current()) { stop(); return; }
        parent.appendChild(child);
      }
      if (!pending.size || remaining === 0) stop();
    } catch (_) {
      stop();
    }
  };
  try {
    observer = new window.MutationObserver(apply);
    observer.observe(document, {childList: true, subtree: true, attributes: true});
    window.addEventListener("pagehide", stop, true);
    expiry = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
    expiry.initWithCallback({notify: stop}, MAX_INERT_HTML_WAIT_MS, Ci.nsITimer.TYPE_ONE_SHOT);
    apply();
  } catch (_) {
    stop();
  }
  return stop;
}

function frameScriptletHost(document) {
  const principal = document.nodePrincipal.URI;
  const location = document.documentURIObject || Services.io.newURI(document.documentURI, null, null);
  if (!principal || !location || (principal.scheme !== "http" && principal.scheme !== "https") ||
      principal.scheme !== location.scheme || principal.asciiHost !== location.asciiHost ||
      principal.port !== location.port) return null;
  return principal.asciiHost.toLowerCase().replace(/\.$/, "");
}

function frameScriptletAncestors(window, document) {
  try {
    if (window.document !== document || !frameScriptletHost(document)) return null;
    const ancestors = [];
    let child = window;
    while (child !== child.top) {
      if (ancestors.length === MAX_SCRIPTLET_ANCESTORS) return null;
      const parent = child.parent;
      if (!parent || parent === child) return null;
      const owner = parent.document;
      const host = frameScriptletHost(owner);
      if (!host) return null;
      ancestors.push({owner, host});
      child = parent;
    }
    return ancestors.length ? ancestors : null;
  } catch (_) {
    return null;
  }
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
      if (!window || !uri || (uri.scheme !== "http" && uri.scheme !== "https") || seen.has(document)) return;
      const top = window.top === window;
      const ancestors = !top && hasAncestorScopes ? frameScriptletAncestors(window, document) : null;
      if (!top && !ancestors) return;
      const ancestorKeys = new Set();
      if (ancestors) {
        for (const {host} of ancestors) {
          for (const key of HostnameScopes.keys(host, false)) ancestorKeys.add(key);
        }
      }
      const generation = currentScriptGeneration;
      const stillScoped = ancestors && (() => {
        if (generation !== currentScriptGeneration) return false;
        const current = frameScriptletAncestors(window, document);
        return current && current.length === ancestors.length &&
          current.every((item, index) => item.owner === ancestors[index].owner && item.host === ancestors[index].host);
      });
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
        if (isJSONResponse(rule)) continue;
        const ruleKeys = rule.ancestor ? ancestorKeys : keys;
        const positive = rule.global || rule.positive.some(domain => ruleKeys.has(domain));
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
        if (positive && (top || rule.ancestor)) {
          selected.push(rule);
        }
      }
      const applicable = [];
      const trustStillGranted = trustedDigest !== null && trustedDigest === configuredTrustDigest();
      for (const rule of selected) {
        if (!exceptions.has(rule.key) && (!rule.requiresTrust || trustStillGranted)) {
          if (rule.family === "storage") {
            applyStorageRule(window, rule);
          } else {
            applicable.push(rule);
          }
        }
      }
      if (!applicable.length) {
        return;
      }
      const page = Cu.waiveXrays(window);
      const records = [];
      owned.set(document, records);
      documents.add(Cu.getWeakReference(document));
      const cookieRules = applicable.filter(rule => rule.family === "cookie");
      if (cookieRules.length) {
        try {
          const cookies = removeCookies(document, window, cookieRules);
          if (cookies) {
            records.push(cookies);
            cookies.run();
            if (owned.get(document) !== records) return;
          }
        } catch (_) {
          // A missing protected cookie binding must not prevent unrelated scriptlets from installing.
        }
      }
      const nativeHandlerRules = applicable.filter(rule => rule.family === "nativeHandler");
      if (nativeHandlerRules.length) installNativeHandlers(page, document, window, nativeHandlerRules, records);
      const innerHTMLRules = applicable.filter(rule => rule.family === "innerHTML");
      if (innerHTMLRules.length) installInnerHTML(page, document, window, innerHTMLRules, records);
      const gpcRules = applicable.filter(rule => rule.family === "nativeGPC");
      if (gpcRules.length) installNativeGPC(page, document, window, gpcRules, records);
      const documentTrustDigest = trustedDigest;
      const mayUseTrustedScriptlet = () => documentTrustDigest !== null && documentTrustDigest === trustedDigest &&
        documentTrustDigest === configuredTrustDigest();
      const inertHTMLRules = applicable.filter(rule => rule.family === "inertHTML");
      if (inertHTMLRules.length) {
        const generation = currentScriptGeneration;
        const stillTrusted = () => generation === currentScriptGeneration && mayUseTrustedScriptlet();
        records.push({stop: startInertHTML(document, window, inertHTMLRules, stillTrusted)});
      }
      const linkClickRules = applicable.filter(rule => rule.family === "linkClickOverride");
      if (linkClickRules.length) {
        const click = installLinkClickOverride(page, window, document, linkClickRules, mayUseTrustedScriptlet);
        if (click) records.push(click);
      }
      if (top && applicable.some(rule => rule.family === "multiup")) {
        records.push(installMultiupNavigation(window, document));
      }
      const xhrRules = applicable.filter(rule => rule.family === "xhr");
      const xhrCapture = xhrRules.length ? xhrCaptureMatches(window, document) : null;
      if (xhrCapture) {
        try {
          records.push(...XHRScriptlets.install(window, page, xhrRules, wrapPageMethod, fetchMatches, xhrCapture,
            mayUseTrustedScriptlet));
        } catch (_) {
          // An unavailable native XHR contract does not prevent independent scriptlets from installing.
        }
      }
      const popupRules = applicable.filter(rule => rule.family === "popup");
      if (popupRules.length) {
        const popup = preventWindowOpen(page, popupRules, stillScoped);
        if (popup) {
          records.push(popup);
        }
      }
      for (const method of ["setTimeout", "setInterval"]) {
        const prevention = applicable.filter(rule => rule.family === "timer" && rule.method === method);
        const adjustments = applicable.filter(rule => rule.family === "timerAdjustment" && rule.method === method);
        const timer = filterTimer(page, method, prevention, adjustments);
        if (timer) {
          records.push(timer);
        }
      }
      const textRules = applicable.filter(rule => rule.family === "text" || rule.family === "textReplace");
      if (textRules.length) {
        const generation = currentScriptGeneration;
        const stillTrusted = () => generation === currentScriptGeneration && trustedDigest !== null &&
          trustedDigest === configuredTrustDigest() && (!stillScoped || stillScoped());
        const stop = NodeTextScriptlets.start(document, textRules, stillTrusted);
        if (stop) {
          records.push({ stop });
        }
      }
      const attributeRules = applicable.filter(rule => rule.family === "attribute");
      if (attributeRules.length) {
        const generation = currentScriptGeneration;
        const digest = trustedDigest;
        const stillTrusted = () => generation === currentScriptGeneration && digest !== null &&
          digest === trustedDigest && digest === configuredTrustDigest();
        const stop = AttributeScriptlets.start(document, attributeRules, stillTrusted);
        if (stop) {
          records.push({ stop });
        }
      }
      const fetchRules = applicable.filter(rule => rule.family === "fetch");
      if (fetchRules.length) {
        const fetch = preventFetch(page, window, fetchRules, mayUseTrustedScriptlet);
        if (fetch) {
          records.push(fetch);
        }
      }
      const selectorRules = applicable.filter(rule => rule.family === "selectorArgument");
      if (selectorRules.length) {
        try {
          installSelectorArguments(page, window, document, selectorRules, records);
        } catch (_) {
          // A missing DOM binding leaves the page's selectors unchanged.
        }
      }
      const nativeTransforms = applicable.filter(rule => rule.family === "numericArgument" ||
        rule.family === "stringArgument" || rule.family === "outboundText" || rule.family === "outboundDecodedText" ||
        rule.family === "outboundDecodedSpan");
      if (nativeTransforms.length) {
        try {
          installNativeTransforms(page, window, document, nativeTransforms, records, mayUseTrustedScriptlet);
        } catch (_) {
          // Missing native bindings leave those functions unchanged.
        }
      }
      const computedStyleRules = applicable.filter(rule => rule.family === "computedStyle");
      if (computedStyleRules.length) {
        const style = installComputedStyle(page, window, document, computedStyleRules);
        if (style) records.push(style);
      }
      const jsonRules = applicable.filter(rule => rule.family === "jsonPrune" || rule.family === "jsonEdit" ||
        rule.family === "jsonDescendantFilter" || rule.family === "jsonDescendantDelete" ||
        rule.family === "jsonArgumentRename");
      if (jsonRules.length) {
        try {
          const json = pruneJSON(page, document, window, jsonRules);
          if (json) {
            records.push(json);
          }
        } catch (_) {
          // An inaccessible JSON slot does not prevent independent scriptlets from installing.
        }
      }
      const listenerRules = applicable.filter(rule => rule.family === "listener");
      if (listenerRules.length) {
        records.push(...preventEventListeners(page, document, window, listenerRules));
      }
      const abortRules = applicable.filter(rule => rule.family === "propertyAbort");
      const nestedAbortRules = abortRules.filter(rule => rule.root && !rule.nativeConsole);
      let nestedAbortSignal = null;
      let hasAbortListener = false;
      const stackRules = applicable.filter(rule => rule.family === "stackAbort");
      const currentScriptRules = applicable.filter(rule => rule.family === "currentScriptAbort");
      const currentScriptWork = currentScriptRules.length ? {checks: MAX_CURRENT_SCRIPT_CHECKS,
        text: MAX_CURRENT_SCRIPT_TOTAL_TEXT, patterns: MAX_CURRENT_SCRIPT_PATTERN_WORK} : null;
      if (stackRules.length) {
        installStackAborts(page, document, window, stackRules, currentScriptRules, currentScriptWork, records);
      }
      if (abortRules.length || currentScriptRules.length) {
        const signal = scriptAbortSignal(page, window);
        if (signal) {
          const before = records.length;
          if (abortRules.length) {
            installPropertyAborts(page, signal, abortRules.filter(rule => !rule.root), records);
            if (abortRules.some(rule => rule.nativeConsole)) {
              installConsoleClearAbort(page, window, document, signal, records);
            }
          }
          if (currentScriptRules.length) {
            installCurrentScriptAborts(page, document, window, signal, currentScriptRules, currentScriptWork, records);
          }
          if (records.length !== before) {
            records.push(signal.listen());
            hasAbortListener = true;
          }
          if (nestedAbortRules.length) nestedAbortSignal = signal;
        }
      }
      const chains = new Map();
      const prototypeConstants = applicable.filter(rule => rule.family === "prototypeConstant");
      if (prototypeConstants.length) {
        try {
          installPrototypeConstants(page, document, window, prototypeConstants, records);
        } catch (_) {
          // Missing early ownership leaves the page prototype unchanged.
        }
      }
      const simpleNames = new Set(applicable.filter(rule => rule.family === "constant" && !rule.root)
        .map(rule => rule.name));
      const ordinaryConstants = new Set(applicable.filter(rule => rule.family === "constant" && !rule.jsonObject)
        .map(rule => rule.name));
      const nestedAbortRoots = new Set(nestedAbortRules.map(rule => rule.root));
      for (const rule of applicable) {
        if (rule.family === "constant" && rule.root && !simpleNames.has(rule.root)) {
          if (rule.jsonObject && (ordinaryConstants.has(rule.name) ||
              ordinaryConstants.has(rule.root + "." + rule.intermediate) || nestedAbortRoots.has(rule.root))) continue;
          if (!chains.has(rule.root)) {
            chains.set(rule.root, []);
          }
          chains.get(rule.root).push(rule);
        }
      }
      for (const [name, rules] of chains) {
        try {
          const budget = rules.some(rule => rule.jsonObject) ?
            { assignments: 0, leaves: new Set(), mayUseTrusted: mayUseTrustedScriptlet } : undefined;
          const slot = installConstantChain(page, name, rules, page, budget);
          if (slot) {
            records.push(slot);
          }
        } catch (error) {
          // A rejected root slot does not prevent independent scriptlets from installing.
        }
      }
      for (const rule of applicable) {
        if (rule.family !== "constant" || rule.root || rule.name in page) {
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
      if (nestedAbortSignal) {
        // Existing simple aborts, current-script traps and constants retain their earlier ownership.
        const conflictingRoots = new Set(applicable.filter(rule => (rule.family === "constant" && !rule.jsonObject) ||
          (rule.family === "propertyAbort" && !rule.root) ||
          (rule.family === "currentScriptAbort" && !rule.documentProperty)).map(rule => rule.root || rule.name));
        const before = records.length;
        installNestedReadAborts(page, nestedAbortSignal, nestedAbortRules, records, conflictingRoots);
        if (!hasAbortListener && records.length !== before) records.push(nestedAbortSignal.listen());
      }
      const animationRules = applicable.filter(rule => rule.family === "animationFrame");
      if (animationRules.length) {
        // Existing property traps retain ownership; wrapPageMethod declines their accessor descriptors.
        const animation = filterAnimationFrames(page, animationRules);
        if (animation) records.push(animation);
      }
      const setters = applicable.filter(rule => rule.family === "cookieSet");
      if (setters.length) setCookies(document, window, setters, records, mayUseTrustedScriptlet);
    } catch (error) {
      // A detached page or a rejected property definition does not escape into browser callbacks.
    }
  }
};

const globalCreationObserver = {
  observe(subject) {
    stackCreationObserver.observe(subject);
    xhrGlobalObserver.observe(subject);
    handlerGlobalObserver.observe(subject);
    innerHTMLGlobalObserver.observe(subject);
    gpcGlobalObserver.observe(subject);
    jsonParseGlobalObserver.observe(subject);
    captureConsoleClear(subject);
  }
};
function start() {
  if (!registered) {
    Services.obs.addObserver(globalCreationObserver, GLOBAL_TOPIC, false);
    try {
      Services.obs.addObserver(observer, DOCUMENT_TOPIC, false);
      registered = true;
    } catch (error) {
      Services.obs.removeObserver(globalCreationObserver, GLOBAL_TOPIC);
      throw error;
    }
  }
}

function replace(rules, sourceDigest = null) {
  // Browser-satisfied policies retain normal import/exception accounting without any page-owned setup.
  const next = (rules || []).filter(rule => rule.family !== "browserSatisfied");
  if (active.length || next.length) clear();
  active = next;
  nativeConsoleAbortActive = active.some(rule => !rule.exception && rule.nativeConsole);
  jsonResponsesActive = active.some(rule => !rule.exception && isJSONResponse(rule) && rule.positive.length);
  nativeJSONCaptureActive = active.some(rule => !rule.exception &&
    (rule.family === "jsonDescendantFilter" || rule.family === "jsonDescendantDelete" ||
     rule.family === "jsonArgumentRename"));
  trustedDigest = sourceDigest;
  const entity = domain => domain.endsWith(HostnameScopes.entitySuffix);
  hasEntityScopes = active.some(rule => rule.positive.some(entity) || rule.negative.some(entity));
  hasAncestorScopes = active.some(rule => rule.ancestor && !rule.exception);
  // Existing documents are intentionally not revisited after a rule replacement.
}

function revokeTrust() {
  trustedDigest = null;
}

function stop() {
  // Only an explicit add-on stop/unload resets the one-shot ledger; there is no TTL or eviction.
  cookieReloads.clear();
  cookieReloadKeys = 0;
  active = [];
  jsonResponsesActive = false;
  nativeJSONCaptureActive = false;
  revokeTrust();
  hasEntityScopes = false;
  hasAncestorScopes = false;
  try {
    if (registered) {
      try {
        Services.obs.removeObserver(observer, DOCUMENT_TOPIC);
      } finally {
        Services.obs.removeObserver(globalCreationObserver, GLOBAL_TOPIC);
      }
    }
  } finally {
    registered = false;
    clear();
    seen = new WeakSet();
    stackSnapshots = new WeakMap();
    stackPrototypes = new WeakMap();
    stackInners.clear();
    stackDocuments.clear();
    xhrCaptured = new WeakMap();
    xhrCapturedPrototypes = new WeakMap();
    consoleClearSnapshots = new WeakMap();
    jsonParseSnapshots = new WeakMap();
    handlerSnapshots = new WeakMap();
    handlerBaseSnapshots = new WeakMap();
    handlerDocuments.clear();
    innerHTMLSnapshots = new WeakMap();
    innerHTMLOwners = new WeakMap();
    innerHTMLDocuments.clear();
    gpcSnapshots = new WeakMap();
    gpcPrototypeOwners = new WeakMap();
    gpcDocuments.clear();
  }
}

var ScriptletFilters = Object.freeze({ compile, configuredTrustDigest, replace, revokeTrust, start, stop,
                                       hasJSONResponses, selectJSONResponse });
