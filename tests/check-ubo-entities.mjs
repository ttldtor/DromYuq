// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
//
// Linux CI compares the actual pinned uBO parser and URI entity decomposition
// against the Pale Moon entity fixture. Scope selection and exact selector
// exceptions use a narrow adapter. This does not install upstream uBO.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const [matrixPath, referenceRoot, pslPath] = process.argv.slice(2);
assert.ok(matrixPath && referenceRoot && pslPath, "Expected matrix, reference tree and PSL asset paths");
const matrix = JSON.parse(await readFile(matrixPath, "utf8"));
const fixture = matrix.cosmetic_entities;
assert.ok(fixture && !fixture.errors.length && fixture.graceful_exit, "Missing successful entity fixture");
const root = resolve(referenceRoot);
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const parserPath = join(root, "js/static-filtering-parser.js");
const uriPath = join(root, "js/uri-utils.js");
const [pslBytes, parserBytes, uriBytes] = await Promise.all([
  readFile(pslPath), readFile(parserPath), readFile(uriPath),
]);
assert.ok(pslBytes.length > 1000 && pslBytes.length < 8 * 1024 * 1024, "Invalid upstream PSL asset size");
assert.equal(sha(pslBytes), "8d3f2e012bb922778bcdfe833ea2b7e3590ebf7d787587c798eda1cbe6421d2e", "PSL snapshot hash mismatch");
const [{ pslInit }, { AstFilterParser }, uri] = await Promise.all([
  import(pathToFileURL(join(root, "index.js")).href),
  import(pathToFileURL(parserPath).href),
  import(pathToFileURL(uriPath).href),
]);
pslInit(pslBytes.toString("utf8"));
assert.equal(uri.domainFromHostname("sub.example.co.uk"), "example.co.uk");
assert.equal(uri.domainFromHostname("sub.example.com"), "example.com");
const parser = new AstFilterParser();
const rules = fixture.oracle.rules.trim().split("\n").map(rule => {
  parser.parse(rule);
  assert.ok(parser.isCosmeticFilter() && !parser.hasError(), `Pinned uBO rejected entity rule ${rule}`);
  const selector = parser.result.compiled;
  assert.ok(fixture.oracle.selectors.includes(selector), `Unexpected compiled selector ${selector}`);
  const domains = parser.hasOptions() ?
    Array.from(parser.getExtFilterDomainIterator(), domain => ({ ...domain })) : [];
  assert.ok(domains.every(domain => !domain.bad));
  return { rule, selector, exception: parser.result.exception, domains };
});
parser.finish();
assert.equal(rules.length, 6);
assert.deepEqual(rules[0].domains.map(domain => [domain.hn, domain.not]), [["example.*", false]]);
assert.deepEqual(rules[1].domains.map(domain => [domain.hn, domain.not]), [["example.*", true]]);
assert.deepEqual(rules[3].domains.map(domain => [domain.hn, domain.not]), [["sub.example.*", false]]);
assert.equal(rules[5].exception, true);

function selected(rule, hostnames, entities) {
  const matches = domain => (domain.hn.endsWith(".*") ? entities : hostnames).includes(domain.hn);
  const positives = rule.domains.filter(domain => !domain.not);
  // In this fixture, a negated-only domain means generic hiding plus exclusion
  // at that entity. Exact selector exceptions are applied after scope selection.
  return !rule.domains.some(domain => domain.not && matches(domain)) &&
    (!positives.length || positives.some(matches));
}

