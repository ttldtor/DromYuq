// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

// Test support installed only by the loopback harness in disposable profiles.
const { classes: Cc, interfaces: Ci, utils: Cu } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
const { AddonManager } = Cu.import("resource://gre/modules/AddonManager.jsm", {});
const BROWSER_READY = "browser-delayed-startup-finished";
const ADDON = "dromyuq@ttldtor";
let waiting = false;
let stopHTMLHeadProof = null;

function profileFile(name) {
  const file = Services.dirsvc.get("ProfD", Ci.nsIFile);
  file.append(name);
  return file;
}

function writeResult(result, name = "status-probe.json") {
  const file = profileFile(name);
  const output = Cc["@mozilla.org/network/file-output-stream;1"]
    .createInstance(Ci.nsIFileOutputStream);
  output.init(file, 0x02 | 0x08 | 0x20, 0o600, 0);
  const converter = Cc["@mozilla.org/intl/converter-output-stream;1"]
    .createInstance(Ci.nsIConverterOutputStream);
  converter.init(output, "UTF-8", 0, 0);
  try {
    converter.writeString(JSON.stringify(result));
  } finally {
    converter.close();
  }
}

function snapshot(dialog) {
  const doc = dialog.document;
  const detail = doc.getElementById("status-detail");
  const dynamicDetail = doc.getElementById("dynamic-detail");
  return {
    filtering: doc.getElementById("filtering-status").value,
    rules: doc.getElementById("rules-status").value,
    detail: detail.hidden ? "" : detail.textContent,
    dynamicRules: doc.getElementById("dynamic-rules").value,
    dynamicDetail: dynamicDetail.hidden ? "" : dynamicDetail.textContent,
    reloadEnabled: !doc.getElementById("reload-rules").disabled
  };
}

async function waitForStatus(dialog) {
  for (let attempt = 0; attempt < 20; ++attempt) {
    const current = snapshot(dialog);
    if (current.filtering) {
      return current;
    }
    await new Promise(resolve => dialog.setTimeout(resolve, 50));
  }
  throw new Error("The Preferences dialog did not render a filtering status.");
}

function toggle(addon, disabled) {
  return new Promise((resolve, reject) => {
    const event = disabled ? "onDisabled" : "onEnabled";
    const listener = {
      [event](changed) {
        if (changed.id === ADDON) {
          AddonManager.removeAddonListener(listener);
          resolve();
        }
      }
    };
    AddonManager.addAddonListener(listener);
    try {
      addon.userDisabled = disabled;
    } catch (error) {
      AddonManager.removeAddonListener(listener);
      reject(error);
    }
  });
}

// The Python fixture changes the rules file and signals each button press.
// The real dialog stays open as the same browser loads the next HTTP case.
async function runReloads(dialog) {
  let index = 1;
  let revokedWithoutReload = false;
  let deadline = Date.now() + 30000;
  while (!profileFile("reload-stop").exists()) {
    if (!revokedWithoutReload && profileFile("revoke-trust-only.go").exists()) {
      const name = "extensions.dromyuq.trustedListSHA256";
      const hadUserValue = Services.prefs.prefHasUserValue(name);
      Services.prefs.clearUserPref(name);
      writeResult({hadUserValue, cleared: !Services.prefs.prefHasUserValue(name)}, "revoke-trust-only.json");
      revokedWithoutReload = true;
      deadline = Date.now() + 30000;
    } else if (profileFile("reload-" + index + ".go").exists()) {
      const button = dialog.document.getElementById("reload-rules");
      if (button.disabled) {
        throw new Error("The Reload rules button is disabled.");
      }
      if (profileFile("revoke-trust-" + index + ".go").exists()) {
        Services.prefs.clearUserPref("extensions.dromyuq.trustedListSHA256");
      }
      button.doCommand();
      writeResult(snapshot(dialog), "reload-" + index + ".json");
      ++index;
      deadline = Date.now() + 30000;
    } else {
      if (Date.now() >= deadline) {
        throw new Error("Timed out waiting for a reload test step.");
      }
      await new Promise(resolve => dialog.setTimeout(resolve, 50));
    }
  }
}

