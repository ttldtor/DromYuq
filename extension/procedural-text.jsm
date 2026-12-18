// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["ProceduralText"];

const { classes: Cc, interfaces: Ci, utils: Cu } = Components;
const { ProceduralXPath } = Cu.import("chrome://dromyuq/content/procedural-xpath.jsm", {});

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const CDATA_SECTION_NODE = 4;
const SHOW_ALL = 0xFFFFFFFF;
const UPDATE_DELAY_MS = 100;
const MAX_RULES_PER_DOCUMENT = 64;
const MAX_NODE_VISITS = 32768;
const MAX_SELECTOR_CHECKS = 65536;
const MAX_TEXT_UNITS = 512 * 1024;
// Match the native text regex ABI limits for ASCII subjects.
const MAX_REGEX_TEXT_UNITS = 17000;
const MAX_REGEX_OPERATIONS = 1000000;

const sessions = new WeakMap();
const MAX_TRACE_EVENTS = 32;
const MAX_TRACES = 64;
const traces = new Set();
let traceLog = null;
let traceSerial = 0;

function beginTrace(document) {
  if (!traceLog || traces.size >= MAX_TRACES) return null;
  try {
    const uri = document.nodePrincipal.URI;
    if (!uri || (uri.scheme !== "http" && uri.scheme !== "https") || uri.asciiHost !== "site.dromyuq.test" ||
        uri.QueryInterface(Ci.nsIURL).filePath !== "/procedural-text-test") return null;
    const trace = { serial: ++traceSerial, log: traceLog, used: 0, dropped: 0, closed: false, events: [],
      totals: { schedule: 0, fire: 0, mutation: 0, stale: 0, documentMisses: 0, budgetFailures: 0,
        markerMisses: 0, markerPrevious: 0, markerMatched: 0, markerCleared: 0, markerAdded: 0, markerRetained: 0 } };
    // Allocate primitive-only slots before any marker ownership exists, not ahead of a later weak-reference pass.
    for (let index = 0; index < MAX_TRACE_EVENTS; index++) trace.events.push(["", 0, 0, 0, 0, 0, 0]);
    traces.add(trace);
    return trace;
  } catch (_) { return null; }
}

function recordTrace(session, event, a = 0, b = 0, c = 0, d = 0, e = 0, f = 0) {
  const trace = session.trace;
  if (!trace || trace.closed) return;
  if (event === "schedule" || event === "fire" || event === "mutation") trace.totals[event]++;
  if (event === "fire") { trace.totals.stale += Number(b); trace.totals.documentMisses += Number(!a); }
  if (event === "collect") trace.totals.budgetFailures += Number(a);
  if (event === "markers") {
    trace.totals.markerPrevious += a; trace.totals.markerMatched += b; trace.totals.markerMisses += c;
    trace.totals.markerCleared += d; trace.totals.markerAdded += e; trace.totals.markerRetained += f;
  }
  if (trace.used >= MAX_TRACE_EVENTS) { trace.dropped++; return; }
  const row = trace.events[trace.used++];
  row[0] = event; row[1] = a; row[2] = b; row[3] = c; row[4] = d; row[5] = e; row[6] = f;
}

function flushTrace(trace, reason) {
  if (!trace || trace.closed) return;
  trace.closed = true;
  traces.delete(trace);
  try {
    for (let index = 0; index < trace.used; index++) {
      const [event, a, b, c, d, e, f] = trace.events[index];
      let fields = {};
      if (event === "start") fields = { rules: a };
      if (event === "schedule") fields = { pending: a };
      if (event === "mutation") fields = { records: a, relevant: b };
      if (event === "fire") fields = { documentPresent: a, stale: b };
      if (event === "collect") fields = { budgetFailure: a, matched: b };
      if (event === "markers") fields = { previous: a, matched: b, misses: c, cleared: d, added: e, retained: f };
      trace.log("procedural-marker-proof " + JSON.stringify({ serial: trace.serial, event, ...fields }));
    }
    trace.log("procedural-marker-proof " + JSON.stringify({
      serial: trace.serial, event: "stop", reason, dropped: trace.dropped, totals: trace.totals
    }));
  } catch (_) { }
}

function configureDiagnostics(log) {
  if (typeof log !== "function") {
    // Orphan traces contain no session or DOM references and can report a lost document at shutdown.
    for (const trace of traces) flushTrace(trace, "shutdown");
  }
  traceLog = typeof log === "function" ? log : null;
}

