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
let networkCapabilityStop = null;
let networkResponseStop = null;
let nativeTLSStop = null;
let nativeRequestHeaderStop = null;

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
      if (profileFile("json-descendant-filter-reload").exists()) result.import = importSnapshot(dialog);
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
    if (profileFile("native-local-response-probe").exists()) {
      observeNativeLocalResponse(subject);
    } else if (profileFile("network-intercept-capability-probe").exists()) {
      observeNetworkCapability(subject);
    } else if (profileFile("json-wildcard-alias-probe").exists()) {
      observeJSONWildcardAliases();
    } else if (profileFile("popup-probe").exists()) {
      observePopupFixture(subject);
    } else {
      probe(subject);
    }
  }
};

// Read one synthetic request header at fixed loopback-fixture URLs; never retain or report its value.
function observeNativeRequestHeader() {
  const result = {entries: [], errors: []};
  const topics = ["http-on-opening-request", "http-on-modify-request", "http-on-examine-response"];
  const phases = ["opening", "modify", "response"], registered = [];
  const attempt = read => { try { return {measured: true, value: read()}; } catch (_) { return {measured: false}; } };
  const failure = stage => {
    if (result.errors.length < 8 && !result.errors.includes(stage)) result.errors.push(stage);
  };
  let config, timer, document, group, readyWritten = false, done = false;
  const deadline = Date.now() + 60000;
  const pageURL = () => config.origin + "/native-request-header/page?run=" + config.run;
  const kindFor = uri => {
    if (!config || uri.scheme !== "http") return null;
    for (const kind of ["present", "missing", "nonmatch", "first"]) {
      const origin = kind === "first" ? config.origin : config.thirdOrigin;
      if (uri.spec === origin + "/native-request-header/" + kind + "?run=" + config.run) return kind;
    }
    return null;
  };
  const observer = {observe(subject, topic) {
    try {
      const channel = subject.QueryInterface(Ci.nsIHttpChannel), kind = kindFor(channel.URI);
      if (!kind) return;
      if (result.entries.length >= 16) { failure("entry-overflow"); return; }
      let headerPresent = null, matched = null;
      try {
        const cookie = channel.getRequestHeader("Cookie");
        headerPresent = true;
        if (cookie.length <= 16 * 1024) matched = cookie.toLowerCase().includes("doubleclick.net");
        else failure("cookie-overflow");
      } catch (error) {
        if (error.result === Components.results.NS_ERROR_NOT_AVAILABLE) {
          headerPresent = matched = false;
        } else failure("cookie-" + kind + "-" + phases[topics.indexOf(topic)]);
      }
      const type = attempt(() => channel.loadInfo.externalContentPolicyType);
      const source = attempt(() => channel.loadInfo.loadingDocument);
      const requestGroup = attempt(() => channel.loadGroup);
      result.entries.push({kind, phase: phases[topics.indexOf(topic)], headerPresent, matched, nativeHTTP: true,
        externalType: type.measured ? type.value : null,
        currentDocument: source.measured && document ? source.value === document : null,
        sameGroup: requestGroup.measured && group ? requestGroup.value === group : null});
    } catch (_) { failure("observe"); }
  }};
  const stop = timedOut => {
    if (done) return;
    done = true;
    if (timer) { try { timer.cancel(); } catch (_) { } }
    let removed = 0;
    for (const topic of registered) {
      try { Services.obs.removeObserver(observer, topic); ++removed; } catch (_) { }
    }
    result.cleanupComplete = removed === registered.length;
    result.timedOut = Boolean(timedOut);
    try { writeResult(result, "native-request-header-observed.json"); }
    finally { document = group = timer = null; nativeRequestHeaderStop = null; }
  };
  nativeRequestHeaderStop = () => stop(false);
  try {
    const file = profileFile("native-request-header.json");
    if (file.fileSize > 512) throw new Error("bounded configuration required");
    const input = Cc["@mozilla.org/network/file-input-stream;1"].createInstance(Ci.nsIFileInputStream);
    input.init(file, 0x01, 0, 0);
    try {
      const text = Cc["@mozilla.org/scriptableinputstream;1"].createInstance(Ci.nsIScriptableInputStream);
      text.init(input);
      config = JSON.parse(text.read(512));
    } finally { input.close(); }
    const first = /^http:\/\/first\.dromyuq\.test:(\d{1,5})$/.exec(config.origin);
    const third = /^http:\/\/asset\.other\.test:(\d{1,5})$/.exec(config.thirdOrigin);
    if (!first || !third || first[1] !== third[1] || !/^[a-f0-9]{32}$/.test(config.run)) {
      throw new Error("invalid synthetic fixture configuration");
    }
    for (const topic of topics) { Services.obs.addObserver(observer, topic, false); registered.push(topic); }
    timer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
    timer.initWithCallback({notify() {
      try {
        if (profileFile("native-request-header-stop").exists() || Date.now() >= deadline) {
          stop(Date.now() >= deadline);
          return;
        }
        if (readyWritten) return;
        const parent = Services.wm.getMostRecentWindow("navigator:browser");
        const candidate = parent && parent.gBrowser && parent.gBrowser.selectedBrowser.contentDocument;
        if (!candidate || candidate.documentURI !== pageURL()) return;
        const window = candidate.defaultView;
        if (!window || window.top !== window || candidate.nodePrincipal.URI.prePath !== config.origin) return;
        document = candidate;
        const captured = attempt(() => window.QueryInterface(Ci.nsIInterfaceRequestor)
          .getInterface(Ci.nsIWebNavigation).QueryInterface(Ci.nsIDocumentLoader).loadGroup);
        group = captured.measured ? captured.value : null;
        writeResult({ready: true}, "native-request-header-ready.json");
        readyWritten = true;
      } catch (_) { failure("poll"); stop(false); }
    }}, 50, Ci.nsITimer.TYPE_REPEATING_SLACK);
  } catch (_) { failure("setup"); stop(false); }
}

