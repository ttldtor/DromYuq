// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["DynamicRules"];

const { classes: Cc, interfaces: Ci, utils: Cu } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
Cu.importGlobalProperties(["TextDecoder", "TextEncoder"]);

const FILE_NAME = "dromyuq-dynamic-rules.txt";
const MAX_FILE_BYTES = 64 * 1024;
const MAX_COMMAND_LENGTH = MAX_FILE_BYTES * 6 + 1024;
const WRITE_TRUNCATE_CREATE = 0x02 | 0x08 | 0x20;
const TYPES = new Set(["*", "image", "inline-script", "1p-script", "3p", "3p-script", "3p-frame"]);
const URL_TYPES = new Set([
  "*", "script", "inline-script", "image", "sub_frame", "stylesheet", "xmlhttprequest", "media", "font",
  "csp", "websocket", "popup", "object", "ping", "other"
]);
const ACTIONS = new Set(["block", "allow", "noop"]);
const COSMETIC_SWITCH = "no-cosmetic-filtering:";
const POPUP_SWITCH = "no-popups:";
const STRICT_SWITCH = "no-strict-blocking:";
const REMOTE_FONT_SWITCH = "no-remote-fonts:";
const SCRIPTING_SWITCH = "no-scripting:";
const CSP_REPORT_SWITCH = "no-csp-reports:";
const LARGE_MEDIA_SWITCH = "no-large-media:";
const LARGE_MEDIA_PREF = "extensions.dromyuq.largeMediaThresholdKiB";
const DEFAULT_LARGE_MEDIA_THRESHOLD_KIB = 50;
const SWITCH_STATES = new Map([["on", true], ["true", true], ["off", false], ["false", false]]);

class DynamicRuleError extends Error {}

function rulesFile() {
  const file = Services.dirsvc.get("ProfD", Ci.nsIFile);
  file.append(FILE_NAME);
  return file;
}

function readBytes(file) {
  if (!file.exists()) return { exists: false, bytes: new Uint8Array(0) };
  if (!file.isFile()) {
    throw new DynamicRuleError("Dynamic rules path must be a regular file.");
  }
  const input = Cc["@mozilla.org/network/file-input-stream;1"]
    .createInstance(Ci.nsIFileInputStream);
  input.init(file, 1, 0, 0);
  try {
    const stream = Cc["@mozilla.org/binaryinputstream;1"].createInstance(Ci.nsIBinaryInputStream);
    stream.setInputStream(input);
    const length = stream.available();
    if (length > MAX_FILE_BYTES) {
      throw new DynamicRuleError("Dynamic rules file exceeds 64 KiB.");
    }
    const bytes = stream.readByteArray(length);
    if (stream.available() !== 0 || bytes.length !== length) {
      throw new DynamicRuleError("Dynamic rules file changed while being read.");
    }
    return { exists: true, bytes: new Uint8Array(bytes) };
  } finally {
    input.close();
  }
}

function readSaved() {
  const saved = readBytes(rulesFile());
  try {
    // Keep an initial BOM in the editable snapshot; compilation alone ignores it.
    saved.text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(saved.bytes);
  } catch (_) {
    throw new DynamicRuleError("Dynamic rules file is not valid UTF-8.");
  }
  return saved;
}

function encodeText(text) {
  if (typeof text !== "string") throw new DynamicRuleError("Dynamic rules text must be a string.");
  if (text.length > MAX_FILE_BYTES) throw new DynamicRuleError("Dynamic rules file exceeds 64 KiB.");
  for (let index = 0; index < text.length; index++) {
    const unit = text.charCodeAt(index);
    if (unit >= 0xD800 && unit <= 0xDBFF) {
      const next = text.charCodeAt(++index);
      if (next >= 0xDC00 && next <= 0xDFFF) continue;
      throw new DynamicRuleError("Dynamic rules text contains an unpaired surrogate.");
    }
    if (unit >= 0xDC00 && unit <= 0xDFFF) {
      throw new DynamicRuleError("Dynamic rules text contains an unpaired surrogate.");
    }
  }
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > MAX_FILE_BYTES) throw new DynamicRuleError("Dynamic rules file exceeds 64 KiB.");
  return bytes;
}

function newRevision() {
  return Cc["@mozilla.org/uuid-generator;1"].getService(Ci.nsIUUIDGenerator).generateUUID().toString();
}

