// Pinned reference experiment. Run in the pinned 1.77.4 workflow:
// node optimizer-order-proof.mjs /path/to/verified-reference/index.js > optimizer-order-proof.json
// The caller verifies the reference archive; this helper does not fetch files or verify that archive itself.
// Input: the generated Node package with the matching js/ tree. Output: JSON on stdout; failures exit nonzero.
// No product files are changed. Fixture URLs represent token selection, not actual image bytes or MIME.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [packagePath] = process.argv.slice(2);
if (!packagePath || process.argv.length !== 3) {
  throw new Error("Usage: node optimizer-order-proof.mjs UBO_INDEX");
}
const entry = pathToFileURL(resolve(packagePath));
const { pslInit, StaticNetFilteringEngine } = await import(entry.href);
const { default: staticEngine } = await import(new URL("./js/static-net-filtering.js", entry).href);
const { FilteringContext } = await import(new URL("./js/filtering-context.js", entry).href);
const { CompiledListReader, CompiledListWriter } = await import(new URL("./js/static-filtering-io.js", entry).href);
pslInit("test\n");
const engine = await StaticNetFilteringEngine.create({ noPSL: true });
const tokens = ["1x1.gif", "2x2.png", "3x2.png", "32x32.png"];
const known = new Set(tokens);
const redirectEngine = {
  hasToken(token) { return known.has(token); },
  tokenToURL(context, token) { return known.has(token) ? "fixture:" + token : undefined; },
};
const tests = [];

function add(name, rules, options = {}) {
  tests.push({ name, rules, origin: "https://page.test/", target: "https://ads.test/orderprobe/path", ...options });
}

// Explicit :0 keeps otherwise equal modifier values distinct during uBO's value-keyed deduplication.
// It adds no priority advantage: every value below has default or explicitly zero priority.
const values = [...tokens, "1x1.gif:0", "2x2.png:0"];
for (const family of ["origin", "regex"]) {
  for (const count of [4, 5, 6]) {
    const members = Array.from({ length: count }, (_, index) => {
      const pattern = family === "origin" ? "/orderprobe/path" : `/\\/orderprobe\\/(?:path)?(?:v${index})?/`;
      const domain = family === "origin" ? `,domain=page.test|variant${index}.test` : "";
      return `${pattern}$image,redirect=${values[index]}${domain}`;
    });
    for (const reversed of [false, true]) {
      const ordered = reversed ? members.slice().reverse() : members;
      add(`${family}-${count}-${reversed ? "reverse" : "forward"}`, ordered, { family, coalescibleCount: count });
      // The control shares the token/category but is not eligible for origin/regex coalescing.
      const control = "/orderprobe/path$image,redirect=3x2.png:0";
      add(`${family}-${count}-${reversed ? "reverse" : "forward"}-mixed`, [...ordered, control],
          { family, coalescibleCount: count, controlPhysicalLine: count + 1 });
    }
  }
}

for (const [party, origin] of [["3p", "https://page.test/"], ["1p", "https://ads.test/"]]) {
  const categories = [
    "/orderprobe/path$redirect=1x1.gif",
    "/orderprobe/path$image,redirect=2x2.png",
    `/orderprobe/path$${party},redirect=3x2.png`,
    `/orderprobe/path$image,${party},redirect=32x32.png`,
  ];
  for (const reversed of [false, true]) {
    const ordered = reversed ? categories.slice().reverse() : categories;
    add(`categories-${party}-${reversed ? "reverse" : "forward"}`, ordered, { family: "categories", origin });
    add(`typed-${party}-${reversed ? "reverse" : "forward"}`,
        reversed ? categories.slice(0, 2).reverse() : categories.slice(0, 2), { family: "categories", origin });
    add(`party-${party}-${reversed ? "reverse" : "forward"}`,
        reversed ? [categories[2], categories[0]] : [categories[0], categories[2]], { family: "categories", origin });
  }
}

add("standalone-modifiers-five-origins", values.slice(0, 5).map((value, index) =>
  `/orderprobe/path$image,redirect-rule=${value},domain=page.test|variant${index}.test`),
    { family: "standalone", coalescibleCount: 5 });

function describe(directive) {
  const log = directive.logData();
  return { value: directive.value, bits: directive.bits, tokenHash: directive.th, raw: log.raw };
}

function contextFor(url, origin) {
  const context = new FilteringContext();
  context.setURL(url);
  context.setType("image");
  context.setDocOriginFromURL(origin);
  return context;
}

