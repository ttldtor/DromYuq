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

async function checkReferenceCases(engine, name, version) {
  const cases = JSON.parse(await readFile(new URL(`./fixtures/${name}-oracle.json`, import.meta.url), "utf8"));
  assert.equal(cases.reference, version);
  const decisions = [];
  for (const test of cases.cases) {
    await engine.useLists([{ name: `DromYuq ${name} ${test.name}`, raw: test.rules.join("\n") + "\n" }]);
    for (const [index, request] of test.requests.entries()) {
      const { expected, ...query } = request;
      const decision = engine.matchRequest(query);
      decisions.push({ name: test.name, request: index, expected, decision, agrees: decision === expected });
    }
  }
  return { version, decisions };
}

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

  const auxiliary = matrix.dynamic_auxiliary_resources;
  if (auxiliary) {
    assert.deepEqual(auxiliary.errors, []);
    assert.equal(auxiliary.scenarios.length, 12);
    const requestTypes = {
      object: {object: "object", embed: "object", image: "image", frame: "sub_frame"},
      ping: {ping: "ping", beacon: "ping", fetch: "xmlhttprequest"},
      other: {prefetch: "other", fetch: "xmlhttprequest"},
    };
    const observed = [];
    for (const row of auxiliary.scenarios) {
      const [, prefix] = row.rule.trim().split(/\s+/);
      const endpoint = new URL(prefix);
      const originURL = endpoint.origin;
      const rules = new URLRules();
      rules.fromString(row.rule);
      const staticRules = row.action === "allow" || row.action === "noop"
        ? endpoint.pathname + "?*$" + row.resource + "\n" : "";
      await engine.useLists([{name: "DromYuq dynamic auxiliary fixture", raw: staticRules}]);
      for (const [name, type] of Object.entries(requestTypes[row.resource])) {
        const url = prefix + name;
        const dynamicDecision = rules.evaluateZ(endpoint.hostname, url, type);
        const decision = dynamicDecision === 0 || dynamicDecision === 3
          ? engine.matchRequest({originURL, url, type}) : dynamicDecision;
        const allowed = decision !== 1;
        assert.equal(allowed, row.requested.includes(name), row.resource + "/" + row.action + "/" + name);
        observed.push({resource: row.resource, action: row.action, name, type, dynamicDecision, allowed});
      }
    }
    assert.equal(observed.length, 36);
    auxiliary.reference = {version: fixture.reference.version, decisions: observed};
  }

  const dynamicPopups = matrix.popup_site_switch;
  const popupDynamicCases = dynamicPopups.scenarios.filter(row =>
    ["popup-url-block", "generic-url-block", "generic-url-allow", "host-allow", "popup-noop"].includes(row.scenario));
  assert.equal(popupDynamicCases.length, 5);
  dynamicPopups.reference = { version: fixture.reference.version, decisions: [] };
  for (const row of popupDynamicCases) {
    await engine.useLists([{ name: row.scenario, raw: row.imported ? dynamicPopups.oracleRules : "" }]);
    const url = new URLRules();
    const hosts = new HostRules();
    url.fromString(row.dynamic);
    hosts.fromString(row.dynamic);
    const source = new URL(row.origin).hostname;
    const target = new URL(row.target).hostname;
    const urlDecision = url.evaluateZ(source, row.target, "popup");
    const hostDecision = hosts.evaluateCellZY(source, target, "popup");
    const allowed = urlDecision === 2 || hostDecision === 2;
    const blocked = urlDecision === 1 && url.type === "popup" || !allowed &&
      engine.matchRequest({ originURL: row.origin, url: row.target, type: "popup" }) === 1;
    assert.equal(blocked, row.expectedDirectBlocked, row.scenario);
    dynamicPopups.reference.decisions.push({ name: row.scenario, blocked, urlDecision, hostDecision });
  }

  const inlineScripts = matrix.no_scripting;
  await engine.useLists([{ name: "DromYuq inline script", raw: inlineScripts.inlineScriptRules }]);
  const inlineCases = inlineScripts.scenarios.filter(row => row.scenario.startsWith("inline-"));
  assert.equal(inlineCases.length, 2);
  const inlineDecisions = inlineCases.flatMap(row => Object.entries(row.documents).map(([role, url]) => {
    const decision = engine.matchRequest({ originURL: url, url, type: "inline-script" });
    const executed = row.assets.some(([actualRole, kind]) => actualRole === role && kind === "inline");
    assert.equal(decision !== 1, executed, row.scenario + " " + role);
    return { scenario: row.scenario, role, decision, executed };
  }));
  inlineScripts.inlineReference = { version: fixture.reference.version, decisions: inlineDecisions };

  const inlineFonts = matrix.inline_font;
  const inlineFontCases = inlineFonts.scenarios.filter(row => row.rules);
  assert.equal(inlineFontCases.length, 2);
  inlineFonts.reference = { version: fixture.reference.version, decisions: [] };
  for (const row of inlineFontCases) {
    await engine.useLists([{ name: row.scenario, raw: row.rules }]);
    const decision = engine.matchRequest({ originURL: row.url, url: row.url, type: "inline-font" });
    assert.equal(decision !== 1, row.page.inline, row.scenario);
    inlineFonts.reference.decisions.push({ scenario: row.scenario, decision, loaded: row.page.inline });
  }

  const allRules = [
    "||target.test/all^$all",
    "|http://target.test/excluded?$all,~script,~inline-font",
    "||target.test/typed^$all",
    "||target.test/typed^$script,badfilter",
    "||target.test/typed^$popup,badfilter",
    "||target.test/common^$all",
    "||target.test/common^$badfilter",
  ];
  await engine.useLists([{ name: "DromYuq explicit all-resource atoms", raw: allRules.join("\n") + "\n" }]);
  const allRequests = [
    ["all", "script", 1], ["all", "popup", 1], ["all", "main_frame", 1], ["all", "inline-script", 1],
    ["all", "inline-font", 1], ["all", "generichide", 0],
    ["excluded", "script", 0], ["excluded", "inline-font", 0], ["excluded", "main_frame", 1],
    ["typed", "script", 1], ["typed", "popup", 0], ["common", "script", 0], ["common", "popup", 1],
  ];
  matrix.allResourceReference = { version: fixture.reference.version, decisions: allRequests.map(([path, type, expected]) => {
    const url = "http://target.test/" + path + "?q";
    const decision = engine.matchRequest({ originURL: "http://target.test/", url, type });
    assert.equal(decision, expected, path + " " + type);
    return { path, type, expected, decision };
  }) };

  const regexFixture = matrix.regex_import;
  await engine.useLists([{ name: "DromYuq regular expression fixtures", raw: regexFixture.oracle.rules }]);
  const regexDecisions = regexFixture.oracle.requests.filter(request => request.name !== "unsupported")
    .map(request => {
      const decision = engine.matchRequest({
        originURL: regexFixture.oracle.origin, url: request.url, type: request.image ? "image" : "script",
      });
      const blocked = decision === 1;
      return { name: request.name, decision, blocked, agrees: blocked === !regexFixture.page[request.name].loaded };
    });
  regexFixture.reference = { version: fixture.reference.version, decisions: regexDecisions };

  const objects = matrix.object_resource;
  const objectDecisions = [];
  for (const { scenario, oracle, requested } of objects.scenarios) {
    await engine.useLists([{ name: `DromYuq ${scenario}`, raw: oracle.rules || "\n" }]);
    for (const { name, url, type } of oracle.requests) {
      const decision = engine.matchRequest({ originURL: oracle.origin, url, type });
      const blocked = decision === 1;
      objectDecisions.push({ name: `${scenario}/${name}`, decision, blocked, agrees: blocked === !requested.includes(name) });
    }
  }
  objects.reference = { version: fixture.reference.version, decisions: objectDecisions };

  const pings = matrix.ping_resource;
  const pingDecisions = [];
  for (const { scenario, oracle, requested } of pings.scenarios) {
    await engine.useLists([{ name: `DromYuq ${scenario}`, raw: oracle.rules || "\n" }]);
    for (const { name, url, type } of oracle.requests) {
      const decision = engine.matchRequest({ originURL: oracle.origin, url, type });
      const blocked = decision === 1;
      pingDecisions.push({ name: `${scenario}/${name}`, decision, blocked, agrees: blocked === !requested.includes(name) });
    }
  }
  pings.reference = { version: fixture.reference.version, decisions: pingDecisions };

  const websockets = matrix.websocket_resource;
  const websocketDecisions = [];
  for (const { scenario, oracle, requested } of websockets.scenarios) {
    await engine.useLists([{ name: `DromYuq ${scenario}`, raw: oracle.rules || "\n" }]);
    const socketURLRules = new URLRules();
    socketURLRules.fromString(oracle.dynamic || "");
    for (const { name, url, type } of oracle.requests) {
      const dynamicDecision = socketURLRules.evaluateZ(new URL(oracle.origin).hostname, url, type);
      const decision = dynamicDecision === 0 || dynamicDecision === 3
        ? engine.matchRequest({ originURL: oracle.origin, url, type })
        : dynamicDecision;
      const blocked = decision === 1;
      websocketDecisions.push({ name: `${scenario}/${name}`, decision, blocked,
        agrees: blocked === !requested.includes(name) });
    }
  }
  websockets.reference = { version: fixture.reference.version, decisions: websocketDecisions };

  const scopedRequests = matrix.scoped_request_types;
  const scopedDecisions = [];
  for (const { host, oracle, requested } of scopedRequests.scenarios) {
    await engine.useLists([{ name: host, raw: oracle.rules }]);
    for (const { name, url } of oracle.requests) {
      const decision = engine.matchRequest({ originURL: oracle.origin, url, type: "xmlhttprequest" });
      scopedDecisions.push({ name: host + "/" + name, decision, agrees: (decision === 1) === !requested.includes(name) });
    }
  }
  scopedRequests.reference = { version: fixture.reference.version, decisions: scopedDecisions };

  const popups = matrix.popup_filter;
  await engine.useLists([{ name: "DromYuq popup regex", raw: popups.oracleRules }]);
  const popupDecisions = popups.oracleRequests.map(({ name, url, observed }) => {
    const decision = engine.matchRequest({ originURL: popups.oracleOrigin, url, type: "popup" });
    return { name, decision, agrees: (decision !== 1) === observed };
  });
  popups.reference = { version: fixture.reference.version, decisions: popupDecisions };

  const pruning = matrix.query_prune;
  assert.ok(pruning && !pruning.errors.length, "Missing successful query-pruning fixture");
  const referencePackage = pathToFileURL(resolve(packagePath));
  const { default: staticEngine } = await import(new URL("./js/static-net-filtering.js", referencePackage).href);
  const { FilteringContext } = await import(new URL("./js/filtering-context.js", referencePackage).href);
  await engine.useLists([{ name: "DromYuq query modifier fixture", raw: pruning.oracle.rules }]);
  const pruningDecisions = pruning.oracle.requests.filter(request => request.method === "GET").map(request => {
    const context = new FilteringContext();
    context.setURL(request.url);
    context.setType("xmlhttprequest");
    context.setDocOriginFromURL(pruning.oracle.origin);
    const blocked = staticEngine.matchRequest(context) === 1;
    if (!blocked) {
      staticEngine.filterQuery(context);
    }
    const query = blocked ? null : new URL(context.redirectURL || request.url).search.slice(1);
    return { name: request.name, query, agrees: query === pruning.page[request.name] };
  });
  assert.equal(pruningDecisions.length, 16);
  pruning.reference = { version: fixture.reference.version, decisions: pruningDecisions };

  const literals = matrix.literal_patterns;
  assert.ok(literals && !literals.errors.length, "Missing successful URL punctuation fixture");
  await engine.useLists([{ name: "DromYuq URL punctuation fixture", raw: literals.oracle.rules }]);
  const literalDecisions = literals.oracle.requests.map(({ name, url }) => {
    const decision = engine.matchRequest({ originURL: literals.oracle.origin, url, type: "script" });
    return { name, decision, agrees: (decision !== 1) === literals.page[name] };
  });
  assert.equal(literalDecisions.length, 24);
  literals.reference = { version: fixture.reference.version, decisions: literalDecisions };

  const headers = matrix.header_filter;
  assert.ok(headers && !headers.errors.length, "Missing successful response header fixture");
  const headerURLRules = new URLRules();
  headerURLRules.fromString(headers.oracle.dynamic);
  const headerSource = new URL(headers.oracle.origin).hostname;
  await engine.useLists([{ name: "DromYuq response header fixture", raw: headers.oracle.rules }]);
  const headerDecisions = headers.oracle.requests.map(request => {
    const context = new FilteringContext();
    context.setURL(request.url);
    context.setType(request.type);
    context.setDocOriginFromURL(headers.oracle.origin);
    const staticDecision = staticEngine.matchHeaders(context, request.headers);
    const dynamicDecision = headerURLRules.evaluateZ(headerSource, request.url, request.type);
    const blocked = staticDecision === 1 && dynamicDecision !== 2;
    return { name: request.name, staticDecision, dynamicDecision, blocked, agrees: blocked === !headers.page[request.name] };
  });
  assert.equal(headerDecisions.length, 14);
  headers.reference = { version: fixture.reference.version, decisions: headerDecisions };

  const methods = matrix.http_methods;
  assert.ok(methods && !methods.errors.length && methods.graceful_exit, "Missing successful HTTP method fixture");
  await engine.useLists([{ name: "DromYuq HTTP method fixture", raw: methods.oracle.rules }]);
  const methodDecisions = methods.oracle.requests.map((request, index) => {
    const context = new FilteringContext();
    context.setURL(request.url);
    context.setType("xmlhttprequest");
    context.setMethod(request.method);
    context.setDocOriginFromURL(methods.oracle.origin);
    const decision = staticEngine.matchRequest(context);
    return { name: request.method + " " + new URL(request.url).pathname, decision,
      agrees: (decision !== 1) === methods.page[index] };
  });
  assert.equal(methodDecisions.length, 19);
  methods.reference = { version: fixture.reference.version, decisions: methodDecisions };

  matrix.badfilter_oracle = await checkReferenceCases(engine, "badfilter", fixture.reference.version);
  matrix.regex_oracle = await checkReferenceCases(engine, "regex", fixture.reference.version);
  matrix.scheme_fragments_oracle = await checkReferenceCases(engine, "scheme-fragments", fixture.reference.version);
  await writeFile(matrixPath, JSON.stringify(matrix, null, 2) + "\n");
  const mismatches = [...decisions, ...resourceDecisions, ...sourceDecisions, ...partyDecisions,
    ...dynamicDecisions, ...urlDecisions, ...regexDecisions, ...objectDecisions, ...pingDecisions, ...websocketDecisions, ...scopedDecisions, ...popupDecisions, ...pruningDecisions, ...literalDecisions, ...headerDecisions]
    .concat(methodDecisions).filter(item => !item.agrees).map(item => item.name);
  assert.deepEqual(mismatches, [], "Network differences between DromYuq and uBlock Origin");
  console.log(`Matched uBlock Origin network decisions for ${decisions.length} URL patterns, ${resourceDecisions.length} resource cases and ${sourceDecisions.length} source domains.`);
  console.log(`Matched uBlock Origin network decisions for ${partyDecisions.length} party cases and ${dynamicDecisions.length} dynamic requests.`);
  console.log(`Matched uBlock Origin network decisions for ${urlDecisions.length} dynamic URL requests.`);
  for (const [name, reference] of [["badfilter", matrix.badfilter_oracle], ["regex", matrix.regex_oracle],
    ["scheme-fragments", matrix.scheme_fragments_oracle]]) {
    assert.deepEqual(reference.decisions.filter(item => !item.agrees), [], `Unexpected uBlock Origin ${name} behavior`);
    console.log(`Matched ${reference.decisions.length} uBlock Origin ${name} decisions.`);
  }
} finally {
  await StaticNetFilteringEngine.release();
}
