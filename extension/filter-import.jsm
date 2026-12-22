// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["FilterImport"];

const { classes: Cc, interfaces: Ci, utils: Cu } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
const { CosmeticFilters } = Cu.import("chrome://dromyuq/content/cosmetic.jsm", {});
// Use the same revision as bootstrap and the response listener so entity indexes share one module instance.
const { HTMLFilters } = Cu.import("chrome://dromyuq/content/html-filters.jsm?revision=html-head-and-script", {});
const { ScriptletFilters } = Cu.import("chrome://dromyuq/content/scriptlets.jsm", {});

const MAX_LIST_BYTES = 8 * 1024 * 1024;
const MAX_LIST_LINES = 250000;
const IMPORT_FILE = "dromyuq-imported-filters.txt";
const LF = 10;
const IMPORTED = 1;
const UNSUPPORTED = 2;
const COSMETIC_LIMIT = 6;
const CANCELLED = 7;
const BADFILTER = 8;
const REASONS = [
  "", "", "Unsupported rule syntax or options",
  "Conditional block or preprocessing directive",
  "Invalid UTF-8, NUL or line ending",
  "URL pattern or index size limit exceeded",
  "Cosmetic selector or index size limit exceeded",
  "Cancelled by badfilter"
];
const PREVIEW_COUNT = 4;
const MAX_EXCERPT_BYTES = 96;
const REPORT_CHUNK_BYTES = 16384;
const WRITE_TRUNCATE_CREATE = 0x02 | 0x08 | 0x20;

class ImportError extends Error {}

function storedFile() {
  const file = Services.dirsvc.get("ProfD", Ci.nsIFile);
  file.append(IMPORT_FILE);
  return file;
}

function read(file) {
  if (!file.isFile()) {
    throw new ImportError("Choose a regular text file.");
  }
  const input = Cc["@mozilla.org/network/file-input-stream;1"]
    .createInstance(Ci.nsIFileInputStream);
  input.init(file, 1, 0, 0);

  try {
    const binary = Cc["@mozilla.org/binaryinputstream;1"]
      .createInstance(Ci.nsIBinaryInputStream);
    binary.setInputStream(input);
    const length = binary.available();
    if (length > MAX_LIST_BYTES) {
      throw new ImportError("Filter list exceeds 8 MiB.");
    }

    const bytes = length ? binary.readByteArray(length) : [];
    if (binary.available() !== 0) {
      throw new ImportError("Filter list changed while being read.");
    }
    return bytes;
  } finally {
    input.close();
  }
}

function countLines(bytes) {
  let count = bytes.length && bytes[bytes.length - 1] !== LF ? 1 : 0;
  for (const byte of bytes) {
    if (byte === LF && ++count > MAX_LIST_LINES) {
      throw new ImportError("Filter list exceeds 250,000 lines.");
    }
  }
  return count;
}

const MAX_ZIP_FILES = 64;
const MAX_INCLUDE_EDGES = 256;
const MAX_INCLUDE_DEPTH = 8;
const MAX_ARCHIVE_PATH = 256;

function archivePath(path) {
  return path.length <= MAX_ARCHIVE_PATH && /^[A-Za-z0-9._/-]+\.txt$/.test(path) &&
    path.split("/").every(part => part && part !== "." && part !== "..");
}

function zipMembers(input) {
  if (input.length > MAX_LIST_BYTES) {
    throw new ImportError("Filter list exceeds 8 MiB.");
  }
  const bytes = Uint8Array.from(input);
  const view = new DataView(bytes.buffer);
  let end = bytes.length - 22;
  const minimum = Math.max(0, end - 65535);
  while (end >= minimum && (view.getUint32(end, true) !== 0x06054b50 ||
      end + 22 + view.getUint16(end + 20, true) !== bytes.length)) {
    --end;
  }
  if (end < minimum || view.getUint16(end + 4, true) || view.getUint16(end + 6, true)) {
    throw new ImportError("Invalid or unsupported ZIP directory.");
  }
  const entries = view.getUint16(end + 10, true);
  const size = view.getUint32(end + 12, true);
  let cursor = view.getUint32(end + 16, true);
  const directoryOffset = cursor;
  if (entries > MAX_ZIP_FILES * 2 || entries !== view.getUint16(end + 8, true) || cursor + size !== end) {
    throw new ImportError("ZIP directory exceeds its limits.");
  }
  const files = new Map();
  const names = new Set();
  let expanded = 0;
  for (let index = 0; index < entries; ++index) {
    if (cursor + 46 > end || view.getUint32(cursor, true) !== 0x02014b50) {
      throw new ImportError("Invalid ZIP directory entry.");
    }
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const length = view.getUint32(cursor + 24, true);
    const nameSize = view.getUint16(cursor + 28, true);
    const next = cursor + 46 + nameSize + view.getUint16(cursor + 30, true) + view.getUint16(cursor + 32, true);
    if (next > end || flags & 1 || (method !== 0 && method !== 8) || view.getUint16(cursor + 34, true)) {
      throw new ImportError("Unsupported ZIP entry encoding.");
    }
    let name = "";
    for (let offset = cursor + 46; offset < cursor + 46 + nameSize; ++offset) {
      name += String.fromCharCode(bytes[offset]);
    }
    const compressed = view.getUint32(cursor + 20, true);
    const local = view.getUint32(cursor + 42, true);
    if (local + 30 > directoryOffset || view.getUint32(local, true) !== 0x04034b50) {
      throw new ImportError("Invalid ZIP local header.");
    }
    const localNameSize = view.getUint16(local + 26, true);
    const dataOffset = local + 30 + localNameSize + view.getUint16(local + 28, true);
    if (localNameSize !== nameSize || dataOffset + compressed > directoryOffset ||
        view.getUint16(local + 6, true) !== flags || view.getUint16(local + 8, true) !== method ||
        bytes.subarray(local + 30, local + 30 + localNameSize)
          .some((value, index) => value !== bytes[cursor + 46 + index])) {
      throw new ImportError("ZIP local and central entries differ.");
    }
    // A streaming ZIP may defer the size and CRC fields to a data descriptor.
    if (!(flags & 8) && (view.getUint32(local + 14, true) !== view.getUint32(cursor + 16, true) ||
        view.getUint32(local + 18, true) !== compressed || view.getUint32(local + 22, true) !== length)) {
      throw new ImportError("ZIP local and central entries differ.");
    }
    const directory = name.endsWith("/");
    const checked = directory ? name.slice(0, -1) + "/directory.txt" : name;
    if (!archivePath(checked) || names.has(name.toLowerCase())) {
      throw new ImportError("Unsafe or ambiguous ZIP member path.");
    }
    names.add(name.toLowerCase());
    if (!directory) {
      expanded += length;
      files.set(name, length);
    }
    if (files.size > MAX_ZIP_FILES || expanded > MAX_LIST_BYTES) {
      throw new ImportError("Expanded ZIP exceeds 8 MiB or 64 files.");
    }
    cursor = next;
  }
  if (cursor !== end || !files.has("index.txt")) {
    throw new ImportError("ZIP requires an unambiguous index.txt.");
  }
  return files;
}

