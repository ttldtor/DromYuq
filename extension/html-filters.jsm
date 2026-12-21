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
const MAX_SCRIPT_EQUALITY_TEXT = 64;
const SCOPED_ID_RULE = /^([^#]+?)(##\^|#@#\^)#([A-Za-z_][A-Za-z0-9_-]{0,63})$/;
const SCOPED_SCRIPT_ID_RULE = /^([^#]+?)(##\^|#@#\^)script#([A-Za-z_][A-Za-z0-9_-]{0,63})$/;
const SCOPED_SCRIPT_RULE = /^([^#]+?)(##\^|#@#\^)script:has-text\(([A-Za-z0-9_-](?:[A-Za-z0-9_ -]{0,62}[A-Za-z0-9_-])?)\)$/;
const SCOPED_SCRIPT_EQUALITY_RULE = /^([^#]+?)(##\^|#@#\^)script:has-text\(([^()]{1,64})\)$/;
const SCRIPT_EQUALITY_TEXT = /^[A-Za-z_$][A-Za-z0-9_$]* *== *[A-Za-z_$][A-Za-z0-9_$]*$/;
const SCOPED_SCRIPT_ALTERNATION = /^([^#]+?)(##\^|#@#\^)script:has-text\(\/([^/]+)\/\)$/;
const SCRIPT_ALTERNATIVE = /^[A-Za-z0-9_]{1,64}$/;
const SCOPED_META_CONTENT_RULE = /^([^#]+?)(##\^|#@#\^)meta\[content\*=(['"])([ -~]{1,64})\3\]$/;
const SCOPED_PRELOAD_HREF_RULE = /^([^#]+?)(##\^|#@#\^)\[rel=(['"])([A-Za-z]{7})\3\]\[href\*=(['"])([ -~]{1,64})\5\]$/;
const entityIndexes = new WeakSet();

function attributeRule(text) {
  const meta = SCOPED_META_CONTENT_RULE.exec(text);
  const preload = meta ? null : SCOPED_PRELOAD_HREF_RULE.exec(text);
  const match = meta || preload;
  if (!match || (preload && preload[4].toLowerCase() !== "preload")) return null;
  const value = meta ? match[4] : match[6];
  // Keep these literals independent of CSS escapes, HTML character references and tag syntax.
  if (/[\\'"&<>]/.test(value)) return null;
  const kind = meta ? "meta-content" : "preload-href";
  // The pinned compiler normalizes quote delimiters but retains attribute-value case for exact exceptions.
  const identity = kind + ":" + (preload ? preload[4] + ":" : "") + value;
  return {scope: match[1], separator: match[2], value, kind, identity};
}

function scriptTextAlternatives(value) {
  if (typeof value !== "string" || value.length > MAX_SCRIPT_ALTERNATIVES * 65 - 1) return null;
  const alternatives = value.split("|");
  return alternatives.length >= 2 && alternatives.length <= MAX_SCRIPT_ALTERNATIVES &&
    alternatives.every(alternative => SCRIPT_ALTERNATIVE.test(alternative)) ? alternatives : null;
}

function scriptEqualityText(value) {
  // Recognize a bounded literal substring; never evaluate the apparent equality expression.
  if (typeof value !== "string" || value.length > MAX_SCRIPT_EQUALITY_TEXT) return false;
  const match = SCRIPT_EQUALITY_TEXT.exec(value);
  return match !== null && match[0] === value;
}

function compile(lines) {
  const byHost = new Map();
  const acceptedLines = [];
  let exhausted = false, hasEntityScopes = false;
  for (const { line, text } of lines) {
    const idMatch = SCOPED_ID_RULE.exec(text);
    const scriptIDMatch = SCOPED_SCRIPT_ID_RULE.exec(text);
    const literalMatch = SCOPED_SCRIPT_RULE.exec(text);
    const equalityCandidate = SCOPED_SCRIPT_EQUALITY_RULE.exec(text);
    const equalityMatch = equalityCandidate && scriptEqualityText(equalityCandidate[3]) ? equalityCandidate : null;
    const match = idMatch || scriptIDMatch || literalMatch || equalityMatch || SCOPED_SCRIPT_ALTERNATION.exec(text);
    const attribute = match ? null : attributeRule(text);
    if (!match && !attribute) continue;
    const scope = match ? match[1] : attribute.scope;
    const separator = match ? match[2] : attribute.separator;
    const value = match ? match[3] : attribute.value;
    const kind = attribute ? attribute.kind :
      idMatch ? "id" : scriptIDMatch ? "script-id" : literalMatch ? "script-text" :
        equalityMatch ? "script-equality-text" : "script-alternation";
    if (kind === "script-alternation" && !scriptTextAlternatives(value)) continue;
    const domains = HostnameScopes.parseDomains(scope, MAX_SCOPES_PER_RULE);
    if (!domains) continue;
    if (domains.limit) {
      exhausted = true;
      acceptedLines.push(line);
      continue;
    }
    const entity = domains.positive.some(host => host.endsWith(HostnameScopes.entitySuffix));
    if (!domains.positive.length || domains.negative.length ||
        (entity && !attribute && kind !== "script-equality-text")) continue;

    acceptedLines.push(line);
    if (acceptedLines.length > MAX_RULES) exhausted = true;
    if (exhausted) continue;
    hasEntityScopes = hasEntityScopes || entity;
    for (const host of domains.positive) {
      let sameHost = byHost.get(host);
      if (!sameHost) {
        sameHost = [];
        byHost.set(host, sameHost);
      }
      sameHost.push({kind, value, identity: attribute ? attribute.identity : undefined,
        exception: separator === "#@#^"});
    }
  }

  if (exhausted) return { index: null, acceptedLines: [], limitedLines: acceptedLines };
  if (hasEntityScopes) entityIndexes.add(byHost);
  return { index: byHost.size ? byHost : null, acceptedLines, limitedLines: [] };
}

function select(index, host) {
  const positive = new Map();
  const negative = new Set();
  for (const key of HostnameScopes.keys(host, entityIndexes.has(index))) {
    for (const rule of index.get(key) || []) {
      const identity = rule.identity || rule.kind + ":" + rule.value;
      if (rule.exception) negative.add(identity);
      else positive.set(identity, rule.kind === "id" ? rule.value : { kind: rule.kind, value: rule.value });
    }
  }
  for (const id of negative) positive.delete(id);
  return positive.size <= MAX_HOST_PREDICATES ? Array.from(positive.values()) : [];
}

var HTMLFilters = Object.freeze({ compile, select, scriptTextAlternatives, scriptEqualityText });
