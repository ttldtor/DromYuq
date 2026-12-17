// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["FilterImport"];

const { classes: Cc, interfaces: Ci, utils: Cu } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
const { CosmeticFilters } = Cu.import("chrome://dromyuq/content/cosmetic.jsm", {});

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

function compile(engine, bytes) {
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
    const report = makeReport(bytes, dispositions, lines);
    report.cosmeticCount = compiled.acceptedLines.length;
    report.networkCount = report.accepted - report.cosmeticCount;
    report.preview = preview(report);
    return { handle, report, cosmetics: compiled.cosmetics };
  } catch (error) {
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
      const excerptEnd = Math.min(end, start + MAX_EXCERPT_BYTES);
      const excerpt = String.fromCharCode.apply(null, bytes.subarray(start, excerptEnd))
        .replace(/\r$/, "").replace(/[^\x20-\x7E]/g, "?");
      const suffix = excerptEnd < end ? "..." : "";
      const prefix = code === CANCELLED ? "Cancelled line " : "Line ";
      yield prefix + (index + 1) + ": " + REASONS[code] + " | " + excerpt + suffix;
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

var FilterImport = Object.freeze({ storedFile, read, compile, saveList, saveReport, ImportError });
