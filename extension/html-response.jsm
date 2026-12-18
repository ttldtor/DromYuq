// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["HTMLResponse"];
const { classes: Cc, interfaces: Ci, utils: Cu, results: Cr } = Components;
const MAX_BYTES = 16 * 1024;
const MAX_CHUNKS = 64;
const MAX_IDS = 64;
const MAX_ELEMENTS = 256;
const MAX_DEPTH = 32;
const PREFIX = "<!doctype html><html><head></head><body>";
const SUFFIX = "</body></html>";
const ID = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
const SCRIPT_TEXT = /^[A-Za-z0-9_ -]{1,64}$/;

// This deliberately accepts only a small, unambiguous subset of HTML. It never parses or constructs a DOM.
function rewrite(bytes, ids, scriptTexts) {
  try {
    Cu.importGlobalProperties(["TextDecoder"]);
    new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bytes, c => c.charCodeAt(0)));
  } catch (_) { return null; }
  if (!bytes.startsWith(PREFIX) || !bytes.endsWith(SUFFIX)) return null;
  const end = bytes.length - SUFFIX.length;
  let position = PREFIX.length, count = 0, removalStart = -1;
  const stack = [], seen = new Set(), ranges = [];
  while (position < end) {
    if (bytes[position] !== "<") {
      const byte = bytes.charCodeAt(position++);
      if (byte === 38 || byte === 0 || (byte < 32 && byte !== 9 && byte !== 10 && byte !== 13) || byte === 127)
        return null;
      continue;
    }
    const tail = bytes.slice(position, end);
    if (tail.startsWith("<script>")) {
      if (stack.length || ++count > MAX_ELEMENTS) return null;
      const start = position;
      const content = position + "<script>".length;
      const next = bytes.indexOf("<", content);
      if (next < 0 || next >= end || !bytes.startsWith("</script>", next)) return null;
      const text = bytes.slice(content, next);
      if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) return null;
      position = next + "</script>".length;
      if (scriptTexts.some(needle => text.includes(needle))) ranges.push([start, position]);
      continue;
    }
    const close = /^<\/(div|span)>/.exec(tail);
    if (close) {
      const current = stack.pop();
      if (!current || current.tag !== close[1]) return null;
      position += close[0].length;
      if (current.remove && removalStart === current.start) {
        ranges.push([removalStart, position]);
        removalStart = -1;
      }
      continue;
    }
    const open = /^<(div|span)(?: id="([A-Za-z_][A-Za-z0-9_-]{0,63})")?>/.exec(tail);
    if (!open || ++count > MAX_ELEMENTS || stack.length >= MAX_DEPTH ||
        (stack.length && stack[stack.length - 1].tag === "span" && open[1] !== "span")) return null;
    const id = open[2];
    if (id && seen.has(id)) return null;
    if (id) seen.add(id);
    const remove = !!id && ids.has(id);
    if (remove && removalStart === -1) removalStart = position;
    stack.push({ tag: open[1], start: position, remove });
    position += open[0].length;
  }
  if (stack.length || !ranges.length) return null;
  let result = "", from = 0;
  for (const [begin, finish] of ranges) {
    result += bytes.slice(from, begin);
    from = finish;
  }
  return result + bytes.slice(from);
}

function inputFor(bytes) {
  const storage = Cc["@mozilla.org/storagestream;1"].createInstance(Ci.nsIStorageStream);
  storage.init(4096, bytes.length, null);
  const output = Cc["@mozilla.org/binaryoutputstream;1"].createInstance(Ci.nsIBinaryOutputStream);
  output.setOutputStream(storage.getOutputStream(0));
  try { output.writeBytes(bytes, bytes.length); } finally { output.close(); }
  return storage.newInputStream(0);
}