// Observe actual TLS provenance; the optional group adapter only delegates the browser's own controller.
function observeNativeTLSProvenance() {
  const result = {observerEarly: true, entries: [], entryOverflow: false, errors: [], document: null,
    restored: false, ownerLost: false,
    adapter: {stage: "waiting-document", installed: false, recognized: false, originalControllerPresent: null,
      forwarded: 0, delegations: [], delegationOverflow: false, interceptedDelegated: 0}};
  const topics = ["http-on-opening-request", "http-on-modify-request", "http-on-examine-response"];
  const phases = ["opening", "modify", "response"], registered = [];
  const attempt = read => { try { return {measured: true, value: read()}; } catch (_) { return {measured: false}; } };
  const failure = stage => { if (result.errors.length < 8) result.errors.push(stage); };
  let config, timer, document, window, group, previous, installed;
  let done = false, readyWritten = false, callbackOwned = false, interfaceQueries = 0;
  const deadline = Date.now() + 60000;
  const expectedPage = () => config.origin + "/native-tls-provenance/page?run=" + config.run;
  const kindFor = uri => {
    if (!config || uri.scheme !== "https") return null;
    for (const kind of ["page", "fetch", "xhr", "cross"]) {
      const origin = kind === "cross" ? config.crossOrigin : config.origin;
      if (uri.spec === origin + "/native-tls-provenance/" + kind + "?run=" + config.run) return kind;
    }
    return null;
  };
  const documentState = () => {
    const top = attempt(() => Boolean(window && window.top === window));
    const current = attempt(() => Boolean(document && window && window.top === window &&
      window.document === document && document.documentURI === expectedPage()));
    return {present: Boolean(document), topLevel: top.measured ? top.value : null,
      groupPresent: Boolean(group), current: current.measured ? current.value : null};
  };
  const tlsState = channel => {
    const state = {measured: false, present: null, transportMeasured: false, transportPresent: null,
      certificateMeasured: false, certificatePresent: null};
    const security = attempt(() => channel.securityInfo);
    state.measured = security.measured;
    if (!security.measured) return state;
    state.present = Boolean(security.value);
    if (!security.value) {
      state.transportMeasured = state.certificateMeasured = true;
      state.transportPresent = state.certificatePresent = false;
      return state;
    }
    const transport = attempt(() => security.value.QueryInterface(Ci.nsITransportSecurityInfo));
    state.transportMeasured = transport.measured;
    state.transportPresent = transport.measured ? Boolean(transport.value) : null;
    const certificate = attempt(() => security.value.QueryInterface(Ci.nsISSLStatusProvider).SSLStatus.serverCert);
    state.certificateMeasured = certificate.measured;
    state.certificatePresent = certificate.measured ? Boolean(certificate.value) : null;
    return state;
  };
  const observer = {observe(subject, topic) {
    try {
      const channel = subject.QueryInterface(Ci.nsIHttpChannel), kind = kindFor(channel.URI);
      if (!kind) return;
      if (result.entries.length >= 16) { result.entryOverflow = true; return; }
      const source = attempt(() => channel.loadInfo.loadingDocument);
      const top = attempt(() => Boolean(source.value && source.value.defaultView.top === source.value.defaultView));
      const expected = attempt(() => Boolean(source.value && source.value.documentURI === expectedPage()));
      const sameDocument = source.measured && document ? source.value === document : null;
      const requestGroup = attempt(() => channel.loadGroup);
      const type = attempt(() => channel.loadInfo.externalContentPolicyType);
      result.entries.push({kind, phase: phases[topics.indexOf(topic)], nativeHTTP: true,
        get: channel.requestMethod === "GET", externalType: type.measured ? type.value : null, tls: tlsState(channel),
        source: {measured: source.measured, present: source.measured ? Boolean(source.value) : null,
          topLevel: top.measured ? top.value : null, expectedPage: expected.measured ? expected.value : null,
          currentDocument: sameDocument},
        group: {measured: requestGroup.measured, present: requestGroup.measured ? Boolean(requestGroup.value) : null,
          sameAsDocument: requestGroup.measured && group ? requestGroup.value === group : null}});
    } catch (_) { failure("observe"); }
  }};
  const restore = () => {
    if (!callbackOwned) return;
    if (!installed) { failure("restore-unverified"); return; }
    try {
      if (group.notificationCallbacks === installed) {
        group.notificationCallbacks = previous;
        result.restored = group.notificationCallbacks === previous;
      } else result.ownerLost = true;
      callbackOwned = !result.restored && !result.ownerLost;
    } catch (_) { failure("restore"); }
  };
  const stop = timedOut => {
    if (done) return;
    done = true;
    if (timer) { try { timer.cancel(); } catch (_) { } }
    result.document = documentState();
    restore();
    let removed = 0;
    for (const topic of registered) {
      try { Services.obs.removeObserver(observer, topic); ++removed; } catch (_) { }
    }
    result.timedOut = Boolean(timedOut);
    result.cleanupComplete = removed === registered.length && !callbackOwned;
    try { writeResult(result, "native-tls-provenance-observed.json"); }
    finally {
      document = window = group = previous = installed = timer = null;
      nativeTLSStop = null;
    }
  };
  nativeTLSStop = () => stop(false);
  const installAdapter = () => {
    let stage = "load-group";
    try {
      group = window.QueryInterface(Ci.nsIInterfaceRequestor).getInterface(Ci.nsIWebNavigation)
        .QueryInterface(Ci.nsIDocumentLoader).loadGroup;
      stage = "callbacks";
      previous = group.notificationCallbacks;
      if (!previous) { result.adapter.stage = "no-callbacks"; return; }
      previous.QueryInterface(Ci.nsIInterfaceRequestor);
      stage = "original-controller";
      let originalController;
      try { originalController = previous.getInterface(Ci.nsINetworkInterceptController); }
      catch (error) {
        if (error.result !== Components.results.NS_ERROR_NO_INTERFACE) throw error;
      }
      result.adapter.originalControllerPresent = Boolean(originalController);
      if (!originalController) { result.adapter.stage = "no-original-controller"; return; }
      const originalCallbacks = previous;
      const adapter = {
        QueryInterface(iid) {
          if (iid.equals(Ci.nsISupports) || iid.equals(Ci.nsIInterfaceRequestor) ||
              iid.equals(Ci.nsINetworkInterceptController)) return this;
          return originalCallbacks.QueryInterface(iid);
        },
        getInterface(iid) {
          if (iid.equals(Ci.nsINetworkInterceptController)) { ++interfaceQueries; return this; }
          ++result.adapter.forwarded;
          return originalCallbacks.getInterface(iid);
        },
        shouldPrepareForIntercept(uri, nonSubresource) {
          const kind = kindFor(uri);
          let record = null;
          if (!done && kind) {
            if (result.adapter.delegations.length < 16) {
              record = {kind, nonSubresource: Boolean(nonSubresource), returned: false, decision: null};
              result.adapter.delegations.push(record);
            } else result.adapter.delegationOverflow = true;
          }
          // Preserve the exact native decision; this adapter never claims any channel of its own.
          const decision = originalController.shouldPrepareForIntercept(uri, nonSubresource);
          if (record) { record.returned = true; record.decision = decision; }
          return decision;
        },
        channelIntercepted(channel) {
          if (!done) ++result.adapter.interceptedDelegated;
          return originalController.channelIntercepted(channel);
        },
      };
      stage = "assign";
      group.notificationCallbacks = adapter;
      callbackOwned = true;
      stage = "readback";
      installed = group.notificationCallbacks;
      stage = "recognize";
      const before = interfaceQueries;
      const recognized = installed.getInterface(Ci.nsINetworkInterceptController);
      result.adapter.recognized = Boolean(recognized) && interfaceQueries === before + 1;
      result.adapter.installed = result.adapter.recognized;
      result.adapter.stage = result.adapter.recognized ? "delegating" : "unrecognized";
      if (!result.adapter.recognized) restore();
    } catch (_) {
      result.adapter.stage = "unavailable-" + stage;
      restore();
    }
  };
  try {
    const file = profileFile("native-tls-provenance.json");
    if (file.fileSize > 512) throw new Error("bounded configuration required");
    const input = Cc["@mozilla.org/network/file-input-stream;1"].createInstance(Ci.nsIFileInputStream);
    input.init(file, 0x01, 0, 0);
    try {
      const text = Cc["@mozilla.org/scriptableinputstream;1"].createInstance(Ci.nsIScriptableInputStream);
      text.init(input);
      config = JSON.parse(text.read(512));
    } finally { input.close(); }
    const origin = value => typeof value === "string" && /^https:\/\/127\.0\.0\.1:\d{1,5}$/.test(value);
    if (!origin(config.origin) || !origin(config.crossOrigin) || config.origin === config.crossOrigin ||
        !/^[a-f0-9]{32}$/.test(config.run)) throw new Error("invalid loopback configuration");
    for (const topic of topics) { Services.obs.addObserver(observer, topic, false); registered.push(topic); }
    timer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
    timer.initWithCallback({notify() {
      try {
        if (profileFile("native-tls-provenance-stop").exists() || Date.now() >= deadline) {
          stop(Date.now() >= deadline);
          return;
        }
        if (readyWritten) return;
        const parent = Services.wm.getMostRecentWindow("navigator:browser");
        const candidate = parent && parent.gBrowser && parent.gBrowser.selectedBrowser.contentDocument;
        if (!candidate || candidate.documentURI !== expectedPage()) return;
        document = candidate;
        window = document.defaultView;
        if (!window || window.top !== window || document.nodePrincipal.URI.prePath !== config.origin) return;
        installAdapter();
        result.document = documentState();
        writeResult({ready: true, observerEarly: true, document: result.document, adapter: result.adapter},
          "native-tls-provenance-ready.json");
        readyWritten = true;
      } catch (_) { failure("poll"); stop(false); }
    }}, 50, Ci.nsITimer.TYPE_REPEATING_SLACK);
  } catch (_) { failure("setup"); stop(false); }
}

