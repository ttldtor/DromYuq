// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

const { classes: Cc, interfaces: Ci, utils: Cu, results: Cr } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
const REQUEST = "http-on-modify-request";
const NO_SCRIPTING_CSP = "script-src http: https:";
const NO_INLINE_SCRIPT_CSP = "script-src 'unsafe-eval' * blob: data:";
const NO_INLINE_FONT_CSP = "font-src *";
const INLINE_SCRIPT_POLICY = 1;
const INLINE_FONT_POLICY = 2;
// Replacements are code-owned. Imported rules select a token, never a URI.
const SCRIPT_REPLACEMENT = "data:application/javascript,void%200;";
// Fixed generated MP4 payload. An empty value falls back to request blocking.
const MEDIA_REPLACEMENT = "data:video/mp4;base64," +
  "AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAOxbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAA+gAAQAAAQAA" +
  "AAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAA" +
  "Att0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAA+gAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAA" +
  "AAAAAAAAAAAAAABAAAAAACAAAAAgAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAPoAAAIAAABAAAAAAJTbWRpYQAAACBtZGhk" +
  "AAAAAAAAAAAAAAAAAAAoAAAAKABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAAB/m1p" +
  "bmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAb5zdGJsAAAAvnN0c2QA" +
  "AAAAAAAAAQAAAK5hdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAACAAIABIAAAASAAAAAAAAAABFUxhdmM2MC4zMS4xMDIgbGli" +
  "eDI2NAAAAAAAAAAAAAAAGP//AAAANGF2Y0MBZAAK/+EAF2dkAAqs2UlsBEAAAAMAQAAABQPEiWWAAQAGaOvjyyLA/fj4AAAAABBw" +
  "YXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAABowAAAaMAAAABhzdHRzAAAAAAAAAAEAAAAKAAAEAAAAABRzdHNzAAAAAAAAAAEAAAAB" +
  "AAAAYGN0dHMAAAAAAAAACgAAAAEAAAgAAAAAAQAAFAAAAAABAAAIAAAAAAEAAAAAAAAAAQAABAAAAAABAAAUAAAAAAEAAAgAAAAA" +
  "AQAAAAAAAAABAAAEAAAAAAEAAAgAAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAAKAAAAAQAAADxzdHN6AAAAAAAAAAAAAAAKAAACygAA" +
  "AA0AAAAMAAAADAAAAAwAAAATAAAADgAAAAwAAAAMAAAAEgAAABRzdGNvAAAAAAAAAAEAAAPhAAAAYnVkdGEAAABabWV0YQAAAAAA" +
  "AAAhaGRscgAAAAAAAAAAbWRpcmFwcGwAAAAAAAAAAAAAAAAtaWxzdAAAACWpdG9vAAAAHWRhdGEAAAABAAAAAExhdmY2MC4xNi4x" +
  "MDAAAAAIZnJlZQAAA05tZGF0AAACrgYF//+q3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE2NCByMzEwOCAzMWUxOWY5IC0g" +
  "SC4yNjQvTVBFRy00IEFWQyBjb2RlYyAtIENvcHlsZWZ0IDIwMDMtMjAyMyAtIGh0dHA6Ly93d3cudmlkZW9sYW4ub3JnL3gyNjQu" +
  "aHRtbCAtIG9wdGlvbnM6IGNhYmFjPTEgcmVmPTMgZGVibG9jaz0xOjA6MCBhbmFseXNlPTB4MzoweDExMyBtZT1oZXggc3VibWU9" +
  "NyBwc3k9MSBwc3lfcmQ9MS4wMDowLjAwIG1peGVkX3JlZj0xIG1lX3JhbmdlPTE2IGNocm9tYV9tZT0xIHRyZWxsaXM9MSA4eDhk" +
  "Y3Q9MSBjcW09MCBkZWFkem9uZT0yMSwxMSBmYXN0X3Bza2lwPTEgY2hyb21hX3FwX29mZnNldD0tMiB0aHJlYWRzPTEgbG9va2Fo" +
  "ZWFkX3RocmVhZHM9MSBzbGljZWRfdGhyZWFkcz0wIG5yPTAgZGVjaW1hdGU9MSBpbnRlcmxhY2VkPTAgYmx1cmF5X2NvbXBhdD0w" +
  "IGNvbnN0cmFpbmVkX2ludHJhPTAgYmZyYW1lcz0zIGJfcHlyYW1pZD0yIGJfYWRhcHQ9MSBiX2JpYXM9MCBkaXJlY3Q9MSB3ZWln" +
  "aHRiPTEgb3Blbl9nb3A9MCB3ZWlnaHRwPTIga2V5aW50PTI1MCBrZXlpbnRfbWluPTEwIHNjZW5lY3V0PTQwIGludHJhX3JlZnJl" +
  "c2g9MCByY19sb29rYWhlYWQ9NDAgcmM9Y3JmIG1idHJlZT0xIGNyZj0yMy4wIHFjb21wPTAuNjAgcXBtaW49MCBxcG1heD02OSBx" +
  "cHN0ZXA9NCBpcF9yYXRpbz0xLjQwIGFxPTE6MS4wMACAAAAAFGWIhAAR//73iB8yy2+catdqphTfAAAACUGaJGxBD/6rgAAAAAhB" +
  "nkJ4h39GwQAAAAgBnmF0Q39MQAAAAAgBnmNqQ39MQQAAAA9BmmhJqEFomUwId//+q4EAAAAKQZ6GRREsO/9GwQAAAAgBnqV0Q39M" +
  "QQAAAAgBnqdqQ39MQAAAAA5BmqlJqEFsmUwIb//+qw==";
const RESPONSES = ["http-on-examine-response", "http-on-examine-cached-response"];
const HTML_PROOF_LIMIT = 16 * 1024;
const HTML_PROOF_CHUNKS = 64;
const HTML_PROOF_BEFORE = 'data-dryq-stream="before"';
const HTML_PROOF_AFTER = 'data-dryq-stream="after!"';
let htmlProofClaimed = false;
let htmlProofListener = null;

function htmlProofEnabled() {
  try {
    return diagnostics && Services.prefs.getBoolPref("extensions.dromyuq.testHtmlStreamProof", false) &&
      Services.prefs.getCharPref("extensions.dromyuq.testHtmlStreamProofProfile", "") === "isolated-html-stream";
  } catch (_) { return false; }
}

function htmlProofLifecycle(uri) {
  if (!Services.prefs.getBoolPref("extensions.dromyuq.testHtmlStreamLifecycle", false)) return "";
  const matches = uri.QueryInterface(Ci.nsIURL).query.match(/(?:^|&)lifecycle=(reload|abort|parser)(?:&|$)/);
  return matches ? matches[1] : "";
}

function htmlProofInput(bytes) {
  const storage = Cc["@mozilla.org/storagestream;1"].createInstance(Ci.nsIStorageStream);
  storage.init(4096, bytes.length, null);
  const output = Cc["@mozilla.org/binaryoutputstream;1"].createInstance(Ci.nsIBinaryOutputStream);
  output.setOutputStream(storage.getOutputStream(0));
  try { output.writeBytes(bytes, bytes.length); } finally { output.close(); }
  return storage.newInputStream(0);
}