function expandArchive(engine, bytes) {
  const members = zipMembers(bytes);
  const stage = Services.dirsvc.get("ProfD", Ci.nsIFile);
  stage.append("dromyuq-import-staging.zip");
  stage.createUnique(Ci.nsIFile.NORMAL_FILE_TYPE, 0o600);
  let reader;
  try {
    safeWrite(stage, stream => {
      const binary = Cc["@mozilla.org/binaryoutputstream;1"].createInstance(Ci.nsIBinaryOutputStream);
      binary.setOutputStream(stream);
      binary.writeByteArray(bytes, bytes.length);
    });
    reader = Cc["@mozilla.org/libjar/zip-reader;1"].createInstance(Ci.nsIZipReader);
    reader.open(stage);
    const cache = new Map();
    const active = new Set();
    const chunks = [];
    const provenance = [];
    const overlay = [];
    let outputBytes = 0;
    let edges = 0;
    function append(path, line, source, code) {
      if (provenance.length >= MAX_LIST_LINES) {
        throw new ImportError("Expanded ZIP exceeds 250,000 lines.");
      }
      const content = code === 1 ? source : new Uint8Array([33]);
      outputBytes += content.length + 1;
      if (outputBytes > MAX_LIST_BYTES) {
        throw new ImportError("Expanded ZIP exceeds 8 MiB.");
      }
      chunks.push(content);
      provenance.push({ path, line, source });
      overlay.push(code === 3 || code === 2 ? 3 : code === 4 ? 4 : 0);
    }
    function visit(path, depth) {
      if (depth > MAX_INCLUDE_DEPTH) {
        throw new ImportError("ZIP include depth exceeds 8.");
      }
      if (active.has(path)) {
        throw new ImportError("ZIP include cycle: " + path + ".");
      }
      if (!members.has(path)) {
        throw new ImportError("ZIP include not found: " + path + ".");
      }
      let member = cache.get(path);
      if (!member) {
        try {
          reader.test(path);
        } catch (error) {
          throw new ImportError("ZIP member failed its integrity check: " + path + ".");
        }
        const input = reader.getInputStream(path);
        let content;
        try {
          const binary = Cc["@mozilla.org/binaryinputstream;1"].createInstance(Ci.nsIBinaryInputStream);
          binary.setInputStream(input);
          const length = members.get(path);
          content = Uint8Array.from(length ? binary.readByteArray(length) : []);
          if (content.length !== length || binary.available()) {
            throw new ImportError("ZIP member size changed.");
          }
        } finally {
          input.close();
        }
        const lines = countLines(content);
        const buffer = content.length ? engine.ctypes.uint8_t.array(content.length)(content) : null;
        const codes = lines ? engine.ctypes.uint8_t.array(lines)() : null;
        const actual = engine.ctypes.uint32_t();
        const classified = engine.preparseFilters(buffer, content.length, codes, lines, actual.address());
        if (classified !== 0 || actual.value !== lines) {
          throw new ImportError("Could not classify ZIP filter source.");
        }
        member = { content, lines, codes };
        cache.set(path, member);
      }
      active.add(path);
      let start = 0;
      for (let index = 0; index < member.lines; ++index) {
        const newline = member.content.indexOf(LF, start);
        const end = newline < 0 ? member.content.length : newline;
        let source = member.content.subarray(start, end);
        if (index === 0 && source[0] === 0xef && source[1] === 0xbb && source[2] === 0xbf) {
          source = source.subarray(3);
        }
        const code = member.codes[index];
        append(path, index + 1, source, code);
        if (code === 2) {
          if (++edges > MAX_INCLUDE_EDGES) {
            throw new ImportError("ZIP includes exceed 256 edges.");
          }
          let directive = "";
          for (const byte of source) {
            directive += String.fromCharCode(byte);
          }
          const relative = directive.trim().slice(10).trim();
          if (!archivePath(relative)) {
            throw new ImportError("Invalid ZIP include path.");
          }
          const slash = path.lastIndexOf("/");
          visit((slash < 0 ? "" : path.slice(0, slash + 1)) + relative, depth + 1);
        }
        start = end + 1;
      }
      active.delete(path);
    }
    visit("index.txt", 1);
    const flattened = new Uint8Array(outputBytes);
    let offset = 0;
    for (const chunk of chunks) {
      flattened.set(chunk, offset);
      offset += chunk.length;
      flattened[offset++] = LF;
    }
    return { bytes: flattened, provenance, overlay };
  } finally {
    try {
      if (reader) {
        try {
          reader.close();
        } catch (error) {
          // A failed open can leave the reader uninitialized. Still remove the owned archive.
        }
      }
    } finally {
      stage.remove(false);
    }
  }
}

function makeReport(bytes, dispositions, lines) {
  const outcomes = new Uint8Array(lines);
  let accepted = 0;
  let skipped = 0;
  let cancelled = 0;
  let controls = 0;
  for (let index = 0; index < lines; ++index) {
    const code = dispositions[index];
    outcomes[index] = code;
    if (code === IMPORTED) {
      ++accepted;
    } else if (code === CANCELLED) {
      ++cancelled;
    } else if (code === BADFILTER) {
      ++controls;
    } else if (code !== 0) {
      ++skipped;
    }
  }
  return { bytes: Uint8Array.from(bytes), outcomes, accepted, skipped, cancelled, controls,
           hasFindings: Boolean(skipped || cancelled || controls) };
}

function* cosmeticCandidates(bytes, dispositions, lines) {
  const decoder = Cc["@mozilla.org/intl/scriptableunicodeconverter"]
    .createInstance(Ci.nsIScriptableUnicodeConverter);
  decoder.charset = "UTF-8";
  let start = 0;
  for (let index = 0; index < lines; ++index) {
    const newline = bytes.indexOf(LF, start);
    const end = newline < 0 ? bytes.length : newline;
    if (dispositions[index] === UNSUPPORTED) {
      const source = bytes.slice(start, end);
      let text = decoder.convertFromByteArray(source, source.length).replace(/\r$/, "");
      if (index === 0) {
        text = text.replace(/^\uFEFF/, "");
      }
      yield { line: index + 1, text: text.trim() };
    }
    start = end + 1;
  }
}

const TEXT_REGEX_IGNORE_CASE = 1;
const MAX_CSP_POLICIES = 16;
const MAX_CSP_RULES = 128;
const MAX_CSP_POLICY_BYTES = 1024;
const MAX_CSP_RULE_BYTES = 4096;
const NETWORK_LIMIT = 5;
const MAX_HEADER_PREDICATES = 32;
const MAX_HEADER_RULES = 128;
const MAX_HEADER_RULE_BYTES = 4096;

function parseHeaderRule(source) {
  if (source.length > MAX_HEADER_RULE_BYTES || /[^\x20-\x7E]/.test(source)) {
    return null;
  }
  const at = source.lastIndexOf("$");
  if (at < 0) {
    return null;
  }
  const options = source.slice(at + 1).split(",");
  const headers = options.filter(option => option.startsWith("header=") || option.startsWith("responseheader="));
  if (headers.length !== 1) {
    return null;
  }
  const exception = source.startsWith("@@");
  const argument = headers[0].slice(headers[0].indexOf("=") + 1);
  const colon = argument.indexOf(":");
  const name = (colon < 0 ? argument : argument.slice(0, colon)).toLowerCase();
  const value = colon < 0 ? "" : argument.slice(colon + 1);
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(name) || value.length > 256 ||
      /^[~/]/.test(value) || /[*?\\]/.test(value)) {
    return null;
  }
  const conditions = options.filter(option => option !== headers[0]);
  const types = conditions.filter(option => option === "xhr" || option === "xmlhttprequest");
  if (types.length !== 1 || conditions.some(option =>
      !["xhr", "xmlhttprequest", "third-party", "first-party", "~third-party", "~first-party",
        "3p", "1p", "~3p", "~1p"].includes(option) &&
      !option.startsWith("domain=") && !option.startsWith("from=") && !option.startsWith("to="))) {
    return null;
  }
  let pattern = source.slice(exception ? 2 : 0, at);
  if (!pattern || pattern === "*") {
    pattern = "|http*://";
  }
  return { name, value: value.toLowerCase(), key: name + ":" + value.toLowerCase(), exception,
           rule: (exception ? "@@" : "") + pattern + "$" + conditions.join(",") };
}

