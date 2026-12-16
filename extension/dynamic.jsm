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
const ACTIONS = new Set(["block", "allow", "noop"]);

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
  const index = new Map();
  const lines = text.split(/\r?\n/);
  for (let indexInFile = 0; indexInFile < lines.length; ++indexInFile) {
    const line = lines[indexInFile].replace(/^[ \t]+|[ \t]+$/g, "");
    if (!line || line.startsWith("!")) {
      continue;
    }
    const fields = line.split(/[ \t]+/);
    const [sourceText, targetText, type, action] = fields;
    const source = hostname(sourceText || "");
    const target = hostname(targetText || "");
    if (fields.length !== 4 || !source || !target || !TYPES.has(type) ||
        !ACTIONS.has(action) || (target !== "*" && type !== "*")) {
      throw new DynamicRuleError("Invalid dynamic rule at line " + (indexInFile + 1) + ".");
    }
    index.set(source + " " + target + " " + type, action);
  }
  return index;
}

function load() {
  const file = rulesFile();
  if (!file.exists()) {
    return { index: null, status: "No rules file" };
  }
  const index = compile(readText(file));
  return { index: index.size ? index : null, status: index.size ? "Loaded" : "Empty file" };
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

function match(index, sourceHost, targetHost, type, thirdParty) {
  const source = hostname(sourceHost);
  const target = hostname(targetHost);
  if (!source || !target || source === "*" || target === "*") {
    return null;
  }
  const sources = [...hostsFromMostSpecific(source), "*"];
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
  } else if (type === "frame" && thirdParty) {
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

var DynamicRules = Object.freeze({ DynamicRuleError, load, match, rulesFile });