function installHtmlProof(subject, topic) {
  if (topic !== "http-on-examine-response" || htmlProofClaimed || !htmlProofEnabled()) return;
  try {
    const channel = subject.QueryInterface(Ci.nsIHttpChannel);
    const uri = channel.URI;
    if (uri.scheme !== "http" || uri.asciiHost !== "127.0.0.1" ||
        uri.QueryInterface(Ci.nsIURL).filePath !== "/html-stream-proof/active") return;
    let encoding = "";
    try { encoding = channel.getResponseHeader("Content-Encoding").trim().toLowerCase(); } catch (_) { }
    if (channel.status !== Cr.NS_OK || channel.responseStatus !== 200 || channel.requestMethod !== "GET" ||
        channel.contentType !== "text/html" || channel.contentCharset.toLowerCase() !== "utf-8" ||
        (encoding !== "" && encoding !== "identity") || !Number.isSafeInteger(channel.contentLength) ||
        channel.contentLength <= 0 || channel.contentLength > HTML_PROOF_LIMIT) return;
    const flags = { installed: false, startForwarded: false, startOnce: false, stopOnce: false,
      startSignature: false, dataSignature: true, stopSignature: false,
      orderValid: true, offsetsValid: true, modified: false, declined: false, fatalRead: false,
      fatalForward: false, stopStatusPreserved: true, stopped: false, released: false,
      bytesRead: 0, bytesForwarded: 0, dataCalls: 0, forwardedCalls: 0,
      lifecycleDeclined: false, aborted: false, nativeStatus: null, forwardedStatus: null };
    flags.parserIsolated = false;
    flags.parserChanged = false;
    const lifecycle = htmlProofLifecycle(uri);
    const expected = channel.contentLength;
    let original = null, started = false, stopped = false, passthrough = false, fatal = false;
    let offset = 0;
    let records = [];
    function forward(record, bytes = record.bytes) {
      let input;
      try { input = htmlProofInput(bytes); }
      catch (error) { fatal = flags.fatalForward = true; throw error; }
      // Mark the attempt before calling downstream. A throw must never cause a duplicate replay.
      flags.forwardedCalls++;
      flags.bytesForwarded += record.count;
      try { original.onDataAvailable(record.request, record.context, input, record.offset, record.count); }
      catch (error) { fatal = flags.fatalForward = true; throw error; }
    }
    function flush(replacement = null) {
      const pending = records;
      records = [];
      let from = 0;
      for (const record of pending) {
        const bytes = replacement === null ? record.bytes : replacement.slice(from, from + record.count);
        from += record.count;
        forward(record, bytes);
      }
    }
    function parseProof(body) {
      try {
        Cu.importGlobalProperties(["TextDecoder", "TextEncoder"]);
        const parser = Cc["@mozilla.org/xmlextras/domparser;1"].createInstance(Ci.nsIDOMParser);
        const isolated = doc => doc && doc.defaultView === null && doc.nodePrincipal && doc.nodePrincipal.URI &&
          doc.nodePrincipal.URI.scheme === "moz-nullprincipal" &&
          !Services.scriptSecurityManager.isSystemPrincipal(doc.nodePrincipal);
        if (!isolated(parser.parseFromString("<!doctype html>", "text/html"))) return null;
        flags.parserIsolated = true;
        const input = Uint8Array.from(body, byte => byte.charCodeAt(0));
        const decoded = new TextDecoder("utf-8", { fatal: true }).decode(input);
        const document = parser.parseFromString(decoded, "text/html");
        if (!isolated(document) || !document.doctype || document.doctype.name !== "html" ||
            document.doctype.publicId || document.doctype.systemId || !document.documentElement) return null;
        const matches = document.querySelectorAll("#dryq-parser-remove");
        if (matches.length !== 1) return null;
        const element = matches[0];
        if (!element.parentNode) return null;
        element.parentNode.removeChild(element);
        const encoded = new TextEncoder().encode("<!DOCTYPE html>" + document.documentElement.outerHTML);
        if (encoded.length === 0 || encoded.length >= body.length || encoded.length > HTML_PROOF_LIMIT) return null;
        let output = "";
        for (const byte of encoded) output += String.fromCharCode(byte);
        return output;
      } catch (_) { return null; }
    }
    const listener = {
      QueryInterface(iid) {
        if (iid.equals(Ci.nsISupports) || iid.equals(Ci.nsIStreamListener) || iid.equals(Ci.nsIRequestObserver)) return this;
        throw Cr.NS_ERROR_NO_INTERFACE;
      },
      decline() {
        passthrough = true;
        flags.declined = true;
        if (started && !stopped && !fatal) flush();
      },
      invalidateForReload() {
        // Keep ownership until the channel invokes DATA or STOP. A rules UI refresh must not re-enter the parser.
        if (lifecycle === "reload" && !stopped) flags.lifecycleDeclined = true;
      },
      onStartRequest(request, context) {
        flags.startSignature = arguments.length === 2;
        if (started || stopped) { flags.orderValid = false; throw Cr.NS_ERROR_UNEXPECTED; }
        started = flags.startOnce = true;
        // nsITraceableChannel expressly forbids delaying START, even while DATA is buffered.
        flags.startForwarded = true;
        try { original.onStartRequest(request, context); }
        catch (error) { fatal = flags.fatalForward = true; throw error; }
      },
      onDataAvailable(request, context, input, position, count) {
        flags.dataSignature = flags.dataSignature && arguments.length === 5;
        flags.dataCalls++;
        if (!started || stopped || fatal) { flags.orderValid = false; throw Cr.NS_ERROR_UNEXPECTED; }
        if (passthrough || flags.lifecycleDeclined || !htmlProofEnabled() ||
            !Number.isSafeInteger(position) || position !== offset ||
            !Number.isSafeInteger(count) || count <= 0 || count > expected - offset ||
            records.length >= HTML_PROOF_CHUNKS) {
          flags.offsetsValid = flags.offsetsValid && Number.isSafeInteger(position) && position === offset;
          this.decline();
          offset = position + count;
          flags.forwardedCalls++;
          flags.bytesForwarded += count;
          try { original.onDataAvailable(request, context, input, position, count); }
          catch (error) { fatal = flags.fatalForward = true; throw error; }
          return;
        }
        let bytes;
        try {
          const reader = Cc["@mozilla.org/binaryinputstream;1"].createInstance(Ci.nsIBinaryInputStream);
          reader.setInputStream(input);
          bytes = reader.readBytes(count);
        }
        catch (error) {
          // A short native read may already have consumed bytes without returning them. Never retry this input.
          fatal = flags.fatalRead = true;
          throw error;
        }
        records.push({ request, context, offset: position, count, bytes });
        flags.bytesRead += bytes.length;
        offset += count;
        if (lifecycle && flags.dataCalls === 1) writeTestLog("html-stream-proof partial-held=true");
      },
      onStopRequest(request, context, status) {
        flags.stopSignature = arguments.length === 3;
        if (stopped) { flags.orderValid = false; return; }
        stopped = flags.stopOnce = flags.stopped = true;
        flags.nativeStatus = status >>> 0;
        flags.aborted = lifecycle === "abort" && flags.nativeStatus === (Cr.NS_BINDING_ABORTED >>> 0);
        let stopStatus = status;
        try {
          if (!started) { flags.orderValid = false; fatal = true; }
          if (flags.aborted) {
            // The downstream consumer no longer owns partial DATA after an authenticated abort.
            flags.declined = true;
            records = [];
          } else if (!fatal && !passthrough && !flags.lifecycleDeclined && htmlProofEnabled() &&
                     status === Cr.NS_OK && offset === expected) {
            const body = records.map(record => record.bytes).join("");
            const changedParser = lifecycle === "parser" ? parseProof(body) : null;
            const at = body.indexOf(HTML_PROOF_BEFORE);
            if (changedParser !== null) {
              const record = records[0];
              records = [];
              forward({ request: record.request, context: record.context, offset: 0, count: changedParser.length }, changedParser);
              flags.parserChanged = flags.modified = true;
            } else if (lifecycle !== "parser" && at >= 0 && body.indexOf(HTML_PROOF_BEFORE, at + 1) < 0) {
              const changed = body.slice(0, at) + HTML_PROOF_AFTER + body.slice(at + HTML_PROOF_BEFORE.length);
              flush(changed);
              flags.modified = true;
            } else { flags.declined = true; flush(); }
          } else if (!fatal) {
            flags.declined = true;
            flush();
          } else if (flags.fatalRead && !flags.fatalForward) {
            // Only already returned prefix bytes are known. The failed read's consumed bytes are unrecoverable.
            flush();
          }
        } catch (_) {
          fatal = flags.fatalForward = true;
        } finally {
          if (fatal && status === Cr.NS_OK) { stopStatus = Cr.NS_ERROR_FAILURE; flags.stopStatusPreserved = false; }
          flags.forwardedStatus = stopStatus >>> 0;
          try { original.onStopRequest(request, context, stopStatus); }
          catch (_) { flags.fatalForward = true; }
          finally {
            records = [];
            original = null;
            if (htmlProofListener === listener) htmlProofListener = null;
            flags.released = true;
            writeTestLog("html-stream-proof " + JSON.stringify(flags));
          }
        }
      },
    };
    htmlProofClaimed = true;
    original = channel.QueryInterface(Ci.nsITraceableChannel).setNewListener(listener);
    flags.installed = true;
    htmlProofListener = listener;
  } catch (_) {
    writeTestLog('html-stream-proof {"installed":false}');
  }
}

