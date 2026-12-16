// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

(() => {
  const { classes: Cc, interfaces: Ci, utils: Cu } = Components;
  const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
  const STATUS_REQUEST = "dromyuq-status-request";
  const STATUS_CHANGED = "dromyuq-status-changed";
  const RELOAD_RULES = "dromyuq-reload-rules";
  let listening = false;

  function renderStatus(status) {
    document.getElementById("filtering-status").value = status.active ? "Active" : "Inactive";
    document.getElementById("rules-status").value = status.rules;
    document.getElementById("reload-rules").disabled = !status.canReload;

    const detail = document.getElementById("status-detail");
    detail.textContent = status.detail;
    detail.hidden = !status.detail;
  }

  const statusListener = {
    observe(subject, topic, data) {
      renderStatus(JSON.parse(data));
    }
  };

  function reloadRules() {
    Services.obs.notifyObservers(null, RELOAD_RULES, null);
  }

  function openStatus() {
    document.getElementById("reload-rules").addEventListener("command", reloadRules);
    Services.obs.addObserver(statusListener, STATUS_CHANGED, false);
    listening = true;

    const reply = Cc["@mozilla.org/supports-string;1"].createInstance(Ci.nsISupportsString);
    Services.obs.notifyObservers(reply, STATUS_REQUEST, null);
    renderStatus(reply.data ? JSON.parse(reply.data) : {
      active: false, canReload: false, rules: "Not loaded", detail: "DromYuq is unavailable."
    });
  }

  function closeStatus() {
    if (listening) {
      Services.obs.removeObserver(statusListener, STATUS_CHANGED);
      listening = false;
    }
  }

  window.addEventListener("load", openStatus, { once: true });
  window.addEventListener("unload", closeStatus, { once: true });
})();
