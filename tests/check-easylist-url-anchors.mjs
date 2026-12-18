// Probe physical EasyList rows against the pinned static network engine.
// URL strings are data inputs only. The probe does not make browser requests.
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [referencePath, outputPath] = process.argv.slice(2);
const { pslInit, StaticNetFilteringEngine } = await import(pathToFileURL(resolve(referencePath)).href);
const engine = await StaticNetFilteringEngine.create({ noPSL: true });
const windows = [
  [1386, "|javascript:*setTimeout$popup", [
    ["https://source.test/", "javascript:setTimeout", "popup"],
    ["https://source.test/", "javascript:void(setTimeout)", "popup"],
    ["https://source.test/", "https://target.test/javascript:setTimeout", "popup"],
  ]],
  [1387, "|javascript:*window.location$popup", [
    ["https://source.test/", "javascript:void(window.location)", "popup"],
    ["https://source.test/", "https://target.test/javascript:window.location", "popup"],
  ]],
  [1389, "|data:text$popup,domain=~clker.com", [
    ["https://source.test/", "data:text/html,Example", "popup"],
    ["https://clker.com/", "data:text/html,Example", "popup"],
    ["https://sub.clker.com/", "data:text/html,Example", "popup"],
    ["https://source.test/", "data:application/json,%7B%7D", "popup"],
  ]],
  [1390, "|dddata:text$popup", [
    ["https://source.test/", "dddata:text/html,Example", "popup"],
    ["https://source.test/", "data:text/html,Example", "popup"],
  ]],
  [63976, "|167.206.10.148^", [
    ["https://source.test/", "http://167.206.10.148/a", "script"],
    ["https://source.test/", "https://167.206.10.148:8443/a", "script"],
    ["https://source.test/", "167.206.10.148/a", "script"],
    ["https://source.test/", "167.206.10.1489/a", "script"],
  ]],
  [82607, "@@|data:text^$popup,domain=box.com|clker.com|labcorp.com", [
    ["https://box.com/", "data:text/html,Example", "popup"],
    ["https://source.test/", "data:text/html,Example", "popup"],
    ["https://labcorp.com/", "data:textual,Example", "popup"],
  ]],
];
try {
  pslInit("test\ncom\n");
  const rows = [];
  for (const [line, rule, inputs] of windows) {
    const rules = line === 82607 ? ["|data:text$popup", rule] : [rule];
    await engine.useLists([{ name: String(line), raw: rules.join("\n") + "\n" }]);
    const decisions = inputs.map(([originURL, url, type]) => ({
      originURL, url, type, decision: engine.matchRequest({ originURL, url, type }),
    }));
    rows.push({ line, rules, decisions });
  }
  await writeFile(outputPath, JSON.stringify({ reference: "uBlock Origin 1.77.4", rows }, null, 2) + "\n");
} finally {
  await StaticNetFilteringEngine.release();
}