const rows = fixture.snapshots.map(snapshot => {
  assert.equal(typeof snapshot.host, "string");
  assert.equal(typeof snapshot.active, "boolean");
  const entity = uri.entityFromHostname(snapshot.host);
  const hostnames = uri.decomposeHostname(snapshot.host, []);
  const entities = entity ? uri.decomposeHostname(entity, []) : [];
  const applicable = snapshot.active ? rules.filter(rule => selected(rule, hostnames, entities)) : [];
  const exceptions = new Set(applicable.filter(rule => rule.exception).map(rule => rule.selector));
  const reference = Object.fromEntries(fixture.oracle.selectors.map(selector => [
    selector.slice(1), !exceptions.has(selector) && applicable.some(rule => !rule.exception && rule.selector === selector),
  ]));
  return {
    scenario: snapshot.scenario, host: snapshot.host, active: snapshot.active,
    entity, hostname_suffixes: hostnames, entity_suffixes: entities,
    observed: snapshot.page, reference,
    agrees: Object.keys(reference).length === Object.keys(snapshot.page).length &&
      Object.entries(reference).every(([name, hidden]) => snapshot.page[name] === hidden),
  };
});
assert.equal(rows.length, 8);
fixture.reference = {
  version: "uBlock Origin 1.77.4 source tag",
  method: "upstream cosmetic parser, entityFromHostname and decomposeHostname",
  scope: "Fixture scope selection, negated-only scope and exact selector exception adapter",
  psl_source: "https://raw.githubusercontent.com/publicsuffix/list/19e7f321a5e762802c0604e4f0051acbebd04cbe/public_suffix_list.dat",
  psl_revision: "19e7f321a5e762802c0604e4f0051acbebd04cbe",
  psl_scope: "Reference Node PSL snapshot; Pale Moon uses its own embedded PSL",
  psl_sha256: sha(pslBytes), psl_bytes: pslBytes.length,
  parser_sha256: sha(parserBytes), uri_source_sha256: sha(uriBytes),
  compiled_rules: rules, decisions: rows,
};
const constants = matrix.constant_scriptlet;
assert.ok(constants && !constants.errors.length, "Missing successful constant scriptlet fixture");
const entityDBPath = join(root, "js/static-ext-filtering-db.js");
const { StaticExtFilteringHostnameDB } = await import(pathToFileURL(entityDBPath).href);
const entityDecisions = [];
const previousVapi = globalThis.vAPI;
try {
  globalThis.vAPI = { defer: { create: () => ({ ongoing: () => true }) } };
  const db = new StaticExtFilteringHostnameDB();
  db.store("dromyuq.*", "+entity");
  db.store("except.site.dromyuq.*", "-entity");
  db.store("except.site.dromyuq.*", "+entity");
  db.store("dromyuq.*", "+entityException");
  db.store("except.site.dromyuq.*", "-entityException");
  db.store("broad.site.dromyuq.test", "-");
  const parser = new AstFilterParser();
  for (const [filter, expected] of [
    ["#@#+js(set-constant, __dryqGlobalConstant, true)", ["set-constant", "__dryqGlobalConstant", "true"]],
    ["#@#+js()", []],
  ]) {
    parser.parse(filter);
    assert.ok(parser.isScriptletFilter() && parser.isException() && !parser.hasOptions());
    assert.deepEqual(parser.getScriptletArgs(), expected);
  }
  parser.finish();
  db.store("site.dromyuq.test", "+globalConstant");
  db.store("", "-globalConstant");
  for (const { host, page } of constants.scenarios) {
    if (host === "global.site.dromyuq.test") {
      db.store("", "-");
    }
    const matches = db.retrieveOne(host, uri.domainFromHostname(host));
    assert.equal(page.globalConstant, !!matches.get("globalConstant")?.matches?.length &&
      !matches.get("globalConstant")?.excludeMatches?.length, host + " globalConstant");
    assert.equal(page.globalActivation, false, host + " globalActivation");
    for (const field of ["entity", "entityException"]) {
      const match = matches.get(field);
      const enabled = !!match?.matches?.length && !match?.excludeMatches?.length && !matches.get("")?.excludeMatches?.length;
      assert.equal(page[field], enabled, host + " " + field);
      entityDecisions.push({ host, field, enabled });
    }
  }
} finally {
  if (previousVapi === undefined) {
    delete globalThis.vAPI;
  } else {
    globalThis.vAPI = previousVapi;
  }
}
constants.entityReference = { version: "uBlock Origin 1.77.4 source tag", decisions: entityDecisions };
await writeFile(matrixPath, JSON.stringify(matrix, null, 2) + "\n");
assert.deepEqual(rows.filter(row => !row.agrees), [], "Entity scopes differ from pinned upstream URI decomposition");
console.log(`Matched ${rows.length} cosmetic entity snapshots with pinned upstream parser and URI decomposition.`);
