// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

// Test support installed only by the loopback harness in disposable profiles.
const { classes: Cc, interfaces: Ci, utils: Cu, results: Cr } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
const { AddonManager } = Cu.import("resource://gre/modules/AddonManager.jsm", {});
const BROWSER_READY = "browser-delayed-startup-finished";
const ADDON = "dromyuq@ttldtor";
let waiting = false;
let nativeJSONProbe = null;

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
  let deadline = Date.now() + 30000;
  while (!profileFile("reload-stop").exists()) {
    if (profileFile("reload-" + index + ".go").exists()) {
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
    if (profileFile("dromyuq-native-json-stream-probe.json").exists()) {
      startNativeJSONProbe();
    } else if (profileFile("popup-probe").exists()) {
      observePopupFixture(subject);
    } else {
      probe(subject);
    }
  }
};

function nativeJSONMarker() {
  const file = profileFile("dromyuq-native-json-stream-probe.json");
  if (!file.isFile() || file.fileSize <= 0 || file.fileSize > 256) return null;
  const input = Cc["@mozilla.org/network/file-input-stream;1"].createInstance(Ci.nsIFileInputStream);
  input.init(file, 1, 0, 0);
  try {
    const reader = Cc["@mozilla.org/binaryinputstream;1"].createInstance(Ci.nsIBinaryInputStream);
    reader.setInputStream(input);
    const marker = JSON.parse(reader.readBytes(file.fileSize));
    return marker && typeof marker.run === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(marker.run) &&
      Number.isInteger(marker.port) &&
      marker.port > 0 && marker.port <= 65535 &&
      (marker.mode === undefined || marker.mode === "resize" || marker.mode === "prune" ||
       marker.mode === "origin") ? marker : null;
  } finally { input.close(); }
}

function nativeJSONInput(bytes) {
  const storage = Cc["@mozilla.org/storagestream;1"].createInstance(Ci.nsIStorageStream);
  storage.init(4096, bytes.length, null);
  const output = Cc["@mozilla.org/binaryoutputstream;1"].createInstance(Ci.nsIBinaryOutputStream);
  output.setOutputStream(storage.getOutputStream(0));
  try { output.writeBytes(bytes, bytes.length); } finally { output.close(); }
  return storage.newInputStream(0);
}

