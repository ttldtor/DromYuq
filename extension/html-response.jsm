// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["HTMLResponse"];
const { classes: Cc, interfaces: Ci, utils: Cu, results: Cr } = Components;
const { HTMLFilters } = Cu.import("chrome://dromyuq/content/html-filters.jsm?revision=html-head-and-script", {});
const MAX_BYTES = 16 * 1024;
const MAX_CHUNKS = 64;
const MAX_IDS = 64;
const MAX_ELEMENTS = 256;
const MAX_DEPTH = 32;
const HEAD_PREFIX = "<!doctype html><html><head>";
const HEAD_SUFFIX = "</head><body>";
const PREFIX = HEAD_PREFIX + HEAD_SUFFIX;
const SUFFIX = "</body></html>";
const ID = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
const SCRIPT_TEXT = /^[A-Za-z0-9_ -]{1,64}$/;
const MAX_HEAD_ATTRIBUTES = 8;
const HEAD_ATTRIBUTES = {
  meta: new Set(["name", "property", "itemprop", "content", "rel", "href"]),
  link: new Set(["rel", "href", "as", "type", "media", "crossorigin", "referrerpolicy"]),
};

function headElement(bytes, position) {
  const start = /^<(meta|link)(?=[\t\n\f\r />])/i.exec(bytes.slice(position));
  if (!start) return null;
  const tag = start[1].toLowerCase(), attributes = new Map();
  position += start[0].length;
  for (;;) {
    const tail = bytes.slice(position);
    const close = /^[\t\n\f\r ]*\/?>/.exec(tail);
    if (close) {
      if (tag === "meta" && (attributes.get("name") || "").trim().toLowerCase() === "referrer") return null;
      return {tag, attributes, end: position + close[0].length};
    }
    const attribute = /^[\t\n\f\r ]+([A-Za-z][A-Za-z0-9-]{0,31})[\t\n\f\r ]*=[\t\n\f\r ]*/.exec(tail);
    if (!attribute || attributes.size >= MAX_HEAD_ATTRIBUTES) return null;
    const name = attribute[1].toLowerCase();
    const quoted = /^(?:"([^"]{0,256})"|'([^']{0,256})')/.exec(tail.slice(attribute[0].length));
    if (!HEAD_ATTRIBUTES[tag].has(name) || attributes.has(name) || !quoted) return null;
    const value = quoted[1] ?? quoted[2];
    if (/[^\x20-\x7E]|[&<>]/.test(value)) return null;
    attributes.set(name, value);
    position += attribute[0].length + quoted[0].length;
  }
}

function findHeadRemovals(bytes, rules) {
  if (!rules.length || !bytes.startsWith(HEAD_PREFIX)) return null;
  let position = HEAD_PREFIX.length, count = 0;
  const ranges = [];
  while (position < bytes.length) {
    const whitespace = /^[\t\n\f\r ]+/.exec(bytes.slice(position));
    if (whitespace) position += whitespace[0].length;
    if (bytes.startsWith(HEAD_SUFFIX, position)) {
      return ranges.length ? {bodyStart: position + HEAD_SUFFIX.length, ranges, count} : null;
    }
    const element = headElement(bytes, position);
    if (!element || ++count > MAX_ELEMENTS) return null;
    const {tag, attributes, end} = element;
    const content = tag === "meta" ? attributes.get("content") : undefined;
    const href = (attributes.get("rel") || "").toLowerCase() === "preload" ? attributes.get("href") : undefined;
    if (rules.some(rule => (rule.kind === "meta-content" ? content : href)?.includes(rule.value))) {
      ranges.push([position, end]);
    }
    position = end;
  }
  return null;
}

