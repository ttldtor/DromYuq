// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
//
// Linux CI supplies its Pale Moon report and the checksum-verified uBO 1.77.4
// Node reference tree. This probes the actual upstream compiler and text task
// against synthetic nodes. The hostname/class adapters cover this fixture only.
// This helper does not install or exercise an upstream browser extension.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";

const [matrixPath, referenceRoot, fixtureName = "procedural_text"] = process.argv.slice(2);
assert.ok(matrixPath && referenceRoot, "Expected matrix path and pinned reference directory");
assert.ok(["procedural_text", "procedural_regex"].includes(fixtureName));
const matrix = JSON.parse(await readFile(matrixPath, "utf8"));
const fixture = matrix[fixtureName];
assert.ok(fixture && !fixture.errors.length, "Missing successful procedural fixture");
const root = resolve(referenceRoot);
const parserPath = join(root, "js/static-filtering-parser.js");
const taskPath = join(root, "js/contentscript-extra.js");
const [parserSource, taskSource] = await Promise.all([
  readFile(parserPath, "utf8"), readFile(taskPath, "utf8"),
]);
const { AstFilterParser } = await import(pathToFileURL(parserPath).href);

function declaration(source, first, following) {
  const start = source.indexOf(first);
  assert.ok(start >= 0 && source.lastIndexOf(first) === start, `Ambiguous upstream marker ${first}`);
  const end = source.indexOf(following, start + first.length);
  assert.ok(end > start, `Missing upstream marker ${following}`);
  return source.slice(start, end);
}

// Read these exact declarations from the verified upstream tree at CI runtime.
// Only the self-contained text tasks and their two dependencies enter the VM.
const upstream = [
  declaration(taskSource, "const regexFromString =", "const triggerDOMChange ="),
  declaration(taskSource, "class PSelectorTask {", "class PSelectorVoidTask"),
  declaration(taskSource, "class PSelectorHasTextTask extends", "class PSelectorIfTask"),
  declaration(taskSource, "class PSelectorMinTextLengthTask extends", "class PSelectorOthersTask"),
  'new Map([["has-text", PSelectorHasTextTask], ["min-text-length", PSelectorMinTextLengthTask]]);',
].join("\n");
const textTasks = runInNewContext(upstream, Object.create(null), { timeout: 1000 });
const parser = new AstFilterParser();

function compiledRule(rule) {
  parser.parse(rule);
  const accepted = parser.isCosmeticFilter() && !parser.hasError();
  assert.ok(accepted, `Pinned uBO rejected fixture filter ${rule}`);
  assert.equal(typeof parser.result.compiled, "string");
  const compiled = JSON.parse(parser.result.compiled);
  assert.match(compiled.selector, /^\.[a-z][a-z-]*$/);
  assert.equal(compiled.tasks.length, 1);
  const [operator, argument] = compiled.tasks[0];
  assert.ok(textTasks.has(operator));
  assert.equal(typeof argument, operator === "has-text" ? "string" : "number");
  assert.ok(!compiled.action, "Fixture requires the default hiding action");
  const domains = Array.from(parser.getExtFilterDomainIterator(), item => ({ ...item }));
  assert.ok(domains.length && domains.every(item => !item.bad));
  return {
    rule, accepted, exception: parser.result.exception, domains,
    selector: compiled.selector, tasks: compiled.tasks,
    key: JSON.stringify([compiled.selector, compiled.tasks]),
  };
}

function applies(rule, host) {
  const matches = domain => host === domain.hn || host.endsWith("." + domain.hn);
  const positives = rule.domains.filter(domain => !domain.not);
  return !rule.domains.some(domain => domain.not && matches(domain)) &&
    (!positives.length || positives.some(matches));
}

const input = fixture.oracle.rules.trim().split("\n");
const excluded = new Set(fixture.oracle.unsupported || []);
assert.ok(Array.from(excluded).every(rule => input.includes(rule)));
const rules = input.filter(rule => !excluded.has(rule)).map(compiledRule);
assert.equal(rules.length, fixtureName === "procedural_text" ? 10 : 5);
assert.equal(excluded.size, fixtureName === "procedural_regex" ? 2 : 5);
const invalid = fixture.oracle.invalid || [];
for (const rule of invalid) {
  assert.ok(excluded.has(rule));
  parser.parse(rule);
  assert.ok(parser.hasError() || typeof parser.result.compiled !== "string",
    `Pinned uBO accepted an invalid minimum-length threshold: ${rule}`);
}
const separators = ["##", "#?#", "#@#", "#@?#"];
const syntax = separators.map(separator => compiledRule(
  `site.dromyuq.test${separator}.card:has-text(Sponsored)`));
assert.ok(syntax.every(item => item.key === syntax[0].key), "Separator variants compile differently");
assert.deepEqual(syntax.map(item => item.exception), [false, false, true, true]);

const rows = [];
const productOnly = [];
for (const snapshot of fixture.snapshots) {
  const context = snapshot.oracleContext;
  assert.equal(typeof context.host, "string");
  assert.equal(typeof context.active, "boolean");
  assert.equal(typeof context.changedText, "string");
  assert.equal(typeof context.budgetExhausted, "boolean");
  if (context.budgetExhausted) {
    productOnly.push({ scenario: snapshot.scenario, reason: "DromYuq budget exhaustion has no upstream equivalent" });
    continue;
  }
  const active = context.active ? rules.filter(rule => applies(rule, context.host)) : [];
  const exceptions = new Set(active.filter(rule => rule.exception).map(rule => rule.key));
  const hidden = {};
  for (const element of fixture.oracle.elements) {
    assert.equal(typeof element.id, "string");
    assert.ok(Array.isArray(element.classes));
    const node = {
      textContent: ["changed", "min-changed"].includes(element.id) ? context.changedText : element.text,
    };
    hidden[element.id] = active.some(rule => {
      if (rule.exception || exceptions.has(rule.key) || !element.classes.includes(rule.selector.slice(1))) {
        return false;
      }
      const output = [];
      const task = rule.tasks[0];
      const TextTask = textTasks.get(task[0]);
      new TextTask(task).transpose(node, output);
      return output.includes(node);
    });
  }
  rows.push({ scenario: snapshot.scenario, host: context.host, active: context.active,
    observed: snapshot.page, reference: hidden,
    agrees: Object.keys(hidden).length === Object.keys(snapshot.page).length &&
      Object.entries(hidden).every(([key, value]) => snapshot.page[key] === value) });
}
parser.finish();
fixture.reference = {
  version: "uBlock Origin 1.77.4 source tag",
  method: "upstream compiler and procedural text task probe with synthetic textContent nodes",
  scope: "Fixture hostname/class selection and exception application use explicit adapters",
  parser_sha256: createHash("sha256").update(parserSource).digest("hex"),
  task_source_sha256: createHash("sha256").update(taskSource).digest("hex"),
  compiled_rules: rules, separator_variants: syntax, decisions: rows, product_only: productOnly,
  unsupported_in_dromyuq: Array.from(excluded),
};
await writeFile(matrixPath, JSON.stringify(matrix, null, 2) + "\n");
assert.deepEqual(rows.filter(row => !row.agrees), [], "Procedural text differs from pinned upstream task");
console.log(`Matched ${rows.length} procedural text snapshots with the pinned upstream compiler and text task.`);
