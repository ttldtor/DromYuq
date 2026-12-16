// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["DocumentBlocking"];

const { classes: Cc, interfaces: Ci, utils: Cu } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});

const TOPIC = "dromyuq:blocked-document";
const PAGE = "chrome://dromyuq/content/blocked-document.xul#";
let records = new WeakMap();
let observing = false;

function owningBrowser(window) {
  try {
    const browser = window.QueryInterface(Ci.nsIInterfaceRequestor)
      .getInterface(Ci.nsIWebNavigation).QueryInterface(Ci.nsIDocShell).chromeEventHandler;
    const tabs = browser && browser.ownerDocument.defaultView.gBrowser;
    return tabs && browser.contentWindow === window && tabs.getTabForBrowser(browser) ? browser : null;
  } catch (error) {
    return null;
  }
}

function sameView(record, document) {
  return document && record.page === document.documentURI &&
    record.browser.contentDocument === document &&
    (!record.view || record.view.deref() === document);
}

function begin(windows, requestKey, url, method) {
  for (const window of windows) {
    const browser = owningBrowser(window);
    if (!browser) {
      continue;
    }
    const previous = records.get(browser);
    records.delete(browser);
    const document = browser.contentDocument;
    if (previous && previous.permit && method === "GET" && previous.key === requestKey &&
        previous.view && sameView(previous, document)) {
      return null;
    }
    if (!requestKey || !document) {
      return null;
    }
    return { browser, key: requestKey, url, method, previousURI: browser.currentURI.spec,
      previousDocument: new WeakRef(document) };
  }
  return null;
}

function show(record, line, trace) {
  const { browser } = record;
  const uuid = Cc["@mozilla.org/uuid-generator;1"].getService(Ci.nsIUUIDGenerator);
  record.page = PAGE + uuid.generateUUID().toString().slice(1, -1);
  record.line = line;
  record.trace = trace;
  records.set(browser, record);
  Services.tm.mainThread.dispatch({
    run() {
      if (records.get(browser) !== record) {
        if (trace) trace("document block view superseded");
        return;
      }
      try {
        const document = record.previousDocument.deref();
        const sameDocument = document && browser.contentDocument === document;
        const sameLocation = browser.currentURI.spec === record.previousURI;
        const sameOwner = document && owningBrowser(document.defaultView) === browser;
        if (trace) trace("document block view owner=" + Boolean(sameOwner) +
          " document=" + Boolean(sameDocument) + " location=" + sameLocation);
        if (sameDocument && sameLocation && sameOwner) {
          browser.loadURIWithFlags(record.page, {
            triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()
          });
          return;
        }
      } catch (error) {
        if (trace) trace("document block view load error " + error);
        // The tab may have closed before the cancelled navigation was handled.
      }
      if (records.get(browser) === record) {
        records.delete(browser);
      }
    }
  }, Ci.nsIThread.DISPATCH_NORMAL);
}

const observer = {
  observe(document, topic, action) {
    if (!document || typeof document.documentURI !== "string" || !document.documentURI.startsWith(PAGE)) {
      return;
    }
    const browser = owningBrowser(document.defaultView);
    const record = browser && records.get(browser);
    const recognized = record && sameView(record, document);
    if (record && record.trace) {
      record.trace("document block view action=" + action + " recognized=" + Boolean(recognized));
    }
    if (!recognized || record.permit) {
      return;
    }
    if (action === "show") {
      record.view = new WeakRef(document);
      document.getElementById("blocked-target").textContent = record.url;
      document.getElementById("blocked-rule").textContent = "Imported filter line " + record.line;
      document.getElementById("blocked-back").disabled = false;
      document.getElementById("blocked-proceed").disabled = record.method !== "GET";
      return;
    }
    if (!record.view || record.view.deref() !== document) {
      return;
    }
    if (action === "back") {
      records.delete(browser);
      if (browser.canGoBack) {
        browser.goBack();
      } else {
        browser.loadURI("about:blank");
      }
    } else if (action === "proceed" && record.method === "GET") {
      const proceed = document.getElementById("blocked-proceed");
      const back = document.getElementById("blocked-back");
      record.permit = true;
      proceed.disabled = true;
      back.disabled = true;
      try {
        browser.loadURIWithFlags(record.url, { flags: Ci.nsIWebNavigation.LOAD_FLAGS_REPLACE_HISTORY });
      } catch (error) {
        if (records.get(browser) === record) {
          record.permit = false;
          proceed.disabled = false;
          back.disabled = false;
        }
      }
    }
  }
};

function start() {
  Services.obs.addObserver(observer, TOPIC, false);
  observing = true;
}

function stop() {
  if (observing) {
    observing = false;
    Services.obs.removeObserver(observer, TOPIC);
  }
  records = new WeakMap();
}

var DocumentBlocking = Object.freeze({ begin, show, start, stop });