function startNativeJSONProbe() {
  let marker;
  try { marker = nativeJSONMarker(); } catch (_) { }
  if (!marker) {
    writeResult({ready: false, error: "Invalid native JSON fixture marker"}, "native-json-stream-ready.json");
    return;
  }
  if (marker.mode === "origin") {
    startNativeJSONOrigin(marker);
    return;
  }
  const resize = marker.mode === "resize";
  const prune = marker.mode === "prune";
  const expected = prune ? '{"value":0,"discard":true}' : '{"value":0}';
  const changed = prune ? '{"value":0}'.padEnd(expected.length, " ") : resize ? '{"value":10}' : '{"value":1}';
  const paths = prune ? ["edit", "xhr-text", "xhr-json"] : ["edit"];
  const urls = new Map(paths.map(name =>
    ["http://127.0.0.1:" + marker.port + "/native-json-stream/" + name + "?run=" + marker.run, name]));
  const session = { active: new Set(), entries: [] };
  const mode = marker.mode || "same-size";
  const publish = () => writeResult({run: marker.run, mode, entries: session.entries}, "native-json-stream-probe.json");
  const observer = {
    observe(subject) {
      try {
        const channel = subject.QueryInterface(Ci.nsIHttpChannel);
        const name = urls.get(channel.URI.asciiSpec);
        if (nativeJSONProbe !== session || !name || session.entries.length >= 16 || session.active.size >= 16) return;
        if (prune && channel.getResponseHeader("Cache-Control").trim().toLowerCase() !== "no-store") return;
        let encoding = "";
        try { encoding = channel.getResponseHeader("Content-Encoding").trim().toLowerCase(); } catch (_) { }
        if (channel.status !== Cr.NS_OK || channel.responseStatus !== 200 || channel.requestMethod !== "GET" ||
            channel.contentType !== "application/json" || channel.contentCharset.toLowerCase() !== "utf-8" ||
            (encoding !== "" && encoding !== "identity") || channel.contentLength !== expected.length ||
            channel.getResponseHeader("Content-Length").trim() !== String(expected.length)) return;
        const entry = {edited: false, stopped: false, reason: "pending", events: []};
        if (prune) entry.name = name;
        session.entries.push(entry);
        let original = null, records = [], offset = 0;
        let started = false, stopped = false, invalid = false, fatal = false, readFailed = false;
        let startRecord = null, deliveredStart = false;
        let downstreamStatus = Cr.NS_OK;
        const active = request => {
          if (!original) return false;
          const status = request.QueryInterface(Ci.nsIRequest).status;
          if (!Components.isSuccessCode(status)) downstreamStatus = status;
          return Components.isSuccessCode(downstreamStatus);
        };
        const event = name => { if (entry.events.length < 20) entry.events.push(name); };
        const deliverStart = () => {
          if (deliveredStart) return;
          if (!startRecord) throw Cr.NS_ERROR_UNEXPECTED;
          deliveredStart = true;
          entry.startLength = channel.contentLength;
          entry.startHeader = channel.getResponseHeader("Content-Length");
          event("start");
          original.onStartRequest(startRecord.request, startRecord.context);
        };
        const headerLengthIs = length => channel.contentLength === length &&
          channel.getResponseHeader("Content-Length").trim() === String(length);
        const resizeHeader = () => {
          try {
            channel.setResponseHeader("Content-Length", String(changed.length), false);
            if (headerLengthIs(changed.length)) return true;
            entry.reason = "header-verification-failed";
          } catch (error) {
            entry.reason = "header-operation-unsupported";
            entry.headerError = error.result || String(error);
          }
          try {
            if (!headerLengthIs(expected.length)) {
              channel.setResponseHeader("Content-Length", String(expected.length), false);
            }
            if (headerLengthIs(expected.length)) return false;
          } catch (_) { }
          entry.reason = "header-restore-failed";
          channel.cancel(Cr.NS_ERROR_FAILURE);
          throw Cr.NS_ERROR_FAILURE;
        };
        const forward = (record, bytes = record.bytes) => {
          deliverStart();
          if (!active(record.request)) return false;
          event("data");
          original.onDataAvailable(record.request, record.context, nativeJSONInput(bytes), record.offset, record.count);
          return active(record.request);
        };
        const flush = () => {
          const held = records;
          records = [];
          for (const record of held) {
            if (!active(record.request)) break;
            forward(record);
          }
        };
        const listener = {
          QueryInterface(iid) {
            if (iid.equals(Ci.nsISupports) || iid.equals(Ci.nsIStreamListener) || iid.equals(Ci.nsIRequestObserver))
              return this;
            throw Cr.NS_ERROR_NO_INTERFACE;
          },
          invalidate() { invalid = true; },
          onStartRequest(request, context) {
            if (started || stopped) throw Cr.NS_ERROR_UNEXPECTED;
            started = true;
            startRecord = {request, context};
            // Resize mode must know both the body and native header outcome before exposing response headers.
            if (!resize) {
              try { deliverStart(); } catch (error) { fatal = true; throw error; }
            }
          },
          onDataAvailable(request, context, input, position, count) {
            if (!started || stopped || fatal) throw Cr.NS_ERROR_UNEXPECTED;
            if (invalid || position !== offset || !Number.isSafeInteger(count) || count <= 0 ||
                count > expected.length - offset || records.length >= 16) {
              invalid = true;
              try {
                deliverStart();
                flush();
                if (active(request)) {
                  event("data");
                  original.onDataAvailable(request, context, input, position, count);
                  active(request);
                }
              } catch (error) { fatal = true; throw error; }
              return;
            }
            try {
              const reader = Cc["@mozilla.org/binaryinputstream;1"].createInstance(Ci.nsIBinaryInputStream);
              reader.setInputStream(input);
              const bytes = reader.readBytes(count);
              if (bytes.length !== count) throw Cr.NS_ERROR_FAILURE;
              records.push({request, context, offset: position, count, bytes});
              offset += count;
            } catch (error) { fatal = readFailed = true; throw error; }
          },
          onStopRequest(request, context, status) {
            if (stopped) return;
            stopped = true;
            let finalStatus = status;
            try {
              if ((status >>> 0) === (Cr.NS_BINDING_ABORTED >>> 0)) {
                entry.reason = "aborted";
                records = [];
              } else if (!fatal) {
                const bytes = records.map(record => record.bytes).join("");
                if (started && !invalid && status === Cr.NS_OK && offset === expected.length &&
                    nativeJSONProbe === session && bytes === expected) {
                  if (!resize || resizeHeader()) {
                    const record = records[0];
                    records = [];
                    entry.edited = forward({request, context: record.context, offset: 0,
                      count: changed.length}, changed);
                    const success = prune ? "pruned" : resize ? "resized" : "same-size";
                    entry.reason = entry.edited ? success : "downstream-inactive";
                  } else flush();
                } else {
                  entry.reason = status !== Cr.NS_OK ? "transport-status" : invalid ? "stream-ineligible" :
                    nativeJSONProbe !== session ? "session-inactive" : "body-mismatch";
                  flush();
                }
              } else if (readFailed) {
                entry.reason = "read-failed";
                flush();
              }
            } catch (_) {
              fatal = true;
              if (entry.reason === "pending") entry.reason = "stream-forward-failed";
            }
            finally {
              try { deliverStart(); } catch (_) { fatal = true; entry.reason = "downstream-start-failed"; }
              if (fatal && status === Cr.NS_OK) finalStatus = Cr.NS_ERROR_FAILURE;
              else if (status === Cr.NS_OK && !Components.isSuccessCode(downstreamStatus)) {
                finalStatus = downstreamStatus;
              }
              event("stop");
              try { original.onStopRequest(request, context, finalStatus); } catch (_) { }
              records = [];
              original = null;
              startRecord = null;
              session.active.delete(listener);
              entry.stopped = true;
              entry.status = finalStatus;
              try { publish(); } catch (_) { }
            }
          },
        };
        original = channel.QueryInterface(Ci.nsITraceableChannel).setNewListener(listener);
        session.active.add(listener);
      } catch (_) {
        // A nonmatching or unavailable lab channel retains its original listener and headers.
      }
    },
  };
  session.observer = observer;
  session.topic = "http-on-examine-response";
  Services.obs.addObserver(observer, "http-on-examine-response", false);
  nativeJSONProbe = session;
  writeResult({ready: true, run: marker.run, port: marker.port, mode}, "native-json-stream-ready.json");
}

