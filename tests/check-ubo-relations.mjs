// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
//
// CI supplies the Pale Moon report and checksum-pinned uBO reference tree.
// This executes upstream PSelector and its conditional/text tasks with a small
// synthetic DOM adapter. It does not install the upstream browser extension.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";

const [matrixPath, referenceRoot] = process.argv.slice(2);
assert.ok(matrixPath && referenceRoot, "Expected matrix and pinned reference directory");
const matrix = JSON.parse(await readFile(matrixPath, "utf8"));
const fixture = matrix.procedural_relations;
assert.ok(fixture && !fixture.errors.length, "Missing successful relation fixture");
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

// The adapter implements just the two selector forms emitted by this fixture.
// Unsupported forms fail the probe rather than approximating DOM selection.
function descendants(node) {
  return node.children.flatMap(child => [child, ...descendants(child)]);
}
function querySelectorAll(selector) {
  const markerCondition = /^(\.has-(?:pair|reverse)):has\(\s*>\s*\.marker\s*\)$/.exec(selector);
  if (markerCondition) {
    return this.querySelectorAll(markerCondition[1])
      .filter(node => node.children.some(child => child.classes.includes("marker")));
  }
  if (/^(?::scope\s*)?>\s*a\s+span$/.test(selector)) {
    return this.children.filter(node => node.tag === "a")
      .flatMap(node => descendants(node).filter(child => child.tag === "span"));
  }
  if (selector === 'div[class^="css-"]') {
    return descendants(this).filter(node => node.tag === "div" && node.classes.join(" ").startsWith("css-"));
  }
  if (/^head\s*>\s*style$/.test(selector)) {
    return descendants(this).filter(node => node.tag === "head")
      .flatMap(node => node.children.filter(child => child.tag === "style"));
  }
  if (/^\.video-holder\s*>\s*center\s*>\s*\*$/.test(selector)) {
    return descendants(this).filter(node => node.classes.includes("video-holder"))
      .flatMap(node => node.children.filter(child => child.tag === "center").flatMap(child => child.children));
  }
  const relation = /^((?:(?::scope\s*)?>\s*)?\.[a-z][a-z-]*)\s+(\.[a-z][a-z-]*)$/.exec(selector);
  if (relation) {
    return Array.from(new Set(this.querySelectorAll(relation[1]).flatMap(node => node.querySelectorAll(relation[2]))));
  }
  const match = /^(?:(:scope\s*>\s*)|(>\s*))?([a-z][a-z-]*)?(?:\.([a-z][a-z-]*))?(:last-child)?$/.exec(selector);
  assert.ok(match && (match[3] || match[4]), `Unsupported synthetic DOM selector ${selector}`);
  const nodes = match[1] || match[2] ? this.children : descendants(this);
  return nodes.filter(node => (!match[3] || node.tag === match[3]) &&
    (!match[4] || node.classes.includes(match[4])) && (!match[5] || node.parent.children.at(-1) === node));
}
function element(spec, changedText, parent = documentNode) {
  assert.ok(Array.isArray(spec.classes));
  const node = {
    id: spec.id, classes: spec.classes, tag: spec.tag || "div", parent,
    children: [],
    ownText: spec.id === "changed-label" ? changedText : (spec.text || ""),
    querySelectorAll,
    get textContent() { return this.ownText + this.children.map(child => child.textContent).join(""); },
  };
  node.children = (spec.children || []).map(child => element(child, changedText, node));
  return node;
}
const documentNode = { children: [], classes: [], querySelectorAll };

// Evaluate exact upstream declarations at runtime from the verified tree.
// The qualified task map includes only the has/has-text operators used below.
const upstream = [
  declaration(taskSource, "const regexFromString =", "const triggerDOMChange ="),
  declaration(taskSource, "class PSelectorTask {", "class PSelectorVoidTask"),
  declaration(taskSource, "class PSelectorVoidTask extends", "class PSelectorContentTask"),
  declaration(taskSource, "class PSelectorHasTextTask extends", "class PSelectorIfTask"),
  declaration(taskSource, "class PSelectorIfTask extends", "class PSelectorIfNotTask"),
  declaration(taskSource, "class PSelector {", "PSelector.prototype.operatorToTaskMap"),
  'PSelector.prototype.operatorToTaskMap = new Map([["has", PSelectorIfTask], ["has-text", PSelectorHasTextTask]]);',
  "PSelector;",
].join("\n");
const Selector = runInNewContext(upstream, { document: documentNode }, { timeout: 1000 });
const parser = new AstFilterParser();
const allRelationRules = fixture.oracle.rules.trim().split("\n");
const rules = allRelationRules.slice(0, 4).map(rule => {
  parser.parse(rule);
  assert.ok(parser.isCosmeticFilter() && !parser.hasError(), `Pinned uBO rejected fixture filter ${rule}`);
  const compiled = JSON.parse(parser.result.compiled);
  assert.match(compiled.selector, /^\.(?:outer|direct|except)$/);
  assert.ok(!compiled.action);
  assert.equal(compiled.tasks.length, 1);
  const [operator, condition] = compiled.tasks[0];
  assert.equal(operator, "has");
  assert.match(condition.selector, /^(?:>\s*)?\.label$/);
  assert.ok(!condition.action);
  assert.equal(condition.tasks.length, 1);
  assert.equal(condition.tasks[0][0], "has-text");
  assert.equal(typeof condition.tasks[0][1], "string");
  const domains = Array.from(parser.getExtFilterDomainIterator(), domain => ({ ...domain }));
  assert.ok(domains.length && domains.every(domain => !domain.bad));
  return { rule, compiled, domains, exception: parser.result.exception,
    key: JSON.stringify([compiled.selector, compiled.tasks]) };
});
parser.finish();
const upwardParser = new AstFilterParser();
const upwardRules = allRelationRules.slice(4).map(rule => {
  upwardParser.parse(rule);
  assert.ok(upwardParser.isCosmeticFilter() && !upwardParser.hasError(), `Pinned uBO rejected ${rule}`);
  return {rule, compiled: JSON.parse(upwardParser.result.compiled), exception: upwardParser.result.exception};
});
upwardParser.finish();
assert.equal(upwardRules.length, 10);
const UpwardTask = runInNewContext(
  declaration(taskSource, "class PSelectorTask {", "class PSelectorVoidTask") +
  declaration(taskSource, "class PSelectorUpwardTask extends", "class PSelectorWatchAttrs") +
  "\nPSelectorUpwardTask;", {}, { timeout: 1000 });
function ancestor(classes, parentElement = null) {
  return { classes, parentElement, closest(selector) {
    assert.match(selector, /^\.[a-z-]+$/);
    for (let node = this; node; node = node.parentElement) {
      if (node.classes.includes(selector.slice(1))) return node;
    }
    return null;
  } };
}
const outerUp = ancestor(["up-parent"]), innerUp = ancestor(["up-parent"], outerUp);
const subjectUp = ancestor(["up-parent"], innerUp);
function transposeUpward(argument, subject) {
  const output = [];
  new UpwardTask(["upward", argument]).transpose(subject, output);
  return output;
}
assert.deepEqual(transposeUpward(".up-parent", subjectUp), [innerUp]);
assert.deepEqual(transposeUpward(2, subjectUp), [outerUp]);
assert.deepEqual(transposeUpward(".absent-parent", subjectUp), []);
assert.deepEqual(transposeUpward(3, subjectUp), []);
assert.equal(rules.length, 4);
assert.equal(rules.filter(rule => rule.exception).length, 1);
assert.equal(rules[2].key, rules[3].key, "Exception must target the same compiled selector");

function applies(rule, host) {
  const matches = domain => host === domain.hn || host.endsWith("." + domain.hn);
  const positives = rule.domains.filter(domain => !domain.not);
  return !rule.domains.some(domain => domain.not && matches(domain)) &&
    (!positives.length || positives.some(matches));
}

const rows = [];
for (const snapshot of fixture.snapshots) {
  const context = snapshot.oracleContext;
  assert.equal(typeof context.host, "string");
  assert.equal(typeof context.active, "boolean");
  assert.equal(typeof context.changedText, "string");
  assert.equal(context.budgetExhausted, false, "Fixture budget exhaustion needs a product-only comparison");
  documentNode.children = fixture.oracle.elements.map(spec => element(spec, context.changedText));
  const reference = Object.fromEntries(documentNode.children.map(node => [node.id, false]));
  const active = context.active ? rules.filter(rule => applies(rule, context.host)) : [];
  const exceptions = new Set(active.filter(rule => rule.exception).map(rule => rule.key));
  for (const rule of active) {
    if (rule.exception || exceptions.has(rule.key)) { continue; }
    for (const node of new Selector(rule.compiled).exec(documentNode)) {
      assert.ok(Object.hasOwn(reference, node.id), "Upstream task selected a non-subject node");
      reference[node.id] = true;
    }
  }
  rows.push({ scenario: snapshot.scenario, host: context.host, active: context.active,
    observed: snapshot.page, reference,
    agrees: Object.entries(reference).every(([name, hidden]) => snapshot.page[name] === hidden) });
}
assert.equal(rows.length, 8);
const sha = source => createHash("sha256").update(source).digest("hex");
fixture.reference = {
  version: "uBlock Origin 1.77.4 source tag",
  method: "upstream compiler, PSelector, conditional has task and text task on synthetic DOM",
  scope: "Single-class descendant/direct-child DOM, hostname scope and exact exception adapters",
  parser_sha256: sha(parserSource), task_source_sha256: sha(taskSource),
  compiled_rules: rules, upward_compiled_rules: upwardRules,
  upward_task: "Pinned upstream transpose: nearest parent, distance and missing ancestor", decisions: rows,
};
const pseudoFixture = matrix.matches_pseudo;
assert.ok(pseudoFixture && !pseudoFixture.errors.length, "Missing pseudo CSS fixture");
const pseudoParser = new AstFilterParser();
const pseudoRules = pseudoFixture.rules.trim().split("\n").map(rule => {
  pseudoParser.parse(rule);
  assert.ok(pseudoParser.isCosmeticFilter() && !pseudoParser.hasError(), rule);
  return {rule, compiled: JSON.parse(pseudoParser.result.compiled), exception: pseudoParser.result.exception};
});
pseudoParser.finish();
const pseudoWindow = {getComputedStyle: (node, pseudo) => ({content: node[pseudo] || 'none'})};
const pseudoTasks = runInNewContext(
  declaration(taskSource, "class PSelectorTask {", "class PSelectorVoidTask") +
  declaration(taskSource, "class PSelectorMatchesCSSTask extends", "class PSelectorMatchesMediaTask") +
  "\n[PSelectorMatchesCSSTask, PSelectorMatchesCSSBeforeTask, PSelectorMatchesCSSAfterTask];",
  {window: pseudoWindow}, {timeout: 1000});