function matchesText(document, element, rule, budget) {
  const { match, needle, minimum, alternatives } = rule;
  if (minimum === 0 || (minimum === undefined && !match && !needle && !alternatives)) {
    return true;
  }
  const walker = document.createTreeWalker(element, SHOW_ALL, null, false);
  let remaining = minimum;
  let tail = "";
  let beforePadding = "";
  const padded = alternatives && alternatives.padded;
  const exact = alternatives && alternatives.exact;
  const tailLength = (alternatives ? alternatives.longest : (needle || "").length) - (padded ? 0 : 1);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (--budget.nodes < 0) {
      return null;
    }
    if (node.nodeType !== TEXT_NODE && node.nodeType !== CDATA_SECTION_NODE) {
      continue;
    }
    if (minimum !== undefined) {
      // CharacterData.length counts UTF-16 code units without copying the text.
      remaining -= node.length;
      if (remaining <= 0) {
        return true;
      }
      continue;
    }
    budget.text -= node.length;
    if (budget.text < 0) {
      return null;
    }
    if (match) {
      if (tail.length + node.length > MAX_REGEX_TEXT_UNITS || /[^\x00-\x7F]/.test(node.data)) {
        return false;
      }
      tail += node.data;
      continue;
    }
    if (exact) {
      if (tail.length + node.length > alternatives.longest) {
        return false;
      }
      tail += node.data;
      continue;
    }
    const text = tail + node.data;
    if (padded) {
      // Retain a possible match before final zero-width code units while preserving interior padding.
      let end = text.length;
      while (end > tail.length) {
        const unit = text.charCodeAt(end - 1);
        if ((unit < 0x200B || unit > 0x200D) && unit !== 0xFEFF) {
          break;
        }
        --end;
      }
      if (end > tail.length) {
        beforePadding = text.slice(Math.max(0, end - tailLength), end);
      }
    } else if (alternatives) {
      // Charge for each literal search, including the carried boundary text.
      budget.text -= (alternatives.values.length - 1) * text.length + tail.length;
      if (budget.text < 0) {
        return null;
      }
      if (alternatives.values.some(value => text.includes(value))) {
        return true;
      }
    } else if (text.includes(needle)) {
      return true;
    }
    // Preserve matches spanning adjacent text nodes without retaining the subtree.
    tail = tailLength > 0 ? text.slice(-tailLength) : "";
  }
  if (padded) {
    budget.text -= tailLength * alternatives.values.length;
    return budget.text < 0 ? null : alternatives.values.some(value => beforePadding.endsWith(value));
  }
  if (exact) {
    budget.text -= tail.length * alternatives.values.length;
    return budget.text < 0 ? null : alternatives.values.includes(tail);
  }
  return match ? match(tail, budget) : false;
}

function matchesRule(document, element, rule, budget) {
  if (rule.xpath) {
    return ProceduralXPath.matches(document, element, rule.xpath, budget);
  }
  if (rule.requiredRelation) {
    const required = matchesRelation(document, element, rule.requiredRelation, null, budget);
    if (required !== true) {
      return required;
    }
  }
  return rule.relation ? matchesRelation(document, element, rule.relation, rule, budget) :
    matchesText(document, element, rule, budget);
}

function matchesRelation(document, element, relation, rule, budget) {
  const { direct, subject, adjacent } = relation;
  if (adjacent) {
    for (let sibling = element.nextSibling; sibling; sibling = sibling.nextSibling) {
      if (--budget.nodes < 0) {
        return null;
      }
      if (sibling.nodeType !== ELEMENT_NODE) {
        continue;
      }
      if (--budget.selectors < 0) {
        return null;
      }
      if (!sibling.matches(subject)) {
        return false;
      }
      return relation.relation ? matchesRelation(document, sibling, relation.relation, rule, budget) : true;
    }
    return false;
  }
  const walker = direct ? null : document.createTreeWalker(element, SHOW_ALL, null, false);
  for (let child = direct ? element.firstChild : walker.nextNode(); child;
       child = direct ? child.nextSibling : walker.nextNode()) {
    if (--budget.nodes < 0) {
      return null;
    }
    if (child.nodeType !== ELEMENT_NODE) {
      continue;
    }
    if (--budget.selectors < 0) {
      return null;
    }
    if (child.matches(subject)) {
      const match = relation.relation ?
        matchesRelation(document, child, relation.relation, rule, budget) :
        (!rule || matchesText(document, child, rule, budget));
      if (match !== false) {
        return match;
      }
    }
  }
  return false;
}

function collect(document, session) {
  const hidden = new Set();
  const removed = new Set();
  const edits = [];
  const budget = { nodes: MAX_NODE_VISITS, selectors: MAX_SELECTOR_CHECKS,
                   text: MAX_TEXT_UNITS, regex: MAX_REGEX_OPERATIONS, xpathRoots: new WeakMap() };
  const walker = document.createTreeWalker(document, SHOW_ALL, null, false);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (--budget.nodes < 0) {
      return null;
    }
    if (node.nodeType !== ELEMENT_NODE) {
      continue;
    }
    for (const rule of session.rules) {
      if (--budget.selectors < 0) {
        return null;
      }
      if (!node.matches(rule.subject)) {
        continue;
      }
      const match = matchesRule(document, node, rule, budget);
      if (match === null) {
        return null;
      }
      if (!match) {
        continue;
      }
      if (rule.remove) {
        removed.add(node);
        hidden.delete(node);
        if (!session.hasSiblings) {
          break;
        }
        continue;
      }
      if (rule.edit) {
        edits.push({ node, ...rule.edit });
        continue;
      }
      let target = node;
      if (rule.sibling) {
        target = node.nextElementSibling;
        if (!target) {
          continue;
        }
        if (--budget.selectors < 0) {
          return null;
        }
        if (!target.matches(rule.sibling)) {
          continue;
        }
      }
      if (!removed.has(target)) {
        hidden.add(target);
      }
      if (!session.hasRemoval && !session.hasSiblings && !session.hasEdits) {
        break;
      }
    }
  }
  return { hidden, removed, edits };
}

