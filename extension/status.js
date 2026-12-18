// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

(() => {
  const { classes: Cc, interfaces: Ci, utils: Cu } = Components;
  const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
  const STATUS_REQUEST = "dromyuq-status-request";
  const STATUS_CHANGED = "dromyuq-status-changed";
  const RELOAD_RULES = "dromyuq-reload-rules";
  const IMPORT_LIST = "dromyuq-import-filter-list";
  const REMOVE_IMPORT = "dromyuq-remove-imported-list";
  const SAVE_REPORT = "dromyuq-save-import-report";
  const COUNT_REFRESH_MS = 500;
  let listening = false;
  let countTimer = null;

  function readStatus() {
    const reply = Cc["@mozilla.org/supports-string;1"].createInstance(Ci.nsISupportsString);
    Services.obs.notifyObservers(reply, STATUS_REQUEST, null);
    return reply.data ? JSON.parse(reply.data) : null;
  }

  function renderCount(status) {
    const label = document.getElementById("blocked-requests");
    const value = String(status ? status.blockedRequests : 0);
    if (label.value !== value) {
      label.value = value;
    }
  }

  function renderStatus(status) {
    renderCount(status);
    document.getElementById("filtering-status").value = status.active ? "Active" : "Inactive";
    document.getElementById("rules-status").value = status.rules;
    document.getElementById("reload-rules").disabled = !status.canReload;

    const detail = document.getElementById("status-detail");
    detail.textContent = status.detail;
    detail.hidden = !status.detail;
    document.getElementById("dynamic-rules").value = status.dynamicRules || "Not loaded";
    const dynamicDetail = document.getElementById("dynamic-detail");
    dynamicDetail.textContent = status.dynamicDetail || "";
    dynamicDetail.hidden = !status.dynamicDetail;

    const count = status.importedCount || 0;
    const skipped = status.importSkipped || 0;
    document.getElementById("imported-rules").value =
      status.hasImportedList ? count + (count === 1 ? " active rule" : " active rules") : "None";
    document.getElementById("import-skipped").value =
      typeof status.importSkipped === "number" ? String(skipped) : "";
    const importDetail = document.getElementById("import-detail");
    importDetail.textContent = status.importDetail || "";
    importDetail.hidden = !status.importDetail;
    const outcomes = document.getElementById("import-outcomes");
    const controls = status.importControls || 0;
    const cancelled = status.importCancelled || 0;
    outcomes.textContent = "Cancelled by badfilter: " + cancelled + ". Badfilter directives: " + controls + ".";
    outcomes.hidden = !controls && !cancelled;
    const preview = document.getElementById("import-preview");
    const previousPreview = preview.value;
    preview.value = status.importPreview || "";
    preview.hidden = !preview.value;
    if (preview.value !== previousPreview) {
      preview.scrollTop = 0;
    }
    document.getElementById("import-note").hidden = !skipped;
    document.getElementById("import-list").disabled = !status.canReload;
    document.getElementById("remove-import").disabled = !status.hasImportedList;
    document.getElementById("save-import-report").disabled = !status.canSaveImportReport;
    window.sizeToContent();
  }

  const statusListener = {
    observe(subject, topic, data) {
      renderStatus(JSON.parse(data));
    }
  };

  function reloadRules() {
    Services.obs.notifyObservers(null, RELOAD_RULES, null);
  }

  function pickFile(save) {
    const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    const mode = save ? Ci.nsIFilePicker.modeSave : Ci.nsIFilePicker.modeOpen;
    picker.init(window, save ? "Save import report" : "Import filter list", mode);
    picker.appendFilter(save ? "Text files" : "Filter lists (text or ZIP)", save ? "*.txt" : "*.txt; *.zip");
    picker.appendFilters(Ci.nsIFilePicker.filterAll);
    if (save) {
      picker.defaultString = "dromyuq-import-report.txt";
      picker.defaultExtension = "txt";
    }
    picker.open({
      done(result) {
        if (!window.closed && result !== Ci.nsIFilePicker.returnCancel && picker.file) {
          Services.obs.notifyObservers(picker.file, save ? SAVE_REPORT : IMPORT_LIST, null);
        }
      }
    });
  }

  function openStatus() {
    document.getElementById("reload-rules").addEventListener("command", reloadRules);
    document.getElementById("import-list").addEventListener("command", () => pickFile(false));
    document.getElementById("save-import-report").addEventListener("command", () => pickFile(true));
    document.getElementById("remove-import").addEventListener("command",
      () => Services.obs.notifyObservers(null, REMOVE_IMPORT, null));
    Services.obs.addObserver(statusListener, STATUS_CHANGED, false);
    listening = true;

    renderStatus(readStatus() || {
      active: false, canReload: false, rules: "Not loaded", detail: "DromYuq is unavailable.",
      blockedRequests: 0
    });
    countTimer = window.setInterval(() => renderCount(readStatus()), COUNT_REFRESH_MS);
  }

  function closeStatus() {
    window.clearInterval(countTimer);
    if (listening) {
      Services.obs.removeObserver(statusListener, STATUS_CHANGED);
      listening = false;
    }
  }

  window.addEventListener("load", openStatus, { once: true });
  window.addEventListener("unload", closeStatus, { once: true });
})();
