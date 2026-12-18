// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["DynamicRules"];

const { classes: Cc, interfaces: Ci, utils: Cu } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
Cu.importGlobalProperties(["TextDecoder"]);

const FILE_NAME = "dromyuq-dynamic-rules.txt";
const MAX_FILE_BYTES = 64 * 1024;
const TYPES = new Set(["*", "image", "1p-script", "3p", "3p-script", "3p-frame"]);
const URL_TYPES = new Set([
  "*", "script", "image", "sub_frame", "stylesheet", "xmlhttprequest", "media", "font", "websocket", "popup"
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

function readText(file) {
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
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes));
    } catch (error) {
      throw new DynamicRuleError("Dynamic rules file is not valid UTF-8.");
    }
  } finally {
    input.close();
  }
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
  const file = rulesFile();
  if (!file.exists()) {
    return { index: null, status: "No rules file" };
  }
  const index = compile(readText(file));
  return { index, status: index ? "Loaded" : "Empty file" };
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

function matchURL(index, sources, reqURL, type) {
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
          return type === "popup" && ruleType === "*" && action === "block" ? null : action;
        }
      }
    }
  }
  return null;
}

function matchHostname(index, sources, target, type, thirdParty) {
  function fromSources(destination, ruleType) {
    for (const candidate of sources) {
      const action = index.get(candidate + " " + destination + " " + ruleType);
      if (action) {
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
  if (type === "image") {
    ruleTypes.push("image");
  }
  for (const ruleType of ruleTypes) {
    const action = fromSources("*", ruleType);
    if (action) {
      return action;
    }
  }
  return fromSources("*", "*");
}

function match(index, sourceHost, targetHost, type, thirdParty, reqURL) {
  const source = hostname(sourceHost);
  const target = hostname(targetHost);
  if (!source || !target || source === "*" || target === "*") {
    return null;
  }
  const sources = [...hostsFromMostSpecific(source), "*"];
  return matchURL(index.urls, sources, reqURL, type) ||
    matchHostname(index.hosts, sources, target, type, thirdParty);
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
  DynamicRuleError, blocksCspReports, blocksLargeMedia, blocksPopups, blocksRemoteFonts, bypassesStrictBlocking,
  disablesCosmetics, disablesScripting, largeMediaThresholdKiB, load, match, matchPopup, rulesFile
});