function createEditor() {
  return { revision: newRevision(), workingText: "", saved: null, applied: false };
}

function isDirty(editor) {
  return editor.saved ? editor.workingText !== editor.saved.text : editor.applied;
}

function snapshot(editor) {
  return {
    revision: editor.revision, workingText: editor.workingText,
    savedText: editor.saved ? editor.saved.text : "", dirty: isDirty(editor),
    savedExists: editor.saved ? editor.saved.exists : null, canSave: Boolean(editor.saved), maxBytes: MAX_FILE_BYTES
  };
}

function describe(editor, index) {
  if (isDirty(editor)) return index ? "Temporary rules" : "Temporary empty rules";
  return editor.saved && editor.saved.exists ? (index ? "Loaded" : "Empty file") : "No rules file";
}

function sameSaved(first, second) {
  return first.exists === second.exists && first.bytes.length === second.bytes.length &&
    first.bytes.every((byte, index) => byte === second.bytes[index]);
}

function saveText(saved, bytes) {
  // This is a byte comparison followed by the platform's atomic replacement, not a filesystem CAS.
  // An external writer can still race the final check and native rename.
  if (!sameSaved(saved, readBytes(rulesFile()))) {
    throw new DynamicRuleError("Saved dynamic rules changed externally. Revert before saving.");
  }
  const stream = Cc["@mozilla.org/network/safe-file-output-stream;1"].createInstance(Ci.nsIFileOutputStream);
  stream.init(rulesFile(), WRITE_TRUNCATE_CREATE, 0o600, 0);
  try {
    const binary = Cc["@mozilla.org/binaryoutputstream;1"].createInstance(Ci.nsIBinaryOutputStream);
    binary.setOutputStream(stream);
    binary.writeByteArray(bytes, bytes.length);
    stream.QueryInterface(Ci.nsISafeOutputStream).finish();
  } catch (error) {
    stream.close();
    throw error;
  }
}

// bootstrap's privileged observer passes get or revision-checked apply/text, save, and revert commands.
// Return an unpublished editor/index candidate; only save writes, and failures leave the caller's state intact.
function edit(editor, index, request) {
  if (!request || typeof request !== "object" || Array.isArray(request)) {
    throw new DynamicRuleError("Invalid dynamic rules command.");
  }
  if (request.action === "get") return { editor, index, status: describe(editor, index) };
  if (!["apply", "save", "revert"].includes(request.action)) {
    throw new DynamicRuleError("Unknown dynamic rules command.");
  }
  if (request.revision !== editor.revision) {
    throw new DynamicRuleError("The dynamic rules editor is stale. Open the latest snapshot.");
  }
  let candidate;
  if (request.action === "apply") {
    encodeText(request.text);
    index = compile(request.text.replace(/^\uFEFF/, ""));
    candidate = { ...editor, revision: newRevision(), workingText: request.text, applied: true };
  } else if (request.action === "revert") {
    return load();
  } else {
    if (!editor.saved) throw new DynamicRuleError("No valid saved baseline. Revert after fixing the rules file.");
    const bytes = encodeText(editor.workingText);
    candidate = { ...editor, revision: newRevision(), applied: false,
      saved: { exists: true, bytes, text: editor.workingText } };
    saveText(editor.saved, bytes);
  }
  return { editor: candidate, index, status: describe(candidate, index) };
}

