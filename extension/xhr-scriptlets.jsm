// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["XHRScriptlets"];

const { utils: Cu } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
const MAX_INSTANCES = 64;
const MAX_URL_LENGTH = 4096;
const MAX_METHOD_LENGTH = 32;
const RESPONSE_NAMES = ["readyState", "status", "statusText", "responseURL", "response", "responseText", "responseXML"];
let generation = 0;

function sameDescriptor(actual, expected) {
  return actual && actual.configurable === expected.configurable && actual.enumerable === expected.enumerable &&
    actual.writable === expected.writable && actual.value === expected.value &&
    actual.get === expected.get && actual.set === expected.set;
}

function responseDescriptors(url, phase) {
  const values = { readyState: Math.max(phase, 1), status: phase >= 2 ? 200 : 0,
    statusText: phase >= 2 ? "OK" : "", responseURL: phase >= 1 ? url : "",
    response: "", responseText: "", responseXML: null };
  const descriptors = {};
  for (const name of RESPONSE_NAMES) {
    descriptors[name] = { configurable: true, enumerable: true, writable: false, value: values[name] };
  }
  return descriptors;
}

function install(window, page, rules, wrap, matches, capture) {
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
      constructor.configurable !== expectedConstructor.configurable || constructor.writable !== expectedConstructor.writable ||
      constructor.enumerable !== expectedConstructor.enumerable) {
    return [];
  }
  const dispatch = window.EventTarget.prototype.dispatchEvent;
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
    const xhr = instance(state);
    state.strong = null;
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

  function advance(state, phase) {
    const xhr = live(state);
    if (!xhr) {
      return;
    }
    if (!ownsResponse(xhr, state.descriptors)) {
      retire(state);
      return;
    }
    const previous = state.descriptors;
    state.descriptors = responseDescriptors(state.url, phase);
    try {
      Object.defineProperties(xhr, state.descriptors);
    } catch (_) {
      restoreResponse(xhr, state, previous);
      retire(state);
      return;
    }
    Reflect.apply(dispatch, xhr, [new NativeEvent("readystatechange")]);
    if (!afterDispatch(state) || phase !== 4) {
      return;
    }
    Reflect.apply(dispatch, xhr, [new NativeEvent("load")]);
    if (!afterDispatch(state)) {
      return;
    }
    Reflect.apply(dispatch, xhr, [new NativeEvent("loadend")]);
    if (afterDispatch(state)) {
      state.strong = null;
    }
  }

  function supportsOpen(args) {
    if ((args.length !== 2 && (args.length !== 3 || args[2] !== true)) ||
        typeof args[0] !== "string" || args[0].length > MAX_METHOD_LENGTH ||
        typeof args[1] !== "string" || args[1].length > MAX_URL_LENGTH) {
      return false;
    }
    const base = Services.io.newURI(window.document.baseURI, null, null);
    const uri = Services.io.newURI(args[1], null, base);
    return (uri.scheme === "http" || uri.scheme === "https") &&
      rules.some(rule => matches(rule, args[1], args[0]));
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
      let candidate = false;
      if (xhr && enabled()) {
        try {
          candidate = supportsOpen(args);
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
              synthetic: false, quarantined: false, backingFailed: false, retired: false, descriptors: null };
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
      if (enabled() && emptyBody(args)) {
        try {
          supported = Reflect.apply(native.readyState, xhr, []) === 1 &&
            ["", "text"].includes(Reflect.apply(native.responseType, xhr, [])) &&
            Reflect.apply(native.timeout, xhr, []) === 0 && !Reflect.apply(native.withCredentials, xhr, []);
        } catch (_) {
          // Unsupported native state keeps the ordinary method and its own errors.
        }
      }
      if (!supported || !prepareResponse(xhr, state)) {
        retire(state);
        return Reflect.apply(original, value, args);
      }
      state.sent = true;
      // Disarm the original URL before committing the synthetic response. The backing request never sends here.
      try {
        Reflect.apply(native.open, xhr, ["GET", "data:text/plain,", true]);
      } catch (error) {
        if (instances.get(xhr) === state) {
          state.backingFailed = true;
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
      // Privileged Promise jobs share the microtask queue without consulting page Promise or then properties.
      let completion = Promise.resolve().then(() => undefined);
      for (let phase = 1; phase <= 4; phase++) {
        completion = completion.then(() => advance(state, phase));
      }
      completion.catch(() => {
        try {
          retire(state);
        } catch (_) {
          // A detached page adds no unhandled rejection to the browser's microtask queue.
        }
      });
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

var XHRScriptlets = { install, clear };