const STATUS_REQUEST = "dromyuq-status-request";
const STATUS_CHANGED = "dromyuq-status-changed";
const RELOAD_RULES = "dromyuq-reload-rules";
const IMPORT_LIST = "dromyuq-import-filter-list";
const REMOVE_IMPORT = "dromyuq-remove-imported-list";
const SAVE_REPORT = "dromyuq-save-import-report";
const STATUS_TOPICS = [STATUS_REQUEST, RELOAD_RULES, IMPORT_LIST, REMOVE_IMPORT, SAVE_REPORT];
const IMPORT_MODULE = "chrome://dromyuq/content/filter-import.jsm";
const COSMETIC_MODULE = "chrome://dromyuq/content/cosmetic.jsm";
const SCRIPTLET_MODULE = "chrome://dromyuq/content/scriptlets.jsm";
const NODE_TEXT_SCRIPTLET_MODULE = "chrome://dromyuq/content/node-text-scriptlets.jsm";
const ATTRIBUTE_SCRIPTLET_MODULE = "chrome://dromyuq/content/attribute-scriptlets.jsm";
const PROCEDURAL_TEXT_MODULE = "chrome://dromyuq/content/procedural-text.jsm";
const PROCEDURAL_XPATH_MODULE = "chrome://dromyuq/content/procedural-xpath.jsm";
const DYNAMIC_MODULE = "chrome://dromyuq/content/dynamic.jsm";
const DOCUMENT_MODULE = "chrome://dromyuq/content/document-blocking.jsm";
const POPUP_POLICY_MODULE = "chrome://dromyuq/content/popup-policy.jsm";
const MAX_RULE_BYTES = 64 * 1024;
const MAX_HOST_BYTES = 254;
const MAX_PATH_BYTES = 16 * 1024;
const MAX_FILTER_URL_BYTES = 17000;
const ABI_VERSION = 1;
const BLOCK = 1;
const EXCEPTION = 2;
const RESOURCE_SCRIPT = 1;
const RESOURCE_IMAGE = 2;
const RESOURCE_SUBDOCUMENT = 3;
const RESOURCE_STYLESHEET = 4;
const RESOURCE_XMLHTTPREQUEST = 5;
const RESOURCE_POPUP = 6;
const RESOURCE_MEDIA = 7;
const RESOURCE_DOCUMENT = 8;
const RESOURCE_FONT = 9;
const RESOURCE_GENERICHIDE = 10;
const RESOURCE_SPECIFICHIDE = 11;
const RESOURCE_OBJECT = 12;
const RESOURCE_PING = 13;
const RESOURCE_WEBSOCKET = 14;
const RESOURCE_OTHER = 15;
const RESOURCE_INLINE_SCRIPT = 16;
const RESOURCE_INLINE_FONT = 17;
const COSMETIC_CONTEXTS = [[1, RESOURCE_GENERICHIDE], [2, RESOURCE_SPECIFICHIDE]];
const DYNAMIC_RESOURCE_TYPES = {
  [RESOURCE_SCRIPT]: "script",
  [RESOURCE_IMAGE]: "image",
  [RESOURCE_SUBDOCUMENT]: "sub_frame",
  [RESOURCE_STYLESHEET]: "stylesheet",
  [RESOURCE_XMLHTTPREQUEST]: "xmlhttprequest",
  [RESOURCE_MEDIA]: "media",
  [RESOURCE_FONT]: "font",
  [RESOURCE_WEBSOCKET]: "websocket"
};
const PARTY_UNKNOWN = 0;
const PARTY_FIRST = 1;
const PARTY_THIRD = 2;
const DIAGNOSTIC_HOSTS = new Set(["127.0.0.1", "script.dromyuq.test"]);
let engine = null;
let listTools = null;
let cosmeticTools = null;
let scriptletTools = null;
let dynamicTools = null;
let documentTools = null;
let popupPolicy = null;
let effectiveTLD = null;
let diagnostics = false;
let statusRegistered = false;
let status = { active: false, canReload: false, rules: "Not loaded", detail: "" };

class StartupError extends Error {}
class RuleLoadError extends Error {}

const statusProvider = {
  observe(subject, topic) {
    switch (topic) {
      case RELOAD_RULES:
        replaceRules(false);
        break;
      case IMPORT_LIST:
        importList(subject.QueryInterface(Ci.nsIFile));
        break;
      case REMOVE_IMPORT:
        removeImport();
        break;
      case SAVE_REPORT:
        saveImportReport(subject.QueryInterface(Ci.nsIFile));
        break;
      case STATUS_REQUEST:
        subject.QueryInterface(Ci.nsISupportsString).data = serializeStatus();
        break;
    }
  }
};

function serializeStatus() {
  const digest = engine && engine.trustedImportDigest;
  const trusted = Boolean(digest && digest === scriptletTools.configuredTrustDigest());
  const importDetail = (status.importDetail || "") + (trusted ? " Trusted by its SHA-256." : "");
  return JSON.stringify({ ...status, importDetail, blockedRequests: engine ? engine.blockedRequests : 0 });
}

function publishStatus(rules, detail = "") {
  const report = engine && engine.importReport;
  status = {
    active: Boolean(engine && (engine.handle || engine.imported || engine.dynamic)),
    canReload: Boolean(engine),
    rules,
    detail,
    dynamicRules: engine ? engine.dynamicRules : "Not loaded",
    dynamicDetail: engine ? engine.dynamicDetail : "",
    importedCount: engine ? engine.importedCount : 0,
    hasImportedList: Boolean(engine && engine.imported),
    importSkipped: report ? report.skipped : null,
    importCancelled: report ? report.cancelled : 0,
    importControls: report ? report.controls : 0,
    canSaveImportReport: Boolean(report && report.hasFindings),
    importDetail: engine ? engine.importDetail : "",
    importPreview: report ? report.preview : ""
  };
  Services.obs.notifyObservers(null, STATUS_CHANGED, serializeStatus());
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

function manualFile() {
  const file = Services.dirsvc.get("ProfD", Ci.nsIFile);
  file.append("dromyuq-rules.txt");
  return file;
}

function readRuleSource(ctypes) {
  const file = manualFile();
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
  const nativeNames = { WINNT: "dromyuq.dll", Linux: "libdromyuq.so",
                        Darwin: "libdromyuq.dylib" };
  const nativeName = nativeNames[Services.appinfo.OS];
  if (!nativeName) {
    throw new StartupError("Unsupported operating system.");
  }
  dll.append(nativeName);
  if (!dll.exists() || !dll.isFile()) {
    throw new StartupError("Installed native library is missing.");
  }

  const library = ctypes.open(dll.path);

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

    const release = library.declare("dromyuqRelease", abi, ctypes.void_t, pointer);
    const create = library.declare("dromyuqCreate", abi, i32, ctypes.uint8_t.ptr, u32,
                                   pointer.ptr, u32.ptr);
    const match = library.declare("dromyuqMatch", abi, i32, pointer, chars, u32,
                                  chars, u32, chars, u32, u32, i32.ptr, u32.ptr);
    const importFilters = library.declare("dromyuqImportFilters", abi, i32, ctypes.uint8_t.ptr, u32,
                                          ctypes.uint8_t.ptr, u32, pointer.ptr, u32.ptr);
    const preparseFilters = library.declare("dromyuqPreparseFilters", abi, i32, ctypes.uint8_t.ptr, u32,
                                            ctypes.uint8_t.ptr, u32, u32.ptr);
    const matchWithSite = library.declare("dromyuqMatchWithSite", abi, i32, pointer, chars, u32,
                                          chars, u32, chars, u32, u32, chars, u32, u32, chars, u32,
                                          i32.ptr, u32.ptr);
    const matchPopupURL = library.declare("dromyuqMatchPopupURL", abi, i32, pointer, chars, u32,
                                          chars, u32, i32.ptr, u32.ptr);
    const getCosmeticExceptions = library.declare("dromyuqCosmeticExceptions", abi, u32, pointer);
    const getInlinePolicyTypes = library.declare("dromyuqInlinePolicyTypes", abi, u32, pointer);
    const addTextRegex = library.declare("dromyuqAddTextRegex", abi, i32, pointer,
                                        ctypes.uint8_t.ptr, u32, u32, u32.ptr);
    const matchTextRegex = library.declare("dromyuqMatchTextRegex", abi, i32, pointer, u32,
                                          ctypes.uint8_t.ptr, u32, u32.ptr, i32.ptr);
    return { ctypes, library, pointer, create, match, release, version, importFilters, preparseFilters, matchWithSite,
             matchPopupURL, getCosmeticExceptions, getInlinePolicyTypes, addTextRegex, matchTextRegex,
             cosmeticExceptionTypes: 0, inlinePolicyTypes: 0,
             handle: null, imported: null, csp: [], redirects: [], queryRules: [], headerRules: [],
             importedCount: 0, importReport: null,
             hasImportedNetworkRules: false, dynamic: null, dynamicRules: "Not loaded", dynamicDetail: "",
             importDetail: "", blockedRequests: 0, dll: diagnostics ? dll.path : "" };
  } catch (error) {
    library.close();
    throw error;
  }
}

function createRules(state) {
  const { ctypes } = state;
  const source = readRules(ctypes);
  const handle = state.pointer();
  const line = ctypes.uint32_t();
  const start = Date.now();
  const result = state.create(source.buffer, source.length, handle.address(),
                              line.address());
  const prepareMs = Date.now() - start;
  if (result !== 0 || handle.isNull()) {
    if (!handle.isNull()) {
      state.release(handle);
    }
    throw new RuleLoadError(line.value ? "Invalid rule at line " + line.value + "."
                                      : "Could not create native ruleset.");
  }

  return { handle, rules: source.rules, prepareMs };
}

function replaceDynamicRules(state) {
  const previous = state.dynamic;
  try {
    const candidate = dynamicTools.load();
    state.dynamic = candidate.index;
    state.dynamicRules = candidate.status;
    state.dynamicDetail = "";
  } catch (error) {
    state.dynamicRules = state.dynamic ? "Previous rules kept" : "Load failed";
    state.dynamicDetail = error instanceof dynamicTools.DynamicRuleError
      ? error.message : "Could not read the dynamic rules file.";
    return;
  }
  if ((previous && previous.cosmeticSwitches.size) ||
      (state.dynamic && state.dynamic.cosmeticSwitches.size)) {
    cosmeticTools.refresh();
  }
}

