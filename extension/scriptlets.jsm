// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["ScriptletFilters"];

const { classes: Cc, interfaces: Ci, utils: Cu } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
const { HostnameScopes } = Cu.import("chrome://dromyuq/content/hostname-scopes.jsm", {});
const { NodeTextScriptlets } = Cu.import("chrome://dromyuq/content/node-text-scriptlets.jsm", {});
const { AttributeScriptlets } = Cu.import("chrome://dromyuq/content/attribute-scriptlets.jsm", {});
const DOCUMENT_TOPIC = "document-element-inserted";
const TRUSTED_LIST_PREF = "extensions.dromyuq.trustedListSHA256";
const MAX_RULES_PER_FAMILY = 128;
const MAX_DOMAINS = 16;
const MAX_METHOD_PREDICATE_LENGTH = 128;
const MAX_SCRIPTLET_ARGUMENT_TEXT_LENGTH = 4096;
const MAX_REGEX_ALTERNATIVES = 16;
const MAX_CALLBACK_SOURCE_LENGTH = 16 * 1024;
const MAX_CURRENT_SCRIPT_CHILDREN = 256;
const MAX_CURRENT_SCRIPT_TOTAL_TEXT = 4 * 1024 * 1024;
const MAX_CURRENT_SCRIPT_CHECKS = 8192;
const MAX_CURRENT_SCRIPT_PATTERN_WORK = 16 * 1024 * 1024;
const MAX_FETCH_URL_LENGTH = 16 * 1024;
const MAX_JSON_PARSE_TEXT_LENGTH = 1024 * 1024;
const MAX_JSON_PATHS_PER_LIST = 16;
const MAX_JSON_PATH_DEPTH = 8;
const MAX_JSON_PATH_SEGMENT_LENGTH = 64;
const MAX_JSON_DESCRIPTOR_STEPS = 8192;
const UNSAFE_JSON_NAMES = new Set(["__proto__", "prototype", "constructor"]);
const FETCH_INIT_KEYS = ["method", "headers", "body", "referrer", "referrerPolicy", "mode", "credentials",
                         "cache", "redirect", "integrity", "keepalive", "signal", "window", "duplex", "priority", "url"];
const MAX_OPEN_ARGUMENTS = 16;
const MAX_OPEN_ARGUMENT_LENGTH = 4096;
const WINDOW_OPEN_ALIASES = new Set(["prevent-window-open", "no-window-open-if", "nowoif", "window.open-defuser"]);
const LISTENER_ALIASES = new Set(["prevent-addEventListener", "addEventListener-defuser", "aeld"]);
const CURRENT_SCRIPT_ALIASES = new Set(["abort-current-script", "abort-current-inline-script", "acs", "acis"]);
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
const MAX_INTEGER_MAGNITUDE = 0x7FFF;
const MAX_CHAIN_ASSIGNMENTS = 64;
const MAX_STORAGE_KEY_LENGTH = 256;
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
let trustedDigest = null;
let hasEntityScopes = false;
let registered = false;
let documents = new Set();
let owned = new WeakMap();
let seen = new WeakSet();
let jsonPruneGeneration = 0;
let currentScriptGeneration = 0;

// Diagnostic branch only: no filter admission or production XHR interception uses this proof.
const XHR_EVENT_PROOF_EVENT = "dromyuq-xhr-event-proof";
const XHR_EVENT_PROOF_RESULT = "__dryqXhrEventProofResult";
const MAX_XHR_EVENT_PROOF_DOCUMENTS = 4;
const MAX_XHR_EVENT_PROOF_GLOBALS = 4096;
let xhrEventProofDocuments = new Set();
let xhrEventProofRecords = new WeakMap();
let xhrEventProofCount = 0;

function xhrEventProofEnabled() {
  try {
    return Services.prefs.getBoolPref("extensions.dromyuq.testDiagnostics") &&
      Services.prefs.getBoolPref("extensions.dromyuq.testGatedXhrEventProof") &&
      Services.prefs.getCharPref("extensions.dromyuq.testGatedXhrEventProofProfile") === "isolated-gated-event";
  } catch (_) {
    return false;
  }
}

function writeXhrEventProof(flags) {
  try {
    const file = Services.dirsvc.get("ProfD", Ci.nsIFile);
    file.append("dromyuq-diagnostics.log");
    const stream = Cc["@mozilla.org/network/file-output-stream;1"].createInstance(Ci.nsIFileOutputStream);
    stream.init(file, 0x02 | 0x08 | 0x10, 0o600, 0);
    try {
      const line = "xhr-event-proof " + JSON.stringify(flags) + "\n";
      stream.write(line, line.length);
    } finally {
      stream.close();
    }
  } catch (_) {
    // Diagnostic failure never publishes exception text or native objects.
  }
}

function xhrEventProofCell() {
  return { ran: false, failed: false, beforeChrome: false, beforePage: false,
    observedChrome: false, observedPage: false, afterChrome: false, afterPage: false,
    brandChrome: false, brandPage: false, targetChrome: false, targetPage: false,
    unsentChrome: false, unsentPage: false, once: false };
}

function xhrGatedProofCell() {
  return { created: false, shape: false, initiallyLive: false, scheduled: false, gateOnce: false,
    gateNoArguments: false, gateAllowed: false, gateDenied: false, afterSignal: false,
    delivered: false, skipped: false, callbackOnce: false, brand: false, target: false, unsent: false,
    listenerArgumentsOnly: false, observedTrusted: false, observedUntrusted: false,
    afterTrusted: false, afterUntrusted: false, ownerRestored: false, ownerPreserved: false, failed: false };
}

