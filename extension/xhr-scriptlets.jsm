// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["XHRScriptlets"];

const { interfaces: Ci, utils: Cu } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
const MAX_INSTANCES = 64;
const MAX_URL_LENGTH = 4096;
const MAX_METHOD_LENGTH = 32;
const MAX_RESPONSE_TEXT_LENGTH = 16 * 1024;
const RESPONSE_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789 ";
const RESPONSE_NAMES = ["readyState", "status", "statusText", "responseURL", "response", "responseText", "responseXML"];
const EVENT_STAGES = [
  { type: "readystatechange", phase: 1 }, { type: "readystatechange", phase: 2 },
  { type: "readystatechange", phase: 3 }, { type: "readystatechange", phase: 4 },
  { type: "load", phase: null }, { type: "loadend", phase: null },
];
let generation = 0;

function parseResponseLength(value) {
  if (typeof value !== "string") return null;
  const match = /^length:(\d{1,5})(?:-(\d{1,5}))?$/.exec(value);
  if (!match) return null;
  const minimum = Number(match[1]), maximum = Math.max(minimum, Number(match[2] || match[1]));
  return maximum <= MAX_RESPONSE_TEXT_LENGTH ? Object.freeze({minimum, maximum}) : null;
}

function parseLiteralResponse(value) {
  if (typeof value !== "string" || !value || value.length > MAX_RESPONSE_TEXT_LENGTH || /[^ -~]/.test(value) ||
      /^(?:length:|war:|join:)/.test(value) || ["true", "emptyObj", "emptyArr", "emptyStr"].includes(value)) {
    return null;
  }
  return Object.freeze({ literal: value });
}

function responseText(body) {
  if (!body) return "";
  if (body.literal !== undefined) return body.literal;
  const length = body.minimum + Math.floor((body.maximum - body.minimum) * Math.random());
  const characters = new Array(length);
  for (let index = 0; index < length; ++index) {
    characters[index] = RESPONSE_ALPHABET[Math.floor(Math.random() * RESPONSE_ALPHABET.length)];
  }
  return characters.join("");
}

function sameResponseBody(left, right) {
  return left.literal === right.literal && left.minimum === right.minimum && left.maximum === right.maximum;
}

function sameDescriptor(actual, expected) {
  return actual && actual.configurable === expected.configurable && actual.enumerable === expected.enumerable &&
    actual.writable === expected.writable && actual.value === expected.value &&
    actual.get === expected.get && actual.set === expected.set;
}

function nativeData(owner, name, callable = true) {
  if (!owner || Cu.isProxy(owner)) return null;
  const descriptor = Object.getOwnPropertyDescriptor(owner, name);
  if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value")) return null;
  const value = descriptor.value;
  if (callable ? typeof value !== "function" : !value || !["object", "function"].includes(typeof value)) return null;
  if (Cu.isProxy(value)) return null;
  return Object.freeze({ value: Cu.waiveXrays(value), configurable: descriptor.configurable,
    enumerable: descriptor.enumerable, writable: descriptor.writable });
}

function bindMetadata(target) {
  const length = Object.getOwnPropertyDescriptor(target, "length");
  const name = Object.getOwnPropertyDescriptor(target, "name");
  return length && name && typeof length.value === "number" && Number.isFinite(length.value) &&
    typeof name.value === "string" ? Object.freeze({ length: Object.freeze(length), name: Object.freeze(name) }) : null;
}

function captureEventNatives(window) {
  try {
    const page = Cu.waiveXrays(window);
    const constructors = {}, prototypes = {};
    for (const name of ["Function", "Array", "EventTarget"]) {
      const constructor = nativeData(page, name);
      const prototype = constructor && nativeData(constructor.value, "prototype", false);
      if (!prototype) return null;
      constructors[name] = constructor;
      prototypes[name] = prototype;
    }
    const methods = {
      bind: nativeData(prototypes.Function.value, "bind"),
      forEach: nativeData(prototypes.Array.value, "forEach"),
      dispatch: nativeData(prototypes.EventTarget.value, "dispatchEvent"),
      setTimeout: nativeData(page, "setTimeout"),
      clearTimeout: nativeData(page, "clearTimeout"),
    };
    if (Object.keys(methods).some(name => !methods[name])) return null;
    const metadata = { dispatch: bindMetadata(methods.dispatch.value), forEach: bindMetadata(methods.forEach.value) };
    if (!metadata.dispatch || !metadata.forEach) return null;
    return Object.freeze({ constructors: Object.freeze(constructors), prototypes: Object.freeze(prototypes),
      methods: Object.freeze(methods), metadata: Object.freeze(metadata) });
  } catch (_) {
    return null;
  }
}