// A null return means no listener was installed and onReleased is not called.
function install(channel, ids, isCurrent, onReleased) {
  try {
    if (!Array.isArray(ids) || !ids.length || ids.length > MAX_IDS ||
        ids.some(id => typeof id === "string" ? !ID.test(id) : !id || id.kind !== "script-text" ||
          typeof id.value !== "string" || !SCRIPT_TEXT.test(id.value)) ||
        typeof isCurrent !== "function" || typeof onReleased !== "function") return null;
    const selected = new Set(ids.filter(id => typeof id === "string"));
    const scriptTexts = ids.filter(id => typeof id !== "string").map(id => id.value);
    const http = channel.QueryInterface(Ci.nsIHttpChannel);
    let encoding = "";
    try { encoding = http.getResponseHeader("Content-Encoding").trim().toLowerCase(); } catch (_) { }
    if (http.status !== Cr.NS_OK || http.responseStatus !== 200 || http.requestMethod !== "GET" ||
        http.contentType !== "text/html" || http.contentCharset.toLowerCase() !== "utf-8" ||
        (encoding !== "" && encoding !== "identity") || !Number.isSafeInteger(http.contentLength) ||
        http.contentLength <= 0 || http.contentLength > MAX_BYTES) return null;
    const expected = http.contentLength;
    let original = null, records = [], offset = 0;
    let started = false, stopped = false, invalid = false, fatal = false, readFailed = false;
    let downstreamStatus = Cr.NS_OK;
    const active = request => {
      // A downstream callback can already have released the listener through STOP.
      if (!original) return false;
      const status = request.QueryInterface(Ci.nsIRequest).status;
      if (!Components.isSuccessCode(status)) downstreamStatus = status;
      return Components.isSuccessCode(downstreamStatus);
    };
    const forward = (record, bytes = record.bytes) => {
      if (!active(record.request)) return;
      original.onDataAvailable(record.request, record.context, inputFor(bytes), record.offset, record.count);
      active(record.request);
    };
    const flush = () => {
      const held = records;
      records = [];
      for (const record of held) {
        if (!active(record.request)) break;
        forward(record);
      }
    };
    const listener = {
      QueryInterface(iid) {
        if (iid.equals(Ci.nsISupports) || iid.equals(Ci.nsIStreamListener) || iid.equals(Ci.nsIRequestObserver))
          return this;
        throw Cr.NS_ERROR_NO_INTERFACE;
      },
      invalidate() { invalid = true; },
      onStartRequest(request, context) {
        if (started || stopped) throw Cr.NS_ERROR_UNEXPECTED;
        started = true;
        try { original.onStartRequest(request, context); } catch (error) { fatal = true; throw error; }
      },
      onDataAvailable(request, context, input, position, count) {
        if (!started || stopped || fatal) throw Cr.NS_ERROR_UNEXPECTED;
        if (invalid || position !== offset || !Number.isSafeInteger(count) || count <= 0 ||
            count > expected - offset || records.length >= MAX_CHUNKS) {
          invalid = true;
          try {
            flush();
            if (active(request)) {
              original.onDataAvailable(request, context, input, position, count);
              active(request);
            }
          }
          catch (error) { fatal = true; throw error; }
          return;
        }
        try {
          const reader = Cc["@mozilla.org/binaryinputstream;1"].createInstance(Ci.nsIBinaryInputStream);
          reader.setInputStream(input);
          const bytes = reader.readBytes(count);
          if (bytes.length !== count) throw Cr.NS_ERROR_FAILURE;
          records.push({ request, context, offset: position, count, bytes });
          offset += count;
        } catch (error) { fatal = readFailed = true; throw error; }
      },
      onStopRequest(request, context, status) {
        if (stopped) return;
        stopped = true;
        let finalStatus = status;
        try {
          if ((status >>> 0) === (Cr.NS_BINDING_ABORTED >>> 0)) {
            records = [];
          } else if (!fatal) {
            let changed = null;
            let current = false;
            try { current = isCurrent(); } catch (_) { }
            if (started && !invalid && status === Cr.NS_OK && offset === expected && current)
              changed = rewrite(records.map(record => record.bytes).join(""), selected, scriptTexts);
            if (changed !== null) {
              const record = records[0];
              records = [];
              forward({ request: record.request, context: record.context, offset: 0, count: changed.length }, changed);
            } else {
              flush();
            }
          } else if (readFailed) {
            flush();
          }
        } catch (_) { fatal = true; }
        finally {
          if (fatal && status === Cr.NS_OK) finalStatus = Cr.NS_ERROR_FAILURE;
          else if (status === Cr.NS_OK && !Components.isSuccessCode(downstreamStatus)) finalStatus = downstreamStatus;
          try { original.onStopRequest(request, context, finalStatus); } catch (_) { }
          records = [];
          original = null;
          try { onReleased(); } catch (_) { }
          onReleased = null;
          isCurrent = null;
        }
      },
    };
    original = http.QueryInterface(Ci.nsITraceableChannel).setNewListener(listener);
    return { invalidate: () => listener.invalidate() };
  } catch (_) { return null; }
}

var HTMLResponse = { install };