const pseudoNodes = {before: {'::before': '"Sponsored"'}, after: {'::after': '"Advertisement"'},
  wrong: {'::after': '"Sponsored"'}, near: {'::before': '"Ordinary"'}, control: {},
  "mixed-prefix": {'::before': '"Advertising"'}, "mixed-short": {'::before': '"Advertis"'},
  "mixed-exact": {'::before': '"Werbung"'}, "mixed-case": {'::before': '"werbung"'},
  "mixed-chinese": {'::before': '"广告"'}, "mixed-near": {'::before': '"Werbungen"'},
  "mixed-after": {'::after': '"Werbung"'}, "mixed-late": {'::before': '"广告"'},
  "legacy-content": {'::before': '"Advertis" "ing"'}};
const pseudoDecisions = pseudoFixture.scenarios.map(({host, page}) => {
  const expected = Object.fromEntries(Object.keys(pseudoNodes).map(key => [key, false]));
  const exceptions = new Set(host === "except.site.dromyuq.test"
    ? pseudoRules.filter(rule => rule.exception).map(rule => JSON.stringify(rule.compiled)) : []);
  if (host !== 'other.test') for (const rule of pseudoRules) {
    if (rule.exception || exceptions.has(JSON.stringify(rule.compiled))) continue;
    const task = rule.compiled.tasks[0];
    const Task = task[0] === 'matches-css-before' ? pseudoTasks[1] :
      task[0] === 'matches-css-after' ? pseudoTasks[2] : pseudoTasks[0];
    for (const [key, node] of Object.entries(pseudoNodes)) {
      if (key === 'control') continue;
      const selector = key.startsWith("mixed-") ? ".mixed" : key === "legacy-content" ? ".legacy-content" : ".probe";
      if (rule.compiled.selector !== selector) continue;
      const output = []; new Task(task).transpose(node, output);
      if (output.length) expected[key] = true;
    }
  }
  assert.deepEqual(page, expected, host); return {host, expected};
});
pseudoFixture.reference = {
  version: 'uBlock Origin 1.77.4 source tag', compiled: pseudoRules, decisions: pseudoDecisions
};
const baseCSS = matrix.matches_css_base;
assert.ok(baseCSS && !baseCSS.errors.length, 'Missing base CSS fixture');
const baseParser = new AstFilterParser();
const baseRules = baseCSS.rules.trim().split('\n').map(rule => {
  baseParser.parse(rule);
  assert.ok(baseParser.isCosmeticFilter() && !baseParser.hasError(), rule);
  return {rule, compiled: JSON.parse(baseParser.result.compiled), exception: baseParser.result.exception};
});
baseParser.finish();
const BaseCSSTask = runInNewContext(
  declaration(taskSource, 'class PSelectorTask {', 'class PSelectorVoidTask') +
  declaration(taskSource, 'class PSelectorMatchesCSSTask extends', 'class PSelectorMatchesMediaTask') +
  '\nPSelectorMatchesCSSTask;', {window: {getComputedStyle: (node, pseudo) => {
    assert.equal(pseudo, null); return node;
  }}}, {timeout: 1000});
const baseDecisions = baseCSS.scenarios.map(({host, page}) => {
  function phase(late) {
    const result = {positive: false, negative: false, exception: false, late: false, control: false,
      visibility: false, opacity: false, 'z-index': false, background: false};
    if (host === 'site.dromyuq.test') {
      const cases = [
        ['positive', 0, {position: 'absolute'}],
        ['negative', 0, {position: 'relative'}],
        ['late', 0, {position: late ? 'absolute' : 'relative'}],
        ['visibility', 3, {visibility: 'visible'}],
        ['opacity', 4, {opacity: '0', 'z-index': '0'}],
        ['z-index', 6, {'z-index': '17'}],
        ['background', 7, {'background-image': 'linear-gradient(rgb(255, 0, 0), rgb(0, 0, 255))'}],
      ];
      assert.notDeepEqual(baseRules[4].compiled, baseRules[5].compiled, 'Property is part of exception identity');
      for (const [name, index, properties] of cases) {
        const output = [];
        new BaseCSSTask(baseRules[index].compiled.tasks[0]).transpose(properties, output);
        result[name] = output.length > 0;
      }
    }
    return result;
  }
  const expected = {first: phase(false), second: phase(true), third: phase(true), poisoned: 0};
  assert.deepEqual(page, expected, host); return {host, expected};
});
baseCSS.reference = {version: 'uBlock Origin 1.77.4 source tag', compiled: baseRules, decisions: baseDecisions};
const alternativeFixture = matrix.anchored_alternatives;
assert.ok(alternativeFixture && !alternativeFixture.errors.length, "Missing anchored alternatives fixture");
const alternativeParser = new AstFilterParser();
const alternativeRules = alternativeFixture.rules.trim().split("\n").map(rule => {
  alternativeParser.parse(rule);
  assert.ok(alternativeParser.isCosmeticFilter() && !alternativeParser.hasError(), `Pinned uBO rejected ${rule}`);
  const compiled = JSON.parse(alternativeParser.result.compiled);
  assert.equal(compiled.tasks.length, 1);
  assert.equal(compiled.tasks[0][0], "has-text");
  return {rule, compiled, exception: alternativeParser.result.exception};
});
alternativeParser.finish();
assert.deepEqual(alternativeRules[0].compiled, alternativeRules[1].compiled);
const HasText = runInNewContext(
  declaration(taskSource, "const regexFromString =", "const triggerDOMChange =") +
  declaration(taskSource, "class PSelectorTask {", "class PSelectorVoidTask") +
  declaration(taskSource, "class PSelectorHasTextTask extends", "class PSelectorIfTask") +
  "\nPSelectorHasTextTask;", {}, { timeout: 1000 });
const alternativeDecisions = alternativeFixture.scenarios.map(({host, page}) => {
  const expected = Object.fromEntries(alternativeFixture.elements.map(item => {
    const output = [];
    if (item.classed && host === "site.dromyuq.test") {
      new HasText(alternativeRules[0].compiled.tasks[0]).transpose({textContent: item.text}, output);
    }
    return [item.id, output.length !== 0];
  }));
  assert.deepEqual(page, expected, host);
  return {host, expected};
});
alternativeFixture.reference = {version: "uBlock Origin 1.77.4 source tag", compiled: alternativeRules,
  decisions: alternativeDecisions};
const attrFixture = matrix.matches_attr;
assert.ok(attrFixture && !attrFixture.errors.length, "Missing successful matches-attr fixture");
const attrParser = new AstFilterParser();
const attrRules = attrFixture.rules.trim().split("\n").map(rule => {
  attrParser.parse(rule);
  assert.ok(attrParser.isCosmeticFilter() && !attrParser.hasError(), `Pinned uBO rejected ${rule}`);
  const compiled = JSON.parse(attrParser.result.compiled);
  assert.equal(compiled.tasks.length, 1);
  assert.equal(compiled.tasks[0][0], "matches-attr");
  return {rule, compiled, exception: attrParser.result.exception};
});
attrParser.finish();
const MatchesAttr = runInNewContext(
  declaration(taskSource, "const regexFromString =", "const triggerDOMChange =") +
  declaration(taskSource, "class PSelectorTask {", "class PSelectorVoidTask") +
  declaration(taskSource, "class PSelectorMatchesAttrTask extends", "class PSelectorMatchesCSSTask") +
  "\nPSelectorMatchesAttrTask;", {}, { timeout: 1000 });