function parseRequestHeaderRule(source) {
  if (source.length > MAX_HEADER_RULE_BYTES || /[^\x20-\x7E]/.test(source)) return null;
  const at = queryOptionStart(source);
  if (at < 0) return null;
  const options = source.slice(at + 1).split(",");
  const headers = options.filter(option => option.startsWith("requestheader="));
  if (headers.length !== 1) return null;
  const argument = headers[0].slice("requestheader=".length);
  const colon = argument.indexOf(":");
  if (colon < 0 || argument.slice(0, colon).toLowerCase() !== "cookie") return null;
  const pattern = argument.slice(colon + 1);
  if (pattern.length < 3 || pattern.length > 256 || pattern[0] !== "*" || !pattern.endsWith("*")) return null;
  const value = pattern.slice(1, -1);
  if (/[*?\\]/.test(value)) return null;
  const conditions = options.filter(option => option !== headers[0]);
  if (conditions.filter(option => option === "script").length !== 1 || conditions.some(option =>
      !["script", "third-party", "first-party", "~third-party", "~first-party", "3p", "1p", "~3p", "~1p"]
        .includes(option) && !option.startsWith("domain=") && !option.startsWith("from=") &&
      !option.startsWith("to="))) return null;
  const exception = source.startsWith("@@");
  let urlPattern = source.slice(exception ? 2 : 0, at);
  if (!urlPattern || urlPattern === "*") urlPattern = "|http*://";
  return {name: "cookie", value: value.toLowerCase(), key: "cookie:" + value.toLowerCase(), exception,
    request: true, rule: (exception ? "@@" : "") + urlPattern + "$" + conditions.join(",")};
}

function headerExceptionMayMatchScript(source) {
  if (!source.startsWith("@@") || !/(?:^|,|\$)~?(?:requestheader|responseheader|header)(?:=|,|$)/.test(source)) {
    return false;
  }
  const at = queryOptionStart(source);
  if (at < 0) return true;
  const options = source.slice(at + 1).split(",");
  const conditions = options.filter(option => !/^~?(?:requestheader|responseheader|header)(?:=|$)/.test(option));
  // Only a proven explicit XHR-only condition can exclude this new script slice from an unknown exception.
  return conditions.filter(option => option === "xhr" || option === "xmlhttprequest").length !== 1 ||
    conditions.some(option => !["xhr", "xmlhttprequest", "third-party", "first-party", "~third-party",
      "~first-party", "3p", "1p", "~3p", "~1p"].includes(option) && !option.startsWith("domain=") &&
      !option.startsWith("from=") && !option.startsWith("to="));
}

function compileHeaderCandidates(engine, candidates, dispositions) {
  const predicates = new Map();
  for (const parsed of candidates) {
    predicates.set(parsed.key, {name: parsed.name, value: parsed.value, request: Boolean(parsed.request)});
  }
  if (candidates.length > MAX_HEADER_RULES || predicates.size > MAX_HEADER_PREDICATES) {
    for (const row of candidates) {
      dispositions[row.line - 1] = NETWORK_LIMIT;
    }
    return [];
  }
  const groups = [];
  try {
    for (const [key, predicate] of predicates) {
      const selected = candidates.filter(row => row.key === key);
      const text = selected.map(row => row.rule).join("\n") + "\n";
      const buffer = asciiBuffer(engine, text);
      const outcomes = engine.ctypes.uint8_t.array(selected.length)();
      const handle = engine.pointer();
      const actual = engine.ctypes.uint32_t();
      const result = engine.importFilters(buffer, text.length, outcomes, selected.length,
                                         handle.address(), actual.address());
      if (!handle.isNull()) {
        groups.push({ ...predicate, handle });
      }
      if (result !== 0 || handle.isNull() || actual.value !== selected.length) {
        throw new ImportError("Could not compile response header filters.");
      }
      let accepted = false;
      for (let index = 0; index < selected.length; ++index) {
        const row = selected[index];
        const outcome = outcomes[index];
        if (row.exception && outcome !== IMPORTED) {
          // Header exceptions can protect responses blocked by a different predicate.
          releaseCsp(engine, groups);
          for (const candidate of candidates) {
            dispositions[candidate.line - 1] = outcome === NETWORK_LIMIT ? NETWORK_LIMIT : UNSUPPORTED;
          }
          return [];
        }
        if (outcome === IMPORTED || outcome === NETWORK_LIMIT) {
          dispositions[row.line - 1] = outcome;
        }
        accepted = accepted || outcome === IMPORTED;
      }
      if (!accepted) {
        groups.pop();
        engine.release(handle);
      }
    }
    return groups;
  } catch (error) {
    releaseCsp(engine, groups);
    throw error;
  }
}

function compileHeaderRules(engine, bytes, dispositions, lines) {
  const response = [], request = [];
  let unsupportedHeaderException = false;
  for (const source of cosmeticCandidates(bytes, dispositions, lines)) {
    const parsed = parseHeaderRule(source.text);
    if (parsed) response.push({...parsed, line: source.line});
    const requestRule = parseRequestHeaderRule(source.text);
    if (requestRule) {
      request.push({...requestRule, line: source.line});
    } else if (headerExceptionMayMatchScript(source.text)) {
      // An unrepresentable exception must not silently narrow protection from this new predicate family.
      unsupportedHeaderException = true;
    }
  }
  const groups = compileHeaderCandidates(engine, response, dispositions);
  try {
    if (!unsupportedHeaderException) groups.push(...compileHeaderCandidates(engine, request, dispositions));
    return groups;
  } catch (error) {
    releaseCsp(engine, groups);
    throw error;
  }
}
const MAX_QUERY_KEYS = 32;
const MAX_QUERY_RULES = 128;
const MAX_QUERY_RULE_BYTES = 4096;
const IMPLICIT_QUERY_TYPES = ["xmlhttprequest", "script", "image", "stylesheet", "font", "media", "document"];
const MAX_URI_TRANSFORM_TYPES = 32;
const MAX_URI_TRANSFORM_LITERAL = 128;

function closingQueryRegex(text, open) {
  let inClass = false;
  for (let index = open + 1; index < text.length; ++index) {
    const character = text.charAt(index);
    if (character === "\\") {
      ++index;
    } else if (character === "[") {
      inClass = true;
    } else if (character === "]") {
      inClass = false;
    } else if (character === "/" && !inClass) {
      return index;
    }
  }
  return -1;
}

function queryOptionStart(source) {
  const start = source.startsWith("@@") ? 2 : 0;
  if (source.charAt(start) === "/") {
    const close = closingQueryRegex(source, start);
    if (close >= 0 && source.charAt(close + 1) === "$") {
      return close + 1;
    }
  }
  return source.indexOf("$", start);
}

function queryOptions(text) {
  const options = [];
  let begin = 0;
  while (begin <= text.length) {
    let end = text.indexOf(",", begin);
    const expression = /^(?:removeparam|queryprune)=~?\//.exec(text.slice(begin));
    if (expression) {
      const close = closingQueryRegex(text, begin + expression[0].length - 1);
      if (close < 0) {
        return null;
      }
      end = close + (text.charAt(close + 1) === "i" ? 2 : 1);
      if (end < text.length && text.charAt(end) !== ",") {
        return null;
      }
    }
    options.push(text.slice(begin, end < 0 ? text.length : end));
    if (end < 0 || end === text.length) {
      break;
    }
    begin = end + 1;
  }
  return options;
}

