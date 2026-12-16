// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

const { classes: Cc, interfaces: Ci, utils: Cu, results: Cr } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
const REQUEST = "http-on-modify-request";
const MAX_RULE_BYTES = 64 * 1024;
const ABI_VERSION = 1;
const BLOCK = 1;
let active = null;
let diagnostics = false;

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
  const file = Services.dirsvc.get("ProfD", Ci.nsIFile);
  file.append("dromyuq-rules.txt");
  if (!file.exists()) {
    return { buffer: null, length: 0 };
  }
  if (!file.isFile()) {
    throw new Error("Rules path must be a regular file.");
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
      throw new Error("Rules file exceeds 64 KiB.");
    }

    if (length === 0) {
      return { buffer: null, length: 0 };
    }
    const buffer = ctypes.uint8_t.array(length)(binary.readByteArray(length));
    if (binary.available() !== 0) {
      throw new Error("Rules file changed while being read.");
    }
    return { buffer, length };
  } finally {
    input.close();
  }
}

function openNative(data) {
  const { ctypes } = Cu.import("resource://gre/modules/ctypes.jsm", {});
  const dll = data.installPath.clone();
  dll.append("native");
  dll.append(Services.appinfo.OS === "WINNT" ? "dromyuq.dll" : "libdromyuq.so");
  if (!dll.exists() || !dll.isFile()) {
    throw new Error("Installed native library is missing.");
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
      throw new Error("Incompatible native ABI version.");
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
      throw new Error(line.value ? "Invalid rule at line " + line.value + "."
                                 : "Could not create native ruleset.");
    }

    return { ctypes, library, release, handle, match, version, prepareMs,
             dll: diagnostics ? dll.path : "" };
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
  if (active) {
    return;
  }
  diagnostics = Services.prefs.getBoolPref("extensions.dromyuq.testDiagnostics", false);
  let state;
  try {
    state = openNative(data);
    Services.obs.addObserver(observer, REQUEST, false);
  } catch (error) {
    if (state) {
      closeNative(state);
    }
    reportInactive(error.message);
    return;
  }

  active = state;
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
  const state = active;
  if (!state) {
    return;
  }

  // The synchronous main-thread observer cannot overlap shutdown or reenter
  // native code while closing. Detach first, then release the native objects.
  active = null;
  try {
    Services.obs.removeObserver(observer, REQUEST);
  } finally {
    closeNative(state);
  }
  writeTestLog("shutdown");
}

function install() {}
function uninstall() {}
