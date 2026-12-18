// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

var EXPORTED_SYMBOLS = ["ProceduralXPath"];

const MAX_EXPRESSION_LENGTH = 1024;
const MAX_STEPS = 8;
const MAX_PREDICATES = 4;
const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const CDATA_SECTION_NODE = 4;
const SHOW_ALL = 0xFFFFFFFF;
const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
const NAME = /^[a-z][a-z0-9-]*$/;

class Parser {
  constructor(source) {
    this.tokens = [];
    const token = /[ \t\r\n]+|"[^"]*"|'[^']*'|::|\/\/|!=|[a-z][a-z0-9-]*|[0-9]+|[\[\]().\/@=*,]/y;
    let offset = 0;
    while (offset < source.length) {
      const match = token.exec(source);
      if (!match) {
        throw new Error("Unsupported XPath token");
      }
      offset = token.lastIndex;
      if (!/^[ \t\r\n]/.test(match[0])) {
        this.tokens.push(match[0]);
      }
    }
    this.position = 0;
  }

  take(token) {
    if (this.tokens[this.position] !== token) {
      return false;
    }
    ++this.position;
    return true;
  }

  expect(...tokens) {
    for (const token of tokens) {
      if (!this.take(token)) {
        throw new Error("Unsupported XPath expression");
      }
    }
  }

  name() {
    const name = this.tokens[this.position++];
    if (!name || !NAME.test(name)) {
      throw new Error("Unsupported XPath name");
    }
    return name;
  }

  text() {
    const token = this.tokens[this.position++];
    if (!token || (token.charAt(0) !== '"' && token.charAt(0) !== "'")) {
      throw new Error("Expected an XPath string");
    }
    return token.slice(1, -1);
  }

  firstCharacter() {
    this.expect("substring", "(", "normalize-space", "(", ".", ")", ",", "1", ",", "1", ")");
  }

  predicate() {
    if (this.take("@")) {
      const name = this.name();
      return this.take("=") ? { kind: "attribute-equals", name, value: this.text() } : { kind: "attribute", name };
    }
    if (this.take("starts-with")) {
      this.expect("(", "@");
      const name = this.name();
      this.expect(",");
      const value = this.text();
      this.expect(")");
      return { kind: "attribute-prefix", name, value };
    }
    if (this.take("contains")) {
      this.expect("(");
      const value = this.text();
      this.expect(",");
      this.firstCharacter();
      this.expect(")");
      return { kind: "contains-initial", value };
    }
    this.firstCharacter();
    this.expect("!=");
    return { kind: "initial-differs", value: this.text() };
  }

  attributePath() {
    const root = this.take("//");
    if (!root) {
      this.expect(".", "//");
    }
    const steps = [];
    let descendants = true;
    while (steps.length < MAX_STEPS) {
      const name = this.name();
      const predicates = [];
      while (this.take("[")) {
        if (predicates.length === MAX_PREDICATES) {
          throw new Error("Too many XPath predicates");
        }
        predicates.push(this.predicate());
        this.expect("]");
      }
      steps.push({ name, descendants, predicates });
      descendants = this.take("//");
      if (!descendants) {
        this.expect("/");
        if (this.take("@")) {
          return { root, steps, attribute: this.name() };
        }
      }
    }
    throw new Error("Too many XPath steps");
  }
}

function compile(source) {
  if (source.length > MAX_EXPRESSION_LENGTH) {
    return null;
  }

  try {
    const parser = new Parser(source);
    parser.expect("self", "::", "*", "[");
    const relative = parser.attributePath();
    parser.expect("!=");
    const absolute = parser.attributePath();
    parser.expect("]");
    if (relative.root || !absolute.root || parser.position !== parser.tokens.length) {
      return null;
    }
    return { source, relative, absolute };
  } catch (error) {
    return null;
  }
}

function firstNormalizedCharacter(document, element, budget) {
  const walker = document.createTreeWalker(element, SHOW_ALL, null, false);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (--budget.nodes < 0) {
      return null;
    }
    if (node.nodeType !== TEXT_NODE && node.nodeType !== CDATA_SECTION_NODE) {
      continue;
    }
    budget.text -= node.length;
    if (budget.text < 0) {
      return null;
    }

    const text = node.data;
    const index = text.search(/[^ \t\r\n]/);
    if (index >= 0) {
      return String.fromCodePoint(text.codePointAt(index));
    }
  }
  return "";
}

function predicateMatches(document, element, predicate, budget) {
  if (--budget.selectors < 0) {
    return null;
  }
  const { kind, name, value } = predicate;
  if (name) {
    const attr = element.getAttributeNS(null, name);
    if (attr !== null) {
      budget.text -= attr.length;
      if (budget.text < 0) {
        return null;
      }
    }
    if (kind === "attribute") {
      return attr !== null;
    }
    return kind === "attribute-equals" ? attr === value : (attr || "").startsWith(value);
  }

  const first = firstNormalizedCharacter(document, element, budget);
  if (first === null) {
    return null;
  }
  return kind === "contains-initial" ? value.includes(first) : first !== value;
}

function readValues(document, initial, path, budget) {
  const sample = { first: null, diverse: false };
  function visit(parent, offset) {
    const step = path.steps[offset];
    const walker = step.descendants ? document.createTreeWalker(parent, SHOW_ALL, null, false) : null;
    for (let node = walker ? walker.nextNode() : parent.firstChild; node;
         node = walker ? walker.nextNode() : node.nextSibling) {
      if (--budget.nodes < 0) {
        return null;
      }
      if (node.nodeType !== ELEMENT_NODE || node.namespaceURI !== HTML_NAMESPACE || node.localName !== step.name) {
        continue;
      }

      let selected = true;
      for (const predicate of step.predicates) {
        selected = predicateMatches(document, node, predicate, budget);
        if (selected !== true) {
          break;
        }
      }
      if (selected === null) {
        return null;
      }
      if (!selected) {
        continue;
      }

      if (offset + 1 < path.steps.length) {
        const more = visit(node, offset + 1);
        if (more !== false) {
          return more;
        }
        continue;
      }

      const value = node.getAttributeNS(null, path.attribute);
      if (value === null) {
        continue;
      }
      budget.text -= value.length;
      if (budget.text < 0) {
        return null;
      }
      if (sample.first === null) {
        sample.first = value;
      } else if (sample.first !== value) {
        sample.diverse = true;
        return true;
      }
    }
    return false;
  }

  return visit(initial, 0) === null ? null : sample;
}

function matches(document, subject, expression, budget) {
  if (!budget.xpathRoots.has(expression)) {
    budget.xpathRoots.set(expression, readValues(document, document, expression.absolute, budget));
  }
  const right = budget.xpathRoots.get(expression);
  if (!right || right.first === null) {
    return right ? false : null;
  }
  const left = readValues(document, subject, expression.relative, budget);
  if (!left || left.first === null) {
    return left ? false : null;
  }

  // Node-set inequality holds if at least one pair has different string values.
  return left.diverse || right.diverse || left.first !== right.first;
}

var ProceduralXPath = Object.freeze({ compile, matches });
