// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

// Test-only addon, staged by tests/palemoon.py in a disposable profile.
const { classes: Cc, interfaces: Ci, utils: Cu } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
const readyTopic = "browser-delayed-startup-finished";
let waiting = false;
function file(name) { const result = Services.dirsvc.get("ProfD", Ci.nsIFile); result.append(name); return result; }
function read(name) {
  const input = Cc["@mozilla.org/network/file-input-stream;1"].createInstance(Ci.nsIFileInputStream);
  input.init(file(name), 1, 0, 0);
  const stream = Cc["@mozilla.org/scriptableinputstream;1"].createInstance(Ci.nsIScriptableInputStream);
  stream.init(input); const value = stream.read(stream.available()); stream.close(); return value;
}
function write(name, value) {
  const stream = Cc["@mozilla.org/network/file-output-stream;1"].createInstance(Ci.nsIFileOutputStream);
  stream.init(file(name), 0x02 | 0x08 | 0x20, 0o600, 0);
  const converter = Cc["@mozilla.org/intl/converter-output-stream;1"].createInstance(Ci.nsIConverterOutputStream);
  converter.init(stream, "UTF-8", 0, 0); converter.writeString(JSON.stringify(value)); converter.close();
}
function run(parent) {
  const tabs = parent.gBrowser, main = tabs.selectedBrowser;
  let index = 1, copiedTab = null, oldDocument = null;
  const sleep = ms => new Promise(resolve => parent.setTimeout(resolve, ms));
  async function waitFor(test) {
    for (let attempt = 0; attempt < 200; ++attempt) {
      if (test()) return;
      await sleep(50);
    }
    throw new Error("Timed out waiting for fixture browser document");
  }
  const url = browser => browser.currentURI.spec;
  const complete = browser => browser.contentDocument && browser.contentDocument.readyState === "complete";
  function state() {
    const safe = readValue => { try { return readValue(); } catch (_) { return null; } };
    const doc = safe(() => main.contentDocument);
    function button(id) {
      const node = doc && safe(() => doc.getElementById(id));
      return {present: !!node, disabled: node ? safe(() => node.disabled) : null};
    }
    return {currentURI: safe(() => url(main)), documentURI: doc && safe(() => doc.documentURI),
      readyState: doc && safe(() => doc.readyState), title: doc && safe(() => doc.title),
      proceed: button("blocked-proceed"), back: button("blocked-back")};
  }
  const blockedPrefix = "chrome://dromyuq/content/blocked-document.xul#";
  async function execute(command) {
    if (command.action === "status" || command.action === "reload") {
      if (command.action === "reload") Services.obs.notifyObservers(null, "dromyuq-reload-rules", null);
      const reply = Cc["@mozilla.org/supports-string;1"].createInstance(Ci.nsISupportsString);
      Services.obs.notifyObservers(reply, "dromyuq-status-request", null);
      if (!reply.data) throw new Error("Product status is unavailable");
      return JSON.parse(reply.data);
    }
    if (command.action === "import") {
      Services.obs.notifyObservers(file("document-filter.txt"), "dromyuq-import-filter-list", null);
      return {snapshotExists: file("dromyuq-imported-filters.txt").exists()};
    }
    if (command.action === "navigate") {
      main.loadURI(command.url);
      await waitFor(() => url(main) === command.url && complete(main));
      return {url: url(main)};
    }
    if (command.action === "block") {
      main.loadURI(command.url);
      await waitFor(() => url(main).startsWith(blockedPrefix) && complete(main) &&
        main.contentDocument.getElementById("blocked-proceed") &&
        !main.contentDocument.getElementById("blocked-proceed").disabled &&
        main.contentDocument.getElementById("blocked-back") &&
        !main.contentDocument.getElementById("blocked-back").disabled);
      oldDocument = main.contentDocument;
      if (command.expectedTarget &&
          oldDocument.getElementById("blocked-target").textContent !== command.expectedTarget) {
        throw new Error("Unexpected strict block target");
      }
      return {url: url(main), proceedEnabled: true, backEnabled: true};
    }
    if (command.action === "copy") {
      copiedTab = tabs.addTab("about:blank");
      const copy = tabs.getBrowserForTab(copiedTab);
      copy.loadURIWithFlags(url(main), {
        triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()
      });
      await waitFor(() => url(copy).startsWith(blockedPrefix) && complete(copy));
      const doc = copy.contentDocument, button = doc.getElementById("blocked-proceed");
      const disabled = !button || button.disabled;
      if (button && !button.disabled) button.doCommand();
      Services.obs.notifyObservers(doc, "dromyuq:blocked-document", "proceed");
      await sleep(500);
      return {url: url(copy), disabled, selectedIsMain: tabs.selectedBrowser === main};
    }
    if (command.action === "proceed") {
      const button = main.contentDocument.getElementById("blocked-proceed");
      if (!button || button.disabled || main.contentDocument !== oldDocument) throw new Error("Original action is not available");
      button.doCommand();
      await waitFor(() => url(main) === command.url && complete(main));
      return {url: url(main), pressed: true};
    }
    if (command.action === "back") {
      const button = main.contentDocument.getElementById("blocked-back");
      if (!button || button.disabled || main.contentDocument !== oldDocument) throw new Error("Original back action is not available");
      button.doCommand();
      await waitFor(() => url(main) === command.url && complete(main));
      return {url: url(main), pressed: true};
    }
    if (command.action === "stale") {
      Services.obs.notifyObservers(oldDocument, "dromyuq:blocked-document", "proceed");
      if (copiedTab) Services.obs.notifyObservers(tabs.getBrowserForTab(copiedTab).contentDocument,
        "dromyuq:blocked-document", "proceed");
      await sleep(500);
      return {url: url(main), selectedIsMain: tabs.selectedBrowser === main};
    }
    throw new Error("Unknown fixture command");
  }
  async function poll() {
    if (file("document-stop").exists()) {
      if (copiedTab) tabs.removeTab(copiedTab);
      write("document-done.json", {selectedIsMain: tabs.selectedBrowser === main}); return;
    }
    const name = "document-command-" + index + ".json";
    if (file(name).exists()) {
      const current = index++;
      try { write("document-result-" + current + ".json", await execute(JSON.parse(read(name)))); }
      catch (error) { write("document-result-" + current + ".json", {error: String(error), state: state()}); }
    }
    parent.setTimeout(poll, 50);
  }
  write("document-ready.json", {ready: true}); poll();
}
const ready = { observe(subject) { shutdown(); run(subject); } };
function startup() { Services.obs.addObserver(ready, readyTopic, false); waiting = true; }
function shutdown() { if (waiting) { waiting = false; Services.obs.removeObserver(ready, readyTopic); } }
function install() {}
function uninstall() {}
