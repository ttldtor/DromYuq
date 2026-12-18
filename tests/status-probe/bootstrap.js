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
let nonHttpPopupObserver = null;
let nonHttpPopupReady = null;
let nonHttpPopupWindow = null;
let nonHttpPopupListener = null;
let nonHttpPopupProgress = null;
let preloadPolicyFactory = null;
let nonHttpTabOpen = null;
const PRELOAD_POLICY_CLASS = Components.ID("{488dd9df-3f24-43b0-a132-a04638813900}");
const PRELOAD_POLICY_CONTRACT = "@ttldtor/dromyuq-preload-probe;1";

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
    if (importing) {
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
    if (profileFile("popup-probe").exists()) {
      observePopupFixture(subject);
    } else {
      probe(subject);
    }
  }
};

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
  if (profileFile("nonhttp-popup-probe").exists()) {
    const observations = [];
    const safe = read => { try { return read(); } catch (_) { return null; } };
    const policyEvents = [];
    const browserIds = new WeakMap();
    const ownerIds = new WeakMap();
    let nextOwnerId = 1;
    const ownerId = win => {
      if (!win) return null;
      if (!ownerIds.has(win)) ownerIds.set(win, nextOwnerId++);
      return ownerIds.get(win);
    };
    let nextBrowserId = 1;
    const browserId = browser => {
      if (!browser) return null;
      if (!browserIds.has(browser)) browserIds.set(browser, nextBrowserId++);
      return browserIds.get(browser);
    };
    const { XPCOMUtils: PolicyXPCOMUtils } = Cu.import("resource://gre/modules/XPCOMUtils.jsm", {});
    const policy = {
      QueryInterface: PolicyXPCOMUtils.generateQI([Ci.nsIContentPolicy]),
      shouldLoad(type, location, origin, context, mime, extra, principal) {
        try {
          const url = safe(() => location.spec);
          const originURL = safe(() => origin.spec);
          const principalURL = safe(() => principal.URI.spec);
          const win = safe(() => context.ownerDocument.defaultView) || safe(() => context.defaultView);
          const windowURL = safe(() => win.location.href);
          const openerURL = safe(() => win.opener.location.href);
          const name = safe(() => win.name);
          const content = safe(() => context.contentWindow);
          const knownSource = [originURL, principalURL, windowURL, openerURL]
            .some(value => value && value.includes("/nonhttp129/opener?"));
          const knownTarget = url && (url.startsWith("blob:http://127.0.0.1:") ||
            (url.startsWith("javascript:") && url.includes("data-opaque-probe")) ||
            url === "data:text/html,<title>data</title>" ||
            url === "data:text/html,<title>reused</title>");
          if (policyEvents.length < 100 && (knownSource || knownTarget)) {
            policyEvents.push({type, url, originURL, principalURL, windowURL, openerURL, name,
              contextTag: safe(() => context.localName), contextType: safe(() => context.constructor.name),
              contextBrowserId: browserId(context), ownerWindowId: ownerId(win), contentName: safe(() => content.name),
              contentURL: safe(() => content.location.href),
              contentOpenerURL: safe(() => content.opener.location.href),
              contextCurrentURI: safe(() => context.currentURI.spec),
              openerPresent: !!safe(() => win.opener), isTop: safe(() => win.top === win), mime});
            writeResult({policyEvents}, "nonhttp-popup-policy.json");
          }
        } catch (_) {}
        return Ci.nsIContentPolicy.ACCEPT;
      },
      shouldProcess() { return Ci.nsIContentPolicy.ACCEPT; }
    };
    preloadPolicyFactory = {
      createInstance(outer, iid) {
        if (outer) throw Components.results.NS_ERROR_NO_AGGREGATION;
        return policy.QueryInterface(iid);
      }
    };
    const registrar = Components.manager.QueryInterface(Ci.nsIComponentRegistrar);
    registrar.registerFactory(PRELOAD_POLICY_CLASS, "DromYuq preload probe", PRELOAD_POLICY_CONTRACT,
      preloadPolicyFactory);
    try {
      Cc["@mozilla.org/categorymanager;1"].getService(Ci.nsICategoryManager).addCategoryEntry("content-policy", PRELOAD_POLICY_CONTRACT, PRELOAD_POLICY_CONTRACT, false, true);
    } catch (error) {
      registrar.unregisterFactory(PRELOAD_POLICY_CLASS, preloadPolicyFactory);
      preloadPolicyFactory = null;
      throw error;
    }
    writeResult({policyEvents}, "nonhttp-popup-policy.json");
    nonHttpPopupObserver = {
      observe(subject, topic) {
        const win = safe(() => subject.QueryInterface(Ci.nsIDOMWindow));
        if (!win) return;
        const opener = safe(() => win.opener);
        const openerURL = safe(() => opener.location.href);
        const url = safe(() => win.location.href);
        const name = safe(() => win.name);
        if (!(openerURL && openerURL.includes("/nonhttp129/opener?")) &&
            !(url && url.includes("/nonhttp129/opener?")) &&
            !(name && name.startsWith("nonhttp129-"))) return;
        if (observations.length >= 100) return;
        observations.push({topic, url, name, openerURL, openerPresent: !!opener,
          isTop: safe(() => win.top === win), isSelfOpener: safe(() => opener === win)});
        writeResult({observations}, "nonhttp-popup-observations.json");
      }
    };
    Services.obs.addObserver(nonHttpPopupObserver, "domwindowopened", false);
    Services.obs.addObserver(nonHttpPopupObserver, "content-document-global-created", false);
    nonHttpPopupReady = {
      observe(subject) {
        Services.obs.removeObserver(nonHttpPopupReady, BROWSER_READY);
        nonHttpPopupReady = null;
        nonHttpPopupWindow = subject;
        nonHttpTabOpen = event => {
          const target = safe(() => subject.gBrowser.getBrowserForTab(event.target));
          if (!target || observations.length >= 100) return;
          observations.push({topic: "TabOpen", browserId: browserId(target),
            name: safe(() => target.contentWindow.name), url: safe(() => target.currentURI.spec)});
          writeResult({observations}, "nonhttp-popup-observations.json");
        };
        subject.gBrowser.tabContainer.addEventListener("TabOpen", nonHttpTabOpen, false);
        nonHttpPopupListener = event => {
          const win = safe(() => event.originalTarget.defaultView);
          if (!win) return;
          const url = safe(() => win.location.href);
          const opener = safe(() => win.opener);
          const openerURL = safe(() => opener.location.href);
          const name = safe(() => win.name);
          if (!(openerURL && openerURL.includes("/nonhttp129/opener?")) &&
              !(url && url.includes("/nonhttp129/opener?")) &&
              !(name && name.startsWith("nonhttp129-"))) return;
          if (observations.length >= 100) return;
          observations.push({topic: "DOMContentLoaded", url, name, openerURL,
            openerPresent: !!opener, isTop: safe(() => win.top === win),
            isSelfOpener: safe(() => opener === win)});
          writeResult({observations}, "nonhttp-popup-observations.json");
        };
        subject.addEventListener("DOMContentLoaded", nonHttpPopupListener, true);
        const { XPCOMUtils } = Cu.import("resource://gre/modules/XPCOMUtils.jsm", {});
        nonHttpPopupProgress = {
          QueryInterface: XPCOMUtils.generateQI([Ci.nsIWebProgressListener, Ci.nsISupportsWeakReference]),
          onLocationChange(browser, progress, request, location) {
            const win = safe(() => progress.DOMWindow);
            const name = safe(() => win.name);
            const opener = safe(() => win.opener);
            const openerURL = safe(() => opener.location.href);
            const url = safe(() => location.spec);
            if (!(name && name.startsWith("nonhttp129-")) &&
                !(openerURL && openerURL.includes("/nonhttp129/opener?")) &&
                !(url && (url.includes("/nonhttp129/opener?") || url.startsWith("blob:http://127.0.0.1:")))) return;
            if (observations.length >= 100) return;
            observations.push({topic: "onLocationChange", url, name, openerURL, browserId: browserId(browser),
              ownerWindowId: ownerId(safe(() => browser.ownerDocument.defaultView)),
              openerPresent: !!opener, isTop: safe(() => win.top === win)});
            writeResult({observations}, "nonhttp-popup-observations.json");
          },
          onStateChange() {}, onProgressChange() {}, onStatusChange() {}, onSecurityChange() {}
        };
        subject.gBrowser.addTabsProgressListener(nonHttpPopupProgress);
        function poll() {
          if (!profileFile("nonhttp-popup-stop").exists()) {
            subject.setTimeout(poll, 50);
            return;
          }
          const tabs = Array.from(subject.gBrowser.tabs);
          let closedTabs = 0;
          for (const tab of tabs) {
            const browser = subject.gBrowser.getBrowserForTab(tab);
            const name = safe(() => browser.contentWindow.name) || "";
            if (name.startsWith("nonhttp129-")) {
              subject.gBrowser.removeTab(tab);
              ++closedTabs;
            }
          }
          writeResult({closedTabs}, "nonhttp-popup-done.json");
          // Quit only this disposable profile after the cleanup report is flushed.
          subject.setTimeout(() => Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit), 100);
        }
        subject.setTimeout(poll, 50);
      }
    };
    Services.obs.addObserver(nonHttpPopupReady, BROWSER_READY, false);
    writeResult({observations}, "nonhttp-popup-observations.json");
    return;
  }
  Services.obs.addObserver(ready, BROWSER_READY, false);
  waiting = true;
}