function replaceRules(initial) {
  const state = engine;
  if (!state) {
    return;
  }
  replaceDynamicRules(state);
  if (!initial) {
    loadStoredImport(state, "reload");
  }

  let candidate;
  try {
    candidate = createRules(state);
  } catch (error) {
    const message = error instanceof RuleLoadError ? error.message
                                                   : "Could not create native ruleset.";
    if (state.handle) {
      publishStatus("Previous rules kept", message);
      Services.console.logStringMessage("DromYuq kept the previous rules. " + message);
    } else {
      publishStatus("Load failed", message);
      if (state.imported || state.dynamic) {
        Services.console.logStringMessage("DromYuq could not load its rules file. " + message);
      } else {
        reportInactive(message);
      }
    }
    return;
  }

  // The matcher and the button run on the main thread. Publish the new
  // handle before releasing the old one and sending any status notifications.
  const previous = state.handle;
  state.handle = candidate.handle;
  if (previous) {
    state.release(previous);
  }
  if (!initial && htmlProofListener) htmlProofListener.invalidateForReload();
  publishStatus(candidate.rules, initial ? "" : "Rules reloaded.");

  if (initial) {
    writeTestLog("startup abi=" + state.version + " app=" + Services.appinfo.ID +
                 " version=" + Services.appinfo.version + " build=" + Services.appinfo.appBuildID +
                 " platform=" + Services.appinfo.XPCOMABI +
                 " prepareMs=" + candidate.prepareMs + " dll=" + state.dll);
  }
}

function cosmeticsDisabled(document) {
  const index = engine && engine.dynamic;
  if (!index || !index.cosmeticSwitches.size) {
    return false;
  }
  return dynamicTools.disablesCosmetics(index, topPageHost(document.defaultView));
}

function cosmeticModes(document) {
  if (cosmeticsDisabled(document)) {
    return 0;
  }
  const state = engine;
  let modes = cosmeticTools.ALL_HIDING;
  if (!state || !state.imported || !state.cosmeticExceptionTypes) {
    return modes;
  }

  try {
    const uri = document.documentURIObject || Services.io.newURI(document.documentURI, null, null);
    const spec = filterURL(uri);
    const host = pageHost(uri);
    const path = requestPath(uri);
    if (!spec || !host || host.length > MAX_HOST_BYTES || path.length > MAX_PATH_BYTES) {
      return modes;
    }
    const { ctypes } = state;
    const schemeBytes = ctypes.char.array()(uri.scheme);
    const hostBytes = ctypes.char.array()(host);
    const pathBytes = ctypes.char.array()(path);
    const urlBytes = ctypes.char.array()(spec);
    const decision = ctypes.int32_t();
    const line = ctypes.uint32_t();
    for (const [mode, resource] of COSMETIC_CONTEXTS) {
      if (!(state.cosmeticExceptionTypes & mode)) {
        continue;
      }
      const result = state.matchWithSite(
        state.imported, schemeBytes, schemeBytes.length - 1, hostBytes, hostBytes.length - 1,
        pathBytes, pathBytes.length - 1, resource, urlBytes, urlBytes.length - 1, PARTY_FIRST,
        hostBytes, hostBytes.length - 1, decision.address(), line.address());
      if (result === 0 && decision.value === EXCEPTION) {
        modes &= ~mode;
      }
    }
  } catch (error) {
    // A closing document may lose its URI while the current sheets are refreshed.
  }
  return modes;
}

function replaceCosmetics(rules) {
  try {
    cosmeticTools.replace(rules, cosmeticModes);
    return true;
  } catch (error) {
    Cu.reportError(error);
    return false;
  }
}

function loadImport(state, file, mode) {
  const persist = mode === "import";
  state.importReport = null;
  let candidate;
  let adopted = false;
  try {
    const bytes = listTools.read(file);
    candidate = listTools.compile(state, bytes);
    state.importReport = candidate.report;
    if (!candidate.report.accepted && !candidate.report.controls) {
      state.importDetail = state.imported ? "No compatible rules. Previous import kept."
                                           : "No compatible rules.";
      return;
    }

    const cosmeticExceptionTypes = state.getCosmeticExceptions(candidate.handle);
    const inlinePolicyTypes = state.getInlinePolicyTypes(candidate.handle);
    if (persist) {
      try {
        listTools.saveList(bytes);
      } catch (error) {
        throw new listTools.ImportError("Could not save the selected list.");
      }
    }

    // Publish the replacement on the main thread after the file commit.
    const previous = state.imported;
    const previousCsp = state.csp;
    const previousRedirects = state.redirects;
    const previousQueryRules = state.queryRules;
    const previousHeaderRules = state.headerRules;
    state.imported = candidate.handle;
    state.trustedImportDigest = candidate.trustedDigest;
    state.csp = candidate.csp;
    state.redirects = candidate.redirects;
    state.queryRules = candidate.queryRules;
    state.headerRules = candidate.headerRules;
    state.importedCount = candidate.report.accepted;
    state.hasImportedNetworkRules = candidate.report.networkCount > 0;
    state.cosmeticExceptionTypes = cosmeticExceptionTypes;
    state.inlinePolicyTypes = inlinePolicyTypes;
    adopted = true;
    try {
      state.importDetail = persist ? "Filter list imported."
                                  : mode === "reload" ? "Imported filter list reloaded." : "Imported list restored.";
      if (!replaceCosmetics(candidate.cosmetics)) {
        state.importDetail += " Could not update element hiding.";
      }
      scriptletTools.replace(candidate.scriptlets, candidate.trustedDigest);
    } finally {
      listTools.releaseCsp(state, previousCsp);
      listTools.releaseCsp(state, previousRedirects);
      listTools.releaseCsp(state, previousQueryRules);
      listTools.releaseCsp(state, previousHeaderRules);
      if (previous) {
        state.release(previous);
      }
    }
  } catch (error) {
    const message = error instanceof listTools.ImportError ? error.message
                                                          : "Could not read the selected filter list.";
    state.importDetail = state.imported ? message + " Previous import kept." : message;
  } finally {
    if (mode === "reload" && !adopted && (!candidate || candidate.trustedDigest !== state.trustedImportDigest)) {
      revokeImportedTrust(state);
    }
    if (candidate && !adopted) {
      listTools.releaseCsp(state, candidate.csp);
      listTools.releaseCsp(state, candidate.redirects);
      listTools.releaseCsp(state, candidate.queryRules);
      listTools.releaseCsp(state, candidate.headerRules);
      state.release(candidate.handle);
    }
  }
}

function revokeImportedTrust(state) {
  if (state.trustedImportDigest) {
    state.trustedImportDigest = null;
    scriptletTools.revokeTrust();
  }
}

function loadStoredImport(state, mode) {
  try {
    const file = listTools.storedFile();
    if (file.exists() || state.imported) {
      loadImport(state, file, mode);
    }
  } catch (error) {
    if (mode === "reload") {
      revokeImportedTrust(state);
    }
    state.importDetail = state.imported ? "Could not read the stored filter list. Previous import kept."
                                       : "Could not read the stored filter list.";
  }
}

function importList(file) {
  if (engine) {
    loadImport(engine, file, "import");
    publishStatus(status.rules, status.detail);
  }
}

function removeImport() {
  const state = engine;
  if (!state || !state.imported) {
    return;
  }

  try {
    const file = listTools.storedFile();
    if (file.exists()) {
      file.remove(false);
    }
    const previous = state.imported;
    const previousCsp = state.csp;
    const previousRedirects = state.redirects;
    const previousQueryRules = state.queryRules;
    const previousHeaderRules = state.headerRules;
    state.imported = null;
    state.csp = [];
    state.redirects = [];
    state.queryRules = [];
    state.headerRules = [];
    state.importedCount = 0;
    state.hasImportedNetworkRules = false;
    state.cosmeticExceptionTypes = 0;
    state.inlinePolicyTypes = 0;
    state.importReport = null;
    try {
      state.trustedImportDigest = null;
    state.importDetail = "Imported list removed.";
      if (!replaceCosmetics(null)) {
        state.importDetail += " Could not clear element hiding.";
      }
      scriptletTools.replace(null);
    } finally {
      listTools.releaseCsp(state, previousCsp);
      listTools.releaseCsp(state, previousRedirects);
      listTools.releaseCsp(state, previousQueryRules);
      listTools.releaseCsp(state, previousHeaderRules);
      state.release(previous);
    }
  } catch (error) {
    state.importDetail = "Could not remove the imported list.";
  }
  publishStatus(status.rules, status.detail);
}

function saveImportReport(file) {
  if (!engine || !engine.importReport || !engine.importReport.hasFindings) {
    return;
  }

  try {
    if (file.equals(manualFile()) || file.equals(listTools.storedFile()) || file.equals(dynamicTools.rulesFile())) {
      throw new Error("Cannot replace a rules file.");
    }
    listTools.saveReport(file, engine.importReport);
    engine.importDetail = "Import report saved.";
  } catch (error) {
    engine.importDetail = "Could not save the import report.";
  }
  publishStatus(status.rules, status.detail);
}