// Isolated native-channel proof: only this file-backed loopback configuration can authorize fixed responses.
function observeNativeLocalResponse(parent) {
  const result = {stage: "configuration", interfaceQueries: 0, forwarded: 0, errors: [], events: [],
    prepared: {fetch: 0, xhr: 0}, intercepted: {fetch: 0, xhr: 0}, synthesized: {fetch: false, xhr: false},
    checked: {fetch: 0, xhr: 0}, nonSubresource: {fetch: null, xhr: null},
    currentAtPrepare: {fetch: null, xhr: null}, qualified: {fetch: null, xhr: null},
    reset: {fetch: false, xhr: false}, synthesisStep: {fetch: "none", xhr: "none"}, installStep: "none",
    listeners: {fetch: null, xhr: null}, finishDispatch: {fetch: null, xhr: null},
    assigned: false, restored: false, ownerLost: false};
  const topics = ["http-on-opening-request", "http-on-modify-request", "http-on-examine-response"];
  const registered = [], pending = new Set(), claims = new Set();
  let config, document, window, group, previous, installed, adapter, originalController, inner;
  let timer = null, finished = false, armed = false;
  const deadline = Date.now() + 60000;
  const event = (kind, phase) => { if (result.events.length < 32) result.events.push({kind, phase}); };
  const failure = stage => { if (result.errors.length < 8) result.errors.push(stage); };
  const current = () => !finished && armed && group.notificationCallbacks === installed &&
    parent.gBrowser.selectedBrowser.contentDocument === document && window.top === window &&
    window.document === document && document.documentURI === config.origin + "/native-local-response/" +
      config.page + "?run=" + config.run &&
    window.QueryInterface(Ci.nsIInterfaceRequestor).getInterface(Ci.nsIDOMWindowUtils).currentInnerWindowID === inner;
  const kindFor = uri => {
    if (!config || uri.scheme !== "http" || uri.prePath !== config.origin) return null;
    for (const kind of ["fetch", "xhr"]) {
      if (uri.spec === config.origin + "/native-local-response/" + kind + "?run=" + config.run) return kind;
    }
    return null;
  };
  const reset = (intercepted, kind) => {
    try {
      intercepted.resetInterception();
      if (kind) result.reset[kind] = true;
      pending.delete(intercepted);
    }
    catch (_) { failure("reset"); }
  };
  const nativeStatus = read => {
    try {
      const raw = read();
      if (typeof raw !== "number" || !Number.isInteger(raw)) return {measured: false};
      const value = raw >>> 0;
      const names = ["NS_OK", "NS_BINDING_ABORTED", "NS_BINDING_FAILED", "NS_ERROR_NET_PARTIAL_TRANSFER",
        "NS_ERROR_NET_INTERRUPT", "NS_ERROR_CORRUPTED_CONTENT", "NS_ERROR_CACHE_KEY_NOT_FOUND",
        "NS_ERROR_NOT_AVAILABLE", "NS_BASE_STREAM_CLOSED", "NS_ERROR_INTERCEPTION_FAILED",
        "NS_ERROR_FAILURE", "NS_ERROR_UNEXPECTED"];
      const name = names.find(candidate => {
        try { return (Components.results[candidate] >>> 0) === value; } catch (_) { return false; }
      }) || null;
      return {measured: true, value, hex: "0x" + ("00000000" + value.toString(16)).slice(-8), name};
    } catch (_) { return {measured: false}; }
  };
  const hook = (channel, kind, phase) => {
    if (result.listeners[kind]) return;
    const sample = {hook: "guard", hookPhase: phase, starts: 0, dataCalls: 0, bytes: 0, stops: 0, countOverflow: false,
      startForwarded: 0, dataForwarded: 0, stopForwarded: 0, originalThrew: null};
    result.listeners[kind] = sample;
    let original = null;
    const increment = name => {
      if (!finished) {
        if (sample[name] < 32) ++sample[name];
        else sample.countOverflow = true;
      }
    };
    const forward = (phase, callback) => {
      increment(phase + "Forwarded");
      try { return callback(); }
      catch (error) { if (!finished) sample.originalThrew = phase; throw error; }
    };
    try {
      if (!current() || channel.requestMethod !== "GET" || channel.loadGroup !== group ||
          channel.loadInfo.loadingDocument !== document) {
        sample.hook = "declined";
        return;
      }
      sample.hook = "interface";
      const traceable = channel.QueryInterface(Ci.nsITraceableChannel);
      const listener = {
        QueryInterface(iid) {
          if (iid.equals(Ci.nsISupports) || iid.equals(Ci.nsIRequestObserver) || iid.equals(Ci.nsIStreamListener)) {
            return this;
          }
          throw Components.results.NS_ERROR_NO_INTERFACE;
        },
        onStartRequest(request, context) {
          if (!finished) {
            increment("starts");
            sample.startStatus = nativeStatus(() => request.status);
            try { sample.responseStatus = request.QueryInterface(Ci.nsIHttpChannel).responseStatus; } catch (_) { }
            try { sample.contentLength = request.QueryInterface(Ci.nsIChannel).contentLength; } catch (_) { }
          }
          return forward("start", () => original.onStartRequest(request, context));
        },
        onDataAvailable(request, context, input, offset, count) {
          if (!finished) {
            increment("dataCalls");
            if (count > 64 * 1024 - sample.bytes) sample.countOverflow = true;
            sample.bytes += Math.min(count, 64 * 1024 - sample.bytes);
          }
          // Do not consume, copy, wrap, replace or seek the original input stream.
          return forward("data", () => original.onDataAvailable(request, context, input, offset, count));
        },
        onStopRequest(request, context, status) {
          if (!finished) {
            increment("stops");
            sample.stopStatus = nativeStatus(() => status);
            sample.channelStatus = nativeStatus(() => request.status);
          }
          return forward("stop", () => original.onStopRequest(request, context, status));
        },
      };
      sample.hook = "install";
      original = traceable.setNewListener(listener);
      sample.hook = original ? "installed" : "missing-original";
    } catch (error) {
      sample.hookError = nativeStatus(() => error.result);
      sample.hook = "unavailable-" + sample.hook;
    }
  };
  const observer = {observe(subject, topic) {
    try {
      const channel = subject.QueryInterface(Ci.nsIHttpChannel), uri = channel.URI;
      const kind = kindFor(uri);
      if (kind) {
        event(kind, topics[topics.indexOf(topic)]);
        if (topic === "http-on-modify-request") hook(channel, kind, topic);
      }
    } catch (_) { failure("observe"); }
  }};
  const stop = timedOut => {
    if (finished) return;
    armed = false;
    if (timer !== null) { try { parent.clearTimeout(timer); } catch (_) { } }
    for (const kind of ["fetch", "xhr"]) {
      const dispatch = result.finishDispatch[kind];
      if (dispatch && dispatch.queued === 1 && dispatch.ran === 0) dispatch.cancelledOnStop = true;
    }
    for (const intercepted of pending) reset(intercepted, null);
    if (group && installed) {
      try {
        if (group.notificationCallbacks === installed) {
          group.notificationCallbacks = previous;
          result.restored = group.notificationCallbacks === previous;
        } else result.ownerLost = true;
      } catch (_) { failure("restore"); }
    }
    finished = true;
    let removed = 0;
    for (const topic of registered) {
      try { Services.obs.removeObserver(observer, topic); ++removed; } catch (_) { }
    }
    result.timedOut = Boolean(timedOut);
    result.unreleasedInterceptions = pending.size;
    // The native channel owns a pass-through listener through STOP; swapping it back could overwrite another owner.
    result.unsettledListeners = Object.keys(result.listeners).filter(kind => {
      const sample = result.listeners[kind];
      return sample && sample.hook === "installed" && sample.stops !== 1;
    }).length;
    result.cleanupComplete = removed === registered.length && pending.size === 0 && result.unsettledListeners === 0 &&
      (!result.assigned || result.restored || result.ownerLost);
    try { writeResult(result, "native-local-response-result.json"); }
    finally {
      pending.clear();
      document = window = group = previous = installed = adapter = originalController = null;
      networkResponseStop = null;
    }
  };
  networkResponseStop = () => stop(false);
  try {
    const file = profileFile("native-local-response-config.json");
    if (file.fileSize > 512) throw new Error("bounded configuration required");
    const input = Cc["@mozilla.org/network/file-input-stream;1"].createInstance(Ci.nsIFileInputStream);
    input.init(file, 0x01, 0, 0);
    try {
      const text = Cc["@mozilla.org/scriptableinputstream;1"].createInstance(Ci.nsIScriptableInputStream);
      text.init(input);
      config = JSON.parse(text.read(512));
    } finally { input.close(); }
    if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(config.origin) || !/^[a-f0-9]{32}$/.test(config.run) ||
        !["page", "blocked"].includes(config.page)) throw new Error("unsupported configuration");
    if (!("nsINetworkInterceptController" in Ci) || !("nsIInterceptedChannel" in Ci)) {
      result.stage = "unsupported";
      failure("interfaces");
      writeResult({ready: true, stage: result.stage}, "native-local-response-ready.json");
      stop(false);
      return;
    }
    for (const topic of topics) { Services.obs.addObserver(observer, topic, false); registered.push(topic); }
    const poll = () => {
      try {
        if (profileFile("native-local-response-stop").exists() || Date.now() >= deadline) {
          stop(Date.now() >= deadline);
          return;
        }
        if (result.stage === "configuration") {
          const candidate = parent.gBrowser.selectedBrowser.contentDocument;
          if (candidate && candidate.documentURI === config.origin + "/native-local-response/" + config.page +
              "?run=" + config.run) {
            result.stage = "document";
            try {
              result.installStep = "document";
              document = candidate;
              window = document.defaultView;
              if (!window || window.top !== window || document.nodePrincipal.URI.prePath !== config.origin) {
                throw new Error("wrong document");
              }
              result.installStep = "inner";
              inner = window.QueryInterface(Ci.nsIInterfaceRequestor)
                .getInterface(Ci.nsIDOMWindowUtils).currentInnerWindowID;
              if (!Number.isSafeInteger(inner) || inner <= 0) throw new Error("missing inner");
              result.installStep = "load-group";
              group = window.QueryInterface(Ci.nsIInterfaceRequestor).getInterface(Ci.nsIWebNavigation)
                .QueryInterface(Ci.nsIDocumentLoader).loadGroup;
              result.installStep = "callbacks";
              previous = group.notificationCallbacks;
              if (!previous) throw new Error("missing original callbacks");
              previous.QueryInterface(Ci.nsIInterfaceRequestor);
              result.installStep = "original-controller";
              try { originalController = previous.getInterface(Ci.nsINetworkInterceptController); }
              catch (error) { if (error.result !== Components.results.NS_ERROR_NO_INTERFACE) throw error; }
              // Old adapters may be retained by native requests after restoration; keep their forwarding targets valid.
              const originalCallbacks = previous, delegatedController = originalController;
              adapter = {
                QueryInterface(iid) {
                  if (iid.equals(Ci.nsISupports) || iid.equals(Ci.nsIInterfaceRequestor) ||
                      iid.equals(Ci.nsINetworkInterceptController)) return this;
                  return originalCallbacks.QueryInterface(iid);
                },
                getInterface(iid) {
                  if (iid.equals(Ci.nsINetworkInterceptController)) { ++result.interfaceQueries; return this; }
                  ++result.forwarded;
                  return originalCallbacks.getInterface(iid);
                },
                shouldPrepareForIntercept(uri, nonSubresource) {
                  const kind = kindFor(uri);
                  try {
                    if (kind) {
                      ++result.checked[kind];
                      result.nonSubresource[kind] = Boolean(nonSubresource);
                      result.currentAtPrepare[kind] = Boolean(current());
                      event(kind, "inspect");
                    }
                    if (kind && !nonSubresource && result.prepared[kind] === 0 && result.currentAtPrepare[kind]) {
                      ++result.prepared[kind];
                      claims.add(kind);
                      event(kind, "prepare");
                      return true;
                    }
                  } catch (_) { failure("prepare"); }
                  return delegatedController
                    ? delegatedController.shouldPrepareForIntercept(uri, nonSubresource) : false;
                },
                channelIntercepted(intercepted) {
                  let kind = null, callbackActive = true, dispatchState = null;
                  try {
                    const channel = intercepted.channel.QueryInterface(Ci.nsIHttpChannel);
                    kind = kindFor(channel.URI);
                    if (!kind || !claims.has(kind)) {
                      if (delegatedController) return delegatedController.channelIntercepted(intercepted);
                      return reset(intercepted, null);
                    }
                    claims.delete(kind);
                    pending.add(intercepted);
                    result.synthesisStep[kind] = "qualify";
                    const checks = {current: Boolean(current()), prepared: result.prepared[kind] === 1,
                      first: result.intercepted[kind] === 0, get: channel.requestMethod === "GET",
                      group: channel.loadGroup === group, document: channel.loadInfo.loadingDocument === document};
                    result.qualified[kind] = checks;
                    if (!Object.keys(checks).every(name => checks[name])) {
                      event(kind, "decline");
                      return reset(intercepted, kind);
                    }
                    ++result.intercepted[kind];
                    event(kind, "intercept");
                    const body = kind === "fetch" ? "D457 synthesized Fetch text\n" : '{"d457":"local"}';
                    result.synthesisStep[kind] = "status";
                    intercepted.synthesizeStatus(200, "OK");
                    result.synthesisStep[kind] = "headers";
                    intercepted.synthesizeHeader("Content-Type", kind === "fetch"
                      ? "text/plain; charset=utf-8" : "application/json; charset=utf-8");
                    intercepted.synthesizeHeader("Content-Length", String(body.length));
                    result.synthesisStep[kind] = "body";
                    const count = intercepted.responseBody.write(body, body.length);
                    if (count !== body.length) throw new Error("short fixed write");
                    dispatchState = {queued: 0, ran: 0, outsideCallback: null, cancelledOnStop: false,
                      scope: null, staleReset: false, atQueue: nativeStatus(() => channel.status)};
                    result.finishDispatch[kind] = dispatchState;
                    const state = dispatchState;
                    result.synthesisStep[kind] = "queued-finish";
                    Services.tm.mainThread.dispatch({run() {
                      ++state.ran;
                      state.outsideCallback = !callbackActive;
                      if (state.cancelledOnStop || !pending.has(intercepted)) return;
                      try {
                        const scope = {current: Boolean(current()), uri: kindFor(channel.URI) === kind,
                          get: channel.requestMethod === "GET", group: channel.loadGroup === group,
                          document: channel.loadInfo.loadingDocument === document};
                        state.scope = scope;
                        if (!state.outsideCallback || !Object.keys(scope).every(name => scope[name])) {
                          state.staleReset = true;
                          reset(intercepted, kind);
                          return;
                        }
                        state.beforeFinish = nativeStatus(() => channel.status);
                        result.synthesisStep[kind] = "finish";
                        intercepted.finishSynthesizedResponse("");
                        state.afterFinish = nativeStatus(() => channel.status);
                        result.synthesisStep[kind] = "complete";
                        result.synthesized[kind] = true;
                        event(kind, "finish");
                        pending.delete(intercepted);
                      } catch (_) { failure("deferred-finish-" + kind); reset(intercepted, kind); }
                    }}, Ci.nsIThread.DISPATCH_NORMAL);
                    ++state.queued;
                    event(kind, "dispatch");
                  } catch (_) { failure(kind ? "synthesize-" + kind : "intercept"); reset(intercepted, kind); }
                  finally {
                    callbackActive = false;
                    if (dispatchState && dispatchState.queued === 1) event(kind, "callback-exit");
                  }
                },
              };
              result.installStep = "assign";
              group.notificationCallbacks = adapter;
              result.assigned = true;
              result.installStep = "readback";
              installed = group.notificationCallbacks;
              const queries = result.interfaceQueries;
              result.installStep = "recognize";
              const recognized = installed.getInterface(Ci.nsINetworkInterceptController);
              if (!recognized || result.interfaceQueries !== queries + 1) throw new Error("unrecognized adapter");
              armed = true;
              result.stage = "installed";
              result.installStep = "complete";
            } catch (_) {
              result.stage = "unsupported";
              failure("install-" + result.installStep);
            }
            writeResult({ready: true, stage: result.stage}, "native-local-response-ready.json");
          }
        }
        timer = parent.setTimeout(poll, 50);
      } catch (_) {
        failure("poll-" + result.stage);
        stop(false);
      }
    };
    timer = parent.setTimeout(poll, 0);
  } catch (_) { failure(result.stage); stop(false); }
}

