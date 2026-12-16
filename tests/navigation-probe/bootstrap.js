// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

// Test-only addon, staged by tests/palemoon.py in a disposable profile.
const { classes: Cc, interfaces: Ci, utils: Cu } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
const readyTopic = "browser-delayed-startup-finished";
let waiting = false;

function file(name) {
  const result = Services.dirsvc.get("ProfD", Ci.nsIFile); result.append(name); return result;
}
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
  const safe = readValue => { try { return readValue(); } catch (_) { return null; } };
  const browser = parent.gBrowser;
  const main = browser.selectedBrowser;
  const tab = browser.addTab("about:blank");
  const background = browser.getBrowserForTab(tab);
  const before = { main: safe(() => main.currentURI.spec), background: safe(() => background.currentURI.spec),
    selectedIsMain: browser.selectedBrowser === main };
  const prefix = read("owner-origin.txt");
  const observations = [];
  const observer = {
    observe(subject) {
      const channel = safe(() => subject.QueryInterface(Ci.nsIHttpChannel));
      const url = channel && safe(() => channel.URI.spec);
      if (!url || !url.startsWith(prefix + "&case=")) return;
      const match = /[?&]case=(top|background|frame)(?:&|$)/.exec(url);
      if (!match) return;
      const callbacks = safe(() => channel.notificationCallbacks);
      const group = safe(() => channel.loadGroup.notificationCallbacks);
      const context = (callbacks && safe(() => callbacks.getInterface(Ci.nsILoadContext))) ||
        (group && safe(() => group.getInterface(Ci.nsILoadContext)));
      const top = context && safe(() => context.topWindow);
      const navigation = top && safe(() => top.QueryInterface(Ci.nsIInterfaceRequestor)
        .getInterface(Ci.nsIWebNavigation));
      const shell = navigation && safe(() => navigation.QueryInterface(Ci.nsIDocShell));
      const handler = shell && safe(() => shell.chromeEventHandler);
      const expected = match[1] === "background" ? background : main;
      observations.push({case: match[1], url, topURL: top && safe(() => top.location.href),
        contextPresent: !!context, topPresent: !!top, navigationPresent: !!navigation,
        docshellPresent: !!shell, handlerPresent: !!handler,
        ownerIsExpected: handler === expected, ownerIsSelected: handler === browser.selectedBrowser,
        selectedIsMain: browser.selectedBrowser === main,
        expectedOwnsTopWindow: safe(() => expected.contentWindow === top),
        ownerIsTabBrowser: Array.from(browser.tabs).some(t => browser.getBrowserForTab(t) === handler),
        expectedCurrent: safe(() => expected.currentURI.spec),
        selectedCurrent: safe(() => browser.selectedBrowser.currentURI.spec)});
      write("owner-observations.json", {before, observations});
    }
  };
  Services.obs.addObserver(observer, "http-on-modify-request", false);
  background.loadURI(prefix + "&case=background");
  main.loadURI(prefix + "&case=top");
  function poll() {
    if (!file("owner-stop").exists()) { parent.setTimeout(poll, 50); return; }
    Services.obs.removeObserver(observer, "http-on-modify-request");
    browser.removeTab(tab);
    write("owner-done.json", {closedBackground: true, selectedIsMain: browser.selectedBrowser === main});
  }
  parent.setTimeout(poll, 50);
}
const ready = { observe(subject) { shutdown(); run(subject); } };
function startup() { Services.obs.addObserver(ready, readyTopic, false); waiting = true; }
function shutdown() { if (waiting) { waiting = false; Services.obs.removeObserver(ready, readyTopic); } }
function install() {}
function uninstall() {}
