// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["ScriptletFilters"];

const { classes: Cc, interfaces: Ci, utils: Cu } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
const { HostnameScopes } = Cu.import("chrome://dromyuq/content/hostname-scopes.jsm", {});
const { NodeTextScriptlets } = Cu.import("chrome://dromyuq/content/node-text-scriptlets.jsm", {});
const { XHRScriptlets } = Cu.import("chrome://dromyuq/content/xhr-scriptlets.jsm", {});
const DOCUMENT_TOPIC = "document-element-inserted";
const MAX_RULES_PER_FAMILY = 128;
const MAX_DOMAINS = 16;
const MAX_METHOD_PREDICATE_LENGTH = 128;
const MAX_SCRIPTLET_ARGUMENT_TEXT_LENGTH = 4096;
const MAX_REGEX_ALTERNATIVES = 16;
const MAX_CALLBACK_SOURCE_LENGTH = 16 * 1024;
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
const MAX_DOCUMENTS = 128;
const MAX_INTEGER_MAGNITUDE = 0x7FFF;
const MAX_CHAIN_ASSIGNMENTS = 64;
const MAX_STORAGE_KEY_LENGTH = 256;
const STORAGE_METHODS = new Map([
  ["set-local-storage-item", "localStorage"],
  ["set-session-storage-item", "sessionStorage"],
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
let hasEntityScopes = false;
let registered = false;
let documents = new Set();
let owned = new WeakMap();
let seen = new WeakSet();
let jsonPruneGeneration = 0;
let xhrDiagnostic = null;
let xhrDiagnosticRemaining = 256;
const XHR_GLOBAL_PROOF_TOPIC = "content-document-global-created";
const XHR_GLOBAL_PROOF_EVENT = "dromyuq-xhr-native-proof";
const MAX_XHR_PROOF_OWNERS = 32;
const MAX_XHR_PROOF_SIGNALS = 4;
let xhrGlobalProofRegistered = false;
let xhrGlobalProofCache = new WeakMap();
let xhrGlobalProofByPrototype = new WeakMap();
let xhrGlobalProofByDocument = new WeakMap();
let xhrGlobalProofByInner = new Map();
let xhrGlobalProofOwners = new Set();
let xhrGlobalProofDocuments = new Set();
let xhrGlobalProofSignals = new WeakMap();
let xhrGlobalProofLastOwner = null;
let xhrGlobalProofLastContext = null;
let xhrGlobalProofCaptures = 0;
let xhrGlobalProofAttachments = 0;

function xhrCheckpoint(label, flags) {
  if (!xhrDiagnostic || xhrDiagnosticRemaining === 0) {
    return;
  }
  xhrDiagnosticRemaining--;
  try {
    xhrDiagnostic("xhr-checkpoint " + label + " " + JSON.stringify(flags));
  } catch (_) {
    // Diagnostic output never changes the original browser path.
  }
}

function xhrProofSweep(references) {
  for (const reference of references) {
    if (!reference.get()) {
      references.delete(reference);
    }
  }
}

function xhrProofView(window) {
  const nativePrototype = window.XMLHttpRequest.prototype;
  const prototype = Cu.waiveXrays(nativePrototype);
  const owner = Cu.waiveXrays(Cu.getGlobalForObject(prototype));
  const methods = {};
  let nativeSourceMatches = true;
  for (const name of ["open", "send", "abort"]) {
    const descriptor = Object.getOwnPropertyDescriptor(prototype, name);
    const data = Boolean(descriptor && Object.prototype.hasOwnProperty.call(descriptor, "value"));
    const callable = data && typeof descriptor.value === "function";
    const proxy = callable && Cu.isProxy(descriptor.value);
    const value = callable && !proxy ? Cu.waiveXrays(descriptor.value) : null;
    methods[name] = { data, callable, proxy, value };
    const intrinsic = Object.getOwnPropertyDescriptor(nativePrototype, name);
    nativeSourceMatches = nativeSourceMatches && Boolean(value && intrinsic &&
      typeof intrinsic.value === "function" && !Cu.isProxy(intrinsic.value) &&
      Function.prototype.toString.call(value) === Function.prototype.toString.call(intrinsic.value));
  }
  let document = null;
  let inner = null;
  let initialBlank = false;
  try {
    const nativeDocument = window.document;
    document = nativeDocument ? Cu.waiveXrays(nativeDocument) : null;
    initialBlank = Boolean(nativeDocument && nativeDocument.documentURI === "about:blank");
  }
  catch (_) { }
  try {
    const utils = window.QueryInterface(Ci.nsIInterfaceRequestor).getInterface(Ci.nsIDOMWindowUtils);
    const value = utils.currentInnerWindowID;
    if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
      inner = value;
    }
  } catch (_) { }
  return { prototype, owner, methods, nativeSourceMatches, document, inner, initialBlank };
}

function xhrProofReferent(reference) {
  const value = reference && reference.get();
  return value ? Cu.waiveXrays(value) : null;
}

function xhrProofSnapshot(view, initialBlank) {
  return { prototype: view.prototype, open: view.methods.open.value, send: view.methods.send.value,
    abort: view.methods.abort.value, inner: view.inner, initialBlank,
    document: view.document ? Cu.getWeakReference(view.document) : null };
}

function xhrProofContext(view, repeated, label, document = null) {
  const ownerEntry = xhrGlobalProofCache.get(view.owner);
  const ownerPrototype = xhrProofReferent(ownerEntry && ownerEntry.prototype);
  const firstOwner = ownerPrototype && xhrGlobalProofByPrototype.get(ownerPrototype);
  const prototypeEntry = xhrGlobalProofByPrototype.get(view.prototype);
  const documentEntry = view.document && xhrGlobalProofByDocument.get(view.document);
  const innerPrototype = view.inner !== null ? xhrProofReferent(xhrGlobalProofByInner.get(view.inner)) : null;
  const innerEntry = innerPrototype && xhrGlobalProofByPrototype.get(innerPrototype);
  const last = xhrGlobalProofLastContext;
  const sameMethods = entry => Boolean(entry && entry.open === view.methods.open.value &&
    entry.send === view.methods.send.value && entry.abort === view.methods.abort.value);
  xhrCheckpoint(label + "-context", { documentAvailable: Boolean(view.document), innerAvailable: view.inner !== null,
    repeatedOwner: view.owner === repeated.owner,
    repeatedDocument: Boolean(view.document && view.document === repeated.document),
    repeatedInner: view.inner !== null && view.inner === repeated.inner,
    repeatedPrototype: view.prototype === repeated.prototype,
    repeatedOpen: Boolean(view.methods.open.value && view.methods.open.value === repeated.methods.open.value),
    repeatedSend: Boolean(view.methods.send.value && view.methods.send.value === repeated.methods.send.value),
    repeatedAbort: Boolean(view.methods.abort.value && view.methods.abort.value === repeated.methods.abort.value),
    subjectDocumentSame: Boolean(document && Cu.waiveXrays(document) === view.document),
    firstOwnerLive: Boolean(firstOwner), firstOwnerBlank: Boolean(firstOwner && firstOwner.initialBlank),
    firstOwnerDocumentSame: Boolean(firstOwner && xhrProofReferent(firstOwner.document) === view.document),
    firstOwnerInnerSame: Boolean(firstOwner && view.inner !== null && firstOwner.inner === view.inner),
    firstOwnerMethodsSame: sameMethods(firstOwner),
    prototypeCaptured: Boolean(prototypeEntry), prototypeMethodsSame: sameMethods(prototypeEntry),
    documentCaptured: Boolean(documentEntry), documentMethodsSame: sameMethods(documentEntry),
    documentPrototypeSame: Boolean(documentEntry && documentEntry.prototype === view.prototype),
    documentInnerSame: Boolean(documentEntry && view.inner !== null && documentEntry.inner === view.inner),
    innerCaptured: Boolean(innerEntry), innerFirstBlank: Boolean(innerEntry && innerEntry.initialBlank),
    innerPrototypeSame: Boolean(innerEntry && innerEntry.prototype === view.prototype),
    innerMethodsSame: sameMethods(innerEntry),
    lastDocumentSame: Boolean(last && xhrProofReferent(last.document) === view.document),
    lastPrototypeSame: Boolean(last && xhrProofReferent(last.prototype) === view.prototype),
    lastInnerSame: Boolean(last && view.inner !== null && last.inner === view.inner) });
}

function xhrProofCompare(window, document, label) {
  try {
    if (window.top !== window) {
      return;
    }
    const uri = document.nodePrincipal.URI;
    const initialBlank = document.documentURI === "about:blank";
    if (!initialBlank && (!uri || (uri.scheme !== "http" && uri.scheme !== "https"))) {
      return;
    }
    const view = xhrProofView(window);
    const repeated = xhrProofView(window);
    const ownerEntry = xhrGlobalProofCache.get(view.owner);
    const ownerPrototype = xhrProofReferent(ownerEntry && ownerEntry.prototype);
    const early = ownerPrototype && xhrGlobalProofByPrototype.get(ownerPrototype);
    const last = xhrGlobalProofLastOwner && xhrGlobalProofLastOwner.get();
    xhrCheckpoint(label, { capturedOwner: Boolean(ownerEntry), initialBlank,
      lastCreatedOwner: Boolean(last && Cu.waiveXrays(last) === view.owner),
      prototypeSame: Boolean(early && early.prototype === view.prototype),
      openSame: Boolean(early && early.open === view.methods.open.value),
      sendSame: Boolean(early && early.send === view.methods.send.value),
      abortSame: Boolean(early && early.abort === view.methods.abort.value),
      openData: view.methods.open.data, openCallable: view.methods.open.callable,
      openProxy: view.methods.open.proxy, nativeSourceMatches: view.nativeSourceMatches });
    xhrProofContext(view, repeated, label, document);
    const documentKey = Cu.waiveXrays(document);
    if (!xhrGlobalProofSignals.has(documentKey)) {
      xhrProofSweep(xhrGlobalProofDocuments);
      if (xhrGlobalProofAttachments < MAX_XHR_PROOF_OWNERS) {
        const reference = Cu.getWeakReference(document);
        document.addEventListener(XHR_GLOBAL_PROOF_EVENT, xhrProofPageSignal, true);
        xhrGlobalProofDocuments.add(reference);
        xhrGlobalProofSignals.set(documentKey, MAX_XHR_PROOF_SIGNALS);
        xhrGlobalProofAttachments++;
      }
    }
  } catch (_) {
    xhrCheckpoint(label + "-throw", { threw: true });
  }
}

const xhrProofPageSignal = {
  handleEvent(event) {
    // The target is our native Document registration; no event detail, page data or principal is consumed.
    const document = event.currentTarget;
    const documentKey = Cu.waiveXrays(document);
    const remaining = xhrGlobalProofSignals.get(documentKey) || 0;
    if (remaining === 0) {
      document.removeEventListener(XHR_GLOBAL_PROOF_EVENT, xhrProofPageSignal, true);
      return;
    }
    xhrGlobalProofSignals.set(documentKey, remaining - 1);
    if (remaining === 1) {
      document.removeEventListener(XHR_GLOBAL_PROOF_EVENT, xhrProofPageSignal, true);
    }
    xhrProofCompare(document.defaultView, document, "global-proof-page");
  }
};

const xhrProofGlobalObserver = {
  observe(subject) {
    try {
      const window = subject.QueryInterface(Ci.nsIDOMWindow);
      if (window.top !== window) {
        return;
      }
      const view = xhrProofView(window);
      const repeated = xhrProofView(window);
      const knownOwner = xhrGlobalProofCache.has(view.owner);
      xhrProofSweep(xhrGlobalProofOwners);
      const capacity = xhrGlobalProofCaptures < MAX_XHR_PROOF_OWNERS;
      const complete = ["open", "send", "abort"].every(name => Boolean(view.methods[name].value));
      if (capacity && complete) {
        const initialBlank = view.initialBlank;
        const snapshot = xhrProofSnapshot(view, initialBlank);
        const prototype = Cu.getWeakReference(view.prototype);
        if (!xhrGlobalProofByPrototype.has(view.prototype)) {
          xhrGlobalProofByPrototype.set(view.prototype, snapshot);
        }
        if (view.document && !xhrGlobalProofByDocument.has(view.document)) {
          xhrGlobalProofByDocument.set(view.document, snapshot);
        }
        if (view.inner !== null && !xhrGlobalProofByInner.has(view.inner)) {
          xhrGlobalProofByInner.set(view.inner, prototype);
        }
        if (!knownOwner) {
          const reference = Cu.getWeakReference(view.owner);
          xhrGlobalProofCache.set(view.owner, { prototype });
          xhrGlobalProofOwners.add(reference);
          xhrGlobalProofLastOwner = reference;
        }
        xhrGlobalProofLastContext = { prototype, document: snapshot.document, inner: view.inner };
        xhrGlobalProofCaptures++;
      }
      xhrCheckpoint("global-proof-created", { knownOwner, capacity, complete,
        initialBlank: view.initialBlank, nativeSourceMatches: view.nativeSourceMatches,
        cached: xhrGlobalProofCache.has(view.owner) });
      xhrProofContext(view, repeated, "global-proof-created", view.document);
    } catch (_) {
      xhrCheckpoint("global-proof-created-throw", { threw: true });
    }
  }
};

function stopXHRGlobalProof() {
  if (xhrGlobalProofRegistered) {
    try { Services.obs.removeObserver(xhrProofGlobalObserver, XHR_GLOBAL_PROOF_TOPIC); }
    catch (_) { }
    xhrGlobalProofRegistered = false;
  }
  for (const reference of xhrGlobalProofDocuments) {
    try {
      const document = reference.get();
      if (document) {
        document.removeEventListener(XHR_GLOBAL_PROOF_EVENT, xhrProofPageSignal, true);
      }
    } catch (_) { }
  }
  xhrGlobalProofCache = new WeakMap();
  xhrGlobalProofByPrototype = new WeakMap();
  xhrGlobalProofByDocument = new WeakMap();
  xhrGlobalProofByInner.clear();
  xhrGlobalProofOwners.clear();
  xhrGlobalProofDocuments.clear();
  xhrGlobalProofSignals = new WeakMap();
  xhrGlobalProofLastOwner = null;
  xhrGlobalProofLastContext = null;
  xhrGlobalProofCaptures = 0;
  xhrGlobalProofAttachments = 0;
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

function parseStorage(args, storage) {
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
  if (!STORAGE_VALUES.has(comparable) &&
      !(/^-?\d+$/.test(comparable) && Math.abs(Number(comparable)) <= MAX_INTEGER_MAGNITUDE)) {
    return null;
  }

  const remove = value === "$remove$";
  if (remove && /^\/.+\/[gimsu]*$/.test(name)) {
    return null;
  }
  return { family: "storage", storage, name, value, remove,
           key: "storage:" + storage + ":" + JSON.stringify(args.slice(1)) };
}

function validPropertyName(name) {
  return typeof name === "string" && /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/.test(name) && !RESERVED.has(name);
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

function parseAction(body, exception) {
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
  if (token === "rmnt" || token === "remove-node-text") {
    const nodeName = args[1] || "";
    const text = parseFinitePattern(args[2] || "");
    if (args.length !== 3 || !text || !hasPattern(text) || !/^(?:script|style)$/i.test(nodeName)) {
      return null;
    }
    return Object.assign(text, { family: "text", nodeName: nodeName.toUpperCase(),
      key: "text:" + JSON.stringify(args.slice(1)) });
  }
  if (token === "prevent-fetch" || token === "no-fetch-if") {
    return parseFetch(args);
  }
  if (token === "prevent-xhr" || token === "no-xhr-if") {
    const request = parseFetch(args);
    xhrCheckpoint("parse", { accepted: Boolean(request), argumentShape: args.length === 2,
      url: Boolean(request && request.predicates.has("url")), method: Boolean(request && request.predicates.has("method")),
      urlRegex: Boolean(request && request.predicates.get("url") && request.predicates.get("url").regex),
      methodRegex: Boolean(request && request.predicates.get("method") && request.predicates.get("method").regex) });
    return request ? Object.assign(request, { family: "xhr", key: "xhr:" + args[1] }) : null;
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
    return parseStorage(args, STORAGE_METHODS.get(token));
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
  if (args.length !== 3 || !["set-constant", "set"].includes(token) || segments.length > 2 ||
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
  return { family: "constant", name: args[1], root: segments.length === 2 ? segments[0] : null,
           leaf: segments.length === 2 ? segments[1] : null,
           value, container, callable, key: "set:" + args[1] + ":" + valueToken };
}

function parse(source) {
  const match = /^([^#]*)(#@?#)\+js\((.*)\)$/.exec(source);
  if (!match || match[3].length > MAX_SCRIPTLET_ARGUMENT_TEXT_LENGTH) {
    return null;
  }
  const exception = match[2] === "#@#";
  const global = match[1] === "";
  const action = parseAction(match[3], exception);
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

function compile(sources) {
  const candidates = [];
  const counts = new Map();
  const withheldExceptions = new Map();
  const limitedLines = [];
  for (const source of sources) {
    const rule = parse(source.text);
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
      restoreChainProperty(leaf);
    } catch (error) {
      // Page-owned changes to a leaf do not prevent cleaning its siblings.
    }
  }
  slot.leaves.length = 0;
}

function attachChainLeaves(slot, page, rules) {
  for (const rule of rules) {
    try {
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
      slot.leaves.push(leaf);
    } catch (error) {
      // Inaccessible, exotic and Proxy targets keep their original properties.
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

function installConstantChain(page, name, rules) {
  const previous = Object.getOwnPropertyDescriptor(page, name);
  if ((!previous && inheritedChainName(page, name)) || (previous && (!previous.configurable || !previous.writable ||
      !Object.prototype.hasOwnProperty.call(previous, "value") || typeof previous.value === "function"))) {
    return null;
  }
  const slot = { chain: true, target: page, name, value: previous ? previous.value : undefined,
    previous: previous ? { enumerable: previous.enumerable, writable: previous.writable } : null,
    assigned: false, assignments: 0, leaves: [] };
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
    if (++slot.assignments >= MAX_CHAIN_ASSIGNMENTS) {
      // Keep the latest page value when the bounded root watcher retires.
      restoreChainProperty(slot);
      slot.value = undefined;
      return;
    }
    attachChainLeaves(slot, page, rules);
  }, page);
  Object.defineProperty(page, name, { configurable: true,
    enumerable: previous ? previous.enumerable : true, get: getter, set: setter });
  const installed = Object.getOwnPropertyDescriptor(page, name);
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

function preventTimer(page, method, rules) {
  const active = rules.filter(rule => hasPattern(rule) || rule.min !== undefined);
  if (!active.length) {
    return null;
  }
  const needsSource = active.some(hasPattern);
  const noop = Cu.exportFunction(() => undefined, page);
  return wrapPageMethod(page, method, (original, receiver, args) => {
    const callback = args[0];
    const rawDelay = args[1];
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

function installPropertyAborts(page, window, rules, records) {
  const PageReferenceError = page.ReferenceError;
  if (typeof PageReferenceError !== "function") {
    return;
  }
  const generator = Cc["@mozilla.org/uuid-generator;1"].getService(Ci.nsIUUIDGenerator);
  const token = generator.generateUUID().toString();
  const fail = Cu.exportFunction(() => { throw new PageReferenceError(token); }, page);
  const ignore = Cu.exportFunction(() => undefined, page);
  const before = records.length;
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
  if (records.length !== before) {
    const suppress = event => {
      if (event.isTrusted && typeof event.message === "string" && event.message.includes(token)) {
        event.preventDefault();
      }
    };
    window.addEventListener("error", suppress, true);
    records.push({ stop: () => window.removeEventListener("error", suppress, true) });
  }
}

function clear() {
  XHRScriptlets.clear();
  // A page may retain a wrapper after its owned method descriptor has been restored or replaced.
  jsonPruneGeneration++;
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
    try {
      const document = subject.QueryInterface(Ci.nsIDOMDocument);
      if (document.defaultView) {
        xhrProofCompare(document.defaultView, document, "global-proof-element");
      }
    } catch (_) {
      xhrCheckpoint("global-proof-element-throw", { threw: true });
    }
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
      for (const rule of selected) {
        if (!exceptions.has(rule.key)) {
          if (rule.family === "storage") {
            applyStorageRule(window, rule);
          } else {
            applicable.push(rule);
          }
        }
      }
      if (active.some(rule => rule.family === "xhr")) {
        xhrCheckpoint("selection", { selected: selected.some(rule => rule.family === "xhr"),
          applicable: applicable.some(rule => rule.family === "xhr") });
      }
      if (!applicable.length) {
        return;
      }
      const page = Cu.waiveXrays(window);
      const records = [];
      owned.set(document, records);
      documents.add(Cu.getWeakReference(document));
      const xhrRules = applicable.filter(rule => rule.family === "xhr");
      if (xhrRules.length) {
        try {
          xhrCheckpoint("install-call", { entered: true });
          const xhrRecords = XHRScriptlets.install(window, page, xhrRules, wrapPageMethod, fetchMatches, xhrCheckpoint);
          xhrCheckpoint("install-return", { installed: xhrRecords.length !== 0 });
          records.push(...xhrRecords);
        } catch (_) {
          xhrCheckpoint("install-throw", { threw: true });
          // An unavailable native XHR contract does not prevent independent scriptlets from installing.
        }
      }
      const popupRules = applicable.filter(rule => rule.family === "popup");
      if (popupRules.length) {
        const popup = preventWindowOpen(page, popupRules);
        if (popup) {
          records.push(popup);
        }
      }
      for (const method of ["setTimeout", "setInterval"]) {
        const timerRules = applicable.filter(rule => rule.family === "timer" && rule.method === method);
        if (timerRules.length) {
          const timer = preventTimer(page, method, timerRules);
          if (timer) {
            records.push(timer);
          }
        }
      }
      const textRules = applicable.filter(rule => rule.family === "text");
      if (textRules.length) {
        const stop = NodeTextScriptlets.start(document, textRules);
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
      if (abortRules.length) {
        installPropertyAborts(page, window, abortRules, records);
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

function start(diagnostic = null) {
  xhrDiagnostic = typeof diagnostic === "function" ? diagnostic : null;
  xhrDiagnosticRemaining = 256;
  if (!xhrGlobalProofRegistered) {
    Services.obs.addObserver(xhrProofGlobalObserver, XHR_GLOBAL_PROOF_TOPIC, false);
    xhrGlobalProofRegistered = true;
  }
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
  stopXHRGlobalProof();
  try {
    if (registered) {
      Services.obs.removeObserver(observer, DOCUMENT_TOPIC);
    }
  } finally {
    registered = false;
    clear();
    seen = new WeakSet();
    xhrDiagnostic = null;
  }
}

var ScriptletFilters = Object.freeze({ compile, replace, start, stop });