function installXhrEventProof(subject) {
  if (!xhrEventProofEnabled() || xhrEventProofCount >= MAX_XHR_EVENT_PROOF_DOCUMENTS) {
    return;
  }
  let document = subject.QueryInterface(Ci.nsIDOMDocument);
  let documentKey = Cu.waiveXrays(document);
  let window = document.defaultView;
  const uri = document.nodePrincipal.URI;
  if (!window || window.top !== window || !uri || uri.scheme !== "http" || uri.asciiHost !== "127.0.0.1" ||
      !["/xhr-event-proof/page", "/xhr-event-proof/csp-page"].includes(uri.QueryInterface(Ci.nsIURL).filePath) ||
      xhrEventProofRecords.has(documentKey)) {
    return;
  }
  let page = Cu.waiveXrays(window);
  if (!Object.isExtensible(page) || Object.getOwnPropertyDescriptor(page, XHR_EVENT_PROOF_RESULT)) {
    return;
  }
  const flags = { installed: false, helpersData: false, helpersNotProxy: false, invocationFailed: false,
    cleanupComplete: false,
    gated: { captured: false, unchanged: false, noExceptions: true, globalUnchanged: false,
      globalNoRemovals: false, globalOnlyExpectedAdditions: false, globalPromiseAdded: false,
      proofNamesStable: false,
      cases: { live: xhrGatedProofCell(), stale: xhrGatedProofCell(), ownerChanged: xhrGatedProofCell() } },
    scheduled: { captured: false, unchanged: false, submitted: false, ran: false, failed: false,
      afterSignal: false, ordered: false, once: false, brand: false, target: false, unsent: false,
      beforeUntrusted: false, observedTrusted: false, observedUntrusted: false,
      afterTrusted: false, afterUntrusted: false, timersCleared: false },
    cleanup: { descriptorPresent: false, identityMatches: false, flagsMatch: false,
      deleteAttempted: false, deleteReturned: false, descriptorGone: false },
    opened: { ran: false, failed: false, once: false, trustedChrome: false, trustedPage: false,
      brandChrome: false, brandPage: false, targetChrome: false, targetPage: false,
      stateOneChrome: false, stateOnePage: false },
    cells: { pagePage: xhrEventProofCell(), chromePage: xhrEventProofCell(),
      pageChrome: xhrEventProofCell(), chromeChrome: xhrEventProofCell() },
    redispatch: xhrEventProofCell() };
  let NativeXHR = window.XMLHttpRequest;
  let NativeEvent = window.Event;
  let dispatch = window.EventTarget.prototype.dispatchEvent;
  let add = window.EventTarget.prototype.addEventListener;
  let remove = window.EventTarget.prototype.removeEventListener;
  let open = NativeXHR.prototype.open;
  let abort = NativeXHR.prototype.abort;
  const readyStateDescriptor = Object.getOwnPropertyDescriptor(NativeXHR.prototype, "readyState");
  let nativeReadyState = readyStateDescriptor && typeof readyStateDescriptor.get === "function" &&
    !Cu.isProxy(readyStateDescriptor.get) ? readyStateDescriptor.get : null;
  let createPage = null, dispatchPage = null, inspectPage = null;
  let resultGetter = null;
  let installedResultGetter = null;
  let functionSlot = null, functionPrototype = null, dispatchOwner = null, dispatchSlot = null;
  let bindSlot = null, timerSlot = null, clearTimerSlot = null;
  let arraySlot = null, arrayOwner = null, arrayPrototype = null, forEachSlot = null;
  let dispatchMetadata = null, forEachMetadata = null;
  let ready = false;
  let live = true;
  let inSignal = false;
  let pending = false;
  const instances = [];
  const listeners = [];
  const timerHandles = [];
  const gatedCases = [];
  let gatedGlobals = null;
  const inspectFields = ["trusted", "brand", "target", "unsent", "opened"];

  function dataDescriptor(owner, name) {
    if (!owner || Cu.isProxy(owner)) {
      return null;
    }
    const descriptor = Object.getOwnPropertyDescriptor(owner, name);
    if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value") ||
        typeof descriptor.value !== "function" || Cu.isProxy(descriptor.value)) {
      return null;
    }
    descriptor.value = Cu.waiveXrays(descriptor.value);
    return descriptor;
  }

  function sameDataDescriptor(owner, name, captured) {
    const descriptor = dataDescriptor(owner, name);
    return Boolean(descriptor && descriptor.value === captured.value &&
      descriptor.configurable === captured.configurable && descriptor.writable === captured.writable &&
      descriptor.enumerable === captured.enumerable);
  }

  function bindMetadata(target) {
    const length = Object.getOwnPropertyDescriptor(target, "length");
    const name = Object.getOwnPropertyDescriptor(target, "name");
    return length && name && typeof length.value === "number" && Number.isFinite(length.value) &&
      typeof name.value === "string" ? { length, name } : null;
  }

  function sameBindMetadata(target, expected) {
    const current = bindMetadata(target);
    return Boolean(current && expected && ["length", "name"].every(name =>
      ["value", "writable", "enumerable", "configurable", "get", "set"].every(key =>
        current[name][key] === expected[name][key])));
  }

  try {
    // Capture actual page-native functions before fixture scripts, rather than a privileged Xray facade.
    functionSlot = dataDescriptor(page, "Function");
    functionPrototype = functionSlot && dataDescriptor(functionSlot.value, "prototype");
    dispatchOwner = Cu.waiveXrays(window.EventTarget.prototype);
    dispatchSlot = dataDescriptor(dispatchOwner, "dispatchEvent");
    dispatchMetadata = dispatchSlot && bindMetadata(dispatchSlot.value);
    bindSlot = functionPrototype && dataDescriptor(functionPrototype.value, "bind");
    timerSlot = dataDescriptor(page, "setTimeout");
    clearTimerSlot = dataDescriptor(page, "clearTimeout");
    flags.scheduled.captured = Boolean(functionSlot && functionPrototype && dispatchSlot &&
      bindSlot && timerSlot && clearTimerSlot && dispatchMetadata);
    arraySlot = dataDescriptor(page, "Array");
    arrayPrototype = arraySlot && Object.getOwnPropertyDescriptor(arraySlot.value, "prototype");
    if (arrayPrototype && arrayPrototype.value && typeof arrayPrototype.value === "object" &&
        !Cu.isProxy(arrayPrototype.value)) {
      arrayOwner = Cu.waiveXrays(arrayPrototype.value);
      forEachSlot = dataDescriptor(arrayOwner, "forEach");
      forEachMetadata = forEachSlot && bindMetadata(forEachSlot.value);
    }
    flags.gated.captured = Boolean(flags.scheduled.captured && arraySlot && arrayOwner && forEachSlot && forEachMetadata);
  } catch (_) {
    flags.scheduled.captured = false;
  }

  function pageFunction(name) {
    const descriptor = Object.getOwnPropertyDescriptor(page, name);
    if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value") ||
        typeof descriptor.value !== "function") {
      flags.helpersData = false;
      return null;
    }
    if (Cu.isProxy(descriptor.value)) {
      flags.helpersNotProxy = false;
      return null;
    }
    return Cu.waiveXrays(descriptor.value);
  }

  function inspectContent(event, xhr) {
    const result = Reflect.apply(inspectPage, page, [Cu.waiveXrays(event), Cu.waiveXrays(xhr)]);
    if (!result || typeof result !== "object" || Cu.isProxy(result)) {
      throw null;
    }
    const object = Cu.waiveXrays(result);
    const values = {};
    for (const name of inspectFields) {
      const descriptor = Object.getOwnPropertyDescriptor(object, name);
      if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value") ||
          typeof descriptor.value !== "boolean") {
        throw null;
      }
      values[name] = descriptor.value;
    }
    return values;
  }

  function inspectChrome(event, xhr) {
    const nativeEvent = Cu.unwaiveXrays(event);
    // Calling the captured native accessor validates the actual receiver and bypasses our own response shadow.
    const state = Reflect.apply(nativeReadyState, xhr, []);
    return { trusted: nativeEvent.isTrusted, brand: nativeEvent instanceof NativeEvent,
      target: nativeEvent.target !== null && Cu.waiveXrays(nativeEvent.target) === Cu.waiveXrays(xhr),
      unsent: state === 0, opened: state === 1 };
  }

  function listen(xhr, handler, type = "readystatechange") {
    Reflect.apply(add, xhr, [type, handler, false]);
    const record = { xhr, handler, type };
    listeners.push(record);
    return record;
  }

  function unlisten(record) {
    Reflect.apply(remove, record.xhr, [record.type, record.handler, false]);
    const index = listeners.indexOf(record);
    if (index !== -1) {
      listeners.splice(index, 1);
    }
  }

  function cell(result, xhr, event, send) {
    let count = 0;
    const record = listen(xhr, received => {
      count++;
      try {
        const chrome = inspectChrome(received, xhr);
        const content = inspectContent(received, xhr);
        result.observedChrome = chrome.trusted;
        result.observedPage = content.trusted;
        result.brandChrome = chrome.brand;
        result.brandPage = content.brand;
        result.targetChrome = chrome.target;
        result.targetPage = content.target;
        result.unsentChrome = chrome.unsent;
        result.unsentPage = content.unsent;
      } catch (_) {
        result.failed = true;
      }
    });
    try {
      result.beforeChrome = inspectChrome(event, xhr).trusted;
      result.beforePage = inspectContent(event, xhr).trusted;
      send(xhr, event);
      result.afterChrome = inspectChrome(event, xhr).trusted;
      result.afterPage = inspectContent(event, xhr).trusted;
      result.once = count === 1;
      result.ran = true;
    } catch (_) {
      result.failed = true;
    } finally {
      unlisten(record);
    }
  }

  function opened() {
    const result = flags.opened;
    const xhr = new NativeXHR();
    instances.push(xhr);
    let count = 0;
    const record = listen(xhr, event => {
      count++;
      try {
        const chrome = inspectChrome(event, xhr);
        const content = inspectContent(event, xhr);
        result.trustedChrome = chrome.trusted;
        result.trustedPage = content.trusted;
        result.brandChrome = chrome.brand;
        result.brandPage = content.brand;
        result.targetChrome = chrome.target;
        result.targetPage = content.target;
        result.stateOneChrome = chrome.opened;
        result.stateOnePage = content.opened;
      } catch (_) {
        result.failed = true;
      }
    });
    try {
      // No send: the positive control creates a genuine synchronous OPENED event without traffic.
      Reflect.apply(open, xhr, ["GET", uri.prePath + "/xhr-event-proof/unsent", true]);
      result.ran = true;
      result.once = count === 1;
    } catch (_) {
      result.failed = true;
    } finally {
      unlisten(record);
      Reflect.apply(abort, xhr, []);
    }
  }

  function releaseResources() {
    let complete = true;
    let timersCleared = true;
    for (const handle of timerHandles) {
      try { Reflect.apply(clearTimerSlot.value, page, [handle]); } catch (_) { timersCleared = false; }
    }
    timerHandles.length = 0;
    flags.scheduled.timersCleared = timersCleared;
    complete = complete && timersCleared;
    for (const record of listeners.slice()) {
      try { unlisten(record); } catch (_) { complete = false; }
    }
    for (const record of gatedCases) {
      try {
        const descriptor = Object.getOwnPropertyDescriptor(record.xhr, "readyState");
        if (descriptor && descriptor.value === 1 && descriptor.configurable && descriptor.enumerable &&
            !descriptor.writable && descriptor.get === undefined && descriptor.set === undefined) {
          Reflect.deleteProperty(record.xhr, "readyState");
        }
        const remaining = Object.getOwnPropertyDescriptor(record.xhr, "readyState");
        record.result.ownerRestored = !remaining;
        record.result.ownerPreserved = record.changed && Boolean(remaining && remaining.value === 2 &&
          remaining.configurable && remaining.enumerable && !remaining.writable);
      } catch (_) {
        complete = false;
      }
    }
    gatedCases.length = 0;
    gatedGlobals = null;
    for (const xhr of instances) {
      try { Reflect.apply(abort, xhr, []); } catch (_) { complete = false; }
    }
    instances.length = 0;
    return complete;
  }

  function finish() {
    pending = false;
    flags.cleanupComplete = releaseResources();
    createPage = dispatchPage = inspectPage = null;
    ready = true;
  }

  function prepareGatedDispatch() {
    const currentPrototype = arraySlot && Object.getOwnPropertyDescriptor(arraySlot.value, "prototype");
    flags.gated.unchanged = Boolean(flags.gated.captured &&
      sameDataDescriptor(page, "Array", arraySlot) && currentPrototype &&
      Cu.waiveXrays(currentPrototype.value) === arrayOwner &&
      currentPrototype.configurable === arrayPrototype.configurable &&
      currentPrototype.writable === arrayPrototype.writable &&
      currentPrototype.enumerable === arrayPrototype.enumerable &&
      sameDataDescriptor(arrayOwner, "forEach", forEachSlot) && sameBindMetadata(forEachSlot.value, forEachMetadata));
    if (!flags.gated.unchanged) {
      return;
    }
    const globalNames = Object.getOwnPropertyNames(page);
    if (globalNames.length <= MAX_XHR_EVENT_PROOF_GLOBALS) {
      gatedGlobals = new Set(globalNames);
    }
    const errorHandler = () => { flags.gated.noExceptions = false; };
    Reflect.apply(add, window, ["error", errorHandler, false]);
    listeners.push({ xhr: window, handler: errorHandler, type: "error" });
    for (const label of ["live", "stale", "ownerChanged"]) {
      const result = flags.gated.cases[label];
      const xhr = new NativeXHR();
      instances.push(xhr);
      Object.defineProperty(xhr, "readyState", { configurable: true, enumerable: true, writable: false, value: 1 });
      const record = { xhr, result, event: new NativeEvent("readystatechange"), active: true,
        changed: label === "ownerChanged", gateCalls: 0, calls: 0, noArguments: true };
      gatedCases.push(record);
      const owned = () => {
        const descriptor = Object.getOwnPropertyDescriptor(xhr, "readyState");
        return descriptor && descriptor.configurable && descriptor.enumerable && !descriptor.writable &&
          descriptor.value === 1 && descriptor.get === undefined && descriptor.set === undefined;
      };
      result.initiallyLive = record.active && Boolean(owned());
      listen(xhr, function(event) {
        record.calls++;
        try {
          const observed = inspectChrome(event, xhr);
          result.afterSignal = !inSignal;
          result.brand = observed.brand;
          result.target = observed.target;
          result.unsent = observed.unsent;
          result.listenerArgumentsOnly = arguments.length === 1;
          result.observedTrusted = observed.trusted;
          result.observedUntrusted = !observed.trusted;
        } catch (_) {
          result.failed = true;
        }
      });
      const arrayLike = Cu.waiveXrays(Cu.createObjectIn(page));
      Object.setPrototypeOf(arrayLike, null);
      const gate = Cu.exportFunction(function() {
        record.gateCalls++;
        record.noArguments = record.noArguments && arguments.length === 0;
        try {
          const allowed = live && record.active && Boolean(owned());
          result.gateAllowed = allowed;
          result.gateDenied = !allowed;
          return allowed ? 1 : 0;
        } catch (_) {
          result.failed = true;
          return 0;
        }
      }, page);
      Object.defineProperties(arrayLike, {
        length: { configurable: false, enumerable: false, get: gate },
        "0": { configurable: false, enumerable: false, writable: false, value: null },
      });
      const length = Object.getOwnPropertyDescriptor(arrayLike, "length");
      const first = Object.getOwnPropertyDescriptor(arrayLike, "0");
      result.shape = Object.getPrototypeOf(arrayLike) === null && Object.getOwnPropertyNames(arrayLike).length === 2 &&
        Boolean(length && !length.configurable && typeof length.get === "function" && !length.set &&
          !length.enumerable && first && !first.configurable && !first.writable && !first.enumerable &&
          first.value === null);
      if (!result.shape) {
        result.failed = true;
        continue;
      }
      const send = Reflect.apply(bindSlot.value, dispatchSlot.value, [Cu.waiveXrays(xhr),
        Cu.waiveXrays(record.event)]);
      const callback = Reflect.apply(bindSlot.value, forEachSlot.value, [arrayLike, Cu.waiveXrays(send)]);
      if (typeof callback !== "function" || Cu.isProxy(callback)) {
        throw null;
      }
      result.created = true;
      timerHandles.push(Reflect.apply(timerSlot.value, page, [Cu.waiveXrays(callback), 0]));
      result.scheduled = true;
      if (label === "stale") {
        record.active = false;
      } else if (record.changed) {
        Object.defineProperty(xhr, "readyState", { configurable: true, enumerable: true, writable: false, value: 2 });
      }
    }
  }

  function inspectGatedDispatch() {
    const names = Object.getOwnPropertyNames(page);
    const currentGlobals = names.length <= MAX_XHR_EVENT_PROOF_GLOBALS ? new Set(names) : null;
    flags.gated.globalUnchanged = Boolean(gatedGlobals && names.length <= MAX_XHR_EVENT_PROOF_GLOBALS &&
      names.length === gatedGlobals.size && names.every(name => gatedGlobals.has(name)));
    flags.gated.globalNoRemovals = Boolean(gatedGlobals && currentGlobals &&
      Array.from(gatedGlobals).every(name => currentGlobals.has(name)));
    // Fixture setup may first resolve the lazy Promise global after the signal; no other additions are admitted.
    flags.gated.globalOnlyExpectedAdditions = Boolean(gatedGlobals && currentGlobals &&
      names.every(name => gatedGlobals.has(name) || name === "Promise"));
    flags.gated.globalPromiseAdded = Boolean(gatedGlobals && currentGlobals &&
      !gatedGlobals.has("Promise") && currentGlobals.has("Promise"));
    const result = Object.getOwnPropertyDescriptor(page, XHR_EVENT_PROOF_RESULT);
    flags.gated.proofNamesStable = Boolean(result && result.configurable && !result.enumerable &&
      result.set === undefined && typeof result.get === "function" && !Cu.isProxy(result.get) &&
      Cu.waiveXrays(result.get) === installedResultGetter &&
      [["dryqXhrProofCreate", createPage], ["dryqXhrProofDispatch", dispatchPage],
        ["dryqXhrProofInspect", inspectPage]].every(([name, value]) => {
        const descriptor = dataDescriptor(page, name);
        return descriptor && descriptor.value === value && descriptor.configurable &&
          !descriptor.writable && !descriptor.enumerable;
      }));
    for (const record of gatedCases) {
      const result = record.result;
      result.gateOnce = record.gateCalls === 1;
      result.gateNoArguments = record.noArguments;
      result.delivered = record.calls > 0;
      result.skipped = record.calls === 0;
      result.callbackOnce = record.calls === 1;
      result.afterTrusted = inspectChrome(record.event, record.xhr).trusted;
      result.afterUntrusted = !result.afterTrusted;
    }
  }

  function scheduleBoundDispatch() {
    const result = flags.scheduled;
    result.unchanged = Boolean(result.captured &&
      sameDataDescriptor(page, "Function", functionSlot) &&
      sameDataDescriptor(functionSlot.value, "prototype", functionPrototype) &&
      sameDataDescriptor(functionPrototype.value, "bind", bindSlot) &&
      sameDataDescriptor(dispatchOwner, "dispatchEvent", dispatchSlot) &&
      sameBindMetadata(dispatchSlot.value, dispatchMetadata) &&
      sameDataDescriptor(page, "setTimeout", timerSlot) &&
      sameDataDescriptor(page, "clearTimeout", clearTimerSlot));
    if (!result.unchanged) {
      result.failed = true;
      return;
    }
    const xhr = new NativeXHR();
    instances.push(xhr);
    const types = ["readystatechange", "load", "loadend"];
    const events = types.map(type => new NativeEvent(type));
    const counts = [0, 0, 0];
    let next = 0;
    let ordered = true;
    result.beforeUntrusted = events.every(event => inspectChrome(event, xhr).trusted === false);
    result.afterSignal = result.brand = result.target = result.unsent = true;
    result.observedTrusted = result.observedUntrusted = true;
    for (let index = 0; index < types.length; index++) {
      listen(xhr, event => {
        // This observer never calls a Page helper. The scheduled callback itself is a native bound function.
        try {
          const observed = inspectChrome(event, xhr);
          counts[index]++;
          ordered = ordered && index === next++;
          result.afterSignal = result.afterSignal && !inSignal;
          result.brand = result.brand && observed.brand;
          result.target = result.target && observed.target;
          result.unsent = result.unsent && observed.unsent;
          result.observedTrusted = result.observedTrusted && observed.trusted;
          result.observedUntrusted = result.observedUntrusted && !observed.trusted;
        } catch (_) {
          result.failed = true;
        }
      }, types[index]);
      const callback = Reflect.apply(bindSlot.value, dispatchSlot.value, [Cu.waiveXrays(xhr),
        Cu.waiveXrays(events[index])]);
      if (typeof callback !== "function" || Cu.isProxy(callback)) {
        throw null;
      }
      // No source compilation, wrapper callback or privileged dispatcher runs in this measured path.
      timerHandles.push(Reflect.apply(timerSlot.value, page, [Cu.waiveXrays(callback), 0]));
    }
    prepareGatedDispatch();
    pending = true;
    timerHandles.push(Reflect.apply(timerSlot.value, page, [() => {
      if (!live) {
        return;
      }
      try {
        inspectGatedDispatch();
        result.ran = counts.every(count => count > 0);
        result.once = counts.every(count => count === 1);
        result.ordered = ordered && next === types.length;
        result.afterTrusted = events.every(event => inspectChrome(event, xhr).trusted);
        result.afterUntrusted = events.every(event => !inspectChrome(event, xhr).trusted);
        result.failed = result.failed || !result.ran || !result.once || !result.ordered;
      } catch (_) {
        result.failed = true;
      } finally {
        finish();
      }
    }, 0]));
    result.submitted = true;
  }

  function signal() {
    document.removeEventListener(XHR_EVENT_PROOF_EVENT, signal, true);
    if (!live || !xhrEventProofEnabled()) {
      return;
    }
    inSignal = true;
    try {
      flags.helpersData = true;
      flags.helpersNotProxy = true;
      createPage = pageFunction("dryqXhrProofCreate");
      dispatchPage = pageFunction("dryqXhrProofDispatch");
      inspectPage = pageFunction("dryqXhrProofInspect");
      if (!createPage || !dispatchPage || !inspectPage) {
        throw null;
      }
      const sendPage = (xhr, event) => Reflect.apply(dispatchPage, page,
        [Cu.waiveXrays(xhr), Cu.waiveXrays(event)]);
      const sendChrome = (xhr, event) => Reflect.apply(dispatch, xhr, [event]);
      for (const [label, pageCreate, pageDispatch] of [
        ["pagePage", true, true], ["chromePage", false, true],
        ["pageChrome", true, false], ["chromeChrome", false, false]]) {
        const xhr = new NativeXHR();
        instances.push(xhr);
        const event = pageCreate ? Reflect.apply(createPage, page, []) : new NativeEvent("readystatechange");
        cell(flags.cells[label], xhr, event, pageDispatch ? sendPage : sendChrome);
        if (label === "pageChrome") {
          // Re-dispatch the very same event from content to observe the dispatched-at-least-once reset.
          cell(flags.redispatch, xhr, event, sendPage);
        }
      }
      try {
        scheduleBoundDispatch();
      } catch (_) {
        flags.scheduled.failed = true;
        pending = false;
      }
      opened();
    } catch (_) {
      flags.invocationFailed = true;
    } finally {
      inSignal = false;
      if (!pending) {
        finish();
      }
    }
  }

  function stopProof() {
    if (!live) {
      return;
    }
    live = false;
    let complete = releaseResources();
    try {
      document.removeEventListener(XHR_EVENT_PROOF_EVENT, signal, true);
      const descriptor = Object.getOwnPropertyDescriptor(page, XHR_EVENT_PROOF_RESULT);
      flags.cleanup.descriptorPresent = Boolean(descriptor);
      flags.cleanup.identityMatches = Boolean(descriptor && typeof descriptor.get === "function" &&
        !Cu.isProxy(descriptor.get) && Cu.waiveXrays(descriptor.get) === installedResultGetter);
      flags.cleanup.flagsMatch = Boolean(descriptor && descriptor.configurable &&
        !descriptor.enumerable && descriptor.set === undefined);
      if (flags.cleanup.identityMatches && flags.cleanup.flagsMatch) {
        flags.cleanup.deleteAttempted = true;
        flags.cleanup.deleteReturned = Reflect.deleteProperty(page, XHR_EVENT_PROOF_RESULT);
      }
      flags.cleanup.descriptorGone = !Object.getOwnPropertyDescriptor(page, XHR_EVENT_PROOF_RESULT);
      complete = complete && flags.cleanup.descriptorGone;
    } catch (_) {
      complete = false;
    }
    flags.cleanupComplete = flags.cleanupComplete && complete;
    NativeXHR = NativeEvent = dispatch = add = remove = open = abort = nativeReadyState = null;
    createPage = dispatchPage = inspectPage = resultGetter = installedResultGetter = null;
    functionSlot = functionPrototype = dispatchOwner = dispatchSlot = null;
    bindSlot = timerSlot = clearTimerSlot = null;
    arraySlot = arrayOwner = arrayPrototype = forEachSlot = null;
    dispatchMetadata = forEachMetadata = null;
    document = documentKey = window = page = null;
  }

  try {
    resultGetter = Cu.exportFunction(() => {
      if (!live || !ready) {
        return null;
      }
      const destination = page;
      stopProof();
      writeXhrEventProof(flags);
      return Cu.cloneInto(flags, destination);
    }, page);
    Object.defineProperty(page, XHR_EVENT_PROOF_RESULT,
      { configurable: true, enumerable: false, get: resultGetter });
    const resultDescriptor = Object.getOwnPropertyDescriptor(page, XHR_EVENT_PROOF_RESULT);
    installedResultGetter = resultDescriptor && typeof resultDescriptor.get === "function" &&
      !Cu.isProxy(resultDescriptor.get) ? Cu.waiveXrays(resultDescriptor.get) : null;
    if (!installedResultGetter) {
      throw null;
    }
    document.addEventListener(XHR_EVENT_PROOF_EVENT, signal, true);
    xhrEventProofDocuments.add(Cu.getWeakReference(document));
    xhrEventProofRecords.set(documentKey, { stop: stopProof });
    xhrEventProofCount++;
    flags.installed = true;
  } catch (_) {
    flags.invocationFailed = true;
    stopProof();
    writeXhrEventProof(flags);
  }
}