function hostname(text) {
  if (text === "*") {
    return text;
  }
  const host = text.toLowerCase().replace(/\.$/, "");
  if (host === "behind-the-scene" || host.length >= 254) {
    return "";
  }
  if (/^[0-9.]+$/.test(host)) {
    const octets = host.split(".");
    return octets.length === 4 && octets.every(octet =>
      /^(0|[1-9][0-9]{0,2})$/.test(octet) && Number(octet) <= 255) ? host : "";
  }
  return host.split(".").every(label =>
    /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ? host : "";
}

function compile(text) {
  const hosts = new Map();
  const urls = new Map();
  const cosmeticSwitches = new Map();
  const popupSwitches = new Map();
  const strictSwitches = new Map();
  const remoteFontSwitches = new Map();
  const scriptingSwitches = new Map();
  const cspReportSwitches = new Map();
  const largeMediaSwitches = new Map();
  const siteSwitches = new Map([
    [COSMETIC_SWITCH, cosmeticSwitches],
    [POPUP_SWITCH, popupSwitches],
    [STRICT_SWITCH, strictSwitches],
    [REMOTE_FONT_SWITCH, remoteFontSwitches],
    [SCRIPTING_SWITCH, scriptingSwitches],
    [CSP_REPORT_SWITCH, cspReportSwitches],
    [LARGE_MEDIA_SWITCH, largeMediaSwitches]
  ]);
  const lines = text.split(/\r?\n/);
  for (let indexInFile = 0; indexInFile < lines.length; ++indexInFile) {
    const line = lines[indexInFile].replace(/^[ \t]+|[ \t]+$/g, "");
    if (!line || line.startsWith("!")) {
      continue;
    }
    const fields = line.split(/[ \t]+/);
    const [sourceText, targetText, type, action] = fields;
    const switches = fields.length === 3 && siteSwitches.get(sourceText);
    if (switches) {
      const host = hostname(targetText);
      if (host && SWITCH_STATES.has(type)) {
        switches.set(host, SWITCH_STATES.get(type));
        continue;
      }
    }
    const source = hostname(sourceText || "");
    if (fields.length === 4 && source && ACTIONS.has(action)) {
      if (URL_TYPES.has(type) && isURLPrefix(targetText)) {
        const key = source + " " + type;
        if (!urls.has(key)) {
          urls.set(key, new Map());
        }
        urls.get(key).set(targetText, action);
        continue;
      }
      const target = hostname(targetText);
      if (target && TYPES.has(type) && (target === "*" || type === "*")) {
        hosts.set(source + " " + target + " " + type, action);
        continue;
      }
    }
    throw new DynamicRuleError("Invalid dynamic rule at line " + (indexInFile + 1) + ".");
  }
  for (const [key, prefixes] of urls) {
    urls.set(key, Array.from(prefixes).sort((first, second) => second[0].length - first[0].length));
  }
  return hosts.size || urls.size || cosmeticSwitches.size || popupSwitches.size ||
    strictSwitches.size || remoteFontSwitches.size || scriptingSwitches.size || cspReportSwitches.size ||
    largeMediaSwitches.size ? { hosts, urls, cosmeticSwitches, popupSwitches, strictSwitches, remoteFontSwitches,
                               scriptingSwitches, cspReportSwitches, largeMediaSwitches } : null;
}

function isURLPrefix(text) {
  if (!/^(?:https?|wss?):\/\/[\x21-\x7e]+$/.test(text) || text.includes("#")) {
    return false;
  }
  try {
    return Boolean(Services.io.newURI(text, null, null).asciiHost);
  } catch (error) {
    return false;
  }
}

function load() {
  const saved = readSaved();
  const index = compile(saved.text.replace(/^\uFEFF/, ""));
  const editor = { revision: newRevision(), workingText: saved.text, saved, applied: false };
  return { index, editor, status: describe(editor, index) };
}

function hostsFromMostSpecific(host) {
  const hosts = [host];
  if (!/^[0-9.]+$/.test(host)) {
    for (let dot = host.indexOf("."); dot !== -1; dot = host.indexOf(".", dot + 1)) {
      hosts.push(host.slice(dot + 1));
    }
  }
  return hosts;
}

function matchURL(index, sources, reqURL, type, onRule) {
  if (!reqURL) {
    return null;
  }
  for (const source of sources) {
    for (const ruleType of [type, "*"]) {
      const prefixes = index.get(source + " " + ruleType);
      if (!prefixes) {
        continue;
      }
      for (const [prefix, action] of prefixes) {
        if (reqURL.startsWith(prefix)) {
          // A generic URL block does not select the popup behavior.
          if (type === "popup" && ruleType === "*" && action === "block") return null;
          if (onRule) onRule(`${source} ${prefix} ${ruleType} ${action}`);
          return action;
        }
      }
    }
  }
  return null;
}

function matchHostname(index, sources, target, type, thirdParty, onRule) {
  function fromSources(destination, ruleType) {
    for (const candidate of sources) {
      const action = index.get(candidate + " " + destination + " " + ruleType);
      if (action) {
        if (onRule) onRule(`${candidate} ${destination} ${ruleType} ${action}`);
        return action;
      }
    }
    return null;
  }

  for (const destination of hostsFromMostSpecific(target)) {
    const action = fromSources(destination, "*");
    if (action) {
      return action;
    }
  }

  const ruleTypes = [];
  if (type === "script" && thirdParty !== null) {
    ruleTypes.push(thirdParty ? "3p-script" : "1p-script");
  } else if (type === "sub_frame" && thirdParty) {
    ruleTypes.push("3p-frame");
  }
  if (thirdParty) {
    ruleTypes.push("3p");
  }
  if (type === "image" || type === "inline-script") {
    ruleTypes.push(type);
  }
  for (const ruleType of ruleTypes) {
    const action = fromSources("*", ruleType);
    if (action) {
      return action;
    }
  }
  return fromSources("*", "*");
}

function match(index, sourceHost, targetHost, type, thirdParty, reqURL, onRule) {
  const source = hostname(sourceHost);
  const target = hostname(targetHost);
  if (!source || !target || source === "*" || target === "*") {
    return null;
  }
  const sources = [...hostsFromMostSpecific(source), "*"];
  return matchURL(index.urls, sources, reqURL, type, onRule) ||
    matchHostname(index.hosts, sources, target, type, thirdParty, onRule);
}

function matchPopup(index, sourceHost, targetHost, thirdParty, reqURL) {
  const source = hostname(sourceHost);
  const target = hostname(targetHost);
  if (!source || !target || source === "*" || target === "*") {
    return null;
  }

  const sources = [...hostsFromMostSpecific(source), "*"];
  const url = matchURL(index.urls, sources, reqURL, "popup");
  if (url === "block" || url === "allow") {
    return url;
  }
  return matchHostname(index.hosts, sources, target, "popup", thirdParty) === "allow" ? "allow" : null;
}

function allowsPopunder(index, sourceHost, targetHost, thirdParty, reqURL) {
  const source = hostname(sourceHost);
  const target = hostname(targetHost);
  if (!source || !target || source === "*" || target === "*") {
    return false;
  }
  const sources = [...hostsFromMostSpecific(source), "*"];
  return matchURL(index.urls, sources, reqURL, "popunder") === "allow" ||
    matchHostname(index.hosts, sources, target, "popunder", thirdParty) === "allow";
}

function bypassesExtensionCsp(index, topHost, documentURL) {
  const top = hostname(topHost || "");
  if (!top || top === "*" || !documentURL) return false;
  const sources = [...hostsFromMostSpecific(top), "*"];
  return matchURL(index.urls, sources, documentURL, "csp") === "allow" ||
    matchHostname(index.hosts, sources, top, "*", false) === "allow";
}

function switchEnabled(switches, sourceHost) {
  if (!switches.size) {
    return false;
  }
  const host = hostname(sourceHost || "");
  if (!host || host === "*") {
    return false;
  }
  for (const candidate of hostsFromMostSpecific(host)) {
    if (switches.has(candidate)) {
      return switches.get(candidate);
    }
  }
  return switches.get("*") === true;
}

function disablesCosmetics(index, sourceHost) {
  return switchEnabled(index.cosmeticSwitches, sourceHost);
}

function blocksPopups(index, sourceHost) {
  return switchEnabled(index.popupSwitches, sourceHost);
}

function bypassesStrictBlocking(index, destinationHost) {
  return switchEnabled(index.strictSwitches, destinationHost);
}

function blocksRemoteFonts(index, topHost) {
  return switchEnabled(index.remoteFontSwitches, topHost);
}

function disablesScripting(index, topHost) {
  return switchEnabled(index.scriptingSwitches, topHost);
}

function blocksCspReports(index, destinationHost) {
  return switchEnabled(index.cspReportSwitches, destinationHost);
}

function blocksLargeMedia(index, topHost) {
  return switchEnabled(index.largeMediaSwitches, topHost);
}

function largeMediaThresholdKiB() {
  try {
    const value = Services.prefs.getIntPref(LARGE_MEDIA_PREF);
    return value >= 0 ? value : DEFAULT_LARGE_MEDIA_THRESHOLD_KIB;
  } catch (error) {
    return DEFAULT_LARGE_MEDIA_THRESHOLD_KIB;
  }
}

var DynamicRules = Object.freeze({
  DynamicRuleError, allowsPopunder, blocksCspReports, blocksLargeMedia, blocksPopups, blocksRemoteFonts,
  bypassesExtensionCsp,
  bypassesStrictBlocking,
  disablesCosmetics, disablesScripting, largeMediaThresholdKiB, load, match, matchPopup, rulesFile,
  createEditor, edit, isDirty, snapshot, maxCommandLength: MAX_COMMAND_LENGTH
});