function importSnapshot(dialog) {
  const doc = dialog.document;
  const preview = doc.getElementById("import-preview");
  const actions = ["import-list", "remove-import", "save-import-report"]
    .map(id => doc.getElementById(id));
  actions.push(doc.documentElement.getButton("accept"));
  const insideDialog = node => {
    const rect = node.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.left >= 0 && rect.top >= 0 &&
      rect.right <= dialog.innerWidth && rect.bottom <= dialog.innerHeight;
  };
  const scrollBefore = preview.scrollTop;
  preview.scrollTop = preview.scrollHeight;
  const previewScrollable = preview.scrollTop > 0;
  preview.scrollTop = scrollBefore;
  return {
    actionsVisible: actions.every(insideDialog),
    previewVisible: insideDialog(preview),
    previewScrollable,
    imported: doc.getElementById("imported-rules").value,
    skipped: doc.getElementById("import-skipped").value,
    detail: doc.getElementById("import-detail").textContent,
    preview: preview.value,
    importEnabled: !doc.getElementById("import-list").disabled,
    removeEnabled: !doc.getElementById("remove-import").disabled,
    reportEnabled: !doc.getElementById("save-import-report").disabled
  };
}

// The harness provides paths after the trusted file-picker boundary. It reads
// these snapshots while the original dialog and browser process stay open.
async function runImports(dialog) {
  let index = 1;
  let counterIndex = 1;
  let markerGC = false;
  let deadline = Date.now() + 30000;
  while (!profileFile("import-stop").exists()) {
    if (profileFile("import-" + index + ".go").exists()) {
      const doc = dialog.document;
      if (profileFile("import-" + index + ".remove").exists()) {
        if (doc.getElementById("remove-import").disabled) {
          throw new Error("The Remove imported list button is disabled.");
        }
        doc.getElementById("remove-import").doCommand();
      } else {
        Services.obs.notifyObservers(profileFile("import-" + index + ".txt"),
                                     "dromyuq-import-filter-list", null);
      }
      const state = importSnapshot(dialog);
      if (!doc.getElementById("save-import-report").disabled) {
        Services.obs.notifyObservers(profileFile("import-report-" + index + ".txt"),
                                     "dromyuq-save-import-report", null);
      }
      writeResult(state, "import-" + index + ".json");
      ++index;
      deadline = Date.now() + 30000;
    } else if (!markerGC && profileFile("procedural-marker-gc.go").exists()) {
      markerGC = true;
      if (typeof Cu.forceGC !== "function") {
        writeResult({error: "Cu.forceGC is unavailable"}, "procedural-marker-gc.json");
      } else {
        try { Cu.forceGC(); writeResult({forceGC: true}, "procedural-marker-gc.json"); }
        catch (error) { writeResult({error: String(error)}, "procedural-marker-gc.json"); }
      }
      deadline = Date.now() + 30000;
    } else if (profileFile("counter-" + counterIndex + ".go").exists()) {
      // Let the open dialog refresh on its own after the HTTP fixture completes.
      await new Promise(resolve => dialog.setTimeout(resolve, 750));
      const value = dialog.document.getElementById("blocked-requests").value;
      writeResult({ value }, "counter-" + counterIndex + ".json");
      ++counterIndex;
      deadline = Date.now() + 30000;
    } else {
      if (Date.now() >= deadline) {
        throw new Error("Timed out waiting for an import test step.");
      }
      await new Promise(resolve => dialog.setTimeout(resolve, 50));
    }
  }
}

