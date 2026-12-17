// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
//
// The Linux CI step passes the Pale Moon matrix and the entry point of uBO
// Core built from the uBlock Origin 1.77.4 source tag. The script
// fails on a network decision mismatch and adds the observed results to the
// matrix. The reference package is never included in the add-on.

import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [matrixPath, packagePath] = process.argv.slice(2);
const matrix = JSON.parse(await readFile(matrixPath, "utf8"));
const fixture = matrix.network_patterns;
const page = fixture.scenarios.find(scenario => scenario.scenario === "after-import").page;
const { pslInit, StaticNetFilteringEngine } = await import(pathToFileURL(resolve(packagePath)).href);
const engine = await StaticNetFilteringEngine.create({ noPSL: true });

try {
  // The fixture uses .test hostnames and loopback addresses only.
  pslInit("test\n");
  await engine.useLists([{ name: "DromYuq loopback fixture", raw: fixture.oracle.rules }]);
  const decisions = fixture.oracle.requests.map(request => {
    const decision = engine.matchRequest({
      originURL: fixture.oracle.origin,
      url: request.url,
      type: request.image ? "image" : "script",
    });
    const blocked = decision === 1;
    return { name: request.name, decision, blocked, agrees: blocked === !page[request.name].loaded };
  });
  fixture.reference = { version: "uBlock Origin 1.77.4 source tag", decisions };

  const resources = matrix.resource_type_filter;
  const resourcePage = resources.scenarios.find(scenario => scenario.scenario === "after-import").page;
  await engine.useLists([{ name: "DromYuq resource-type fixture", raw: resources.oracle.rules }]);
  const resourceDecisions = resources.oracle.requests.map(request => {
    const decision = engine.matchRequest({ originURL: resources.oracle.origin, url: request.url, type: request.type });
    const blocked = decision === 1;
    return { name: request.name, decision, blocked, agrees: blocked === !resourcePage[request.name] };
  });
  resources.reference = { version: fixture.reference.version, decisions: resourceDecisions };

  const sourceFixture = matrix.source_domain_filter;
  await engine.useLists([{ name: "DromYuq source-domain fixture", raw: sourceFixture.oracle.rules }]);
  const sourceDecisions = sourceFixture.scenarios
    .filter(scenario => scenario.scenario === "after-import")
    .map(scenario => {
      const decision = engine.matchRequest({
        originURL: scenario.document_url,
        url: sourceFixture.oracle.url,
        type: "script",
      });
      const blocked = decision === 1;
      return { name: scenario.document_host, decision, blocked, agrees: blocked === !scenario.page.script.loaded };
    });
  sourceFixture.reference = { version: fixture.reference.version, decisions: sourceDecisions };

  const partyFixture = matrix.party_alias_filter;
  await engine.useLists([{ name: "DromYuq party-alias fixture", raw: partyFixture.oracle.rules }]);
  const partyDecisions = partyFixture.scenarios
    .filter(scenario => scenario.scenario === "after-import")
    .flatMap(scenario => scenario.requests.map(request => {
      const decision = engine.matchRequest({ originURL: scenario.origin, url: request.url, type: "script" });
      const blocked = decision === 1;
      return { name: `${scenario.party}/${request.name}`, decision, blocked,
        agrees: blocked === !scenario.page[request.name].loaded };
    }));
  partyFixture.reference = { version: fixture.reference.version, decisions: partyDecisions };

  const dynamicFixture = matrix.dynamic_rules;
  const { default: HostRules } = await import(new URL(
    "./js/dynamic-net-filtering.js", pathToFileURL(resolve(packagePath))).href);
  const hostRules = new HostRules();
  hostRules.fromString(dynamicFixture.oracle.dynamic);
  await engine.useLists([{ name: "DromYuq dynamic fixture static rules", raw: dynamicFixture.oracle.static }]);
  const dynamicDecisions = dynamicFixture.scenarios.flatMap(scenario =>
    scenario.requests.map(request => {
      const source = new URL(scenario.origin).hostname;
      const destination = new URL(request.url).hostname;
      const type = request.image ? "image" : "script";
      const dynamicDecision = hostRules.evaluateCellZY(source, destination, type);
      const decision = dynamicDecision === 0 || dynamicDecision === 3
        ? engine.matchRequest({ originURL: scenario.origin, url: request.url, type })
        : dynamicDecision;
      const blocked = decision === 1;
      const page = request.name === "frame" ? scenario.page : scenario.page[request.name];
      return { name: `${scenario.scenario}/${request.name}`, decision, blocked, agrees: blocked === !page.loaded };
    }));
  dynamicFixture.reference = { version: fixture.reference.version, decisions: dynamicDecisions };

  const urlFixture = matrix.dynamic_url_rules;
  const { default: URLRules } = await import(new URL(
    "./js/url-net-filtering.js", pathToFileURL(resolve(packagePath))).href);
  const urlRules = new URLRules();
  urlRules.fromString(urlFixture.oracle.url);
  const urlHostRules = new HostRules();
  urlHostRules.fromString(urlFixture.oracle.hostname);
  await engine.useLists([{ name: "DromYuq dynamic URL fixture static rules", raw: urlFixture.oracle.static }]);
  const urlDecisions = urlFixture.scenarios.flatMap(scenario =>
    scenario.requests.map(request => {
      const source = new URL(scenario.origin).hostname;
      const destination = new URL(request.url).hostname;
      const type = request.image ? "image" : "script";
      const urlDecision = scenario.scenario === "baseline" ? 0 : urlRules.evaluateZ(source, request.url, type);
      const hostDecision = urlDecision === 0 ? urlHostRules.evaluateCellZY(source, destination, type) : 0;
      const effective = urlDecision || hostDecision;
      const decision = effective === 0 || effective === 3
        ? engine.matchRequest({ originURL: scenario.origin, url: request.url, type }) : effective;
      const blocked = decision === 1;
      return { name: `${scenario.scenario}/${scenario.source}/${request.name}`, urlDecision,
        hostDecision, decision, blocked, agrees: blocked === !scenario.page[request.name].loaded };
    }));
  urlFixture.reference = { version: fixture.reference.version, decisions: urlDecisions };

  const badfilterCases = JSON.parse(await readFile(new URL("./fixtures/badfilter-oracle.json", import.meta.url), "utf8"));
  assert.equal(badfilterCases.reference, fixture.reference.version);
  const badfilterDecisions = [];
  for (const test of badfilterCases.cases) {
    await engine.useLists([{ name: `DromYuq badfilter ${test.name}`, raw: test.rules.join("\n") + "\n" }]);
    for (const [index, request] of test.requests.entries()) {
      const { expected, ...query } = request;
      const decision = engine.matchRequest(query);
      badfilterDecisions.push({ name: test.name, request: index, expected, decision, agrees: decision === expected });
    }
  }
  matrix.badfilter_oracle = { version: fixture.reference.version, decisions: badfilterDecisions };
  await writeFile(matrixPath, JSON.stringify(matrix, null, 2) + "\n");
  const mismatches = [...decisions, ...resourceDecisions, ...sourceDecisions, ...partyDecisions,
    ...dynamicDecisions, ...urlDecisions]
    .filter(item => !item.agrees).map(item => item.name);
  assert.deepEqual(mismatches, [], "Network differences between DromYuq and uBlock Origin");
  assert.deepEqual(badfilterDecisions.filter(item => !item.agrees), [], "Unexpected uBlock Origin badfilter behavior");
  console.log(`Matched uBlock Origin network decisions for ${decisions.length} URL patterns, ${resourceDecisions.length} resource cases and ${sourceDecisions.length} source domains.`);
  console.log(`Matched uBlock Origin network decisions for ${partyDecisions.length} party cases and ${dynamicDecisions.length} dynamic requests.`);
  console.log(`Matched uBlock Origin network decisions for ${urlDecisions.length} dynamic URL requests.`);
  console.log(`Matched uBlock Origin decisions for ${badfilterCases.cases.length} badfilter cases (${badfilterDecisions.length} requests).`);
} finally {
  await StaticNetFilteringEngine.release();
}
