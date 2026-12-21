// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["HTMLFilters"];

const { utils: Cu } = Components;
const { HostnameScopes } = Cu.import("chrome://dromyuq/content/hostname-scopes.jsm", {});

const MAX_SCOPES_PER_RULE = 32;
const MAX_RULES = 256;
const MAX_HOST_PREDICATES = 64;
const MAX_SCRIPT_ALTERNATIVES = 4;
const SCOPED_ID_RULE = /^([^#]+?)(##\^|#@#\^)#([A-Za-z_][A-Za-z0-9_-]{0,63})$/;
const SCOPED_SCRIPT_ID_RULE = /^([^#]+?)(##\^|#@#\^)script#([A-Za-z_][A-Za-z0-9_-]{0,63})$/;
const SCOPED_SCRIPT_RULE = /^([^#]+?)(##\^|#@#\^)script:has-text\(([A-Za-z0-9_-](?:[A-Za-z0-9_ -]{0,62}[A-Za-z0-9_-])?)\)$/;
const SCOPED_SCRIPT_ALTERNATION = /^([^#]+?)(##\^|#@#\^)script:has-text\(\/([^/]+)\/\)$/;
const SCRIPT_ALTERNATIVE = /^[A-Za-z0-9_]{1,64}$/;

function scriptTextAlternatives(value) {
  if (typeof value !== "string" || value.length > MAX_SCRIPT_ALTERNATIVES * 65 - 1) return null;
  const alternatives = value.split("|");
  return alternatives.length >= 2 && alternatives.length <= MAX_SCRIPT_ALTERNATIVES &&
    alternatives.every(alternative => SCRIPT_ALTERNATIVE.test(alternative)) ? alternatives : null;
}

function compile(lines) {
  const byHost = new Map();
  const acceptedLines = [];
  let exhausted = false;
  for (const { line, text } of lines) {
    const idMatch = SCOPED_ID_RULE.exec(text);
    const scriptIDMatch = SCOPED_SCRIPT_ID_RULE.exec(text);
    const literalMatch = SCOPED_SCRIPT_RULE.exec(text);
    const match = idMatch || scriptIDMatch || literalMatch || SCOPED_SCRIPT_ALTERNATION.exec(text);
    if (!match) continue;
    const [, scope, separator, value] = match;
    const kind = idMatch ? "id" : scriptIDMatch ? "script-id" : literalMatch ? "script-text" : "script-alternation";
    if (kind === "script-alternation" && !scriptTextAlternatives(value)) continue;
    const domains = HostnameScopes.parseDomains(scope, MAX_SCOPES_PER_RULE);
    if (!domains) continue;
    if (domains.limit) {
      exhausted = true;
      acceptedLines.push(line);
      continue;
    }
    if (!domains.positive.length || domains.negative.length ||
        domains.positive.some(host => host.endsWith(HostnameScopes.entitySuffix))) continue;

    acceptedLines.push(line);
    if (acceptedLines.length > MAX_RULES) exhausted = true;
    if (exhausted) continue;
    for (const host of domains.positive) {
      let sameHost = byHost.get(host);
      if (!sameHost) {
        sameHost = [];
        byHost.set(host, sameHost);
      }
      sameHost.push({ kind, value, exception: separator === "#@#^" });
    }
  }

  if (exhausted) return { index: null, acceptedLines: [], limitedLines: acceptedLines };
  return { index: byHost.size ? byHost : null, acceptedLines, limitedLines: [] };
}

function select(index, host) {
  const positive = new Map();
  const negative = new Set();
  for (const key of HostnameScopes.keys(host, false)) {
    for (const rule of index.get(key) || []) {
      const identity = rule.kind + ":" + rule.value;
      if (rule.exception) negative.add(identity);
      else positive.set(identity, rule.kind === "id" ? rule.value : { kind: rule.kind, value: rule.value });
    }
  }
  for (const id of negative) positive.delete(id);
  return positive.size <= MAX_HOST_PREDICATES ? Array.from(positive.values()) : [];
}

var HTMLFilters = Object.freeze({ compile, select, scriptTextAlternatives });