function setHidden(session, hidden) {
  const tracing = Boolean(session.trace);
  const previous = tracing ? session.marked.size : 0;
  const matched = tracing ? hidden.size : 0;
  let misses = 0, cleared = 0, added = 0, retained = 0;
  const marked = new Set();
  for (const ref of session.marked) {
    const node = ref.deref();
    if (!node) {
      if (tracing) misses++;
      continue;
    }
    if (hidden.delete(node)) {
      if (tracing) retained++;
      marked.add(ref);
    } else {
      node.removeAttribute(session.attribute);
      if (tracing) cleared++;
    }
  }
  for (const node of hidden) {
    const ref = new WeakRef(node);
    // Record ownership before writing so cleanup can undo partial application.
    session.marked.add(ref);
    node.setAttribute(session.attribute, "");
    marked.add(ref);
    if (tracing) added++;
  }
  session.marked = marked;
  if (tracing) recordTrace(session, "markers", previous, matched, misses, cleared, added, retained);
}

function stop(document) {
  const session = sessions.get(document);
  if (!session) {
    return;
  }
  sessions.delete(document);
  try {
    session.observer.disconnect();
    session.timer.cancel();
    setHidden(session, new Set());
  } finally {
    flushTrace(session.trace, "stop");
  }
}

function schedule(reference, session) {
  if (session.trace) recordTrace(session, "schedule", session.pending);
  if (session.pending) {
    return;
  }
  session.pending = true;
  session.timer.initWithCallback({
    notify() {
      session.pending = false;
      const document = reference.deref();
      const stale = !document || sessions.get(document) !== session;
      if (session.trace) recordTrace(session, "fire", Boolean(document), stale);
      if (stale) {
        return;
      }
      try {
        // Only a complete pass may apply effects. Stop stale hiding on exhaustion.
        const effects = collect(document, session);
        if (session.trace) recordTrace(session, "collect", !effects, effects ? effects.hidden.size : 0);
        setHidden(session, effects ? effects.hidden : new Set());
        if (effects) {
          for (const node of effects.removed) {
            // Legacy mutation events can stop this session during remove().
            if (sessions.get(document) !== session) {
              return;
            }
            if (document.contains(node)) {
              node.remove();
            }
          }
          for (const { node, attribute, name } of effects.edits) {
            if (sessions.get(document) !== session) {
              return;
            }
            if (!document.contains(node)) {
              continue;
            }
            if (attribute) {
              const target = node.getAttributeNode(name);
              if (target && target.name === name) {
                node.removeAttributeNode(target);
              }
            } else if (node.classList.contains(name)) {
              node.classList.remove(name);
            }
          }
        }
      } catch (error) {
        if (sessions.get(document) === session) {
          stop(document);
        }
      }
    },
  }, UPDATE_DELAY_MS, Ci.nsITimer.TYPE_ONE_SHOT);
}

function start(document, rules) {
  if (!rules.length || rules.length > MAX_RULES_PER_DOCUMENT) {
    return null;
  }
  try {
    const uuid = Cc["@mozilla.org/uuid-generator;1"].getService(Ci.nsIUUIDGenerator);
    const attribute = "data-dromyuq-" + uuid.generateUUID().toString().slice(1, -1);
    const reference = new WeakRef(document);
    const session = {
      rules, attribute, marked: new Set(), pending: false,
      hasRemoval: rules.some(rule => rule.remove),
      hasSiblings: rules.some(rule => rule.sibling),
      hasEdits: rules.some(rule => rule.edit),
      timer: Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer),
    };
    const trace = beginTrace(document);
    if (trace) { session.trace = trace; recordTrace(session, "start", rules.length); }
    session.observer = new document.defaultView.MutationObserver(records => {
      const relevant = records.length > MAX_NODE_VISITS ||
        records.some(record => record.type !== "attributes" || record.attributeName !== attribute);
      if (session.trace) recordTrace(session, "mutation", records.length, relevant);
      if (relevant) {
        schedule(reference, session);
      }
    });
    sessions.set(document, session);
    session.observer.observe(document, {
      subtree: true, childList: true, attributes: true, characterData: true,
    });
    schedule(reference, session);
    return "[" + attribute + "]";
  } catch (error) {
    stop(document);
    return null;
  }
}

var ProceduralText = Object.freeze({ start, stop, configureDiagnostics });