async function probe(parent) {
  let dialog;
  let result;
  const reload = profileFile("reload-probe").exists();
  const importing = profileFile("import-probe").exists();
  const dynamicUI = profileFile("dynamic-ui-probe").exists();
  const scriptErrors = [];
  const listener = {
    observe(message) {
      if (message instanceof Ci.nsIScriptError &&
          message.sourceName.startsWith("chrome://dromyuq/content/")) {
        scriptErrors.push(message.errorMessage);
      }
    }
  };
  Services.console.registerListener(listener);
  try {
    const addon = await new Promise(resolve => AddonManager.getAddonByID(ADDON, resolve));
    if (!addon || !addon.isActive || Number(addon.optionsType) !== AddonManager.OPTIONS_TYPE_DIALOG ||
        !addon.optionsURL) {
      throw new Error("The installed add-on has no enabled preferences dialog.");
    }

    dialog = Services.ww.openWindow(parent, addon.optionsURL, "", "chrome,centerscreen", null);
    await new Promise(resolve => dialog.addEventListener("load", resolve, { once: true }));
    if (dialog.document.documentURI !== addon.optionsURL) {
      throw new Error("The Preferences dialog did not load from the installed add-on.");
    }

    const initial = await waitForStatus(dialog);
    result = { url: addon.optionsURL, snapshots: [initial],
               platform: Services.appinfo.OS + "_" + Services.appinfo.XPCOMABI };
    if (dynamicUI) {
      const doc = dialog.document;
      const node = id => doc.getElementById(id);
      const state = () => ({text: node("dynamic-working-text").value,
        message: node("dynamic-editor-message").textContent,
        visible: !node("dynamic-editor").hidden, apply: !node("apply-dynamic-rules").disabled,
        save: !node("save-dynamic-rules").disabled, revert: !node("revert-dynamic-rules").disabled});
      const enter = value => { node("dynamic-working-text").value = value;
        node("dynamic-working-text").dispatchEvent(new dialog.Event("input", {bubbles: true})); };
      node("edit-dynamic-rules").doCommand();
      result.editor = {opened: state()};
      enter("127.0.0.1 127.0.0.1 * allow\n");
      result.editor.edited = state();
      node("apply-dynamic-rules").doCommand(); result.editor.applied = state();
      node("save-dynamic-rules").doCommand(); result.editor.saved = state();
      enter("not a dynamic rule\n"); node("apply-dynamic-rules").doCommand();
      result.editor.invalid = state();
      node("revert-dynamic-rules").doCommand(); result.editor.reverted = state();
    } else if (importing) {
      result.import = importSnapshot(dialog);
      writeResult(result);
      await runImports(dialog);
    } else if (reload) {
      if (profileFile("json-descendant-filter-reload").exists() || profileFile("navigator-gpc-reload").exists()) {
        result.import = importSnapshot(dialog);
      }
      writeResult(result);
      await runReloads(dialog);
    } else if (initial.rules === "Loaded") {
      await toggle(addon, true);
      result.snapshots.push(snapshot(dialog));
      await toggle(addon, false);
      result.snapshots.push(snapshot(dialog));
    }
  } catch (error) {
    result = { error: String(error), scriptErrors };
  } finally {
    if (dialog && !dialog.closed) {
      dialog.close();
    }
    Services.console.unregisterListener(listener);
  }
  if (importing) {
    writeResult(result.error ? result : {}, "import-done.json");
  } else if (reload) {
    writeResult(result.error ? result : {}, "reload-done.json");
  } else {
    writeResult(result);
  }
}

const ready = {
  observe(subject) {
    shutdown();
    if (profileFile("html-head-proof.json").exists()) {
      observeHTMLHeadProof(subject);
    } else if (profileFile("json-wildcard-alias-probe").exists()) {
      observeJSONWildcardAliases();
    } else if (profileFile("popup-probe").exists()) {
      observePopupFixture(subject);
    } else {
      probe(subject);
    }
  }
};

