// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

const { Services } = Components.utils.import("resource://gre/modules/Services.jsm", {});

window.addEventListener("load", () => {
  const notify = action => Services.obs.notifyObservers(document, "dromyuq:blocked-document", action);
  document.getElementById("blocked-back").addEventListener("command", () => notify("back"));
  document.getElementById("blocked-proceed").addEventListener("command", () => notify("proceed"));
  notify("show");
}, { once: true });