function sameEventNatives(expected, actual) {
  return Boolean(expected && actual && ["constructors", "prototypes", "methods"].every(group =>
    Object.keys(expected[group]).every(name => sameDescriptor(actual[group][name], expected[group][name]))) &&
    ["dispatch", "forEach"].every(name => ["name", "length"].every(key =>
      sameDescriptor(actual.metadata[name][key], expected.metadata[name][key]))));
}

function responseDescriptors(url, phase, text = "") {
  const values = { readyState: Math.max(phase, 1), status: phase >= 2 ? 200 : 0,
    statusText: phase >= 2 ? "OK" : "", responseURL: phase >= 1 ? url : "",
    response: phase >= 3 ? text : "", responseText: phase >= 3 ? text : "", responseXML: null };
  const descriptors = {};
  for (const name of RESPONSE_NAMES) {
    descriptors[name] = { configurable: true, enumerable: true, writable: false, value: values[name] };
  }
  return descriptors;
}

function install(window, page, rules, wrap, matches, capture, mayUseTrusted) {
  if (typeof Cu.getGlobalForObject !== "function" || !capture) {
    return [];
  }
  // Capture native DOM members through Xrays; no page getters or replacement constructors are consulted.
  const NativeXHR = window.XMLHttpRequest;
  const NativeEvent = window.Event;
  const nativePrototype = NativeXHR.prototype;
  const ownerGlobal = Cu.waiveXrays(Cu.getGlobalForObject(nativePrototype));
  const prototype = Cu.waiveXrays(nativePrototype);
  const constructor = Object.getOwnPropertyDescriptor(page, "XMLHttpRequest");
  const expectedConstructor = capture.constructor;
  if (prototype !== capture.prototype || !constructor || !expectedConstructor ||
      !Object.prototype.hasOwnProperty.call(constructor, "value") || typeof constructor.value !== "function" ||
      Cu.isProxy(constructor.value) || Cu.waiveXrays(constructor.value) !== expectedConstructor.value ||
      constructor.configurable !== expectedConstructor.configurable ||
      constructor.writable !== expectedConstructor.writable ||
      constructor.enumerable !== expectedConstructor.enumerable) {
    return [];
  }
  const events = capture.events;
  if (!sameEventNatives(events, captureEventNatives(window))) return [];
  const native = {};
  for (const [index, name] of ["open", "send", "abort"].entries()) {
    const current = Object.getOwnPropertyDescriptor(prototype, name);
    const expected = capture.methods[index];
    if (!expected || !current || !Object.prototype.hasOwnProperty.call(current, "value") ||
        typeof current.value !== "function" || !current.configurable || Cu.isProxy(current.value) ||
        Cu.waiveXrays(current.value) !== expected.value || current.configurable !== expected.configurable ||
        current.writable !== expected.writable || current.enumerable !== expected.enumerable) {
      return [];
    }
    native[name] = expected.value;
  }
  for (const name of ["readyState", "responseType", "timeout", "withCredentials"]) {
    const descriptor = Object.getOwnPropertyDescriptor(nativePrototype, name);
    if (!descriptor || typeof descriptor.get !== "function" || Cu.isProxy(descriptor.get)) {
      return [];
    }
    native[name] = descriptor.get;
  }
  const installedGeneration = generation;
  const instances = new WeakMap();
  const tracked = new Set();
  const methods = [];
  let stopped = false;

  function sameContext() {
    try {
      const document = capture.document.get();
      const utils = window.QueryInterface(Ci.nsIInterfaceRequestor).getInterface(Ci.nsIDOMWindowUtils);
      return document && Cu.waiveXrays(document) === Cu.waiveXrays(window.document) &&
        utils.currentInnerWindowID === capture.inner;
    } catch (_) {
      return false;
    }
  }

  function eventNativesValid() {
    return sameContext() && sameEventNatives(events, captureEventNatives(window));
  }

  function enabled() {
    return !stopped && installedGeneration === generation;
  }

  function receiver(value) {
    try {
      if (value === null || typeof value !== "object" || Cu.isProxy(value)) {
        return null;
      }
      // The captured native getter validates the receiver's actual DOM brand without prototype traversal.
      Reflect.apply(native.readyState, value, []);
      if (Cu.waiveXrays(Cu.getGlobalForObject(value)) !== ownerGlobal) {
        return null;
      }
      return Cu.waiveXrays(value);
    } catch (_) {
      return null;
    }
  }

  function instance(state) {
    const value = state.strong || state.weak.get();
    return value ? Cu.waiveXrays(value) : null;
  }

  function ownsResponse(xhr, descriptors) {
    return RESPONSE_NAMES.every(name => sameDescriptor(Object.getOwnPropertyDescriptor(xhr, name), descriptors[name]));
  }

  function restoreResponse(xhr, state, previous = null) {
    if (!state.descriptors) {
      return;
    }
    for (const name of RESPONSE_NAMES) {
      const actual = Object.getOwnPropertyDescriptor(xhr, name);
      if (sameDescriptor(actual, state.descriptors[name]) ||
          (previous && sameDescriptor(actual, previous[name]))) {
        Reflect.deleteProperty(xhr, name);
      }
    }
    state.descriptors = null;
  }

  function retire(state, abort = true) {
    if (state.retired) {
      return;
    }
    state.retired = true;
    cancelPending(state);
    const xhr = instance(state);
    state.strong = null;
    state.text = "";
    state.body = null;
    tracked.delete(state);
    if (xhr) {
      if (instances.get(xhr) === state) {
        instances.delete(xhr);
      }
      try {
        restoreResponse(xhr, state);
      } finally {
        if (abort && state.synthetic) {
          // Native send was never called, so resetting this OPENED instance transmits no request.
          Reflect.apply(native.abort, xhr, []);
        }
      }
    }
  }

  function stop() {
    stopped = true;
    for (const state of tracked) {
      try {
        retire(state);
      } catch (_) {
        // A detached instance cannot keep queued completions active.
      }
    }
  }

  function live(state) {
    const xhr = instance(state);
    if (!enabled() || state.retired || !state.quarantined || !xhr || instances.get(xhr) !== state ||
        Reflect.apply(native.readyState, xhr, []) !== 1) {
      retire(state);
      return null;
    }
    return xhr;
  }

  function prepareResponse(xhr, state) {
    try {
      if (!Object.isExtensible(xhr) || RESPONSE_NAMES.some(name => Object.getOwnPropertyDescriptor(xhr, name))) {
        return false;
      }
      state.descriptors = responseDescriptors(state.url, 0);
      // Every descriptor is configurable data; a failed installation can remove only its own partial writes.
      Object.defineProperties(xhr, state.descriptors);
      if (ownsResponse(xhr, state.descriptors)) {
        return true;
      }
    } catch (_) {
      // Roll back before falling through to the ordinary native send route.
    }
    restoreResponse(xhr, state);
    return false;
  }

  function afterDispatch(state) {
    const xhr = live(state);
    if (!xhr || !ownsResponse(xhr, state.descriptors)) {
      retire(state);
      return false;
    }
    return true;
  }

  function cancelPending(state) {
    const entry = state.pending;
    state.pending = null;
    if (!entry) return;
    entry.cancelled = true;
    // A WindowProxy may already name another inner: never clear a numeric timer in that replacement realm.
    if (sameContext()) {
      for (const handle of [entry.timer, entry.continuation]) {
        if (handle === null) continue;
        try { Reflect.apply(events.methods.clearTimeout.value, page, [handle]); } catch (_) { }
      }
    }
    entry.timer = entry.continuation = entry.callback = null;
  }

  function retireQuietly(state) {
    try { retire(state); } catch (_) { }
  }

  function eventGate(state, entry) {
    entry.timer = null;
    try {
      if (state.pending !== entry || entry.cancelled) return 0;
      const xhr = live(state);
      if (!xhr || !eventNativesValid() || !ownsResponse(xhr, state.descriptors)) {
        retireQuietly(state);
        return 0;
      }
      const phase = EVENT_STAGES[entry.index].phase;
      if (phase !== null) {
        const previous = state.descriptors;
        state.descriptors = responseDescriptors(state.url, phase, state.text);
        try {
          Object.defineProperties(xhr, state.descriptors);
        } catch (_) {
          restoreResponse(xhr, state, previous);
          retireQuietly(state);
          return 0;
        }
      }
      // forEach performs only an own readonly data lookup before calling the native bound dispatcher.
      entry.allowed = true;
      return 1;
    } catch (_) {
      retireQuietly(state);
      return 0;
    }
  }

  function eventEntry(state, index) {
    if (!eventNativesValid()) return null;
    const xhr = instance(state);
    if (!xhr) return null;
    const entry = { index, timer: null, continuation: null, callback: null, allowed: false, cancelled: false };
    const event = new NativeEvent(EVENT_STAGES[index].type);
    const arrayLike = Cu.waiveXrays(Cu.createObjectIn(page));
    Object.setPrototypeOf(arrayLike, null);
    const gate = Cu.exportFunction(() => eventGate(state, entry), page);
    Object.defineProperties(arrayLike, {
      length: { configurable: false, enumerable: false, get: gate },
      "0": { configurable: false, enumerable: false, writable: false, value: null },
    });
    const dispatch = Reflect.apply(events.methods.bind.value, events.methods.dispatch.value,
      [xhr, Cu.waiveXrays(event)]);
    const callback = Reflect.apply(events.methods.bind.value, events.methods.forEach.value,
      [arrayLike, Cu.waiveXrays(dispatch)]);
    if (typeof callback !== "function" || Cu.isProxy(callback)) return null;
    entry.callback = Cu.waiveXrays(callback);
    return entry;
  }

  function continueEvents(state, entry) {
    if (state.pending !== entry || entry.cancelled) return;
    entry.continuation = null;
    try {
      if (!entry.allowed || !afterDispatch(state)) {
        retireQuietly(state);
        return;
      }
      state.pending = null;
      entry.callback = null;
      if (entry.index === EVENT_STAGES.length - 1) {
        state.strong = null;
        return;
      }
      const next = eventEntry(state, entry.index + 1);
      if (!next) {
        retireQuietly(state);
        return;
      }
      state.pending = next;
      scheduleEvent(state, next);
    } catch (_) {
      retireQuietly(state);
    }
  }

  function scheduleEvent(state, entry) {
    if (!enabled() || state.pending !== entry || entry.cancelled || !eventNativesValid()) {
      retireQuietly(state);
      return;
    }
    // Separate timer tasks deliberately differ from uBO's Promise jobs. At most two handles belong to this state.
    entry.timer = Reflect.apply(events.methods.setTimeout.value, page, [entry.callback, 0]);
    entry.continuation = Reflect.apply(events.methods.setTimeout.value, page,
      [() => continueEvents(state, entry), 0]);
  }

  function responseForOpen(args) {
    if ((args.length !== 2 && (args.length !== 3 || args[2] !== true)) ||
        typeof args[0] !== "string" || args[0].length > MAX_METHOD_LENGTH ||
        typeof args[1] !== "string" || args[1].length > MAX_URL_LENGTH) {
      return null;
    }
    const base = Services.io.newURI(window.document.baseURI, null, null);
    const uri = Services.io.newURI(args[1], null, base);
    if (uri.scheme !== "http" && uri.scheme !== "https") return null;
    let selected = null, conflict = false;
    for (const rule of rules) {
      if (rule.requiresTrust && !mayUseTrusted()) continue;
      if (!matches(rule, args[1], args[0])) continue;
      // Previously supported empty responses retain priority over explicitly generated bodies.
      if (!rule.body) return rule;
      if (!selected) selected = rule;
      else if (!sameResponseBody(selected.body, rule.body)) {
        conflict = true;
      }
    }
    // Conflicting explicit bodies keep the original native route intact.
    return conflict ? null : selected;
  }

  function emptyBody(args) {
    return args.length === 0 || (args.length === 1 && (args[0] === null || args[0] === undefined));
  }

  function safeValidationArgs(args) {
    return (args.length === 2 || (args.length === 3 && args[2] === true)) &&
      typeof args[0] === "string" && args[0].length <= MAX_METHOD_LENGTH &&
      typeof args[1] === "string" && args[1].length <= MAX_URL_LENGTH;
  }

  const handlers = {
    open(original, value, args) {
      const xhr = receiver(value);
      const old = xhr && instances.get(xhr);
      if (old) {
        if (!safeValidationArgs(args)) {
          // Coercing/excluded reopens run once. A failed native open must preserve the previous transaction.
          const result = Reflect.apply(original, value, args);
          const current = instances.get(xhr);
          if (current) {
            retire(current, false);
          }
          return result;
        }
        // Primitive asynchronous forms can be validated without duplicating any page conversion or callbacks.
        const probe = new NativeXHR();
        Reflect.apply(native.open, probe, args);
        Reflect.apply(native.abort, probe, []);
        retire(old);
      }
      let candidate = null;
      if (xhr && enabled()) {
        try {
          candidate = responseForOpen(args);
        } catch (_) {
          // The original open owns URI and argument errors.
        }
      }
      let state = null;
      if (candidate) {
        for (const entry of tracked) {
          if (!instance(entry)) {
            tracked.delete(entry);
          }
        }
        if (tracked.size < MAX_INSTANCES) {
          try {
            state = { weak: Cu.getWeakReference(xhr), strong: null, url: args[1], sent: false,
              body: candidate.body || null, requiresTrust: candidate.requiresTrust, text: "",
              synthetic: false, quarantined: false, backingFailed: false, retired: false,
              descriptors: null, pending: null };
            // Register before native OPENED events, whose handlers may immediately call send or reopen.
            instances.set(xhr, state);
            tracked.add(state);
          } catch (_) {
            state = null;
          }
        }
      }
      try {
        return Reflect.apply(original, value, args);
      } catch (error) {
        if (state) {
          retire(state);
        }
        throw error;
      }
    },
    send(original, value, args) {
      const xhr = receiver(value);
      const state = xhr && instances.get(xhr);
      if (!state) {
        return Reflect.apply(original, value, args);
      }
      if (state.sent && enabled()) {
        // Produce the browser's real InvalidStateError without transmitting the suppressed original URL.
        return Reflect.apply(original, new NativeXHR(), []);
      }
      let supported = false;
      if (enabled() && (!state.requiresTrust || mayUseTrusted()) && emptyBody(args)) {
        try {
          supported = Reflect.apply(native.readyState, xhr, []) === 1 &&
            ["", "text"].includes(Reflect.apply(native.responseType, xhr, [])) &&
            Reflect.apply(native.timeout, xhr, []) === 0 && !Reflect.apply(native.withCredentials, xhr, []);
        } catch (_) {
          // Unsupported native state keeps the ordinary method and its own errors.
        }
      }
      let first = null;
      if (supported) {
        try {
          state.text = responseText(state.body);
          first = eventEntry(state, 0);
        } catch (_) { }
      }
      if (!first || !prepareResponse(xhr, state)) {
        retire(state);
        return Reflect.apply(original, value, args);
      }
      state.sent = true;
      state.pending = first;
      // Disarm the original URL before committing the synthetic response. The backing request never sends here.
      try {
        Reflect.apply(native.open, xhr, ["GET", "data:text/plain,", true]);
      } catch (error) {
        if (instances.get(xhr) === state) {
          state.backingFailed = true;
          cancelPending(state);
          restoreResponse(xhr, state);
        }
        throw error;
      }
      if (!enabled() || state.retired || instances.get(xhr) !== state) {
        return undefined;
      }
      state.synthetic = true;
      state.quarantined = true;
      state.strong = xhr;
      if (!ownsResponse(xhr, state.descriptors)) {
        retire(state);
        return undefined;
      }
      try { scheduleEvent(state, first); } catch (_) { retireQuietly(state); }
      return undefined;
    },
    abort(original, value, args) {
      const xhr = receiver(value);
      const state = xhr && instances.get(xhr);
      if (state && !state.backingFailed) {
        retire(state, false);
      }
      return Reflect.apply(original, value, args);
    },
  };

  try {
    for (const name of ["open", "send", "abort"]) {
      const method = wrap(page, name, handlers[name], prototype);
      if (!method) {
        throw new Error("Unavailable XHR method descriptor");
      }
      methods.push(method);
    }
  } catch (_) {
    stop();
    for (const method of methods) {
      if (sameDescriptor(Object.getOwnPropertyDescriptor(method.target, method.name), method.installed)) {
        Object.defineProperty(method.target, method.name, method.previous);
      }
    }
    return [];
  }
  return [{ stop }].concat(methods);
}

function clear() {
  generation++;
}

var XHRScriptlets = { captureEventNatives, sameEventNatives, parseResponseLength, parseLiteralResponse,
  generateResponseText: responseText, sameResponseBody, install, clear };
