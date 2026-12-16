// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

const { classes: Cc, interfaces: Ci, utils: Cu, results: Cr } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
const REQUEST = "http-on-modify-request";
const STATUS_REQUEST = "dromyuq-status-request";
const STATUS_CHANGED = "dromyuq-status-changed";
const MAX_RULE_BYTES = 64 * 1024;
const ABI_VERSION = 1;
const BLOCK = 1;
let active = null;
let diagnostics = false;
let statusRegistered = false;
let status = { active: false, rules: "Not loaded", detail: "" };

class StartupError extends Error {
  constructor(message, rules = "Not loaded") {
    super(message);
    this.rules = rules;
  }
}

class RuleLoadError extends StartupError {
  constructor(message) {
    super(message, "Load failed");
  }
}

const statusProvider = {
  observe(subject) {
    subject.QueryInterface(Ci.nsISupportsString).data = JSON.stringify(status);
  }
};

function publishStatus(active, rules, detail = "") {
  status = { active, rules, detail };
  Services.obs.notifyObservers(null, STATUS_CHANGED, JSON.stringify(status));
}

function writeTestLog(message) {
  if (!diagnostics) {
    return;
  }
  try {
    const file = Services.dirsvc.get("ProfD", Ci.nsIFile);
    file.append("dromyuq-diagnostics.log");
    const stream = Cc["@mozilla.org/network/file-output-stream;1"]
      .createInstance(Ci.nsIFileOutputStream);
    stream.init(file, 0x02 | 0x08 | 0x10, 0o600, 0);
    try {
      const line = message + "\n";
      stream.write(line, line.length);
    } finally {
      stream.close();
    }
  } catch (error) {
    Cu.reportError(error);
  }
}

function reportInactive(message) {
  Services.console.logStringMessage("DromYuq inactive. " + message);
  writeTestLog("inactive " + message);
}

function readRules(ctypes) {
  try {
    return readRuleSource(ctypes);
  } catch (error) {
    if (error instanceof RuleLoadError) {
      throw error;
    }
    throw new RuleLoadError("Could not read the rules file.");
  }
}

function readRuleSource(ctypes) {
  const file = Services.dirsvc.get("ProfD", Ci.nsIFile);
  file.append("dromyuq-rules.txt");
  if (!file.exists()) {
    return { buffer: null, length: 0, rules: "No rules file" };
  }
  if (!file.isFile()) {
    throw new RuleLoadError("Rules path must be a regular file.");
  }
  const input = Cc["@mozilla.org/network/file-input-stream;1"]
    .createInstance(Ci.nsIFileInputStream);
  input.init(file, 1, 0, 0);

  try {
    const binary = Cc["@mozilla.org/binaryinputstream;1"]
      .createInstance(Ci.nsIBinaryInputStream);
    binary.setInputStream(input);
    const length = binary.available();
    if (length > MAX_RULE_BYTES) {
      throw new RuleLoadError("Rules file exceeds 64 KiB.");
    }

    if (length === 0) {
      return { buffer: null, length: 0, rules: "Empty file" };
    }
    const buffer = ctypes.uint8_t.array(length)(binary.readByteArray(length));
    if (binary.available() !== 0) {
      throw new RuleLoadError("Rules file changed while being read.");
    }
    return { buffer, length, rules: "Loaded" };
  } finally {
    input.close();
  }
}

function openNative(data) {
  const { ctypes } = Cu.import("resource://gre/modules/ctypes.jsm", {});
  const dll = data.installPath.clone();
  dll.append(Services.appinfo.OS === "WINNT" ? "dromyuq.dll" : "libdromyuq.so");
  if (!dll.exists() || !dll.isFile()) {
    throw new StartupError("Installed native library is missing.");
  }

  const library = ctypes.open(dll.path);
  let release = null;
  let handle = null;

  try {
    const abi = ctypes.default_abi;
    const u32 = ctypes.uint32_t;
    const i32 = ctypes.int32_t;
    const chars = ctypes.char.ptr;
    const pointer = ctypes.voidptr_t;
    const version = library.declare("dromyuqAbiVersion", abi, u32)();
    if (version !== ABI_VERSION) {
      throw new StartupError("Incompatible native ABI version.");
    }

    release = library.declare("dromyuqRelease", abi, ctypes.void_t, pointer);
    const create = library.declare("dromyuqCreate", abi, i32, ctypes.uint8_t.ptr, u32,
                                   pointer.ptr, u32.ptr);
    const match = library.declare("dromyuqMatch", abi, i32, pointer, chars, u32,
                                  chars, u32, chars, u32, u32, i32.ptr, u32.ptr);
    const source = readRules(ctypes);
    handle = pointer();
    const line = u32();
    const start = Date.now();
    const status = create(source.buffer, source.length, handle.address(),
                          line.address());
    const prepareMs = Date.now() - start;
    if (status !== 0 || handle.isNull()) {
      throw new RuleLoadError(line.value ? "Invalid rule at line " + line.value + "."
                                 : "Could not create native ruleset.");
    }

    return { ctypes, library, release, handle, match, version, prepareMs,
             rules: source.rules, dll: diagnostics ? dll.path : "" };
  } catch (error) {
    try {
      if (handle && !handle.isNull()) {
        release(handle);
      }
    } finally {
      library.close();
    }
    throw error;
  }
}