// Read-only capability proof; it never installs a controller or changes a channel/loadGroup callback.
function observeNetworkCapability(parent) {
  const attempt = read => { try { return {measured: true, value: read()}; } catch (_) { return {measured: false}; } };
  const capability = name => {
    const found = attempt(() => name in Ci);
    if (!found.measured) return {measured: false, exposed: null};
    if (!found.value) return {measured: true, exposed: false};
    const iid = attempt(() => Ci[name]);
    return {measured: iid.measured, exposed: iid.measured ? Boolean(iid.value) : null};
  };
  const callbacks = value => {
    if (!value.measured) return {measured: false, present: null, requestor: null};
    if (!value.value) return {measured: true, present: false, requestor: false};
    try {
      return {measured: true, present: true,
        requestor: Boolean(value.value.QueryInterface(Ci.nsIInterfaceRequestor))};
    } catch (error) {
      const absent = error.result === Components.results.NS_ERROR_NO_INTERFACE;
      return {measured: absent, present: true, requestor: absent ? false : null};
    }
  };
  const interfaces = {controller: capability("nsINetworkInterceptController"),
    interceptedChannel: capability("nsIInterceptedChannel")};
  const topics = ["http-on-opening-request", "http-on-modify-request", "http-on-examine-response"];
  const records = new Map(), registered = [];
  let timer = null, finished = false, unexpected = 0;
  const deadline = Date.now() + 60000;
  const observer = {observe(subject, topic) {
    try {
      const channel = subject.QueryInterface(Ci.nsIHttpChannel), uri = channel.URI;
      if (uri.scheme !== "http" || uri.host !== "127.0.0.1") return;
      const match = /^http:\/\/127\.0\.0\.1:\d+\/network-intercept-capability\/(fetch|xhr)(\?run=[a-f0-9]{32})$/
        .exec(uri.spec);
      if (!match) return;
      const kind = match[1];
      if (channel.requestMethod !== "GET") { ++unexpected; return; }
      let record = records.get(kind);
      if (!record) {
        if (records.size >= 2) { ++unexpected; return; }
        const group = attempt(() => channel.loadGroup);
        const ownCallbacks = attempt(() => channel.notificationCallbacks);
        const groupCallbacks = attempt(() => group.value.notificationCallbacks);
        const document = attempt(() => channel.loadInfo.loadingDocument);
        const top = attempt(() => document.value.defaultView.top === document.value.defaultView);
        const source = attempt(() => document.value.documentURI === uri.prePath +
          "/network-intercept-capability/page" + match[2]);
        // A document's own docshell is a document loader; compare its native group with the real request group.
        const documentGroup = attempt(() => document.value.defaultView.QueryInterface(Ci.nsIInterfaceRequestor)
          .getInterface(Ci.nsIWebNavigation).QueryInterface(Ci.nsIDocumentLoader).loadGroup);
        record = {channel, group, ownCallbacks, groupCallbacks,
          result: {kind, phases: [], sameChannel: true, callbacksUnchanged: true, groupCallbacksUnchanged: true,
            requestGroup: {measured: group.measured, present: group.measured ? Boolean(group.value) : null},
            ownCallbacks: callbacks(ownCallbacks), groupCallbacks: callbacks(groupCallbacks),
            document: {measured: document.measured, present: document.measured ? Boolean(document.value) : null,
              topLevel: top.measured ? top.value : null, sourceMatches: source.measured ? source.value : null},
            documentGroup: {measured: documentGroup.measured,
              present: documentGroup.measured ? Boolean(documentGroup.value) : null,
              sameAsRequest: documentGroup.measured && group.measured ? documentGroup.value === group.value : null}}};
        records.set(kind, record);
      }
      if (record.result.phases.length >= 6) { ++unexpected; return; }
      record.result.phases.push(topics.indexOf(topic));
      record.result.sameChannel = record.result.sameChannel && record.channel === channel;
      const own = attempt(() => channel.notificationCallbacks);
      const group = attempt(() => channel.loadGroup.notificationCallbacks);
      record.result.callbacksUnchanged = own.measured && record.ownCallbacks.measured &&
        record.result.callbacksUnchanged !== null
        ? record.result.callbacksUnchanged && own.value === record.ownCallbacks.value : null;
      record.result.groupCallbacksUnchanged = group.measured && record.groupCallbacks.measured &&
        record.result.groupCallbacksUnchanged !== null
        ? record.result.groupCallbacksUnchanged && group.value === record.groupCallbacks.value : null;
    } catch (_) { ++unexpected; }
  }};
  const stop = timedOut => {
    if (finished) return;
    finished = true;
    if (timer !== null) { try { parent.clearTimeout(timer); } catch (_) { } }
    let removed = 0;
    for (const topic of registered) {
      try { Services.obs.removeObserver(observer, topic); ++removed; } catch (_) { }
    }
    try {
      writeResult({interfaces, phaseOrder: ["opening", "modify", "response"],
        entries: Array.from(records.values(), record => record.result), unexpected,
        timedOut: Boolean(timedOut), cleanupComplete: removed === registered.length}, "network-intercept-result.json");
    } finally {
      records.clear();
      networkCapabilityStop = null;
    }
  };
  networkCapabilityStop = () => stop(false);
  try {
    for (const topic of topics) { Services.obs.addObserver(observer, topic, false); registered.push(topic); }
    writeResult({ready: true, interfaces}, "network-intercept-ready.json");
    const poll = () => {
      if (profileFile("network-intercept-stop").exists() || Date.now() >= deadline) {
        stop(Date.now() >= deadline);
      } else timer = parent.setTimeout(poll, 50);
    };
    timer = parent.setTimeout(poll, 50);
  } catch (_) {
    ++unexpected;
    stop(false);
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
  if (profileFile("native-request-header.json").exists()) {
    observeNativeRequestHeader();
    return;
  }
  if (profileFile("native-tls-provenance.json").exists()) {
    observeNativeTLSProvenance();
    return;
  }
  Services.obs.addObserver(ready, BROWSER_READY, false);
  waiting = true;
}

function shutdown() {
  if (nativeRequestHeaderStop) { try { nativeRequestHeaderStop(); } catch (_) { } }
  if (nativeTLSStop) { try { nativeTLSStop(); } catch (_) { } }
  if (networkResponseStop) { try { networkResponseStop(); } catch (_) { } }
  if (networkCapabilityStop) { try { networkCapabilityStop(); } catch (_) { } }
  if (waiting) {
    waiting = false;
    Services.obs.removeObserver(ready, BROWSER_READY);
  }
}

function install() {}
function uninstall() {}