function snapshot(url, origin) {
  const context = contextFor(url, origin);
  const decision = staticEngine.matchRequest(context);
  const modifiers = (staticEngine.matchAndFetchModifiers(context, "redirect-rule") || []).map(describe);
  const directives = staticEngine.redirectRequest(redirectEngine, context);
  return { decision, modifiers, directives: directives ? directives.map(describe) : [],
    redirectURL: context.redirectURL || null };
}

function compile(rules, name) {
  staticEngine.reset();
  const events = [];
  const compiler = engine.createCompiler();
  const compiled = engine.compileList({ name, raw: rules.join("\n") + "\n" }, compiler,
                                      new CompiledListWriter(), { events });
  if (!compiled || events.some(event => event.type === "error")) {
    throw new Error(`Reference compilation failed for ${name}: ${JSON.stringify(events)}`);
  }
  staticEngine.fromCompiled(new CompiledListReader(compiled));
  // The Node useLists() helper optimizes immediately, so it cannot produce an unoptimized baseline.
  // freeze() alone commits the rules and schedules deferred optimization. All measurements below are synchronous.
  staticEngine.freeze();
  return events;
}

function selectedTokens(rules) {
  return rules.map((raw, index) => {
    const compiler = engine.createCompiler();
    const events = [];
    engine.compileList({ name: "token-metadata", raw: raw + "\n" }, compiler,
                       new CompiledListWriter(), { events });
    return { line: index + 1, raw, selectedToken: compiler.token || null, tokenHash: compiler.tokenHash,
      party: compiler.party, typeBits: compiler.typeBits, events };
  });
}

const results = [];
try {
  for (const test of tests) {
    const tokenMetadata = selectedTokens(test.rules);
    const sameTokenGroup = new Set(tokenMetadata.map(row => row.tokenHash)).size === 1;
    if (!sameTokenGroup) {
      throw new Error(`Fixture does not share one token bucket: ${test.name}: ${JSON.stringify(tokenMetadata)}`);
    }
    const events = compile(test.rules, test.name);
    const distinct = new URL(test.target);
    distinct.searchParams.set("dryqcase", test.name);
    const url = distinct.href;
    const pendingBefore = staticEngine.unitsToOptimize.map(({ bits, tokenHash }) => ({ bits, tokenHash }));
    const before = snapshot(url, test.origin);
    if (before.modifiers.length !== test.rules.length) {
      throw new Error(`Fixture lost a modifier before optimization: ${test.name}: ${JSON.stringify(before)}`);
    }
    const beforeRepeated = snapshot(url, test.origin);
    // optimize(0) cancels the queued optimizer task and drains all pending buckets synchronously.
    // Neither the list nor known-token membership changes. Reusing the exact URL is valid within this pair.
    staticEngine.optimize(0);
    const after = snapshot(url, test.origin);
    // Independently invalidate URL-tokenizer cache without recompiling or changing filter membership.
    staticEngine.matchRequest(contextFor(`https://cache-control.test/${test.name}`, test.origin));
    const afterRetokenized = snapshot(url, test.origin);
    results.push({ ...test, url, sameTokenGroup, tokenMetadata, compilationEvents: events,
      pendingBefore, pendingAfter: staticEngine.unitsToOptimize.length,
      before, beforeRepeated, after, afterRetokenized,
      beforeRepeatStable: JSON.stringify(before) === JSON.stringify(beforeRepeated),
      afterRetokenizationStable: JSON.stringify(after) === JSON.stringify(afterRetokenized),
      changed: JSON.stringify(before) !== JSON.stringify(after),
      winnerChanged: before.redirectURL !== after.redirectURL,
      modifierOrderChanged: JSON.stringify(before.modifiers) !== JSON.stringify(after.modifiers) });
  }
  process.stdout.write(JSON.stringify({ reference: "uBlock Origin 1.77.4",
    compilerVersion: staticEngine.compilerVersion, selfieVersion: staticEngine.selfieVersion,
    mode: "direct-compile-freeze / synchronous-optimize(0)",
    notes: ["useLists is bypassed because it eagerly optimizes in the pinned Node package.",
      "Each list gets a distinct target URL; before and after within a list use exactly the same URL.",
      "No await occurs between freeze and before/after snapshots; deferred optimizer tasks cannot interleave.",
      "Zero-priority spelling variants avoid collapsing all threshold candidates to four modifier values.",
      "Fixture redirect URLs test selection only; MIME and resource bytes are outside this experiment."],
    sources: ["platform/nodejs/index.js: useLists, compileList",
      "src/js/static-net-filtering.js: FilterCompiler, FilterBucket.optimizeMatch",
      "src/js/static-net-filtering.js: matchAndFetchModifiers, redirectRequest"],
    results }, null, 2) + "\n");
} finally {
  await StaticNetFilteringEngine.release();
}