function siteForHost(host) {
  const normalized = host.toLowerCase().replace(/\.$/, "");
  try {
    return effectiveTLD.getBaseDomainFromHost(normalized);
  } catch (error) {
    if (error.result === Cr.NS_ERROR_HOST_IS_IP_ADDRESS ||
        error.result === Cr.NS_ERROR_INSUFFICIENT_DOMAIN_LEVELS) {
      return normalized;
    }
    throw error;
  }
}

function loadingHost(info) {
  try {
    const principal = info.loadingPrincipal;
    const context = principal && principal.URI;
    return context && (context.scheme === "http" || context.scheme === "https") ? context.asciiHost : "";
  } catch (error) {
    return "";
  }
}

function requestParty(host, sourceHost) {
  if (!sourceHost) {
    return PARTY_UNKNOWN;
  }
  try {
    if (!effectiveTLD) {
      effectiveTLD = Cc["@mozilla.org/network/effective-tld-service;1"]
        .getService(Ci.nsIEffectiveTLDService);
    }
    return siteForHost(host) === siteForHost(sourceHost) ? PARTY_FIRST : PARTY_THIRD;
  } catch (error) {
    return PARTY_UNKNOWN;
  }
}

function* topWindows(channel) {
  const group = channel.loadGroup;
  for (const callbacks of [channel.notificationCallbacks, group && group.notificationCallbacks]) {
    if (!callbacks) {
      continue;
    }
    try {
      const top = callbacks.getInterface(Ci.nsILoadContext).topWindow;
      if (top) {
        yield top;
      }
    } catch (error) {
      // Some channels only provide the context through their load group.
    }
  }
}

function pageHost(uri) {
  return uri && (uri.scheme === "http" || uri.scheme === "https") ? uri.asciiHost : "";
}

function topPageHost(window) {
  try {
    return pageHost(window.top.document.nodePrincipal.URI);
  } catch (error) {
    // An inaccessible top document has no known site policy.
    return "";
  }
}

function topDocumentHost(channel, requireConsistent = false) {
  let selected = "";
  for (const top of topWindows(channel)) {
    try {
      const host = pageHost(top.document.nodePrincipal.URI);
      if (host) {
        if (!requireConsistent) {
          return host;
        }
        if (selected && selected !== host) {
          return "";
        }
        selected = host;
      }
    } catch (error) {
      // The window can go away while a request is being initialized.
    }
  }
  return selected;
}

function initialPopupWindow(top, trigger) {
  try {
    const opener = top.opener;
    if (!opener || opener === top || top.closed || opener.closed || top.location.href !== "about:blank") {
      return null;
    }
    const docShell = top.QueryInterface(Ci.nsIInterfaceRequestor)
      .getInterface(Ci.nsIWebNavigation).QueryInterface(Ci.nsIDocShell);
    if (docShell.hasLoadedNonBlankURI !== false) {
      return null;
    }
    const document = top.document;
    const principal = opener.document.nodePrincipal;
    const sourceHost = pageHost(principal.URI);
    return sourceHost && trigger.equals(principal) ? { top, opener, document, sourceHost } : null;
  } catch (error) {
    // A detached window cannot establish the opening context.
    return null;
  }
}

function initialPopup(channel, info) {
  const trigger = info.triggeringPrincipal;
  if (trigger) {
    for (const top of topWindows(channel)) {
      const popup = initialPopupWindow(top, trigger);
      if (popup) {
        return popup;
      }
    }
  }
  return null;
}

function closeBlockedPopup(popup, expectedEngine = null) {
  Services.tm.mainThread.dispatch({
    run() {
      try {
        if ((!expectedEngine || engine === expectedEngine) &&
            !popup.top.closed && popup.top.opener === popup.opener &&
            popup.top.document === popup.document && popup.top.location.href === "about:blank") {
          popup.top.close();
        }
      } catch (error) {
        // The rejected navigation can already have destroyed the window.
      }
    }
  }, Ci.nsIThread.DISPATCH_NORMAL);
}

function matchesImportedOpaquePopup(state, sourceHost, rawURL) {
  if (!state.imported || sourceHost.length > MAX_HOST_BYTES || rawURL.length > MAX_FILTER_URL_BYTES) {
    return false;
  }
  const { ctypes } = state;
  const url = ctypes.char.array()(rawURL);
  const source = ctypes.char.array()(sourceHost);
  const decision = ctypes.int32_t();
  const line = ctypes.uint32_t();
  const result = state.matchPopupURL(state.imported, url, url.length - 1, source, source.length - 1,
                                    decision.address(), line.address());
  return result === 0 && decision.value === BLOCK;
}

function shouldRejectNonHttpPopup(top, principal, rawURL) {
  const state = engine;
  const policy = state && state.dynamic;
  // uBO does not apply the site switch to the blank target itself.
  const hasPopupSwitch = policy && rawURL !== "about:blank" && policy.popupSwitches.size;
  if (!state || (!state.imported && !hasPopupSwitch)) {
    return false;
  }
  const popup = initialPopupWindow(top, principal);
  if (!popup) {
    return false;
  }
  const switched = hasPopupSwitch && dynamicTools.blocksPopups(policy, topPageHost(popup.opener));
  if (!switched && !matchesImportedOpaquePopup(state, popup.sourceHost, rawURL)) {
    return false;
  }
  ++state.blockedRequests;
  closeBlockedPopup(popup, state);
  return true;
}

function dynamicMatch(state, channel, host, resource, url) {
  const top = topDocumentHost(channel);
  if (!top) {
    return null;
  }
  const party = requestParty(host, top);
  const thirdParty = party === PARTY_UNKNOWN ? null : party === PARTY_THIRD;
  return dynamicTools.match(state.dynamic, top, host, DYNAMIC_RESOURCE_TYPES[resource], thirdParty, url);
}

function blockRequest(state, channel) {
  if (channel.status === Cr.NS_OK) {
    channel.cancel(Cr.NS_ERROR_ABORT);
    ++state.blockedRequests;
    return true;
  }
  return false;
}

function replacementMatch(state, request, spec, sourceHost, party) {
  const resource = request[request.length - 1];
  const type = resource === RESOURCE_SCRIPT ? "script" : resource === RESOURCE_MEDIA ? "media" : "";
  const group = state.redirects.find(candidate => candidate.resource === type);
  if (!group || !spec) {
    return null;
  }
  const { ctypes } = state;
  const url = ctypes.char.array()(spec);
  const source = sourceHost && sourceHost.length <= MAX_HOST_BYTES ? ctypes.char.array()(sourceHost) : null;
  const decision = ctypes.int32_t();
  const line = ctypes.uint32_t();
  const result = state.matchWithSite(group.handle, ...request, url, url.length - 1, party,
                                    source, source ? source.length - 1 : 0, decision.address(), line.address());
  if (result !== 0 || decision.value !== BLOCK) {
    return null;
  }
  return { uri: type === "script" ? SCRIPT_REPLACEMENT : MEDIA_REPLACEMENT, line: group.lines[line.value - 1] };
}

function requestPath(uri) {
  const path = uri.path;
  const fragment = path.indexOf("#");
  return fragment < 0 ? path : path.slice(0, fragment);
}

const MAX_QUERY_PARAMETERS = 128;
const MAX_QUERY_REGEX_OPERATIONS = 1000000;

function pruneQuery(state, channel, request, spec, sourceHost, party) {
  // This first slice supports explicitly typed GET XHR/Fetch only. It never replays a request body.
  if (!state.queryRules.length || !spec || channel.requestMethod !== "GET" ||
      request[request.length - 1] !== RESOURCE_XMLHTTPREQUEST || channel.status !== Cr.NS_OK) {
    return;
  }
  const original = channel.URI.asciiSpec;
  const queryAt = original.indexOf("?");
  const firstFragment = original.indexOf("#");
  if (queryAt < 0 || (firstFragment >= 0 && firstFragment < queryAt)) {
    return;
  }
  const fragmentAt = original.indexOf("#", queryAt + 1);
  const end = fragmentAt < 0 ? original.length : fragmentAt;
  const query = original.slice(queryAt + 1, end);
  const parameters = [];
  for (let start = 0; start < query.length;) {
    let next = query.indexOf("&", start);
    if (next < 0) {
      next = query.length;
    }
    const pair = query.slice(start, next);
    const separator = pair.indexOf("=");
    parameters.push({ key: separator < 0 ? pair : pair.slice(0, separator),
                      value: separator < 0 ? "" : pair.slice(separator + 1) });
    if (parameters.length > MAX_QUERY_PARAMETERS) {
      return;
    }
    start = next + 1;
  }
  const names = new Set(parameters.map(pair => pair.key));
  const removed = new Set();
  const removedEntries = new Set();
  const regexBudget = { regex: MAX_QUERY_REGEX_OPERATIONS };
  const { ctypes } = state;
  const url = ctypes.char.array()(spec);
  const source = sourceHost && sourceHost.length <= MAX_HOST_BYTES ? ctypes.char.array()(sourceHost) : null;
  const decision = ctypes.int32_t();
  const line = ctypes.uint32_t();
  for (const group of state.queryRules) {
    const negated = group.key.startsWith("~");
    const literal = negated ? group.key.slice(1) : group.key;
    if (!group.match && literal && (negated ? names.size === 1 && names.has(literal) : !names.has(literal))) {
      continue;
    }
    const result = state.matchWithSite(group.handle, ...request, url, url.length - 1, party,
                                      source, source ? source.length - 1 : 0, decision.address(), line.address());
    if (result !== 0) {
      return;
    }
    if (decision.value === BLOCK) {
      if (group.match) {
        for (const [index, pair] of parameters.entries()) {
          let value = pair.value;
          try {
            value = decodeURIComponent(value);
          } catch (error) {
            // Preserve an invalid escape sequence as received.
          }
          const text = pair.key + "=" + value;
          if (/[^\x00-\x7F]/.test(text)) {
            continue;
          }
          const matched = group.match(text, regexBudget);
          if (matched === null) {
            return;
          }
          if (matched !== negated) {
            removedEntries.add(index);
          }
        }
        continue;
      }
      if (literal && !negated) {
        removed.add(literal);
        continue;
      }
      for (const name of names) {
        if (name !== literal || !negated) {
          removed.add(name);
        }
      }
    }
  }
  if (!removed.size && !removedEntries.size) {
    return;
  }
  // Rebuild only after actual removal. uBO omits '=' for empty retained values.
  const retained = parameters.filter((pair, index) => !removed.has(pair.key) && !removedEntries.has(index))
    .map(pair => pair.value ? pair.key + "=" + pair.value : pair.key);
  const transformed = original.slice(0, queryAt) + (retained.length ? "?" + retained.join("&") : "") +
    original.slice(end);
  const target = Services.io.newURI(transformed, null, null);
  if (target.prePath === channel.URI.prePath && target.scheme === channel.URI.scheme) {
    channel.redirectTo(target);
  }
}