function startNativeJSONOrigin(marker) {
  const prefix = "http://127.0.0.1:" + marker.port + "/native-json-origin/";
  const names = ["fetch", "xhr", "frame-fetch", "redirect", "redirect-target"];
  const urls = new Map(names.map(name => [prefix + name + "?run=" + marker.run, name]));
  const safe = read => {
    try {
      const value = read();
      return value === undefined ? null : value;
    } catch (_) { return null; }
  };
  const session = { active: new Set(), entries: [], topics: ["http-on-modify-request", "http-on-examine-response"] };
  const observer = { observe(subject, topic) {
    try {
      const channel = subject.QueryInterface(Ci.nsIHttpChannel);
      const url = channel.URI.asciiSpec;
      const name = urls.get(url);
      if (nativeJSONProbe !== session || !name || channel.requestMethod !== "GET" || session.entries.length >= 16) return;
      const info = channel.loadInfo;
      const callbacks = safe(() => channel.notificationCallbacks);
      const group = safe(() => channel.loadGroup.notificationCallbacks);
      const context = (callbacks && safe(() => callbacks.getInterface(Ci.nsILoadContext))) ||
        (group && safe(() => group.getInterface(Ci.nsILoadContext)));
      const associated = context && safe(() => context.associatedWindow);
      const top = context && safe(() => context.topWindow);
      const entry = { name, phase: topic === "http-on-modify-request" ? "request" : "response",
        url, originalURI: safe(() => channel.originalURI.asciiSpec),
        externalType: info ? safe(() => info.externalContentPolicyType) : null,
        internalType: info ? safe(() => info.internalContentPolicyType) : null,
        typeFetch: safe(() => Ci.nsIContentPolicy.TYPE_FETCH),
        typeXHR: safe(() => Ci.nsIContentPolicy.TYPE_XMLHTTPREQUEST),
        loadingPrincipal: info ? safe(() => info.loadingPrincipal.URI.spec) : null,
        loadingDocument: info ? safe(() => info.loadingDocument.documentURI) : null,
        loadingDocumentIsOwner: info && associated ? safe(() => {
          const document = info.loadingDocument;
          return document ? document === associated.document : null;
        }) : null,
        associated: associated ? safe(() => associated.location.href) : null,
        top: top ? safe(() => top.location.href) : null,
        associatedIsTop: associated && top ? associated === top : null };
      session.entries.push(entry);
      writeResult({run: marker.run, mode: "origin", entries: session.entries}, "native-json-origin-probe.json");
    } catch (_) { }
  } };
  session.observer = observer;
  nativeJSONProbe = session;
  const registered = [];
  try {
    for (const topic of session.topics) {
      Services.obs.addObserver(observer, topic, false);
      registered.push(topic);
    }
  } catch (error) {
    for (const topic of registered) {
      try { Services.obs.removeObserver(observer, topic); } catch (_) { }
    }
    nativeJSONProbe = null;
    throw error;
  }
  writeResult({ready: true, run: marker.run, port: marker.port, mode: "origin"}, "native-json-stream-ready.json");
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
  if (waiting) {
    waiting = false;
    Services.obs.removeObserver(ready, BROWSER_READY);
  }
  const session = nativeJSONProbe;
  nativeJSONProbe = null;
  if (session) {
    try {
      for (const topic of session.topics || [session.topic || "http-on-examine-response"]) {
        try { Services.obs.removeObserver(session.observer, topic); } catch (_) { }
      }
    } finally { for (const listener of session.active) listener.invalidate(); }
  }
}

function install() {}
function uninstall() {}
