// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["FilterActivity"];
Components.utils.importGlobalProperties(["TextDecoder"]);

const RECENT_DECISIONS = 240;
const DISPLAY_BYTES = 512;
const LF = 10;
const decoder = new TextDecoder();

function sourceLines(bytes, provenance = null) {
  const offsets = [0];
  for (let index = 0; index < bytes.length; ++index) {
    if (bytes[index] === LF) offsets.push(index + 1);
  }
  return {bytes, offsets: Uint32Array.from(offsets), provenance};
}

function sourceRule(source, line) {
  if (!source || line < 1 || line > source.offsets.length) return null;
  const location = source.provenance && source.provenance[line - 1];
  const start = source.offsets[line - 1];
  const end = line < source.offsets.length ? source.offsets[line] - 1 : source.bytes.length;
  const bytes = location ? location.source : source.bytes.subarray(start, end);
  const prefix = bytes.subarray(0, DISPLAY_BYTES);
  const text = decoder.decode(prefix).trimEnd() + (prefix.length < bytes.length ? "\u2026" : "");
  return {line: location ? location.line : line, file: location ? location.path : "", text};
}

function create() {
  const pages = new WeakMap();
  const entries = new Array(RECENT_DECISIONS);
  let cursor = 0;

  function pageFor(document) {
    if (!document) return null;
    let page = pages.get(document);
    if (!page) {
      page = {requests: 0, blocked: 0, cosmetic: 0};
      pages.set(document, page);
    }
    return page;
  }

  function observe(document) {
    const page = pageFor(document);
    if (page) ++page.requests;
    return page;
  }

  function record(page, outcome, url, resource, source, rule) {
    if (!page) return;
    if (outcome === "Blocked" || outcome === "Local replacement") ++page.blocked;
    entries[cursor++ % entries.length] = {page, outcome, url, resource, source, rule};
  }

  function recordCosmetic(document, outcome, url, rule) {
    const page = pageFor(document);
    if (!page) return;
    ++page.cosmetic;
    record(page, outcome, url, "element", "Imported", rule);
  }

  function snapshot(document, host, withJournal) {
    const page = document && pages.get(document);
    const result = {host, requests: page ? page.requests : 0, blocked: page ? page.blocked : 0,
      cosmetic: page ? page.cosmetic : 0};
    if (withJournal) {
      result.entries = [];
      for (let offset = 1; page && offset <= Math.min(cursor, entries.length); ++offset) {
        const {page: owner, ...entry} = entries[(cursor - offset) % entries.length];
        if (owner === page) result.entries.push(entry);
      }
    }
    return result;
  }

  return {observe, record, recordCosmetic, snapshot};
}

var FilterActivity = Object.freeze({create, sourceLines, sourceRule});
