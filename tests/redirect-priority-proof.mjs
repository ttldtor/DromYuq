// Run with the index.js from the pinned uBlock Origin 1.77.4 Node package.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [packagePath] = process.argv.slice(2);
if (!packagePath || process.argv.length !== 3) {
  throw new Error("Usage: node redirect-priority-proof.mjs UBO_INDEX");
}
const entry = pathToFileURL(resolve(packagePath));
const { pslInit, StaticNetFilteringEngine } = await import(entry.href);
const { default: staticEngine } = await import(new URL("./js/static-net-filtering.js", entry).href);
const { FilteringContext } = await import(new URL("./js/filtering-context.js", entry).href);
const { CompiledListReader, CompiledListWriter } = await import(new URL("./js/static-filtering-io.js", entry).href);
pslInit("test\n");
const engine = await StaticNetFilteringEngine.create({ noPSL: true });
const known = new Set(["1x1.gif", "2x2.png", "3x2.png", "32x32.png"]);
const redirectEngine = {
  hasToken(token) { return known.has(token); },
  tokenToURL(context, token) { return known.has(token) ? "fixture:" + token : undefined; },
};
const base = "||ads.test^$image";
const tests = [
  ["important-lower-priority", [base + ",redirect=1x1.gif:5", base + ",redirect=2x2.png:-5,important"]],
  ["important-higher-priority", [base + ",redirect=1x1.gif:-5", base + ",redirect=2x2.png:5,important"]],
  ["important-exact-redirect", [base + ",redirect=1x1.gif:2,important", "@@" + base + ",redirect=1x1.gif:2"]],
  ["important-exact-redirect-rule", [base + ",redirect-rule=1x1.gif:2,important", "@@" + base + ",redirect-rule=1x1.gif:2"]],
  ["ordinary-exact-redirect", [base + ",redirect=1x1.gif:2", "@@" + base + ",redirect=1x1.gif:2"]],
  ["ordinary-exact-redirect-rule", [base + ",redirect=1x1.gif:2", "@@" + base + ",redirect-rule=1x1.gif:2"]],
  ["important-broad-exception", [base + ",redirect=1x1.gif:2,important", "@@" + base + ",redirect-rule"]],
  ["ordinary-broad-exception", [base + ",redirect=1x1.gif:2", "@@" + base + ",redirect-rule"]],
  ["important-exact-and-lower", [base + ",redirect=1x1.gif:5,important", base + ",redirect=2x2.png:1", "@@" + base + ",redirect-rule=1x1.gif:5"]],
  ["ordinary-exact-and-lower", [base + ",redirect=1x1.gif:5", base + ",redirect=2x2.png:1", "@@" + base + ",redirect-rule=1x1.gif:5"]],
  ["ordinary-allow-important", [base + ",redirect=1x1.gif:2,important", "@@" + base]],
  ["modifier-only", [base + ",redirect-rule=1x1.gif:2,important"]],
  ["modifier-independent-block", [base, base + ",redirect-rule=1x1.gif:2,important"]],
  ["nonmatching-resource", [base + ",redirect=1x1.gif:2,important"], "script"],
  ["nonmatching-source", [base + ",redirect=1x1.gif:2,important,domain=other.test"], "image"],
];
function snapshot(url, type) {
  const context = new FilteringContext();
  context.setURL(url);
  context.setType(type);
  context.setDocOriginFromURL("https://page.test/");
  const decision = staticEngine.matchRequest(context);
  const describe = directive => ({ value: directive.value, bits: directive.bits, raw: directive.logData().raw });
  const matching = (staticEngine.matchAndFetchModifiers(context, "redirect-rule") || []).map(describe);
  const directives = staticEngine.redirectRequest(redirectEngine, context);
  return { decision, matching, redirectURL: context.redirectURL || null,
    directives: directives ? directives.map(describe) : [] };
}

const results = [];
try {
  for (const [name, rules, type = "image"] of tests) {
    staticEngine.reset();
    const events = [];
    const compiled = engine.compileList({ name, raw: rules.join("\n") + "\n" },
      engine.createCompiler(), new CompiledListWriter(), { events });
    if (!compiled) throw new Error("Reference compilation produced no list for " + name);
    staticEngine.fromCompiled(new CompiledListReader(compiled));
    staticEngine.freeze();

    const url = new URL("https://ads.test/path?x=1");
    url.searchParams.set("dryqcase", name);
    // Keep the measurements synchronous so the scheduled optimizer cannot interleave.
    const before = snapshot(url.href, type);
    staticEngine.optimize(0);
    const optimized = snapshot(url.href, type);
    results.push({ name, type, url: url.href, rules, events, before, optimized });
  }
  process.stdout.write(JSON.stringify({ reference: "uBlock Origin 1.77.4", results }, null, 2) + "\n");
} finally {
  await StaticNetFilteringEngine.release();
}
