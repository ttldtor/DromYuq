// Internal browser diagnostic for the existing tests/palemoon.py page-result fixture.
// Embed this file in a baseline Pale Moon page with no active prevent-xhr hooks, then call
// dryqProbeXHROpen(sameOriginEndpoint). Post its resolved object through the fixture's /result route.
// The endpoint must return a short successful text response. At most three GETs are sent; each has a
// three-second deadline and abort cleanup. Other cases only open/abort local instances, without sending.
// This is evidence tooling, not extension code or a claim that WebIDL normalization is implemented.
"use strict";

async function dryqProbeXHROpen(endpoint) {
  if (typeof endpoint !== "string" || endpoint.length > 2048) {
    throw new TypeError("Expected a bounded same-origin endpoint string");
  }
  const base = new URL(endpoint, location.href);
  if (base.origin !== location.origin || !/^https?:$/.test(base.protocol)) {
    throw new TypeError("The probe endpoint must use the page's HTTP(S) origin");
  }
  const NativeXHR = XMLHttpRequest;
  const open = NativeXHR.prototype.open;
  const send = NativeXHR.prototype.send;
  const abort = NativeXHR.prototype.abort;
  const ready = Object.getOwnPropertyDescriptor(NativeXHR.prototype, "readyState");
  const primitiveSymbol = typeof Symbol === "function" ? Symbol.toPrimitive : null;
  const output = { userAgent: navigator.userAgent, cases: [], nativeOpen: Function.prototype.toString.call(open),
    readyGetter: Boolean(ready && typeof ready.get === "function"), symbolToPrimitive: Boolean(primitiveSymbol) };
  const nativeState = xhr => ready && ready.get ? Reflect.apply(ready.get, xhr, []) : xhr.readyState;
  const url = name => {
    const value = new URL(base.href);
    value.searchParams.set("xhrProbe", name);
    return value.href;
  };
  const errorInfo = error => ({ name: error.name, code: error.code === undefined ? null : error.code,
    typeError: error instanceof TypeError,
    domException: typeof DOMException === "function" && error instanceof DOMException,
    message: String(error.message).slice(0, 240) });

  function coercible(trace, name, value, effect = null, exotic = false) {
    const object = {};
    const convert = hint => {
      trace.push(name + ":call:" + hint);
      if (effect) {
        effect();
      }
      return value;
    };
    if (exotic && primitiveSymbol) {
      Object.defineProperty(object, primitiveSymbol, {
        get() { trace.push(name + ":get:@@toPrimitive"); return hint => convert(hint); },
      });
    } else {
      Object.defineProperty(object, "toString", {
        get() { trace.push(name + ":get:toString"); return () => convert("string"); },
      });
      Object.defineProperty(object, "valueOf", {
        get() { trace.push(name + ":get:valueOf"); return () => convert("number"); },
      });
    }
    return object;
  }

  async function run(name, make, options = {}) {
    const xhr = new NativeXHR();
    const row = { name, trace: [], events: [], error: null, success: false };
    let remainingEvents = 48;
    xhr.addEventListener("readystatechange", event => {
      if (remainingEvents-- > 0) {
        row.events.push({ state: xhr.readyState, nativeState: nativeState(xhr), trusted: event.isTrusted });
      }
    });
    try {
      if (options.setup) {
        options.setup(xhr, row);
      }
      const args = make(xhr, row);
      Reflect.apply(open, xhr, args);
      row.success = true;
    } catch (error) {
      row.error = errorInfo(error);
    }
    row.stateAfterOpen = xhr.readyState;
    row.nativeStateAfterOpen = nativeState(xhr);
    if (row.success && options.inspectAsync !== false) {
      try { xhr.timeout = 1; row.timeoutSetter = "accepted"; }
      catch (error) { row.timeoutSetter = errorInfo(error); }
      try { xhr.responseType = "text"; row.responseTypeSetter = "accepted"; }
      catch (error) { row.responseTypeSetter = errorInfo(error); }
    }
    if (options.send && nativeState(xhr) === 1) {
      row.transport = await new Promise(resolve => {
        let finished = false;
        const timer = setTimeout(() => finish("deadline"), 3000);
        function finish(reason) {
          if (finished) {
            return;
          }
          finished = true;
          clearTimeout(timer);
          const value = { reason, state: nativeState(xhr), status: xhr.status, responseURL: xhr.responseURL };
          Reflect.apply(abort, xhr, []);
          resolve(value);
        }
        try {
          xhr.timeout = 2500;
          xhr.addEventListener("loadend", () => finish("loadend"));
          Reflect.apply(send, xhr, []);
        }
        catch (error) { row.sendError = errorInfo(error); finish("send-error"); }
      });
    }
    if (options.cleanup) {
      try { options.cleanup(xhr); }
      catch (error) { row.cleanupError = errorInfo(error); }
    }
    Reflect.apply(abort, xhr, []);
    row.finalNativeState = nativeState(xhr);
    output.cases.push(row);
  }

  await run("missing-both", () => []);
  await run("missing-url", (xhr, row) => [coercible(row.trace, "method", "GET")]);
  await run("two-args", (xhr, row) =>
    [coercible(row.trace, "method", "GET"), coercible(row.trace, "url", url("two-args"))]);
  for (const [name, async] of [["undefined", undefined], ["null", null], ["false", false],
    ["zero", 0], ["empty", ""], ["true", true]]) {
    await run("async-" + name, () => ["GET", url("async-" + name), async]);
  }
  await run("async-object", (xhr, row) => ["GET", url("async-object"),
    coercible(row.trace, "async", true, () => { throw new Error("Async must not use string coercion"); }, true)]);
  await run("four-args-user", (xhr, row) => [coercible(row.trace, "method", "GET"),
    coercible(row.trace, "url", url("four-args-user")), true, coercible(row.trace, "user", "user")]);
  await run("five-args-password", (xhr, row) => [coercible(row.trace, "method", "GET"),
    coercible(row.trace, "url", url("five-args-password")), true,
    coercible(row.trace, "user", "user"), coercible(row.trace, "password", "pass")]);
  await run("nullable-credentials", () => ["GET", url("nullable-credentials"), true, null, undefined]);
  await run("ignored-extra", (xhr, row) => ["GET", url("ignored-extra"), true, null, null,
    coercible(row.trace, "ignored", "unused", () => { throw new Error("Extra argument was converted"); }, true)]);
  await run("invalid-method-before-url", (xhr, row) => ["INVALID METHOD",
    coercible(row.trace, "url", url("invalid-method-before-url"))]);
  await run("non-byte-method-before-url", (xhr, row) => ["\u0100",
    coercible(row.trace, "url", url("non-byte-method-before-url"))]);
  await run("method-primitive-hook", (xhr, row) => [coercible(row.trace, "method", "GET", null, true),
    coercible(row.trace, "url", url("method-primitive-hook"), null, true)]);
  for (const field of typeof Symbol === "function" ? ["method", "url", "user", "password"] : []) {
    await run("symbol-" + field, () => {
      const args = ["GET", url("symbol-" + field), true, "user", "pass"];
      args[["method", "url", "async", "user", "password"].indexOf(field)] = Symbol("probe");
      return args;
    });
  }
  await run("throwing-method", (xhr, row) => [coercible(row.trace, "method", "GET",
    () => { throw new TypeError("probe-method-sentinel"); }), coercible(row.trace, "url", url("unreached"))]);

  await run("repeat-opened", () => ["GET", url("repeat-opened")], {
    setup(xhr) { Reflect.apply(open, xhr, ["GET", url("first-opened")]); },
  });
  await run("sync-after-response-type", () => ["GET", url("sync-after-response-type"), false], {
    setup(xhr) { Reflect.apply(open, xhr, ["GET", url("before-sync")]); xhr.responseType = "text"; },
  });
  await run("sync-after-timeout", () => ["GET", url("sync-after-timeout"), false], {
    setup(xhr) { Reflect.apply(open, xhr, ["GET", url("before-sync")]); xhr.timeout = 25; },
  });
  for (const invalid of [false, true]) {
    await run("shadowed-done-" + (invalid ? "invalid" : "valid"), () =>
      [invalid ? "INVALID METHOD" : "GET", url("shadowed-done")], {
      setup(xhr) {
        Reflect.apply(open, xhr, ["GET", url("shadowed-first")]);
        Object.defineProperty(xhr, "readyState", { configurable: true, value: 4 });
      },
      cleanup(xhr) { delete xhr.readyState; },
    });
  }
  await run("coercion-inner-open-outer-success", (xhr, row) => ["GET",
    coercible(row.trace, "url", url("outer-success"), () => {
      row.trace.push("inner:open");
      Reflect.apply(open, xhr, ["GET", url("inner-before-success")]);
    })], { send: true, inspectAsync: false });
  await run("coercion-inner-open-outer-throws", (xhr, row) => ["GET",
    coercible(row.trace, "url", url("unreached"), () => {
      row.trace.push("inner:open");
      Reflect.apply(open, xhr, ["GET", url("inner-before-throw")]);
      throw new TypeError("probe-url-sentinel");
    })], { send: true, inspectAsync: false });
  await run("opened-listener-inner-open", () => ["GET", url("outer-event")], {
    setup(xhr, row) {
      let once = false;
      xhr.addEventListener("readystatechange", () => {
        if (!once && nativeState(xhr) === 1) {
          once = true;
          row.trace.push("opened:inner-open");
          Reflect.apply(open, xhr, ["GET", url("inner-event")]);
        }
      });
    },
    send: true, inspectAsync: false,
  });
  return output;
}