function stopXhrEventProofs() {
  for (const reference of xhrEventProofDocuments) {
    try {
      const document = reference.get();
      const record = document && xhrEventProofRecords.get(Cu.waiveXrays(document));
      if (record) {
        record.stop();
      }
    } catch (_) { }
  }
  xhrEventProofDocuments.clear();
  xhrEventProofRecords = new WeakMap();
  xhrEventProofCount = 0;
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

function scriptletArguments(body) {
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
          args.push(field.value);
          from = next + 1;
          continue;
        }
      }
    }
    const field = readArgument(body, start, ",");
    args.push(field.value.trimEnd());
    from = field.end + 1;
  }
  return args;
}

function methodPredicate(pattern) {
  const negated = pattern.startsWith("!");
  const value = negated ? pattern.slice(1) : pattern;
  const parsed = parseFinitePattern(value);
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
  const predicate = methodPredicate(args[1] || "");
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

function parseFetch(args) {
  const properties = args.length === 2 ? args[1] : null;
  if (!properties) {
    return null;
  }
  const predicates = new Map();
  for (const token of properties.trim().split(/\s+/)) {
    const colon = token.indexOf(":");
    const property = colon < 0 ? "url" : token.slice(0, colon);
    if ((property !== "url" && property !== "method") || predicates.has(property) ||
        (colon >= 0 && token.indexOf(":", colon + 1) >= 0)) {
      return null;
    }
    // Inner quotes belong to the property value. Only the complete argument is unquoted.
    const predicate = methodPredicate(colon < 0 ? token : token.slice(colon + 1));
    if (!predicate || !hasPattern(predicate)) {
      return null;
    }
    predicates.set(property, predicate);
  }
  return { family: "fetch", predicates, key: "fetch:" + properties };
}

function parseFinitePattern(pattern) {
  const expression = /^\/(.+)\/([gimsu]*)$/.exec(pattern);
  if (!expression) {
    return pattern.length <= MAX_METHOD_PREDICATE_LENGTH ? { literal: pattern } : null;
  }

  const [, body, flags] = expression;
  if (body.length > MAX_METHOD_PREDICATE_LENGTH || (flags && flags !== "i")) {
    return null;
  }
  const branches = body.match(/(?:\\.|[^\\|])+/g) || [];
  const finite = /^\^?(?:(?![\\^$.*+?()\[\]{}|\/])[ -~]|\\[\\^$.*+?()\[\]{}|\/nrt-])+\$?$/;
  if (branches.length > MAX_REGEX_ALTERNATIVES || branches.join("|") !== body ||
      branches.some(branch => !finite.test(branch))) {
    return null;
  }
  return { regex: new RegExp(body, flags) };
}

function parseStorage(args, storage, trusted) {
  const name = args[1];
  if (args.length < 2 || args.length > 3 || !name || name.length > MAX_STORAGE_KEY_LENGTH) {
    return null;
  }

  const raw = args[2] || "";
  const value = raw === "emptyArr" ? "[]" : raw === "emptyObj" ? "{}" : raw;
  if (value.length > MAX_METHOD_PREDICATE_LENGTH || (trusted && /\$(?:now|currentDate|currentISODate)\$/.test(value))) {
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

function jsonPaths(text) {
  if (text === "") {
    return [];
  }
  // Only ASCII spaces separate paths; wildcard and array traversal operators are not literal names.
  const paths = text.split(/ +/);
  if (paths.length > MAX_JSON_PATHS_PER_LIST) {
    return null;
  }
  const parsed = [];
  for (const path of paths) {
    const segments = path.split(".");
    if (segments.length > MAX_JSON_PATH_DEPTH || segments.some(segment =>
        !segment || segment.length > MAX_JSON_PATH_SEGMENT_LENGTH ||
        !/^[A-Za-z0-9_$-]+$/.test(segment) || UNSAFE_JSON_NAMES.has(segment))) {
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
  const prunePaths = jsonPaths(args[1]);
  const requiredPaths = jsonPaths(args[2] || "");
  if (!prunePaths || !prunePaths.length || !requiredPaths) {
    return null;
  }
  const steps = prunePaths.concat(requiredPaths).reduce((total, path) => total + path.length, 0);
  return { family: "jsonPrune", prunePaths, requiredPaths, steps,
    key: "jsonPrune:" + JSON.stringify(args.slice(1)) };
}

function parseAction(body, exception, trustedSource) {
  if (exception && !body.trim()) {
    return { family: "all", broad: true };
  }
  const args = scriptletArguments(body);
  const token = (args[0] || "").replace(/\.js$/, "");
  if (WINDOW_OPEN_ALIASES.has(token)) {
    const predicate = methodPredicate(args[1] || "");
    if (args.length > 2 || !predicate || predicate.literal === "debug") {
      return null;
    }
    return Object.assign(predicate, { family: "popup", key: "open:" + JSON.stringify(args.slice(1)) });
  }
  if (TIMER_METHODS.has(token)) {
    return parseTimer(args, TIMER_METHODS.get(token));
  }
  if (TIMER_ADJUSTMENTS.has(token)) {
    return parseTimerAdjustment(args, TIMER_ADJUSTMENTS.get(token));
  }
  if (token === "rmnt" || token === "remove-node-text") {
    const nodeName = args[1] || "";
    const text = parseFinitePattern(args[2] || "");
    if (args.length !== 3 || !text || !hasPattern(text) || !/^(?:script|style)$/i.test(nodeName)) {
      return null;
    }
    return Object.assign(text, { family: "text", nodeName: nodeName.toUpperCase(),
      key: "text:" + JSON.stringify(args.slice(1)) });
  }
  if (token === "set-attr") {
    const attribute = AttributeScriptlets.parse(args.slice(1));
    return attribute ? Object.assign(attribute, { family: "attribute",
      key: "attribute:" + JSON.stringify(args.slice(1)) }) : null;
  }
  if (token === "remove-attr" || token === "ra") {
    const attribute = AttributeScriptlets.parseRemoval(args.slice(1));
    return attribute ? Object.assign(attribute, { family: "attribute",
      key: "remove-attribute:" + JSON.stringify(args.slice(1)) }) : null;
  }
  if (token === "prevent-fetch" || token === "no-fetch-if") {
    return parseFetch(args);
  }
  if (token === "json-prune") {
    return parseJsonPrune(args);
  }
  if (LISTENER_ALIASES.has(token)) {
    const eventType = parseFinitePattern(args[1] || "");
    const handler = parseFinitePattern(args[2] || "");
    if (args.length > 3 || !eventType || !handler) {
      return null;
    }
    return { family: "listener", eventType, handler, key: "listener:" + JSON.stringify(args.slice(1)) };
  }
  if (STORAGE_METHODS.has(token)) {
    return parseStorage(args, STORAGE_METHODS.get(token), false);
  }
  if (TRUSTED_STORAGE_METHODS.has(token)) {
    return trustedSource || exception ? parseStorage(args, TRUSTED_STORAGE_METHODS.get(token), true) : null;
  }
  if (CURRENT_SCRIPT_ALIASES.has(token)) {
    const target = args[1] || "";
    const documentProperty = target.startsWith("document.");
    const name = documentProperty ? target.slice("document.".length) : target;
    const pattern = parseFinitePattern(args[2] || "");
    if (args.length !== 3 || !pattern || !hasPattern(pattern) ||
        (documentProperty ? !CURRENT_DOCUMENT_METHODS.has(name) : !validPropertyName(name))) {
      return null;
    }
    return Object.assign(pattern, { family: "currentScriptAbort", target, name, documentProperty,
      key: "current-script:" + JSON.stringify(args.slice(1)) });
  }
  if (PROPERTY_ABORTS.has(token)) {
    const name = args[1];
    if (args.length !== 2 || !validPropertyName(name)) {
      return null;
    }
    const operation = PROPERTY_ABORTS.get(token);
    return { family: "propertyAbort", name, operation, key: "abort:" + operation + ":" + name };
  }
  const segments = (args[1] || "").split(".");
  if (args.length !== 3 || !["set-constant", "set"].includes(token) || segments.length > 3 ||
      !segments.every(validPropertyName)) {
    return null;
  }

  const valueToken = args[2];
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
  return { family: "constant", name: args[1], root: segments.length > 1 ? segments[0] : null,
           leaf: segments.length > 1 ? segments[segments.length - 1] : null,
           intermediate: segments.length === 3 ? segments[1] : null,
           value, container, callable, key: "set:" + args[1] + ":" + valueToken };
}

function parse(source, trustedSource) {
  const match = /^([^#]*)(#@?#)\+js\((.*)\)$/.exec(source);
  if (!match || match[3].length > MAX_SCRIPTLET_ARGUMENT_TEXT_LENGTH) {
    return null;
  }
  const exception = match[2] === "#@#";
  const global = match[1] === "";
  const action = parseAction(match[3], exception, trustedSource);
  if (!action || (global && !exception)) {
    return null;
  }
  if (global) {
    return Object.assign(action, { positive: [], negative: [], exception, global });
  }

  const scopeText = match[1];
  const scopes = scopeText.split(",", MAX_DOMAINS + 1);
  if (scopes.length > MAX_DOMAINS) {
    return Object.assign(action, { limit: true, exception, hasNegative: /(?:^|,)\s*~/.test(scopeText) });
  }
  const positive = [];
  const negative = [];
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
  if (exception && !positive.length) {
    return null;
  }
  return Object.assign(action, { positive, negative, exception, hasNegative: negative.length !== 0 });
}

function compile(sources, trustedSource = false) {
  const candidates = [];
  const counts = new Map();
  const withheldExceptions = new Map();
  const limitedLines = [];
  for (const source of sources) {
    const rule = parse(source.text, trustedSource);
    if (!rule) {
      continue;
    }
    const count = counts.get(rule.family) || 0;
    if (!rule.limit && count < MAX_RULES_PER_FAMILY) {
      counts.set(rule.family, count + 1);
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
  for (const { rule, line } of candidates) {
    const withheld = withheldExceptions.get(rule.family);
    // A discarded positive rule does not invalidate unrelated scriptlets.
    if (withheldExceptions.has("all") || withheld === null || (withheld && withheld.has(rule.key))) {
      limitedLines.push(line);
    } else {
      rules.push(rule);
      acceptedLines.push(line);
    }
  }
  return { rules, acceptedLines, limitedLines };
}

function constantForPage(rule, page) {
  if (rule.callable) {
    const invoke = CALLABLES.get(rule.callable);
    // Export one page-owned wrapper per property without passing website input.
    return Cu.exportFunction(() => invoke(), page);
  }
  return rule.container ? Cu.cloneInto(rule.container === "array" ? [] : {}, page) : rule.value;
}

const MAX_CHAIN_PROTOTYPES = 8;

function chainLeafDescriptor(target, name) {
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

function attachChainLeaves(slot, page, rules) {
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
        // Different constants cannot both own the same property. Keep the
        // earlier installation and do not claim the conflicting chain.
        if (shared.rule.container !== rule.container || shared.rule.callable !== rule.callable ||
            !Object.is(shared.rule.value, rule.value)) {
          continue;
        }
        shared.references++;
        slot.leaves.push({ shared });
        continue;
      }
      const eligible = chainLeafDescriptor(slot.value, rule.leaf);
      if (!eligible || slot.leaves.some(record => record.name === rule.leaf)) {
        continue;
      }
      const previous = eligible.descriptor;
      const value = constantForPage(rule, page);
      if (previous && previous.value !== null && previous.value !== undefined && value !== null &&
          value !== undefined && typeof previous.value !== typeof value) {
        continue;
      }
      const leaf = { target: eligible.target, name: rule.leaf, value: previous ? previous.value : undefined,
        previous: previous ? { enumerable: previous.enumerable, writable: previous.writable } : null, assigned: false };
      const getter = Cu.exportFunction(() => {
        refreshChainOwnership(leaf);
        return leaf.surrendered ? leaf.value : value;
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
        if (value !== null && value !== undefined && assigned !== null && assigned !== undefined &&
            typeof assigned !== typeof value) {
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
  for (const [name, children] of branches) {
    try {
      const eligible = chainLeafDescriptor(slot.value, name);
      if (!eligible) {
        continue;
      }
      const current = eligible.descriptor && eligible.descriptor.value;
      if (current !== null && typeof current === "object" && !Cu.isProxy(current) &&
          Cu.getClassName(current, true) === "Object") {
        const view = { view: true, value: current, budget: slot.budget, leaves: [] };
        attachChainLeaves(view, page, children);
        slot.leaves.push(view);
        continue;
      }
      const child = installConstantChain(page, name, children, eligible.target, slot.budget, eligible.descriptor);
      if (child) {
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
    if (slot.surrendered) {
      return;
    }
    if (++budget.assignments >= MAX_CHAIN_ASSIGNMENTS) {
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

function wrapPageMethod(page, name, apply, target = page) {
  const previous = Object.getOwnPropertyDescriptor(target, name);
  if (previous && (!previous.configurable || !Object.prototype.hasOwnProperty.call(previous, "value"))) {
    return null;
  }
  const original = previous ? previous.value : target[name];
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

function preventWindowOpen(page, rules) {
  const blockAll = rules.some(rule => !hasPattern(rule));
  return wrapPageMethod(page, "open", (original, receiver, args) => {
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

function preventEventListeners(page, rules) {
  const active = rules.filter(rule => hasPattern(rule.eventType) || hasPattern(rule.handler));
  const eventTarget = page.EventTarget && page.EventTarget.prototype;
  const nativeRemove = eventTarget && Object.getOwnPropertyDescriptor(eventTarget, "removeEventListener");
  if (!active.length || !nativeRemove || typeof nativeRemove.value !== "function") {
    return [];
  }
  const block = (original, receiver, args) => {
    const [type, handler] = args;
    if (typeof type === "string" && typeof handler === "function") {
      const matching = active.filter(({ eventType }) => !hasPattern(eventType) ||
        ((!eventType.regex || type.length <= MAX_CALLBACK_SOURCE_LENGTH) && patternMatches(eventType, type, true)));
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

  const name = "addEventListener";
  const owners = [eventTarget, page.document, page];
  return owners.filter(owner => owner && Object.prototype.hasOwnProperty.call(owner, name))
    .map(owner => wrapPageMethod(page, name, block, owner)).filter(Boolean);
}

function fetchMethod(options, objectPrototype) {
  if (options === undefined || options === null) {
    return { method: undefined };
  }
  if (typeof options !== "object" || Cu.isProxy(options) || Cu.getClassName(options, true) !== "Object") {
    return null;
  }
  const init = Cu.waiveXrays(options);
  const prototype = Object.getPrototypeOf(init);
  if (prototype !== null && prototype !== objectPrototype) {
    return null;
  }

  let method;
  for (const key of FETCH_INIT_KEYS) {
    // Exotic options, including inherited RequestInit properties, keep native fetch behavior.
    if (prototype && Object.getOwnPropertyDescriptor(prototype, key)) {
      return null;
    }
    const descriptor = Object.getOwnPropertyDescriptor(init, key);
    if (!descriptor) {
      continue;
    }
    if (key !== "method" || typeof descriptor.value !== "string") {
      return null;
    }
    method = descriptor.value;
  }
  return { method };
}

function fetchMatches(rule, url, method) {
  let matched = false;
  for (const [property, predicate] of rule.predicates) {
    const value = property === "url" ? url : method;
    if (value === undefined) {
      continue;
    }
    if ((predicate.regex && value.length > MAX_FETCH_URL_LENGTH) ||
        patternMatches(predicate, value) === predicate.negated) {
      return false;
    }
    matched = true;
  }
  return matched;
}

function preventFetch(page, rules) {
  const { Request, Response, Promise, Object: PageObject } = page;
  if (typeof Request !== "function" || typeof Response !== "function" || !Promise || !PageObject) {
    return null;
  }
  const objectPrototype = Cu.waiveXrays(PageObject.prototype);
  const resolve = Promise.resolve;
  const headers = Cu.waiveXrays(Cu.cloneInto({ "content-length": "0" }, page));
  Object.setPrototypeOf(headers, null);
  const responseInit = Cu.waiveXrays(Cu.cloneInto({}, page));
  Object.setPrototypeOf(responseInit, null);
  responseInit.headers = headers;

  return wrapPageMethod(page, "fetch", (original, receiver, args) => {
    const [url, options] = args;
    if (typeof url === "string" && url.length <= MAX_FETCH_URL_LENGTH && args.length <= 2) {
      try {
        const ownCall = receiver === undefined || Cu.waiveXrays(receiver) === page;
        const details = ownCall ? fetchMethod(options, objectPrototype) : null;
        if (details && rules.some(rule => fetchMatches(rule, url, details.method))) {
          // Let the browser validate the URL and method before substituting the response.
          if (details.method === undefined) {
            new Request(url);
          } else {
            const requestInit = Cu.waiveXrays(Cu.cloneInto({ method: details.method }, page));
            Object.setPrototypeOf(requestInit, null);
            new Request(url, requestInit);
          }
          const response = new Response("", responseInit);
          Object.defineProperties(Cu.waiveXrays(response), {
            url: { value: url },
            statusText: { value: "OK" },
          });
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

function pruneJSON(page, rules) {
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
  return wrapPageMethod(page, "parse", (original, receiver, args) => {
    // The original call owns argument conversion, receiver handling, reviver calls and exceptions.
    const result = Reflect.apply(original, receiver, args);
    if (generation !== jsonPruneGeneration || typeof args[0] !== "string" ||
        args[0].length > MAX_JSON_PARSE_TEXT_LENGTH || args.length > 2 || args[1] !== undefined ||
        result === null || typeof result !== "object") {
      return result;
    }
    try {
      let remaining = MAX_JSON_DESCRIPTOR_STEPS;
      for (const rule of rules) {
        // Reserve the entire rule before mutating, so the step budget cannot interrupt its deletions.
        if (rule.steps > remaining) {
          break;
        }
        remaining -= rule.steps;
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

function currentScriptText(document, work) {
  const script = document.currentScript;
  if (!script || script.ownerDocument !== document || script.namespaceURI !== "http://www.w3.org/1999/xhtml" ||
      script.localName !== "script" || script.hasAttribute("src")) {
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

function installCurrentScriptAborts(page, document, signal, rules, records) {
  const grouped = new Map();
  for (const rule of rules) {
    if (grouped.has(rule.target)) {
      grouped.get(rule.target).push(rule);
    } else {
      grouped.set(rule.target, [rule]);
    }
  }
  const installedGeneration = currentScriptGeneration;
  const work = { checks: MAX_CURRENT_SCRIPT_CHECKS, text: MAX_CURRENT_SCRIPT_TOTAL_TEXT,
    patterns: MAX_CURRENT_SCRIPT_PATTERN_WORK };
  for (const group of grouped.values()) {
    const { name, documentProperty } = group[0];
    const target = documentProperty ? Cu.waiveXrays(document) : page;
    if (records.some(record => (record.target || page) === target && record.name === name)) {
      continue;
    }
    try {
      const current = currentScriptProperty(target, name, documentProperty);
      if (!current) {
        continue;
      }
      const { descriptor, inherited } = current;
      let value = descriptor ? descriptor.value : undefined;
      let assigned = false;
      function validate() {
        if (installedGeneration !== currentScriptGeneration || work.checks === 0 || work.text === 0) {
          return;
        }
        work.checks--;
        let text;
        try {
          text = currentScriptText(document, work);
        } catch (_) {
          return;
        }
        if (text === null) {
          return;
        }
        const cost = Math.max(1, text.length) * group.length;
        if (cost > work.patterns) {
          return;
        }
        work.patterns -= cost;
        if (group.some(rule => patternMatches(rule, text))) {
          signal.throwError();
        }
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
      records.push({ target, name, stop() {
        const owned = Object.getOwnPropertyDescriptor(target, name);
        if (!owned || !owned.configurable || owned.enumerable !== enumerable || owned.get !== get || owned.set !== set) {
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

function clear() {
  // A page may retain a wrapper after its owned method descriptor has been restored or replaced.
  jsonPruneGeneration++;
  currentScriptGeneration++;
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
    // Use the unwaived content window and its native Storage methods.
    const storage = window[rule.storage];
    const native = window.Storage.prototype;
    if (rule.remove) {
      Reflect.apply(native.removeItem, storage, [rule.name]);
    } else if (Reflect.apply(native.getItem, storage, [rule.name]) !== rule.value) {
      Reflect.apply(native.setItem, storage, [rule.name, rule.value]);
    }
  } catch (error) {
    // Browsers can deny storage access for an otherwise eligible origin.
  }
}

const observer = {
  observe(subject) {
    try { installXhrEventProof(subject); } catch (_) { }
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
        const positive = rule.global || rule.positive.some(domain => keys.has(domain));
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
      const popupRules = applicable.filter(rule => rule.family === "popup");
      if (popupRules.length) {
        const popup = preventWindowOpen(page, popupRules);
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
      const textRules = applicable.filter(rule => rule.family === "text");
      if (textRules.length) {
        const stop = NodeTextScriptlets.start(document, textRules);
        if (stop) {
          records.push({ stop });
        }
      }
      const attributeRules = applicable.filter(rule => rule.family === "attribute");
      if (attributeRules.length) {
        const stop = AttributeScriptlets.start(document, attributeRules);
        if (stop) {
          records.push({ stop });
        }
      }
      const fetchRules = applicable.filter(rule => rule.family === "fetch");
      if (fetchRules.length) {
        const fetch = preventFetch(page, fetchRules);
        if (fetch) {
          records.push(fetch);
        }
      }
      const jsonRules = applicable.filter(rule => rule.family === "jsonPrune");
      if (jsonRules.length) {
        try {
          const json = pruneJSON(page, jsonRules);
          if (json) {
            records.push(json);
          }
        } catch (_) {
          // An inaccessible JSON slot does not prevent independent scriptlets from installing.
        }
      }
      const listenerRules = applicable.filter(rule => rule.family === "listener");
      if (listenerRules.length) {
        records.push(...preventEventListeners(page, listenerRules));
      }
      const abortRules = applicable.filter(rule => rule.family === "propertyAbort");
      const currentScriptRules = applicable.filter(rule => rule.family === "currentScriptAbort");
      if (abortRules.length || currentScriptRules.length) {
        const signal = scriptAbortSignal(page, window);
        if (signal) {
          const before = records.length;
          if (abortRules.length) {
            installPropertyAborts(page, signal, abortRules, records);
          }
          if (currentScriptRules.length) {
            installCurrentScriptAborts(page, document, signal, currentScriptRules, records);
          }
          if (records.length !== before) {
            records.push(signal.listen());
          }
        }
      }
      const chains = new Map();
      const simpleNames = new Set(applicable.filter(rule => rule.family === "constant" && !rule.root)
        .map(rule => rule.name));
      for (const rule of applicable) {
        if (rule.family === "constant" && rule.root && !simpleNames.has(rule.root)) {
          if (!chains.has(rule.root)) {
            chains.set(rule.root, []);
          }
          chains.get(rule.root).push(rule);
        }
      }
      for (const [name, rules] of chains) {
        try {
          const slot = installConstantChain(page, name, rules);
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

function replace(rules, sourceDigest = null) {
  clear();
  active = rules || [];
  trustedDigest = sourceDigest;
  const entity = domain => domain.endsWith(HostnameScopes.entitySuffix);
  hasEntityScopes = active.some(rule => rule.positive.some(entity) || rule.negative.some(entity));
  // Existing documents are intentionally not revisited after a rule replacement.
}

function revokeTrust() {
  trustedDigest = null;
}

function stop() {
  active = [];
  stopXhrEventProofs();
  revokeTrust();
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

var ScriptletFilters = Object.freeze({ compile, configuredTrustDigest, replace, revokeTrust, start, stop });