function filterURL(uri) {
  try {
    const spec = uri.asciiSpec;
    const fragment = spec.indexOf("#");
    const length = fragment < 0 ? spec.length : fragment;
    return length > 0 && length <= MAX_FILTER_URL_BYTES ? spec.slice(0, length) : null;
  } catch (error) {
    return null;
  }
}

function appendCspPolicies(channel, policies, type, path) {
  if (!policies.length) {
    return;
  }
  const header = "Content-Security-Policy";
  let existing = "";
  try {
    existing = channel.getResponseHeader(header);
  } catch (error) {
    // A response without a Content-Security-Policy header is valid.
  }
  // Cached and network notifications can visit the same response.
  const applied = new Set(existing.split(",").map(value => value.trim()));
  const additions = policies.filter(policy => !applied.has(policy));
  if (additions.length) {
    channel.setResponseHeader(header, additions.join(", "), true);
    if (diagnostics && path.startsWith("/csp-product/")) {
      writeTestLog("csp-append type=" + type + " policies=" + additions.length);
    }
  }
}

const MAX_RESPONSE_HEADER_VALUE = 8192;

function filterResponseHeaders(state, channel, uri, info) {
  // This slice evaluates only explicitly typed XHR/Fetch response conditions.
  if (!state.imported || !state.headerRules.length || channel.status !== Cr.NS_OK) {
    return;
  }
  const host = uri.asciiHost;
  const path = requestPath(uri);
  const spec = filterURL(uri);
  if (!spec || !host || host.length > MAX_HOST_BYTES || path.length > MAX_PATH_BYTES) {
    return;
  }
  if (state.dynamic && dynamicMatch(state, channel, host, RESOURCE_XMLHTTPREQUEST, spec) === "allow") {
    return;
  }
  const { ctypes } = state;
  const scheme = ctypes.char.array()(uri.scheme);
  const destination = ctypes.char.array()(host);
  const requestPathBytes = ctypes.char.array()(path);
  const request = [scheme, scheme.length - 1, destination, destination.length - 1,
                   requestPathBytes, requestPathBytes.length - 1, RESOURCE_XMLHTTPREQUEST];
  const url = ctypes.char.array()(spec);
  const sourceHost = loadingHost(info);
  const source = sourceHost && sourceHost.length <= MAX_HOST_BYTES ? ctypes.char.array()(sourceHost) : null;
  const party = requestParty(host, sourceHost);
  const decision = ctypes.int32_t();
  const line = ctypes.uint32_t();
  const context = [url, url.length - 1, party, source, source ? source.length - 1 : 0,
                   decision.address(), line.address()];
  const ordinary = state.matchWithSite(state.imported, ...request, ...context);
  if (ordinary !== 0 || decision.value === EXCEPTION) {
    return;
  }
  const values = new Map();
  let blocked = false;
  for (const group of state.headerRules) {
    const result = state.matchWithSite(group.handle, ...request, ...context);
    if (result !== 0) {
      return;
    }
    if (decision.value !== BLOCK && decision.value !== EXCEPTION) {
      continue;
    }
    if (!values.has(group.name)) {
      let value = null;
      try {
        // The ordinary getter can combine repeated fields. Match the first raw value.
        channel.getOriginalResponseHeader(group.name, {
          visitHeader(name, originalValue) {
            if (value === null) {
              value = originalValue;
            }
          }
        });
      } catch (error) {
        if (error.result !== Cr.NS_ERROR_NOT_AVAILABLE) {
          return;
        }
      }
      if (value !== null && value.length > MAX_RESPONSE_HEADER_VALUE) {
        return;
      }
      values.set(group.name, value === null ? null : value.toLowerCase());
    }
    const value = values.get(group.name);
    if (value === null || (group.value && !value.includes(group.value))) {
      continue;
    }
    if (decision.value === EXCEPTION) {
      return;
    }
    blocked = true;
  }
  if (blocked) {
    blockRequest(state, channel);
  }
}

function blockLargeMediaResponse(state, channel) {
  if (!dynamicTools.blocksLargeMedia(state.dynamic, topDocumentHost(channel, true))) {
    return;
  }
  const threshold = dynamicTools.largeMediaThresholdKiB();
  if (threshold === 0) {
    blockRequest(state, channel);
    return;
  }
  const length = channel.contentLength;
  if (Number.isSafeInteger(length) && length >= threshold * 1024) {
    blockRequest(state, channel);
  }
}

const responseObserver = {
  observe(subject, topic) {
    installHtmlProof(subject, topic);
    const state = engine;
    const scriptingSwitch = state && state.dynamic && state.dynamic.scriptingSwitches.size;
    const headerRules = state && state.imported && state.headerRules.length;
    const inlinePolicies = state && state.imported && state.inlinePolicyTypes;
    const remoteFontSwitch = state && state.dynamic && state.dynamic.remoteFontSwitches.size;
    const largeMediaSwitch = state && state.dynamic && state.dynamic.largeMediaSwitches.size;
    if (!state || ((!state.imported || !state.csp.length) && !inlinePolicies &&
                   !scriptingSwitch && !remoteFontSwitch && !headerRules && !largeMediaSwitch)) {
      return;
    }
    try {
      const channel = subject.QueryInterface(Ci.nsIHttpChannel);
      const uri = channel.URI;
      if (uri.scheme !== "http" && uri.scheme !== "https") {
        return;
      }
      const info = channel.loadInfo;
      const type = info && info.externalContentPolicyType;
      if (largeMediaSwitch && topic === "http-on-examine-response" &&
          (type === Ci.nsIContentPolicy.TYPE_IMAGE || type === Ci.nsIContentPolicy.TYPE_MEDIA)) {
        blockLargeMediaResponse(state, channel);
        return;
      }
      if (type === Ci.nsIContentPolicy.TYPE_XMLHTTPREQUEST || type === Ci.nsIContentPolicy.TYPE_FETCH) {
        filterResponseHeaders(state, channel, uri, info);
        return;
      }
      if (type !== Ci.nsIContentPolicy.TYPE_DOCUMENT && type !== Ci.nsIContentPolicy.TYPE_SUBDOCUMENT) {
        return;
      }
      const host = uri.asciiHost;
      const topHost = type === Ci.nsIContentPolicy.TYPE_DOCUMENT ? host : topDocumentHost(channel, true);
      const scriptingDisabled = scriptingSwitch && dynamicTools.disablesScripting(state.dynamic, topHost);
      const fontsDisabled = remoteFontSwitch && dynamicTools.blocksRemoteFonts(state.dynamic, topHost);
      const policies = scriptingDisabled ? [NO_SCRIPTING_CSP] : [];
      if (fontsDisabled) {
        policies.push(NO_INLINE_FONT_CSP);
      }
      const path = requestPath(uri);
      const spec = filterURL(uri);
      if (!state.imported || (!state.csp.length && !inlinePolicies) || !spec || !host ||
          host.length > MAX_HOST_BYTES || path.length > MAX_PATH_BYTES) {
        appendCspPolicies(channel, policies, type, path);
        return;
      }
      const sourceHost = type === Ci.nsIContentPolicy.TYPE_DOCUMENT ? host : loadingHost(info);
      const { ctypes } = state;
      const scheme = ctypes.char.array()(uri.scheme);
      const destination = ctypes.char.array()(host);
      const requestPathBytes = ctypes.char.array()(path);
      const url = ctypes.char.array()(spec);
      const source = sourceHost && sourceHost.length <= MAX_HOST_BYTES ? ctypes.char.array()(sourceHost) : null;
      const resource = type === Ci.nsIContentPolicy.TYPE_DOCUMENT ? RESOURCE_DOCUMENT : RESOURCE_SUBDOCUMENT;
      const decision = ctypes.int32_t();
      const line = ctypes.uint32_t();
      const matchInline = (kind, initiator, sourceHost) =>
        state.matchWithSite(state.imported, scheme, scheme.length - 1, destination, destination.length - 1,
          requestPathBytes, requestPathBytes.length - 1, kind, url, url.length - 1,
          requestParty(host, sourceHost), initiator, initiator ? initiator.length - 1 : 0,
          decision.address(), line.address()) === 0 && decision.value === BLOCK;

      // Inline scripts use the protected document. Inline fonts keep the normal frame initiator.
      if ((inlinePolicies & INLINE_SCRIPT_POLICY) && !scriptingDisabled &&
          matchInline(RESOURCE_INLINE_SCRIPT, destination, host)) {
        policies.push(NO_INLINE_SCRIPT_CSP);
      }
      if ((inlinePolicies & INLINE_FONT_POLICY) && !fontsDisabled &&
          matchInline(RESOURCE_INLINE_FONT, source, sourceHost)) {
        policies.push(NO_INLINE_FONT_CSP);
      }
      const builtinPolicyCount = policies.length;
      for (const group of state.csp) {
        const result = state.matchWithSite(group.handle, scheme, scheme.length - 1,
          destination, destination.length - 1, requestPathBytes, requestPathBytes.length - 1,
          resource, url, url.length - 1, requestParty(host, sourceHost), source, source ? source.length - 1 : 0,
          decision.address(), line.address());
        if (diagnostics && path.startsWith("/csp-product/")) {
          writeTestLog("csp-match type=" + type + " status=" + result + " decision=" + decision.value +
                       " line=" + line.value);
        }
        if (result !== 0) {
          // A modifier matcher error cannot undo independently applied built-in policies.
          policies.length = builtinPolicyCount;
          break;
        }
        if (decision.value === BLOCK && group.policy) {
          policies.push(group.policy);
        }
      }
      appendCspPolicies(channel, policies, type, path);
    } catch (error) {
      writeTestLog("CSP response error " + (error.name || "Error") + " " + (error.result || 0));
    }
  }
};