// This deliberately accepts only a small, unambiguous subset of HTML. It never parses or constructs a DOM.
function rewrite(bytes, ids, scriptTexts, scriptIDs, headRules, equalityTexts) {
  try {
    Cu.importGlobalProperties(["TextDecoder"]);
    new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bytes, c => c.charCodeAt(0)));
  } catch (_) { return null; }
  if (!bytes.endsWith(SUFFIX)) return null;
  const emptyHead = bytes.startsWith(PREFIX);
  const head = emptyHead ? null : findHeadRemovals(bytes, headRules);
  if (!head && !emptyHead) return null;
  const end = bytes.length - SUFFIX.length;
  let position = head ? head.bodyStart : PREFIX.length;
  let count = head ? head.count : 0, removalStart = -1;
  let preserveLength = Boolean(head);
  const stack = [], seen = new Set(), ranges = head ? head.ranges : [];
  while (position < end) {
    if (bytes[position] !== "<") {
      const byte = bytes.charCodeAt(position++);
      if (byte === 38 || byte === 0 || (byte < 32 && byte !== 9 && byte !== 10 && byte !== 13) || byte === 127)
        return null;
      continue;
    }
    const tail = bytes.slice(position, end);
    const script = /^<script(?: id="([A-Za-z_][A-Za-z0-9_-]{0,63})")?>/.exec(tail);
    if (script) {
      if (stack.length || ++count > MAX_ELEMENTS) return null;
      const id = script[1];
      if (id && seen.has(id)) return null;
      if (id) seen.add(id);
      const start = position;
      const content = position + script[0].length;
      const next = bytes.indexOf("<", content);
      if (next < 0 || next >= end || !bytes.startsWith("</script>", next)) return null;
      const text = bytes.slice(content, next);
      if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) return null;
      position = next + "</script>".length;
      const equalityMatched = equalityTexts.some(needle => text.includes(needle));
      if (equalityMatched || (id && (ids.has(id) || scriptIDs.has(id))) ||
          scriptTexts.some(needle => text.includes(needle))) {
        ranges.push([start, position]);
      }
      if (equalityMatched) preserveLength = true;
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
  result += bytes.slice(from);
  // HTML ignores leading ASCII spaces before the standards doctype, preserving wire length without DOM nodes.
  return preserveLength ? " ".repeat(bytes.length - result.length) + result : result;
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
    if (!Array.isArray(ids) || !ids.length || ids.length > MAX_IDS) return null;
    const selected = new Set(), scriptIDs = new Set(), scriptTexts = new Set(), headRules = [];
    const equalityTexts = new Set();
    for (const id of ids) {
      if (typeof id === "string" && ID.test(id)) selected.add(id);
      else if (!id || typeof id.value !== "string") return null;
      else if (id.kind === "script-id" && ID.test(id.value)) scriptIDs.add(id.value);
      else if (id.kind === "script-text" && SCRIPT_TEXT.test(id.value)) scriptTexts.add(id.value);
      else if (id.kind === "script-alternation") {
        const alternatives = HTMLFilters.scriptTextAlternatives(id.value);
        if (!alternatives) return null;
        for (const alternative of alternatives) scriptTexts.add(alternative);
      } else if (id.kind === "meta-content" || id.kind === "preload-href") headRules.push(id);
      else if (id.kind === "script-equality-text" && HTMLFilters.scriptEqualityText(id.value)) {
        equalityTexts.add(id.value);
      } else return null;
    }
    const needles = Array.from(scriptTexts);
    const allowFixedLength = (headRules.length || equalityTexts.size) && acceptFixedLengthHTMLRewrite(channel);
    const usableHeadRules = allowFixedLength ? headRules : [];
    const usableEqualityTexts = allowFixedLength ? Array.from(equalityTexts) : [];
    if (!usableHeadRules.length && !usableEqualityTexts.length && !selected.size && !scriptIDs.size && !needles.length) {
      return null;
    }
    return installStream(channel, isCurrent, onReleased, "text/html",
      bytes => rewrite(bytes, selected, needles, scriptIDs, usableHeadRules, usableEqualityTexts));
  } catch (_) { return null; }
}