const observer = {
  observe(subject) {
    const state = active;
    if (!state) {
      return;
    }
    try {
      const channel = subject.QueryInterface(Ci.nsIHttpChannel);
      const uri = channel.URI;
      const scheme = uri.scheme;
      if (scheme !== "http" && scheme !== "https") {
        return;
      }

      const info = channel.loadInfo;
      if (!info) {
        return;
      }
      const type = info.externalContentPolicyType;
      let resource;
      if (type === Ci.nsIContentPolicy.TYPE_SCRIPT) {
        resource = 1;
      } else if (type === Ci.nsIContentPolicy.TYPE_IMAGE) {
        resource = 2;
      } else {
        return;
      }

      const host = uri.asciiHost;
      const escapedPath = uri.path;
      const fragment = escapedPath.indexOf("#");
      const path = fragment < 0 ? escapedPath : escapedPath.slice(0, fragment);
      if (host.length > 254 || path.length > 16 * 1024) {
        return;
      }
      const ctypes = state.ctypes;
      const schemeBytes = ctypes.char.array()(scheme);
      const hostBytes = ctypes.char.array()(host);
      const pathBytes = ctypes.char.array()(path);
      const decision = ctypes.int32_t();
      const line = ctypes.uint32_t();
      const status = state.match(state.handle, schemeBytes, schemeBytes.length - 1,
                                 hostBytes, hostBytes.length - 1,
                                 pathBytes, pathBytes.length - 1,
                                 resource, decision.address(), line.address());
      if (status === 0 && decision.value === BLOCK) {
        channel.cancel(Cr.NS_ERROR_ABORT);
      }

      if (diagnostics && host === "127.0.0.1") {
        writeTestLog("match type=" + type + " status=" + status +
                     " decision=" + decision.value + " line=" + line.value);
      }
    } catch (error) {
      writeTestLog("channel error");
    }
  }
};

function startup(data) {
  if (statusRegistered) {
    return;
  }

  Services.obs.addObserver(statusProvider, STATUS_REQUEST, false);
  statusRegistered = true;
  diagnostics = Services.prefs.getBoolPref("extensions.dromyuq.testDiagnostics", false);
  let state;
  try {
    state = openNative(data);
    Services.obs.addObserver(observer, REQUEST, false);
  } catch (error) {
    if (state) {
      closeNative(state);
    }
    const knownError = error instanceof StartupError;
    const message = knownError ? error.message : "Could not start the native engine.";
    publishStatus(false, knownError ? error.rules : "Not loaded", message);
    reportInactive(message);
    return;
  }

  active = state;
  publishStatus(true, state.rules);
  writeTestLog("startup abi=" + state.version + " app=" + Services.appinfo.ID +
               " version=" + Services.appinfo.version + " build=" +
               Services.appinfo.appBuildID + " platform=" + Services.appinfo.XPCOMABI +
               " prepareMs=" + state.prepareMs + " dll=" + state.dll);
}

function closeNative(state) {
  try {
    state.release(state.handle);
  } finally {
    state.handle = null;
    state.match = null;
    state.release = null;
    state.library.close();
  }
}

function shutdown() {
  if (!statusRegistered) {
    return;
  }

  Services.obs.removeObserver(statusProvider, STATUS_REQUEST);
  statusRegistered = false;

  // Clear the active reference before detaching the request observer and
  // releasing the native objects. Status listeners never see that handle.
  const state = active;
  active = null;
  try {
    if (state) {
      try {
        Services.obs.removeObserver(observer, REQUEST);
      } finally {
        closeNative(state);
      }
      writeTestLog("shutdown");
    }
  } finally {
    publishStatus(false, "Not loaded", "DromYuq is disabled.");
  }
}

function install() {}
function uninstall() {}