// Invoked only by the disposable --html-head-proof harness. The JSON config supplies an exact
// loopback origin, UUID run and baseline/space/short mode. Results contain synthetic headers and
// event metadata only. A failed native length capability keeps the original response intact.
function observeHTMLHeadProof(parent) {
  const result = {events: [], attempts: [], errors: [], cleanup: {}, capability: false,
    done: false, originalBytes: 0, observedBytes: 0, inputCounts: {start: 0, data: 0, stop: 0},
    outputCounts: {start: 0, data: 0, stop: 0}};
  const MAX_BYTES = 16 * 1024, MAX_CHUNKS = 64, MAX_HEADER_BYTES = 8192;
  let config, expectedURL, tag, timer = null, observing = false, active = null, finished = false;
  const publish = () => writeResult(result, "html-head-proof-observed.json");
  const code = error => typeof error.result === "number" ? error.result >>> 0 : String(error);
  const event = (side, name, details = {}) => {
    if (result.events.length < 160) result.events.push({side, name, ...details});
    else result.eventOverflow = true;
  };
  const removeObserver = () => {
    if (observing) {
      observing = false;
      Services.obs.removeObserver(observer, "http-on-examine-response");
    }
    result.cleanup.observerRemoved = !observing;
  };
  const cleanup = () => {
    removeObserver();
    if (timer !== null) parent.clearTimeout(timer);
    timer = null;
    result.cleanup.timerCancelled = true;
    parent.removeEventListener("unload", stop, false);
    if (stopHTMLHeadProof === stop) stopHTMLHeadProof = null;
  };
  const stop = () => {
    cleanup();
    if (active && !finished) {
      result.interrupted = true;
      try { active.cancel(Components.results.NS_BINDING_ABORTED); }
      catch (error) { result.errors.push("cancel:" + code(error)); }
    }
    publish();
  };
  function headers(channel) {
    const values = [];
    let bytes = 0;
    channel.visitResponseHeaders({visitHeader(name, value) {
      bytes += name.length + value.length;
      if (values.length >= 64 || bytes > MAX_HEADER_BYTES) throw new Error("header limit");
      values.push({name, value});
    }});
    return values;
  }
  const sameHeaders = (left, right, omitLength = false) => {
    const selected = values => values.filter(item => !omitLength || item.name.toLowerCase() !== "content-length");
    return JSON.stringify(selected(left)) === JSON.stringify(selected(right));
  };
  function inputFor(bytes) {
    const storage = Cc["@mozilla.org/storagestream;1"].createInstance(Ci.nsIStorageStream);
    storage.init(4096, bytes.length, null);
    const output = Cc["@mozilla.org/binaryoutputstream;1"].createInstance(Ci.nsIBinaryOutputStream);
    output.setOutputStream(storage.getOutputStream(0));
    try { output.writeBytes(bytes, bytes.length); } finally { output.close(); }
    return storage.newInputStream(0);
  }
  function owned(channel) {
    const browser = parent.gBrowser && parent.gBrowser.selectedBrowser;
    if (!browser) return false;
    for (const callbacks of [channel.notificationCallbacks,
      channel.loadGroup && channel.loadGroup.notificationCallbacks]) {
      if (!callbacks) continue;
      try {
        const window = callbacks.getInterface(Ci.nsILoadContext).topWindow;
        if (window && window === browser.contentWindow && window.top === window) return true;
      } catch (_) { }
    }
    return false;
  }
  function install(channel) {
    const before = headers(channel), declared = channel.getResponseHeader("Content-Length");
    const expected = channel.contentLength;
    if (channel.requestMethod !== "GET" || channel.status !== Components.results.NS_OK ||
        channel.responseStatus !== 200 || channel.URI.spec !== expectedURL ||
        channel.originalURI.spec !== expectedURL || !owned(channel) ||
        channel.loadInfo.externalContentPolicyType !== Ci.nsIContentPolicy.TYPE_DOCUMENT ||
        channel.contentType !== "text/html" || channel.contentCharset.toLowerCase() !== "utf-8" ||
        !Number.isSafeInteger(expected) || expected <= 0 || expected > MAX_BYTES || declared !== String(expected)) {
      throw new Error("ineligible document");
    }
    const rawLength = [];
    channel.getOriginalResponseHeader("Content-Length", {visitHeader(name, value) { rawLength.push(value); }});
    if (rawLength.length !== 1 || rawLength[0] !== declared) throw new Error("ambiguous length");
    const security = {"content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; " +
      "base-uri 'none'; frame-ancestors 'none'", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer"};
    for (const [name, value] of Object.entries(security)) {
      if (channel.getResponseHeader(name) !== value) throw new Error("unexpected security header:" + name);
    }
    if (channel.getResponseHeader("Cache-Control").toLowerCase().trim() !== "no-store") {
      throw new Error("cache policy");
    }
    for (const name of ["Content-Encoding", "Transfer-Encoding", "ETag", "Last-Modified", "Digest", "Content-Digest",
      "Content-MD5", "Content-Range", "Accept-Ranges", "Integrity", "Link", "Refresh"]) {
      let value = null;
      try { value = channel.getResponseHeader(name); }
      catch (error) { if (error.result !== Components.results.NS_ERROR_NOT_AVAILABLE) throw error; }
      if (value && !(name === "Content-Encoding" && value.toLowerCase() === "identity")) {
        throw new Error("unsupported metadata:" + name);
      }
    }
    result.headersBefore = before;
    result.declaredBefore = expected;
    result.mode = config.mode;
    result.startDelayed = config.mode === "short";
    let downstream, start = null, records = [], offset = 0, invalid = false, outputStarted = false, stopped = false;
    function forwardStart() {
      if (outputStarted || !start) return;
      outputStarted = true;
      ++result.outputCounts.start;
      event("output", "START", {length: channel.contentLength});
      downstream.onStartRequest(start.request, start.context);
    }
    function forward(record) {
      if (!Components.isSuccessCode(channel.status)) {
        result.downstreamCancelled = true;
        return false;
      }
      ++result.outputCounts.data;
      result.observedBytes += record.bytes.length;
      event("output", "DATA", {offset: record.offset, count: record.bytes.length});
      downstream.onDataAvailable(record.request, record.context, inputFor(record.bytes), record.offset, record.bytes.length);
      return true;
    }
    function flush() {
      forwardStart();
      const held = records;
      records = [];
      for (const record of held) if (!forward(record)) break;
    }
    function lengthMatches(length) {
      return channel.contentLength === length && channel.getResponseHeader("Content-Length") === String(length);
    }
    function setLength(length, api) {
      if (api === "setResponseHeader") channel.setResponseHeader("Content-Length", String(length), false);
      else channel.contentLength = length;
    }
    function shorten(length) {
      for (const api of ["setResponseHeader", "contentLength"]) {
        const attempt = {api, requested: length, set: false, readback: false, restored: false};
        result.attempts.push(attempt);
        try {
          setLength(length, api);
          attempt.set = true;
          attempt.readback = lengthMatches(length) && sameHeaders(before, headers(channel), true);
          if (attempt.readback) return true;
        } catch (error) { attempt.error = code(error); }
        if (!lengthMatches(expected) || !sameHeaders(before, headers(channel))) {
          try { setLength(expected, api); }
          catch (error) { attempt.restoreError = code(error); }
        }
        attempt.restored = lengthMatches(expected) && sameHeaders(before, headers(channel));
        if (!attempt.restored) throw new Error("native length restoration failed");
      }
      return false;
    }
    const listener = {
      QueryInterface(iid) {
        if (iid.equals(Ci.nsISupports) || iid.equals(Ci.nsIStreamListener) || iid.equals(Ci.nsIRequestObserver)) return this;
        throw Components.results.NS_ERROR_NO_INTERFACE;
      },
      onStartRequest(request, context) {
        ++result.inputCounts.start;
        event("input", "START", {length: channel.contentLength});
        if (start || stopped) throw Components.results.NS_ERROR_UNEXPECTED;
        start = {request, context};
        if (config.mode !== "short") forwardStart();
      },
      onDataAvailable(request, context, input, position, count) {
        ++result.inputCounts.data;
        event("input", "DATA", {offset: position, count});
        if (!start || stopped) throw Components.results.NS_ERROR_UNEXPECTED;
        if (invalid || position !== offset || !Number.isSafeInteger(count) || count <= 0 ||
            count > expected - offset || records.length >= MAX_CHUNKS) {
          invalid = true;
          flush();
          result.originalBytes += count;
          if (!Components.isSuccessCode(channel.status)) {
            result.downstreamCancelled = true;
            return;
          }
          ++result.outputCounts.data;
          result.observedBytes += count;
          event("output", "DATA", {offset: position, count, passthrough: true});
          downstream.onDataAvailable(request, context, input, position, count);
          return;
        }
        try {
          const reader = Cc["@mozilla.org/binaryinputstream;1"].createInstance(Ci.nsIBinaryInputStream);
          reader.setInputStream(input);
          const bytes = reader.readBytes(count);
          if (bytes.length !== count) throw Components.results.NS_ERROR_FAILURE;
          result.originalBytes += count;
          records.push({request, context, offset: position, bytes});
          offset += count;
        } catch (error) {
          result.errors.push("DATA:" + code(error));
          result.proofFailure = invalid = true;
          throw error;
        }
      },
      onStopRequest(request, context, status) {
        if (stopped) return;
        stopped = true;
        ++result.inputCounts.stop;
        result.inputStatus = status >>> 0;
        event("input", "STOP", {status: status >>> 0});
        let finalStatus = status;
        try {
          const bytes = records.map(record => record.bytes).join("");
          const head = "<head>" + tag + "</head>";
          const valid = !invalid && status === Components.results.NS_OK && offset === expected &&
            channel.status === Components.results.NS_OK && owned(channel) && channel.URI.spec === expectedURL &&
            bytes.startsWith("<!doctype html><html>" + head + "<body>") && bytes.endsWith("</body></html>") &&
            !/[^\x20-\x7E\t\r\n]/.test(bytes) && bytes.indexOf(tag) === bytes.lastIndexOf(tag) &&
            sameHeaders(before, headers(channel)) && lengthMatches(expected);
          result.validSyntheticBody = valid;
          let changed = null;
          if (valid && config.mode === "baseline") result.capability = true;
          if (valid && config.mode === "space") {
            changed = bytes.replace(tag, " ".repeat(tag.length));
            result.capability = true;
            result.whitespaceDiagnosticOnly = true;
          } else if (valid && config.mode === "short") {
            const candidate = bytes.replace(tag, "");
            result.capability = shorten(candidate.length);
            if (result.capability) changed = candidate;
          }
          result.transformed = changed !== null;
          result.headersAfter = headers(channel);
          result.headersPreserved = sameHeaders(before, result.headersAfter, result.transformed && config.mode === "short");
          result.declaredAfter = channel.contentLength;
          if (changed !== null) {
            records = [];
            forwardStart();
            forward({request, context, offset: 0, bytes: changed});
          } else if ((status >>> 0) === (Components.results.NS_BINDING_ABORTED >>> 0)) {
            records = [];
            result.cancelled = true;
            forwardStart();
          } else flush();
        } catch (error) {
          result.errors.push("STOP:" + code(error));
          result.proofFailure = true;
          finalStatus = Components.results.NS_ERROR_FAILURE;
          records = [];
          try { forwardStart(); } catch (_) { }
        } finally {
          if (finalStatus === Components.results.NS_OK && !Components.isSuccessCode(channel.status)) {
            finalStatus = channel.status;
          }
          result.outputStatus = finalStatus >>> 0;
          ++result.outputCounts.stop;
          event("output", "STOP", {status: finalStatus >>> 0});
          try { downstream.onStopRequest(request, context, finalStatus); }
          catch (error) { result.errors.push("downstream STOP:" + code(error)); }
          records = [];
          downstream = null;
          active = null;
          finished = true;
          result.done = true;
          result.cleanup.listenerClosed = true;
          cleanup();
          publish();
        }
      },
    };
    downstream = channel.QueryInterface(Ci.nsITraceableChannel).setNewListener(listener);
    active = channel;
    result.installed = true;
    removeObserver();
  }
  const observer = {observe(subject) {
    try {
      const channel = subject.QueryInterface(Ci.nsIHttpChannel);
      if (channel.URI.spec !== expectedURL) return;
      install(channel);
    } catch (error) {
      result.errors.push("response:" + code(error));
      cleanup();
      publish();
    }
  }};
  try {
    const file = profileFile("html-head-proof.json");
    if (file.fileSize > 2048) throw new Error("config limit");
    const input = Cc["@mozilla.org/network/file-input-stream;1"].createInstance(Ci.nsIFileInputStream);
    input.init(file, 1, 0, 0);
    try {
      const binary = Cc["@mozilla.org/binaryinputstream;1"].createInstance(Ci.nsIBinaryInputStream);
      binary.setInputStream(input);
      config = JSON.parse(binary.readBytes(file.fileSize));
    } finally { input.close(); }
    const origin = /^http:\/\/127\.0\.0\.1:([0-9]{1,5})$/.exec(config.origin || "");
    if (!origin || Number(origin[1]) < 1 || Number(origin[1]) > 65535 ||
        !/^[a-f0-9]{32}$/.test(config.run || "") || !["baseline", "space", "short"].includes(config.mode)) {
      throw new Error("invalid config");
    }
    expectedURL = config.origin + "/html-head-proof/document?run=" + config.run;
    result.origin = config.origin;
    result.run = config.run;
    tag = '<link rel="preload" as="script" href="/html-head-proof/preload.js?run=' + config.run + '">';
    Services.obs.addObserver(observer, "http-on-examine-response", false);
    observing = true;
    parent.addEventListener("unload", stop, false);
    stopHTMLHeadProof = stop;
    timer = parent.setTimeout(() => { result.timedOut = true; stop(); }, 20000);
    writeResult({ready: true}, "html-head-proof-ready.json");
  } catch (error) {
    result.errors.push("setup:" + code(error));
    cleanup();
    publish();
    writeResult({ready: false, error: result.errors[0]}, "html-head-proof-ready.json");
  }
}

// Test-only sandbox: exercise the private implementation without exporting product APIs.
function observeJSONWildcardAliases() {
  try {
    const sandbox = Cu.Sandbox(Services.scriptSecurityManager.getSystemPrincipal(), { wantComponents: true });
    Services.scriptloader.loadSubScript("chrome://dromyuq/content/scriptlets.jsm", sandbox, "UTF-8");
    const result = Cu.evalInSandbox(`(() => {
      const shared = {x: 1};
      const first = {a: shared, b: shared, c: {}};
      const firstShape = JSON.parse('{"a":{"x":1},"b":{"x":1},"c":{}}');
      const firstTargets = jsonWildcardPruneTargets(first, firstShape,
        {requiredPaths: [], prunePaths: [["a"], ["a", "x"], ["c", "*"]]}, {remaining: 10000});
      if (!firstTargets) throw new Error("First target plan unavailable");
      for (const item of firstTargets) Reflect.deleteProperty(item.target, item.name);
      const detached = {b: 1};
      // Match the native enumeration order used in the original cyclic object.
      const ordered = {}; ordered.a = ordered; ordered.b = detached;
      const orderedShape = JSON.parse('{"a":{"b":{"b":1}},"b":{"b":1}}');
      const secondTargets = jsonWildcardPruneTargets(ordered, orderedShape,
        {requiredPaths: [], prunePaths: [["*", "b"]]}, {remaining: 10000});
      if (!secondTargets) throw new Error("Second target plan unavailable");
      for (const item of secondTargets) Reflect.deleteProperty(item.target, item.name);
      return {firstHasA: Object.prototype.hasOwnProperty.call(first, "a"), firstBX: first.b.x,
        secondHasB: Object.prototype.hasOwnProperty.call(ordered, "b"), detachedB: detached.b};
    })()`, sandbox);
    writeResult({result}, "json-wildcard-alias-result.json");
  } catch (error) {
    writeResult({error: String(error)}, "json-wildcard-alias-result.json");
  }
}

// Observer-only fixture: record the load context of its own loopback targets.
function observePopupFixture(parent) {
  const entries = [];
  const originalBrowser = parent.gBrowser.selectedBrowser;
  const safe = read => { try { return read(); } catch (_) { return null; } };
  const windowURL = win => win ? safe(() => win.location.href) : null;
  const principalURL = principal => principal ? safe(() => principal.URI.spec) : null;
  const observer = {
    observe(subject) {
      const channel = safe(() => subject.QueryInterface(Ci.nsIHttpChannel));
      const url = channel && safe(() => channel.URI.spec);
      if (!url || !/^http:\/\/127\.0\.0\.1:\d+\/popup-target\?/.test(url)) return;
      const callbacks = safe(() => channel.notificationCallbacks);
      const groupCallbacks = safe(() => channel.loadGroup.notificationCallbacks);
      const context = (callbacks && safe(() => callbacks.getInterface(Ci.nsILoadContext))) ||
        (groupCallbacks && safe(() => groupCallbacks.getInterface(Ci.nsILoadContext)));
      const top = context && safe(() => context.topWindow);
      const associated = context && safe(() => context.associatedWindow);
      const loadInfo = safe(() => channel.loadInfo);
      const topURL = windowURL(top);
      const associatedURL = windowURL(associated);
      const topOpenerURL = windowURL(top && safe(() => top.opener));
      const associatedOpenerURL = windowURL(associated && safe(() => associated.opener));
      entries.push({
        url,
        top: topURL,
        associated: associatedURL,
        topOpener: topOpenerURL,
        associatedOpener: associatedOpenerURL,
        topPresent: !!top,
        associatedPresent: !!associated,
        topOpenerPresent: !!(top && safe(() => top.opener)),
        associatedOpenerPresent: !!(associated && safe(() => associated.opener)),
        topIsTarget: topURL === url,
        associatedIsTarget: associatedURL === url,
        topIsFixture: !!topURL && topURL.includes("/popup-fixture?"),
        associatedIsFixture: !!associatedURL && associatedURL.includes("/popup-fixture?"),
        loadingPrincipal: principalURL(loadInfo && safe(() => loadInfo.loadingPrincipal)),
        triggeringPrincipal: principalURL(loadInfo && safe(() => loadInfo.triggeringPrincipal))
      });
    }
  };
  Services.obs.addObserver(observer, "http-on-modify-request", false);
  writeResult({ready: true}, "popup-ready.json");
  function poll() {
    if (!profileFile("popup-stop").exists()) {
      parent.setTimeout(poll, 50);
      return;
    }
    Services.obs.removeObserver(observer, "http-on-modify-request");
    let closedTabs = 0;
    const tabs = Array.from(parent.gBrowser.tabs);
    for (const tab of tabs) {
      const browser = parent.gBrowser.getBrowserForTab(tab);
      const url = safe(() => browser.currentURI.spec) || "";
      if (browser !== originalBrowser && /^http:\/\/127\.0\.0\.1:\d+\/popup-target\?/.test(url)) {
        parent.gBrowser.removeTab(tab);
        ++closedTabs;
      }
    }
    let closedWindows = 0;
    const windows = Services.wm.getEnumerator("navigator:browser");
    while (windows.hasMoreElements()) {
      const win = windows.getNext();
      if (win === parent) continue;
      const url = safe(() => win.gBrowser.selectedBrowser.currentURI.spec) || "";
      if (/^http:\/\/127\.0\.0\.1:\d+\/popup-target\?/.test(url)) {
        win.close();
        ++closedWindows;
      }
    }
    writeResult({entries, closedTabs, closedWindows}, "popup-observations.json");
  }
  parent.setTimeout(poll, 50);
}

function startup() {
  Services.obs.addObserver(ready, BROWSER_READY, false);
  waiting = true;
}

function shutdown() {
  if (stopHTMLHeadProof) stopHTMLHeadProof();
  if (waiting) {
    waiting = false;
    Services.obs.removeObserver(ready, BROWSER_READY);
  }
}

function install() {}
function uninstall() {}
