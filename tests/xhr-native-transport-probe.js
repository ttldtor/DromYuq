// Internal GitHub browser diagnostic, not extension code. Run without active prevent-xhr hooks.
// Serve the same source on two loopback pages: no CSP, and HTTP CSP header connect-src 'self'.
// Call dryqProbeXHRTransport(sameOriginControlEndpoint, contextLabel), then post the returned object
// through the existing /result fixture route. The control endpoint must return a short HTTP200 text body.
// One control GET is sent per page. All remaining requests use fixed empty data/blob resources.
// Each request has a 1s native timeout and a 1.5s fallback. Abort observation adds 150ms per transport.
"use strict";

async function dryqProbeXHRTransport(controlEndpoint, contextLabel) {
  if (typeof controlEndpoint !== "string" || controlEndpoint.length > 2048 ||
      !["unrestricted", "connect-src-self"].includes(contextLabel)) {
    throw new TypeError("Expected a bounded control URL and a fixed context label");
  }
  const control = new URL(controlEndpoint, location.href);
  if (control.origin !== location.origin || !/^https?:$/.test(control.protocol)) {
    throw new TypeError("The control URL must use the page's HTTP(S) origin");
  }
  const NativeXHR = XMLHttpRequest;
  const open = NativeXHR.prototype.open;
  const send = NativeXHR.prototype.send;
  const abort = NativeXHR.prototype.abort;
  const ready = Object.getOwnPropertyDescriptor(NativeXHR.prototype, "readyState");
  const state = xhr => ready && ready.get ? Reflect.apply(ready.get, xhr, []) : xhr.readyState;
  const errorInfo = error => ({ name: error.name, code: error.code === undefined ? null : error.code,
    typeError: error instanceof TypeError,
    domException: typeof DOMException === "function" && error instanceof DOMException });
  const output = { contextLabel, userAgent: navigator.userAgent, cases: [], violations: [],
    nativeOpen: Function.prototype.toString.call(open), readyGetter: Boolean(ready && ready.get),
    objectURLAvailable: typeof URL.createObjectURL === "function" && typeof Blob === "function" };
  const objectURLs = [];

  function violation(event) {
    if (output.violations.length === 16) {
      return;
    }
    const directive = typeof event.effectiveDirective === "string" ? event.effectiveDirective : "";
    const blocked = typeof event.blockedURI === "string" ? event.blockedURI : "";
    output.violations.push({ connectSource: directive === "connect-src", data: /^data(?::|$)/.test(blocked),
      blob: /^blob(?::|$)/.test(blocked) });
  }
  document.addEventListener("securitypolicyviolation", violation);

  function snapshot(xhr, expectedURL) {
    const responseURL = xhr.responseURL;
    const kind = responseURL === "" ? "empty" : responseURL.startsWith("data:") ? "data" :
      responseURL.startsWith("blob:") ? "blob" : /^https?:/.test(responseURL) ? "http" : "other";
    return { state: state(xhr), status: xhr.status, statusText: xhr.statusText,
      empty: xhr.responseText === "", responseMatchesText: xhr.response === xhr.responseText,
      responseXMLNull: xhr.responseXML === null, responseURLKind: kind,
      responseURLMatches: responseURL === expectedURL };
  }

  async function cycle(xhr, name, requestURL, abortImmediately = false) {
    const row = { name, events: [], error: null, stage: "open", afterSend: null, afterAbort: null };
    const names = ["readystatechange", "loadstart", "progress", "load", "error", "abort", "timeout", "loadend"];
    let remaining = 40;
    let abortReturned = false;
    let finished = false;
    let timer = null;
    let reason = "";
    let done;
    const completed = new Promise(resolve => { done = resolve; });
    function record(event) {
      if (remaining-- > 0) {
        row.events.push({ type: event.type, state: state(xhr), target: event.target === xhr,
          currentTarget: event.currentTarget === xhr, eventBrand: event instanceof Event,
          progressBrand: typeof ProgressEvent === "function" && event instanceof ProgressEvent,
          trusted: event.isTrusted, afterAbort: abortReturned });
      }
      if (event.type === "loadend" && !abortImmediately) {
        finish("loadend");
      }
    }
    function finish(value) {
      if (!finished) {
        finished = true;
        reason = value;
        if (timer !== null) {
          clearTimeout(timer);
        }
        if (value === "deadline") {
          try { Reflect.apply(abort, xhr, []); }
          catch (error) { row.deadlineAbortError = errorInfo(error); }
        }
        done();
      }
    }
    for (const name of names) {
      xhr.addEventListener(name, record);
    }
    try {
      Reflect.apply(open, xhr, ["GET", requestURL, true]);
      row.afterOpen = snapshot(xhr, requestURL);
      xhr.timeout = 1000;
      row.stage = "send";
      timer = setTimeout(() => finish("deadline"), 1500);
      Reflect.apply(send, xhr, []);
      row.afterSend = snapshot(xhr, requestURL);
      if (abortImmediately) {
        row.stage = "abort";
        Reflect.apply(abort, xhr, []);
        abortReturned = true;
        row.afterAbort = snapshot(xhr, requestURL);
        await new Promise(resolve => setTimeout(resolve, 150));
        finish("abort-observed");
      }
      await completed;
      row.reason = reason;
      row.snapshot = snapshot(xhr, requestURL);
    } catch (error) {
      row.error = errorInfo(error);
      finish("exception");
      row.reason = reason;
    } finally {
      if (timer !== null) {
        clearTimeout(timer);
      }
      for (const name of names) {
        xhr.removeEventListener(name, record);
      }
    }
    output.cases.push(row);
    return row;
  }

  try {
    const controlXHR = new NativeXHR();
    try { await cycle(controlXHR, "same-origin-control", control.href); }
    finally { Reflect.apply(abort, controlXHR, []); }
    const transports = [{ name: "data", first: "data:text/plain,", second: "data:text/plain;charset=utf-8," }];
    if (output.objectURLAvailable) {
      const makeURL = () => {
        const value = URL.createObjectURL(new Blob([], { type: "text/plain" }));
        objectURLs.push(value);
        return value;
      };
      transports.push({ name: "blob", first: makeURL(), second: makeURL() });
    }
    for (const transport of transports) {
      const beforeSend = new NativeXHR();
      try {
        Reflect.apply(open, beforeSend, ["GET", transport.first, true]);
        const opened = state(beforeSend);
        Reflect.apply(abort, beforeSend, []);
        output.cases.push({ name: transport.name + "-abort-before-send", opened, afterAbort: state(beforeSend) });
      } catch (error) {
        output.cases.push({ name: transport.name + "-abort-before-send", error: errorInfo(error) });
      } finally {
        Reflect.apply(abort, beforeSend, []);
      }
      const completedXHR = new NativeXHR();
      try {
        await cycle(completedXHR, transport.name + "-complete", transport.first);
        await cycle(completedXHR, transport.name + "-reopen-completed", transport.second);
      } finally {
        Reflect.apply(abort, completedXHR, []);
      }
      const abortedXHR = new NativeXHR();
      try {
        await cycle(abortedXHR, transport.name + "-immediate-abort", transport.first, true);
        await cycle(abortedXHR, transport.name + "-reopen-aborted", transport.second);
      } finally {
        Reflect.apply(abort, abortedXHR, []);
      }
    }
  } finally {
    document.removeEventListener("securitypolicyviolation", violation);
    for (const value of objectURLs) {
      URL.revokeObjectURL(value);
    }
  }
  return output;
}