function parseQueryRule(source) {
  if (source.length > MAX_QUERY_RULE_BYTES || /[^\x20-\x7E]/.test(source)) {
    return null;
  }
  const at = queryOptionStart(source);
  if (at < 0) {
    return null;
  }
  const options = queryOptions(source.slice(at + 1));
  if (!options) {
    return null;
  }
  const modifiers = options.filter(option => option === "removeparam" || option === "queryprune" ||
    option.startsWith("removeparam=") || option.startsWith("queryprune="));
  if (modifiers.length !== 1) {
    return null;
  }
  const exception = source.startsWith("@@");
  const separator = modifiers[0].indexOf("=");
  const key = separator < 0 ? "" : modifiers[0].slice(separator + 1);
  const value = key.startsWith("~") ? key.slice(1) : key;
  let regex = null;
  if (value.startsWith("/")) {
    const close = closingQueryRegex(value, 0);
    if (close < 2 || !["", "i"].includes(value.slice(close + 1))) {
      return null;
    }
    regex = { pattern: value.slice(1, close).replace(/\\,/g, ","), ignoreCase: value.endsWith("/i") };
  }
  if (separator >= 0 && !regex && !/^~?[a-zA-Z0-9_.%+:-]{1,128}$/.test(key)) {
    return null;
  }
  const conditions = options.filter(option => option !== modifiers[0]);
  const types = conditions.filter(option => option === "xhr" || option === "xmlhttprequest");
  if (types.length > 1 || conditions.some(option =>
      !["xhr", "xmlhttprequest", "third-party", "first-party", "~third-party", "~first-party",
        "3p", "1p", "~3p", "~1p"].includes(option) &&
      !option.startsWith("domain=") && !option.startsWith("from=") && !option.startsWith("to="))) {
    return null;
  }
  let pattern = source.slice(exception ? 2 : 0, at);
  if (!pattern || pattern === "*") {
    pattern = "|http*://";
  }
  const selectors = types.length ? conditions : conditions.concat(IMPLICIT_QUERY_TYPES);
  return { key, exception, regex, rule: (exception ? "@@" : "") + pattern + "$" + selectors.join(",") };
}

function compileQueryRules(engine, importedHandle, bytes, dispositions, lines) {
  const candidates = [];
  const keys = new Map();
  for (const source of cosmeticCandidates(bytes, dispositions, lines)) {
    const parsed = parseQueryRule(source.text);
    if (parsed) {
      candidates.push({ ...parsed, line: source.line });
      if (parsed.key || !parsed.exception) {
        keys.set(parsed.key, parsed.regex);
      }
    }
  }
  if (candidates.length > MAX_QUERY_RULES || keys.size > MAX_QUERY_KEYS) {
    for (const row of candidates) {
      dispositions[row.line - 1] = NETWORK_LIMIT;
    }
    return [];
  }
  if (!candidates.length) {
    return [];
  }
  // An exception-only import remains valid while it has no removal to suppress.
  if (!keys.size) {
    keys.set("", null);
  }
  const groups = [];
  const acceptedLines = new Set();
  const limitedLines = new Set();
  try {
    for (const [key, regex] of keys) {
      const match = regex ? compileTextRegex(engine, importedHandle, regex.pattern, regex.ignoreCase) : null;
      if (regex && !match) {
        continue;
      }
      const selected = candidates.filter(row => row.key === key || (row.exception && !row.key));
      const text = selected.map(row => row.rule).join("\n") + "\n";
      const buffer = asciiBuffer(engine, text);
      const outcomes = engine.ctypes.uint8_t.array(selected.length)();
      const handle = engine.pointer();
      const actual = engine.ctypes.uint32_t();
      const result = engine.importFilters(buffer, text.length, outcomes, selected.length,
                                         handle.address(), actual.address());
      if (!handle.isNull()) {
        groups.push({ key, match, handle });
      }
      if (result !== 0 || handle.isNull() || actual.value !== selected.length) {
        throw new ImportError("Could not compile query modifier filters.");
      }
      const refusedException = selected.some((row, index) => row.exception && outcomes[index] !== IMPORTED);
      if (refusedException) {
        // A refused exception withholds the entire key group.
        groups.pop();
        engine.release(handle);
      }
      for (let index = 0; index < selected.length; ++index) {
        if (!refusedException && outcomes[index] === IMPORTED) {
          acceptedLines.add(selected[index].line);
        } else if (outcomes[index] === NETWORK_LIMIT) {
          limitedLines.add(selected[index].line);
        }
      }
    }
    for (const row of candidates) {
      dispositions[row.line - 1] = acceptedLines.has(row.line) ? IMPORTED :
        limitedLines.has(row.line) ? NETWORK_LIMIT : UNSUPPORTED;
    }
    return groups;
  } catch (error) {
    releaseCsp(engine, groups);
    throw error;
  }
}

function uriTransformLiteral(text, replacement) {
  let literal = "";
  for (let index = 0; index < text.length; ++index) {
    const character = text[index];
    if (character === "\\") {
      const next = text[++index];
      if (next !== "/" && (replacement || next !== ".")) return null;
      literal += next;
    } else {
      const allowed = replacement ? /^[A-Za-z0-9_.-]$/ : /^[A-Za-z0-9_-]$/;
      if (!allowed.test(character)) return null;
      literal += character;
    }
    if (literal.length > MAX_URI_TRANSFORM_LITERAL) return null;
  }
  if ((!replacement && !literal) || literal.includes("//") ||
      literal.split("/").some(part => part === "." || part === "..")) return null;
  return literal;
}

function parseURITransform(source) {
  if (source.length > MAX_QUERY_RULE_BYTES || /[^\x20-\x7E]/.test(source)) return null;
  const at = queryOptionStart(source);
  if (at < 0) return null;
  const options = source.slice(at + 1).split(",");
  const modifiers = options.filter(option => option === "uritransform" || option.startsWith("uritransform="));
  if (modifiers.length !== 1) return null;
  const exception = source.startsWith("@@"), modifier = modifiers[0];
  const raw = modifier === "uritransform" ? "" : modifier.slice("uritransform=".length);
  let needle = null, replacement = null;
  if (raw) {
    if (raw[0] !== "/") return null;
    const close = closingQueryRegex(raw, 0), end = close < 0 ? -1 : closingQueryRegex(raw, close);
    if (close < 1 || end !== raw.length - 1) return null;
    needle = uriTransformLiteral(raw.slice(1, close), false);
    replacement = uriTransformLiteral(raw.slice(close + 1, end), true);
    if (needle === null || replacement === null) return null;
  } else if (!exception) return null;
  const conditions = options.filter(option => option !== modifier);
  const documents = conditions.filter(option => option === "doc" || option === "document");
  const frames = conditions.filter(option => option === "frame" || option === "subdocument");
  const scoped = conditions.filter(option => !documents.includes(option) && !frames.includes(option));
  if (documents.length > 1 || frames.length > 1 || (!exception && !documents.length && !frames.length) ||
      scoped.some(option => !["third-party", "first-party", "~third-party", "~first-party", "3p", "1p", "~3p", "~1p"]
        .includes(option) && !option.startsWith("domain=") && !option.startsWith("from=") &&
        !option.startsWith("to="))) return null;
  const pattern = source.slice(exception ? 2 : 0, at) || "|http*://";
  const prefix = (exception ? "@@" : "") + pattern + "$";
  const untyped = !documents.length && !frames.length;
  return {raw, needle, replacement, exception,
    documentRule: documents.length || untyped ? prefix + scoped.concat("document").join(",") : null,
    frameRule: frames.length || untyped ? prefix + scoped.concat("subdocument").join(",") : null};
}