function acceptRewritableResponse(channel, contentType, extraHeaders = []) {
  try {
    const http = channel.QueryInterface(Ci.nsIHttpChannel);
    if (http.status !== Cr.NS_OK || http.responseStatus !== 200 || http.requestMethod !== "GET" ||
        http.contentType !== contentType || http.contentCharset.toLowerCase() !== "utf-8" ||
        !Number.isSafeInteger(http.contentLength) || http.contentLength <= 0 || http.contentLength > MAX_BYTES ||
        http.getResponseHeader("Content-Length").trim() !== String(http.contentLength)) return false;
    const cache = http.getResponseHeader("Cache-Control").toLowerCase().split(',').map(part => part.trim());
    if (!cache.includes("no-store")) return false;
    for (const name of ["Content-Encoding", "ETag", "Last-Modified", "Digest", "Content-Digest", "Content-MD5",
                        "Content-Range", "Accept-Ranges", "Integrity", ...extraHeaders]) {
      try {
        const value = http.getResponseHeader(name).trim();
        if (value && !(name === "Content-Encoding" && value.toLowerCase() === "identity")) return false;
      } catch (_) { }
    }
    return true;
  } catch (_) { return false; }
}

function acceptJSON(channel) {
  return acceptRewritableResponse(channel, "application/json");
}

function acceptFixedLengthHTMLRewrite(channel) {
  if (!acceptRewritableResponse(channel, "text/html", ["Link", "Refresh"])) return false;
  try {
    const http = channel.QueryInterface(Ci.nsIHttpChannel), lengths = [];
    http.getOriginalResponseHeader("Content-Length", {visitHeader(name, value) { lengths.push(value); }});
    return lengths.length === 1 && lengths[0] === String(http.contentLength);
  } catch (_) {
    return false;
  }
}

function installJSON(channel, plan, isCurrent, onReleased) {
  if (!plan || typeof plan.transform !== "function" || typeof plan.isCurrent !== "function" || !acceptJSON(channel))
    return null;
  return installStream(channel, () => isCurrent() && plan.isCurrent(), onReleased, "application/json", bytes => {
    try {
      Cu.importGlobalProperties(["TextDecoder", "TextEncoder"]);
      const text = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bytes, c => c.charCodeAt(0)));
      const transformed = plan.transform(text);
      if (typeof transformed !== "string") return null;
      const encoded = new TextEncoder().encode(transformed);
      if (encoded.length > bytes.length) return null;
      let output = "";
      for (const byte of encoded) output += String.fromCharCode(byte);
      return output + " ".repeat(bytes.length - encoded.length);
    } catch (_) { return null; }
  });
}

function installStream(channel, isCurrent, onReleased, contentType, transform) {
  try {
    if (typeof isCurrent !== "function" || typeof onReleased !== "function") return null;
    const http = channel.QueryInterface(Ci.nsIHttpChannel);
    let encoding = "";
    try { encoding = http.getResponseHeader("Content-Encoding").trim().toLowerCase(); } catch (_) { }
    if (http.status !== Cr.NS_OK || http.responseStatus !== 200 || http.requestMethod !== "GET" ||
        http.contentType !== contentType || http.contentCharset.toLowerCase() !== "utf-8" ||
        (encoding !== "" && encoding !== "identity") || !Number.isSafeInteger(http.contentLength) ||
        http.contentLength <= 0 || http.contentLength > MAX_BYTES) return null;
    const expected = http.contentLength;
    let original = null, records = [], offset = 0;
    let started = false, stopped = false, invalid = false, fatal = false, readFailed = false;
    const liveCurrent = () => { try { return isCurrent(); } catch (_) { return false; } };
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
            const current = liveCurrent();
            if (started && !invalid && status === Cr.NS_OK && offset === expected && current)
              changed = transform(records.map(record => record.bytes).join(""));
            if (changed !== null && contentType === "application/json" && (!liveCurrent() || invalid)) changed = null;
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

var HTMLResponse = { install, installJSON, acceptJSON };
