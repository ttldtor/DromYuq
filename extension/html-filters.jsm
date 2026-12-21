// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["HTMLFilters"];

const { utils: Cu } = Components;
const { HostnameScopes } = Cu.import("chrome://dromyuq/content/hostname-scopes.jsm", {});

const MAX_SCOPES_PER_RULE = 32;
const MAX_RULES = 256;
const MAX_HOST_PREDICATES = 64;
const SCOPED_ID_RULE = /^([^#]+?)(##\^|#@#\^)#([A-Za-z_][A-Za-z0-9_-]{0,63})$/;
const SCOPED_SCRIPT_ID_RULE = /^([^#]+?)(##\^|#@#\^)script#([A-Za-z_][A-Za-z0-9_-]{0,63})$/;
const SCOPED_SCRIPT_RULE = /^([^#]+?)(##\^|#@#\^)script:has-text\(([A-Za-z0-9_-](?:[A-Za-z0-9_ -]{0,62}[A-Za-z0-9_-])?)\)$/;

function compile(lines) {
  const byHost = new Map();
  const acceptedLines = [];
  let exhausted = false;
  for (const { line, text } of lines) {
    const idMatch = SCOPED_ID_RULE.exec(text);
    const scriptIDMatch = SCOPED_SCRIPT_ID_RULE.exec(text);
    const match = idMatch || scriptIDMatch || SCOPED_SCRIPT_RULE.exec(text);
    if (!match) continue;
    const [, scope, separator, id] = match;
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
      sameHost.push({ id, script: !idMatch && !scriptIDMatch, scriptID: Boolean(scriptIDMatch),
        exception: separator === "#@#^" });
    }
  }

  if (exhausted) return { index: null, acceptedLines: [], limitedLines: acceptedLines };
  return { index: byHost.size ? byHost : null, acceptedLines, limitedLines: [] };
}

function select(index, host) {
  const positive = new Set();
  const negative = new Set();
  for (const key of HostnameScopes.keys(host, false)) {
    for (const rule of index.get(key) || []) {
      const prefix = rule.scriptID ? "script-id:" : rule.script ? "script:" : "id:";
      (rule.exception ? negative : positive).add(prefix + rule.id);
    }
  }
  for (const id of negative) positive.delete(id);
  return positive.size <= MAX_HOST_PREDICATES ? Array.from(positive, value => value.startsWith("id:") ? value.slice(3) :
    value.startsWith("script-id:") ? { kind: "script-id", value: value.slice(10) } :
      { kind: "script-text", value: value.slice(7) }) : [];
}

var HTMLFilters = Object.freeze({ compile, select });
