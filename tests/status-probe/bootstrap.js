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
let watchingFrameReplacement = false;

const frameReplacementProbe = { observe(subject) {
  try {
    const document = subject.QueryInterface(Ci.nsIDOMDocument);
    const window = document.defaultView;
    if (!window || window === window.top || !window.top.document.documentURI.includes("/frame-replacement/page")) return;
    const uri = document.documentURI;
    if (!uri.startsWith("data:text/html;charset=utf-8,") && !uri.includes("/frame-replacement/target")) return;
    const principal = document.nodePrincipal;
    writeResult({uri, principal: principal && principal.origin}, "frame-replacement-probe.json");
  } catch (error) {
    writeResult({error: String(error)}, "frame-replacement-observer-error.json");
  }
} };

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

async function checkActivity(dialog, parent) {
  const pause = ms => new Promise(resolve => dialog.setTimeout(resolve, ms));
  const deadline = Date.now() + 20000;
  while (!profileFile("activity-ready.go").exists()) {
    if (Date.now() >= deadline) throw new Error("Filtering activity fixture did not become ready.");
    await pause(50);
  }
  const doc = dialog.document;
  const browser = parent.gBrowser;
  const original = browser.selectedTab;
  const button = doc.getElementById("view-filtering-activity");
  const get = () => ({page: doc.getElementById("page-activity").value,
    cosmetic: doc.getElementById("page-cosmetic-activity").value,
    session: doc.getElementById("blocked-requests").value, journal: doc.getElementById("activity-journal").value});
  button.doCommand();
  const first = get();
  const tab = browser.addTab("about:blank");
  try {
    browser.selectedTab = tab;
    await pause(750);
    const otherTab = get();
    browser.selectedTab = original;
    await pause(750);
    const restored = get();
    const uri = browser.selectedBrowser.currentURI;
    const blank = uri.prePath + "/activity-log/blank?" + uri.QueryInterface(Ci.nsIURL).query;
    browser.selectedBrowser.loadURI(blank);
    while (browser.selectedBrowser.contentDocument.documentURI !== blank) {
      if (Date.now() >= deadline) throw new Error("Second activity page did not load.");
      await pause(50);
    }
    await pause(750);
    return {first, otherTab, restored, nextPage: get()};
  } finally {
    browser.removeTab(tab);
  }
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
    const candidateVersion = /^([0-9]+\.[0-9]+\.[0-9]+)pre[1-9][0-9]*$/.exec(addon.version);
    if (candidateVersion) {
      result.candidate = {version: addon.version, beforeFinal: Services.vc.compare(addon.version, candidateVersion[1]) < 0};
    }
    if (profileFile("activity-probe").exists()) {
      writeResult(result);
      result.activity = await checkActivity(dialog, parent);
      writeResult(result.activity, "activity.json");
    } else if (dynamicUI) {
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
      if (profileFile("reload-delay-done").exists()) {
        // Exercise a shutdown acknowledgement later than the former two-second deadline.
        await new Promise(resolve => dialog.setTimeout(resolve, 2250));
      }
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
    stopReadyObserver();
    if (profileFile("json-wildcard-alias-probe").exists()) {
      observeJSONWildcardAliases();
    } else if (profileFile("native-file-install.xpi").exists()) {
      observeFileInstall();
    } else if (profileFile("popup-probe").exists()) {
      observePopupFixture(subject);
    } else {
      probe(subject);
    }
  }
};

async function observeFileInstall() {
  try {
    const file = profileFile("native-file-install.xpi");
    const candidate = await new Promise(resolve => AddonManager.getInstallForFile(file, resolve));
    const result = await new Promise(resolve => {
      candidate.addListener({
        onInstallFailed(install) { resolve({kind: "install-failed", errorCode: install.error}); },
        onInstallEnded() { resolve({kind: "installed"}); },
      });
      candidate.install();
    });
    const addon = await new Promise(resolve => AddonManager.getAddonByID(ADDON, resolve));
    writeResult({...result, version: addon && addon.version, active: addon && addon.isActive}, "native-file-install.json");
  } catch (error) {
    writeResult({error: String(error)}, "native-file-install.json");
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
  const isFixtureTarget = url =>
    /^http:\/\/(?:127\.0\.0\.1|content\.popunder-(?:source|other)\.test|ad\.popunder-target\.test):\d+\/popup-target\?/
      .test(url);
  const observer = {
    observe(subject) {
      const channel = safe(() => subject.QueryInterface(Ci.nsIHttpChannel));
      const url = channel && safe(() => channel.URI.spec);
      if (!url || !isFixtureTarget(url)) return;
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
      const original = safe(() => originalBrowser.contentWindow);
      const requestor = top && safe(() => top.QueryInterface(Ci.nsIInterfaceRequestor));
      const docShell = requestor && safe(() =>
        requestor.getInterface(Ci.nsIWebNavigation).QueryInterface(Ci.nsIDocShell));
      const windowUtils = requestor && safe(() => requestor.getInterface(Ci.nsIDOMWindowUtils));
      const liveChildren = Array.from(parent.gBrowser.browsers, browser => {
        const child = safe(() => browser.contentWindow);
        const address = windowURL(child);
        return top && child && safe(() => !child.closed && child.opener === top) &&
          isFixtureTarget(address) ? address : null;
      }).filter(Boolean);
      entries.push({
        url,
        top: topURL,
        originalTop: !!top && top === original,
        when: Date.now(),
        topDocumentPrincipal: principalURL(top && safe(() => top.document.nodePrincipal)),
        referrer: safe(() => channel.referrer.spec),
        loadFlags: channel.loadFlags,
        docShellLoadType: docShell && safe(() => docShell.loadType),
        normalCommand: Ci.nsIDocShell.LOAD_CMD_NORMAL,
        linkFlag: Ci.nsIWebNavigation.LOAD_FLAGS_IS_LINK,
        handlingInput: windowUtils && safe(() => windowUtils.isHandlingUserInput),
        gesture: safe(() => loadInfo.hasValidUserGestureActivation()),
        liveChildren,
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
    const originalAfter = windowURL(safe(() => originalBrowser.contentWindow));
    let closedTabs = 0;
    const tabs = Array.from(parent.gBrowser.tabs);
    for (const tab of tabs) {
      const browser = parent.gBrowser.getBrowserForTab(tab);
      const url = safe(() => browser.currentURI.spec) || "";
      if (browser !== originalBrowser && isFixtureTarget(url)) {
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
      if (isFixtureTarget(url)) {
        win.close();
        ++closedWindows;
      }
    }
    writeResult({entries, originalAfter, closedTabs, closedWindows}, "popup-observations.json");
  }
  parent.setTimeout(poll, 50);
}

function startup() {
  Services.obs.addObserver(ready, BROWSER_READY, false);
  waiting = true;
  if (profileFile("frame-replacement-probe").exists()) {
    Services.obs.addObserver(frameReplacementProbe, "document-element-inserted", false);
    watchingFrameReplacement = true;
  }
}

function stopReadyObserver() {
  if (waiting) {
    waiting = false;
    Services.obs.removeObserver(ready, BROWSER_READY);
  }
}

function shutdown() {
  stopReadyObserver();
  if (watchingFrameReplacement) {
    watchingFrameReplacement = false;
    Services.obs.removeObserver(frameReplacementProbe, "document-element-inserted");
  }
}

function install() {}
function uninstall() {}