const attrDecisions = attrFixture.scenarios.map(({host, page}) => {
  const expected = Object.fromEntries(attrFixture.elements.map(item => [item.id, false]));
  if (host !== "other.test") {
    for (const [index, rule] of attrRules.entries()) {
      if (rule.exception || (index === 1 && host === "except.site.dromyuq.test")) continue;
      for (const item of attrFixture.elements) {
        const selected = index === 0 ? item.tag === "div" && Object.hasOwn(item.attrs, "id") : item.tag === "button";
        if (!selected) continue;
        const node = {getAttributeNames: () => Object.keys(item.attrs), getAttribute: name => item.attrs[name]};
        const output = [];
        new MatchesAttr(rule.compiled.tasks[0]).transpose(node, output);
        if (output.length) expected[item.id] = true;
      }
    }
  }
  assert.deepEqual(page, expected, host);
  return {host, expected};
});
attrFixture.reference = {version: "uBlock Origin 1.77.4 source tag", compiled: attrRules, decisions: attrDecisions};
const pathFixture = matrix.matches_path;
assert.ok(pathFixture && !pathFixture.errors.length, "Missing successful matches-path fixture");
const pathParser = new AstFilterParser();
const pathCompiled = pathFixture.rules.trim().split("\n").map(rule => {
  pathParser.parse(rule);
  assert.ok(pathParser.isCosmeticFilter() && !pathParser.hasError(), `Pinned uBO rejected ${rule}`);
  return {rule, compiled: JSON.parse(pathParser.result.compiled), exception: pathParser.result.exception};
});
pathParser.finish();
const locationContext = { location: { pathname: "", search: "", hash: "" } };
const MatchesPath = runInNewContext(
  declaration(taskSource, "const regexFromString =", "const triggerDOMChange =") +
  declaration(taskSource, "class PSelectorTask {", "class PSelectorVoidTask") +
  declaration(taskSource, "class PSelectorMatchesPathTask extends", "class PSelectorMatchesPropTask") +
  "\nPSelectorMatchesPathTask;", { self: locationContext }, { timeout: 1000 });
const pathDecisions = pathFixture.scenarios.map(item => {
  const url = new URL(item.url);
  locationContext.location = url;
  function matches(pattern) {
    const node = {}, output = [];
    new MatchesPath(["matches-path", pattern]).transpose(node, output);
    return output.length === 1;
  }
  const applies = url.hostname === "site.dromyuq.test" || url.hostname === "except.site.dromyuq.test";
  const expected = {shop: applies && url.hostname !== "except.site.dromyuq.test" && matches("/shop"),
    "not-fanza": applies && !matches("/fanza/"), escaped: applies && matches("%2Fshop"), control: false};
  for (const stage of ["initial", "after"]) {
    const snapshot = item.page[stage];
    const observed = Object.fromEntries(Object.keys(expected).map(key => [key, snapshot[key]]));
    assert.deepEqual(observed, expected, `${item.scenario} ${stage}`);
  }
  return {scenario: item.scenario, expected};
});
pathFixture.reference = {version: "uBlock Origin 1.77.4 source tag", compiled: pathCompiled, decisions: pathDecisions};
const terminal = matrix.terminal_has;
assert.ok(terminal && !terminal.errors.length, "Missing successful terminal has fixture");
const terminalParser = new AstFilterParser();
const terminalRules = terminal.oracleRules.trim().split("\n").map(rule => {
  terminalParser.parse(rule);
  assert.ok(terminalParser.isCosmeticFilter() && !terminalParser.hasError());
  const compiled = JSON.parse(terminalParser.result.compiled);
  const domains = Array.from(terminalParser.getExtFilterDomainIterator(), domain => ({ ...domain }));
  return { compiled, domains, exception: terminalParser.result.exception,
    key: JSON.stringify([compiled.selector, compiled.tasks]) };
});
terminalParser.finish();
assert.equal(terminalRules.length, 18);
assert.equal(terminalRules.filter(rule => rule.exception).length, 8);
assert.notEqual(terminalRules[3].key, terminalRules[4].key, "A flat exception must not cancel an explicit nested relation");
assert.equal(terminalRules[3].key, terminalRules[5].key, "A matching nested exception must cancel the explicit relation");
assert.equal(terminalRules[6].key, terminalRules[7].key, "Exception must target the same compiled child selector");

assert.notEqual(terminalRules[9].key, terminalRules[10].key, "Clause order is part of the compiled exception identity");
assert.equal(terminalRules[9].key, terminalRules[11].key, "A matching exception targets both required clauses");

assert.equal(terminalRules[13].key, terminalRules[14].key, "An exact exception targets the zero-width suffix condition");

assert.equal(terminalRules[15].key, terminalRules[16].key, "Exception must target the anchored Unicode condition");
assert.notEqual(terminalRules[15].key, terminalRules[17].key, "Equivalent expansion must not cancel the original");

const terminalElements = [
  { id: "exact-text-split", classes: ["exact-text"], children: [
    { tag: "a", classes: [], text: "An", children: [
      { tag: "span", classes: [], text: "ún" }, { tag: "span", classes: [], text: "cio" },
    ] },
  ] },
  ...[
    ["exact-text-ascii", "Anuncio"], ["exact-text-short", "広告"], ["exact-text-prefix", "Prefix AD"],
    ["exact-text-newline", "AD\n"], ["exact-text-class-near", "Anáncio"],
  ].map(([id, text]) => ({ id, classes: ["exact-text"], children: [{ tag: "a", classes: [], text }] })),
  { id: "padded-text-split", classes: ["padded-text"], children: [
    { tag: "a", classes: [], text: "Prefix Spon", children: [
      { tag: "span", classes: [], text: "sorisé" },
      { tag: "span", classes: [], text: "\u200B\uFEFF" },
    ] },
  ] },
  { id: "padded-text-plain", classes: ["padded-text"], children: [
    { tag: "a", classes: [], text: "Ad" },
  ] },
  { id: "padded-text-tail", classes: ["padded-text"], children: [
    { tag: "a", classes: [], text: "Sponsorisé\u200B more" },
  ] },
  { id: "padded-text-middle", classes: ["padded-text"], children: [
    { tag: "a", classes: [], text: "Spon\u200Bsorisé" },
  ] },
  { id: "has-both", classes: ["has-pair"], children: [
    { tag: "i", classes: ["marker"] }, { tag: "b", classes: ["label"], text: "Sponsored" },
  ] },
  { id: "has-text-only", classes: ["has-pair"], children: [
    { tag: "b", classes: ["label"], text: "Sponsored" },
  ] },
  { id: "has-structure-only", classes: ["has-pair"], children: [
    { tag: "i", classes: ["marker"] }, { tag: "b", classes: ["label"], text: "Ordinary" },
  ] },
  { id: "has-reverse", classes: ["has-reverse"], children: [
    { tag: "i", classes: ["marker"] }, { tag: "b", classes: ["label"], text: "Sponsored" },
  ] },
  { id: "has-yes", classes: ["terminal"], children: [{ tag: "ul", classes: ["product"] }] },
  { id: "has-no", classes: ["terminal"], children: [{ tag: "ul", classes: ["other"] }] },
  { id: "last-yes", tag: "a", classes: ["structural"], children: [{ classes: [], text: "Other" }, { classes: [], text: "Hide" }] },
  { id: "last-no", tag: "a", classes: ["structural"], children: [{ classes: [], text: "Hide" }, { classes: [], text: "Other" }] },
  { id: "self-yes", classes: ["self-text"], text: "Supported by" },
  { id: "self-child", classes: ["self-text"], children: [{ tag: "span", classes: [], text: "Supported by" }] },
  { id: "self-no", classes: ["self-text"], text: "Ordinary" },
];
const mixedElements = [
  { id: "mixed-yes", classes: ["item"], children: [{ classes: ["goods"], children: [{ classes: ["label"], text: "AD" }] }] },
  { id: "mixed-deep", classes: ["item"], children: [{ classes: [], children: [
    { classes: ["goods"], children: [{ classes: ["label"], text: "AD" }] },
  ] }] },
  { id: "mixed-wrong", classes: ["item"], children: [{ classes: ["goods"], children: [{ classes: ["label"], text: "Other" }] }] },
];
const implicitElements = [
  { classes: ["video-holder"], children: [
    { tag: "center", classes: [], children: [
      { id: "implicit-yes", classes: [], text: "Advertisement" },
      { id: "implicit-no", classes: [], text: "Ordinary" },
      { id: "implicit-exception", classes: ["implicit-exception"], text: "Advertisement" },
    ] },
    { id: "implicit-sibling", classes: [], text: "Advertisement" },
  ] },
  { id: "implicit-parent", classes: ["video-holder"], text: "Advertisement", children: [
    { tag: "center", classes: [], children: [
      { id: "implicit-deep", classes: [], children: [{ tag: "span", classes: [], text: "Advertisement" }] },
    ] },
  ] },
];
const nestedTextElements = [
  { id: "nested-has-yes", classes: ["css-one"], children: [
    { tag: "a", classes: [], children: [{ tag: "span", classes: [], text: "Sponsored" }] },
  ] },
  { id: "nested-has-deep", classes: ["css-one"], children: [
    { classes: [], children: [
      { tag: "a", classes: [], children: [{ tag: "span", classes: [], text: "Sponsored" }] },
    ] },
  ] },
  { id: "nested-has-wrong", classes: ["css-one"], children: [
    { tag: "a", classes: [], children: [{ tag: "span", classes: [], text: "Ordinary" }] },
  ] },
];
documentNode.children = [...terminalElements, { classes: ["mixed"], children: mixedElements },
  ...implicitElements, ...nestedTextElements]
  .map(spec => element(spec, ""));