function compileURITransforms(engine, bytes, dispositions, lines, trustedSource) {
  const candidates = [], transforms = new Map();
  let uncertain = false;
  for (const source of cosmeticCandidates(bytes, dispositions, lines)) {
    const parsed = parseURITransform(source.text);
    if (parsed && (parsed.exception || trustedSource)) {
      candidates.push({...parsed, line: source.line});
      if (parsed.raw) transforms.set(parsed.raw, {needle: parsed.needle, replacement: parsed.replacement});
    } else if ((source.text.startsWith("@@") && /(?:\$|,)~?uritransform(?:=|,|$)/i.test(source.text)) ||
        (/(?:\$|,)uritransform=/i.test(source.text) && /(?:\$|,)badfilter(?:,|$)/i.test(source.text))) {
      uncertain = true;
    }
  }
  // Unknown exception/cancellation scope cannot authorize a positive transform by omission.
  if (uncertain) return [];
  if (candidates.length > MAX_QUERY_RULES || transforms.size > MAX_URI_TRANSFORM_TYPES) {
    for (const row of candidates) dispositions[row.line - 1] = NETWORK_LIMIT;
    return [];
  }
  if (!candidates.length) return [];
  if (!transforms.size) transforms.set("", {needle: null, replacement: null});
  const groups = [], accepted = new Map();
  try {
    for (const ruleType of ["documentRule", "frameRule"]) {
      const frame = ruleType === "frameRule";
      for (const [raw, transform] of transforms) {
        const selected = candidates.filter(row => row[ruleType] && (row.raw === raw || (row.exception && !row.raw)));
        if (!selected.length) continue;
        const text = selected.map(row => row[ruleType]).join("\n") + "\n";
        const buffer = asciiBuffer(engine, text), outcomes = engine.ctypes.uint8_t.array(selected.length)();
        const handle = engine.pointer(), actual = engine.ctypes.uint32_t();
        const result = engine.importFilters(buffer, text.length, outcomes, selected.length,
          handle.address(), actual.address());
        if (!handle.isNull()) groups.push({raw, ...transform, handle, frame});
        if (result !== 0 || handle.isNull() || actual.value !== selected.length) {
          throw new ImportError("Could not compile URI transform filters.");
        }
        if (selected.some((row, index) => row.exception && outcomes[index] !== IMPORTED)) {
          releaseCsp(engine, groups);
          return [];
        }
        let any = false;
        selected.forEach((row, index) => {
          if (outcomes[index] === IMPORTED) {
            accepted.set(row.line, (accepted.get(row.line) || 0) | (frame ? 2 : 1));
            any = true;
          } else if (outcomes[index] === NETWORK_LIMIT) {
            dispositions[row.line - 1] = NETWORK_LIMIT;
          }
        });
        if (!any) { groups.pop(); engine.release(handle); }
      }
    }
    // A combined positive must compile in both resource contexts before either can use it.
    if (candidates.some(row => !row.exception && row.documentRule && row.frameRule && accepted.get(row.line) !== 3)) {
      releaseCsp(engine, groups);
      return [];
    }
    for (const line of accepted.keys()) dispositions[line - 1] = IMPORTED;
    return groups;
  } catch (error) {
    releaseCsp(engine, groups);
    throw error;
  }
}

const MAX_URL_SKIP_TYPES = 32;
const MAX_URL_SKIP_RULES = 128;
const MAX_URL_SKIP_RULE_BYTES = 4096;
const MAX_URL_SKIP_PARAMETER = 128;

function parseURLSkip(source) {
  if (source.length > MAX_URL_SKIP_RULE_BYTES || /[^\x20-\x7E]/.test(source)) return null;
  const at = queryOptionStart(source);
  if (at < 0) return null;
  const options = source.slice(at + 1).split(",");
  const modifiers = options.filter(option => option === "urlskip" || option.startsWith("urlskip="));
  if (modifiers.length !== 1) return null;
  const exception = source.startsWith("@@"), modifier = modifiers[0];
  const raw = modifier === "urlskip" ? "" : modifier.slice("urlskip=".length);
  let parameter = null, base64 = false;
  if (raw) {
    const steps = /^\?([A-Za-z0-9_.:-]+)( -base64)?$/.exec(raw);
    if (!steps || steps[1].length > MAX_URL_SKIP_PARAMETER) return null;
    parameter = steps[1];
    base64 = Boolean(steps[2]);
  } else if (!exception || modifier !== "urlskip") return null;
  const conditions = options.filter(option => option !== modifier);
  const types = conditions.filter(option => option === "doc" || option === "document");
  if (types.length > 1 || conditions.some(option =>
      !["doc", "document", "third-party", "first-party", "~third-party", "~first-party", "3p", "1p", "~3p", "~1p"]
        .includes(option) && !option.startsWith("domain=") && !option.startsWith("from=") &&
      !option.startsWith("to="))) return null;
  let pattern = source.slice(exception ? 2 : 0, at);
  if (!pattern || pattern === "*") pattern = "|http*://";
  // Even typeless upstream rules belong only to the qualified top-level navigation slice here.
  return {raw, parameter, base64, exception, rule: (exception ? "@@" : "") + pattern + "$" +
    conditions.filter(option => !types.includes(option)).concat("document").join(",")};
}

function compileURLSkips(engine, bytes, dispositions, lines, trustedSource) {
  const candidates = [], skips = new Map();
  let uncertain = false;
  for (const source of cosmeticCandidates(bytes, dispositions, lines)) {
    const parsed = parseURLSkip(source.text);
    if (parsed && (parsed.exception || trustedSource)) {
      candidates.push({...parsed, line: source.line});
      if (parsed.raw) skips.set(parsed.raw, {parameter: parsed.parameter, base64: parsed.base64});
    } else if ((source.text.startsWith("@@") && /(?:\$|,)~?urlskip(?:=|,|$)/i.test(source.text)) ||
        (/(?:\$|,)urlskip=/i.test(source.text) && /(?:\$|,)badfilter(?:,|$)/i.test(source.text))) {
      uncertain = true;
    }
  }
  // Unknown exceptions and badfilter identities cannot authorize a redirect by omission.
  if (uncertain) return [];
  if (candidates.length > MAX_URL_SKIP_RULES || skips.size > MAX_URL_SKIP_TYPES) {
    for (const row of candidates) dispositions[row.line - 1] = NETWORK_LIMIT;
    return [];
  }
  if (!candidates.length) return [];
  if (!skips.size) skips.set("", {parameter: null, base64: false});
  const groups = [], accepted = new Set();
  try {
    for (const [raw, skip] of skips) {
      const selected = candidates.filter(row => row.raw === raw || (row.exception && !row.raw));
      const text = selected.map(row => row.rule).join("\n") + "\n";
      const buffer = asciiBuffer(engine, text), outcomes = engine.ctypes.uint8_t.array(selected.length)();
      const handle = engine.pointer(), actual = engine.ctypes.uint32_t();
      const result = engine.importFilters(buffer, text.length, outcomes, selected.length,
        handle.address(), actual.address());
      if (!handle.isNull()) groups.push({raw, ...skip, handle});
      if (result !== 0 || handle.isNull() || actual.value !== selected.length) {
        throw new ImportError("Could not compile URL skip filters.");
      }
      if (selected.some((row, index) => row.exception && outcomes[index] !== IMPORTED)) {
        releaseCsp(engine, groups);
        return [];
      }
      let any = false;
      selected.forEach((row, index) => {
        if (outcomes[index] === IMPORTED) { accepted.add(row.line); any = true; }
        else if (outcomes[index] === NETWORK_LIMIT) dispositions[row.line - 1] = NETWORK_LIMIT;
      });
      if (!any) { groups.pop(); engine.release(handle); }
    }
    for (const line of accepted) dispositions[line - 1] = IMPORTED;
    return groups;
  } catch (error) {
    releaseCsp(engine, groups);
    throw error;
  }
}

const MAX_REDIRECT_RULES = 128;
const MAX_REDIRECT_RULE_BYTES = 4096;
const REDIRECT_TYPES = ["script", "media", "image", "subdocument"];
const REDIRECT_PARTY_OPTIONS = ["third-party", "first-party", "~third-party", "~first-party", "3p", "1p", "~3p", "~1p"];
const REDIRECT_RESOURCES = new Map([
  ["rewrite=abp-resource:blank-js", "script"],
  ["rewrite=abp-resource:blank-mp4", "media"],
  ["redirect=noopjs", "script"],
  ["redirect=noop.js", "script"],
  ["redirect=chartbeat.js", "script"],
  ["redirect=static.chartbeat.com/chartbeat.js", "script"],
  ["redirect=fingerprint2.js", "script"],
  ["redirect=google-ima.js", "script"],
  ["redirect=googlesyndication_adsbygoogle.js", "script"],
  ["redirect=noopmp4-1s", "media"],
  ["redirect=noop-1s.mp4", "media"],
  ["redirect=noop-0.1s.mp3", "media"],
  ["redirect=noopmp3-0.1s", "media"],
  ["redirect=1x1.gif", "image"],
  ["redirect=2x2.png", "image"],
  ["redirect=3x2.png", "image"],
  ["redirect=32x32.png", "image"],
  ["redirect=nooptext", "image"],
  ["redirect=noop.txt", "image"],
  ["redirect=noopframe", "subdocument"],
  ["redirect=noop.html", "subdocument"]
]);