function shutdown() {
  if (preloadPolicyFactory) {
    try {
      Cc["@mozilla.org/categorymanager;1"].getService(Ci.nsICategoryManager).deleteCategoryEntry("content-policy", PRELOAD_POLICY_CONTRACT, false);
    } finally {
      Components.manager.QueryInterface(Ci.nsIComponentRegistrar).unregisterFactory(
        PRELOAD_POLICY_CLASS, preloadPolicyFactory);
      preloadPolicyFactory = null;
    }
  }
  if (nonHttpPopupReady) {
    Services.obs.removeObserver(nonHttpPopupReady, BROWSER_READY);
    nonHttpPopupReady = null;
  }
  if (nonHttpPopupWindow && nonHttpPopupListener) {
    if (nonHttpTabOpen) {
      nonHttpPopupWindow.gBrowser.tabContainer.removeEventListener("TabOpen", nonHttpTabOpen, false);
      nonHttpTabOpen = null;
    }
    if (nonHttpPopupProgress) {
      nonHttpPopupWindow.gBrowser.removeTabsProgressListener(nonHttpPopupProgress);
      nonHttpPopupProgress = null;
    }
    nonHttpPopupWindow.removeEventListener("DOMContentLoaded", nonHttpPopupListener, true);
    nonHttpPopupWindow = null;
    nonHttpPopupListener = null;
  }
  if (nonHttpPopupObserver) {
    Services.obs.removeObserver(nonHttpPopupObserver, "domwindowopened");
    Services.obs.removeObserver(nonHttpPopupObserver, "content-document-global-created");
    nonHttpPopupObserver = null;
  }
  if (waiting) {
    waiting = false;
    Services.obs.removeObserver(ready, BROWSER_READY);
  }
}

function install() {}
function uninstall() {}