const terminalIds = descendants(documentNode).map(({ id }) => id).filter(Boolean).concat("mixed-boundary");
const terminalDecisions = terminal.scenarios.map(({ host, page }) => {
  page = Object.fromEntries(Object.entries(page).filter(([id]) => !id.startsWith("adjacent-")));
  const active = terminalRules.filter(rule => applies(rule, host));
  const exceptions = new Set(active.filter(rule => rule.exception).map(rule => rule.key));
  const hidden = new Set(active.filter(rule => !rule.exception && !exceptions.has(rule.key))
    .flatMap(rule => new Selector(rule.compiled).exec(documentNode)).map(node => node.id));
  assert.ok(Array.from(hidden).every(id => terminalIds.includes(id)), "Upstream task selected a non-subject node");
  const reference = Object.fromEntries(terminalIds.map(id => [id, hidden.has(id)]));
  return { host, observed: page, reference, agrees: Object.keys(reference).length === Object.keys(page).length &&
    Object.entries(reference).every(([name, value]) => page[name] === value) };
});
assert.equal(terminalDecisions.length, 3);
const adjacentParser = new AstFilterParser();
const adjacentRules = terminal.adjacentOracleRules.trim().split("\n").map(rule => {
  adjacentParser.parse(rule);
  assert.ok(adjacentParser.isCosmeticFilter() && !adjacentParser.hasError(), "Pinned uBO rejected " + rule);
  const compiled = JSON.parse(adjacentParser.result.compiled);
  return { selector: compiled.selector, tasks: compiled.tasks, exception: adjacentParser.result.exception };
});
adjacentParser.finish();
assert.equal(adjacentRules.length, 2);
assert.deepEqual(adjacentRules.map(rule => rule.exception), [false, true]);
assert.deepEqual(adjacentRules[0].selector, adjacentRules[1].selector);
assert.deepEqual(adjacentRules[0].tasks, adjacentRules[1].tasks);
terminal.reference = { version: fixture.reference.version, decisions: terminalDecisions, adjacentRules };
assert.deepEqual(terminalDecisions.filter(row => !row.agrees), [], "Terminal has behavior differs from upstream");
const removal = matrix.text_removal;
assert.ok(removal && !removal.errors.length, "Missing successful text removal fixture");
const removalParser = new AstFilterParser();
const removalRules = removal.oracleRules.trim().split("\n").map(rule => {
  removalParser.parse(rule);
  assert.ok(removalParser.isCosmeticFilter() && !removalParser.hasError());
  const compiled = JSON.parse(removalParser.result.compiled);
  assert.match(compiled.selector, /^head\s*>\s*style$/);
  assert.deepEqual(compiled.tasks, [["has-text", "page-shell"]]);
  assert.deepEqual(compiled.action, ["remove", ""]);
  const domains = Array.from(removalParser.getExtFilterDomainIterator(), domain => ({ ...domain }));
  return { compiled, domains, exception: removalParser.result.exception,
    key: JSON.stringify([compiled.selector, compiled.tasks, compiled.action]) };
});
removalParser.finish();
assert.equal(removalRules.length, 2);
assert.equal(removalRules.filter(rule => rule.exception).length, 1);
assert.equal(removalRules[0].key, removalRules[1].key, "Exception must cancel the compiled removal action");

documentNode.children = [element({ tag: "head", classes: [], children: [
  { id: "target", tag: "style", classes: [], text: "/* page-shell */" },
  { id: "control", tag: "style", classes: [], text: "/* ordinary */" },
] }, "")];
const removalDecisions = removal.scenarios.map(({ host, page }) => {
  const active = removalRules.filter(rule => applies(rule, host));
  const exceptions = new Set(active.filter(rule => rule.exception).map(rule => rule.key));
  const removed = new Set(active.filter(rule => !rule.exception && !exceptions.has(rule.key))
    .flatMap(rule => new Selector(rule.compiled).exec(documentNode)).map(node => node.id));
  const reference = { target: !removed.has("target"), control: !removed.has("control") };
  return { host, observed: page, reference, agrees: Object.keys(reference).length === Object.keys(page).length &&
    Object.entries(reference).every(([name, value]) => page[name] === value) };
});
assert.equal(removalDecisions.length, 3);
removal.reference = { version: fixture.reference.version, decisions: removalDecisions };
assert.deepEqual(removalDecisions.filter(row => !row.agrees), [], "Text removal behavior differs from upstream selection");
const actions = [
  ["dromyuq.test##.attr-edit:remove-attr(data-obsolete)", ["remove-attr", "data-obsolete"]],
  ["dromyuq.test##.class-edit:remove-class(obsolete)", ["remove-class", "obsolete"]],
  ["dromyuq.test###class-edit-except:remove-class(obsolete)", ["remove-class", "obsolete"]],
  ["site.dromyuq.test#@##class-edit-except:remove-class(obsolete)", ["remove-class", "obsolete"]],
  ["site.dromyuq.test#@#.class-edit:remove-class('obsolete')", ["remove-class", "obsolete"]],
  ["dromyuq.test#?#.text-edit:has-text(Sponsored):remove-attr(data-obsolete)", ["remove-attr", "data-obsolete"]],
];
const actionParser = new AstFilterParser();
const compiledActions = actions.map(([rule, action]) => {
  actionParser.parse(rule);
  assert.ok(actionParser.isCosmeticFilter() && !actionParser.hasError(), "Pinned uBO rejected " + rule);
  const compiled = JSON.parse(actionParser.result.compiled);
  assert.deepEqual(compiled.action, action);
  return { compiled, exception: actionParser.result.exception };
});
actionParser.finish();
assert.equal(compiledActions[2].exception, false);
assert.equal(compiledActions[3].exception, true);
assert.deepEqual(compiledActions[2].compiled, compiledActions[3].compiled);
assert.equal(compiledActions[4].exception, true);
assert.equal(compiledActions[1].compiled.selector, compiledActions[4].compiled.selector);
assert.notEqual(compiledActions[1].compiled.raw, compiledActions[4].compiled.raw);
assert.deepEqual(compiledActions[5].compiled.tasks, [["has-text", "Sponsored"]]);
matrix.cosmetic_filter.actionReference = { version: fixture.reference.version, rules: compiledActions };

const constants = matrix.constant_scriptlet;
assert.ok(constants && !constants.errors.length, "Missing successful constant scriptlet fixture");
const constantSource = await readFile(join(root, "js/resources/set-constant.js"), "utf8");
const literalFunction = declaration(constantSource, "export function validateConstantFn(", "registerScriptlet(validateConstantFn,")
  .replace(/^export /, "");
const validateConstant = runInNewContext(literalFunction + "\nvalidateConstantFn;",
  { safeSelf: () => ({}) }, { timeout: 1000 });
const constantTypes = [
  ["noop", "noopFunc", undefined], ["true", "trueFunc", true],
  ["false", "falseFunc", false], ["throw", "throwFunc", ""],
];
const callableDecisions = constants.scenarios.flatMap(({ host, page }) => constantTypes.map(([key, token, value]) => {
  const callable = validateConstant(false, token);
  assert.equal(typeof callable, "function", token);
  if (key === "throw") {
    assert.throws(() => callable(), error => error === value);
  } else {
    assert.equal(callable(), value);
  }
  const enabled = host === "site.dromyuq.test" || (host === "except.site.dromyuq.test" && key !== "noop");
  assert.equal(page.callableResult[key], enabled, host + " " + token);
  return { host, token, observed: page.callableResult[key], enabled };
}));
const [scriptletsSource, safeSource] = await Promise.all([
  readFile(join(root, "js/resources/scriptlets.js"), "utf8"),
  readFile(join(root, "js/resources/safe-self.js"), "utf8"),
]);
const noWindowOpenIf = declaration(scriptletsSource, "function noWindowOpenIf(", "builtinScriptlets.push({");
const escapeRegexChars = declaration(safeSource, "        escapeRegexChars(s) {", "        initPattern(");
const patternToRegex = declaration(safeSource, "        patternToRegex(", "        parseVarargs(");
const safe = runInNewContext("({" + escapeRegexChars + patternToRegex + "})", {}, { timeout: 1000 });
safe.makeLogPrefix = safe.uboLog = () => undefined;
let intercept;
const installOpenScriptlet = runInNewContext(noWindowOpenIf + "\nnoWindowOpenIf;", {
  self: { setTimeout }, safeSelf: () => safe,
  proxyApplyFn: (method, implementation) => {
    assert.equal(method, "open");
    intercept = implementation;
  },
}, { timeout: 1000 });
const abortRead = declaration(scriptletsSource, "function abortOnPropertyRead(", "builtinScriptlets.push({");
const abortWrite = declaration(scriptletsSource, "function abortOnPropertyWrite(", "builtinScriptlets.push({");
const abortDecisions = constants.scenarios.map(({ host, page }) => {
  const applies = host === "site.dromyuq.test";
  const expected = JSON.parse(runInNewContext([
    "const window = {}; const getExceptionTokenFn = () => 'reference-abort';",
    abortRead, abortWrite,
    applies ? "abortOnPropertyRead('__dryqAbortRead'); abortOnPropertyWrite('__dryqAbortWrite');" : "",
    "function result(action) { try { return {value: action(), native: false}; }",
    "  catch (error) { return {value: error.name, native: error instanceof ReferenceError}; } }",
    "window.__dryqAbortRead = 'readable';",
    "JSON.stringify({read: result(() => window.__dryqAbortRead),",
    "  write: result(() => { window.__dryqAbortWrite = 'written'; return window.__dryqAbortWrite; }),",
    "  control: result(() => { window.__dryqAbortControl = 'kept'; return window.__dryqAbortControl; })});",
  ].join("\n"), { safeSelf: () => safe }, { timeout: 1000 }));
  assert.deepEqual(page.propertyAborts, expected, host);
  return { host, applies, expected };
});
constants.abortReference = { version: fixture.reference.version, decisions: abortDecisions };
const popupParser = new AstFilterParser();
const cancellation = constants.oracleRules.trim().split("\n").find(rule => rule.includes("#@#+js(prevent-window-open"));
assert.ok(cancellation);
popupParser.parse(cancellation);
assert.ok(popupParser.isScriptletFilter() && popupParser.isException());
assert.deepEqual(popupParser.getScriptletArgs(), ["prevent-window-open", "_blank"]);
popupParser.finish();
const popupPatterns = new Map([
  ["site.dromyuq.test", "_blank"],
  ["site.dromyuq.co.uk", "!/KEEP|allowed217/i"],
  ["site.notdromyuq.co.uk", ""],
]);
const windowOpenDecisions = constants.scenarios.flatMap(({ host, page }) => {
  intercept = null;
  if (popupPatterns.has(host)) {
    installOpenScriptlet(popupPatterns.get(host));
  }
  return ["_blank", "dryq-keep", "dryq-control"].map(name => {
    const result = intercept ? intercept({ callArgs: ["about:blank", name], reflect: () => true }) : true;
    const block = result === null;
    assert.equal(page.windowOpen[name], block, host + " " + name);
    return { host, name, block };
  });
});
const timerSource = await readFile(join(root, "js/resources/prevent-settimeout.js"), "utf8");
const rangeParser = declaration(timerSource, "class RangeParser {", "registerScriptlet(RangeParser,");
const timeout = declaration(timerSource, "export function preventSetTimeout(", "registerScriptlet(preventSetTimeout,")
  .replace(/^export /, "");
