// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["PopupPolicy"];

const { classes: Cc, interfaces: Ci, utils: Cu, results: Cr } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
const { XPCOMUtils } = Cu.import("resource://gre/modules/XPCOMUtils.jsm", {});
const BROWSER_CHROME = "chrome://browser/content/browser.xul";
const POLICY_CATEGORY = "content-policy";
const CONTRACT = "@dromyuq.net/non-http-popup-policy;1";
const CLASS = Components.ID("{3254675e-2d60-4ece-a216-5922a062157e}");

let seen = new WeakSet();
let decide = null;
let registered = false;

const policy = {
  QueryInterface: XPCOMUtils.generateQI([Ci.nsIContentPolicy]),
  shouldLoad(type, location, origin, context, mime, extra, principal) {
    if (!decide || !location) {
      return Ci.nsIContentPolicy.ACCEPT;
    }

    try {
      if (type !== Ci.nsIContentPolicy.TYPE_DOCUMENT || !context || !principal ||
          context.localName !== "browser" || context.ownerDocument.documentURI !== BROWSER_CHROME ||
          seen.has(context)) {
        return Ci.nsIContentPolicy.ACCEPT;
      }
      const raw = location.asciiSpec;
      // Browser-created tabs and windows first load an implicit system blank.
      // An explicit about:blank from content still consumes the new context.
      if (raw === "about:blank" && Services.scriptSecurityManager.isSystemPrincipal(principal)) {
        return Ci.nsIContentPolicy.ACCEPT;
      }
      seen.add(context);

      const scheme = location.scheme;
      const stripFragment = scheme === "javascript" || scheme === "data" || scheme === "dddata";
      if (raw !== "about:blank" && scheme !== "blob" && !stripFragment) {
        return Ci.nsIContentPolicy.ACCEPT;
      }
      const top = context.contentWindow;
      const target = stripFragment ? raw.split("#", 1)[0] : raw;
      if (top && top === top.top && decide(top, principal, target, scheme)) {
        return Ci.nsIContentPolicy.REJECT_REQUEST;
      }
    } catch (error) {
      // Detached or unavailable context cannot establish an initial popup.
    }

    return Ci.nsIContentPolicy.ACCEPT;
  },
  shouldProcess() {
    return Ci.nsIContentPolicy.ACCEPT;
  }
};

const factory = {
  createInstance(outer, iid) {
    if (outer) {
      throw Cr.NS_ERROR_NO_AGGREGATION;
    }
    return policy.QueryInterface(iid);
  }
};

function categoryManager() {
  return Cc["@mozilla.org/categorymanager;1"].getService(Ci.nsICategoryManager);
}

function start(callback) {
  if (registered) {
    return;
  }
  const windows = Services.wm.getEnumerator("navigator:browser");
  while (windows.hasMoreElements()) {
    const window = windows.getNext();
    const browser = window.gBrowser;
    if (browser) {
      for (const existing of browser.browsers) {
        seen.add(existing);
      }
    }
  }

  const registrar = Components.manager.QueryInterface(Ci.nsIComponentRegistrar);
  registrar.registerFactory(CLASS, "DromYuq popup policy", CONTRACT, factory);
  try {
    categoryManager().addCategoryEntry(POLICY_CATEGORY, CONTRACT, CONTRACT, false, true);
  } catch (error) {
    registrar.unregisterFactory(CLASS, factory);
    throw error;
  }
  registered = true;
  decide = callback;
}

function stop() {
  decide = null;
  seen = new WeakSet();
  if (!registered) {
    return;
  }

  try {
    categoryManager().deleteCategoryEntry(POLICY_CATEGORY, CONTRACT, false);
  } finally {
    registered = false;
    Components.manager.QueryInterface(Ci.nsIComponentRegistrar).unregisterFactory(CLASS, factory);
  }
}

var PopupPolicy = Object.freeze({ start, stop });
