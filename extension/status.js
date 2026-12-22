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
  const DYNAMIC_COMMAND = "dromyuq-dynamic-rules-command";
  const COUNT_REFRESH_MS = 500;
  let dynamicSnapshot = null;
  let dynamicEditorText = "";
  let dynamicConflict = false;
  let listening = false;
  let countTimer = null;

  function readStatus() {
    const reply = Cc["@mozilla.org/supports-string;1"].createInstance(Ci.nsISupportsString);
    const journal = !document.getElementById("filtering-activity").hidden;
    Services.obs.notifyObservers(reply, STATUS_REQUEST, journal ? "activity" : null);
    return reply.data ? JSON.parse(reply.data) : null;
  }

  function renderCount(status) {
    const label = document.getElementById("blocked-requests");
    const value = String(status ? status.blockedRequests : 0);
    if (label.value !== value) {
      label.value = value;
    }
    if (!status || !status.pageActivity) return;
    const page = status.pageActivity;
    const pageLabel = document.getElementById("page-activity");
    const summary = page.host ? `${page.blocked} of ${page.requests} checked requests · ${page.host}`
                              : "No web page selected";
    if (pageLabel.value !== summary) pageLabel.value = summary;
    const cosmeticLabel = document.getElementById("page-cosmetic-activity");
    const cosmeticCount = String(page.cosmetic);
    if (cosmeticLabel.value !== cosmeticCount) cosmeticLabel.value = cosmeticCount;
    if (page.entries) {
      const entryLabel = document.getElementById("activity-summary");
      const entrySummary = page.entries.length ? "Recent filtering activity" : "No recent filtering activity for this page.";
      if (entryLabel.textContent !== entrySummary) entryLabel.textContent = entrySummary;
      const journal = document.getElementById("activity-journal");
      const text = page.entries.map(({outcome, url, resource, source, rule}) => {
        const location = rule && rule.line ? ` · ${rule.file ? rule.file + ":" : "line "}${rule.line}` : "";
        return `${outcome} · ${resource} · ${url}\n${source}${location}${rule ? " · " + rule.text : ""}`;
      }).join("\n\n");
      if (journal.value !== text) journal.value = text;
    }
  }

  function toggleActivity() {
    const panel = document.getElementById("filtering-activity");
    panel.hidden = !panel.hidden;
    document.getElementById("view-filtering-activity").label = panel.hidden ? "Show filtering activity"
                                                                          : "Hide filtering activity";
    renderCount(readStatus());
    window.sizeToContent();
  }

  function renderStatus(status) {
    renderCount(status);
    document.getElementById("filtering-status").value = status.active ? "Active" : "Inactive";
    document.getElementById("rules-status").value = status.rules;
    document.getElementById("reload-rules").disabled = !status.canReload;
    document.getElementById("edit-dynamic-rules").disabled = !status.canReload;
    updateDynamicButtons(status.canReload);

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

  function updateDynamicButtons(available = !document.getElementById("edit-dynamic-rules").disabled) {
    const draft = document.getElementById("dynamic-working-text").value;
    const valid = available && dynamicSnapshot !== null && !dynamicConflict;
    const edited = valid && draft !== dynamicEditorText;
    document.getElementById("apply-dynamic-rules").disabled = !edited;
    document.getElementById("save-dynamic-rules").disabled =
      !valid || edited || !dynamicSnapshot.canSave || !dynamicSnapshot.dirty;
    document.getElementById("revert-dynamic-rules").disabled = !valid;
    document.getElementById("refresh-dynamic-editor").disabled = !available;
  }

  function runDynamicCommand(action) {
    const draft = document.getElementById("dynamic-working-text");
    const message = document.getElementById("dynamic-editor-message");
    const pipe = Cc["@mozilla.org/supports-string;1"].createInstance(Ci.nsISupportsString);
    const command = { action };
    if (action !== "get") {
      if (!dynamicSnapshot || dynamicConflict) return;
      command.revision = dynamicSnapshot.revision;
      if (action === "apply") command.text = draft.value;
    }

    try {
      pipe.data = JSON.stringify(command);
      Services.obs.notifyObservers(pipe, DYNAMIC_COMMAND, null);
      const response = JSON.parse(pipe.data);
      if (!response.ok) {
        dynamicConflict = Boolean(dynamicSnapshot && response.revision &&
                                  response.revision !== dynamicSnapshot.revision);
        message.textContent = response.error || "Dynamic rules are unavailable.";
        if (dynamicConflict) message.textContent += " Use Load current rules to refresh the editor.";
        return;
      }
      dynamicConflict = false;
      dynamicSnapshot = response;
      draft.value = response.workingText;
      // The HTML editor normalizes line endings even when the saved file used CRLF.
      dynamicEditorText = draft.value;
      const savedState = response.savedExists === null ? "Saved rules are unavailable."
                       : response.savedExists ? "Saved rules are active." : "No saved dynamic rules.";
      const descriptions = {
        get: response.dirty ? "Temporary rules are active." : savedState,
        apply: response.dirty ? "Temporary rules applied for this session." : savedState,
        save: "Active rules saved.",
        revert: "Saved rules restored."
      };
      message.textContent = descriptions[action];
    } catch (error) {
      message.textContent = "Could not read the dynamic rules editor state.";
    } finally {
      updateDynamicButtons();
    }
  }

  function toggleDynamicEditor() {
    const editor = document.getElementById("dynamic-editor");
    editor.hidden = !editor.hidden;
    document.getElementById("edit-dynamic-rules").label =
      editor.hidden ? "Edit dynamic rules…" : "Hide dynamic editor";
    if (!editor.hidden && !dynamicSnapshot) runDynamicCommand("get");
    if (!editor.hidden) document.getElementById("dynamic-working-text").focus();
    window.sizeToContent();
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
    document.getElementById("edit-dynamic-rules").addEventListener("command", toggleDynamicEditor);
    document.getElementById("view-filtering-activity").addEventListener("command", toggleActivity);
    document.getElementById("dynamic-working-text").addEventListener("input", () => updateDynamicButtons());
    document.getElementById("apply-dynamic-rules").addEventListener("command", () => runDynamicCommand("apply"));
    document.getElementById("save-dynamic-rules").addEventListener("command", () => runDynamicCommand("save"));
    document.getElementById("revert-dynamic-rules").addEventListener("command", () => runDynamicCommand("revert"));
    document.getElementById("refresh-dynamic-editor").addEventListener("command", () => runDynamicCommand("get"));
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