const interval = declaration(timerSource, "export function preventSetInterval(", "registerScriptlet(preventSetInterval,")
  .replace(/^export /, "");
safe.String = String;
safe.Function_toString = callback => Function.prototype.toString.call(callback);
const timerInterceptors = new Map();
const timerFunctions = runInNewContext(rangeParser + timeout + interval + "\n[preventSetTimeout, preventSetInterval];", {
  safeSelf: () => safe,
  proxyApplyFn: (method, implementation) => timerInterceptors.set(method, implementation),
}, { timeout: 1000 });
const timerCases = [
  ["timeoutMatch", "setTimeout", "function dryqBlocked(left, right) {}", 8],
  ["delayControl", "setTimeout", "function dryqBlocked(left, right) {}", 32],
  ["argumentControl", "setTimeout", "function control(value) {}", 24],
  ["intervalMatch", "setInterval", "function dryqRepeated() {}", 16],
  ["intervalControl", "setInterval", "function dryqRepeatControl() {}", 16],
];
const scriptletArguments = new AstFilterParser();
const expectedTimerPattern = "dryqBlocked(left, right)";
const expectedListenerPattern = "dryqScopedHit()";
const expectedEventType = "/^dryq-event$/";
for (const rule of constants.oracleRules.trim().split("\n")) {
  let expected;
  if (rule.includes("dryqNoDelay")) {
    expected = rule.endsWith(",,)") ? ["dryqNoDelay", ""] : ["dryqNoDelay"];
  } else if (rule.includes("js(nostif,") || rule.includes("js(prevent-setTimeout,")) {
    expected = [expectedTimerPattern, "8"];
  } else if (rule.includes("js(aeld,") || rule.includes("js(prevent-addEventListener,")) {
    expected = [expectedEventType, expectedListenerPattern];
  } else {
    continue;
  }
  scriptletArguments.parse(rule);
  assert.ok(scriptletArguments.isScriptletFilter() && !scriptletArguments.hasError(), rule);
  assert.deepEqual(scriptletArguments.getScriptletArgs().slice(1), expected, rule);
}

const timerDecisions = constants.scenarios.flatMap(({ host, page }) => {
  timerInterceptors.clear();
  if (host === "site.dromyuq.test") {
    timerFunctions[0](expectedTimerPattern, "8");
    timerFunctions[1]("!/DRYQREPEATCONTROL|unused212/i", "10-20");
  }
  return timerCases.map(([field, method, source, delay]) => {
    const callArgs = [source, delay];
    const callback = timerInterceptors.get(method)?.({ callArgs, reflect: () => callArgs[0] }) ?? source;
    const runs = callback === source;
    assert.equal(page.timers[field], runs, host + " " + field);
    assert.ok(page.timers.nativeIds && !page.timers.canceled, host);
    return { host, field, runs };
  });
});
const adjustTimeout = declaration(scriptletsSource, "function adjustSetTimeout(", "builtinScriptlets.push({");
const adjustInterval = declaration(scriptletsSource, "function adjustSetInterval(", "builtinScriptlets.push({");
const adjustedTimerDecisions = constants.scenarios.flatMap(({ host, page }) => {
  timerInterceptors.clear();
  if (host === "site.dromyuq.test") {
    timerFunctions[0](expectedTimerPattern, "8");
    timerFunctions[1]("!/DRYQREPEATCONTROL|unused212/i", "10-20");
  }
  const finalCallback = (method, call) => {
    const callArgs = [call.callback, call.delay, call.argument];
    return timerInterceptors.get(method)?.({ callArgs, reflect: () => callArgs[0] }) ?? call.callback;
  };
  const ordinary = (callback, delay, argument) => ({ callback, delay, argument });
  const self = { setTimeout: ordinary, setInterval: ordinary };
  const adjust = runInNewContext(adjustTimeout + adjustInterval + "\n[adjustSetTimeout, adjustSetInterval];",
    { self, safeSelf: () => safe }, { timeout: 1000 });
  if (host === "site.dromyuq.test") {
    adjust[0]("/DRYQSPEEDTIMEOUT/i", "1000", "0.015");
    adjust[1]("dryqSpeedInterval", "*", ".01");
    // A 1000ms source interval becomes 10ms and is then intentionally prevented by the earlier rule.
    const overlap = self.setInterval("function dryqSpeedInterval(value) {}", 1000, "retained");
    assert.equal(overlap.delay, 10);
    assert.notEqual(finalCallback("setInterval", overlap), overlap.callback);
  }
  return [
    ["adjustedTimeout", "setTimeout", "function dryqSpeedTimeout(value) {}", 1000],
    ["adjustedInterval", "setInterval", "function dryqSpeedInterval(value) {}", 3000],
    ["adjustmentControl", "setTimeout", "function dryqSpeedTimeout() {}", 32],
  ].map(([field, method, source, delay]) => {
    const native = self[method](source, delay, "retained");
    assert.equal(native.callback, source);
    assert.equal(native.argument, "retained");
    const prevented = finalCallback(method, native) !== source;
    assert.equal(page.timers[field], !prevented && native.delay < 200, host + " " + field);
    return { host, field, delay: native.delay, prevented };
  });
});
constants.adjustedTimerReference = { version: fixture.reference.version, decisions: adjustedTimerDecisions };

const eventSource = await readFile(join(root, "js/resources/prevent-addeventlistener.js"), "utf8");
const preventEvent = declaration(eventSource, "function preventAddEventListener(", "registerScriptlet(preventAddEventListener");
const eventInterceptors = new Map();
safe.parseVarargs = () => ({});
safe.RegExp_test = (pattern, value) => pattern.test(value);
const eventFunction = runInNewContext(preventEvent + "\npreventAddEventListener;", {
  safeSelf: () => safe, runAt: action => action(), window: {}, document: {},
  Window: class {}, Document: class {}, Element: class {},
  proxyApplyFn: (method, implementation) => eventInterceptors.set(method, implementation),
}, { timeout: 1000 });
eventFunction(expectedEventType, expectedListenerPattern);
const eventIntercept = eventInterceptors.get("EventTarget.prototype.addEventListener");
assert.equal(typeof eventIntercept, "function");
function dryqScopedHit() {}
function controlHandler() {}
const eventCases = [
  ["matched", "dryq-event", dryqScopedHit],
  ["otherType", "dryq-event-extra", dryqScopedHit],
  ["otherHandler", "dryq-event", controlHandler],
];
const eventDecisions = constants.scenarios.flatMap(({ host, page }) => eventCases.map(([field, type, callback]) => {
  const applies = host === "site.dromyuq.test";
  const allowed = !applies || eventIntercept({ thisArg: {}, callArgs: [type, callback], reflect: () => true }) === true;
  for (const [target, row] of Object.entries(page.listeners)) {
    assert.equal(!!row[field], allowed, host + " " + target + " " + type);
    assert.equal(row.toStringReads, 0, host + " " + target);
  }
  return { host, field, allowed };
}));
const applyChain = declaration(constantSource, "export function setConstantFn(", "registerScriptlet(setConstantFn,")
  .replace(/^export /, "");