const observer = {
  observe(subject) {
    const state = engine;
    const imported = state && state.hasImportedNetworkRules ? state.imported : null;
    const policy = state && state.dynamic;
    const dynamic = policy && (policy.hosts.size || policy.urls.size);
    const popupSwitch = policy && policy.popupSwitches.size;
    const remoteFontSwitch = policy && policy.remoteFontSwitches.size;
    const scriptingSwitch = policy && policy.scriptingSwitches.size;
    const cspReportSwitch = policy && policy.cspReportSwitches.size;
    if (!state || (!state.handle && !imported && !dynamic && !popupSwitch &&
                   !remoteFontSwitch && !scriptingSwitch && !cspReportSwitch)) {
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
      if (type === Ci.nsIContentPolicy.TYPE_SCRIPT && scriptingSwitch &&
          dynamicTools.disablesScripting(policy, topDocumentHost(channel, true))) {
        blockRequest(state, channel);
        return;
      }
      if (type === Ci.nsIContentPolicy.TYPE_FONT && remoteFontSwitch &&
          dynamicTools.blocksRemoteFonts(policy, topDocumentHost(channel))) {
        blockRequest(state, channel);
        return;
      }
      if (type === Ci.nsIContentPolicy.TYPE_CSP_REPORT && cspReportSwitch &&
          dynamicTools.blocksCspReports(policy, uri.asciiHost)) {
        blockRequest(state, channel);
        return;
      }
      const contextual = imported || dynamic;
      const popup = (imported || popupSwitch || dynamic) && type === Ci.nsIContentPolicy.TYPE_DOCUMENT
        ? initialPopup(channel, info) : null;
      let resource;
      let navigation;
      let requestURL;
      let filterScheme = scheme;
      if (popup) {
        const site = popupSwitch || dynamic ? topPageHost(popup.opener) : "";
        const switched = popupSwitch && dynamicTools.blocksPopups(policy, site);
        let popupAction;
        if (!switched && dynamic && site) {
          const host = uri.asciiHost;
          const party = requestParty(host, site);
          const thirdParty = party === PARTY_UNKNOWN ? null : party === PARTY_THIRD;
          requestURL = policy.urls.size ? filterURL(uri) : undefined;
          popupAction = dynamicTools.matchPopup(policy, site, host, thirdParty, requestURL);
        }
        if (switched || popupAction === "block") {
          if (blockRequest(state, channel)) {
            closeBlockedPopup(popup);
          }
          return;
        }
        if (popupAction === "allow" || !imported) {
          return;
        }
        resource = RESOURCE_POPUP;
      } else if (type === Ci.nsIContentPolicy.TYPE_DOCUMENT && imported) {
        requestURL = filterURL(uri);
        navigation = documentTools.begin(topWindows(channel), requestURL, uri.spec, channel.requestMethod);
        if (!navigation || (policy && dynamicTools.bypassesStrictBlocking(policy, uri.asciiHost))) {
          return;
        }
        resource = RESOURCE_DOCUMENT;
      } else if (type === Ci.nsIContentPolicy.TYPE_SCRIPT) {
        resource = RESOURCE_SCRIPT;
      } else if (type === Ci.nsIContentPolicy.TYPE_IMAGE) {
        resource = RESOURCE_IMAGE;
      } else if (type === Ci.nsIContentPolicy.TYPE_SUBDOCUMENT && contextual) {
        resource = RESOURCE_SUBDOCUMENT;
      } else if (type === Ci.nsIContentPolicy.TYPE_STYLESHEET && contextual) {
        resource = RESOURCE_STYLESHEET;
      } else if ((type === Ci.nsIContentPolicy.TYPE_XMLHTTPREQUEST ||
                  type === Ci.nsIContentPolicy.TYPE_FETCH) && contextual) {
        resource = RESOURCE_XMLHTTPREQUEST;
      } else if (type === Ci.nsIContentPolicy.TYPE_MEDIA && contextual) {
        resource = RESOURCE_MEDIA;
      } else if (type === Ci.nsIContentPolicy.TYPE_FONT && contextual) {
        resource = RESOURCE_FONT;
      } else if (imported && (type === Ci.nsIContentPolicy.TYPE_OBJECT ||
                             type === Ci.nsIContentPolicy.TYPE_OBJECT_SUBREQUEST)) {
        resource = RESOURCE_OBJECT;
      } else if (imported && (type === Ci.nsIContentPolicy.TYPE_PING ||
                             type === Ci.nsIContentPolicy.TYPE_BEACON)) {
        resource = RESOURCE_PING;
      } else if (imported && type === Ci.nsIContentPolicy.TYPE_OTHER && loadingHost(info)) {
        resource = RESOURCE_OTHER;
      } else if (contextual && type === Ci.nsIContentPolicy.TYPE_WEBSOCKET) {
        // The channel exposes the HTTP upgrade URL. Filter the logical WebSocket URL.
        resource = RESOURCE_WEBSOCKET;
        filterScheme = scheme === "https" ? "wss" : "ws";
        const spec = filterURL(uri);
        requestURL = spec === null ? null : filterScheme + spec.slice(scheme.length);
      } else {
        return;
      }

      const host = uri.asciiHost;
      const path = requestPath(uri);
      if (host.length > MAX_HOST_BYTES || path.length > MAX_PATH_BYTES) {
        return;
      }
      let dynamicBlocked = false;
      let dynamicAllowed = false;
      if (dynamic && !popup && !navigation) {
        if (requestURL === undefined && policy.urls.size) {
          requestURL = filterURL(uri);
        }
        const action = dynamicMatch(state, channel, host, resource, requestURL);
        if (action === "block") {
          if (!state.redirects.length || (resource !== RESOURCE_SCRIPT && resource !== RESOURCE_MEDIA)) {
            blockRequest(state, channel);
            return;
          }
          dynamicBlocked = true;
        }
        if (action === "allow") {
          if (!state.queryRules.length || resource !== RESOURCE_XMLHTTPREQUEST) {
            return;
          }
          dynamicAllowed = true;
        }
      }
      const manualResource = resource === RESOURCE_SCRIPT || resource === RESOURCE_IMAGE;
      if ((!state.handle || !manualResource) && !imported) {
        if (dynamicBlocked) {
          blockRequest(state, channel);
        }
        return;
      }
      const ctypes = state.ctypes;
      const schemeBytes = ctypes.char.array()(filterScheme);
      const hostBytes = ctypes.char.array()(host);
      const pathBytes = ctypes.char.array()(path);
      const decision = ctypes.int32_t();
      const line = ctypes.uint32_t();
      const request = [schemeBytes, schemeBytes.length - 1, hostBytes, hostBytes.length - 1,
                       pathBytes, pathBytes.length - 1, resource];
      const outputs = [decision.address(), line.address()];

      let result = !dynamicAllowed && state.handle && manualResource
        ? state.match(state.handle, ...request, ...outputs)
        : 0;
      if (dynamicAllowed) {
        decision.value = EXCEPTION;
      }
      if (result === 0 && decision.value !== EXCEPTION && imported) {
        const manualDecision = decision.value;
        const manualLine = line.value;
        const spec = requestURL === undefined ? filterURL(uri) : requestURL;
        const url = spec === null ? null : ctypes.char.array()(spec);
        const sourceHost = navigation ? host : (popup ? popup.sourceHost : loadingHost(info));
        const source = sourceHost && sourceHost.length <= MAX_HOST_BYTES
          ? ctypes.char.array()(sourceHost) : null;
        const party = navigation ? PARTY_FIRST : requestParty(host, sourceHost);
        result = state.matchWithSite(imported, ...request, url, url ? url.length - 1 : 0, party,
                                     source, source ? source.length - 1 : 0, ...outputs);
        if (result === 0 && manualDecision === BLOCK && decision.value !== EXCEPTION) {
          decision.value = manualDecision;
          line.value = manualLine;
        }
      }
      const documentDiagnostics = navigation && diagnostics && DIAGNOSTIC_HOSTS.has(host) &&
        (path === "/document34-target" || path.startsWith("/document34-target?"));
      let redirected = false;
      if (result === 0 && (dynamicBlocked || decision.value !== EXCEPTION)) {
        const spec = requestURL === undefined ? filterURL(uri) : requestURL;
        const sourceHost = loadingHost(info);
        const replacement = replacementMatch(state, request, spec, sourceHost, requestParty(host, sourceHost));
        if (replacement) {
          decision.value = BLOCK;
          line.value = replacement.line;
          if (replacement.uri && channel.status === Cr.NS_OK) {
            try {
              channel.redirectTo(Services.io.newURI(replacement.uri, null, null));
              ++state.blockedRequests;
              redirected = true;
            } catch (error) {
              // A failed replacement retains the blocking decision.
              writeTestLog("replacement redirect failed");
            }
          }
        }
      }
      if (!redirected && (dynamicBlocked || (result === 0 && decision.value === BLOCK)) &&
          blockRequest(state, channel)) {
        if (popup) {
          closeBlockedPopup(popup);
        } else if (navigation) {
          documentTools.show(navigation, line.value, documentDiagnostics ? writeTestLog : null);
        }
      }

      if (!redirected && !dynamicBlocked && result === 0 && decision.value !== BLOCK) {
        const spec = requestURL === undefined ? filterURL(uri) : requestURL;
        const sourceHost = loadingHost(info);
        pruneQuery(state, channel, request, spec, sourceHost, requestParty(host, sourceHost));
      }

      if (diagnostics && DIAGNOSTIC_HOSTS.has(host) &&
          (resource <= RESOURCE_SUBDOCUMENT || popup || documentDiagnostics || path.startsWith("/resource-type/") ||
           path.startsWith("/font-resource/") || path.startsWith("/object-resource/") ||
           path.startsWith("/ping-resource/") || path.startsWith("/websocket-resource/") ||
           path.startsWith("/other-resource/"))) {
        writeTestLog("match type=" + type + " status=" + result +
                     " decision=" + decision.value + " line=" + line.value);
      }
    } catch (error) {
      writeTestLog("channel error " + error);
    }
  }
};