const MAX_REDIRECT_PRIORITY = 32767;

function parseRedirect(source) {
  if (source.length > MAX_REDIRECT_RULE_BYTES || /[^\x20-\x7E]/.test(source)) return null;
  const exception = source.startsWith("@@");
  const at = source.lastIndexOf("$");
  if (at < 0) return null;
  const options = source.slice(at + 1).split(",");
  const modifiers = options.filter(option => /^(?:redirect(?:-rule)?(?:=|$)|rewrite=)/.test(option));
  if (modifiers.length !== 1) return null;
  const modifier = modifiers[0];
  const broad = exception && modifier === "redirect-rule";
  const legacy = !exception && (modifier.startsWith("redirect=") || modifier.startsWith("rewrite="));
  if (exception && !modifier.startsWith("redirect-rule") && !modifier.startsWith("redirect=")) return null;
  let raw = "", priority = 0, token = "", resource = "";
  if (!broad) {
    if (modifier.startsWith("rewrite=")) {
      resource = REDIRECT_RESOURCES.get(modifier);
      raw = modifier;
    } else {
      const split = modifier.indexOf("=");
      if (split < 0) return null;
      raw = modifier.slice(split + 1);
      const match = /^([^:]+)(?::(-?[0-9]+))?$/.exec(raw);
      if (!match) return null;
      resource = REDIRECT_RESOURCES.get("redirect=" + match[1]);
      if (match[1] === "noopframe") raw = "noop.html" + raw.slice(match[1].length);
      priority = match[2] === undefined ? 0 : Number(match[2]);
      if (!Number.isSafeInteger(priority) || Math.abs(priority) > MAX_REDIRECT_PRIORITY) return null;
      token = resource === "image" ? match[1] :
        resource === "media" && (match[1] === "noop-0.1s.mp3" || match[1] === "noopmp3-0.1s") ? "noop-0.1s.mp3" :
        resource === "script" && (match[1] === "chartbeat.js" ||
          match[1] === "static.chartbeat.com/chartbeat.js") ? "chartbeat.js" :
        resource === "script" && ["fingerprint2.js", "google-ima.js", "googlesyndication_adsbygoogle.js"]
          .includes(match[1]) ? match[1] : "";
    }
    if (!resource) return null;
  }
  const important = options.filter(option => option === "important").length;
  if (important > 1 || (important && (exception || modifier.startsWith("rewrite=")))) return null;
  const conditions = options.filter(option => option !== modifier && option !== "important")
    .map(option => option === "frame" ? "subdocument" : option);
  const types = conditions.filter(option => REDIRECT_TYPES.includes(option));
  if (token === "googlesyndication_adsbygoogle.js" && !exception &&
      (types.length !== 1 || types[0] !== "script")) return null;
  if (token === "noop-0.1s.mp3" && !exception && (types.length !== 1 || types[0] !== "media")) return null;
  const stagedImage = token === "nooptext" || token === "noop.txt";
  if (stagedImage && (types.length !== 1 || types[0] !== "image")) return null;
  const stagedFrame = resource === "subdocument" || (broad && types.includes("subdocument"));
  if (stagedFrame && !exception) {
    const parties = conditions.filter(option => REDIRECT_PARTY_OPTIONS.includes(option));
    const scopes = conditions.filter(option => option.startsWith("domain=") || option.startsWith("from="));
    if (!legacy || important || types.length !== 1 || types[0] !== "subdocument" ||
        parties.length !== 1 || !["1p", "first-party"].includes(parties[0]) ||
        scopes.length !== 1 || !/^(?:domain|from)=[a-zA-Z0-9][a-zA-Z0-9.-]*$/.test(scopes[0])) return null;
  }
  const patternless = at === 0;
  if (patternless) {
    const sources = conditions.filter(option => option.startsWith("from="));
    const destinations = conditions.filter(option => option.startsWith("to="));
    if (!["redirect-rule=noopjs", "redirect-rule=noop.js"].includes(modifier) || important ||
        conditions.length !== 3 || types.length !== 1 || types[0] !== "script" ||
        sources.length !== 1 || destinations.length !== 1 ||
        !sources[0].slice(5).split("|").every(host => host && !host.startsWith("~")) ||
        !destinations[0].slice(3).split("|").every(host => host.startsWith("~") && host.length > 1)) return null;
  }
  if (types.length > 1 || conditions.some(option => !REDIRECT_TYPES.includes(option) &&
      !REDIRECT_PARTY_OPTIONS.includes(option) &&
      !option.startsWith("domain=") && !option.startsWith("from=") && !option.startsWith("to="))) return null;
  if (resource && types.some(type => type !== resource)) return null;
  const resources = resource ? [resource] : types.length ? types : ["script", "media", "image"];
  const pattern = source.slice(exception ? 2 : 0, at) || "|http*://";
  const ruleFor = type => pattern + "$" + conditions.filter(option => !types.includes(option)).concat(type).join(",");
  return { resources, raw, priority, token, legacy, exception, broad, staged: stagedFrame ? "frame" : stagedImage ? "image" : "",
    patternless, frameException: broad && types.length === 0 ? ruleFor("subdocument") : null,
    important: important === 1,
    rules: resources.map(ruleFor) };
}

function redirectGroups(candidates) {
  const selectedGroups = new Map();
  // Match every role independently. A modifier exception must not become an ordinary network allowance.
  for (const row of candidates) {
    row.resources.forEach((resource, index) => {
      const key = JSON.stringify([resource, row.raw, row.legacy, row.exception, row.broad, row.important, row.patternless]);
      if (!selectedGroups.has(key)) selectedGroups.set(key, []);
      selectedGroups.get(key).push({ ...row, resource, rule: row.rules[index] });
    });
  }
  return selectedGroups;
}