const chainDecisions = constants.scenarios.map(({ host, page }) => {
  const script = [
    "const document = { currentScript: {} }; const window = {};",
    "const runAt = action => action();",
    "const safeSelf = () => ({ Object, Object_defineProperty: Object.defineProperty,",
    "Object_getOwnPropertyDescriptor: Object.getOwnPropertyDescriptor, parseVarargs: () => ({}),",
    "makeLogPrefix() {}, uboLog() {}, uboErr() {} });",
    literalFunction, applyChain,
    "if (flag) setConstantFn(false, '__dryqChainRoot.flag', 'true');",
    "if (level) setConstantFn(false, '__dryqChainRoot.level', '9');",
    "if (flag) setConstantFn(false, '__dryqDeepConstant.inside.flag', 'true');",
    "if (level) setConstantFn(false, '__dryqDeepConstant.inside.level', '7');",
    "if (level) setConstantFn(false, '__dryqMissingConstant.inside.flag', 'true');",
    "document.currentScript = null;",
    "function apply(other) { window.__dryqChainRoot = {other}; const root = window.__dryqChainRoot;",
    "return {flag: root.flag === true, level: root.level === 9, other: root.other}; }",
    "const inspectDeep = () => { const {flag, level, other} = window.__dryqDeepConstant.inside;",
    "  return {flag, level: level === 7, other}; };",
    "window.__dryqDeepConstant = {inside: {flag: false, other: 'first'}};",
    "const first = inspectDeep();",
    "window.__dryqDeepConstant.inside = {flag: false, other: 'branch'};",
    "const branch = inspectDeep();",
    "window.__dryqDeepConstant = {inside: {flag: false, other: 'root'}};",
    "window.__dryqMissingConstant = {}; window.__dryqMissingConstant.inside = {flag: false};",
    "const deep = {first, branch, root: inspectDeep(), missing: window.__dryqMissingConstant.inside.flag};",
    "JSON.stringify({first: apply('first'), replacement: apply('replacement'), deep});",
  ].join("\n");
  const reference = JSON.parse(runInNewContext(script, {
    flag: host === "site.dromyuq.test",
    level: host === "site.dromyuq.test" || host === "except.site.dromyuq.test",
  }, { timeout: 1000 }));
  const { accessor, ...first } = page.constantChain.first;
  assert.equal(accessor, reference.first.level, host);
  assert.deepEqual({ first, replacement: page.constantChain.replacement },
    { first: reference.first, replacement: reference.replacement }, host);
  assert.deepEqual({ first: page.deepConstant.first, branch: page.deepConstant.branch,
    root: page.deepConstant.root, missing: page.deepConstant.missing }, reference.deep, host);
  assert.equal(page.constantChain.accessorReads, 0, host);
  assert.equal(page.constantChain.proxyReads, 0, host);
  return { host, reference };
});
constants.reference = { version: fixture.reference.version, callableDecisions, windowOpenDecisions, timerDecisions,
  eventDecisions, chainDecisions };

const fetchFixture = matrix.fetch_scriptlet;
assert.ok(fetchFixture && !fetchFixture.errors.length, "Missing successful fetch scriptlet fixture");
const [fetchSource, fetchUtils] = await Promise.all([
  readFile(join(root, "js/resources/prevent-fetch.js"), "utf8"),
  readFile(join(root, "js/resources/utils.js"), "utf8"),
]);
const fetchFunctions = ["collateFetchArgumentsFn", "parsePropertiesToMatchFn", "matchObjectPropertiesFn", "generateContentFn"]
  .map(name => declaration(fetchUtils, "export function " + name + "(", "registerScriptlet(" + name + ",").replace(/^export /, ""));
const fetchImplementation = declaration(fetchSource, "function preventFetchFn(", "registerScriptlet(preventFetchFn,");
const initPattern = declaration(safeSource, "        initPattern(", "        patternToRegex(");
Object.assign(safe, runInNewContext("({" + initPattern + "})", {}, { timeout: 1000 }), {
  RegExp, String_split: String.prototype.split, String_includes: String.prototype.includes,
  JSON_stringify: JSON.stringify, Object_defineProperties: Object.defineProperties,
});
const fetchInterceptors = [];
const installFetch = runInNewContext(fetchFunctions.join("\n") + fetchImplementation + "\npreventFetchFn;", {
  self: { setTimeout }, Response, safeSelf: () => safe,
  proxyApplyFn: (method, implementation) => {
    assert.equal(method, "fetch");
    fetchInterceptors.push(implementation);
  },
}, { timeout: 1000 });
const fetchDecisions = [];
for (const { scenario, page } of fetchFixture.scenarios) {
  fetchInterceptors.length = 0;
  if (scenario === "active") {
    installFetch(false, "url:/scriptlet-fetch/ad");
  }
  installFetch(false, "method:/^HEAD$/i");
  installFetch(false, "url:'/scriptlet-fetch/control'");
  installFetch(false, "url:/scriptlet-fetch/compound method:POST");
  for (const [field, url, init] of [
    ["ad", page.raw, undefined],
    ["head", page.raw.replace("/ad", "/head"), { method: "head" }],
    ["control", page.raw.replace("/ad", "/control"), undefined],
    ["compoundImplicit", page.raw.replace("/ad", "/compound-implicit"), undefined],
    ["compoundExplicit", page.raw.replace("/ad", "/compound-explicit"), { method: "GET" }],
  ]) {
    const callArgs = [url, init];
    const reflect = index => index >= 0
      ? fetchInterceptors[index]({ callArgs, reflect: () => reflect(index - 1) }) : null;
    const upstream = await reflect(fetchInterceptors.length - 1);
    const observed = page[field];
    assert.equal(observed.length === "0", upstream !== null, scenario + " " + field);
    if (upstream !== null) {
      assert.equal(observed.url, upstream.url);
      assert.equal(observed.status, upstream.status);
      assert.equal(observed.statusText, upstream.statusText);
      assert.equal(observed.body, await upstream.text());
      assert.equal(observed.length, upstream.headers.get("content-length"));
    }
    fetchDecisions.push({ scenario, field, synthetic: upstream !== null });
  }
}
fetchFixture.reference = { version: fixture.reference.version, decisions: fetchDecisions };

const storageFixture = matrix.storage_scriptlet;
assert.ok(storageFixture && !storageFixture.errors.length, "Missing successful storage scriptlet fixture");
const [storageSource, cookieSource] = await Promise.all([
  readFile(join(root, "js/resources/localstorage.js"), "utf8"),
  readFile(join(root, "js/resources/cookie.js"), "utf8"),
]);
const referenceStorage = declaration(storageSource,
  "export function setLocalStorageItemFn(", "registerScriptlet(setLocalStorageItemFn,").replace(/^export /, "");
const allowedStorageValues = declaration(cookieSource,
  "export function getSafeCookieValuesFn(", "registerScriptlet(getSafeCookieValuesFn,").replace(/^export /, "");