function startup(data) {
  if (statusRegistered) {
    return;
  }

  const registered = [];
  try {
    for (const topic of STATUS_TOPICS) {
      Services.obs.addObserver(statusProvider, topic, false);
      registered.push(topic);
    }
  } catch (error) {
    for (const topic of registered) {
      Services.obs.removeObserver(statusProvider, topic);
    }
    throw error;
  }
  statusRegistered = true;
  diagnostics = Services.prefs.getBoolPref("extensions.dromyuq.testDiagnostics", false);
  let state;
  const responseTopics = [];
  let requestRegistered = false;
  try {
    cosmeticTools = Cu.import(COSMETIC_MODULE, {}).CosmeticFilters;
    scriptletTools = Cu.import(SCRIPTLET_MODULE, {}).ScriptletFilters;
    listTools = Cu.import(IMPORT_MODULE, {}).FilterImport;
    dynamicTools = Cu.import(DYNAMIC_MODULE, {}).DynamicRules;
    documentTools = Cu.import(DOCUMENT_MODULE, {}).DocumentBlocking;
    popupPolicy = Cu.import(POPUP_POLICY_MODULE, {}).PopupPolicy;
    state = openNative(data);
    documentTools.start();
    popupPolicy.start(shouldRejectNonHttpPopup);
    scriptletTools.start();
    Services.obs.addObserver(observer, REQUEST, false);
    requestRegistered = true;
    for (const topic of RESPONSES) {
      Services.obs.addObserver(responseObserver, topic, false);
      responseTopics.push(topic);
    }
  } catch (error) {
    for (const topic of responseTopics) {
      Services.obs.removeObserver(responseObserver, topic);
    }
    if (requestRegistered) {
      Services.obs.removeObserver(observer, REQUEST);
    }
    if (documentTools) {
      documentTools.stop();
    }
    if (popupPolicy) {
      popupPolicy.stop();
    }
    if (scriptletTools) {
      scriptletTools.stop();
    }
    if (state) {
      closeNative(state);
    }
    const knownError = error instanceof StartupError;
    const message = knownError ? error.message : "Could not start the native engine.";
    publishStatus("Not loaded", message);
    reportInactive(message);
    return;
  }

  engine = state;
  loadStoredImport(state, "startup");
  replaceRules(true);
}

function closeNative(state) {
  const imported = state.imported;
  state.imported = null;
  try {
    if (scriptletTools) {
      scriptletTools.replace(null);
    }
    listTools.releaseCsp(state, state.csp);
    listTools.releaseCsp(state, state.redirects);
    listTools.releaseCsp(state, state.queryRules);
    listTools.releaseCsp(state, state.headerRules);
    state.csp = [];
    state.redirects = [];
    state.queryRules = [];
    state.headerRules = [];
    try {
      if (imported && cosmeticTools) {
        replaceCosmetics(null);
      }
      if (state.handle) {
        state.release(state.handle);
      }
    } finally {
      if (imported) {
        state.release(imported);
      }
    }
  } finally {
    state.handle = null;
    state.addTextRegex = null;
    state.matchTextRegex = null;
    state.dynamic = null;
    state.create = null;
    state.importFilters = null;
    state.preparseFilters = null;
    state.matchWithSite = null;
    state.matchPopupURL = null;
    state.getCosmeticExceptions = null;
    state.getInlinePolicyTypes = null;
    state.cosmeticExceptionTypes = 0;
    state.inlinePolicyTypes = 0;
    state.match = null;
    state.release = null;
    state.library.close();
  }
}

function shutdown() {
  if (htmlProofListener) {
    try { htmlProofListener.decline(); } catch (_) { }
  }
  if (!statusRegistered) {
    return;
  }

  for (const topic of STATUS_TOPICS) {
    Services.obs.removeObserver(statusProvider, topic);
  }
  statusRegistered = false;

  // Clear the active reference before detaching the request observer and
  // releasing the native objects. Status listeners never see that handle.
  const state = engine;
  engine = null;
  try {
    if (state) {
      try {
        Services.obs.removeObserver(observer, REQUEST);
        for (const topic of RESPONSES) {
          Services.obs.removeObserver(responseObserver, topic);
        }
      } finally {
        closeNative(state);
      }
      writeTestLog("shutdown");
    }
  } finally {
    effectiveTLD = null;
    if (documentTools) {
      documentTools.stop();
      documentTools = null;
      Cu.unload(DOCUMENT_MODULE);
    }
    if (popupPolicy) {
      popupPolicy.stop();
      popupPolicy = null;
      Cu.unload(POPUP_POLICY_MODULE);
    }
    if (dynamicTools) {
      dynamicTools = null;
      Cu.unload(DYNAMIC_MODULE);
    }
    if (listTools) {
      listTools = null;
      Cu.unload(IMPORT_MODULE);
    }
    if (popupPolicy) {
      popupPolicy.stop();
    }
    if (scriptletTools) {
      try {
        scriptletTools.stop();
      } finally {
        scriptletTools = null;
        Cu.unload(SCRIPTLET_MODULE);
        Cu.unload(NODE_TEXT_SCRIPTLET_MODULE);
        Cu.unload(ATTRIBUTE_SCRIPTLET_MODULE);
      }
    }
    try {
      if (cosmeticTools) {
        try {
          cosmeticTools.stop();
        } finally {
          cosmeticTools = null;
          Cu.unload(COSMETIC_MODULE);
          Cu.unload(PROCEDURAL_TEXT_MODULE);
          Cu.unload(PROCEDURAL_XPATH_MODULE);
        }
      }
    } finally {
      publishStatus("Not loaded", "DromYuq is disabled.");
    }
  }
}

function install() {}
function uninstall() {}
