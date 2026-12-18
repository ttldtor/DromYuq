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
pslInit("test\n");
const engine = await StaticNetFilteringEngine.create({ noPSL: true });
const known = new Set(["1x1.gif", "2x2.png", "3x2.png", "32x32.png"]);
const redirectEngine = {
  hasToken(token) { return known.has(token); },
  tokenToURL(context, token) { return known.has(token) ? "fixture:" + token : undefined; },
};
const tests = [
  ["standalone", ["||ads.test^$image,redirect-rule=1x1.gif"]],
  ["standalone-with-block", ["||ads.test^$image", "||ads.test^$image,redirect-rule=1x1.gif"]],
  ["important", ["||ads.test^$image,redirect=1x1.gif:5", "||ads.test^$image,redirect=2x2.png:-5,important"]],
  ["equal-forward", ["||ads.test^$image,redirect=1x1.gif", "||ads.test^$image,redirect=2x2.png"]],
  ["equal-reverse", ["||ads.test^$image,redirect=2x2.png", "||ads.test^$image,redirect=1x1.gif"]],
  ["positive", ["||ads.test^$image,redirect=1x1.gif:1", "||ads.test^$image,redirect=2x2.png:2"]],
  ["negative", ["||ads.test^$image,redirect=1x1.gif:-1", "||ads.test^$image,redirect=2x2.png:-2"]],
  ["path-forward", ["||ads.test^$image,redirect=1x1.gif", "||ads.test/path^$image,redirect=2x2.png"]],
  ["path-reverse", ["||ads.test/path^$image,redirect=2x2.png", "||ads.test^$image,redirect=1x1.gif"]],
  ["host-forward", ["||ads.test^$image,redirect=1x1.gif", "||sub.ads.test^$image,redirect=2x2.png"]],
  ["host-child-only", ["||sub.ads.test^$image,redirect=2x2.png"]],
  ["host-long-label-child", ["||ads.test^$image,redirect=1x1.gif", "||subdomain.ads.test^$image,redirect=2x2.png"],
    "https://subdomain.ads.test/path?x=1"],
  ["host-child-parent-priority", ["||sub.ads.test^$image,redirect=2x2.png:5", "||ads.test^$image,redirect=1x1.gif:1"]],
  ["host-child-path", ["||sub.ads.test/path^$image,redirect=2x2.png", "||ads.test^$image,redirect=1x1.gif"]],
  ["host-child-domain", ["||sub.ads.test^$image,redirect=2x2.png,domain=page.test", "||ads.test^$image,redirect=1x1.gif"]],
  ["host-child-party", ["||sub.ads.test^$image,redirect=2x2.png,3p", "||ads.test^$image,redirect=1x1.gif"]],
  ["host-grandchild", ["||sub.ads.test^$image,redirect=2x2.png", "||ads.test^$image,redirect=1x1.gif"],
    "https://nest.sub.ads.test/path?x=1"],
  ["host-port", ["||sub.ads.test^$image,redirect=2x2.png", "||ads.test^$image,redirect=1x1.gif"],
    "https://sub.ads.test:8443/path?x=1"],
  ["host-reverse", ["||sub.ads.test^$image,redirect=2x2.png", "||ads.test^$image,redirect=1x1.gif"]],
  ["exception", ["||ads.test^$image,redirect=1x1.gif", "@@||ads.test^$image"]],
  ["directive-exception", ["||ads.test^$image,redirect=1x1.gif", "@@||ads.test^$image,redirect-rule"]],
  ["token-exception", ["||ads.test^$image,redirect=1x1.gif", "@@||ads.test^$image,redirect-rule=1x1.gif"]],
  ["other-token-exception", ["||ads.test^$image,redirect=1x1.gif", "@@||ads.test^$image,redirect-rule=2x2.png"]],
];
const results = [];
try {
  for (const [name, rules, url = "https://sub.ads.test/path?x=1"] of tests) {
    await engine.useLists([{ name, raw: rules.join("\n") + "\n" }]);
    const context = new FilteringContext();
    // Invalidate the reference URL tokenizer's cache between freshly compiled lists.
    const distinct = new URL(url);
    distinct.searchParams.set("dryqcase", name);
    context.setURL(distinct.href);
    context.setType("image");
    context.setDocOriginFromURL("https://page.test/");
    const decision = staticEngine.matchRequest(context);
    const directives = staticEngine.redirectRequest(redirectEngine, context);
    results.push({ name, url: distinct.href, rules, decision, redirectURL: context.redirectURL || null,
      directives: directives ? directives.map(d => ({ value: d.value, bits: d.bits, raw: d.logData().raw })) : [] });
  }
  process.stdout.write(JSON.stringify({ reference: "uBlock Origin 1.77.4", results }, null, 2) + "\n");
} finally {
  await StaticNetFilteringEngine.release();
}