function storageMock(entries) {
  const values = new Map(entries);
  return {
    get length() { return values.size; },
    key: index => [...values.keys()][index] ?? null,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
}
storageFixture.reference = { version: fixture.reference.version, decisions: storageFixture.scenarios.map(row => {
  const storageParser = new AstFilterParser({
    trustedSource: row.trusted,
    trustedTokens: new Set(["trusted-set-local-storage-item", "trusted-set-session-storage-item"]),
  });
  const localStorage = storageMock([["dryq-value", "before"], ["dryq-old", "remove-me"], ["dryq-old-other", "keep"],
    ["dryq-trusted", "original"]]);
  const sessionStorage = storageMock([["dryq-value", "session-before"], ["dryq-unlisted", "unchanged"],
    ["dryq-trusted", "session-original"]]);
  const apply = runInNewContext(allowedStorageValues + referenceStorage + "\nsetLocalStorageItemFn;", {
    self: { localStorage, sessionStorage }, safeSelf: () => safe,
  }, { timeout: 1000 });
  const active = [];
  const exceptions = new Set();
  for (const rule of row.rules.trim().split("\n")) {
    storageParser.parse(rule);
    const needsTrust = /#@?#\+js\(trusted-set-(?:local|session)-storage-item,/.test(rule);
    assert.ok(storageParser.isScriptletFilter(), rule);
    if (needsTrust && !row.trusted && !rule.includes("#@#")) {
      assert.ok(storageParser.hasError(), rule);
      continue;
    }
    assert.ok(!storageParser.hasError(), rule);
    if (!rule.startsWith(row.host + "#")) {
      continue;
    }
    const args = storageParser.getScriptletArgs();
    if (rule.includes("#@#")) {
      exceptions.add(JSON.stringify(args));
    } else {
      active.push(args);
    }
  }
  for (const args of active.filter(args => !exceptions.has(JSON.stringify(args)))) {
    const [token, key, value] = args;
    apply(token.includes("session-storage") ? "session" : "local", token.startsWith("trusted-"), key, value);
  }
  const expected = {
    local: localStorage.getItem("dryq-value"),
    session: sessionStorage.getItem("dryq-value"),
    removed: localStorage.getItem("dryq-old"),
    neighbor: localStorage.getItem("dryq-old-other"),
    unlisted: sessionStorage.getItem("dryq-unlisted"),
    trustedLocal: localStorage.getItem("dryq-trusted"),
    trustedSession: sessionStorage.getItem("dryq-trusted"),
    imageLoaded: true,
  };
  assert.deepEqual(row.page, expected, row.scenario);
  return { scenario: row.scenario, expected };
}) };

const attributeFixture = matrix.attribute_scriptlet;
assert.ok(attributeFixture && !attributeFixture.errors.length, "Missing successful attribute scriptlet fixture");
const attrSource = await readFile(join(root, "js/resources/attribute.js"), "utf8");
const refSetAttrFn = declaration(attrSource, "export function setAttrFn(", "registerScriptlet(setAttrFn,")
  .replace(/^export /, "");
const refSetAttr = declaration(attrSource, "export function setAttr(", "registerScriptlet(setAttr,")
  .replace(/^export /, "");
const refRemoveAttr = declaration(attrSource, "export function removeAttr(", "registerScriptlet(removeAttr,")
  .replace(/^export /, "");
const refRemoveClass = declaration(scriptletsSource, "function removeClass(", "builtinScriptlets.push({");
const attributeParser = new AstFilterParser();
attributeFixture.reference = { version: fixture.reference.version, decisions: attributeFixture.scenarios.map(row => {
  class Element {
    constructor(value) { this.attributes = new Map([["data-dryq-value", value]]); this.onclick = null; }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    setAttribute(name, value) { this.attributes.set(name, value); }
    hasAttribute(name) { return this.attributes.has(name); }
    removeAttribute(name) { this.attributes.delete(name); }
  }
  const prepareRemoval = element => {
    element.setAttribute("data-remove", "yes");
    element.setAttribute("title", "visible");
    element.setAttribute("aria-description", "passive");
    return element;
  };
  const initial = prepareRemoval(new Element("before"));
  const control = prepareRemoval(new Element("control"));
  const targets = [initial];
  function classNode(...tokens) {
    const classes = new Set(tokens);
    return { classes, classList: { remove(...values) {
      const previousSize = classes.size;
      values.forEach(value => classes.delete(value));
      if (classes.size !== previousSize) {
        classObservers.forEach(callback => pendingClassMutations.add(callback));
      }
    } } };
  }
  const classInitial = classNode("fixture-target", "strip-a", "strip-b", "keep");
  const classControl = classNode("strip-a", "strip-b", "keep");
  const defaultClass = classNode("default-cut", "keep");
  const classTargets = [classInitial, classControl];
  const classObservers = [];
  const classCallbacks = [];
  const pendingClassMutations = new Set();
  const classParent = classNode("bar");
  const classChild = classNode("child", "foo");
  const parent = new Element("parent");
  const child = new Element("child");
  const grandchild = new Element("grandchild");
  const textTarget = new Element("text");
  let hasText = false;
  const callbacks = [];
  const observers = [];
  const document = { documentElement: new Element("root"), readyState: "complete", querySelectorAll(selector) {
    if (selector === "[data-dryq-target]") {
      return [...targets];
    }
    if (selector === "[data-dryq-target][data-remove],[data-dryq-target][title]") {
      return targets.filter(node => node.hasAttribute("data-remove") || node.hasAttribute("title"));
    }
    if (selector === "[aria-description]") {
      return [...targets, control].filter(node => node.hasAttribute("aria-description"));
    }
    if (selector === "#class-parent:not(.bar) .child.foo") {
      return !classParent.classes.has("bar") && classChild.classes.has("foo") ? [classChild] : [];
    }
    if (selector === "#class-parent.bar") {
      return classParent.classes.has("bar") ? [classParent] : [];
    }
    if (selector === ".default-cut") {
      return defaultClass.classes.has("default-cut") ? [defaultClass] : [];
    }
    if (selector === ".fixture-target.strip-a,.fixture-target.strip-b") {
      return classTargets.filter(node => node.classes.has("fixture-target") &&
        (node.classes.has("strip-a") || node.classes.has("strip-b")));
    }
    if (selector === "#nested div:not([data-mark]) > div") {
      return [parent, child].flatMap((node, index) =>
        node.getAttribute("data-mark") === null ? [[child, grandchild][index]] : []);
    }
    assert.equal(selector, "#text-only:not(:empty)");
    return hasText ? [textTarget] : [];
  } };
  const { setAttr, removeAttr, removeClass } = runInNewContext(
    refSetAttrFn + refSetAttr + refRemoveAttr + refRemoveClass + "\n({setAttr, removeAttr, removeClass});", {
    safeSelf: () => safe, runAt: action => action(), document,
    CSS: { escape: token => { assert.match(token, /^[a-z-]+$/); return token; } },
    onIdleFn: callback => classCallbacks.push(callback),
    self: { Node: Element, requestAnimationFrame: callback => callbacks.push(callback) },
    MutationObserver: class {
      constructor(callback) { this.callback = callback; }
      observe(_document, options) {
        this.callbacks = options.attributeFilter?.includes("class") ? classObservers : observers;
        this.callbacks.push(this.callback);
      }
      disconnect() {
        const index = this.callbacks?.indexOf(this.callback) ?? -1;
        if (index >= 0) this.callbacks.splice(index, 1);
      }
    },
  }, { timeout: 1000 });
  const active = [];
  const exceptions = new Set();
  for (const rule of row.rules.trim().split("\n")) {
    attributeParser.parse(rule);
    assert.ok(attributeParser.isScriptletFilter() && !attributeParser.hasError(), rule);
    const [token, ...args] = attributeParser.getScriptletArgs();
    const remove = token === "ra" || token === "remove-attr";
    const classes = token === "rc" || token === "remove-class";
    if (remove && args[0] === "onmouseenter") {
      continue;
    }
    const action = classes ? "class" : remove ? "remove" : "set";
    const key = JSON.stringify([action, ...args]);
    if (rule.includes("#@#")) {
      exceptions.add(key);
    } else {
      active.push({ action, args, key });
    }
  }
  for (const { action, args, key } of active) {
    if (!exceptions.has(key)) {
      ({ class: removeClass, remove: removeAttr, set: setAttr }[action])(...args);
    }
  }
  for (const callback of pendingClassMutations) {
    if (classObservers.includes(callback)) {
      callback([{ type: "attributes", addedNodes: [], removedNodes: [] }]);
    }
  }
  pendingClassMutations.clear();
  classCallbacks.splice(0).forEach(callback => callback());
  const firstClasses = [...classInitial.classes];
  classInitial.classes.add("strip-a");
  classObservers.forEach(callback => callback([{ type: "attributes", addedNodes: [], removedNodes: [] }]));
  classCallbacks.splice(0).forEach(callback => callback());
  const afterClassMutation = [...classInitial.classes];
  const lateClasses = classNode("fixture-target", "strip-a", "strip-b", "keep");
  classTargets.push(lateClasses);
  classObservers.forEach(callback => callback([{ type: "childList", addedNodes: [{ nodeType: 1 }], removedNodes: [] }]));
  classCallbacks.splice(0).forEach(callback => callback());
  const nested = [child, grandchild].map(node => node.getAttribute("data-mark"));
  hasText = true;
  observers.forEach(callback => callback([{ addedNodes: [{ nodeType: 3 }] }]));
  callbacks.splice(0).forEach(callback => callback());
  const afterText = textTarget.getAttribute("data-mark");
  const late = prepareRemoval(new Element("before"));
  targets.push(late);
  observers.forEach(callback => callback([{ addedNodes: [{ nodeType: 1 }] }]));
  callbacks.splice(0).forEach(callback => callback());
  const read = node => Object.fromEntries(["value", "count", "empty", "unsupported"].map(
    key => [key, node.getAttribute("data-dryq-" + key)]));
  const expected = { initial: read(initial), late: read(late), control: read(control),
    handler: initial.getAttribute("onclick"), nested, afterText,
    removed: [initial, late, control].map(node => [node.getAttribute("data-remove"), node.getAttribute("title")]),
    mouseHandler: "return false",
    passive: [initial, late, control].map(node => node.getAttribute("aria-description")),
    classResults: [firstClasses, afterClassMutation, [...lateClasses.classes], [...classControl.classes],
      [...defaultClass.classes], [...classChild.classes]] };
  assert.deepEqual(row.page, expected, row.scenario);
  return { scenario: row.scenario, expected };
}) };

const jsonFixture = matrix.json_scriptlet;
assert.ok(jsonFixture && !jsonFixture.errors.length, "Missing successful JSON scriptlet fixture");
const [pruneSource, objectPruneSource] = await Promise.all([
  readFile(join(root, "js/resources/json-prune.js"), "utf8"),
  readFile(join(root, "js/resources/object-prune.js"), "utf8"),
]);
const referenceFindOwner = declaration(objectPruneSource, "function objectFindOwnerFn(",
  "registerScriptlet(objectFindOwnerFn,");
const referenceObjectPrune = declaration(objectPruneSource, "export function objectPruneFn(",
  "registerScriptlet(objectPruneFn,").replace(/^export /, "");
const referenceJsonPrune = declaration(pruneSource, "function jsonPrune(", "registerScriptlet(jsonPrune,");
const jsonSafe = { ...safe, Object_hasOwn: (object, key) => Object.prototype.hasOwnProperty.call(object, key) };
jsonFixture.reference = { version: fixture.reference.version, decisions: jsonFixture.scenarios.map(row => {
  let intercept;
  const install = runInNewContext(referenceFindOwner + referenceObjectPrune + referenceJsonPrune + "\njsonPrune;", {
    safeSelf: () => jsonSafe,
    proxyApplyFn: (method, implementation) => {
      assert.equal(method, "JSON.parse");
      intercept = implementation;
    },
  }, { timeout: 1000 });
  if (row.scenario === "active") {
    install("ads.banner impression", "meta.enabled meta.flags");
  }
  const parse = text => intercept ? intercept({ reflect: () => JSON.parse(text) }) : JSON.parse(text);
  const matching = parse('{"ads":{"banner":"ad","keep":"content"},"impression":4,"meta":{"enabled":false,"flags":null}}');
  const missingNeedle = parse('{"impression":4,"ads":{"banner":"ad","keep":"content"},"meta":{"enabled":false}}');
  assert.deepEqual(row.page.matching, matching, row.scenario);
  assert.deepEqual(row.page.missingNeedle, missingNeedle, row.scenario);
  return { scenario: row.scenario, matching, missingNeedle };
}) };

const currentScriptFixture = matrix.current_script_abort;
assert.ok(currentScriptFixture && !currentScriptFixture.errors.length, "Missing current-script abort fixture");
const currentScriptSource = await readFile(join(root, "js/resources/abort-current-script.js"), "utf8");
const refCurrentScriptAbort = declaration(currentScriptSource, "function abortCurrentScriptFn(",
  "registerScriptlet(abortCurrentScriptFn");
currentScriptFixture.reference = { version: fixture.reference.version, decisions: currentScriptFixture.scenarios.map(row => {
  const oracle = [
    "class Node { constructor(text) { this.text = text; } get textContent() { return this.text; } }",
    "class HTMLScriptElement extends Node {}",
    "const document = { currentScript: null, createElement: name => ({tagName: name.toUpperCase()}) };",
    "const self = {};",
    "const trapPropertyFn = (target, traps) => {",
    "  const segments = target.split('.');",
    "  const owner = segments.length === 1 ? globalThis : segments[0] === 'document' ? document : globalThis[segments[0]];",
    "  const name = segments[segments.length - 1];",
    "  const previous = owner[name];",
    "  Object.defineProperty(owner, name, traps);",
    "  return previous;",
    "};",
    refCurrentScriptAbort,
    row.scenario !== "excepted" ? "abortCurrentScriptFn('__dryqAcs237', 'dryq-active237');" : "",
    "abortCurrentScriptFn('document.createElement', '/dryq-active237/');",
    row.scenario !== "excepted" ? "abortCurrentScriptFn('Date.now', 'dryq-clock609');" : "",
    row.scenario !== "excepted" ? "abortCurrentScriptFn('Object.defineProperty', 'dryq-define614');" : "",
    "const check = action => { try { return action(); } catch (error) { return error.name; } };",
    "const defineSample = () => check(() => Object.defineProperty({}, 'value', {value: 4}).value);",
    "document.currentScript = new HTMLScriptElement('control');",
    "globalThis.__dryqAcs237 = 7;",
    "document.currentScript = new HTMLScriptElement('/* dryq-active237 */');",
    "const active = [check(() => __dryqAcs237), check(() => { __dryqAcs237 = 8; return 'written'; }),",
    "  check(() => document.createElement('span').tagName)];",
    "document.currentScript = new HTMLScriptElement('/* dryq-clock609 */');",
    "const clock = {inline: check(() => typeof Date.now())};",
    "document.currentScript = new HTMLScriptElement('/* dryq-define614 */');",
    "const define = {inline: defineSample()};",
    "document.currentScript = new HTMLScriptElement('ordinary');",
    "const control = [__dryqAcs237, document.createElement('b').tagName];",
    "clock.control = check(() => typeof Date.now());",
    "define.control = defineSample();",
    "__dryqAcs237 = 9;",
    "document.currentScript = null;",
    "const callback = [__dryqAcs237, document.createElement('i').tagName];",
    "clock.callback = check(() => typeof Date.now());",
    "define.callback = defineSample();",
    "JSON.stringify({active, control, callback, clock, define, fixtureErrors: []});",
  ].join("\n");
  const expected = JSON.parse(runInNewContext(oracle,
    { safeSelf: () => safe, getExceptionTokenFn: () => "dryq-reference237" }, { timeout: 1000 }));
  assert.deepEqual(row.page, expected, row.scenario);
  return { scenario: row.scenario, expected };
}) };
const xhrFixture = matrix.xhr_scriptlet;
assert.ok(xhrFixture && !xhrFixture.errors.length, "Missing successful XHR scriptlet fixture");
const xhrSource = await readFile(join(root, "js/resources/prevent-xhr.js"), "utf8");
const xhrImplementation = declaration(xhrSource, "function preventXhrFn(", "registerScriptlet(preventXhrFn,");
const xhrDecisions = [];
for (const { scenario, page } of xhrFixture.scenarios) {
  const xhrInterceptors = new Map();
  const installXhr = runInNewContext(fetchFunctions.join("\n") + xhrImplementation + "\npreventXhrFn;", {
    Event, scriptletGlobals: {}, safeSelf: () => safe,
    proxyApplyFn: (method, implementation) => xhrInterceptors.set(method, implementation),
  }, { timeout: 1000 });
  if (scenario === "active") {
    installXhr(false, "url:/scriptlet-xhr/ad method:/^GET$/");
  }
  for (const [field, method] of [["matching", "GET"], ["control", "GET"], ["differentMethod", "POST"]]) {
    const actual = page[field];
    const raw = new URL(actual.snapshot.responseURL, "http://127.0.0.1");
    const path = raw.pathname + raw.search;
    const upstream = await new Promise((resolve, reject) => {
      const open = xhrInterceptors.get("XMLHttpRequest.prototype.open");
      const send = xhrInterceptors.get("XMLHttpRequest.prototype.send");
      if (!open || !send) {
        resolve(null);
        return;
      }
      const deadline = setTimeout(() => reject(new Error("Pinned XHR did not complete")), 1000);
      const observedEvents = [];
      const instance = {
        responseType: "",
        dispatchEvent(event) {
          observedEvents.push([event.type, this.readyState, event instanceof Event, event.isTrusted]);
          if (event.type === "loadend") {
            clearTimeout(deadline);
            resolve({ events: observedEvents, snapshot: {
              contents: this.responseText, response: this.response,
              readyState: this.readyState, status: this.status,
              statusText: this.statusText, responseURL: this.responseURL,
            } });
          }
        },
      };
      open({ thisArg: instance, callArgs: [method, path, true], reflect() {} });
      send({ thisArg: instance, callArgs: [], reflect() { clearTimeout(deadline); resolve(null); } });
    });
    assert.equal(actual.snapshot.contents === "", upstream !== null, scenario + " " + field);
    if (upstream !== null) {
      assert.deepEqual(actual.snapshot, upstream.snapshot, scenario + " " + field);
      assert.deepEqual(actual.events, upstream.events, scenario + " " + field);
    }
    xhrDecisions.push({ scenario, field, synthetic: upstream !== null });
  }
}
xhrFixture.reference = { version: fixture.reference.version, decisions: xhrDecisions };

const stackAbortFixture = matrix.stack_abort;
assert.ok(stackAbortFixture && !stackAbortFixture.errors.length, "Missing stack abort fixture");
const stackSource = await readFile(join(root, "js/resources/stack-trace.js"), "utf8");
const refMatchesStack = declaration(
  stackSource, "function matchesStackTraceFn(", "registerScriptlet(matchesStackTraceFn");
const refStackAbort = declaration(stackSource, "function abortOnStackTrace(", "registerScriptlet(abortOnStackTrace");
const stackDecisions = stackAbortFixture.scenarios.filter(row => row.scenario !== "tampered").map(row => {
  const oracle = [
    "const window = globalThis;",
    "const self = { location: { href: 'https://page.test/' } };",
    "const safeSelf = () => ({ Error, String_split: String.prototype.split, RegExp_exec: RegExp.prototype.exec,",
    "  initPattern: needle => ({needle}), testPattern: (details, stack) => stack.includes(details.needle),",
    "  parseVarargs: () => ({}), logLevel: 0, uboLog(){} });",
    "const getExceptionTokenFn = () => 'dryq-stack-reference-token';",
    "globalThis.ResizeObserver = function ResizeObserver() {};",
    "const resize = globalThis.ResizeObserver;",
    refMatchesStack,
    refStackAbort,
    row.scenario === "active" ? "abortOnStackTrace('Promise', 'dryqStackReadNeedle');" : "",
    row.scenario !== "outside-scope" ? "abortOnStackTrace('ResizeObserver', 'dryqStackWriteNeedle');" : "",
    "const check = action => { try { action(); return 'passed'; } catch (error) { return error.name; } };",
    "function dryqStackReadNeedle() { return check(() => globalThis.Promise); }",
    "function dryqStackWriteNeedle() { return check(() => { globalThis.ResizeObserver = resize; }); }",
    "JSON.stringify([dryqStackReadNeedle(), dryqStackWriteNeedle()]);",
  ].join("\n");
  const expected = JSON.parse(runInNewContext(oracle, { URL }, { timeout: 1000, filename: "stack-reference.js" }));
  assert.deepEqual([row.page.reading.outcome, row.page.writing.outcome], expected, row.scenario);
  return { scenario: row.scenario, expected };
});
assert.equal(stackDecisions.length, 3);
stackAbortFixture.reference = { version: fixture.reference.version, decisions: stackDecisions };

await writeFile(matrixPath, JSON.stringify(matrix, null, 2) + "\n");
assert.deepEqual(rows.filter(row => !row.agrees), [], "Nested text relation differs from pinned upstream tasks");
console.log(`Matched ${rows.length} nested procedural snapshots with pinned upstream compiler and conditional/text tasks.`);