function compileRedirects(engine, bytes, dispositions, lines) {
  const candidates = [], staged = [], patternless = [], frames = [];
  for (const source of cosmeticCandidates(bytes, dispositions, lines)) {
    const parsed = parseRedirect(source.text);
    if (parsed) (parsed.patternless ? patternless : parsed.staged === "frame" ? frames : parsed.staged ? staged : candidates)
      .push({ ...parsed, line: source.line });
  }
  if (candidates.length > MAX_REDIRECT_RULES) {
    for (const stage of [candidates, staged, patternless, frames]) {
      for (const row of stage) dispositions[row.line - 1] = NETWORK_LIMIT;
    }
    return [];
  }
  const selectedGroups = redirectGroups(candidates);
  if (selectedGroups.size > MAX_REDIRECT_RULES) {
    for (const stage of [candidates, staged, patternless, frames]) {
      for (const row of stage) dispositions[row.line - 1] = NETWORK_LIMIT;
    }
    return [];
  }
  // Expand broad exceptions only when a frame replacement can use them. The original rows keep their earlier admission.
  if (frames.some(row => !row.exception)) {
    for (const row of candidates) {
      if (row.frameException) frames.push({...row, resources: ["subdocument"], rules: [row.frameException],
        staged: "frame", frameExpansion: true});
    }
  }
  // Keep the existing order and capacity for image and patternless script candidates.
  for (const stage of [staged, patternless, frames]) {
    const stageGroups = candidates.length + stage.length <= MAX_REDIRECT_RULES ? redirectGroups(stage) : null;
    if (!stageGroups || selectedGroups.size + stageGroups.size > MAX_REDIRECT_RULES) {
      for (const row of stage) if (!row.frameExpansion) dispositions[row.line - 1] = NETWORK_LIMIT;
      continue;
    }
    candidates.push(...stage);
    for (const [key, selected] of stageGroups) selectedGroups.set(key, selected);
  }
  const groups = [];
  const acceptedLines = new Set();
  const refusedLines = new Map();
  let refusedException = false;
  const refusedStagedExceptions = new Set();
  try {
    for (const selected of selectedGroups.values()) {
      const text = selected.map(row => row.rule).join("\n") + "\n";
      const buffer = asciiBuffer(engine, text);
      const outcomes = engine.ctypes.uint8_t.array(selected.length)();
      const handle = engine.pointer();
      const actual = engine.ctypes.uint32_t();
      const result = engine.importFilters(buffer, text.length, outcomes, selected.length,
                                         handle.address(), actual.address());
      if (!handle.isNull()) {
        const first = selected[0];
        groups.push({ resource: first.resource, token: first.token, raw: first.raw, priority: first.priority,
          legacy: first.legacy, exception: first.exception, broad: first.broad, important: first.important,
          staged: first.staged,
          handle, lines: selected.map(row => row.line) });
      }
      if (result !== 0 || handle.isNull() || actual.value !== selected.length) {
        throw new ImportError("Could not compile replacement filters.");
      }
      let anyAccepted = false;
      for (let index = 0; index < selected.length; ++index) {
        const row = selected[index];
        const outcome = outcomes[index];
        if (outcome === IMPORTED) {
          if (!row.frameExpansion) acceptedLines.add(row.line);
          anyAccepted = true;
        } else {
          if (!row.frameExpansion) refusedLines.set(row.line, outcome === NETWORK_LIMIT ? NETWORK_LIMIT : UNSUPPORTED);
          if (row.exception) {
            if (row.staged) refusedStagedExceptions.add(row.staged);
            else refusedException = true;
          }
        }
      }
      if (!anyAccepted) {
        groups.pop();
        engine.release(handle);
      }
    }
    if (refusedException || refusedStagedExceptions.size) {
      // A refused modifier exception must not activate a replacement that it could suppress.
      // Keep admitted legacy blocks and preserve the ordinary decision when replacements are uncertain.
      for (let index = groups.length - 1; index >= 0; --index) {
        const group = groups[index];
        if (!refusedException && !refusedStagedExceptions.has(group.staged)) continue;
        if (group.legacy) {
          group.blockOnly = true;
        } else {
          groups.splice(index, 1);
          engine.release(group.handle);
        }
      }
    }
    for (const row of candidates) {
      if (row.frameExpansion) continue;
      dispositions[row.line - 1] = refusedLines.get(row.line) ||
        (acceptedLines.has(row.line) && (!(refusedException || refusedStagedExceptions.has(row.staged)) || row.legacy)
          ? IMPORTED : UNSUPPORTED);
    }
    return groups;
  } catch (error) {
    releaseCsp(engine, groups);
    throw error;
  }
}

function parseCsp(source) {
  if (source.length > MAX_CSP_RULE_BYTES || /[^\x20-\x7E]/.test(source)) {
    return null;
  }
  const at = source.lastIndexOf("$");
  if (at < 0) {
    return null;
  }
  const options = source.slice(at + 1).split(",");
  const modifiers = options.filter(option => option === "csp" || option.startsWith("csp="));
  if (modifiers.length !== 1) {
    return null;
  }
  const exception = source.startsWith("@@");
  const policy = modifiers[0] === "csp" ? "" : modifiers[0].slice(4);
  if ((!exception && !policy) || policy.length > MAX_CSP_POLICY_BYTES ||
      (policy && (!/^[a-z][a-z-]*(?:\s|$)/.test(policy) || /report-uri|report-to/i.test(policy)))) {
    return null;
  }
  const conditions = options.filter(option => option !== modifiers[0]);
  // CSP is a document modifier. Resource restrictions are supported on exceptions.
  const types = conditions.filter(option => ["document", "doc", "subdocument", "frame"].includes(option));
  if ((!exception && types.length) || types.length > 1 || conditions.some(option =>
      !["document", "doc", "subdocument", "frame", "third-party", "first-party", "~third-party", "~first-party",
        "3p", "1p", "~3p", "~1p"].includes(option) &&
      !option.startsWith("domain=") && !option.startsWith("from="))) {
    return null;
  }
  if (!types.length) {
    conditions.push("document", "subdocument");
  }
  let pattern = source.slice(exception ? 2 : 0, at);
  if (!pattern) {
    pattern = "|http*://";
  }
  return { policy, exception, rule: (exception ? "@@" : "") + pattern + "$" + conditions.join(",") };
}

function releaseCsp(engine, groups) {
  while (groups && groups.length) {
    engine.release(groups.pop().handle);
  }
}

function compileCsp(engine, bytes, dispositions, lines) {
  const candidates = [];
  const policies = new Set();
  for (const source of cosmeticCandidates(bytes, dispositions, lines)) {
    const parsed = parseCsp(source.text);
    if (parsed) {
      candidates.push({ ...parsed, line: source.line });
      if (parsed.policy) {
        policies.add(parsed.policy);
      }
    }
  }
  if (!candidates.length) {
    return [];
  }
  if (candidates.length > MAX_CSP_RULES || policies.size > MAX_CSP_POLICIES) {
    for (const row of candidates) {
      dispositions[row.line - 1] = NETWORK_LIMIT;
    }
    return [];
  }
  // Keep exception-only lists reportable and ready for later list replacement.
  if (!policies.size) {
    policies.add("");
  }
  const groups = [];
  try {
    for (const policy of policies) {
      const selected = candidates.filter(row => row.policy === policy || (row.exception && !row.policy));
      const text = selected.map(row => row.rule).join("\n") + "\n";
      const buffer = asciiBuffer(engine, text);
      const outcomes = engine.ctypes.uint8_t.array(selected.length)();
      const handle = engine.pointer();
      const actual = engine.ctypes.uint32_t();
      const result = engine.importFilters(buffer, text.length, outcomes, selected.length,
                                         handle.address(), actual.address());
      if (!handle.isNull()) {
        groups.push({ policy, handle });
      }
      if (result !== 0 || handle.isNull() || actual.value !== selected.length) {
        throw new ImportError("Could not compile CSP filter groups.");
      }
      for (let index = 0; index < selected.length; ++index) {
        if (outcomes[index] !== IMPORTED) {
          // A refused exception must never leave the corresponding policy active.
          releaseCsp(engine, groups);
          for (const row of candidates) {
            dispositions[row.line - 1] = outcomes[index] === NETWORK_LIMIT ? NETWORK_LIMIT : UNSUPPORTED;
          }
          return [];
        }
      }
    }
    for (const row of candidates) {
      dispositions[row.line - 1] = IMPORTED;
    }
    return groups;
  } catch (error) {
    releaseCsp(engine, groups);
    throw error;
  }
}

function asciiBuffer(engine, text) {
  const bytes = new Uint8Array(Math.max(1, text.length));
  for (let index = 0; index < text.length; ++index) {
    bytes[index] = text.charCodeAt(index);
  }
  return engine.ctypes.uint8_t.array(bytes.length)(bytes);
}

function compileTextRegex(engine, handle, pattern, ignoreCase) {
  if (/[^\x00-\x7F]/.test(pattern)) {
    return null;
  }
  const { ctypes } = engine;
  const id = ctypes.uint32_t();
  const buffer = asciiBuffer(engine, pattern);
  const flags = ignoreCase ? TEXT_REGEX_IGNORE_CASE : 0;
  if (engine.addTextRegex(handle, buffer, pattern.length, flags, id.address()) !== 0) {
    return null;
  }
  const program = id.value;
  return (text, budget) => {
    // All imported programs belong to the published ruleset. An older
    // session must not call through its handle after replacement or shutdown.
    if (engine.imported !== handle || !engine.matchTextRegex) {
      return null;
    }
    const input = asciiBuffer(engine, text);
    const remaining = ctypes.uint32_t(budget.regex);
    const matched = ctypes.int32_t();
    const status = engine.matchTextRegex(handle, program, input, text.length,
                                         remaining.address(), matched.address());
    budget.regex = remaining.value;
    return status === 0 ? matched.value === 1 : null;
  };
}

function trustDigest(bytes) {
  const expected = ScriptletFilters.configuredTrustDigest();
  if (!expected) {
    return null;
  }
  try {
    const hash = Cc["@mozilla.org/security/hash;1"].createInstance(Ci.nsICryptoHash);
    hash.init(Ci.nsICryptoHash.SHA256);
    hash.update(bytes, bytes.length);
    const actual = Array.from(hash.finish(false), byte => byte.charCodeAt(0).toString(16).padStart(2, "0")).join("");
    return actual === expected ? actual : null;
  } catch (error) {
    return null;
  }
}

function compile(engine, bytes) {
  // Evaluate the stored input as a whole before expanding any archive entries.
  const digest = trustDigest(bytes);
  const trustedSource = digest !== null;
  const zip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  const archive = zip ? expandArchive(engine, bytes) : null;
  if (archive) {
    bytes = archive.bytes;
  }
  const lines = countLines(bytes);
  const { ctypes } = engine;
  const buffer = bytes.length ? ctypes.uint8_t.array(bytes.length)(bytes) : null;
  const dispositions = lines ? ctypes.uint8_t.array(lines)() : null;
  const handle = engine.pointer();
  const actualLines = ctypes.uint32_t();
  const result = engine.importFilters(buffer, bytes.length, dispositions, lines,
                                      handle.address(), actualLines.address());
  if (result !== 0 || handle.isNull()) {
    throw new ImportError("Could not compile the filter list.");
  }

  let csp = [];
  let redirects = [];
  let queryRules = [];
  let uriTransforms = [];
  let urlSkips = [];
  let headerRules = [];
  try {
    if (actualLines.value !== lines) {
      throw new ImportError("Could not read the filter list report.");
    }
    const compiled = CosmeticFilters.compile(cosmeticCandidates(bytes, dispositions, lines),
      (pattern, ignoreCase) => compileTextRegex(engine, handle, pattern, ignoreCase));
    for (const line of compiled.acceptedLines) {
      dispositions[line - 1] = IMPORTED;
    }
    for (const line of compiled.limitedLines) {
      dispositions[line - 1] = COSMETIC_LIMIT;
    }
    const scriptlets = ScriptletFilters.compile(cosmeticCandidates(bytes, dispositions, lines), trustedSource);
    for (const line of scriptlets.acceptedLines) {
      dispositions[line - 1] = IMPORTED;
    }
    for (const line of scriptlets.limitedLines) {
      dispositions[line - 1] = COSMETIC_LIMIT;
    }
    const html = HTMLFilters.compile(cosmeticCandidates(bytes, dispositions, lines));
    for (const line of html.acceptedLines) {
      dispositions[line - 1] = IMPORTED;
    }
    for (const line of html.limitedLines) {
      dispositions[line - 1] = COSMETIC_LIMIT;
    }
    csp = compileCsp(engine, bytes, dispositions, lines);
    redirects = compileRedirects(engine, bytes, dispositions, lines);
    queryRules = compileQueryRules(engine, handle, bytes, dispositions, lines);
    uriTransforms = compileURITransforms(engine, bytes, dispositions, lines, trustedSource);
    urlSkips = compileURLSkips(engine, bytes, dispositions, lines, trustedSource);
    headerRules = compileHeaderRules(engine, bytes, dispositions, lines);
    if (archive) {
      for (let index = 0; index < lines; ++index) {
        if (archive.overlay[index]) {
          dispositions[index] = archive.overlay[index];
        }
      }
    }
    const report = makeReport(bytes, dispositions, lines);
    if (archive) {
      report.provenance = archive.provenance;
    }
    report.cosmeticCount = compiled.acceptedLines.length;
    report.scriptletCount = scriptlets.acceptedLines.length;
    report.htmlCount = html.acceptedLines.length;
    report.networkCount = report.accepted - report.cosmeticCount - report.scriptletCount - report.htmlCount;
    report.preview = preview(report);
    return { handle, report, trustedDigest: digest, cosmetics: compiled.cosmetics, scriptlets: scriptlets.rules,
             csp, redirects, queryRules, uriTransforms, urlSkips, headerRules, html: html.index };
  } catch (error) {
    releaseCsp(engine, headerRules);
    releaseCsp(engine, urlSkips);
    releaseCsp(engine, uriTransforms);
    releaseCsp(engine, queryRules);
    releaseCsp(engine, redirects);
    releaseCsp(engine, csp);
    engine.release(handle);
    throw error;
  }
}

function* reportedRules(report, includeCancelled = false) {
  const { bytes, outcomes } = report;
  let start = 0;
  for (let index = 0; index < outcomes.length; ++index) {
    const newline = bytes.indexOf(LF, start);
    const end = newline < 0 ? bytes.length : newline;
    const code = outcomes[index];
    if ((code > IMPORTED && code <= COSMETIC_LIMIT) || (includeCancelled && code === CANCELLED)) {
      const location = report.provenance && report.provenance[index];
      const source = location ? location.source : bytes.subarray(start, end);
      const excerpt = String.fromCharCode.apply(null, source.subarray(0, MAX_EXCERPT_BYTES))
        .replace(/\r$/, "").replace(/[^\x20-\x7E]/g, "?");
      const suffix = source.length > MAX_EXCERPT_BYTES ? "..." : "";
      const prefix = code === CANCELLED ? "Cancelled line " : "Line ";
      const label = location ? "File " + location.path + " line " + location.line : prefix + (index + 1);
      yield label + ": " + REASONS[code] + " | " + excerpt + suffix;
    }
    start = end + 1;
  }
}

function preview(report) {
  if (!report.skipped) {
    return "";
  }
  const examples = [];
  for (const row of reportedRules(report)) {
    examples.push(row);
    if (examples.length === PREVIEW_COUNT) {
      break;
    }
  }
  return examples.join("\n");
}

function safeWrite(file, write) {
  const stream = Cc["@mozilla.org/network/safe-file-output-stream;1"]
    .createInstance(Ci.nsIFileOutputStream);
  stream.init(file, WRITE_TRUNCATE_CREATE, 0o600, 0);
  try {
    write(stream);
    stream.QueryInterface(Ci.nsISafeOutputStream).finish();
  } catch (error) {
    stream.close();
    throw error;
  }
}

function saveList(bytes) {
  safeWrite(storedFile(), stream => {
    const binary = Cc["@mozilla.org/binaryoutputstream;1"]
      .createInstance(Ci.nsIBinaryOutputStream);
    binary.setOutputStream(stream);
    binary.writeByteArray(bytes, bytes.length);
  });
}

function saveReport(file, report) {
  safeWrite(file, stream => {
    function write(text) {
      if (stream.write(text, text.length) !== text.length) {
        throw new ImportError("Incomplete report write.");
      }
    }

    const { outcomes, accepted, skipped, cancelled, controls } = report;
    const ignored = outcomes.length - accepted - skipped - cancelled - controls;
    write("Compatible: " + accepted + "\nSkipped: " + skipped + "\nIgnored: " + ignored + "\n");
    if (cancelled || controls) {
      write("Cancelled by badfilter: " + cancelled + "\nBadfilter directives: " + controls + "\n");
    }
    write("\n");
    let chunk = "";
    for (const row of reportedRules(report, true)) {
      chunk += row + "\n";
      if (chunk.length >= REPORT_CHUNK_BYTES) {
        write(chunk);
        chunk = "";
      }
    }
    if (chunk) {
      write(chunk);
    }
  });
}

var FilterImport = Object.freeze({ storedFile, read, compile, saveList, saveReport, releaseCsp, ImportError });
