# Copyright 2026 ttldtor
# SPDX-License-Identifier: BSL-1.0

"""Pale Moon loopback acceptance test. Run with --help for its interface."""

import argparse
import base64
from collections import Counter
from contextlib import nullcontext
from datetime import datetime, timezone
import hashlib
import gzip
import io
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import platform
import re
import shutil
import socket
import statistics
import struct
import subprocess
import threading
import time
from urllib.parse import parse_qs, quote, urlsplit
import uuid
import wave
import zipfile
import zlib


ADDON = "dromyuq@ttldtor"
WINDOWS = platform.system() == "Windows"
MACOS = platform.system() == "Darwin"
NATIVE_ENTRY = "dromyuq.dll" if WINDOWS else "libdromyuq.dylib" if MACOS else "libdromyuq.so"
BLOCK_RULE = "/promo/$script\n"
BOTH_RULES = BLOCK_RULE + "@@/promo/ok.js$script\n"
RESOURCES = {
    "/promo/ad.js": "ad",
    "/promo/ok.js": "ok",
    "/control.js": "control",
    "/promo/pixel.png": "pixel",
}
JSON_RESPONSE_TEXT_ROWS = [
    {"type": "story", "id": 1},
    {"type": "x'+'y", "id": 2},
    {"type": ["x'+'y"], "id": 3},
    {"prefix": "ad-title", "id": 4},
    {"suffix": "topic-ad", "id": 5},
    {"prefix": "x-ad-title", "suffix": "topic-ad-copy", "id": 6},
    {"prefix": 123, "id": 7},
]
JSON_RESPONSE_UNCOERCIBLE = [{"type": {"toString": None, "valueOf": None}, "id": 8}]
PAGE = """<!doctype html>
<meta charset="UTF-8"><title>DromYuq loopback test</title>
<link rel="icon" href="data:,">
<p id="status">Testing loopback requests</p>
<script>
var run = new URLSearchParams(location.search).get("run");
var marks = {};
var results = {};
var posted = false;
function pollNextPage() {
  var next = new XMLHttpRequest();
  next.open("GET", "/next?run=" + run);
  next.onload = function () {
    if (next.status === 200) {
      location.replace(next.responseText);
    } else {
      setTimeout(pollNextPage, 300);
    }
  };
  next.onerror = function () { setTimeout(pollNextPage, 300); };
  next.send();
}
function send(name, loaded, width, height) {
  results[name] = {loaded: loaded, executed: marks[name] === run,
                   width: width, height: height};
  if (posted || Object.keys(results).length !== 4) return;
  posted = true;
  var request = new XMLHttpRequest();
  request.open("POST", "/result?run=" + run);
  request.onload = function () {
    document.getElementById("status").textContent = "Results recorded";
    setTimeout(pollNextPage, 300);
  };
  request.send(JSON.stringify(results));
}
function load(path, name) {
  var image = name === "pixel";
  var node = document.createElement(image ? "img" : "script");
  node.onload = function () {
    send(name, true, node.naturalWidth || 0, node.naturalHeight || 0);
  };
  node.onerror = function () { send(name, false, 0, 0); };
  node.src = path + "?run=" + run;
  document.head.appendChild(node);
}
load("/promo/ad.js", "ad");
load("/promo/ok.js", "ok");
load("/control.js", "control");
load("/promo/pixel.png", "pixel");
</script>"""

# The host names below are mapped to loopback only in the isolated browser
# profile. All script URLs target the same local server on the same port.
PARTY_PAGE = """<!doctype html>
<meta charset="UTF-8"><title>DromYuq third-party test</title>
<link rel="icon" href="data:,">
<p id="status">Testing third-party requests</p>
<script>
var run = new URLSearchParams(location.search).get("run");
var marks = {};
var results = {};
function send(name, loaded) {
  results[name] = {loaded: loaded, executed: marks[name] === run};
  if (Object.keys(results).length !== 4) return;
  var request = new XMLHttpRequest();
  request.open("POST", "/result?run=" + run);
  request.onload = function () {
    document.getElementById("status").textContent = "Results recorded";
    setInterval(function () {
      var next = new XMLHttpRequest();
      next.open("GET", "/next?run=" + run);
      next.onload = function () {
        if (next.status === 200) location.replace(next.responseText);
      };
      next.send();
    }, 300);
  };
  request.send(JSON.stringify(results));
}
function load(name, suffix) {
  var node = document.createElement("script");
  node.onload = function () { send(name, true); };
  node.onerror = function () { send(name, false); };
  node.src = "http://script.dromyuq.test:" + location.port + "/party-" +
             name + ".js?run=" + run + suffix;
  document.head.appendChild(node);
}
load("match", "&rb=&uuid=fixture");
load("missing", "&rb=&other=fixture");
load("near", "&rb=&uuid2=fixture");
load("uppercase", "&RB=&uuid=fixture");
</script>"""
PARTY_NAMES = {"match", "missing", "near", "uppercase"}

STRICT_SWITCH_PAGE = """<!doctype html><meta charset="UTF-8">
<link rel="icon" href="data:,"><script>
var run = new URLSearchParams(location.search).get("run"), script = document.createElement("script");
function send(loaded) {
  var request = new XMLHttpRequest(); request.open("POST", "/result?run=" + run);
  request.send(JSON.stringify({scriptLoaded: loaded, scriptExecuted: window.strict35Executed === true}));
}
script.onload = function () { send(true); };
script.onerror = function () { send(false); };
script.src = "/strict35/script.js?run=" + run; document.head.appendChild(script);
</script>"""

FONT_RESOURCE_PAGE = """<!doctype html><meta charset="UTF-8">
<link rel="icon" href="data:,"><script>
var run = new URLSearchParams(location.search).get("run"), marks = {}, results = {};
function send(name, result) {
  results[name] = result;
  if (Object.keys(results).length !== 4) return;
  var request = new XMLHttpRequest(); request.open("POST", "/result?run=" + run);
  request.send(JSON.stringify(results));
}
function font(name, path) {
  var family = "DryqFont" + name, style = document.createElement("style");
  var fontHost = new URLSearchParams(location.search).get("fontHost");
  var origin = fontHost ? "http://" + fontHost + ":" + location.port : "";
  var url = origin + "/font-resource/" + path + "?kind=" + name + "&run=" + run;
  style.textContent = '@font-face { font-family: "' + family + '"; src: url("' + url + '"); }';
  document.head.appendChild(style);
  document.fonts.load('20px "' + family + '"', "ABC").then(function (faces) {
    send(name, {loaded: faces.length > 0 && faces[0].status === "loaded"});
  }, function () { send(name, {loaded: false}); });
}
font("match", "match"); font("exception", "match"); font("control", "control");
var script = document.createElement("script");
script.onload = function () { send("script", {loaded: true, executed: marks.script === run}); };
script.onerror = function () { send("script", {loaded: false, executed: false}); };
script.src = "/font-resource/match?kind=script&run=" + run; document.head.appendChild(script);
</script>"""


MEDIA_RESOURCE_PAGE = """<!doctype html><meta charset="UTF-8">
<link rel="icon" href="data:,"><script>
var run = new URLSearchParams(location.search).get("run"), marks = {}, results = {};
function send(name, result) {
  if (results[name]) return;
  results[name] = result;
  if (Object.keys(results).length !== 4) return;
  var request = new XMLHttpRequest(); request.open("POST", "/result?run=" + run);
  request.send(JSON.stringify(results));
}
function audio(name, path) {
  var node = document.createElement("audio"); node.preload = "auto";
  node.onloadeddata = function () {
    send(name, {loaded: true, duration: node.duration > 0, readyState: node.readyState});
  };
  node.onerror = function () { send(name, {loaded: false, duration: false, readyState: node.readyState}); };
  node.src = "/media-resource/" + path + "?kind=" + name + "&run=" + run;
  document.body.appendChild(node);
}
function start() {
  audio("match", "match"); audio("exception", "match"); audio("control", "control");
  var script = document.createElement("script");
  script.onload = function () { send("script", {loaded: true, executed: marks.script === run}); };
  script.onerror = function () { send("script", {loaded: false, executed: false}); };
  script.src = "/media-resource/match?kind=script&run=" + run; document.head.appendChild(script);
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
else start();
</script>"""

POPUP_FIXTURE_PAGE = """<!doctype html><meta charset="UTF-8">
<link rel="icon" href="data:,"><script>
var run = new URLSearchParams(location.search).get("run");
function target(name) { return "/popup-target?run=" + run + "&kind=" + name; }
function runPopupCases() {
  var direct = window.open(target("direct"), "fixture-direct");
  var blank = window.open("about:blank", "fixture-blank");
  if (blank) blank.location.href = target("blank");
  var link = document.createElement("a");
  link.href = target("noopener"); link.target = "_blank"; link.rel = "noopener";
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(function () {
    var request = new XMLHttpRequest(); request.open("POST", "/result?run=" + run);
    request.onload = function () { location.href = target("same-tab"); };
    request.send(JSON.stringify({directHandle: !!direct, blankHandle: !!blank}));
  }, 2500);
}
function waitForObserver() {
  var request = new XMLHttpRequest();
  request.open("GET", "/next?run=" + run);
  request.onload = function () {
    if (request.status === 200 && request.responseText === "popup-ready") runPopupCases();
    else setTimeout(waitForObserver, 100);
  };
  request.send();
}
waitForObserver();
</script>"""

POPUP_TARGET_PAGE = """<!doctype html><meta charset="UTF-8"><link rel="icon" href="data:,">
<script>if (new URLSearchParams(location.search).get("kind") !== "same-tab") {
  setTimeout(function () { window.close(); }, 500);
}</script>"""

POPUP_FILTER_PAGE = """<!doctype html><meta charset="UTF-8">
<link rel="icon" href="data:,"><script>
var run = new URLSearchParams(location.search).get("run");
function target(name) { return "/popup27-target?case=" + name + "&run=" + run; }
setTimeout(function () {
  var direct = window.open(target("direct"), "dryq27-direct");
  var blank = window.open("about:blank", "dryq27-blank");
  if (blank) blank.location.href = target("blank");
  var except = window.open(target("exception"), "dryq27-exception");
  var reused = window.open("/popup27-reuse?run=" + run, "dryq27-reused");
  function navigateReused(event) {
    if (event.origin !== location.origin || event.source !== reused || event.data !== run) return;
    window.removeEventListener("message", navigateReused);
    reused.location.href = "about:blank";
    var wait = setInterval(function () {
      if (reused.location.href !== "about:blank" || reused.document.readyState !== "complete") return;
      clearInterval(wait);
      reused.location.href = target("reused");
    }, 30);
  }
  window.addEventListener("message", navigateReused);
  var link = document.createElement("a");
  link.href = target("noopener"); link.target = "_blank"; link.rel = "noopener";
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(function () {
    var request = new XMLHttpRequest(); request.open("POST", "/result?run=" + run);
    request.onload = function () { location.href = target("same-tab"); };
    request.send(JSON.stringify({directClosed: !direct || direct.closed,
      blankClosed: !blank || blank.closed, exceptionClosed: !except || except.closed,
      reusedClosed: !reused || reused.closed}));
  }, 3000);
}, 500);
</script>"""

POPUP_FILTER_REUSE = """<!doctype html><meta charset="UTF-8">
<link rel="icon" href="data:,"><script>
window.opener.postMessage(new URLSearchParams(location.search).get("run"), location.origin);
</script>"""

POPUP_FILTER_TARGET = """<!doctype html><meta charset="UTF-8">
<link rel="icon" href="data:,"><script>
var params = new URLSearchParams(location.search), kind = params.get("case"), run = params.get("run");
var request = new XMLHttpRequest(); request.open("POST", "/popup27-seen?run=" + run);
request.onload = function () {
  if (kind !== "same-tab") { window.close(); return; }
  setInterval(function () {
    var next = new XMLHttpRequest(); next.open("GET", "/next?run=" + run);
    next.onload = function () { if (next.status === 200) location.replace(next.responseText); };
    next.send();
  }, 300);
};
request.send(JSON.stringify({kind: kind, executed: true}));
</script>"""

POPUP_SWITCH_REUSE_PAGE = """<!doctype html><meta charset="UTF-8"><link rel="icon" href="data:,">
<script>
var run = new URLSearchParams(location.search).get("run"), seen = 0;
var held = window.open("/popup27-reuse?run=" + run, "dryq30-held");
function send(path, value) {
  var request = new XMLHttpRequest(); request.open("POST", path + "?run=" + run);
  request.send(JSON.stringify(value));
}
window.addEventListener("message", function (event) {
  if (event.origin !== location.origin || event.source !== held || event.data !== run) return;
  send("/result", {created: true}); setInterval(poll, 300);
});
function poll() {
  var request = new XMLHttpRequest(); request.open("GET", "/cosmetic-command?run=" + run);
  request.onload = function () {
    if (request.status !== 200) return;
    var job = JSON.parse(request.responseText); if (job.index <= seen) return;
    seen = job.index; held.location.href = "/popup27-target?case=reused&run=" + run;
    setTimeout(function () { send("/cosmetic-observation", {index: job.index, page: {closed: held.closed}}); }, 1000);
  }; request.send();
}
</script>"""

DYNAMIC_FRAME_PAGE = """<!doctype html><meta charset="UTF-8">
<link rel="icon" href="data:,"><script>
var run = new URLSearchParams(location.search).get("run"), received = false;
window.addEventListener("message", function (event) {
  if (event.origin !== "http://frame.third.test:" + location.port ||
      !event.data || event.data.run !== run || received) return;
  received = true;
  var request = new XMLHttpRequest(); request.open("POST", "/result?run=" + run);
  request.onload = function () { setInterval(function () {
    var next = new XMLHttpRequest(); next.open("GET", "/next?run=" + run);
    next.onload = function () { if (next.status === 200) location.replace(next.responseText); };
    next.send();
  }, 300); };
  request.send(JSON.stringify(event.data));
});
var frame = document.createElement("iframe");
frame.src = "http://frame.third.test:" + location.port + "/dynamic-frame-child?run=" + run;
document.documentElement.appendChild(frame);
</script>"""

DYNAMIC_FRAME_CHILD = """<!doctype html><meta charset="UTF-8"><script>
var run = new URLSearchParams(location.search).get("run"), marks = {};
var script = document.createElement("script");
function send(loaded) { parent.postMessage({run: run, loaded: loaded, executed: marks.frame === run}, "*"); }
script.onload = function () { send(true); };
script.onerror = function () { send(false); };
script.src = "http://block.dromyuq.test:" + location.port + "/dynamic/control.js?run=" + run + "&pattern=frame";
document.head.appendChild(script);
</script>"""

SOURCE_DOMAIN_PAGE = """<!doctype html><meta charset="UTF-8">
<link rel="icon" href="data:,"><script>
var run = new URLSearchParams(location.search).get("run"), marks = {}, results = {};
function send(name, loaded) {
  results[name] = {loaded: loaded, executed: marks[name] === true};
  if (Object.keys(results).length !== 2) return;
  var request = new XMLHttpRequest(); request.open("POST", "/result?run=" + run);
  request.onload = function () { setInterval(function () {
    var next = new XMLHttpRequest(); next.open("GET", "/next?run=" + run);
    next.onload = function () { if (next.status === 200) location.replace(next.responseText); };
    next.send();
  }, 300); };
  request.send(JSON.stringify(results));
}
function load(name) {
  var script = document.createElement("script");
  script.onload = function () { send(name, true); };
  script.onerror = function () { send(name, false); };
  script.src = "http://127.0.0.1:" + location.port + "/source-domain/" + name + ".js";
  document.head.appendChild(script);
}
load("script"); load("control");
</script>"""

RESOURCE_TYPE_PAGE = """<!doctype html><meta charset="UTF-8">
<link rel="icon" href="data:,">
<p id="blocked-css" style="font-weight: normal">Blocked stylesheet target</p>
<p id="control-css" style="font-weight: normal">Control stylesheet target</p>
<script>
var run = new URLSearchParams(location.search).get("run"), marks = {}, results = {};
function send(name, value) {
  results[name] = value;
  if (Object.keys(results).length !== 9) return;
  results.blockedWeight = getComputedStyle(document.getElementById("blocked-css")).fontWeight;
  results.controlWeight = getComputedStyle(document.getElementById("control-css")).fontWeight;
  var request = new XMLHttpRequest(); request.open("POST", "/result?run=" + run);
  request.onload = function () { setInterval(function () {
    var next = new XMLHttpRequest(); next.open("GET", "/next?run=" + run);
    next.onload = function () { if (next.status === 200) location.replace(next.responseText); };
    next.send();
  }, 300); };
  request.send(JSON.stringify(results));
}
function url(path, name) { return "/resource-type/" + path + "?run=" + run + "&kind=" + name; }
function css(name, path) {
  var link = document.createElement("link"); link.rel = "stylesheet";
  link.onload = function () { send(name, true); };
  link.onerror = function () { send(name, false); };
  link.href = url(path, name); document.head.appendChild(link);
}
function xhr(name, path) {
  var request = new XMLHttpRequest(); request.open("GET", url(path, name));
  request.onload = function () { send(name, request.status === 200 && request.responseText === run); };
  request.onerror = function () { send(name, false); }; request.send();
}
function fetchTest(name, path) {
  fetch(url(path, name)).then(function (response) { return response.text(); })
    .then(function (value) { send(name, value === run); }, function () { send(name, false); });
}
css("cssBlocked", "blocked-css"); css("cssControl", "control-css");
xhr("xhrBlocked", "blocked-data"); xhr("xhrControl", "control-data");
fetchTest("fetchBlocked", "blocked-data"); fetchTest("fetchControl", "control-data");
xhr("xhrNegativeBlocked", "negative-data");
function script(name, path) {
  var node = document.createElement("script");
  node.onload = function () { send(name, marks[name] === run); };
  node.onerror = function () { send(name, false); };
  node.src = url(path, name); document.head.appendChild(node);
}
script("scriptControl", "blocked-data");
script("scriptNegativeControl", "negative-data");
</script>"""

PATTERN_PAGE = """<!doctype html><meta charset="UTF-8">
<link rel="icon" href="data:,"><script>
var run = new URLSearchParams(location.search).get("run"), marks = {}, results = {};
var cases = CASES, scriptExecutions = Object.create(null);
function send(item, loaded) {
  var name = item.name;
  results[name] = {loaded: loaded, executed: item.image ? loaded : marks[name] === run};
  if (item.trackScriptExecutions) results[name].executions = scriptExecutions[name] || 0;
  if (Object.keys(results).length !== cases.length) return;
  var request = new XMLHttpRequest();
  request.open("POST", "/result?run=" + run);
  request.onload = function () { setInterval(function () {
    var next = new XMLHttpRequest(); next.open("GET", "/next?run=" + run);
    next.onload = function () { if (next.status === 200) location.replace(next.responseText); };
    next.send();
  }, 300); };
  request.send(JSON.stringify(results));
}
cases.forEach(function (item) {
  var node = document.createElement(item.image ? "img" : "script");
  node.onload = function () { send(item, true); };
  node.onerror = function () { send(item, false); };
  node.src = item.url; document.head.appendChild(node);
});
</script>"""

# Keep the frame window open until the report is acknowledged. A bounded
# delay gives allowed child documents time to deliver their postMessage even
# when a cancelled frame has no dependable load/error event.
FRAME_PAGE = """<!doctype html>
<meta charset="UTF-8"><title>DromYuq subdocument test</title>
<link rel="icon" href="data:,">
<p id="status">Testing subdocument requests</p>
<script>
var run = new URLSearchParams(location.search).get("run");
var marks = {};
var results = {document: true, frames: {match: false, control: false},
               script: {loaded: false, executed: false},
               image: {loaded: false, width: 0, height: 0}};
window.addEventListener("message", function (event) {
  if (event.origin === "http://script.dromyuq.test:" + location.port &&
      event.data && event.data.run === run &&
      (event.data.name === "match" || event.data.name === "control")) {
    results.frames[event.data.name] = true;
  }
});
function send() {
  var request = new XMLHttpRequest();
  request.open("POST", "/result?run=" + run);
  request.onload = function () {
    document.getElementById("status").textContent = "Results recorded";
    setInterval(function () {
      var next = new XMLHttpRequest();
      next.open("GET", "/next?run=" + run);
      next.onload = function () {
        if (next.status === 200) location.replace(next.responseText);
      };
      next.send();
    }, 300);
  };
  request.send(JSON.stringify(results));
}
var base = "http://script.dromyuq.test:" + location.port;
function frame(name, suffix) {
  var node = document.createElement("iframe");
  node.src = base + "/frame-" + name + "?run=" + run + suffix;
  document.body.appendChild(node);
}
frame("match", "&subaffid=%25fixture");
frame("control", "&subother=%25fixture");
var script = document.createElement("script");
script.onload = function () {
  results.script = {loaded: true, executed: marks.script === run};
};
script.src = base + "/frame-script.js?run=" + run + "&subaffid=%25fixture";
document.head.appendChild(script);
var image = document.createElement("img");
image.onload = function () {
  results.image = {loaded: true, width: image.naturalWidth, height: image.naturalHeight};
};
image.src = base + "/frame-pixel.png?run=" + run + "&subaffid=%25fixture";
document.body.appendChild(image);
setTimeout(send, 2500);
</script>"""

# The stylesheet's matching URL must remain usable while the same pattern
# blocks other subresources. The initial text color makes a missing CSS rule
# distinguishable from a successful stylesheet load.
STYLESHEET_PAGE = """<!doctype html>
<meta charset="UTF-8"><title>DromYuq stylesheet exclusion test</title>
<link rel="icon" href="data:,">
<p id="status">Testing stylesheet exclusion</p>
<p id="css-target" style="font-weight: normal">Style target</p>
<script>
var run = new URLSearchParams(location.search).get("run");
var marks = {};
var results = {document: true, frame: false,
               script: {loaded: false, executed: false},
               image: {loaded: false, width: 0, height: 0},
               control: {loaded: false, executed: false},
               stylesheet: {loaded: false, color: ""}};
var base = "http://script.dromyuq.test:" + location.port;
window.addEventListener("message", function (event) {
  if (event.origin === base && event.data && event.data.run === run &&
      event.data.name === "stylesheet-frame") results.frame = true;
});
function send() {
  results.stylesheet.color = getComputedStyle(document.getElementById("css-target")).color;
  var request = new XMLHttpRequest();
  request.open("POST", "/result?run=" + run);
  request.onload = function () {
    document.getElementById("status").textContent = "Results recorded";
    setInterval(function () {
      var next = new XMLHttpRequest();
      next.open("GET", "/next?run=" + run);
      next.onload = function () {
        if (next.status === 200) location.replace(next.responseText);
      };
      next.send();
    }, 300);
  };
  request.send(JSON.stringify(results));
}
var css = document.createElement("link");
css.rel = "stylesheet";
css.onload = function () { results.stylesheet.loaded = true; };
css.href = base + "/asset-ad-manager/style.css?run=" + run;
document.head.appendChild(css);
function script(name, path) {
  var node = document.createElement("script");
  node.onload = function () { results[name] = {loaded: true, executed: marks[name] === run}; };
  node.src = base + path + "?run=" + run;
  document.head.appendChild(node);
}
script("script", "/asset-ad-manager/script.js");
script("control", "/stylesheet-control.js");
var image = document.createElement("img");
image.onload = function () {
  results.image = {loaded: true, width: image.naturalWidth, height: image.naturalHeight};
};
image.src = base + "/asset-ad-manager/pixel.png?run=" + run;
document.body.appendChild(image);
var frame = document.createElement("iframe");
frame.src = base + "/asset-ad-manager/frame?run=" + run;
document.body.appendChild(frame);
setTimeout(send, 2500);
</script>"""

# The test-owned page reports computed styles from its current DOM, and can
# take further snapshots without navigating after an import or removal.
STATIC_COSMETIC_EXCEPTION_PAGE = """<!doctype html><meta charset="UTF-8">
<link rel="icon" href="data:,">
<p id="generic" class="generic-ad">Generic</p>
<p id="scoped" class="scoped-ad">Scoped</p>
<p id="exception" class="except-ad">Selector exception</p>
<script>
var params = new URLSearchParams(location.search), run = params.get("run");
function snapshot(doc) {
  var output = {};
  ["generic", "scoped", "exception"].forEach(function (id) {
    var style = doc.defaultView.getComputedStyle(doc.getElementById(id));
    output[id] = style.display === "none" || style.visibility === "hidden";
  });
  return output;
}
if (window === window.top) {
  var network = "pending", frame = null, frameReady = params.get("frame") !== "1";
  var script = document.createElement("script");
  script.onload = function () { network = "loaded"; };
  script.onerror = function () { network = "blocked"; };
  script.src = "/cosmetic-exception/network.js?run=" + run; document.head.appendChild(script);
  if (!frameReady) {
    frame = document.createElement("iframe");
    frame.onload = function () { frameReady = true; };
    frame.src = "/cosmetic-exception/specific?run=" + run + "&child=1";
    document.documentElement.appendChild(frame);
  }
  function finish() {
    if (network === "pending" || !frameReady) { setTimeout(finish, 50); return; }
    setTimeout(function () {
      var result = {top: snapshot(document), frame: frame ? snapshot(frame.contentDocument) : null, network: network};
      var request = new XMLHttpRequest(); request.open("POST", "/result?run=" + run);
      request.onload = function () { setInterval(function () {
        var next = new XMLHttpRequest(); next.open("GET", "/next?run=" + run);
        next.onload = function () { if (next.status === 200) location.replace(next.responseText); };
        next.send();
      }, 300); };
      request.send(JSON.stringify(result));
    }, 350);
  }
  finish();
}
</script>"""

COSMETIC_SWITCH_PAGE = """<!doctype html><meta charset="UTF-8">
<link rel="icon" href="data:,"><p id="switch-ad" class="switch-ad">Top ad</p>
<script>
var run = new URLSearchParams(location.search).get("run"), seen = 0, network = "pending";
var frame = document.createElement("iframe");
frame.src = "http://frame.other.test:" + location.port + "/switch-frame?run=" + run;
document.documentElement.appendChild(frame);
var script = document.createElement("script");
script.onload = function () { network = "loaded"; };
script.onerror = function () { network = "blocked"; };
script.src = "/switch/network.js?run=" + run; document.head.appendChild(script);
function send(path, value, callback) {
  var request = new XMLHttpRequest(); request.open("POST", path + "?run=" + run);
  request.onload = callback || function () {}; request.send(JSON.stringify(value));
}
function hidden() { var s = getComputedStyle(document.getElementById("switch-ad"));
  return s.display === "none" || s.visibility === "hidden"; }
window.addEventListener("message", function (event) {
  if (event.origin !== "http://frame.other.test:" + location.port || !event.data ||
      event.data.run !== run) return;
  if (event.data.ready) { waitNetwork(); return; }
  var value = {topHidden: hidden(), frameHidden: event.data.hidden, network: network};
  if (event.data.index === 0) {
    send("/result", value, function () { setInterval(poll, 300); });
  } else {
    send("/cosmetic-observation", {index: event.data.index, page: value});
  }
});
function ask(index) { frame.contentWindow.postMessage({run: run, index: index}, "*"); }
function waitNetwork() {
  if (network === "pending") { setTimeout(waitNetwork, 50); return; }
  setTimeout(function () { ask(0); }, 250);
}
function poll() {
  var next = new XMLHttpRequest(); next.open("GET", "/next?run=" + run);
  next.onload = function () { if (next.status === 200) location.replace(next.responseText); }; next.send();
  var command = new XMLHttpRequest(); command.open("GET", "/cosmetic-command?run=" + run);
  command.onload = function () {
    if (command.status !== 200) return;
    var job = JSON.parse(command.responseText);
    if (job.index <= seen) return;
    seen = job.index; setTimeout(function () { ask(job.index); }, 250);
  }; command.send();
}
</script>"""

COSMETIC_SWITCH_FRAME = """<!doctype html><meta charset="UTF-8">
<p id="switch-ad" class="switch-ad">Frame ad</p><script>
var run = new URLSearchParams(location.search).get("run");
window.addEventListener("message", function (event) {
  if (event.source !== parent || !event.data || event.data.run !== run) return;
  var s = getComputedStyle(document.getElementById("switch-ad"));
  parent.postMessage({run: run, index: event.data.index,
    hidden: s.display === "none" || s.visibility === "hidden"}, "*");
});
parent.postMessage({run: run, ready: true}, "*");
</script>"""

COSMETIC_PAGE = """<!doctype html>
<meta charset="UTF-8"><title>DromYuq cosmetic test</title>
<link rel="icon" href="data:,">
<p id="generic-ad" class="generic-ad">Generic rule</p>
<p id="generic-except" class="generic-except">Generic exception</p>
<p id="domain-ad" class="domain-ad">Domain rule</p>
<p id="domain-excluded" class="domain-excluded">Excluded subdomain</p>
<p id="domain-except" class="domain-except">Domain exception</p>
<p id="quoted-ad" data-filter="partner@ads;{slot}/*literal*/">Quoted selector</p>
<p id="quoted-near" data-filter="partner@ads;{other}/*literal*/">Quoted selector control</p>
<p id="quoted-except" data-filter="sponsor's; @ads">Quoted selector exception</p>
<p id="unrelated" class="unrelated">Unrelated content</p>
<p id="escaped-ad" class="[@media(min-width:520px)]:px-[20px]">Escaped class</p>
<p id="escaped-except" class="filter@slot">Escaped exception</p>
<p id="style-action" class="style-action">Style action</p>
<p id="style-brace" class="style-brace">Style braces</p>
<p id="style-adguard" class="style-adguard">Style AdGuard</p>
<p id="style-except" class="style-except">Style exception</p>
<p id="style-cascade" class="style-cascade">Style cascade</p>
<p id="style-entity" class="style-entity">Style entity scope</p>
<p id="remove-initial" class="remove-initial">Remove action</p>
<p id="remove-brace" class="remove-brace">Remove braces</p>
<p id="remove-except" class="remove-except">Remove exception</p>
<p id="attr-edit" class="attr-edit" data-obsolete="old" data-keep="keep">Attribute</p>
<p id="class-edit" class="class-edit obsolete obsolete-near">Class</p>
<p id="class-edit-except" class="obsolete">Excepted class</p>
<p id="text-edit" class="text-edit" data-obsolete="old">Sponsored</p>
<p id="text-edit-control" class="text-edit" data-obsolete="keep">Other text</p>
<div id="nested-target" class="nested-card"><div class="child"><i class="hit"></i></div></div>
<div id="nested-control" class="nested-card"><div><div class="child"><i class="hit"></i></div></div></div>
<div id="nested-except"><div class="child"><i class="hit"></i></div></div>
<div id="nested-deep"><div class="a"><div class="b"><div class="c"><i class="hit"></i></div></div></div></div>
<div id="unicode-split" class="unicode-card"><span>Sponsor</span><span>isé</span></div>
<div id="unicode-ascii" class="unicode-card">Anzeige — Werbung</div>
<div id="unicode-near" class="unicode-card">sponsorisé</div>
<div id="unicode-except">Sponsorisé</div>
<div id="unicode-parent"><span class="label">広告</span></div>
<div id="chain-target" class="text-chain"><div class="section" data-marker="a>b"><i class="label">Sponsored</i></div></div>
<div id="chain-control" class="text-chain"><div class="section" data-marker="a>b"><span><i class="label">Sponsored</i></span></div></div>
<div id="chain-except"><div class="section"><i class="label">Sponsored</i></div></div>
<table id="chain-deep"><tbody><tr><td><a>Sponsored</a></td></tr></tbody></table>
<h2 id="sibling-source" class="sibling-source">Sponsored + partner</h2>
<ul id="sibling-target" class="sibling-items"><li>Adjacent</li></ul>
<h2 class="sibling-source">Sponsored + partner</h2><div>Between</div>
<ul id="sibling-far" class="sibling-items"><li>Non-adjacent</li></ul>
<h2 id="sibling-except-source" class="sibling-except-source">Sponsored + partner</h2>
<ul id="sibling-except" class="sibling-items"><li>Exception</li></ul>
<h2 class="sibling-source">Sponsored + partner</h2>
<ul id="sibling-removed" class="sibling-items"><li>Removed</li></ul>
<script>
var run = new URLSearchParams(location.search).get("run");
var seen = 0;
function snapshot() {
  var ids = ["generic-ad", "generic-except", "domain-ad", "domain-excluded",
             "domain-except", "quoted-ad", "quoted-near", "quoted-except",
             "unrelated", "dynamic-ad", "escaped-ad", "escaped-except", "nested-target",
             "nested-control", "nested-except", "nested-dynamic", "nested-deep",
             "unicode-split", "unicode-ascii", "unicode-near", "unicode-except", "unicode-parent",
             "chain-target", "chain-control", "chain-except", "chain-deep",
             "sibling-source", "sibling-target", "sibling-far", "sibling-except",
             "sibling-except-source", "sibling-dynamic"];
  var result = {document: true};
  ids.forEach(function (id) {
    var node = document.getElementById(id);
    if (!node) { result[id] = null; return; }
    var style = getComputedStyle(node);
    result[id] = style.display === "none" || style.visibility === "hidden";
  });
  ["style-action", "style-brace", "style-adguard", "style-except",
   "style-cascade", "style-entity"].forEach(function (id) {
    result[id] = getComputedStyle(document.getElementById(id)).color === "rgb(255, 0, 0)";
  });
  result["style-except-bold"] = getComputedStyle(document.getElementById("style-except")).fontWeight === "700";
  ["attr-edit", "text-edit", "text-edit-control"].forEach(function (id) {
    result[id] = !document.getElementById(id).hasAttribute("data-obsolete");
  });
  result["attr-keep"] = document.getElementById("attr-edit").getAttribute("data-keep") === "keep";
  ["class-edit", "class-edit-except", "class-edit-dynamic"].forEach(function (id) {
    var node = document.getElementById(id);
    result[id] = node ? !node.classList.contains("obsolete") : null;
  });
  result["class-keep"] = document.getElementById("class-edit").classList.contains("obsolete-near");
  ["remove-initial", "remove-brace", "remove-except", "remove-dynamic", "sibling-removed"].forEach(function (id) {
    result[id] = document.getElementById(id) === null;
  });
  return result;
}
function post(path, value, done) {
  var request = new XMLHttpRequest();
  request.open("POST", path + "?run=" + run);
  request.onload = done;
  request.send(JSON.stringify(value));
}
function poll() {
  var command = new XMLHttpRequest();
  command.open("GET", "/cosmetic-command?run=" + run);
  command.onload = function () {
    if (command.status === 200) {
      var job = JSON.parse(command.responseText);
      if (job.index > seen) {
        seen = job.index;
        if (job.addDynamic && !document.getElementById("dynamic-ad")) {
          var node = document.createElement("p");
          node.id = "dynamic-ad";
          node.className = "dynamic-ad";
          node.textContent = "Added after import";
          document.body.appendChild(node);
          var removable = document.createElement("p");
          removable.id = "remove-dynamic";
          removable.className = "remove-dynamic";
          document.body.appendChild(removable);
          var edited = document.createElement("p");
          edited.id = "class-edit-dynamic";
          edited.className = "class-edit obsolete";
          document.body.appendChild(edited);
          var nested = document.createElement("div");
          nested.id = "nested-dynamic";
          nested.className = "nested-card";
          nested.innerHTML = '<div class="child"><i class="hit"></i></div>';
          document.body.appendChild(nested);
          var siblings = document.createElement("section");
          siblings.innerHTML = '<h2 class="sibling-source">Sponsored + partner</h2>' +
            '<ul id="sibling-dynamic" class="sibling-items"><li>Added</li></ul>';
          document.body.appendChild(siblings);
        }
        if (job.removalBudget === true) {
          var candidate = document.createElement("p");
          candidate.id = "remove-dynamic";
          candidate.className = "remove-dynamic";
          var large = document.createElement("div");
          large.id = "removal-budget";
          large.innerHTML = "<i></i>".repeat(33000);
          document.body.appendChild(candidate);
          document.body.appendChild(large);
        } else if (job.removalBudget === false) {
          document.getElementById("removal-budget").remove();
        }
        if (typeof job.removalBudget === "boolean") {
          var deadline = Date.now() + 5000;
          var observeBudget = function () {
            var page = snapshot();
            var recovered = !job.removalBudget;
            if ((page["nested-target"] === recovered && page["remove-dynamic"] === recovered) ||
                Date.now() >= deadline) {
              post("/cosmetic-observation", {index: job.index, page: page}, function () {});
            } else {
              setTimeout(observeBudget, 100);
            }
          };
          setTimeout(observeBudget, 250);
        } else {
          setTimeout(function () {
            post("/cosmetic-observation", {index: job.index, page: snapshot()}, function () {});
          }, 250);
        }
      }
    }
  };
  command.send();
  var next = new XMLHttpRequest();
  next.open("GET", "/next?run=" + run);
  next.onload = function () { if (next.status === 200) location.replace(next.responseText); };
  next.send();
}
setTimeout(function () {
  post("/result", snapshot(), function () { setInterval(poll, 300); });
}, 500);
</script>"""


PROCEDURAL_TEXT_PAGE = """<!doctype html><meta charset="UTF-8">
<link rel="icon" href="data:,">
<div id="exact" class="card">Sponsored item</div>
<div id="split" class="card"><span>Spon</span><span>sored item</span></div>
<div id="case" class="card">sponsored item</div>
<div id="other">Sponsored item</div>
<div id="except-css" class="except-css">Sponsored item</div>
<div id="except-procedural" class="except-procedural">Sponsored item</div>
<div id="changed" class="card">Ordinary item</div>
<div id="min-equal" class="minimum"><span>A</span><span>&#128522;</span></div>
<div id="min-short" class="minimum">AB</div>
<div id="min-zero" class="min-zero"></div>
<div id="min-except" class="min-except">ABC</div>
<div id="min-changed" class="min-change">Ordinary item</div>
<script>
var run = new URLSearchParams(location.search).get("run"), seen = 0;
var detachedProbe;
function markerCount(target) {
  return target.getAttributeNames().filter(name => name.startsWith("data-dromyuq-")).length;
}
function snapshot() {
  var result = {};
  var ids = ["exact", "split", "case", "other", "except-css", "except-procedural", "changed"];
  if (new URLSearchParams(location.search).has("min")) {
    ids = ids.concat(["min-equal", "min-short", "min-zero", "min-except", "min-changed"]);
  }
  ids.forEach(function(id) {
    var style = getComputedStyle(document.getElementById(id));
    result[id] = style.display === "none" || style.visibility === "hidden";
  });
  return result;
}
function post(path, value) {
  var request = new XMLHttpRequest();
  request.open("POST", path + "?run=" + run);
  request.send(JSON.stringify(value));
}
function poll() {
  var request = new XMLHttpRequest();
  request.open("GET", "/cosmetic-command?run=" + run);
  request.onload = function() {
    if (request.status !== 200) return;
    var job = JSON.parse(request.responseText);
    if (job.index <= seen) return;
    seen = job.index;
    if (job.text !== undefined) {
      document.getElementById("changed").textContent = job.text;
      document.getElementById("min-changed").textContent = job.text;
    }
    if (job.large === true) {
      var large = document.createElement("div");
      large.id = "large-procedural";
      large.className = "card";
      large.textContent = "x".repeat(512 * 1024 + 1);
      document.body.appendChild(large);
    }
    if (job.large === false) {
      var largeNode = document.getElementById("large-procedural");
      if (largeNode) largeNode.remove();
    }
    if (job.detached === "add") {
      detachedProbe = document.createElement("div");
      detachedProbe.className = "card";
      detachedProbe.textContent = "Sponsored detached control";
      document.body.appendChild(detachedProbe);
    } else if (job.detached === "remove" && detachedProbe) {
      detachedProbe.remove();
    }
    const observationStart = performance.now(), observationDeadline = observationStart + 4000, details = [];
    function observeUpdate() {
      const page = snapshot();
      const target = document.getElementById('changed'), style = getComputedStyle(target);
      const sample = {elapsedMs:Math.round(performance.now() - observationStart), text:target.textContent,
        markerCount:markerCount(target), originalMarkers:markerCount(document.getElementById("exact")),
        display:style.display, visibility:style.visibility};
      let probePending = false;
      if (job.detached && detachedProbe) {
        sample.probeMarkers = markerCount(detachedProbe);
        sample.probeConnected = document.contains(detachedProbe);
        probePending = sample.probeMarkers !== (job.detached === "add" ? 1 : 0);
      }
      details.push(sample);
      const stillHidden = page.changed || page["min-changed"];
      // One delayed snapshot can precede the extension's debounced DOM pass.
      if (((job.waitForVisible && stillHidden) || probePending) && performance.now() < observationDeadline) {
        setTimeout(observeUpdate, 125);
      } else {
        post("/cosmetic-observation", {index: job.index, page: page, details: details});
      }
    }
    setTimeout(observeUpdate, 1000);
  };
  request.send();
  var next = new XMLHttpRequest(); next.open("GET", "/next?run=" + run);
  next.onload = function() { if (next.status === 200) location.replace(next.responseText); };
  next.send();
}
setTimeout(function() { post("/result", snapshot()); setInterval(poll, 300); }, 1000);
</script>"""

PROCEDURAL_RELATIONS_PAGE = """<!doctype html><meta charset="UTF-8">
<link rel="icon" href="data:,">
<div id="outer" class="outer"><span class="label">Sponsored item</span></div>
<div id="outer-near" class="outer"><span class="label">sponsored item</span></div>
<div id="direct" class="direct"><span class="label">sponsored item</span></div>
<div id="direct-deep" class="direct"><span><span class="label">Sponsored item</span></span></div>
<div id="exception" class="except"><span class="label">Sponsored item</span></div>
<div id="changed" class="outer"><span id="changed-label" class="label">Ordinary item</span></div>
<div id="control" class="control"><span class="label">Sponsored item</span></div>
<div id="up-nearest" class="up-parent"><div id="up-nearest-inner"
class="up-parent"><span class="up-css">Ad</span></div></div>
<div id="up-self" class="up-self"><span class="up-self">Ad</span></div>
<div id="up-number"><div><span class="up-numeric">Ad</span></div></div>
<div id="up-missing"><span class="up-no-ancestor">Ad</span></div>
<div id="up-text"><span class="up-text">Ordinary</span></div>
<div id="up-text-positive"><span class="up-text">Sponsored</span></div>
<div id="up-both-outer"><div id="up-both-inner"><span class="up-both">Ad</span></div></div>
<div id="up-except" class="up-except-parent"><span class="up-except">Ad</span></div>
<div id="up-min"><span class="up-min">Sponsored</span></div>
<script>
var run = new URLSearchParams(location.search).get("run"), seen = 0;
function snapshot() {
  var result = {};
  ["outer", "outer-near", "direct", "direct-deep", "exception", "changed", "control",
   "up-nearest", "up-nearest-inner", "up-self", "up-number", "up-missing", "up-text", "up-text-positive",
   "up-except", "up-min", "up-both-inner", "up-both-outer"].forEach(function(id) {
    var style = getComputedStyle(document.getElementById(id));
    result[id] = style.display === "none" || style.visibility === "hidden";
  });
  return result;
}
function post(path, value) {
  var request = new XMLHttpRequest();
  request.open("POST", path + "?run=" + run);
  request.send(JSON.stringify(value));
}
function poll() {
  var request = new XMLHttpRequest();
  request.open("GET", "/cosmetic-command?run=" + run);
  request.onload = function() {
    if (request.status !== 200) return;
    var job = JSON.parse(request.responseText);
    if (job.index <= seen) return;
    seen = job.index;
    if (job.text !== undefined) document.getElementById("changed-label").textContent = job.text;
    if (job.large === true) {
      var large = document.createElement("div");
      large.id = "large-procedural";
      large.className = "card";
      large.textContent = "x".repeat(512 * 1024 + 1);
      document.body.appendChild(large);
    }
    if (job.large === false) {
      var largeNode = document.getElementById("large-procedural");
      if (largeNode) largeNode.remove();
    }
    function report() {
      var page = snapshot();
      post("/cosmetic-observation", {index: job.index, page: page});
      if (job.waitForVisible && page.changed && seen === job.index) {
        setTimeout(report, 250);
      }
    }
    setTimeout(report, 1000);
  };
  request.send();
  var next = new XMLHttpRequest(); next.open("GET", "/next?run=" + run);
  next.onload = function() { if (next.status === 200) location.replace(next.responseText); };
  next.send();
}
setTimeout(function() { post("/result", snapshot()); setInterval(poll, 300); }, 1000);
</script>"""

COSMETIC_ENTITY_PAGE = """<!doctype html><meta charset="UTF-8">
<link rel="icon" href="data:,">
<div id="positive" class="positive">positive</div>
<div id="negative" class="negative">negative</div>
<div id="mixed" class="mixed">mixed</div>
<div id="subentity" class="subentity">subentity</div>
<div id="exception" class="exception">exception</div>
<div id="control" class="control">control</div>
<script>
var run = new URLSearchParams(location.search).get("run");
function snapshot() {
  var result = {};
  ["positive", "negative", "mixed", "subentity", "exception", "control"].forEach(function(id) {
    var style = getComputedStyle(document.getElementById(id));
    result[id] = style.display === "none" || style.visibility === "hidden";
  });
  return result;
}
setTimeout(function() {
  var result = new XMLHttpRequest();
  result.open("POST", "/result?run=" + run);
  result.onload = function() {
    setInterval(function() {
      var next = new XMLHttpRequest();
      next.open("GET", "/next?run=" + run);
      next.onload = function() { if (next.status === 200) location.replace(next.responseText); };
      next.send();
    }, 300);
  };
  result.send(JSON.stringify(snapshot()));
}, 700);
</script>"""

def pixel():
    def chunk(name, content):
        return (struct.pack(">I", len(content)) + name + content +
                struct.pack(">I", zlib.crc32(name + content)))

    return (b"\x89PNG\r\n\x1a\n" +
            chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)) +
            chunk(b"IDAT", zlib.compress(b"\x00\x20\x80\x40")) +
            chunk(b"IEND", b""))


def audio_wave(frames=4000):
    output = io.BytesIO()
    with wave.open(output, "wb") as stream:
        stream.setnchannels(1)
        stream.setsampwidth(2)
        stream.setframerate(8000)
        stream.writeframes(b"\0\0" * frames)
    return output.getvalue()


class Stand(ThreadingHTTPServer):
    bind_host = "127.0.0.1"
    def __init__(self, evidence):
        self.lock = threading.Lock()
        self.runs = {}
        self.log = (evidence / "http.jsonl").open("x", encoding="utf-8")
        try:
            super().__init__((self.bind_host, 0), Handler)
        except BaseException:
            self.log.close()
            raise

    def close(self):
        self.shutdown()
        self.server_close()
        self.log.close()

    def new_run(self, label):
        run = uuid.uuid4().hex
        with self.lock:
            self.runs[run] = {
                "label": label, "requests": [], "ready": threading.Event(),
                "result": None, "html_at": None, "result_at": None, "next": None,
                "cosmetic_command": None, "cosmetic_observations": {}, "cosmetic_details": {},
                "popup27_seen": [],
            }
        return run

    def advance(self, current, next_run):
        with self.lock:
            self.runs[current]["next"] = "/test?run=" + next_run

    def url(self, run):
        return f"http://127.0.0.1:{self.server_port}/test?run={run}"


class IPv6Stand(Stand):
    address_family = socket.AF_INET6
    bind_host = "::1"


class Handler(BaseHTTPRequestHandler):
    def route(self):
        url = urlsplit(self.path)
        run = parse_qs(url.query).get("run", [""])[0]
        if not run and (url.path.startswith("/source-domain/") or
                        url.path in ("/fdn/bootstrap/", "/fdn/bootstrap")):
            run = parse_qs(urlsplit(self.headers.get("Referer", "")).query).get("run", [""])[0]
        if not run:
            match = re.match(r"^/(?:pattern|query-prune)/([0-9a-f]{32})/", url.path)
            run = match.group(1) if match else ""
        return url.path, run, self.server.runs.get(run)

    def send(self, code, body=b"", mime="text/plain", referrer_policy=None):
        self.send_response(code)
        self.send_header("Content-Type", mime)
        if mime == "font/ttf":
            self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        if referrer_policy:
            self.send_header("Referrer-Policy", referrer_policy)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def log_message(self, _format, *_args):
        pass

    def serve_request_cookie_filter(self, path, run, case):
        base = "/request-cookie-filter/"
        route = path[len(base):]
        config = case.get("request_cookie_filter")
        if not config:
            self.send(404)
            return
        suffix = "?run=" + run
        if route in ("seed-third", "seed-first"):
            if route == "seed-third":
                cookies = (("blocked.js", "marker.DOUBLECLICK.net"), ("nonmatch.js", "other.test"),
                           ("header-except.js", "marker.DOUBLECLICK.net"),
                           ("ordinary-except.js", "marker.DOUBLECLICK.net"),
                           ("response-override.js", "marker.DOUBLECLICK.net"))
                next_page = "seed-first"
            else:
                cookies, next_page = (("first.js", "marker.DOUBLECLICK.net"),), "page"
            self.send_response(302)
            for name, value in cookies:
                self.send_header("Set-Cookie", f"d469_cookie={value}; Path={base}{name}; HttpOnly")
            self.send_header("Location", config["origin"] + base + next_page + suffix)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if route in config["scripts"]:
            cookie = self.headers.get("Cookie")
            with self.server.lock:
                case["request_cookie_wire"].append({"kind": route, "headerPresent": cookie is not None,
                                                    "matched": bool(cookie and "doubleclick.net" in cookie.lower())})
            script = ("window.d469Seen.push(" + json.dumps(route) + ");").encode("ascii")
            response_cookie = {"response-match.js": "marker.DOUBLECLICK.net",
                               "response-override.js": "other.test"}.get(route)
            if response_cookie is None:
                self.send(200, script, "application/javascript")
            else:
                self.send_response(200)
                self.send_header("Cookie", response_cookie)
                self.send_header("Content-Type", "application/javascript")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(script)))
                self.end_headers()
                self.wfile.write(script)
            return
        if route != "page":
            self.send(404)
            return
        body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const fixture = D469_CONFIG, base = "/request-cookie-filter/", suffix = location.search;
window.d469Seen = [];
async function load(kind) {
  const origin = kind === "first.js" ? fixture.origin : fixture.thirdOrigin;
  return new Promise(resolve => {
    const script = document.createElement("script");
    script.onload = () => resolve("load");
    script.onerror = () => resolve("error");
    script.src = origin + base + kind + suffix;
    document.head.appendChild(script);
  });
}
(async () => {
  const outcomes = {};
  for (const kind of fixture.scripts) outcomes[kind] = await load(kind);
  await fetch("/result" + suffix, {method:"POST", body: JSON.stringify({outcomes, seen: window.d469Seen})});
})();
</script>'''.replace(b"D469_CONFIG", json.dumps(config).encode("ascii"))
        self.send(200, body, "text/html; charset=utf-8")

    def record(self, method, path, run, case, status, size):
        event = {"method": method, "path": path, "run": run, "status": status,
                 "bytes": size, "host": self.headers.get("Host", ""),
                 "range": self.headers.get("Range", ""),
                 "query": urlsplit(self.path).query,
                 "referer": self.headers.get("Referer", ""),
                 "at": datetime.now(timezone.utc).isoformat()}
        if path.startswith("/navigator-gpc/"):
            event["sec_gpc"] = self.headers.get_all("Sec-GPC", [])
        case["requests"].append(event)
        self.server.log.write(json.dumps(event) + "\n")
        self.server.log.flush()

    def serve_urlskip(self, path, run, case):
        origin, target = case["urlskip_origins"]
        base, query = "/urlskip/", f"?run={run}"
        route = path.removeprefix(base)
        host = self.headers.get("Host", "")
        expected = target if route in ("seed", "destination") else origin
        if host != urlsplit(expected).netloc:
            self.send(404)
            return
        if route == "seed":
            self.send_response(302)
            self.send_header("Location", origin + base + "start" + query)
            self.send_header("Set-Cookie", "dryq486_target=1; Path=/; HttpOnly")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if route == "start":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
async function poll() {
  const response = await fetch('/next' + location.search);
  if (response.status === 200) location.assign(await response.text());
  else setTimeout(poll, 100);
}
poll();
</script>'''
            self.send_response(200)
            self.send_header("Set-Cookie", "dryq486_source=1; Path=/; HttpOnly")
            self.send_header("Referrer-Policy", "same-origin")
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if route == "server-hop":
            self.send_response(302)
            self.send_header("Location", case["urlskip_source"])
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if route == "frame-source":
            self.send(200, case["urlskip_source"].encode("ascii"))
            return
        if route == "frame":
            body = b'''<!doctype html><link rel="icon" href="data:,"><body><script>
window.addEventListener("message", event => {
  if (event.source !== document.querySelector("iframe").contentWindow || event.origin !== location.origin) return;
  fetch("/result" + location.search, {method:"POST", body:JSON.stringify({href:event.data})});
});
fetch("/urlskip/frame-source" + location.search).then(response => response.text()).then(url => {
  const frame = document.createElement("iframe");
  frame.src = url;
  document.body.appendChild(frame);
});
</script>'''
            self.send(200, body, "text/html; charset=utf-8")
            return
        if route not in ("destination", "tracker/watch.php", "tracker/video.php"):
            self.send(404)
            return
        if route == "destination":
            cookies = self.headers.get("Cookie", "").split("; ")
            with self.server.lock:
                case["urlskip_wire"] = {"target_cookie": "dryq486_target=1" in cookies,
                                        "source_cookie": "dryq486_source=1" in cookies,
                                        "referrer": bool(self.headers.get("Referer")),
                                        "authorization": bool(self.headers.get("Authorization"))}
        body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const run = new URLSearchParams(location.search).get("run");
if (parent !== window) parent.postMessage(location.href, location.origin);
else fetch("/result?run=" + run, {method:"POST", body:JSON.stringify({href:location.href})});
</script>'''
        with self.server.lock:
            self.record("GET", path, run, case, 200, len(body))
        self.send(200, body, "text/html; charset=utf-8")

    def do_GET(self):
        path, run, case = self.route()
        if case is None:
            self.send(404)
            return
        if path == "/adsbygoogle-fixture/page":
            config = case["adsbygoogle_fixture"]
            body = b'''<!doctype html><link rel="icon" href="data:,"><body>
<ins class="adsbygoogle" id="initial"></ins>
<ins class="adsbygoogle" id="existing" data-ad-status="unchanged" data-adsbygoogle-status="unchanged"></ins>
<ins id="changed"></ins>
<script>
const {mode, source} = __CONFIG__;
const inserted = document.createElement("ins");
inserted.id = "inserted";
inserted.className = "adsbygoogle";
const initial = document.getElementById("initial");
const ownership = {adopted:false, deselected:false};
if (mode === "ownership") {
  const host = document.createElement("iframe");
  document.body.appendChild(host);
  const foreign = host.contentDocument;
  initial.addEventListener("DOMAttrModified", event => {
    if (event.attrName !== "data-adsbygoogle-status" || event.newValue !== "loading") return;
    foreign.body.appendChild(foreign.adoptNode(initial));
    ownership.adopted = initial.ownerDocument === foreign && initial.isConnected;
  });
  inserted.addEventListener("DOMAttrModified", event => {
    if (event.attrName !== "data-adsbygoogle-status" || event.newValue !== "done") return;
    inserted.classList.remove("adsbygoogle");
    ownership.deselected = !inserted.classList.contains("adsbygoogle");
  });
}
const previous = ["existing queue entry"];
if (mode === "array") window.adsbygoogle = previous;
const violations = [];
document.addEventListener("securitypolicyviolation", event => {
  violations.push({directive:event.effectiveDirective || event.violatedDirective});
});
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
function read(target) {
  const node = typeof target === "string" ? document.getElementById(target) : target;
  const frame = node && node.querySelector("iframe");
  return {ad:node.getAttribute("data-ad-status"), ads:node.getAttribute("data-adsbygoogle-status"),
    frame:frame ? {id:frame.id, name:frame.name, local:frame.getAttribute("src").startsWith("data:"),
      loaded:frame.getAttribute("data-load-complete")} : null};
}
(async function() {
  if (mode === "replace" || mode === "frame-csp") {
    const control = document.createElement("iframe");
    control.src = "/adsbygoogle-fixture/frame-control" + location.search;
    document.body.appendChild(control);
  }
  let script;
  if (mode === "wrong-type") {
    const response = await fetch(source);
    script = response.ok && (await response.text()).includes("adsbygoogleFixtureOriginal") ? "fetched" : "failed";
  } else {
    script = await new Promise(resolve => {
      const tag = document.createElement("script");
      tag.onload = () => resolve("load");
      tag.onerror = () => resolve("error");
      tag.src = source;
      document.body.appendChild(tag);
    });
  }
  document.body.appendChild(inserted);
  document.getElementById("changed").className = "adsbygoogle";
  await delay(450);
  let expired = null;
  if (mode === "expiry") {
    await delay(20500);
    const late = document.createElement("ins");
    late.className = "adsbygoogle";
    late.id = "expired";
    document.body.appendChild(late);
    await delay(150);
    expired = read("expired");
  }
  const value = window.adsbygoogle;
  const api = value && value !== previous
    ? {loaded:value.loaded === true, push:typeof value.push === "function",
       undefinedResult:typeof value.push === "function" && value.push({}) === undefined} : null;
  const result = {script, api, original:window.adsbygoogleFixtureOriginal === true,
    existingPreserved:value === previous && previous.length === 1 && previous[0] === "existing queue entry",
    nodes:{initial:read(initial), inserted:read(inserted), changed:read("changed"), existing:read("existing")},
    expired, violations, ownership};
  fetch("/result" + location.search, {method:"POST", body:JSON.stringify(result)});
})();
</script></body>'''.replace(b"__CONFIG__", json.dumps(config).encode("ascii"))
            asset = urlsplit(config["source"])
            asset_origin = f"{asset.scheme}://{asset.netloc}"
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            if config["mode"] == "script-csp":
                self.send_header("Content-Security-Policy",
                                 f"script-src 'self' 'unsafe-inline' {asset_origin}; frame-src data:")
            if config["mode"] == "frame-csp":
                self.send_header("Content-Security-Policy",
                                 f"script-src 'self' 'unsafe-inline' {asset_origin} data:; frame-src 'none'")
            self.end_headers()
            self.wfile.write(body)
            return
        if path == "/adsbygoogle-fixture/script.js":
            body = b"window.adsbygoogleFixtureOriginal = true;"
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            self.send_response(200)
            self.send_header("Content-Type", "application/javascript")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
            return
        if path == "/adsbygoogle-fixture/frame-control":
            body = b"<!doctype html><title>Native frame CSP control</title>"
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            self.send(200, body, "text/html; charset=utf-8")
            return
        if path == "/html-entity-script-text/document":
            mode = case["html_entity_script_text"]
            extra_markup = "<section>outside the supported grammar</section>" if mode == "unknown-body" else ""
            body = ("<!doctype html><html><head></head><body>" + extra_markup + '''<script>
window.equalityTarget = self == top;
</script><script>
window.equalityControl = self===top;
</script><script>
fetch('/result' + location.search, {method:'POST',body:JSON.stringify({
  target:window.equalityTarget === true, control:window.equalityControl === true,
  scriptCount:document.scripts.length, mode:document.compatMode,
  doctype:document.doctype && document.doctype.name,
  rootNodes:Array.from(document.childNodes, node => node.nodeType)
})});
</script></body></html>''').encode("ascii")
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=UTF-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-cache" if mode == "cacheable" else "no-store")
            self.end_headers()
            self.wfile.write(body)
            return
        if path == "/html-head-attributes/document":
            mode = case["html_head_attributes"]
            opening = "<!doctype html><html><head>"
            ad = '/html-head-attributes/tracking-asset.js?run=' + run
            control = '/html-head-attributes/TRACKING-asset.js?run=' + run
            rel_control = '/html-head-attributes/tracking-control.js?run=' + run
            duplicate = ' HREF="/unused"' if mode == "duplicate" else ""
            head = ('<meta name="description" content="from fixture.magsrv.com">'
                    '<meta name="keywords" content="from fixture.MAGSRV.com">'
                    f'<link href="{ad}"{duplicate} as="script" REL="PRELOAD">'
                    f'<link rel="preload" href="{control}" as="script">'
                    f'<meta rel="Preload" href="{ad}">'
                    f'<link rel="preload dns-prefetch" href="{rel_control}">')
            body_open = "</head><body>" + ("<p>unrecognized</p>" if mode == "unknown-body" else "")
            end = '''<div id="kept">fixture</div><script>
const query = location.search;
addEventListener("load", () => setTimeout(() => {
  const definitions = {meta:'meta[name="description"]', metaControl:'meta[name="keywords"]',
    preload:'link[href*="tracking-asset.js"][as="script"]', preloadControl:'link[href*="TRACKING-asset.js"]',
    generic:'meta[rel][href]', relControl:'link[rel="preload dns-prefetch"]'};
  const present = {};
  for (const [name, selector] of Object.entries(definitions)) present[name] = !!document.head.querySelector(selector);
  fetch('/result' + query, {method:'POST',body:JSON.stringify({
    present, kept:document.getElementById('kept').textContent, mode:document.compatMode,
    doctype:document.doctype && document.doctype.name,
    rootNodes:Array.from(document.childNodes, node => node.nodeType), headNodes:document.head.childNodes.length
  })});
}, 350));
</script></body></html>'''
            body = (opening + head + body_open + end).encode("ascii")
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=UTF-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-cache" if mode == "cacheable" else "no-store")
            self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; "
                             "base-uri 'none'; frame-ancestors 'none'")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            if mode == "validator":
                self.send_header("ETag", '"dryq493-fixture"')
            if mode == "link-header":
                self.send_header("Link", '</html-head-attributes/canonical>; rel="canonical"')
            self.end_headers()
            self.wfile.write(body)
            return
        if path in ("/html-head-attributes/tracking-asset.js", "/html-head-attributes/TRACKING-asset.js",
                    "/html-head-attributes/tracking-control.js"):
            body = b"/* stock browser preload control */"
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            self.send(200, body, "application/javascript")
            return
        if path.startswith("/urlskip/") and "urlskip_origins" in case:
            self.serve_urlskip(path, run, case)
            return
        if path.startswith("/request-cookie-filter/"):
            self.serve_request_cookie_filter(path, run, case)
            return
        if path == "/navigator-gpc/echo":
            body = json.dumps({"sec_gpc": self.headers.get_all("Sec-GPC", [])}).encode("ascii")
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            self.send(200, body, "application/json")
            return
        if path == "/navigator-gpc/hold":
            case["hold_arrived"].set()
            case["hold_release"].wait(45)
            self.send(200, b"", "text/plain")
            return
        if path == "/navigator-gpc/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const run = new URLSearchParams(location.search).get("run");
const first = {errors: []};
let retained;
function inspect(owner, key) {
  if (!owner) return {available: false};
  const slot = Object.getOwnPropertyDescriptor(owner, key);
  if (!slot) return {available: true, present: false};
  const data = Object.prototype.hasOwnProperty.call(slot, "value");
  return {available: true, present: true, kind: data ? "data" : "accessor",
    configurable: slot.configurable, enumerable: slot.enumerable,
    writable: data ? slot.writable : null, valueType: data ? typeof slot.value : null,
    getterType: typeof slot.get, setterType: typeof slot.set};
}
try {
  first.navigatorType = typeof navigator;
  first.navigatorClass = Object.prototype.toString.call(navigator);
  first.constructorType = typeof Navigator;
  first.windowNavigator = inspect(window, "navigator");
  first.ownGPC = inspect(navigator, "globalPrivacyControl");
  const actual = Object.getPrototypeOf(navigator);
  const exposed = typeof Navigator !== "undefined" && Navigator ? Navigator.prototype : null;
  first.navigatorPrototype = inspect(exposed, "globalPrivacyControl");
  first.actualPrototype = inspect(actual, "globalPrivacyControl");
  first.actualPrototypeMatchesNavigator = exposed ? actual === exposed : null;
  const value = navigator.globalPrivacyControl;
  first.effective = {type: typeof value, value: typeof value === "boolean" ? value : null};
  const slot = (exposed && Object.getOwnPropertyDescriptor(exposed, "globalPrivacyControl")) ||
    (actual && Object.getOwnPropertyDescriptor(actual, "globalPrivacyControl"));
  first.prototypeGetter = {available: !!slot && typeof slot.get === "function"};
  if (first.prototypeGetter.available) {
    try {
      const nativeValue = Reflect.apply(slot.get, navigator, []);
      first.prototypeGetter.type = typeof nativeValue;
      first.prototypeGetter.value = typeof nativeValue === "boolean" ? nativeValue : null;
    } catch (error) { first.prototypeGetter.error = String(error).slice(0, 160); }
  }
  const effectiveSlot = Object.getOwnPropertyDescriptor(navigator, "globalPrivacyControl") || slot;
  if (effectiveSlot && typeof effectiveSlot.get === "function") {
    retained = effectiveSlot.get;
    try { Reflect.apply(effectiveSlot.get, {}, []); first.foreignReceiver = {name: "accepted"}; }
    catch (error) {
      first.foreignReceiver = {name: error.name, pageOwned: error instanceof TypeError,
        scrubbed: error.fileName === "" && error.lineNumber === 0 && !error.stack.includes("chrome://")};
    }
    const frame = document.createElement("iframe");
    frame.hidden = true;
    document.documentElement.appendChild(frame);
    try { first.foreignNavigator = Reflect.apply(effectiveSlot.get, frame.contentWindow.navigator, []); }
    finally { frame.remove(); }
  }
} catch (error) { first.errors.push(String(error).slice(0, 160)); }
function report(echo, error) {
  const after = {value: navigator.globalPrivacyControl,
    own: Object.prototype.hasOwnProperty.call(navigator, "globalPrivacyControl")};
  try { after.retained = Reflect.apply(retained, navigator, []); }
  catch (err) { after.error = String(err); }
  return fetch("/result?run=" + run, {method: "POST",
    body: JSON.stringify({firstInline: first, fetchEcho: echo, fetchError: error || null, after})});
}
fetch("/navigator-gpc/echo?run=" + run).then(response => response.json())
  .then(echo => fetch("/navigator-gpc/hold?run=" + run).then(() => report(echo, null)),
        error => report(null, String(error).slice(0, 160)));
</script>'''
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            self.send(200, body, "text/html; charset=utf-8")
            return
        if path == "/websocket-resource/asset" and self.headers.get("Upgrade", "").lower() == "websocket":
            key = self.headers.get("Sec-WebSocket-Key", "")
            if not key:
                self.send(400)
                return
            accept = base64.b64encode(hashlib.sha1(
                (key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode("ascii")).digest()).decode("ascii")
            with self.server.lock:
                self.record("GET", path, run, case, 101, 0)
            # Use HTTP/1.1 for the WebSocket upgrade.
            self.protocol_version = "HTTP/1.1"
            self.send_response(101)
            self.send_header("Upgrade", "websocket")
            self.send_header("Connection", "Upgrade")
            self.send_header("Sec-WebSocket-Accept", accept)
            self.end_headers()
            self.wfile.write(b"\x88\x02\x03\xe8")
            self.wfile.flush()
            self.close_connection = True
            return
        if path == "/next":
            with self.server.lock:
                target = case["next"]
            self.send(200, target.encode("ascii")) if target else self.send(204)
            return
        if path == "/cosmetic-command":
            with self.server.lock:
                command = case["cosmetic_command"]
            self.send(200, json.dumps(command).encode("ascii")) if command else self.send(204)
            return

        if path == "/html-rule/parent":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const query = new URLSearchParams(location.search), run = query.get('run');
window.addEventListener('load', function() {
  const frame = document.getElementById('sample');
  frame.addEventListener('load', function() {
    try { const doc = frame.contentDocument;
      const result = {
        standards: doc.compatMode === 'CSS1Compat', ad: !!doc.getElementById('ad'),
        text: doc.getElementById('content').textContent,
        tail: doc.getElementById('tail').textContent};
      if (query.get('form').startsWith('script')) {
        result.targetExecuted = frame.contentWindow.NREUM316 === true;
        result.benignExecuted = frame.contentWindow.dryqBenign316 === true;
        result.scriptCount = doc.querySelectorAll('script').length;
      }
      if (query.get('form').startsWith('script-id')) {
        const tracked = doc.getElementById('tracked-script');
        result.trackedTag = tracked ? tracked.tagName : null;
      }
      fetch('/result?run=' + run, {method:'POST', body:JSON.stringify(result)});
    } catch (e) { fetch('/result?run=' + run, {method:'POST', body:JSON.stringify({error:String(e)})}); }
  }, {once:true});
  frame.src = '/html-rule/sample?run=' + run + '&form=' + query.get('form');
}, {once:true});</script><iframe id="sample"></iframe>'''
            mime = "text/html; charset=utf-8"
        elif path == "/html-rule/sample":
            form = parse_qs(urlsplit(self.path).query).get("form", [""])[0]
            extra = '<p>unsupported</p>' if form == 'malformed' else ''
            scripts = ('<script>window.NREUM316=true;</script>'
                       '<script>window.dryqBenign316=true;</script>') if form.startswith('script') else ''
            if form == 'script-nested':
                scripts = '<div><script>window.NREUM316=true;</script></div><script>window.dryqBenign316=true;</script>'
            elif form == 'script-attribute':
                scripts = ('<script type="text/javascript">window.NREUM316=true;</script>'
                           '<script>window.dryqBenign316=true;</script>')
            elif form == 'script-raw-less-than':
                scripts = ('<script>if (1 < 2) window.NREUM316=true;</script>'
                           '<script>window.dryqBenign316=true;</script>')
            elif form in ("script-alt-first", "script-alt-second", "script-alt-case"):
                token = {"script-alt-first": "adBottomWrap", "script-alt-second": "doubleclick",
                         "script-alt-case": "DoubleClick"}[form]
                scripts = (f'<script>/* {token} */ window.NREUM316=true;</script>'
                           '<script>window.dryqBenign316=true;</script>')
            elif form.startswith("script-id"):
                identifier = "nearby-script" if form == "script-id-other-element" else "tracked-script"
                attributes = ' type="text/javascript"' if form == "script-id-attribute" else ""
                scripts = (f'<script id="{identifier}"{attributes}>window.NREUM316=true;</script>'
                           '<script id="benign-script">window.dryqBenign316=true;</script>')
                if form in ("script-id-duplicate", "script-id-other-element"):
                    scripts += '<div id="tracked-script">Same ID on a different element</div>'
                elif form == "script-id-duplicate-before":
                    extra = '<span id="tracked-script">Earlier duplicate</span>'
            body = ('<!doctype html><html><head></head><body>'
                    '<div id="ad"><span>Advertisement</span></div>'
                    '<div id="content">Привет 광고 Werbung</div>' + extra +
                    '<div id="tail">original-tail</div>' + scripts + '</body></html>').encode('utf-8')
            mime = "text/html; charset=utf-8"
            if form == 'gzip':
                encoded = gzip.compress(body, mtime=0)
                with self.server.lock:
                    self.record("GET", path, run, case, 200, len(encoded))
                self.send_response(200)
                self.send_header("Content-Type", mime)
                self.send_header("Content-Encoding", "gzip")
                self.send_header("Content-Length", str(len(encoded)))
                self.end_headers()
                self.wfile.write(encoded)
                return
        elif path == "/test":
            body, mime = PAGE.encode("utf-8"), "text/html; charset=utf-8"
        elif path == "/rmnt203/page":
            body = ('''<!doctype html><html><head><link rel="icon" href="data:,">
<script id="parser-inline">window.parser203 = "REMOVE203";</script>
<script id="creator">
const token203 = "REMOVE" + "203";
function appendScript(id, property, explicit) {
  const node = document.createElement("script");
  node.id = id;
  if (explicit) node.async = false;
  node.textContent = 'window.' + property + ' = "' + token203 + '";';
  document.head.appendChild(node);
}
appendScript("dynamic-default", "dynamic203", false);
appendScript("dynamic-false", "explicit203", true);
setTimeout(() => { window.delayedState203 = document.readyState;
  appendScript("dynamic-delayed", "delayed203", false); }, 50);
const inert203 = document.createElement("script");
inert203.id = "inert203"; inert203.type = "application/json";
inert203.textContent = '{"tag":"' + token203 + '"}';
document.head.appendChild(inert203);
const style203 = document.createElement("style");
style203.id = "style203"; style203.textContent = '/* ' + token203 + ' */ .rmnt203 { color: red; }';
document.head.appendChild(style203);
const control203 = document.createElement("script");
control203.textContent = 'window.control203 = true;';
document.head.appendChild(control203);
function inert302(text) { const n = document.createElement('script'); n.type = 'application/json';
  n.textContent = text; document.head.appendChild(n); return n; }
const override302 = inert302('OVER' + 'RIDE302');
const positional302 = inert302('POS' + '302');
const excluded302 = inert302('OVER' + 'RIDE302 SAFE' + '302');
const style302 = document.createElement('style'); style302.textContent = '/* OVER' + 'RIDE302 */';
document.head.appendChild(style302);
const protected302 = document.createElement('style'); protected302.textContent = '/* SAFE' + '302 */';
document.head.appendChild(protected302);
window.addEventListener("load", () => setTimeout(() => {
  fetch("/result?run=" + new URLSearchParams(location.search).get("run"), {method:"POST",
    body: JSON.stringify({parser:window.parser203 || null, dynamic:window.dynamic203 || null,
      explicit:window.explicit203 || null, delayed:window.delayed203 || null,
      delayedState:window.delayedState203, control:!!window.control203,
      inertText:inert203.textContent, styleText:style203.textContent,
      override302:override302.textContent, positional302:positional302.textContent,
      excluded302:excluded302.textContent, style302:style302.textContent, protected302:protected302.textContent})});
}, 500));
</script><script src="/rmnt203/slow.js?run=RUNID"></script></head><body></body></html>''').replace("RUNID", run).encode("utf-8")
            mime = "text/html; charset=utf-8"
        elif path == "/rmnt203/sentinel":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
/* KEEP302 */
const clear = document.createElement('script'), keep = document.createElement('script');
clear.type = keep.type = 'application/json'; clear.textContent = 'CLEAR302'; keep.textContent = 'KEEP302';
document.head.appendChild(clear); document.head.appendChild(keep);
window.addEventListener('load', () => setTimeout(() => fetch('/result' + location.search,
 {method:'POST', body:JSON.stringify({clear:clear.textContent, keep:keep.textContent})}), 500));
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/rmnt203/slow.js":
            time.sleep(1)
            body, mime = b"window.slow203 = true;", "application/javascript"
        elif path == "/scriptlet-storage/control.png":
            body, mime = pixel(), "image/png"
        elif path == "/remove-attr-stay/page":
            body = b'''<!doctype html><link rel="icon" href="data:,">
<div id="stay" data-stay class="initial" style="color:red" title="kept"></div>
<div id="once" data-once class="initial" style="color:red" title="kept"></div>
<div id="neighbor" class="neighbor" style="color:red" title="kept"></div>
<div id="feedback" class="feedback"></div>
<script>
const attrs = node => ({
  class:node.getAttribute('class'), style:node.getAttribute('style'), title:node.getAttribute('title')
});
let feedbackChanges = 0;
new MutationObserver(records => { feedbackChanges += records.length; }).observe(
  document.getElementById('feedback'), {attributes:true, attributeFilter:['title']});
window.addEventListener('load', () => setTimeout(() => {
  const stay = document.getElementById('stay'), once = document.getElementById('once');
  const initial = {stay:attrs(stay), once:attrs(once), neighbor:attrs(document.getElementById('neighbor')),
                   feedbackTitle:document.getElementById('feedback').getAttribute('title')};
  const baseline = feedbackChanges;
  setTimeout(() => {
  const idleChanges = feedbackChanges - baseline;
  stay.setAttribute('class','again'); stay.setAttribute('style','color:blue');
  once.setAttribute('class','again'); once.setAttribute('style','color:blue');
  const late = document.createElement('div'); late.setAttribute('data-stay','');
  late.setAttribute('class','later'); late.setAttribute('style','color:green'); late.setAttribute('title','kept');
  document.body.appendChild(late);
  setTimeout(async () => {
    await fetch('/result' + location.search, {method:'POST', body:JSON.stringify({initial,
      final:{stay:attrs(stay), once:attrs(once), neighbor:attrs(document.getElementById('neighbor')), late:attrs(late),
             feedbackTitle:document.getElementById('feedback').getAttribute('title')}, idleChanges})});
    if (location.hostname !== 'site.dromyuq.test') return;
    let done = false;
    const poll = setInterval(async () => {
      const response = await fetch('/cosmetic-command' + location.search);
      if (done || response.status !== 200 || (await response.json()).index !== 1) return;
      if (done) return;
      done = true; clearInterval(poll);
      stay.setAttribute('class', 'after-removal');
      stay.setAttribute('style', 'color:green');
      setTimeout(() => fetch('/cosmetic-observation' + location.search, {method:'POST',
        body:JSON.stringify({index:1, page:attrs(stay)})}), 600);
    }, 250);
  }, 700);
  }, 400);
}, 700), {once:true});</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/scriptlet-attribute/page":
            body = b'''<!doctype html><link rel="icon" href="data:,">
<div id="initial" data-dryq-target data-dryq-value="before" data-remove="yes" title="visible" aria-description="passive" onmouseenter="return false"></div>
<div id="control" data-dryq-value="control" data-remove="yes" title="visible" aria-description="passive"></div>
<section id="nested"><div><div id="child"><div id="grandchild"></div></div></div></section>
<div id="text-only"></div>
<div id="class-initial" class="fixture-target strip-a strip-b keep"></div>
<div id="class-control" class="strip-a strip-b keep"></div>
<div id="class-default" class="default-cut keep"></div>
<div id="class-parent" class="bar"><span id="class-child" class="child foo"></span></div>
<script>
const run = new URLSearchParams(location.search).get("run");
const read = node => Object.fromEntries(["value", "count", "empty", "unsupported"].map(
  key => [key, node.getAttribute("data-dryq-" + key)]));
const removed = node => [node.getAttribute("data-remove"), node.getAttribute("title")];
function ready() {
  setTimeout(() => {
    const readMark = name => document.getElementById(name).getAttribute("data-mark");
    const classTarget = document.getElementById("class-initial");
    const readClasses = node => Array.from(node.classList);
    const firstClasses = readClasses(classTarget);
    classTarget.classList.add("strip-a");
    const nested = ["child", "grandchild"].map(readMark);
    const textTarget = document.getElementById("text-only");
    textTarget.appendChild(document.createTextNode("updated"));
    setTimeout(() => {
      const afterText = readMark("text-only");
      const afterClassMutation = readClasses(classTarget);
      const lateClasses = document.createElement("div");
      lateClasses.className = "fixture-target strip-a strip-b keep";
      document.body.appendChild(lateClasses);
      const late = document.createElement("div");
      late.setAttribute("data-dryq-target", "");
      late.setAttribute("data-dryq-value", "before");
      late.setAttribute("data-remove", "yes");
      late.title = "visible";
      late.setAttribute("aria-description", "passive");
      document.body.appendChild(late);
      setTimeout(() => {
        const initial = document.getElementById("initial");
        const control = document.getElementById("control");
        const data = {initial: read(initial), late: read(late), control: read(control),
                      handler: initial.getAttribute("onclick"), nested, afterText,
                      removed: [initial, late, document.getElementById("control")].map(removed),
                      mouseHandler: initial.getAttribute("onmouseenter"),
                      passive: [initial, late, document.getElementById("control")].map(
                        node => node.getAttribute("aria-description")),
                      classResults: [firstClasses, afterClassMutation, readClasses(lateClasses),
                                     readClasses(document.getElementById("class-control")),
                                     readClasses(document.getElementById("class-default")),
                                     readClasses(document.getElementById("class-child"))]};
        fetch("/result?run=" + run, {method: "POST", body: JSON.stringify(data)});
      }, 350);
    }, 350);
  }, 350);
}
window.addEventListener("load", ready, {once: true});
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/aopr-chain/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
(function() {
  function read(fn) { try { return {value: fn(), native: false}; }
    catch (e) { return {value: e.name, native: e instanceof ReferenceError}; } }
  window.dryqAd294 = {ready: 'initial', sibling: 'sibling'};
  window.dryqPlayer294 = {utils: {Timer: 'initial', other: 'other'}};
  window.dryqCleanup294 = {leaf: 'initial'};
  window.dryqCleanup294.leaf = 'latest';
  let getterCalls = 0;
  const guarded = {};
  Object.defineProperty(guarded, 'branch', {configurable: true, get() { getterCalls++; return {value: 'ordinary'}; }});
  window.dryqAccessor294 = guarded;
  const getterBefore = getterCalls;
  const getterValue = window.dryqAccessor294.branch.value;
  window.dryqAd294.ready = 'updated'; window.dryqPlayer294.utils.Timer = 'updated';
  const result = {two: read(() => window.dryqAd294.ready), three: read(() => window.dryqPlayer294.utils.Timer),
    sibling: window.dryqAd294.sibling, other: window.dryqPlayer294.utils.other,
    getterBefore, getterAfter: getterCalls, getterValue};
  window.dryqAd294 = {ready: 'replacement', sibling: 'new-sibling'};
  window.dryqPlayer294.utils = {Timer: 'replacement', other: 'new-other'};
  result.replacedTwo = read(() => window.dryqAd294.ready);
  result.replacedThree = read(() => window.dryqPlayer294.utils.Timer);
  result.replacedSibling = window.dryqAd294.sibling;
  result.replacedOther = window.dryqPlayer294.utils.other;
  const oldRoot = window.dryqAd294, oldMiddle = window.dryqPlayer294.utils;
  Object.defineProperty(window, 'dryqAd294', {value: {ready: 'takeover', sibling: 'taken-sibling'},
    configurable: true, enumerable: true, writable: true});
  Object.defineProperty(window.dryqPlayer294, 'utils', {value: {Timer: 'takeover', other: 'taken-other'},
    configurable: true, enumerable: true, writable: true});
  result.oldRoot = read(() => oldRoot.ready); result.oldMiddle = read(() => oldMiddle.Timer);
  result.takenRoot = read(() => window.dryqAd294.ready);
  result.takenMiddle = read(() => window.dryqPlayer294.utils.Timer);
  result.liveBeforeReload = read(() => window.dryqCleanup294.leaf);
  fetch('/result' + location.search, {method: 'POST', body: JSON.stringify(result)});
  let seen = false;
  setInterval(function() { fetch('/cosmetic-command' + location.search).then(r => r.status === 200 ? r.json() : null)
    .then(job => { if (!job || seen) return; seen = true;
      const restored = {two: read(() => window.dryqAd294.ready), three: read(() => window.dryqPlayer294.utils.Timer),
        liveAfterReload: read(() => window.dryqCleanup294.leaf),
        sibling: window.dryqAd294.sibling, other: window.dryqPlayer294.utils.other};
      fetch('/cosmetic-observation' + location.search, {
        method:'POST', body:JSON.stringify({index:job.index,page:restored})
      });
    }); }, 100);
})();</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/raf-proof/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
(function() {
  const query = new URLSearchParams(location.search), run = query.get('run');
  let matched = 0, passed = 0, cancelled = 0, typeError = false;
  const savedRAF = window.requestAnimationFrame;
  const e = () => { matched++; };
  const matchId = requestAnimationFrame(()=>e());
  const passId = requestAnimationFrame(() => { passed++; });
  const cancelId = requestAnimationFrame(() => { cancelled++; });
  cancelAnimationFrame(cancelId);
  try { requestAnimationFrame(null); } catch (error) { typeError = error instanceof TypeError; }
  function result() { return {matched, passed, cancelled, typeError,
    nativeIds: [matchId, passId, cancelId].every(Number.isInteger)}; }
  if (query.get('child') === '1') {
    setTimeout(() => parent.postMessage({kind:'raf-proof-child', result:result()}, '*'), 400);
    return;
  }
  const frame = document.createElement('iframe'); let child = null;
  window.addEventListener('message', function(event) {
    if (event.source === frame.contentWindow && event.data && event.data.kind === 'raf-proof-child') {
      child = event.data.result;
    }
  });
  frame.src = 'http://other.test:' + location.port + '/raf-proof/page?run=' + run + '&child=1';
  document.documentElement.appendChild(frame);
  const replacement = function() { return 73; };
  setTimeout(() => { window.requestAnimationFrame = replacement;
    fetch('/result?run=' + run, {method:'POST', body:JSON.stringify({page:result(), child})}); }, 800);
  let seen = false;
  setInterval(() => fetch('/cosmetic-command?run=' + run).then(r => r.status === 200 ? r.json() : null).then(job => {
    if (!job || seen) return; seen = true;
    matched = 0; const id = savedRAF.call(window, ()=>e());
    setTimeout(() => {
      const page = {
        matched, numericId:Number.isInteger(id), replacementKept:window.requestAnimationFrame === replacement
      };
      fetch('/cosmetic-observation?run=' + run, {method:'POST', body:JSON.stringify({index:job.index, page})});
    }, 400);
  }), 100);
})();</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/nowebrtc/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const result = {rtc: typeof window.RTCPeerConnection, webkit: typeof window.webkitRTCPeerConnection,
                timeout: typeof window.setTimeout, fetch: typeof window.fetch,
                createElement: typeof document.createElement};
const replacement = function() {};
window.RTCPeerConnection = replacement;
result.replacementKept = window.RTCPeerConnection === replacement;
fetch('/result' + location.search, {method: 'POST', body: JSON.stringify(result)});
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/scriptlet-current-ordered/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const result = {};
function sample() {
  try { return window.decodeURI("%41"); }
  catch (error) { return error.name; }
}
</script>
<script>/* Array.isArrayX.unshift */ result.gap = sample();</script>
<script>/* Array.isArray.unshift */ result.noGap = sample();</script>
<script>/* Array.isArray
X.unshift */ result.lineBreak = sample();</script>
<script>/* .unshiftXArray.isArray */ result.reverse = sample();</script>
<script>/* |pubads */ result.pubads = sample();</script>
<script>/* pubads */ result.pubadsNear = sample();</script>
<script>/* blocker */ result.other = sample();</script>
<script>
fetch("/result" + location.search, {method:"POST", body:JSON.stringify(result)});
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/scriptlet-current-script/page":
            body = b'''<!doctype html><link rel="icon" href="data:,">
<script>
window.__dryqAcs237 = 7;
window.dryqScriptResult = {fixtureErrors: []};
window.addEventListener("error", event => dryqScriptResult.fixtureErrors.push(event.message), true);
window.addEventListener("load", () => setTimeout(() => {
  const run = new URLSearchParams(location.search).get("run");
  fetch("/result?run=" + run, {method: "POST", body: JSON.stringify(dryqScriptResult)});
}, 50), {once: true});
window.dryqCheck = action => {
  try { return action(); } catch (error) { return error.name; }
};
</script><script>
/* dryq-active237 */
dryqScriptResult.active = [
  dryqCheck(() => window.__dryqAcs237),
  dryqCheck(() => { window.__dryqAcs237 = 8; return "written"; }),
  dryqCheck(() => document.createElement("span").tagName),
];
</script><script>
dryqScriptResult.control = [
  dryqCheck(() => window.__dryqAcs237), dryqCheck(() => document.createElement("b").tagName),
];
window.__dryqAcs237 = 9;
</script><script>
setTimeout(() => {
  /* dryq-active237 */
  dryqScriptResult.callback = [
    dryqCheck(() => window.__dryqAcs237), dryqCheck(() => document.createElement("i").tagName),
  ];
}, 0);
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/scriptlet-xhr/page":
            body = b'''<!doctype html><link rel="icon" href="data:,">
<script>
(async function() {
  const run = new URLSearchParams(location.search).get("run");
  const url = path => "/scriptlet-xhr/" + path + "?run=" + run;
  const snapshot = xhr => ({status: xhr.status, statusText: xhr.statusText,
    readyState: xhr.readyState, contents: xhr.responseText, response: xhr.response,
    responseURL: xhr.responseURL});
  function request(xhr, method, path, guardNative) {
    return new Promise((resolve, reject) => {
      xhr.open(method, url(path), true);
      const events = [];
      const record = event => events.push([event.type, xhr.readyState, event instanceof Event, event.isTrusted]);
      xhr.addEventListener("readystatechange", record);
      xhr.addEventListener("load", record);
      xhr.addEventListener("loadend", function finished(event) {
        record(event);
        xhr.removeEventListener("readystatechange", record);
        xhr.removeEventListener("load", record);
        resolve({snapshot: snapshot(xhr), events, initial: firstState, duplicateSendErrors, invalidOpens});
      }, {once: true});
      xhr.addEventListener("error", function failed() {
        reject(new Error("XHR error for " + path));
      }, {once: true});
      if (guardNative) xhr.timeout = 10000;
      let firstState;
      const duplicateSendErrors = [];
      const invalidOpens = [];
      function tryInvalidOpen() {
        try { xhr.open("INVALID METHOD", url("ad"), true); }
        catch (error) { invalidOpens.push(error instanceof DOMException ? error.name : "other"); }
      }
      tryInvalidOpen();
      xhr.send();
      firstState = xhr.readyState;
      for (const body of [undefined, "duplicate-body"]) {
        try { xhr.send(body); }
        catch (error) { duplicateSendErrors.push(error instanceof DOMException ? error.name : "other"); }
      }
      tryInvalidOpen();
    });
  }
  try {
    const xhr = new XMLHttpRequest();
    const matching = await request(xhr, "GET", "ad");
    const control = await request(xhr, "GET", "control");
    const differentMethod = await request(new XMLHttpRequest(), "POST", "ad");
    const timeoutControl = await request(new XMLHttpRequest(), "GET", "ad", true);
    let abortAndReopen = null;
    if (matching.snapshot.contents === "") {
      const canceled = new XMLHttpRequest();
      let staleLoads = 0;
      const stale = () => staleLoads++;
      canceled.addEventListener("load", stale);
      canceled.open("GET", url("ad"), true);
      canceled.send();
      canceled.abort();
      const abortedState = canceled.readyState;
      await new Promise(resolve => setTimeout(resolve, 300));
      canceled.removeEventListener("load", stale);
      const reused = await request(canceled, "GET", "control");
      abortAndReopen = {abortedState, staleLoads, reused: reused.snapshot.contents};
    }
    const invalid = new XMLHttpRequest();
    let syntaxError = false;
    try { invalid.open("INVALID METHOD", url("ad"), true); }
    catch (error) { syntaxError = error instanceof DOMException && error.name === "SyntaxError"; }
    await fetch("/result?run=" + run, {method: "POST",
      body: JSON.stringify({matching, control, differentMethod, timeoutControl, syntaxError, abortAndReopen,
        nativeBrand: xhr instanceof XMLHttpRequest})});
  } catch (error) {
    await fetch("/result?run=" + run, {method: "POST", body: JSON.stringify({error: String(error)})});
  }
})();
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/set-cookie-proof/page":
            form = parse_qs(urlsplit(self.path).query).get("form", [""])[0]
            body = ('''<!doctype html><link rel="icon" href="data:,"><script>
const names = document.cookie.split(';').map(x => x.trim().split('=')[0]).filter(Boolean).sort();
setTimeout(async () => { const server = await (await fetch('/set-cookie-proof/inspect' + location.search)).json();
  fetch('/result' + location.search, {method:'POST', body:JSON.stringify({visible:names, server})}); }, 1000);
</script>''').encode('utf-8')
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            if form == 'equal': self.send_header("Set-Cookie", "dryq_set331=1; Path=/")
            if form == 'churn': self.send_header("Set-Cookie", "dryq_set331=; Max-Age=0; Path=/")
            if form == 'httponly': self.send_header("Set-Cookie", "dryq_set331=secret; Path=/; HttpOnly")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers(); self.wfile.write(body); return
        elif path == "/set-cookie-proof/inspect":
            cookies = {name: value for name, _, value in
                       (part.strip().partition("=") for part in self.headers.get("Cookie", "").split(";")) if name}
            target = cookies.get("dryq_set331")
            response = {"desired": target == "1", "httpOnlyUnchanged": target == "secret",
                        "targetPresent": target is not None}
            body, mime = json.dumps(response).encode("ascii"), "application/json"
        elif path == "/cookie-proof/seed":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
location.replace('/cookie-proof/page' + location.search);</script>'''
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Set-Cookie", "dryq_target_initial=fixture; Path=/")
            self.send_header("Set-Cookie", "dryq_target_secret=fixture; Path=/; HttpOnly")
            self.send_header("Set-Cookie", "dryq_neighbor=fixture; Path=/")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers(); self.wfile.write(body); return
        elif path == "/cookie-proof/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
function names() { return document.cookie.split(';').map(x => x.trim().split('=')[0]).filter(Boolean).sort(); }
window.addEventListener('load', function() { setTimeout(function() {
  sessionStorage.setItem('dryq-cookie-before', JSON.stringify(names()));
  document.cookie = 'dryq_target_late=fixture; Path=/';
  sessionStorage.setItem('dryq-cookie-after-write', JSON.stringify(names()));
  location.replace('/cookie-proof/finish' + location.search);
}, 500); }, {once:true});</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/cookie-proof/finish":
            cookie_names = sorted(part.strip().split('=', 1)[0] for part in self.headers.get('Cookie', '').split(';') if part.strip())
            body = ('''<!doctype html><link rel="icon" href="data:,"><script>
const result = {before:JSON.parse(sessionStorage.getItem('dryq-cookie-before')),
  afterWrite:JSON.parse(sessionStorage.getItem('dryq-cookie-after-write')), server:COOKIE_NAMES,
  visible:document.cookie.split(';').map(x => x.trim().split('=')[0]).filter(Boolean).sort()};
fetch('/result' + location.search, {method:'POST', body:JSON.stringify(result)});
</script>''').replace('COOKIE_NAMES', json.dumps(cookie_names)).encode('utf-8')
            mime = "text/html; charset=utf-8"
        elif path == "/webtracking-proof/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><body><script>
(async function() {
  const run = new URLSearchParams(location.search).get('run');
  const origin = 'http://resource.other.test:' + location.port;
  async function script(path, marker) { return new Promise(resolve => {
    const node = document.createElement('script');
    node.onload = () => resolve({loaded:true, executed:window[marker] === run});
    node.onerror = () => resolve({loaded:false, executed:window[marker] === run});
    node.src = origin + path + '?run=' + run; document.head.appendChild(node);
  }); }
  const target = await script('/webtracking/target.js', 'target339');
  const near = await script('/webtrackings/near.js', 'near339');
  const frame = await new Promise(resolve => { const node = document.createElement('iframe');
    node.onload = () => resolve(true); node.onerror = () => resolve(false);
    node.src = origin + '/webtracking/frame?run=' + run; document.body.appendChild(node);
  });
  await fetch('/result?run=' + run, {method:'POST', body:JSON.stringify({target, near, frame})});
})();</script>'''
            mime = "text/html; charset=utf-8"
        elif path in ("/webtracking/target.js", "/webtrackings/near.js"):
            marker = "target339" if path == "/webtracking/target.js" else "near339"
            body, mime = f"window.{marker} = {json.dumps(run)};".encode("ascii"), "application/javascript"
        elif path == "/webtracking/frame":
            body, mime = b"<!doctype html><title>Loopback frame</title>", "text/html; charset=utf-8"
        elif path == "/filtered-json/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const array = '[{"kind":"ad","visibility":{"status":"visible","keep":1}},' +
  '{"kind":"story","visibility":{"status":"visible"}},' +
  '{"kind":"ad","visibility":{}},{"kind":["ad"],"visibility":{"status":"visible"}},' +
  '{"kind":"AD","visibility":{"status":"visible"}},{"kind":"ad"}]';
const self = '{"kind":"ad","visibility":{"status":"visible"}}';
const map = '{"entry":{"kind":"ad","visibility":{"status":"visible"}},' +
  '"items":[{"kind":"ad","visibility":{"status":"visible"}}]}';
const many = JSON.parse('[' + Array(257).fill('{"kind":"ad","visibility":{"status":"visible"}}').join(',') + ']');
const result = {array:JSON.parse(array), self:JSON.parse(self), map:JSON.parse(map),
  revived:JSON.parse(array, (key, value) => value),
  manyChanged:many.filter(item => item.visibility.status !== "visible").length};
fetch("/result" + location.search, {method:"POST", body:JSON.stringify(result)});
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/json-prune-wildcard/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const array = JSON.parse('{"messages":[{"ads":1,"renderedAdsHtml":"a","keep":1},' +
  '{"ads":2,"renderedAdsHtml":"b","keep":2}]}');
const object = JSON.parse('{"messages":{"first":{"ads":1,"renderedAdsHtml":"a","keep":1},' +
  '"second":{"ads":2,"renderedAdsHtml":"b","keep":2}}}');
const props = JSON.parse('{"one":{"props":{"videoPlayerAds":1,"keep":2}},' +
  '"two":{"props":{"videoPlayerAds":3,"keep":4}}}');
const terminal = JSON.parse('{"rot_url":"ad","safe":1,"__proto__":{"keep":1},' +
  '"constructor":{"keep":2},"prototype":{"keep":3}}');
const absent = JSON.parse('{"safe":1,"__proto__":{"keep":1}}');
const needle = JSON.parse('{"*":true,"guard":{"*":true,"prune":1}}');
const needleAbsent = JSON.parse('{"guard":{"*":true,"prune":1}}');
const sparse = JSON.parse('{"entries":["a","b","c"]}');
const tooMany = JSON.parse('{"entries":[' + Array(257).fill('"x"').join(',') + ']}');
const result = {array, object, props, terminal, absent, needle, needleAbsent,
  sparse:{length:sparse.entries.length, keys:Object.keys(sparse.entries), values:sparse.entries},
  tooMany:{length:tooMany.entries.length, keys:Object.keys(tooMany.entries).length},
  prototypeClean:({}).keep === undefined};
fetch('/result' + location.search, {method:'POST', body:JSON.stringify(result)});
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/json-reload/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
(async () => {
  try {
    async function read(name) {
      const response = await fetch('/json-reload/' + name + location.search);
      const metadata = {status:response.status, url:response.url, type:response.type,
        length:response.headers.get('content-length'), mime:response.headers.get('content-type')};
      if (name === 'edit-hold') await fetch('/json-reload/header-seen' + location.search);
      return {metadata, raw:await response.text()};
    }
    const result = {before:await read('edit-before'), hold:await read('edit-hold'),
      after:await read('edit-after'), control:await read('control')};
    await fetch('/result' + location.search, {method:'POST', body:JSON.stringify(result)});
  } catch (error) { await fetch('/result' + location.search, {method:'POST', body:JSON.stringify({error:String(error)})}); }
})();</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/json-reload/header-seen":
            case["header_seen"].set()
            body, mime = b"ok", "text/plain"
        elif path in ("/json-reload/edit-before", "/json-reload/edit-hold", "/json-reload/edit-after",
                      "/json-reload/control"):
            body = b'{"ads":{"banner":"ad","keep":"ok"},"meta":{"enabled":true}}'
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.flush()
            if path.endswith("/edit-hold"):
                case["hold_headers"].set()
                if not case["hold_release"].wait(60): return
            self.wfile.write(body)
            return
        elif path == "/composed-json-response/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
(async function() {
  const run = new URLSearchParams(location.search).get('run');
  function url(api, phase) { return '/composed-json-response/data?run=' + run + '&api=' + api + '&phase=' + phase; }
  async function fetchCase(phase) {
    const response = await fetch(url('fetch', phase)), clone = response.clone();
    const raw = await response.text();
    return {raw, clone:await clone.text(), status:response.status, type:response.type, url:response.url,
      length:response.headers.get('content-length'), mime:response.headers.get('content-type')};
  }
  function xhrCase(phase) { return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest(); xhr.open('GET', url('xhr', phase));
    xhr.onload = () => resolve({raw:xhr.responseText, status:xhr.status, url:xhr.responseURL,
      length:xhr.getResponseHeader('content-length'), mime:xhr.getResponseHeader('content-type')});
    xhr.onerror = () => reject(new Error('XHR failed')); xhr.send();
  }); }
  async function phase(index) { return {fetch:await fetchCase(index), xhr:await xhrCase(index)}; }
  try {
    const before = await phase(1);
    const checks = {};
    if (new URLSearchParams(location.search).get('descendant') === '1') {
      const budget = await phase('budget');
      const original = JSON.stringify({rows:Array.from({length:257}, () => ({timeline:{first:{type:'story'}}})), extra:1});
      checks.budgetFetch = budget.fetch.raw === original && budget.fetch.clone === original;
      checks.budgetXHR = budget.xhr.raw === original;
    }
    await fetch('/composed-json-response/hold?run=' + run);
    const after = await phase(2);
    await fetch('/result?run=' + run, {method:'POST', body:JSON.stringify({before, after, checks})});
  } catch (error) {
    await fetch('/result?run=' + run, {method:'POST', body:JSON.stringify({error:String(error)})});
  }
})();</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/composed-extra/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
(async function() {
  const run = new URLSearchParams(location.search).get('run');
  try {
    const result = {};
    for (const name of ['nested', 'normalize']) {
      const response = await fetch('/composed-extra/' + name + '?run=' + run);
      result[name] = {raw:await response.text(), length:response.headers.get('content-length'),
        status:response.status, url:response.url, type:response.type};
    }
    await fetch('/result?run=' + run, {method:'POST', body:JSON.stringify(result)});
  } catch (error) {
    await fetch('/result?run=' + run, {method:'POST', body:JSON.stringify({error:String(error)})});
  }
})();</script>'''
            mime = "text/html; charset=utf-8"
        elif path in ("/composed-extra/nested", "/composed-extra/normalize"):
            if path.endswith("nested"):
                data = {"rows": [[{"type": "ad"}, {"type": "story"}], {"type": "ad"}]}
            else:
                data = {"rows": [{"type": "ad"}, {"type": "story"}, {"type": "keep"}], "ad": 1}
            body, mime = json.dumps(data, separators=(",", ":")).encode("ascii"), "application/json; charset=utf-8"
        elif path == "/composed-json-response/hold":
            with self.server.lock:
                self.record("GET", path, run, case, 200, 0)
            case["hold_arrived"].set()
            case["hold_release"].wait(45)
            self.send(200, b"", "text/plain"); return
        elif path == "/composed-json-response/data":
            data = {"result": {"timeline": {"first": {"type": "story"}, "second": {"type": "ad"},
                                            "third": {"type": "story"}}}, "extra": 1}
            if case.get("descendant"):
                data["backup"] = [{"timeline": {"first": {"type": "story"}}},
                                  {"timeline": {"first": {"other": 1}}}]
                data["overlap"] = {"marker": {"marker": 1}}
                if parse_qs(urlsplit(self.path).query).get("phase") == ["budget"]:
                    data = {"rows": [{"timeline": {"first": {"type": "story"}}} for _ in range(257)], "extra": 1}
            body, mime = json.dumps(data, separators=(",", ":")).encode("ascii"), "application/json; charset=utf-8"
        elif path == "/filtered-json-response/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
(async function() {
  const options = new URLSearchParams(location.search), run = options.get('run');
  function url(name, api) { return '/filtered-json-response/' + name + '?run=' + run + '&api=' + api; }
  async function fetchCase(name) {
    const response = await fetch(url(name, 'fetch')), clone = response.clone();
    const raw = await response.text();
    return {raw, clone:await clone.text(), status:response.status, type:response.type, url:response.url,
      length:response.headers.get('content-length'), mime:response.headers.get('content-type')};
  }
  function xhrCase(name) { return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest(); xhr.open('GET', url(name, 'xhr'));
    xhr.onload = () => resolve({raw:xhr.responseText, status:xhr.status, url:xhr.responseURL,
      length:xhr.getResponseHeader('content-length'), mime:xhr.getResponseHeader('content-type')});
    xhr.onerror = () => reject(new Error('XHR failed')); xhr.send();
  }); }
  try {
    const result = {};
    const names = ['eligible-array', 'eligible-object', 'nomatch'];
    if (options.get('text') === '1') names.push('eligible-bad-coercion');
    for (const name of names)
      result[name] = {fetch:await fetchCase(name), xhr:await xhrCase(name)};
    await fetch('/result?run=' + run, {method:'POST', body:JSON.stringify(result)});
  } catch (error) {
    await fetch('/result?run=' + run, {method:'POST', body:JSON.stringify({error:String(error)})});
  }
})();</script>'''
            mime = "text/html; charset=utf-8"
        elif path.startswith("/filtered-json-response/"):
            name = path.rsplit("/", 1)[-1]
            values = [{"type": "story", "id": 1}, {"type": "ad", "id": 2},
                      {"type": ["ad"], "id": 3}, {"type": "ad", "id": 4}, {"type": "AD", "id": 5}]
            if case.get("response_text"):
                values = JSON_RESPONSE_UNCOERCIBLE if name == "eligible-bad-coercion" else JSON_RESPONSE_TEXT_ROWS
            timeline = {f"item{index}": value for index, value in enumerate(values)} if name == "eligible-object" else values
            data = {"result": {"timeline": timeline, "keep": "yes"}, "extra": "stay"}
            body, mime = json.dumps(data, separators=(",", ":")).encode("ascii"), "application/json; charset=utf-8"
        elif path == "/json-response/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
(async function() {
  const params = new URLSearchParams(location.search), run = params.get('run'), child = params.has('child');
  const names = child ? ['eligible-normal'] : ['eligible-normal', 'eligible-no-needle', 'nomatch',
    'eligible-nostore', 'eligible-oversize', 'eligible-redirect', 'ordered'];
  function url(name, api) { return '/json-response/' + name + '?run=' + run + '&api=' + api +
    (child ? '&child=1' : ''); }
  async function fetchCase(name) {
    const response = await fetch(url(name, 'fetch')), copy = response.clone();
    const metadata = {status:response.status, url:response.url, type:response.type,
      length:response.headers.get('content-length'), mime:response.headers.get('content-type')};
    const clone = await copy.text(), raw = await response.text();
    return {metadata, raw, clone, parsed:JSON.parse(raw)};
  }
  function xhrCase(name) { return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest(); xhr.open('GET', url(name, 'xhr'));
    xhr.onload = () => resolve({metadata:{status:xhr.status, url:xhr.responseURL,
      length:xhr.getResponseHeader('content-length'), mime:xhr.getResponseHeader('content-type')},
      raw:xhr.responseText, parsed:JSON.parse(xhr.responseText)});
    xhr.onerror = () => reject(new Error('XHR failed: ' + name)); xhr.send();
  }); }
  try {
    const result = {};
    for (const name of names) result[name] = {fetch:await fetchCase(name), xhr:await xhrCase(name)};
    if (child) { parent.postMessage({kind:'json-response-child', result}, '*'); return; }
    result.child = await new Promise(resolve => {
      const frame = document.createElement('iframe');
      window.addEventListener('message', function receive(event) {
        if (event.source !== frame.contentWindow || !event.data || event.data.kind !== 'json-response-child') return;
        window.removeEventListener('message', receive); resolve(event.data.result);
      });
      frame.src = '/json-response/page?run=' + run + '&child=1'; document.body.appendChild(frame);
    });
    await fetch('/json-response/report?run=' + run, {method:'POST', body:JSON.stringify(result)});
  } catch (error) {
    await fetch('/json-response/report?run=' + run, {method:'POST', body:JSON.stringify({error:String(error)})});
  }
})();</script>'''
            mime = "text/html; charset=utf-8"
        elif path.startswith("/json-response/"):
            name = path.rsplit("/", 1)[-1]
            if name == "eligible-redirect":
                target = "/json-response/eligible-target?" + urlsplit(self.path).query
                with self.server.lock:
                    self.record("GET", path, run, case, 302, 0)
                self.send_response(302)
                self.send_header("Location", target)
                self.send_header("Content-Length", "0")
                self.end_headers(); return
            data = {"ads": {"banner": "ad", "keep": "ok"}, "meta": {"enabled": True}}
            if name == "eligible-no-needle":
                data["meta"] = {}
            if name == "ordered":
                data = {"rows": ["one", "gone", "keep"], "ad": 1}
            if name == "eligible-oversize":
                data["padding"] = "x" * (16 * 1024)
            body = json.dumps(data, separators=(",", ":")).encode("ascii")
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            if name != "eligible-nostore":
                self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers(); self.wfile.write(body); return
        elif path == "/prevent-innerhtml/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
(function() {
  const revoke = new URLSearchParams(location.search).has('reload');
  const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML') ||
    Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'innerHTML');
  const setter = descriptor.set, getter = descriptor.get;
  const target = document.createElement('div'); target.textContent = 'seed';
  setter.call(target, '<b>brand-LOGO.svg</b>');
  const blocked = getter.call(target);
  const normal = document.createElement('div'); normal.innerHTML = '<b>ordinary</b>';
  let conversions = 0;
  const object = document.createElement('div');
  object.innerHTML = {toString() { conversions++; return '<b>brand-logo.svg</b>'; }};
  const foreign = document.implementation.createHTMLDocument().createElement('div');
  setter.call(foreign, '<b>brand-logo.svg</b>');
  let badSetter = false, badGetter = false;
  try { setter.call({}, 'plain'); } catch (error) { badSetter = error instanceof TypeError; }
  try { getter.call({}); } catch (error) { badGetter = error instanceof TypeError; }
  const before = {blocked, normal:normal.innerHTML, object:object.innerHTML, foreign:getter.call(foreign),
    conversions, badSetter, badGetter};
  function finish() {
    if (!revoke) { fetch('/result' + location.search, {method:'POST', body:JSON.stringify({before})}); return; }
    const after = document.createElement('div'); after.textContent = 'seed';
    setter.call(after, '<b>brand-logo.svg</b>');
    let badAfter = false;
    try { setter.call({}, 'plain'); } catch (error) { badAfter = error instanceof TypeError; }
    fetch('/result' + location.search, {method:'POST', body:JSON.stringify({before,
      after:{value:getter.call(after), badSetter:badAfter}})});
  }
  if (revoke) fetch('/prevent-innerhtml/hold' + location.search).then(finish); else finish();
})();</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/prevent-innerhtml/hold":
            with self.server.lock:
                self.record("GET", path, run, case, 200, 0)
            case["hold_arrived"].set()
            case["hold_release"].wait(45)
            self.send(200, b"", "text/plain"); return
        elif path == "/json-descendant-delete/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const source = {playGateQueue:["root"], outside:{advertise:["outside"], playGateQueue:"outside-queue"},
  bannerConfig:{advertise:{a:1,b:2}, nested:[{advertise:[3,4], playGateQueue:"array-row"},
    {advertise:17, load:true}, {advertise:{x:{advertise:[5]}}}]}};
const input = JSON.stringify(source), run = new URLSearchParams(location.search).get("run");
const result = {}, saved = JSON.parse;
(async () => {
  try {
    result.active = JSON.parse(input);
    result.reviver = JSON.parse(input, (_, value) => value);
    const large = JSON.stringify(Array.from({length:257}, () => ({playGateQueue:1})));
    result.limit = JSON.parse(large).filter(entry => Object.prototype.hasOwnProperty.call(entry, "playGateQueue")).length;
    const tooManyChildren = JSON.stringify({bannerConfig:{advertise:Array.from({length:257}, (_, index) => index)}});
    result.childLimit = JSON.parse(tooManyChildren).bannerConfig.advertise.length;
    const checkpoint = await fetch("/trusted-json-edit/hold?run=" + run);
    if (!checkpoint.ok) throw new Error("Reload checkpoint failed");
    result.after = JSON.parse(input);
    result.stale = saved(input);
  } catch (error) { result.error = String(error); }
  await fetch("/result?run=" + run, {method:"POST", body:JSON.stringify(result)});
})();</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/json-descendant-filter/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const input = JSON.stringify({props: {children: [
  {key: "admiral-script", irrelevance: "first"},
  {key: "keep", nested: {items: [{key: "again"}, {key: "survivor", secret: true}]}},
  [{key: "admiral-script"}, {key: "nested-keep"}, [{key: "admiral-script"}]],
  {key: true}
]}, other: {props: {children: {remove: {key: "admiral-script"}, keep: {key: "object-keep"}}}},
mix: {props: {children: [{key: "hole"}, {key: "admiral-script"}, {key: "final"}]}}});
const original = Object.getOwnPropertyDescriptor(Array, Symbol.species);
let speciesHits = 0, normal, reviverCalls = 0;
Object.defineProperty(Array, Symbol.species, { configurable: true, get() {
  ++speciesHits;
  throw new Error("page species must remain untouched");
}});
try { normal = JSON.parse(input); }
finally { Object.defineProperty(Array, Symbol.species, original); }
const revived = JSON.parse(input, (name, value) => { ++reviverCalls; return value; });
const retained = JSON.parse, originalJSON = JSON;
JSON.parse = function() { return null; };
const methodReplaced = retained(input).other.props.children.remove !== undefined;
JSON.parse = retained;
window.JSON = {parse: retained, stringify: originalJSON.stringify};
const ownerReplaced = retained(input).other.props.children.remove !== undefined;
window.JSON = originalJSON;
const ownerRestored = retained(input).other.props.children.remove === undefined;
const large = JSON.stringify({props: {children: Array.from({length: 270}, () => ({key: "admiral-script"}))}});
const budget = JSON.parse(large).props.children.length;
fetch('/trusted-json-edit/hold' + location.search).then(() =>
  fetch('/result' + location.search, {method: 'POST', body: JSON.stringify({
    normal, revived, speciesHits, budget, reviverCalls, methodReplaced, ownerReplaced, ownerRestored,
    restoredArray: Object.getPrototypeOf(normal.props.children) === Array.prototype,
    retainedAfterReload: retained(input)
  })}));
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/json-descendants/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const input = '{"flag":false,"nested":{"flag":{"prior":1},"list":[{"flag":[1,2]},{"other":1}]},"__proto__":{"flag":false}}';
const normal = JSON.parse(input);
const revived = JSON.parse(input, (key, value) => value);
const many = JSON.parse('{"rows":[' + Array(300).fill('{"flag":false}').join(",") + ']}');
fetch("/result" + location.search, {method:"POST", body:JSON.stringify({
  normal, revived, manyChanged:many.rows.filter(item => item.flag === true).length,
  prototypeClean:({}).flag === undefined
})});
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/trusted-json-edit/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const original = '{"config":{"flag":false,"number":2,"text":"old","foo-bar":false,"0":false,"$flag":false},' +
  '"ads":{"banner":"ad","keep":"ok"}}';
const retained = JSON.parse;
function sample(parse) {
  const value = parse(original);
  const missing = parse('{"config":{}}');
  let visits = 0;
  const revived = parse(original, function(key, value) { if (key === "flag") visits++; return value; });
  let invalid = false;
  try { parse("{"); } catch (error) { invalid = error.name === "SyntaxError"; }
  return {value, missing, revived, visits, invalid};
}
const result = {before:sample(JSON.parse)};
fetch("/trusted-json-edit/hold" + location.search).then(() => {
  result.after = sample(JSON.parse);
  result.retained = sample(retained);
  fetch("/result" + location.search, {method:"POST", body:JSON.stringify(result)});
});
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/trusted-json-edit/hold":
            with self.server.lock:
                self.record("GET", path, run, case, 200, 0)
            case["hold_arrived"].set()
            case["hold_release"].wait(45)
            self.send(200, b"", "text/plain"); return
        elif path == "/stack-insert/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const results = {}, run = new URLSearchParams(location.search).get("run");
function load(path) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.onload = resolve;
    script.onerror = () => reject(new Error("Fixture script did not load"));
    script.src = "/stack-insert/" + path + "?run=" + run;
    document.head.appendChild(script);
  });
}
(async function() {
  try {
    const native = Node.prototype.insertBefore;
    const captured = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "insertBefore");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    results.before = {own: Boolean(captured), svgNative: svg.insertBefore === native};
    await load("chunks/1234.js");
    await load("ordinary.js");
    await load("chunks/5678.js");
    const element = document.createElement("div"), override = function() {};
    element.insertBefore = override;
    const slot = Object.getOwnPropertyDescriptor(element, "insertBefore");
    results.assigned = Boolean(slot && slot.value === override && slot.writable && slot.enumerable && slot.configurable);
    await fetch("/stack-insert/hold?run=" + run);
    const current = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "insertBefore");
    results.after = {own: Boolean(current), native: HTMLElement.prototype.insertBefore === native,
      saved: captured && captured.get ? Reflect.apply(captured.get, HTMLElement.prototype, []) === native : null};
  } catch (error) { results.error = String(error); }
  fetch("/result?run=" + run, {method:"POST", body:JSON.stringify(results)});
})();</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/stack-insert/chunks/5678.js":
            body = b"(function x() { window.insertionFrame('crossFrame'); })();"
            mime = "application/javascript"
        elif path in ("/stack-insert/chunks/1234.js", "/stack-insert/ordinary.js"):
            key = "matching" if "/chunks/" in path else "ordinary"
            body = ('''(function() {
function Q(key) {
const div = document.createElement("div"), value = document.createTextNode("baseline");
try {
  const method = div.insertBefore;
  results[key] = {native: method === Node.prototype.insertBefore,
    inserted: Reflect.apply(method, div, [value, null]) === value && div.firstChild === value};
} catch (error) {
  results[key] = {name: error.name, scrubbed: error.fileName === "" && error.lineNumber === 0 &&
    !error.stack.includes("chrome://")};
}
}
if ("KEY" === "ordinary") window.insertionFrame = Q;
Q("KEY");
})();'''.replace("KEY", key)).encode("ascii")
            mime = "application/javascript"
        elif path == "/stack-insert/hold":
            case["hold_arrived"].set()
            case["hold_release"].wait(45)
            self.send(200, b"", "text/plain")
            return
        elif path == "/stack-decode/page.js":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const result = {}, run = new URLSearchParams(location.search).get("run");
function sample() {
  try { return window.decodeURI("%41"); }
  catch (error) { return error.name; }
}
function load(path) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.onload = resolve;
    script.onerror = () => reject(new Error("Fixture script did not load"));
    script.src = "/stack-decode/" + path + "?run=" + run;
    document.head.appendChild(script);
  });
}
(async function() {
  try {
    const slot = Object.getOwnPropertyDescriptor(window, "decodeURI");
    result.trapped = Boolean(slot && typeof slot.get === "function");
    result.stackExample = String(new Error().stack).slice(0, 500);
    result.inline = sample();
    await load("external.js");
    await load("control");
  } catch (error) { result.error = String(error); }
  fetch("/result?run=" + run, {method:"POST", body:JSON.stringify(result)});
})();</script>'''
            mime = "text/html; charset=utf-8"
        elif path in ("/stack-decode/external.js", "/stack-decode/control"):
            key = "file" if path.endswith(".js") else "route"
            body = f"result[{key!r}] = sample();".encode("ascii")
            if key == "file":
                body += b'''function runInline(target) {
  const inline = document.createElement("script");
  inline.textContent = "/* combined-inline-needle */ result." + target + " = sample();";
  document.head.appendChild(inline);
}
runInline("fromFileInline");
const originalError = window.Error;
window.Error = function ReplacementError() {};
try { runInline("afterErrorReplacement"); }
finally { window.Error = originalError; }'''
            mime = "application/javascript"
        elif path == "/stack-admiral/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const run = new URLSearchParams(location.search).get("run"), output = {};
function load(name) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.onload = resolve;
    script.onerror = () => reject(new Error("Fixture script did not load"));
    script.src = "/stack-admiral/" + name + "?run=" + run;
    document.head.appendChild(script);
  });
}
(async function() {
  try {
    const initiallyUndefined = window.admiral === undefined;
    await load("control");
    await load("admiral.js");
    const current = Object.getOwnPropertyDescriptor(window, "admiral");
    const retained = current.get;
    output.before = {initiallyUndefined, value: window.admiral, read: window.matchingAdmiralRead,
      write: window.matchingAdmiralWrite, errors: window.admiralErrors, getter: typeof retained};
    await fetch("/stack-admiral/hold?run=" + run);
    const after = Object.getOwnPropertyDescriptor(window, "admiral");
    output.after = {value: after.value, writable: after.writable, enumerable: after.enumerable,
      configurable: after.configurable, retained: retained ? Reflect.apply(retained, window, []) : null};
  } catch (error) { output.error = String(error); }
  await fetch("/result?run=" + run, {method:"POST", body:JSON.stringify(output)});
})();</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/stack-admiral/control":
            body = b'window.admiral = "ordinary";'
            mime = "application/javascript"
        elif path == "/stack-admiral/admiral.js":
            body = b'''window.admiralErrors = [];
function observe(operation) {
  try { return operation(); }
  catch (error) {
    window.admiralErrors.push({name:error.name, scrubbed:error.fileName === "" &&
      error.lineNumber === 0 && !error.stack.includes("chrome://")});
    return null;
  }
}
window.matchingAdmiralRead = observe(() => window.admiral);
window.matchingAdmiralWrite = observe(() => { window.admiral = "matching"; return true; });'''
            mime = "application/javascript"
        elif path == "/stack-admiral/hold":
            case["hold_arrived"].set()
            case["hold_release"].wait(45)
            self.send(200, b"", "text/plain")
            return
        elif path == "/native-static-stack/conflict":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
function dryqRootConflictNeedle() {
  try { return {type:typeof window.Promise, error:null}; }
  catch (error) { return {type:null, error:error.name}; }
}
function dryqNestedConflictNeedle() {
  try { return {type:typeof window.Promise.all, error:null}; }
  catch (error) { return {type:null, error:error.name}; }
}
fetch("/result" + location.search, {method:"POST",
  body:JSON.stringify({root:dryqRootConflictNeedle(), nested:dryqNestedConflictNeedle()})});
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/native-static-stack/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const originalFloor = Math.floor, originalAll = Promise.all;
const getterFloor = Object.getOwnPropertyDescriptor(Math, "floor").get;
const getterAll = Object.getOwnPropertyDescriptor(Promise, "all").get;
const setterFloor = Object.getOwnPropertyDescriptor(Math, "floor").set;
const alternate = {};
Object.defineProperty(alternate, "floor", {value:"before", writable:true, configurable:false, enumerable:false});
const denied = {};
Object.defineProperty(denied, "floor", {value:"fixed", writable:false, configurable:false, enumerable:false});
let proxyCalls = 0;
const proxy = new Proxy({}, {getOwnPropertyDescriptor() { proxyCalls++; return undefined; },
  defineProperty() { proxyCalls++; return true; }});
if (setterFloor) {
  setterFloor.call(alternate, "after");
  setterFloor.call(denied, "changed");
  setterFloor.call(proxy, "changed");
}
const alternativeDescriptor = Object.getOwnPropertyDescriptor(alternate, "floor");
const setterChecks = {value:alternativeDescriptor.value, writable:alternativeDescriptor.writable,
  enumerable:alternativeDescriptor.enumerable, configurable:alternativeDescriptor.configurable,
  denied:denied.floor, proxyCalls};
function attempt(callback) {
  try { return {value:callback(), error:null}; }
  catch (error) { return {value:null, error:error.name}; }
}
function dryqStaticFloorNeedle() { return attempt(() => Math.floor); }
function dryqStaticFloorWriteNeedle() { return attempt(() => { Math.floor = originalFloor; return true; }); }
function dryqStaticPromiseNeedle() { return attempt(() => Promise.all); }
function ordinary() {
  let invalid = false;
  try { originalFloor(Symbol("invalid")); } catch (error) { invalid = error.name === "TypeError"; }
  return {floor:Math.floor(2.8), floorIdentity:Math.floor === originalFloor,
          allIdentity:Promise.all === originalAll, invalid};
}
const result = {floorRead:dryqStaticFloorNeedle().error, floorWrite:dryqStaticFloorWriteNeedle().error,
                promiseRead:dryqStaticPromiseNeedle().error, ordinary:ordinary(), setterChecks};
fetch("/native-static-stack/hold" + location.search).then(() => {
  result.after = {floor:dryqStaticFloorNeedle().error, promise:dryqStaticPromiseNeedle().error,
                  getterFloor:getterFloor ? attempt(() => getterFloor.call(Math)).error : null,
                  getterAll:getterAll ? attempt(() => getterAll.call(Promise)).error : null,
                  ordinary:ordinary()};
  fetch("/result" + location.search, {method:"POST", body:JSON.stringify(result)});
});
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/native-static-stack/hold":
            with self.server.lock:
                self.record("GET", path, run, case, 200, 0)
            case["hold_arrived"].set()
            case["hold_release"].wait(45)
            self.send(200, b"", "text/plain"); return
        elif path == "/trusted-set-attr/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><body><script class="slot"></script><script>
(function() {
  const revoke = new URLSearchParams(location.search).get('revoke') === '1';
  const read = node => ({trusted:node.getAttribute('data-loaded'), ordinary:node.getAttribute('data-normal'),
    unsafe:node.hasAttribute('onerror') || node.hasAttribute('src') || node.hasAttribute('style'),
    copy:node.getAttribute('data-copy')});
  function insert() { const node = document.createElement('script'); node.className = 'slot';
    document.body.appendChild(node); return node; }
  window.addEventListener('load', () => setTimeout(() => {
    const initial = document.querySelector('script.slot'), late = insert();
    setTimeout(() => {
      const before = {body:document.body.getAttribute('data-allok'), initial:read(initial), late:read(late)};
      function finish() {
        if (!revoke) {
          fetch('/result' + location.search, {method:'POST', body:JSON.stringify({before})}); return;
        }
        late.setAttribute('data-loaded', 'changed');
        const afterNode = insert();
        setTimeout(() => fetch('/result' + location.search, {method:'POST', body:JSON.stringify({before,
          after:{body:document.body.getAttribute('data-allok'), late:read(late), newNode:read(afterNode)}})}), 500);
      }
      if (revoke) fetch('/trusted-set-attr/hold' + location.search).then(finish); else finish();
    }, 500);
  }, 500), {once:true});
})();</script></body>'''
            mime = "text/html; charset=utf-8"
        elif path == "/trusted-set-attr/adoption":
            body = b'''<!doctype html><link rel="icon" href="data:,"><body><script>
window.addEventListener('load', () => {
  const probe = document.createElement('div'); document.body.appendChild(probe);
  let supported = false;
  probe.addEventListener('DOMAttrModified', () => { supported = true; }, {once:true});
  probe.setAttribute('data-probe', '1');
  const other = document.implementation.createHTMLDocument();
  const first = document.createElement('script'), second = document.createElement('script');
  first.className = second.className = 'slot';
  let adopted = false;
  first.addEventListener('DOMAttrModified', event => {
    if (event.attrName !== 'data-loaded' || adopted) return;
    other.adoptNode(second); adopted = true;
  });
  const fragment = document.createDocumentFragment(); fragment.append(first, second);
  document.body.appendChild(fragment);
  setTimeout(() => fetch('/result' + location.search, {method:'POST', body:JSON.stringify({supported,
    adopted, first:first.getAttribute('data-loaded'), second:second.getAttribute('data-loaded'),
    ownerChanged:second.ownerDocument === other})}), 500);
}, {once:true});
</script></body>'''
            mime = "text/html; charset=utf-8"
        elif path == "/trusted-set-attr/hold":
            with self.server.lock:
                self.record("GET", path, run, case, 200, 0)
            case["hold_arrived"].set()
            case["hold_release"].wait(45)
            self.send(200, b"", "text/plain"); return
        elif path == "/trusted-selectors/page":
            body = b'''<!doctype html><link rel="icon" href="data:,">
<main id="replacement" class="rewritten" data-role="new"></main>
<div id="AbCdEf" data-role="original"></div><div id="AbCdEfGh" data-role="prototype"></div>
<div class="legacy" data-role="class-original"></div>
<div id="ads-original" data-role="query-original"></div>
<div id="chain-origin" data-role="chain-original"></div><div id="chain-middle" data-role="intermediate"></div>
<script>
const role = value => value && value.dataset.role;
const detached = document.implementation.createHTMLDocument();
detached.body.innerHTML = '<div id="AbCdEfGh" data-role="detached"></div>';
let syntaxError = false, receiverError = false;
try { document.querySelector("["); } catch (error) { syntaxError = error.name === "SyntaxError"; }
try { document.querySelector.call({}, "#ads-original"); } catch (error) { receiverError = error.name === "TypeError"; }
const result = {
  query: role(document.querySelector("#ads-original")),
  chain: role(document.querySelector("#chain-origin")),
  id: role(document.getElementById("AbCdEf")),
  prototype: role(Document.prototype.getElementById.call(document, "AbCdEfGh")),
  classes: role(document.getElementsByClassName("legacy")[0]),
  otherReceiver: role(Document.prototype.getElementById.call(detached, "AbCdEfGh")),
  nonString: role(document.querySelector({toString() { return "#ads-original"; }})),
  ordinary: role(document.querySelector("main")), syntaxError, receiverError,
  own: ["querySelector", "getElementById", "getElementsByClassName"]
    .map(name => Object.prototype.hasOwnProperty.call(document, name))
};
function report() {
  fetch('/result' + location.search, {method:'POST', body:JSON.stringify(result)});
}
if (new URLSearchParams(location.search).has("revoke")) {
  const retained = document.querySelector;
  fetch("/trusted-selectors/hold" + location.search).then(() => {
    result.after = role(document.querySelector("#ads-original"));
    result.retained = role(retained.call(document, "#ads-original"));
    result.ownedAfter = Object.prototype.hasOwnProperty.call(document, "querySelector");
    report();
  });
} else {
  report();
}
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/trusted-selectors/hold":
            with self.server.lock:
                self.record("GET", path, run, case, 200, 0)
            case["hold_arrived"].set()
            case["hold_release"].wait(45)
            self.send(200, b"", "text/plain"); return
        elif path == "/text-targets/page":
            body = b'''<!doctype html><link rel="icon" href="data:,">
<p id="remove">REMOVE354</p><p id="keep">KEEP354</p><p id="changed">initial</p>
<noscript id="fallback">FALLBACK354</noscript><noscript id="other">KEEP354</noscript>
<script>
window.inline354 = "REMOVE354";
document.getElementById("changed").firstChild.data = "REMOVE354";
</script>
<script src="/text-targets/wait.js"></script>
<script>
window.addEventListener("load", () => {
  const values = {};
  for (const id of ["remove", "keep", "changed", "fallback", "other"]) {
    values[id] = document.getElementById(id).textContent;
  }
  values.inline = window.inline354;
  document.getElementById("changed").textContent = "REMOVE354";
  setTimeout(() => {
    values.afterLoad = document.getElementById("changed").textContent;
    fetch("/result" + location.search, {method: "POST", body: JSON.stringify(values)});
  }, 50);
});
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/text-targets/wait.js":
            time.sleep(0.1)
            body, mime = b"", "application/javascript"
        elif path == "/abp-properties/page":
            body = b'''<!doctype html><link rel="icon" href="data:,">
<style>
.pair { width:315px; height:300px; }
.split { width:315px; }
.split { height:300px; }
.wild { background-image:url("data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"); }
.except { position:absolute; margin-left:123px; }
</style>
<link rel="stylesheet" href="/abp-properties/style.css?run=RUNID">
<div id="pair" class="pair"></div><div id="split" class="split"></div>
<div id="inline" style="width:315px;height:300px"></div>
<div id="wild" class="wild"></div><div id="external" class="external"></div>
<div id="except" class="except"></div><div id="control"></div>
<script>
setTimeout(() => {
  const values = {};
  for (const id of ["pair", "split", "inline", "wild", "external", "except", "control"])
    values[id] = getComputedStyle(document.getElementById(id)).display === "none";
  fetch("/result" + location.search, {method:"POST", body:JSON.stringify(values)});
}, 1200);
</script>'''.replace(b"RUNID", run.encode("ascii"))
            mime = "text/html; charset=utf-8"
        elif path == "/abp-properties/delayed":
            body = b'''<!doctype html><link rel="icon" href="data:,">
<div id="target" class="delayed"></div><div id="classic" class="classic"></div>
<script>
const q = location.search;
const hidden = id => getComputedStyle(document.getElementById(id)).display === "none";
setTimeout(() => {
  const before = hidden("target");
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "/abp-properties/delayed.css" + q;
  link.onload = () => setTimeout(() => {
    fetch("/result" + q, {method:"POST", body:JSON.stringify({before, after:hidden("target"), classic:hidden("classic")})});
  }, 700);
  document.head.appendChild(link);
}, 400);
let seen = 0;
setInterval(() => fetch("/cosmetic-command" + q).then(r => r.status === 200 ? r.json() : null).then(c => {
  if (!c || c.index <= seen) return;
  seen = c.index;
  setTimeout(() => fetch("/cosmetic-observation" + q, {method:"POST",
    body:JSON.stringify({index:seen, page:{target:hidden("target"), classic:hidden("classic")}})}), 500);
}), 100);
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/abp-properties/delayed.css":
            time.sleep(0.3)
            body, mime = b".delayed { padding-left: 37px; }", "text/css"
        elif path == "/abp-properties/overflow":
            css = "".join(f".unused{i} {{ color: red; }}" for i in range(2050))
            body = (f'<!doctype html><link rel="icon" href="data:,"><style>{css}'
                    '.overflow { padding-left: 37px; }</style>'
                    '<div id="target" class="overflow"></div><div id="classic" class="classic"></div>'
                    '<script>setTimeout(() => fetch("/result" + location.search, {method:"POST",'
                    'body:JSON.stringify({target:getComputedStyle(document.getElementById("target")).display === "none",'
                    'classic:getComputedStyle(document.getElementById("classic")).display === "none"})}), 1200);'
                    '</script>').encode("ascii")
            mime = "text/html; charset=utf-8"
        elif path == "/abp-properties/style.css":
            body, mime = b".external { padding-left: 37px; }", "text/css"
        elif path == "/dddata-filter/page":
            body = b'''<!doctype html><link rel="icon" href="data:,">
<script>
function popup(url) {
  try {
    const child = window.open(url, "_blank");
    if (child) setTimeout(() => { try { child.close(); } catch (_) {} }, 300);
    return { opened: Boolean(child), error: null };
  } catch (error) { return { opened: false, error: error.name }; }
}
const data = popup("data:text/plain,dromyuq");
const custom = popup("dddata:text/plain,dromyuq");
const schemeless = new URL("167.206.10.148/ad.js", location.href).pathname;
setTimeout(() => fetch("/result" + location.search, {
  method: "POST", body: JSON.stringify({data, custom, schemeless})
}), 1000);
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/xhr-abort/warm":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
setInterval(function() { fetch('/next' + location.search).then(function(r) {
  if (r.status === 200) r.text().then(function(url) { location.replace(url); });
}); }, 100);</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/xhr-abort/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
(async function() {
  const run = new URLSearchParams(location.search).get('run');
  const active = new URLSearchParams(location.search).get('active') === '1';
  const url = path => '/xhr-abort/' + path + '?run=' + run;
  const xhr = new XMLHttpRequest(), events = [];
  let phase = 'matching', retry = 'not-attempted';
  ['load', 'error', 'abort', 'loadend'].forEach(type =>
    xhr.addEventListener(type, () => events.push(phase + ':' + type)));
  try {
    xhr.open('GET', url('matching'), true);
    if (active) {
      xhr.send(); xhr.abort();
      var abortedState = xhr.readyState;
      await new Promise(resolve => setTimeout(resolve, 300));
      var beforeRetry = events.slice();
      phase = 'retry';
      try { xhr.send(); retry = 'returned'; } catch (e) { retry = e.name; }
      await new Promise(resolve => setTimeout(resolve, 300));
    } else {
      await new Promise((resolve, reject) => {
        xhr.onload = resolve; xhr.onerror = reject; xhr.send();
        setTimeout(() => reject(new Error('matching timeout')), 5000);
      });
      var abortedState = null, beforeRetry = null;
    }
    phase = 'control';
    const response = await new Promise((resolve, reject) => {
      xhr.open('GET', url('control'), true);
      xhr.onload = () => resolve({status: xhr.status, text: xhr.responseText});
      xhr.onerror = reject; xhr.send();
      setTimeout(() => reject(new Error('control timeout')), 5000);
    });
    await new Promise(resolve => setTimeout(resolve, 300));
    await fetch('/result?run=' + run, {
      method: 'POST', body: JSON.stringify({abortedState, beforeRetry, retry, events, response})
    });
  } catch (error) {
    await fetch('/result?run=' + run, {method: 'POST', body: JSON.stringify({error: String(error), events, retry})});
  }
})();</script>'''
            mime = "text/html; charset=utf-8"
        elif path in ("/xhr-abort/matching", "/xhr-abort/control"):
            body, mime = b"xhr abort control response", "text/plain; charset=utf-8"
        elif path in ("/scriptlet-xhr/ad", "/scriptlet-xhr/control"):
            body, mime = b"xhr server response", "text/plain; charset=utf-8"
        elif path == "/scriptlet-json/page":
            body = b'''<!doctype html><link rel="icon" href="data:,">
<script>
const run = new URLSearchParams(location.search).get("run");
const base = {ads: {banner: "ad", keep: "content"}, impression: 4, meta: {enabled: false, flags: null}};
const matching = JSON.parse(JSON.stringify(base));
const missingNeedle = JSON.parse('{"impression":4,"ads":{"banner":"ad","keep":"content"},"meta":{"enabled":false}}');
let proxyReads = 0;
const revived = JSON.parse(JSON.stringify(base), (key, value) => key === "" ? new Proxy(value, {
  get(target, property) { proxyReads++; return target[property]; },
}) : value);
let nativeSyntaxError = false;
try { JSON.parse("{"); } catch (error) { nativeSyntaxError = error instanceof SyntaxError; }
const proto = JSON.parse('{"__proto__":{"dryqDoesNotPollute":true}}');
fetch("/result?run=" + run, {method: "POST", body: JSON.stringify({
  matching, missingNeedle, proxyReads, nativeSyntaxError,
  revived: Object.getOwnPropertyDescriptor(revived, "impression").value,
  primitive: JSON.parse("43"),
  prototypeClean: !("dryqDoesNotPollute" in Object.prototype),
  ownPrototypeField: Object.prototype.hasOwnProperty.call(proto, "__proto__"),
})});
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/trusted-storage-time/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const values = {now:localStorage.getItem('ts-now'), iso:sessionStorage.getItem('ts-iso'),
  date:localStorage.getItem('ts-date'), embedded:sessionStorage.getItem('ts-embedded'),
  literal:localStorage.getItem('ts-literal'), alias:sessionStorage.getItem('ts-alias'),
  malformed:localStorage.getItem('ts-malformed'), unquoted:localStorage.getItem('ts-unquoted'),
  trailing:localStorage.getItem('ts-trailing')};
fetch('/result' + location.search, {method:'POST', body:JSON.stringify({values, observed:Date.now(),
  isoParsed:values.iso === null ? null : Date.parse(values.iso),
  dateParsed:values.date === null ? null : Date.parse(values.date)})});
</script>'''
            mime = "text/html; charset=utf-8"
        elif path in ("/scriptlet-storage/seed", "/scriptlet-storage/check"):
            seed = path.endswith("/seed")
            action = (
                '''localStorage.setItem("dryq-value", "before");
sessionStorage.setItem("dryq-value", "session-before");
localStorage.setItem("dryq-old", "remove-me");
localStorage.setItem("dryq-old-other", "keep");
sessionStorage.setItem("dryq-unlisted", "unchanged");
localStorage.setItem("dryq-trusted", "original");
sessionStorage.setItem("dryq-trusted", "session-original");
location.replace("/scriptlet-storage/check" + location.search);''' if seed else
                '''const image = new Image();
const finish = imageLoaded => report({
  local: localStorage.getItem("dryq-value"),
  session: sessionStorage.getItem("dryq-value"),
  removed: localStorage.getItem("dryq-old"),
  neighbor: localStorage.getItem("dryq-old-other"),
  unlisted: sessionStorage.getItem("dryq-unlisted"),
  trustedLocal: localStorage.getItem("dryq-trusted"),
  trustedSession: sessionStorage.getItem("dryq-trusted"),
  imageLoaded,
});
image.onload = () => finish(true);
image.onerror = () => finish(false);
image.src = "/scriptlet-storage/control.png?run=" + run;''')
            body = ('''<!doctype html><link rel="icon" href="data:,"><script>
const run = new URLSearchParams(location.search).get("run");
const report = data => fetch("/result?run=" + run, {method: "POST", body: JSON.stringify(data)}).then(() => {
  if (!new URLSearchParams(location.search).has("transition")) return;
  setInterval(() => fetch("/next?run=" + run).then(response => {
    if (response.status === 200) return response.text().then(url => location.replace(url));
  }), 300);
});
try { ACTION } catch (error) { report({error: String(error)}); }
</script>''').replace("ACTION", action).encode("ascii")
            mime = "text/html; charset=utf-8"
        elif path == "/fetch-mode-finite/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
(async function() {
  const run = new URLSearchParams(location.search).get("run");
  const url = name => "/fetch-mode-finite/" + name + "?run=" + run;
  const retained = fetch;
  async function observe(name, options, call = fetch) {
    try {
      const response = options === undefined ? await call(url(name)) : await call(url(name), options);
      return {status:response.status, body:await response.text(), error:null};
    } catch (error) { return {status:null, body:null, error:error.name}; }
  }
  let reads = 0;
  const getter = {get mode() { reads++; return "no-cors"; }};
  const inherited = Object.create({mode:"no-cors"});
  const result = {};
  result.mode = await observe("mode", {mode:"no-cors"});
  result.default = await observe("default");
  result.cors = await observe("cors", {mode:"cors"});
  result.regexA = await observe("regexXa");
  result.regexB = await observe("regexYb");
  result.regexNear = await observe("regexXYa");
  result.regexCase = await observe("REGEXXa");
  result.getter = await observe("getter", getter);
  result.inherited = await observe("inherited", inherited);
  result.request = await observe("request", undefined, input => fetch(new Request(input, {mode:"no-cors"})));
  result.invalid = await observe("invalid", {mode:"not-a-mode"});
  result.reads = reads;
  await fetch("/fetch-mode-finite/hold?run=" + run);
  result.after = await observe("after", {mode:"no-cors"});
  result.retained = await observe("retained", {mode:"no-cors"}, retained);
  await fetch("/result?run=" + run, {method:"POST", body:JSON.stringify(result)});
})();
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/fetch-mode-finite/hold":
            with self.server.lock:
                self.record("GET", path, run, case, 200, 0)
            case["hold_arrived"].set()
            case["hold_release"].wait(45)
            self.send(200, b"", "text/plain"); return
        elif path.startswith("/fetch-mode-finite/"):
            body, mime = b"real response", "text/plain; charset=utf-8"
        elif path == "/scriptlet-fetch/page":
            body = b'''<!doctype html><link rel="icon" href="data:,">
<script>
(async function() {
  const run = new URLSearchParams(location.search).get("run");
  const url = path => path + "?run=" + run;
  async function observe(input, options) {
    const pending = options === undefined ? fetch(input) : fetch(input, options);
    const isPromise = pending instanceof Promise;
    const response = await pending;
    return {promise: isPromise, response: response instanceof Response, status: response.status,
      statusText: response.statusText, url: response.url,
      length: response.headers.get("content-length"), body: await response.text()};
  }
  try {
    const raw = url("/scriptlet-fetch/ad");
    const ad = await observe(raw);
    const head = await observe(url("/scriptlet-fetch/head"), {method:"head"});
    const control = await observe(url("/scriptlet-fetch/control"));
    const compoundImplicit = await observe(url("/scriptlet-fetch/compound-implicit"));
    const compoundExplicit = await observe(url("/scriptlet-fetch/compound-explicit"), {method:"GET"});
    const request = await observe(new Request(url("/scriptlet-fetch/ad-request")));
    let reads = 0;
    const options = {get method() { reads++; return "GET"; }};
    const complex = await observe(url("/scriptlet-fetch/ad-options"), options);
    let controlReads = 0;
    const controlOptions = {get method() { controlReads++; return "GET"; }};
    const complexControl = await observe(url("/scriptlet-fetch/options-control"), controlOptions);
    await fetch(url("/result"), {method:"POST", body:JSON.stringify({raw, ad, head, control, request, complex,
      complexControl, reads, controlReads, compoundImplicit, compoundExplicit})});
  } catch (error) {
    await fetch(url("/result"), {method:"POST", body:JSON.stringify({error:String(error)})});
  }
})();
</script>'''
            mime = "text/html; charset=utf-8"
        elif path.startswith("/scriptlet-fetch/"):
            body, mime = b"real response", "text/plain; charset=utf-8"
        elif path == "/xpath-inequality-test":
            fixture = case["xpath_inequality_fixture"]
            setup = ('var img = document.createElement("img"); img.alt = "Promoted";'
                     'img.setAttributeNS("urn:dromyuq-fixture", "src", "/xpath-inequality/a");'
                     'document.getElementById("subject").appendChild(img);') if fixture["namespaced"] else ""
            subject_imgs = "".join(f'<img alt="Promoted" src="{value}">' for value in fixture["subject"])
            reference_imgs = "".join(f'<img alt="Promoted" src="{value}">' for value in fixture["reference"])
            expression = ('self::*[.//img[@alt="Promoted"]/@src != '
                          '//div[starts-with(@data-test,"homepage-section-")]/section[@data-container]'
                          '[substring(normalize-space(.),1,1) != ""]'
                          '[contains("0123456789", substring(normalize-space(.),1,1))]'
                          '//img[@alt="Promoted"]/@src]')
            body = (f'<!doctype html><link rel="icon" href="data:,">'
                    f'<div data-test="homepage-section-subject"><section id="subject" data-container>'
                    f'alpha{subject_imgs}</section></div>'
                    f'<div data-test="homepage-section-reference"><section data-container>'
                    f'{fixture["reference_text"]}{reference_imgs}</section></div>'
                    f'<script>{setup}'
                    'setTimeout(function() {'
                    'const subject = document.getElementById("subject");'
                    f'const oracle = document.evaluate({json.dumps(expression)}, subject, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue !== null;'
                    'const style = getComputedStyle(subject);'
                    f'fetch("/result?run={run}", {{method:"POST", body:JSON.stringify({{'
                    'oracle, hidden: style.display === "none" || style.visibility === "hidden"'
                    '})}); }, 1500);</script>').encode("utf-8")
            mime = "text/html; charset=utf-8"
        elif path.startswith("/xpath-inequality/"):
            body, mime = pixel(), "image/png"
        elif path == "/large-media/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const run = new URLSearchParams(location.search).get("run");
const url = name => "/large-media/" + name + "?run=" + run;
const image = name => new Promise(resolve => {
  const img = new Image();
  img.onload = () => resolve(true);
  img.onerror = () => resolve(false);
  img.src = url(name);
});
const audio = new Promise(resolve => {
  const player = document.createElement("audio");
  player.onloadedmetadata = () => resolve(true);
  player.onerror = () => resolve(false);
  player.preload = "metadata";
  player.src = url("large.wav");
  document.documentElement.appendChild(player);
});
Promise.all([image("small.png"), image("exact.png"), image("unknown.png"), audio,
             fetch(url("exact.png") + "&control=1").then(response => response.arrayBuffer()).then(body => body.byteLength)
               .catch(() => 0)])
  .then(values => fetch("/result?run=" + run, {method: "POST", body: JSON.stringify(values)}));
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/large-media/large.wav":
            body, mime = audio_wave(30 * 1024), "audio/wav"
        elif path in ("/large-media/small.png", "/large-media/exact.png", "/large-media/unknown.png"):
            body, mime = pixel(), "image/png"
            if path == "/large-media/unknown.png":
                self.send_response(200)
                self.send_header("Content-Type", mime)
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(body)
                return
            size = 50 * 1024 if path.endswith("/exact.png") else 50 * 1024 - 1
            body = body + bytes(size - len(body))
        elif path in ("/no-scripting/top", "/no-scripting/frame"):
            role = path.rsplit("/", 1)[-1]
            asset = f"/no-scripting/asset?run={run}&amp;role={role}&amp;kind="
            marker = f"/no-scripting/asset?run={run}&role={role}&kind="
            port = self.server.server_port
            frame = f'<iframe src="http://scripting-frame.test:{port}/no-scripting/frame?run={run}"></iframe>' \
                if role == "top" else ""
            data_script = quote(f'fetch("{marker}data");', safe="")
            body = ('<!DOCTYPE html><link rel="icon" href="data:,">'
                    f'<script>fetch("{marker}inline");</script>'
                    f'<script src="data:application/javascript,{data_script}"></script>'
                    f'<script src="{asset}same-script"></script>'
                    f'<script src="http://127.0.0.1:{port}{asset}cross-script"></script>'
                    f'<img src="{asset}image">{frame}').encode("ascii")
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Security-Policy", "img-src 'none'")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        elif path == "/no-scripting/asset":
            kind = parse_qs(urlsplit(self.path).query)["kind"][0]
            if kind.endswith("-script"):
                body, mime = b"void 0;", "application/javascript"
            elif kind == "image":
                body, mime = pixel(), "image/png"
            else:
                body, mime = b"script executed", "text/plain"
        elif path in ("/csp-product/top", "/csp-product/frame", "/csp-product/control"):
            kind = path.rsplit("/", 1)[-1]
            asset = f"/csp-product/asset?run={run}&amp;kind={kind}&amp;type="
            frame = f'<iframe src="/csp-product/frame?run={run}"></iframe>' if kind == "top" else ""
            body = (f'<!DOCTYPE html><link rel="icon" href="data:,">'
                    f'<link rel="stylesheet" href="{asset}style"><script src="{asset}script"></script>'
                    f'<img src="{asset}image">{frame}').encode("ascii")
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Security-Policy", "img-src 'none'")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        elif path == "/csp-product/asset":
            kind = parse_qs(urlsplit(self.path).query)["type"][0]
            body, mime = {
                "script": (b"window.cspScriptLoaded = true;", "application/javascript"),
                "style": (b"body { color: green; }", "text/css"),
                "image": (pixel(), "image/png"),
            }[kind]
        elif path == "/native-script-noop/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
(function() {
  function inspect(event) {
    const node = document.createElement('script');
    const initial = node['on' + event];
    const callable = typeof initial === 'function';
    const returnsUndefined = callable && initial.call(node, new Event(event)) === undefined;
    let assigned = false, listener = false;
    node['on' + event] = () => { assigned = true; };
    node.addEventListener(event, () => { listener = true; });
    node.dispatchEvent(new Event(event));
    let inlineCalled = false;
    window.dryqNoopInline = () => { inlineCalled = true; };
    const inline = document.createElement('script');
    inline.setAttribute('on' + event, 'dryqNoopInline()');
    inline.dispatchEvent(new Event(event));
    const div = document.createElement('div'); let divCalled = false;
    div['on' + event] = () => { divCalled = true; }; div.dispatchEvent(new Event(event));
    const nativeNode = document.createElement('script'); let baseCalled = false;
    const base = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'on' + event);
    if (base && base.set) base.set.call(nativeNode, () => { baseCalled = true; });
    nativeNode.dispatchEvent(new Event(event));
    return {callable, returnsUndefined, assigned, listener, inlineCalled, divCalled, baseCalled};
  }
  fetch('/result' + location.search, {method:'POST', body:JSON.stringify({
    load:inspect('load'), error:inspect('error'), clean:!Object.prototype.hasOwnProperty('onerror') &&
      !Object.prototype.hasOwnProperty('onload')})});
})();</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/native-script-noop/reload":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const node = document.createElement('script');
const descriptor = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, 'onload');
const retained = descriptor && descriptor.get;
const retainedSetter = descriptor && descriptor.set;
const initial = retained && retained.call(node);
const before = {callable:typeof initial === 'function', returnsUndefined:initial && initial.call(node) === undefined};
fetch('/native-script-noop/hold' + location.search).then(() => {
  const nativeHandler = () => {}, retainedHandler = () => {};
  node.onload = nativeHandler;
  const nativeValue = retained.call(node) === nativeHandler;
  retainedSetter.call(node, retainedHandler);
  let fakeGetTypeError = false, fakeSetTypeError = false;
  try { retained.call({}); } catch (error) { fakeGetTypeError = error instanceof TypeError; }
  try { retainedSetter.call({}, retainedHandler); } catch (error) { fakeSetTypeError = error instanceof TypeError; }
  const after = {nativeValue, retainedWrite:node.onload === retainedHandler, fakeGetTypeError, fakeSetTypeError};
  fetch('/result' + location.search, {method:'POST', body:JSON.stringify({before, after})});
});
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/native-script-noop/hold":
            with self.server.lock:
                self.record("GET", path, run, case, 200, 0)
            case["hold_arrived"].set()
            case["hold_release"].wait(45)
            self.send(200, b"", "text/plain"); return
        elif path == "/constant-handlers/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
(function() {
  const query = new URLSearchParams(location.search), run = query.get('run');
  const results = {};
  function observe(tag) {
    const node = document.createElement(tag); let called = false, listener = false;
    node.onerror = () => { called = true; };
    node.addEventListener('error', () => { listener = true; });
    const shadow = node.onerror === undefined;
    node.dispatchEvent(new Event('error'));
    return {shadow, called, listener};
  }
  results.script = observe('script'); results.image = observe('img');
  const div = document.createElement('div'), load = document.createElement('script');
  let divCalled = false, loadCalled = false, inlineCalled = false, nativeCalled = false;
  div.onerror = () => { divCalled = true; }; load.onload = () => { loadCalled = true; };
  div.dispatchEvent(new Event('error')); load.dispatchEvent(new Event('load'));
  window.dryqHandlerInline = () => { inlineCalled = true; };
  const inline = document.createElement('img'); inline.setAttribute('onerror', 'dryqHandlerInline()');
  inline.dispatchEvent(new Event('error'));
  const nativeNode = document.createElement('script');
  const nativeSetter = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'onerror');
  if (nativeSetter && nativeSetter.set) nativeSetter.set.call(nativeNode, () => { nativeCalled = true; });
  nativeNode.dispatchEvent(new Event('error'));
  results.controls = {divCalled, loadCalled, inlineCalled, nativeCalled,
    objectClean: !Object.prototype.hasOwnProperty('onerror')};
  if (query.get('child') === '1') {
    parent.postMessage({kind: 'constant-handler-child', result: results}, '*');
    return;
  }
  window.addEventListener('message', function(event) {
    if (event.source !== frame.contentWindow || !event.data || event.data.kind !== 'constant-handler-child') return;
    results.child = event.data.result;
    fetch('/result?run=' + run, {method: 'POST', body: JSON.stringify(results)});
  });
  const frame = document.createElement('iframe');
  frame.src = 'http://other.test:' + location.port + '/constant-handlers/page?run=' + run + '&child=1';
  document.documentElement.appendChild(frame);
})();</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/scriptlet-wide/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const result = {late: window.__dryqWideLate319 === true,
  exception: window.__dryqWideExcept319 === true,
  overflow: window.__dryqWideOverflow319 === true,
  small: window.__dryqWideSmall319 === true};
try { window.__dryqWideGuard319 = 'page'; result.guardWrite = window.__dryqWideGuard319 === 'page'; }
catch (error) { result.guardWrite = false; }
fetch('/result' + location.search, {method:'POST', body:JSON.stringify(result)});
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/scriptlet-popup-class":
            body = b"""<!doctype html><meta charset="UTF-8">
<link rel="icon" href="data:,"><script>
const run = new URLSearchParams(location.search).get("run");
let coercions = 0;
function opened(...args) {
  const handle = window.open(...args);
  if (handle) handle.close();
  return Boolean(handle);
}
const result = {
  matching: opened("about:blank#a7z"),
  uppercase: opened("about:blank#A7z"),
  empty: opened("about:blank#"),
  whitespace: opened("about:blank#a7z "),
  named: opened("about:blank#a7z", "second-argument"),
  object: opened({toString() { ++coercions; return "about:blank#A7z"; }}),
  coercions,
};
fetch("/result?run=" + run, {method:"POST", body:JSON.stringify(result)});
</script>"""
            mime = "text/html; charset=utf-8"
        elif path == "/scriptlet-constant-test":
            body = (f'<!doctype html><link rel="icon" href="data:,">'
                    f'<script src="/scriptlet-constant/app.js?run={run}"></script>').encode("ascii")
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Security-Policy", "script-src 'self'")
            self.end_headers()
            self.wfile.write(body)
            return
        elif path == "/scriptlet-constant/app.js":
            body = ('''(async function() {
  "use strict";
  const run = new URLSearchParams(location.search).get("run");
  const present = Object.prototype.hasOwnProperty.call(window, "__dryqConstant");
  const first = window.__dryqConstant === true;
  const empty = window.__dryqEmpty === "";
  window.__dryqOmittedConstant = {inside: {exact: "unchanged", explicit: "unchanged"}};
  const omittedConstant = {
    exact: window.__dryqOmittedConstant.inside.exact === "",
    explicit: window.__dryqOmittedConstant.inside.explicit === ""
  };
  const undef = Object.prototype.hasOwnProperty.call(window, "__dryqUndefined") && window.__dryqUndefined === undefined;
  const lower = window.__dryqLower === -32767;
  const upper = window.__dryqUpper === 32767;
  const rejectedInteger = !Object.prototype.hasOwnProperty.call(window, "__dryqOutOfRange");
  const entity = window.__dryqEntity === true;
  const entityException = window.__dryqEntityException === true;
  const globalConstant = Object.prototype.hasOwnProperty.call(window, "__dryqGlobalConstant");
  const globalActivation = Object.prototype.hasOwnProperty.call(window, "__dryqGlobalActivation");
  const array = window.__dryqArray;
  const object = window.__dryqObject;
  const containers = Array.isArray(array) && array.length === 0 &&
    Object.getPrototypeOf(object) === Object.prototype && Object.keys(object).length === 0;
  let referenceStays = false;
  if (containers) {
    array.push("page");
    object.changedByPage = true;
    referenceStays = window.__dryqArray === array && window.__dryqObject === object &&
      window.__dryqArray[0] === "page" && window.__dryqObject.changedByPage;
  }
  const noop = window.__dryqNoop;
  const on = window.__dryqTrueFunction;
  const off = window.__dryqFalseFunction;
  const throws = window.__dryqThrowFunction;
  const callableResult = {
    noop: typeof noop === "function" && Object.getPrototypeOf(noop) === Function.prototype &&
      noop() === undefined && noop === window.__dryqNoop,
    true: typeof on === "function" && on() === true,
    false: typeof off === "function" && off() === false,
    throw: false
  };
  if (typeof throws === "function") {
    try { throws(); } catch (error) { callableResult.throw = error === ""; }
  }
  let strictError = false;
  let remained = false;
  let ignoredNull = false;
  let surrendered = false;
  let ordinary = false;
  try {
    window.__dryqConstant = false;
    remained = window.__dryqConstant === true;
    window.__dryqConstant = null;
    ignoredNull = window.__dryqConstant === true;
    window.__dryqConstant = 7;
    surrendered = window.__dryqConstant === 7;
    window.__dryqConstant = 9;
    ordinary = window.__dryqConstant === 9;
  } catch (error) {
    strictError = true;
  }
  const windowOpen = Object.fromEntries(["_blank", "dryq-keep", "dryq-control"].map(name => {
    const popup = window.open("about:blank", name);
    if (popup) {
      popup.close();
    }
    return [name, popup === null];
  }));
  const rootBeforeAssignment = Object.getOwnPropertyDescriptor(window, "__dryqChainRoot");
  const rootTrap = !!rootBeforeAssignment && typeof rootBeforeAssignment.get === "function" &&
    typeof rootBeforeAssignment.set === "function";
  window.__dryqChainRoot = {other: "first"};
  const chainFirst = {flag: window.__dryqChainRoot.flag === true, level: window.__dryqChainRoot.level === 9,
                      other: window.__dryqChainRoot.other,
                      accessor: typeof (Object.getOwnPropertyDescriptor(window.__dryqChainRoot, "level") || {}).get ===
                        "function"};
  window.__dryqChainRoot = {other: "replacement"};
  const chainReplacement = {flag: window.__dryqChainRoot.flag === true, level: window.__dryqChainRoot.level === 9,
                            other: window.__dryqChainRoot.other};
  let accessorReads = 0;
  let proxyReads = 0;
  const accessorLeaf = Object.defineProperty({}, "flag", {
    configurable: true, get() { ++accessorReads; return false; }
  });
  window.__dryqChainAccessor = accessorLeaf;
  window.__dryqChainProxy = new Proxy({}, {
    getOwnPropertyDescriptor(target, name) {
      ++proxyReads;
      return Reflect.getOwnPropertyDescriptor(target, name);
    },
    getPrototypeOf(target) {
      ++proxyReads;
      return Reflect.getPrototypeOf(target);
    }
  });
  const chainDescriptor = Object.getOwnPropertyDescriptor(window, "__dryqChainRoot");
  Object.defineProperty(window, "__dryqChainRoot", Object.assign({}, chainDescriptor, {enumerable: false}));
  window.__dryqChainRoot = {other: "page-owned"};
  const chainAfterOverride = {other: window.__dryqChainRoot.other, flag: window.__dryqChainRoot.flag === true,
                             enumerable: Object.getOwnPropertyDescriptor(window, "__dryqChainRoot").enumerable};
  const constantChain = {first: chainFirst, replacement: chainReplacement, afterOverride: chainAfterOverride,
                         accessorReads, proxyReads, rootTrap};
  const deepFirstObject = {flag: false, other: "first"};
  window.__dryqDeepConstant = {inside: deepFirstObject};
  const readDeep = () => {
    const {flag, level, other} = window.__dryqDeepConstant.inside;
    return {flag, level: level === 7, other};
  };
  const deepFirst = readDeep();
  deepFirstObject.flag = false;
  window.__dryqDeepConstant.inside = {flag: false, other: "branch"};
  const deepBranch = readDeep();
  const deepPreviousBranch = {flag: deepFirstObject.flag, level: "level" in deepFirstObject};
  window.__dryqDeepConstant = {inside: {flag: false, other: "root"}};
  const deepRoot = readDeep();
  const deepDetached = {flag: deepFirstObject.flag, level: "level" in deepFirstObject};
  window.__dryqMissingConstant = {};
  window.__dryqMissingConstant.inside = {flag: false};
  const deepMissing = window.__dryqMissingConstant.inside.flag;
  let deepAccessorReads = 0;
  let deepProxyReads = 0;
  window.__dryqDeepAccessor = Object.defineProperty({}, "inside", {
    configurable: true, get() { ++deepAccessorReads; return {flag: false}; },
  });
  window.__dryqDeepProxy = {inside: new Proxy({flag: false}, {
    getOwnPropertyDescriptor(target, name) {
      ++deepProxyReads;
      return Reflect.getOwnPropertyDescriptor(target, name);
    },
  })};
  const sharedDeepObject = {flag: 0};
  window.__dryqAliasedConstant = {left: sharedDeepObject, right: sharedDeepObject};
  const aliasedBefore = sharedDeepObject.flag === 9;
  window.__dryqAliasedConstant.left = {flag: 0};
  const alias = [aliasedBefore, window.__dryqAliasedConstant.left.flag === 9, window.__dryqAliasedConstant.right.flag === 9];
  const selfReferential = {flag: false};
  selfReferential.branch = selfReferential;
  window.__dryqSelfConstant = selfReferential;
  const selfBefore = selfReferential.flag;
  selfReferential.branch = {flag: false};
  const self = [selfBefore, selfReferential.flag, selfReferential.branch.flag];
  const deepConstant = {first: deepFirst, branch: deepBranch, root: deepRoot, detached: deepDetached,
                        previousBranch: deepPreviousBranch, missing: deepMissing,
                        accessorReads: deepAccessorReads, proxyReads: deepProxyReads, alias, self};
  const listeners = Object.fromEntries([["window", window], ["document", document],
    ["element", document.createElement("span")]].map(([name, target]) => {
    let count = 0;
    let toStringReads = 0;
    function dryqScopedHit() { ++count; }
    dryqScopedHit.toString = () => { ++toStringReads; return "unrelated"; };
    target.addEventListener("dryq-event", dryqScopedHit);
    target.dispatchEvent(new Event("dryq-event"));
    const matched = count;
    target.removeEventListener("dryq-event", dryqScopedHit);
    target.addEventListener("dryq-event-extra", dryqScopedHit, {once: true});
    target.dispatchEvent(new Event("dryq-event-extra"));
    target.dispatchEvent(new Event("dryq-event-extra"));
    const otherType = count - matched;
    let otherHandler = 0;
    target.addEventListener("dryq-event", () => { ++otherHandler; }, {once: true});
    target.dispatchEvent(new Event("dryq-event"));
    return [name, {matched, otherType, otherHandler, toStringReads}];
  }));
  const eventPrototype = EventTarget.prototype;
  const fakeReceiver = Object.create(eventPrototype);
  let protoTraps = 0;
  const proxyReceiver = new Proxy(fakeReceiver, { getPrototypeOf() { ++protoTraps; return eventPrototype; } });
  function rejectsReceiver(receiver) {
    try {
      eventPrototype.addEventListener.call(receiver, "dryq-event", function dryqScopedHit() {});
      return false;
    } catch (error) {
      return error instanceof TypeError;
    }
  }
  const listenerReceiver = {fake: rejectsReceiver(fakeReceiver), proxy: rejectsReceiver(proxyReceiver), protoTraps};
  function propertyResult(action) {
    try {
      return {value: action(), native: false};
    } catch (error) {
      return {value: error.name, native: error instanceof ReferenceError};
    }
  }
  window.__dryqAbortRead = "readable";
  const propertyAborts = {
    read: propertyResult(() => window.__dryqAbortRead),
    write: propertyResult(() => { window.__dryqAbortWrite = "written"; return window.__dryqAbortWrite; }),
    control: propertyResult(() => { window.__dryqAbortControl = "kept"; return window.__dryqAbortControl; }),
  };
  const scriptletLimits = {
    widePositive: "__dryqLimitPositive" in window,
    wideException: "__dryqLimitExempt" in window,
    wideNegative: "__dryqLimitExcluded" in window,
  };
  const timers = {timeoutMatch: false, delayControl: false, argumentControl: false,
                  intervalMatch: false, intervalControl: false, canceled: false, implicitDelay: false,
                  adjustedTimeout: false, adjustedInterval: false, adjustmentControl: false};
  const adjustedTimeout = setTimeout(function dryqSpeedTimeout(value) {
    timers.adjustedTimeout = value === "timeout-argument";
  }, 1000, "timeout-argument");
  // The adjusted 30ms interval stays outside the independent 10-20ms prevention rule.
  const adjustedInterval = setInterval(function dryqSpeedInterval(value) {
    timers.adjustedInterval = value === "interval-argument";
  }, 3000, "interval-argument");
  const adjustmentControl = setTimeout(function dryqSpeedTimeout() { timers.adjustmentControl = true; }, 32);
  const match = setTimeout(function dryqBlocked(left, right) { timers.timeoutMatch = true; }, 8);
  const mismatch = setTimeout(function dryqBlocked(left, right) { timers.delayControl = true; }, 32);
  const control = setTimeout(function(value) { timers.argumentControl = value === "kept"; }, 24, "kept");
  const interval = setInterval(function dryqRepeated() { timers.intervalMatch = true; }, 16);
  const repeatControl = setInterval(function dryqRepeatControl() { timers.intervalControl = true; }, 16);
  const implicitDelay = setTimeout(function dryqNoDelay() { timers.implicitDelay = true; });
  const canceled = setTimeout(() => { timers.canceled = true; }, 30);
  clearTimeout(canceled);
  timers.nativeIds = [match, mismatch, control, interval, repeatControl, implicitDelay, canceled,
                      adjustedTimeout, adjustedInterval, adjustmentControl].every(Number.isInteger);
  await new Promise(resolve => setTimeout(resolve, 200));
  clearInterval(interval);
  clearInterval(repeatControl);
  clearTimeout(adjustedTimeout);
  clearInterval(adjustedInterval);
  fetch("/result?run=" + run, {method: "POST",
    body: JSON.stringify({present, first, empty, omittedConstant, undef, remained, ignoredNull, surrendered, ordinary,
                          strictError,
                          lower, upper, rejectedInteger, containers, referenceStays, callableResult, entity,
                          entityException, windowOpen, globalConstant, globalActivation, timers, listeners,
                          listenerReceiver, constantChain, deepConstant, scriptletLimits, propertyAborts})});
})();''').encode("ascii")
            mime = "application/javascript"
        elif path == "/header-filter-test":
            requests = list(case["header_filter_cases"].values())
            body = ('<!doctype html><link rel="icon" href="data:,"><script>'
                    f'const requests={json.dumps(requests)}; const run={json.dumps(run)};'
                    'const result={}; Promise.all(requests.map(item => {'
                    'if (item.type === "script") return new Promise(resolve => {'
                    'const script=document.createElement("script");'
                    'script.onload=() => { result[item.name]=true; resolve(); };'
                    'script.onerror=() => { result[item.name]=false; resolve(); };'
                    'script.src=item.url; document.head.appendChild(script); });'
                    'return fetch(item.url).then(response => {result[item.name]=response.ok;},'
                    '() => {result[item.name]=false;});'
                    '})).then(() => fetch("/result?run="+run, {method:"POST",body:JSON.stringify(result)}));'
                    '</script>').encode("ascii")
            mime = "text/html; charset=utf-8"
        elif path.startswith("/header-filter/") and path.rsplit("/", 1)[-1] in case.get("header_filter_cases", {}):
            item = case["header_filter_cases"][path.rsplit("/", 1)[-1]]
            body = b"void 0;"
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            self.send_response(200)
            self.send_header("Content-Type", "application/javascript")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            for header in item["headers"]:
                self.send_header(header["name"], header["value"])
            self.end_headers()
            self.wfile.write(body)
            return
        elif path == "/opaque-popup-test":
            spec = case["opaque_popup_spec"]
            origin = f"http://127.0.0.1:{self.server.server_port}"
            loaded = f'<img src="{origin}/opaque-popup/loaded?run={run}">'
            completion = (f'fetch("{origin}/result?run={run}",'
                          '{method:"POST",body:JSON.stringify({sameTab:true})})')
            same_tab_page = loaded + f'<script>window.addEventListener("load", () => {completion});</script>'
            blob_page = json.dumps(same_tab_page if spec["same_tab"] else loaded).replace("</script>", "<\\/script>")
            body = ('<!doctype html><link rel="icon" href="data:,"><script>'
                    f'const spec = {json.dumps(spec)}, run = {json.dumps(run)};'
                    'window.addEventListener("load", () => {'
                    f'const blob = URL.createObjectURL(new Blob([{blob_page}], {{type:"text/html"}}));'
                    'const scriptTarget = label => "javascript:void(setTimeout(function(){"'
                    '+ "document.documentElement.setAttribute(" + JSON.stringify("data-popup-fixture")'
                    '+ "," + JSON.stringify(label) + ");}, 1))";'
                    'if (spec.same_tab && !spec.script) { location.href = blob; return; }'
                    'if (spec.same_tab) location.href = scriptTarget("same-tab");'
                    'const name = "opaque-popup-fixture";'
                    'const former = spec.reused ? window.open("about:blank", name) : null;'
                    'const dataTarget = "data:text/html,Popup";'
                    'const target = spec.about ? "about:blank" : spec.data ? dataTarget :'
                    'spec.script ? scriptTarget("new-popup") : blob;'
                    'const popup = spec.same_tab ? null : window.open(target, name,'
                    'spec.separate ? "width=460,height=340" : "");'
                    'setTimeout(() => {'
                    'const result = {opened:!!popup, closed:!popup || popup.closed, reused:!!former && former === popup};'
                    'if (spec.script) result.scriptMarker = spec.same_tab ?'
                    'document.documentElement.getAttribute("data-popup-fixture") : popup && !popup.closed ?'
                    'popup.document.documentElement.getAttribute("data-popup-fixture") : null;'
                    'if (spec.data) {'
                    'try { result.dataLocation = popup && !popup.closed ? popup.location.href : null; }'
                    'catch (error) { result.dataLocation = "isolated"; } }'
                    'fetch("/result?run="+run, {method:"POST",body:JSON.stringify(result)}).then(() => {'
                    'if (popup && !popup.closed) { popup.close(); }'
                    'URL.revokeObjectURL(blob);'
                    '});'
                    '}, 1600); });</script>').encode("ascii")
            mime = "text/html; charset=utf-8"
        elif path == "/opaque-popup/loaded":
            body, mime = pixel(), "image/png"
        elif path == "/csp-report-switch-test":
            destination = f"/csp-report/submit?run={run}"
            control = f"http://report.dromyuq.test:{self.server.server_port}/csp-report/control.png?run={run}"
            body = ('<!doctype html><link rel="icon" href="data:,">'
                    f'<img src="{control}"><script>window.cspReportInlineRan = true;</script>'
                    f'<script src="/csp-report/control.js?run={run}"></script>').encode("ascii")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Security-Policy", "script-src 'self'; report-uri " + destination)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        elif path == "/csp-report/control.js":
            body = ('setTimeout(function() { fetch("/result?run=" + new URLSearchParams(location.search).get("run"), '
                    '{method:"POST", body:JSON.stringify(Boolean(window.cspReportInlineRan))}); }, 1800);').encode("ascii")
            mime = "application/javascript"
        elif path == "/csp-report/control.png":
            body, mime = pixel(), "image/png"
        elif path == "/implicit-query/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><body><script>
(async function() {
  const run = new URLSearchParams(location.search).get('run');
  const url = (name, kind) => '/implicit-query/' + run + '/' + name + '?run=' + run + '&track=remove&keep=1' +
    (kind ? '&kind=' + kind : '');
  function node(name, tag) { return new Promise(resolve => {
    const element = document.createElement(tag);
    element.onload = () => resolve(true); element.onerror = () => resolve(false);
    if (tag === 'link') { element.rel = 'stylesheet'; element.href = url(name); }
    else element.src = url(name, tag === 'script' ? 'script' : '');
    document.head.appendChild(element);
  }); }
  function font() {
    const style = document.createElement('style');
    style.textContent = '@font-face{font-family:DryqImplicit;src:url("' + url('font') + '")}';
    document.head.appendChild(style);
    return document.fonts.load('20px DryqImplicit', 'ABC').then(faces => faces.length > 0, () => false);
  }
  function media() { return new Promise(resolve => {
    const audio = document.createElement('audio'); let done = false;
    function finish(value) { if (!done) { done = true; resolve(value); } }
    audio.preload = 'auto'; audio.onloadeddata = () => finish(true); audio.onerror = () => finish(false);
    audio.src = url('media'); document.body.appendChild(audio); setTimeout(() => finish(false), 5000);
  }); }
  function xhr(name) { return new Promise(resolve => {
    const request = new XMLHttpRequest(); request.open('GET', url(name));
    request.onload = () => resolve(request.responseText); request.onerror = () => resolve(null); request.send();
  }); }
  async function fetchText(name, options) {
    try { const response = await fetch(url(name), options); return await response.text(); } catch (_) { return null; }
  }
  try {
    const result = {fetch:await fetchText('fetch'), xhr:await xhr('xhr'),
      script:await node('script', 'script'), image:await node('image', 'img'),
      stylesheet:await node('stylesheet', 'link'), font:await font(), media:await media(),
      typedScript:await node('typed', 'script'),
      typedXHR:await xhr('typed'), exact:await fetchText('exact'), ordinary:await fetchText('ordinary'),
      blocked:await fetchText('blocked'), post:await fetchText('post', {method:'POST', body:'payload-427'})};
    const head = await fetch(url('head'), {method:'HEAD'}); result.head = head.status;
    await fetch('/result?run=' + run, {method:'POST', body:JSON.stringify(result)});
  } catch (error) {
    await fetch('/result?run=' + run, {method:'POST', body:JSON.stringify({error:String(error)})});
  }
})();</script></body>'''
            mime = "text/html; charset=utf-8"
        elif path.startswith("/implicit-query/"):
            name = path.rsplit("/", 1)[-1]
            if name in ("script", "typed") and parse_qs(urlsplit(self.path).query).get("kind") == ["script"]:
                body, mime = b"void 0;", "application/javascript"
            elif name == "image":
                body, mime = pixel(), "image/png"
            elif name == "stylesheet":
                body, mime = b"body { color: rgb(1, 2, 3); }", "text/css"
            elif name == "font":
                body = (Path(__file__).parent / "fixtures" / "fonts" / "ahem.ttf").read_bytes()
                mime = "font/ttf"
            elif name == "media":
                body, mime = audio_wave(), "audio/wav"
            else:
                body, mime = urlsplit(self.path).query.encode("ascii"), "application/javascript"
        elif path == "/query-prune-test":
            cases = case["query_prune_cases"]
            body = ('<!doctype html><link rel="icon" href="data:,"><script>'
                    f'const cases={json.dumps(cases)}; const run={json.dumps(run)};'
                    'Promise.all(cases.map(item => fetch(item.url, item.method === "POST" ? {method:"POST",body:"x"} : {})'
                    '.then(response => response.ok ? response.text() : null, () => null)))'
                    '.then(values => { const result = {}; '
                    'cases.forEach((item, index) => { result[item.name] = values[index]; }); '
                    'return fetch("/result?run="+run, {method:"POST", body:JSON.stringify(result)}); });'
                    '</script>').encode("ascii")
            mime = "text/html; charset=utf-8"
        elif path.startswith("/query-prune/"):
            body, mime = urlsplit(self.path).query.encode("ascii"), "text/plain"
        elif path == "/method-filter-test":
            requests = json.dumps(case["method_requests"], ensure_ascii=True)
            body = ('<!doctype html><link rel="icon" href="data:,"><script>\n'
                    f'const requests = {requests};\n' + """
const run = new URLSearchParams(location.search).get("run");
Promise.all(requests.map(({name, method}) =>
  fetch("/method-filter/" + name + "?run=" + run, {method}).then(response => response.status === 204, () => false)
)).then(allowed => fetch("/result?run=" + run, {
  method: "POST", body: JSON.stringify(allowed),
}));
</script>""").encode("ascii")
            mime = "text/html; charset=utf-8"
        elif path.startswith("/method-filter/"):
            self.send_method_control(path, run, case)
            return
        elif path == "/scriptlet-stack/warm":
            body = b"""<!doctype html><link rel="icon" href="data:,"><script>
const run = new URLSearchParams(location.search).get("run");
let remaining = 400;
const advance = async () => {
  const response = await fetch("/next?run=" + run);
  if (response.status === 200) { location.replace(await response.text()); }
  else if (--remaining > 0) setTimeout(advance, 100);
};
advance();
</script>"""
            mime = "text/html; charset=utf-8"
        elif path == "/scriptlet-stack/page":
            overwrite = json.dumps(case["overwrite"])
            body = ('<!doctype html><link rel="icon" href="data:,"><script>\n'
                    f'const overwrite = {overwrite};\n' + """
const run = new URLSearchParams(location.search).get("run");
const promise = window.Promise;
const resize = window.ResizeObserver;
const errorDescriptor = Object.getOwnPropertyDescriptor(window, "Error");
const stackOwner = errorDescriptor.value.prototype;
const stackDescriptor = Object.getOwnPropertyDescriptor(stackOwner, "stack");
const borrowedStack = stackDescriptor && stackDescriptor.get;
let tamperCalls = 0;
const safeLocation = value => typeof value === "string" && !/(?:chrome:|resource:|file:|scriptlets\\.jsm)/i.test(value);
function probe(action) {
  try {
    action();
    return {outcome: "passed", sanitized: true};
  } catch (error) {
    try {
      return {outcome: error.name, sanitized: typeof borrowedStack === "function" &&
        safeLocation(error.stack) && safeLocation(error.fileName) &&
        safeLocation(Reflect.apply(borrowedStack, error, []))};
    } catch (ignored) {
      return {outcome: "unreadable error", sanitized: false};
    }
  }
}
function dryqStackReadNeedle() { return probe(() => window.Promise); }
function dryqStackWriteNeedle() { return probe(() => { window.ResizeObserver = resize; }); }
const original = [typeof promise === "function", typeof resize === "function"];
const ordinary = function dryqOrdinaryPropertyAccess() {
  const replacement = function TestPromise() {};
  window.Promise = replacement;
  const preserved = window.Promise === replacement;
  window.Promise = promise;
  return preserved && window.Promise === promise;
};
if (overwrite) {
  Object.defineProperty(stackOwner, "stack", {configurable: true, get() { ++tamperCalls; return ""; }});
  Object.defineProperty(window, "Error", Object.assign({}, errorDescriptor, {
    value: function Error() { ++tamperCalls; },
  }));
}
const reading = dryqStackReadNeedle();
const writing = dryqStackWriteNeedle();
if (overwrite) {
  Object.defineProperty(window, "Error", errorDescriptor);
  if (stackDescriptor) Object.defineProperty(stackOwner, "stack", stackDescriptor);
  else delete stackOwner.stack;
}
const restored = window.ResizeObserver === resize;
const control = ordinary();
fetch("/result?run=" + run, {method: "POST",
  body: JSON.stringify({original, reading, writing, restored, control, tamperCalls})});
</script>""").encode("ascii")
            mime = "text/html; charset=utf-8"
        elif path == "/fingerprint2-proof/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
(async function() {
  const run = new URLSearchParams(location.search).get('run'), results = {};
  async function callback(invoke) { let sync = true;
    const outcome = await Promise.race([new Promise(resolve => { invoke((...args) => resolve({args, async:!sync})); sync = false; }),
      new Promise(resolve => setTimeout(() => resolve({timeout:true}), 2000))]); return outcome; }
  for (const label of ['facade','noop','excepted','control']) {
    delete window.Fingerprint2; delete window.Fingerprint; window.fingerprintOriginal = false;
    const loaded = await new Promise(resolve => { const s = document.createElement('script');
      s.onload = () => resolve(true); s.onerror = () => resolve(false);
      s.src = '/fingerprint2-resource/' + label + '.js?run=' + run; document.head.appendChild(s); });
    const api = window.Fingerprint2, value = {loaded, original:window.fingerprintOriginal,
      hasAPI:typeof api === 'function', alias:!!api && window.Fingerprint === api};
    if (label === 'facade' && value.hasAPI) {
      try {
        const plain = await callback(cb => api.get(cb));
        const options = await callback(cb => api.get({}, cb));
        const instance = await callback(cb => new api().get(cb));
        const promised = await api.getPromise(), another = await api.getPromise();
        const fresh = promised !== another && promised.length === 0 && another.length === 0;
        promised.push('fixture'); const isolated = another.length === 0;
        let missingSafe = true; try { api.get(); new api().get(); } catch (_) { missingSafe = false; }
        const id = api.getV18(), hash = api.x64hash128('anything');
        value.methods = {plain, options, instance, fresh, isolated, missingSafe, id, hash};
      } catch (e) { value.error = String(e); }
    }
    results[label] = value;
  }
  await fetch('/result?run=' + run, {method:'POST', body:JSON.stringify(results)});
})();</script>'''
            mime = "text/html; charset=utf-8"
        elif path.startswith("/fingerprint2-resource/") and path.endswith(".js"):
            body, mime = b"window.fingerprintOriginal = true;", "application/javascript"
        elif path == "/trusted-node-text/revoke":
            body = b'''<!doctype html><link rel="icon" href="data:,">
<script nonce="dryq343">window.revokeOrder343=[];</script>
<script id="first" nonce="dryq343">window.revokeOrder343.push('first');window.first343='D343_ORIGINAL';fetch('/trusted-node-text/first'+location.search);</script>
<script nonce="dryq343" src="/trusted-node-text/hold.js?run=RUNID"></script>
<script id="second" nonce="dryq343">window.revokeOrder343.push('second');window.second343='D343_ORIGINAL';</script>
<script nonce="dryq343">window.revokeOrder343.push('reporter');
fetch('/result' + location.search, {method:'POST', body:JSON.stringify({first:window.first343, second:window.second343,
 order:window.revokeOrder343, firstText:document.getElementById('first').textContent,
 secondText:document.getElementById('second').textContent})});</script>'''.replace(b"RUNID", run.encode("ascii"))
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Security-Policy", "script-src 'nonce-dryq343'")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers(); self.wfile.write(body); return
        elif path == "/trusted-node-text/first":
            case["first_executed"].set()
            body, mime = b"ok", "text/plain"
        elif path == "/trusted-node-text/hold.js":
            body = b"window.revokeOrder343.push('external');"
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            case["hold_arrived"].set()
            case["hold_release"].wait(45)
            self.send(200, body, "application/javascript"); return
        elif path == "/trusted-node-text/hash":
            script = b"window.hashRuns343=(window.hashRuns343||0)+1;window.hashValue343='D343_ORIGINAL';"
            digest = base64.b64encode(hashlib.sha256(script).digest()).decode('ascii')
            body = (b'<!doctype html><link rel="icon" href="data:,"><script id="hash-target">' + script +
                    b'''</script><script nonce="dryq343">
fetch('/result' + location.search, {method:'POST', body:JSON.stringify({
  runs:window.hashRuns343 || 0, value:window.hashValue343 || null,
  text:document.getElementById('hash-target').textContent})});
</script>''')
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Security-Policy", f"script-src 'nonce-dryq343' 'sha256-{digest}'")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers(); self.wfile.write(body); return
        elif path == "/trusted-node-text/page":
            body = b'''<!doctype html><link rel="icon" href="data:,">
<script nonce="dryq343">window.order343=[];</script>
<script id="target" nonce="dryq343">window.order343.push('target');window.value343='D343_ORIGINAL';</script>
<script id="next" nonce="dryq343">window.order343.push('next');window.seen343=window.value343;</script>
<script id="second" nonce="dryq343">window.order343.push('second');window.second343='D343_ORIGINAL';</script>
<script id="forbidden">window.forbidden343='D343_ORIGINAL';</script>
<script nonce="dryq343" src="/trusted-node-text/external.js?run=RUNID"></script>
<script nonce="dryq343">
window.order343.push('reporter');
const dynamic = document.createElement('script'); dynamic.nonce='dryq343';
dynamic.textContent="window.dynamic343='D343_" + "ORIGINAL'; window.order343.push('dynamic');";
document.head.appendChild(dynamic);
setTimeout(() => fetch('/result' + location.search, {method:'POST', body:JSON.stringify({
 value:window.value343 || null, seen:window.seen343 || null, second:window.second343 || null, forbidden:window.forbidden343 || null,
 external:window.external343 || null, dynamic:window.dynamic343 || null, order:window.order343,
 targetText:document.getElementById('target').textContent,
 secondText:document.getElementById('second').textContent,
 forbiddenText:document.getElementById('forbidden').textContent, dynamicText:dynamic.textContent,
 nonce:document.getElementById('target').nonce})}), 500);
</script>'''.replace(b"RUNID", run.encode("ascii"))
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Security-Policy", "script-src 'nonce-dryq343'")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers(); self.wfile.write(body); return
        elif path == "/trusted-node-text/external.js":
            body, mime = b"window.order343.push('external');window.external343='D343_ORIGINAL';", "application/javascript"
        elif path == "/ima-proof/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><div id="ad"></div><script>
(async function() {
  const run = new URLSearchParams(location.search).get("run"), results = {};
  for (const label of ["canonical", "excepted", "control", "important"]) {
    delete window.google;
    window.imaOriginal = false;
    const loaded = await new Promise(resolve => {
      const tag = document.createElement("script");
      tag.onload = () => resolve(true);
      tag.onerror = () => resolve(false);
      tag.src = "/ima-resource/" + label + ".js?run=" + run;
      document.head.appendChild(tag);
    });
    const ima = window.google && window.google.ima;
    const item = results[label] = {loaded, original:window.imaOriginal, hasAPI:!!ima};
    if (!ima) continue;
    try {
      const events = [], errors = [];
      const container = new ima.AdDisplayContainer(document.getElementById("ad"));
      container.initialize();
      const loader = new ima.AdsLoader(container);
      const request = new ima.AdsRequest();
      request.adTagUrl = location.origin + "/ima-resource/ad-tag?run=" + run;
      item.versions = [ima.VERSION, loader.getVersion()];
      loader.addEventListener(ima.AdErrorEvent.Type.AD_ERROR, event => {
        const error = event.getError();
        errors.push({code:error.getErrorCode(), vast:error.getVastErrorCode(), type:error.getType()});
      });
      loader.addEventListener(ima.AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED, event => {
        events.push("loaded");
        const settings = new ima.AdsRenderingSettings();
        settings.enablePreloading = true;
        const manager = event.getAdsManager(document.createElement("video"), settings);
        const names = ["LOADED", "STARTED", "CONTENT_PAUSE_REQUESTED", "AD_BUFFERING", "FIRST_QUARTILE",
          "MIDPOINT", "THIRD_QUARTILE", "COMPLETE", "ALL_ADS_COMPLETED", "CONTENT_RESUME_REQUESTED"];
        const ad = manager.getCurrentAd();
        item.currentAd = !!ad && manager.getCurrentAd() === ad;
        for (const name of names) manager.addEventListener(ima.AdEvent.Type[name], event => {
          events.push(name);
          item.currentAd = item.currentAd && event.getAd() === ad;
        });
        const scope = {called:0, same:false};
        function scoped() { this.called++; this.same = this === scope; }
        function removed() { scope.called += 100; }
        manager.addEventListener(ima.AdEvent.Type.LOADED, scoped, false, scope);
        manager.addEventListener(ima.AdEvent.Type.LOADED, removed, false, scope);
        manager.removeEventListener(ima.AdEvent.Type.LOADED, removed, false, scope);
        manager.init(640, 360, ima.ViewMode.NORMAL);
        item.immediate = events.slice();
        manager.start();
        item.scope = scope;
      });
      const cancelled = new ima.AdsLoader(container);
      let cancelledCalls = 0;
      cancelled.addEventListener(ima.AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED, () => cancelledCalls++);
      cancelled.addEventListener(ima.AdErrorEvent.Type.AD_ERROR, () => cancelledCalls++);
      cancelled.requestAds(new ima.AdsRequest());
      cancelled.destroy();
      loader.requestAds(request);
      await new Promise(resolve => setTimeout(resolve, 300));
      item.events = events;
      item.errors = errors;
      item.cancelledCalls = cancelledCalls;
      if (typeof loader.destroy === "function") loader.destroy();
      if (typeof container.destroy === "function") container.destroy();
    } catch (error) {
      item.error = String(error);
    }
  }
  await fetch("/result?run=" + run, {method:"POST", body:JSON.stringify(results)});
})();
</script>'''
            mime = "text/html; charset=utf-8"
        elif path.startswith("/ima-resource/") and path.endswith(".js"):
            body, mime = b"window.imaOriginal = true;", "application/javascript"
        elif path == "/chartbeat-proof/page":
            body = b'''<!doctype html><link rel="icon" href="data:,">
<style id="unrelated">body { margin: 0; }</style>
<script>
(async function() {
  const run = new URLSearchParams(location.search).get("run");
  const results = {};
  const labels = ["canonical", "alias", "noop", "excepted", "control", "frozen", "capped"];
  for (const label of labels) {
    const frozen = label === "frozen" ? Object.freeze({kept:true}) : null;
    window.pSUPERFLY = frozen || undefined;
    window.chartbeatOriginal = false;
    const hiders = [];
    for (let index = 0; index < (label === "capped" ? 65 : 1); ++index) {
      const hider = document.createElement("style");
      hider.id = "chartbeat-flicker-control-" + label + "-" + index;
      document.head.appendChild(hider);
      hiders.push(hider);
    }
    const loaded = await new Promise(resolve => {
      const tag = document.createElement("script");
      tag.onload = () => resolve(true);
      tag.onerror = () => resolve(false);
      tag.src = "/chartbeat-resource/" + label + ".js?run=" + run;
      document.head.appendChild(tag);
    });
    const api = window.pSUPERFLY;
    results[label] = {loaded, original:window.chartbeatOriginal,
      activity:!!api && typeof api.activity === "function" && api.activity() === undefined,
      virtualPage:!!api && typeof api.virtualPage === "function" && api.virtualPage() === undefined,
      hidersLeft:hiders.filter(style => document.contains(style)).length, frozenKept:!!frozen && api === frozen,
      unrelated:!!document.getElementById("unrelated")};
    hiders.forEach(style => style.remove());
  }
  await fetch("/result?run=" + run, {method:"POST", body:JSON.stringify(results)});
})();
</script>'''
            mime = "text/html; charset=utf-8"
        elif path.startswith("/chartbeat-resource/") and path.endswith(".js"):
            body, mime = b"window.chartbeatOriginal = true;", "application/javascript"
        elif path == "/replacement-test":
            encoded = case["replacement_media_base64"]
            body = (f'<!doctype html><link rel="icon" href="data:,"><body>'
                    f'<video id="replacement" preload="metadata" src="/replacement/replace.mp4?run={run}"></video>'
                    f'<video id="control" preload="metadata" src="/replacement/control.mp4?run={run}"></video>'
                    f'<video id="direct" preload="metadata" src="data:video/mp4;base64,{encoded}"></video>' + '''
<script>
const run = new URLSearchParams(location.search).get("run");
const marks = {};
const path = name => "/replacement/" + name + "?run=" + run;
const script = name => new Promise(resolve => {
  const node = document.createElement("script");
  const timer = setTimeout(() => resolve(false), 5000);
  node.onload = () => { clearTimeout(timer); resolve(true); };
  node.onerror = () => { clearTimeout(timer); resolve(false); };
  node.src = path(name);
  document.head.appendChild(node);
});
const media = id => new Promise(resolve => {
  const node = document.getElementById(id);
  const timer = setTimeout(() => resolve({timeout: true, ready: node.readyState,
    currentSrc: node.currentSrc.startsWith("data:") ? "data:" : node.currentSrc, error: node.error && node.error.code}), 5000);
  const done = () => { clearTimeout(timer); resolve({width: node.videoWidth, height: node.videoHeight, duration: node.duration}); };
  if (node.readyState >= 1) done();
  else {
    node.onloadedmetadata = done;
    node.onerror = () => { clearTimeout(timer); resolve({error: node.error && node.error.code, currentSrc: node.currentSrc.startsWith("data:") ? "data:" : node.currentSrc}); };
  }
});
const image = source => new Promise(resolve => {
  const node = new Image();
  const timer = setTimeout(() => resolve({timeout: true}), 5000);
  node.onload = () => {
    clearTimeout(timer);
    const size = {width: node.naturalWidth, height: node.naturalHeight};
    try {
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext("2d");
      context.drawImage(node, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const transparent = pixels.every((value, index) => index % 4 !== 3 || value === 0);
      resolve(Object.assign(size, {transparent}));
    } catch (error) {
      resolve(error.name === "SecurityError" ? Object.assign(size, {tainted: true}) : {error: String(error)});
    }
  };
  node.onerror = () => { clearTimeout(timer); resolve({loadError: true}); };
  node.src = source;
});
const images = ["replace.gif", "replace-2x2.png", "replace-3x2.png", "replace-32x32.png",
                "allow.png", "dynamic-allow.png", "dynamic-block.png", "wrong-party.png",
                "wrong-scope.png", "equal-first.png", "equal-reverse.png", "control.png",
                "rule-alone.png", "rule-blocked.png", "rule-allowed.png", "rule-except.png", "rule-tie.png",
                "priority-upper-except.png", "priority-exact.png", "priority-allow.png", "priority-lower.png",
                "priority-important-exact.png", "priority-broad.png", "priority-important-broad.png",
                "priority-manual.png", "priority-dynamic.png", "priority-dynamic-block.png",
                "priority-alone.png", "priority-blocked.png"];
const rawImages = ["1x1.gif", "2x2.png", "3x2.png", "32x32.png"];
Promise.all([script("replace.js"), script("allow.js"), script("dynamic-allow.js"), script("control.js"),
             media("replacement"), media("control"), media("direct"),
             Promise.all(images.map(name => image(path(name)))),
             Promise.all(rawImages.map(name => image("/replacement-payload/" + name + "?run=" + run)))])
  .then(([replacement, exception, dynamic, control, video, videoControl, videoDirect, imageResults, payloads]) =>
    fetch("/result?run=" + run, {
      method: "POST", body: JSON.stringify({replacement, exception, dynamic, control, video, videoControl, videoDirect,
        marks, images: Object.fromEntries(images.map((name, index) => [name, imageResults[index]])),
        imagePayloads: Object.fromEntries(rawImages.map((name, index) => [name, payloads[index]])),
      }),
    }));
</script>''').encode("ascii")
            mime = "text/html; charset=utf-8"
        elif path.startswith("/replacement-payload/"):
            body, mime = case["replacement_images"][path.rsplit("/", 1)[-1]]
        elif path.startswith("/replacement/") and path.endswith((".gif", ".png")):
            body, mime = pixel(), "image/png"
        elif path == "/replacement/control.mp4":
            body = case["replacement_media_bytes"]
            mime = "video/mp4"
        elif path.startswith("/replacement/") and path.endswith(".js"):
            name = json.dumps(path.rsplit("/", 1)[-1])
            body, mime = f"marks[{name}] = true;".encode("ascii"), "application/javascript"
        elif path == "/scope-only-test":
            asset = f"/scope-only/asset?run={run}"
            cross_site = f"http://asset.scope-only.test:{self.server.server_port}{asset}&kind=cross"
            body = ('<!DOCTYPE html><link rel="icon" href="data:,">'
                    '<p class="scope-only-generic">Generic cosmetic target</p><script>'
                    'const loaded = url => fetch(url, {mode: "no-cors"}).then(() => true, () => false);'
                    'window.addEventListener("load", async () => {'
                    'const [same, cross] = await Promise.all(['
                    f'loaded("{asset}&kind=same"), loaded("{cross_site}")]);'
                    'setTimeout(() => {'
                    'const genericHidden = getComputedStyle(document.querySelector(".scope-only-generic"))'
                    '.display === "none";'
                    f'fetch("/result?run={run}", {{method: "POST", '
                    'body: JSON.stringify({same, cross, genericHidden})});'
                    '}, 1000);'
                    '});</script>').encode("ascii")
            mime = "text/html; charset=utf-8"
        elif path == "/scope-only/asset":
            body, mime = b"control", "text/plain"
        elif path == "/other-resource-test":
            asset = f"/other-resource/asset?run={run}&kind="
            body = ('<!DOCTYPE html><title>Other resource type</title>'
                    f'<link rel="prefetch" href="{asset.replace("&", "&amp;")}prefetch">'
                    '<script>window.addEventListener("load", () => {'
                    f'fetch("{asset}fetch").then(() => setTimeout(() => '
                    f'fetch("/result?run={run}", {{method: "POST", body: "true"}}), 2500));'
                    '});</script>').encode("ascii")
            mime = "text/html; charset=utf-8"
        elif path == "/other-resource/asset":
            body, mime = b"control", "text/plain"
        elif path == "/websocket-resource-test":
            asset = f"127.0.0.1:{self.server.server_port}/websocket-resource/asset?run={run}&kind="
            body = ('<!DOCTYPE html><title>WebSocket resource</title><script>'
                    'window.addEventListener("load", () => {'
                    'let opened = false; let failed = false;'
                    f'try {{ const socket = new WebSocket("ws://{asset}socket");'
                    'socket.onopen = () => { opened = true; }; socket.onerror = () => { if (!opened) failed = true; };'
                    '} catch (_) { failed = true; }'
                    f'fetch("http://{asset}fetch").then(() => setTimeout(() => '
                    f'fetch("/result?run={run}", {{method: "POST", body: JSON.stringify({{opened, failed}})}}), 1000));'
                    '});</script>').encode("ascii")
            mime = "text/html; charset=utf-8"
        elif path == "/websocket-resource/asset":
            body, mime = b"control", "text/plain"
        elif path == "/ping-resource-test":
            asset = f"/ping-resource/asset?run={run}&kind="
            ping = asset.replace("&", "&amp;") + "ping"
            body = ('<!DOCTYPE html><title>Ping resource type</title>'
                    f'<a id="link" href="#target" ping="{ping}">Link</a><p id="target">Target</p>'
                    '<script>window.addEventListener("load", () => {'
                    f'navigator.sendBeacon("{asset}beacon", "x");'
                    'document.getElementById("link").click();'
                    f'fetch("{asset}fetch", {{method: "POST", body: "x"}}).catch(() => {{}}).then(() => '
                    f'fetch("/result?run={run}", {{method: "POST", body: "{{}}"}}));'
                    '});</script>').encode("ascii")
            mime = "text/html; charset=utf-8"
        elif path == "/object-resource-test":
            asset = f"/object-resource/asset?run={run}&amp;kind="
            body = ('<!DOCTYPE html><title>Object resource type</title>'
                    f'<object data="{asset}object" type="image/svg+xml"></object>'
                    f'<embed src="{asset}embed" type="image/svg+xml">'
                    f'<img src="{asset}image" alt="Image control">'
                    f'<iframe src="{asset}frame" title="Frame control"></iframe>'
                    '<script>window.addEventListener("load", () => {'
                    f'fetch("/result?run={run}", {{method: "POST", body: "{{}}"}});'
                    '});</script>').encode("ascii")
            mime = "text/html; charset=utf-8"
        elif path == "/object-resource/asset":
            kind = parse_qs(urlsplit(self.path).query).get("kind", [""])[0]
            if kind == "frame":
                body, mime = b"<!DOCTYPE html><title>Frame control</title>", "text/html; charset=utf-8"
            else:
                body = b'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>'
                mime = "image/svg+xml"
        elif path == "/cosmetic-exception/network.js":
            body, mime = b"window.cosmeticExceptionNetworkLoaded = true;", "application/javascript"
        elif path in ("/cosmetic-exception/generic", "/cosmetic-exception/specific",
                      "/cosmetic-exception/all", "/cosmetic-exception/control"):
            body, mime = STATIC_COSMETIC_EXCEPTION_PAGE.encode("utf-8"), "text/html; charset=utf-8"
        elif path == "/strict35/target":
            body, mime = STRICT_SWITCH_PAGE.encode("utf-8"), "text/html; charset=utf-8"
        elif path == "/strict35/source":
            body, mime = b"<!doctype html><meta charset=utf-8><title>Source</title>", "text/html; charset=utf-8"
        elif path == "/strict35/script.js":
            body, mime = b"window.strict35Executed = true;", "application/javascript"
        elif path == "/inline-font-test":
            font = (Path(__file__).parent / "fixtures" / "fonts" / "ahem.ttf").read_bytes()
            embedded = "data:font/ttf;base64," + base64.b64encode(font).decode("ascii")
            external = f"/font-resource/control?kind=inline-control&run={run}"
            body = ('<!doctype html><link rel="icon" href="data:,"><script>'
                    f'const fonts = {json.dumps({"inline": embedded, "external": external})};'
                    'const result = {};'
                    'Promise.all(Object.entries(fonts).map(([name, url]) => {'
                    'const style = document.createElement("style");'
                    'style.textContent = "@font-face{font-family:" + name + "Fixture;src:url(" + url + ")}";'
                    'document.head.appendChild(style);'
                    'return document.fonts.load("20px " + name + "Fixture", "ABC").then('
                    'faces => { result[name] = faces.length === 1 && faces[0].status === "loaded"; },'
                    '() => { result[name] = false; });'
                    '})).then(() => fetch("/result?run=" + new URLSearchParams(location.search).get("run"),'
                    '{method:"POST",body:JSON.stringify(result)}));</script>').encode("ascii")
            mime = "text/html; charset=utf-8"
        elif path == "/font-resource-test":
            body, mime = FONT_RESOURCE_PAGE.encode("utf-8"), "text/html; charset=utf-8"
        elif path in ("/font-resource/match", "/font-resource/control"):
            kind = parse_qs(urlsplit(self.path).query).get("kind", [""])[0]
            if kind == "script":
                body, mime = f"marks.script = {json.dumps(run)};".encode("ascii"), "application/javascript"
            else:
                body = (Path(__file__).parent / "fixtures" / "fonts" / "ahem.ttf").read_bytes()
                mime = "font/ttf"
        elif path == "/uri-transform/seed":
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
setInterval(async () => {
  const next = await fetch('/next' + location.search);
  if (next.ok) location.replace(await next.text());
}, 100);
</script>'''
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            self.send_response(200)
            self.send_header("Set-Cookie", "dryq479=before; Path=/uri-transform/allowed/watch.php/; HttpOnly")
            self.send_header("Set-Cookie", "dryq479=after; Path=/uri-transform/allowed/video.php/; HttpOnly")
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        elif path == "/uri-transform/server-hop":
            with self.server.lock:
                self.record("GET", path, run, case, 302, 0)
            self.send_response(302)
            self.send_header("Location", "/uri-transform/redirected/watch.php?" + urlsplit(self.path).query)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        elif path == "/uri-transform/frame":
            body = b'''<!doctype html><link rel="icon" href="data:,"><body><script>
const run = new URLSearchParams(location.search).get("run");
const frame = document.createElement("iframe");
window.addEventListener("message", event => {
  if (event.source !== frame.contentWindow || !event.data || event.data.kind !== "dryq479") return;
  fetch("/result?run=" + run, {method:"POST", body:JSON.stringify({href:event.data.href})});
});
frame.src = "/uri-transform/iframe/watch.php?run=" + run + "&track=old&p=%2f#fragment";
document.body.appendChild(frame);
</script></body>'''
            mime = "text/html; charset=utf-8"
        elif path.startswith("/uri-transform/"):
            if path.startswith("/uri-transform/allowed/"):
                cookie = self.headers.get("Cookie", "")
                with self.server.lock:
                    case["uri_transform_cookie"] = {"old": "dryq479=before" in cookie, "new": "dryq479=after" in cookie}
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const run = new URLSearchParams(location.search).get("run");
if (parent !== window) parent.postMessage({kind:"dryq479", href:location.href}, location.origin);
else fetch("/result?run=" + run, {method:"POST", body:JSON.stringify({href:location.href})});
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/document-query/frame":
            body = b'''<!doctype html><link rel="icon" href="data:,"><body><script>
const run = new URLSearchParams(location.search).get('run');
const frame = document.createElement('iframe');
window.addEventListener('message', function(event) {
  if (event.source !== frame.contentWindow || !event.data || event.data.kind !== 'document-query-child') return;
  fetch('/result?run=' + run, {method:'POST', body:JSON.stringify({href:event.data.href})});
});
frame.src = '/document-query/iframe?run=' + run + '&track=remove&keep=1#fragment';
document.body.appendChild(frame);
</script></body>'''
            mime = "text/html; charset=utf-8"
        elif path.startswith("/document-query/"):
            body = b'''<!doctype html><link rel="icon" href="data:,"><script>
const run = new URLSearchParams(location.search).get('run');
if (parent !== window) parent.postMessage({kind:'document-query-child', href:location.href}, '*');
else fetch('/result?run=' + run, {method:'POST', body:JSON.stringify({href:location.href})});
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/document34-target":
            body = b"<!doctype html><meta charset=utf-8><title>Document fixture target</title>"
            mime = "text/html; charset=utf-8"
        elif path == "/document34-frame":
            body = ("<!doctype html><meta charset=utf-8>"
                    f'<iframe src="/document34-target?case=blocked&amp;phase=iframe&amp;run={run}"></iframe>'
                    ).encode("ascii")
            mime = "text/html; charset=utf-8"
        elif path == "/media-resource-test":
            body, mime = MEDIA_RESOURCE_PAGE.encode("utf-8"), "text/html; charset=utf-8"
        elif path in ("/media-resource/match", "/media-resource/control"):
            kind = parse_qs(urlsplit(self.path).query).get("kind", [""])[0]
            if kind == "script":
                body, mime = f"marks.script = {json.dumps(run)};".encode("ascii"), "application/javascript"
            else:
                body, mime = audio_wave(), "audio/wav"
        elif path == "/owner-target":
            kind = parse_qs(urlsplit(self.path).query).get("case", [""])[0]
            frame = f'<iframe src="/owner-target?run={run}&amp;case=frame"></iframe>' if kind == "top" else ""
            body = ("<!doctype html><meta charset=utf-8><link rel=icon href=data:,>" + frame).encode("ascii")
            mime = "text/html; charset=utf-8"
        elif path == "/switch-test":
            body, mime = COSMETIC_SWITCH_PAGE.encode("utf-8"), "text/html; charset=utf-8"
        elif path == "/switch-frame":
            body, mime = COSMETIC_SWITCH_FRAME.encode("utf-8"), "text/html; charset=utf-8"
        elif path == "/switch/network.js":
            body, mime = b"window.switchNetworkLoaded = true;", "application/javascript"
        elif path == "/popup-fixture":
            body, mime = POPUP_FIXTURE_PAGE.encode("utf-8"), "text/html; charset=utf-8"
        elif path == "/popup-target":
            body, mime = POPUP_TARGET_PAGE.encode("utf-8"), "text/html; charset=utf-8"
        elif path == "/popup27-test":
            body, mime = POPUP_FILTER_PAGE.encode("utf-8"), "text/html; charset=utf-8"
        elif path == "/popup30-reuse-test":
            body, mime = POPUP_SWITCH_REUSE_PAGE.encode("utf-8"), "text/html; charset=utf-8"
        elif path == "/popup27-reuse":
            body, mime = POPUP_FILTER_REUSE.encode("utf-8"), "text/html; charset=utf-8"
        elif path == "/popup27-target":
            body, mime = POPUP_FILTER_TARGET.encode("utf-8"), "text/html; charset=utf-8"
        elif path == "/dynamic-frame-test":
            body, mime = DYNAMIC_FRAME_PAGE.encode("utf-8"), "text/html; charset=utf-8"
        elif path == "/dynamic-frame-child":
            body, mime = DYNAMIC_FRAME_CHILD.encode("utf-8"), "text/html; charset=utf-8"
        elif path == "/entity-denyallow/page":
            targets = ["safe.test", "sub.safe.test", "ads.other.test", "shop.org"]
            body = ('''<!doctype html><link rel="icon" href="data:,"><body><script>
const run = new URLSearchParams(location.search).get("run");
const targets = TARGETS, frames = {}, xhr = {}, scripts = {};
window.addEventListener("message", event => {
  if (event.data && event.data.run === run) frames[event.data.host] = true;
});
for (const host of targets) {
  const base = "http://" + host + ":" + location.port;
  const frame = document.createElement("iframe");
  frame.src = base + "/entity-denyallow/frame?run=" + run + "&host=" + host;
  document.body.appendChild(frame);
  fetch(base + "/entity-denyallow/xhr?run=" + run + "&host=" + host)
    .then(response => response.text()).then(text => { xhr[host] = text; })
    .catch(() => { xhr[host] = null; });
  const script = document.createElement("script");
  script.onload = () => { scripts[host] = true; };
  script.onerror = () => { scripts[host] = false; };
  script.src = base + "/entity-denyallow/script?run=" + run + "&host=" + host;
  document.head.appendChild(script);
}
setTimeout(() => fetch("/result?run=" + run, {method:"POST",
  body:JSON.stringify({frames, xhr, scripts})}), 2200);
</script>''').replace("TARGETS", json.dumps(targets)).encode("ascii")
            mime = "text/html; charset=utf-8"
        elif path == "/entity-denyallow/frame":
            host = parse_qs(urlsplit(self.path).query).get("host", [""])[0]
            body = ('<!doctype html><script>window.parent.postMessage(' +
                    json.dumps({"run": run, "host": host}) + ', "*");</script>').encode("ascii")
            mime = "text/html; charset=utf-8"
        elif path == "/entity-denyallow/xhr":
            body = b"allowed"
            with self.server.lock:
                self.record("GET", path, run, case, 200, len(body))
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers(); self.wfile.write(body); return
        elif path == "/entity-denyallow/script":
            body, mime = b"void 0;", "application/javascript"
        elif path == "/source-domain-test":
            body, mime = SOURCE_DOMAIN_PAGE.encode("utf-8"), "text/html; charset=utf-8"
        elif path in ("/source-domain/script.js", "/source-domain/control.js"):
            name = "script" if path.endswith("/script.js") else "control"
            body = f"marks[{json.dumps(name)}] = true;".encode("ascii")
            mime = "application/javascript"
        elif path == "/resource-type-test":
            body, mime = RESOURCE_TYPE_PAGE.encode("utf-8"), "text/html; charset=utf-8"
        elif path in ("/resource-type/blocked-css", "/resource-type/control-css"):
            name = "blocked-css" if path.endswith("blocked-css") else "control-css"
            body = f"#{name} {{ font-weight: bold !important; }}".encode("ascii")
            mime = "text/css"
        elif path in ("/resource-type/blocked-data", "/resource-type/control-data",
                      "/resource-type/negative-data"):
            kind = parse_qs(urlsplit(self.path).query).get("kind", [""])[0]
            if kind in ("scriptControl", "scriptNegativeControl"):
                body = f"marks[{json.dumps(kind)}] = {json.dumps(run)};".encode("ascii")
                mime = "application/javascript"
            else:
                body, mime = run.encode("ascii"), "text/plain"
        elif path == "/pattern-test":
            body = PATTERN_PAGE.replace("CASES", json.dumps(case["pattern_cases"])).encode("utf-8")
            mime = "text/html; charset=utf-8"
        elif path.startswith("/pattern/") or parse_qs(urlsplit(self.path).query).get("pattern"):
            item = next((item for item in case["pattern_cases"]
                         if urlsplit(item["url"]).netloc == self.headers.get("Host", "")
                         and urlsplit(item["url"]).path == path
                         and urlsplit(item["url"]).query == urlsplit(self.path).query), None)
            if item is None:
                self.send(404)
                return
            name = json.dumps(item["name"])
            if item["image"]:
                body, mime = pixel(), "image/png"
            else:
                script = f"marks[{name}] = {json.dumps(run)};"
                if item.get("trackScriptExecutions"):
                    script += f"scriptExecutions[{name}] = (scriptExecutions[{name}] || 0) + 1;"
                body, mime = script.encode("ascii"), "application/javascript"
        elif path == "/party-test":
            body, mime = PARTY_PAGE.encode("utf-8"), "text/html; charset=utf-8"
        elif path == "/frame-test":
            body, mime = FRAME_PAGE.encode("utf-8"), "text/html; charset=utf-8"
        elif path == "/large-cosmetic-scope":
            body = ('''<!doctype html><link rel="icon" href="data:,">
<div id="hidden" class="large-hidden">Hidden</div>
<div id="exception" class="large-exception">Exception</div>
<div id="over-limit" class="large-over-limit">Limit</div>
<script>
var run = new URLSearchParams(location.search).get("run");
setTimeout(function() {
  var result = {};
  ["hidden", "exception", "over-limit"].forEach(function(id) {
    var style = getComputedStyle(document.getElementById(id));
    result[id] = style.display === "none" || style.visibility === "hidden";
  });
  var request = new XMLHttpRequest();
  request.open("POST", "/result?run=" + run);
  request.send(JSON.stringify(result));
}, 1500);
</script>''').encode("utf-8")
            mime = "text/html; charset=utf-8"
        elif path == "/escaped-text-test":
            body = ('''<!doctype html><link rel="icon" href="data:,">
<div id="escaped" class="escaped&gt;">Advertisement</div>
<div id="control" class="escaped">Advertisement</div>
<script>
var run = new URLSearchParams(location.search).get("run");
setTimeout(function() {
  var result = {};
  ["escaped", "control"].forEach(function(id) {
    var style = getComputedStyle(document.getElementById(id));
    result[id] = style.display === "none" || style.visibility === "hidden";
  });
  var request = new XMLHttpRequest();
  request.open("POST", "/result?run=" + run);
  request.send(JSON.stringify(result));
}, 1500);
</script>''').encode("utf-8")
            mime = "text/html; charset=utf-8"
        elif path == "/text-removal-test":
            body = ('''<!doctype html><html><head><link rel="icon" href="data:,">
<style id="target">/* page-shell */</style><style id="control">/* ordinary */</style>
<script>
var run = new URLSearchParams(location.search).get("run");
setTimeout(function() {
  var result = {target: !!document.getElementById("target"), control: !!document.getElementById("control")};
  var request = new XMLHttpRequest();
  request.open("POST", "/result?run=" + run);
  request.send(JSON.stringify(result));
}, 1500);
</script></head><body></body></html>''').encode("utf-8")
            mime = "text/html; charset=utf-8"
        elif path == "/literal-patterns-test":
            requests = case["literal_pattern_requests"]
            body = ('<!doctype html><link rel="icon" href="data:,"><script>'
                    f'const requests={json.dumps(requests)}; const run={json.dumps(run)};'
                    'const result = {};'
                    'Promise.all(requests.map(item => new Promise(resolve => {'
                    'const script=document.createElement("script");'
                    'script.onload=() => { result[item.name]=true; resolve(); };'
                    'script.onerror=() => { result[item.name]=false; resolve(); };'
                    'script.src=item.url; document.head.appendChild(script);'
                    '}))).then(() => fetch("/result?run="+run, {method:"POST",body:JSON.stringify(result)}));'
                    '</script>').encode("ascii")
            mime = "text/html; charset=utf-8"
        elif any(urlsplit(item["url"]).path == path and urlsplit(item["url"]).query == urlsplit(self.path).query
                 for item in case.get("literal_pattern_requests", [])):
            body, mime = b"void 0;", "application/javascript"
        elif path == "/terminal-has-test":
            body = ('''<!doctype html><link rel="icon" href="data:,">
<div id="has-yes" class="terminal"><ul class="product"></ul></div>
<div id="has-no" class="terminal"><ul class="other"></ul></div>
<a id="last-yes" class="structural"><div>Other</div><div>Hide</div></a>
<a id="last-no" class="structural"><div>Hide</div><div>Other</div></a>
<div id="self-yes" class="self-text">Supported by</div>
<div id="self-child" class="self-text"><span>Supported by</span></div>
<div id="self-no" class="self-text">Ordinary</div>
<div id="nested-has-yes" class="css-one"><a><span>Sponsored</span></a></div>
<div id="nested-has-deep" class="css-one"><div><a><span>Sponsored</span></a></div></div>
<div id="nested-has-wrong" class="css-one"><a><span>Ordinary</span></a></div>
<div class="video-holder"><center><div id="implicit-yes">Advertisement</div><div id="implicit-no">Ordinary</div><div id="implicit-exception" class="implicit-exception">Advertisement</div></center><div id="implicit-sibling">Advertisement</div></div>
<div id="implicit-parent" class="video-holder">Advertisement<center><div id="implicit-deep"><span>Advertisement</span></div></center></div>
<div class="mixed"><div id="mixed-yes" class="item"><div class="goods"><span class="label">AD</span></div></div>
<div id="mixed-deep" class="item"><div><div class="goods"><span class="label">AD</span></div></div></div>
<div id="mixed-wrong" class="item"><div class="goods"><span class="label">Other</span></div></div></div>
<div id="mixed-boundary" class="crossing"><div class="goods container"><span class="label">AD</span></div></div>
<div id="has-both" class="has-pair"><i class="marker"></i><b class="label">Sponsored</b></div>
<div id="has-text-only" class="has-pair"><b class="label">Sponsored</b></div>
<div id="has-structure-only" class="has-pair"><i class="marker"></i><b class="label">Ordinary</b></div>
<div id="has-reverse" class="has-reverse"><i class="marker"></i><b class="label">Sponsored</b></div>
<div id="padded-text-split" class="padded-text"><a>Prefix Spon<span>sorisé</span>&#x200B;<span>&#xFEFF;</span></a></div>
<div id="padded-text-plain" class="padded-text"><a>Ad</a></div>
<div id="padded-text-tail" class="padded-text"><a>Sponsorisé&#x200B;<span> more</span></a></div>
<div id="padded-text-middle" class="padded-text"><a>Spon&#x200B;sorisé</a></div>
<div id="exact-text-split" class="exact-text"><a>An<span>ún</span>cio</a></div>
<div id="exact-text-ascii" class="exact-text"><a>Anuncio</a></div>
<div id="exact-text-short" class="exact-text"><a>広告</a></div>
<div id="exact-text-prefix" class="exact-text"><a>Prefix AD</a></div>
<div id="exact-text-newline" class="exact-text"><a>AD&#10;</a></div>
<div id="exact-text-class-near" class="exact-text"><a>Anáncio</a></div>
<section id="adjacent-outlet">
  <article id="adjacent-match" class="adjacent-card">
    <a class="link" data-ad><div class="frame"><div class="label">Anúncio</div></div></a>
  </article>
  <!-- The next element, rather than the next node, must match. -->
  <article class="adjacent-card"><a class="link">Regular listing</a></article>
  <article id="adjacent-far" class="adjacent-card">
    <a class="link" data-ad><div class="frame"><div class="label">AD</div></div></a>
  </article>
  <span>Separator</span>
  <article class="adjacent-card"><a class="link">Regular listing</a></article>
  <article id="adjacent-excluded" class="adjacent-card">
    <a class="link" data-ad><div class="frame"><div class="label">AD</div></div></a>
  </article>
  <article class="adjacent-card"><a class="link" data-ad>Ad sibling</a></article>
  <article id="adjacent-no-text" class="adjacent-card">
    <a class="link" data-ad><div class="frame"><div class="label">ordinary</div></div></a>
  </article>
  <article class="adjacent-card"><a class="link">Regular listing</a></article>
  <article id="adjacent-wrong-child" class="adjacent-card">
    <a class="link" data-ad><div class="frame"><div><div class="label">AD</div></div></div></a>
  </article>
  <article class="adjacent-card"><a class="link">Regular listing</a></article>
</section>
<script>
var run = new URLSearchParams(location.search).get("run");
setTimeout(function() {
  var result = {};
  ["padded-text-split", "padded-text-plain", "padded-text-tail", "padded-text-middle",
   "exact-text-split", "exact-text-ascii", "exact-text-short", "exact-text-prefix",
   "exact-text-newline", "exact-text-class-near", "adjacent-match", "adjacent-far", "adjacent-excluded",
   "adjacent-no-text", "adjacent-wrong-child", "has-both", "has-text-only", "has-structure-only", "has-reverse", "has-yes", "has-no", "last-yes", "last-no", "self-yes", "self-child", "self-no", "mixed-yes", "mixed-deep", "mixed-wrong", "mixed-boundary", "nested-has-yes", "nested-has-deep", "nested-has-wrong", "implicit-yes", "implicit-no", "implicit-exception", "implicit-sibling", "implicit-parent", "implicit-deep"].forEach(function(id) {
    var style = getComputedStyle(document.getElementById(id));
    result[id] = style.display === "none" || style.visibility === "hidden";
  });
  var request = new XMLHttpRequest();
  request.open("POST", "/result?run=" + run);
  request.send(JSON.stringify(result));
}, 1500);
</script>''').encode("utf-8")
            mime = "text/html; charset=utf-8"
        elif path == "/anchored-alternatives/page":
            body = '''<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">
<div id="english" class="probe"> Advertisement </div>
<div id="german" class="probe">&#160;Werbung&#160;</div>
<div id="split" class="probe">&#160;<span>广</span><span>告</span> </div>
<div id="early" class="probe">prefix Advertisement</div>
<div id="late" class="probe">Werbung suffix</div>
<div id="internal" class="probe">Adver tisement</div>
<div id="without-class">广告</div>
<script>setTimeout(function() {
  const result = {};
  ['english', 'german', 'split', 'early', 'late', 'internal', 'without-class'].forEach(function(id) {
    const style = getComputedStyle(document.getElementById(id));
    result[id] = style.display === 'none' || style.visibility === 'hidden';
  });
  fetch('/result' + location.search, {method: 'POST', body: JSON.stringify(result)});
}, 1000);</script>'''.encode('utf-8')
            mime = "text/html; charset=utf-8"
        elif path == "/matches-css-base/page":
            body = b'''<!doctype html><link rel="icon" href="data:,"><style>
.absolute {position:absolute} .relative {position:relative}
</style><div id="positive" class="position-probe absolute">a</div>
<div id="negative" class="position-probe relative">b</div>
<div id="exception" class="position-except absolute">c</div>
<div id="late" class="position-probe relative">d</div><div id="control">e</div>
<div id="visibility" style="visibility:visible">f</div>
<div id="opacity" style="opacity:0;position:relative;z-index:0">g</div>
<div id="z-index" style="position:relative;z-index:17">h</div>
<div id="background" style="background-image:linear-gradient(red, blue)">i</div>
<script>
const nativeStyle = window.getComputedStyle; let poisoned = 0;
window.getComputedStyle = function() { poisoned++; throw Error('page style'); };
CSSStyleDeclaration.prototype.getPropertyValue = function() { poisoned++; throw Error('page property'); };
function snapshot() { const result = {};
['positive','negative','exception','late','control','visibility','opacity','z-index','background'].forEach(id => {
  const style = nativeStyle.call(window, document.getElementById(id));
  result[id] = style.display === 'none' || style.visibility === 'hidden'; }); return result; }
setTimeout(() => { const first = snapshot(); document.getElementById('late').className = 'position-probe absolute';
  setTimeout(() => { const second = snapshot(); document.getElementById('control').setAttribute('data-rescan', '1');
    setTimeout(() => fetch('/result' + location.search, {
      method:'POST', body:JSON.stringify({first, second, third:snapshot(), poisoned})
    }), 700);
  }, 700);
}, 700);
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/matches-pseudo/page":
            body = br'''<!doctype html><link rel="icon" href="data:,"><style>
.before::before { content: "Sponsored"; } .after::after { content: "Advertisement"; }
.wrong::after { content: "Sponsored"; } .near::before { content: "Ordinary"; }
.mixed-prefix::before { content: "Advertising"; } .mixed-short::before { content: "Advertis"; }
.mixed-exact::before { content: "Werbung"; } .mixed-case::before { content: "werbung"; }
.mixed-chinese::before { content: "\5e7f\544a"; } .mixed-near::before { content: "Werbungen"; }
.mixed-after::after { content: "Werbung"; }
.legacy-content::before { content: "Advertis" "ing"; }
.other { color: red; }
</style><div id="before" class="probe before">x</div><div id="after" class="probe after">x</div>
<div id="wrong" class="probe wrong">x</div><div id="near" class="probe near">x</div><div id="control"
class="other">x</div>
<div id="mixed-prefix" class="mixed mixed-prefix">x</div><div id="mixed-short" class="mixed mixed-short">x</div>
<div id="mixed-exact" class="mixed mixed-exact">x</div><div id="mixed-case" class="mixed mixed-case">x</div>
<div id="mixed-chinese" class="mixed mixed-chinese">x</div><div id="mixed-near" class="mixed mixed-near">x</div>
<div id="mixed-after" class="mixed mixed-after">x</div><div id="mixed-late" class="mixed">x</div>
<div id="legacy-content" class="legacy-content">x</div>
<script>
setTimeout(() => document.getElementById('mixed-late').classList.add('mixed-chinese'), 400);
setTimeout(function() { const result = {};
['before','after','wrong','near','control','mixed-prefix','mixed-short','mixed-exact','mixed-case',
 'mixed-chinese','mixed-near','mixed-after','mixed-late','legacy-content'].forEach(function(id) {
const s = getComputedStyle(document.getElementById(id));
result[id] = s.display === 'none' || s.visibility === 'hidden'; });
fetch('/result' + location.search, {method:'POST', body:JSON.stringify(result)}); }, 1000);</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/matches-media/parent":
            body = b'''<!doctype html><link rel="icon" href="data:,"><iframe id="frame"
style="width:900px;height:120px"></iframe><script>
const run = new URLSearchParams(location.search).get('run'), frame = document.getElementById('frame');
frame.onload = function() {
  const states = [];
  function snapshot() { const doc = frame.contentDocument, result = {};
    ['slot', 'exception', 'control', 'malformed'].forEach(id => {
      const style = frame.contentWindow.getComputedStyle(doc.getElementById(id));
      result[id] = style.display === 'none' || style.visibility === 'hidden';
    }); return result; }
  setTimeout(function() { states.push(snapshot()); frame.style.width = '500px';
    setTimeout(function() { states.push(snapshot()); frame.style.width = '900px';
      setTimeout(function() { states.push(snapshot());
        fetch('/result?run=' + run, {method:'POST', body:JSON.stringify({states})});
      }, 500);
    }, 500);
  }, 500);
};
frame.src = '/matches-media/child?run=' + run;
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/matches-media/child":
            body = b'''<!doctype html><link rel="icon" href="data:,">
<div id="slot" class="slot">slot</div><div id="exception" class="except-slot">exception</div>
<div id="control" class="control">control</div><div id="malformed" class="malformed">malformed</div>'''
            mime = "text/html; charset=utf-8"
        elif path == "/matches-attr/page":
            body = b'''<!doctype html><link rel="icon" href="data:,">
<div id="any-match" data-trackid="">Match any value</div>
<div id="any-other" data-trackidx="value">Near name</div>
<button id="literal-match" data-token="approved">Match</button>
<button id="literal-near" data-token="unapproved">Near value</button>
<button id="split" data-token="other" data-other="approved">Split attributes</button>
<button id="regex-match" data-proof-id="ok7">Regex</button>
<button id="regex-near" data-proof-id="ok77">Regex near</button>
<p id="control" data-trackid="yes">Ordinary selector control</p>
<script>
setTimeout(function() {
  const result = {};
  ['any-match', 'any-other', 'literal-match', 'literal-near', 'split', 'regex-match', 'regex-near', 'control']
    .forEach(function(id) { const style = getComputedStyle(document.getElementById(id));
      result[id] = style.display === 'none' || style.visibility === 'hidden'; });
  fetch('/result' + location.search, {method: 'POST', body: JSON.stringify(result)});
}, 1000);
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/watch-attr-class/page":
            body = b'''<!doctype html><link rel="icon" href="data:,">
<button id="watch" class="pi-btn--play pi-btn is-locked">Watch</button>
<button id="unrelated" class="pi-btn--play is-locked">Unrelated</button>
<button id="ordinary" class="ordinary is-locked">Ordinary</button>
<button id="malformed" class="malformed is-locked">Malformed</button>
<script>
const ids = ["watch", "unrelated", "ordinary", "malformed"];
const snapshot = () => ids.map(id => document.getElementById(id).classList.contains("is-locked"));
setTimeout(() => {
  const initial = snapshot();
  const button = document.getElementById("watch");
  button.classList.add("is-locked");
  button.disabled = true;
  setTimeout(() => {
    const after = snapshot();
    fetch('/result' + location.search, {method: 'POST',
      body: JSON.stringify({initial, after, disabled: button.disabled})});
  }, 500);
}, 1000);
</script>'''
            mime = "text/html; charset=utf-8"
        elif path.startswith("/matches-path/"):
            body = b'''<!doctype html><link rel="icon" href="data:,">
<div id="shop" class="path-shop">Shop</div>
<div id="not-fanza" class="path-not-fanza">Other</div>
<div id="escaped" class="path-escaped">Escaped</div>
<div id="control" class="path-control">Control</div>
<section id="chain"><div class="c-section-title-button"><a href="/fanza/card">Match</a></div></section>
<section id="chain-near">
  <div class="c-section-title-button"><div><a href="/fanza/card">Too deep</a></div></div>
</section>
<section id="chain-wrong">
  <div class="c-section-title-button"><a href="/other/card">Wrong attribute</a></div>
</section>
<div id="card" class="p-image-cards__item"><a class="gtm-event-click">Match</a></div>
<div id="card-near" class="p-image-cards__item"><div><a class="gtm-event-click">Too deep</a></div></div>
<div id="late" class="p-image-cards__item"><a>Matches after mutation</a></div>
<div id="positive" class="positive-path"><span class="target">Positive path</span></div>
<script>
function snapshot() {
  const page = {};
  ['shop', 'not-fanza', 'escaped', 'control', 'chain', 'chain-near', 'chain-wrong',
   'card', 'card-near', 'late', 'positive'].forEach(function(id) {
    const style = getComputedStyle(document.getElementById(id));
    page[id] = style.display === 'none' || style.visibility === 'hidden';
  });
  return page;
}
setTimeout(function() {
  const initial = snapshot();
  document.getElementById('late').firstElementChild.className = 'gtm-event-click';
  setTimeout(function() {
    fetch('/result' + location.search, {method: 'POST', body: JSON.stringify({initial, after: snapshot()})});
  }, 500);
}, 1000);
</script>'''
            mime = "text/html; charset=utf-8"
        elif path == "/procedural-relations-test":
            body, mime = PROCEDURAL_RELATIONS_PAGE.encode("utf-8"), "text/html; charset=utf-8"
        elif path == "/procedural-text-test":
            body, mime = PROCEDURAL_TEXT_PAGE.encode("utf-8"), "text/html; charset=utf-8"
        elif path == "/cosmetic-entity-test":
            body, mime = COSMETIC_ENTITY_PAGE.encode("utf-8"), "text/html; charset=utf-8"
        elif path == "/cosmetic-test":
            body, mime = COSMETIC_PAGE.encode("utf-8"), "text/html; charset=utf-8"
        elif path == "/page-ad-manager/view":
            body, mime = STYLESHEET_PAGE.encode("utf-8"), "text/html; charset=utf-8"
        elif path == "/asset-ad-manager/style.css":
            body, mime = b"#css-target { color: rgb(17, 34, 51); }", "text/css"
        elif path == "/asset-ad-manager/frame":
            body = ("<!doctype html><meta charset=utf-8><script>"
                    f"parent.postMessage({{name:'stylesheet-frame',run:{json.dumps(run)}}},'*');"
                    "</script>").encode("utf-8")
            mime = "text/html; charset=utf-8"
        elif path in ("/asset-ad-manager/script.js", "/stylesheet-control.js"):
            name = "script" if path == "/asset-ad-manager/script.js" else "control"
            body = f"marks[{json.dumps(name)}] = {json.dumps(run)};".encode("ascii")
            mime = "application/javascript"
        elif path == "/asset-ad-manager/pixel.png":
            body, mime = pixel(), "image/png"
        elif path in ("/frame-match", "/frame-control"):
            name = json.dumps(path.removeprefix("/frame-"))
            body = ("<!doctype html><meta charset=utf-8><script>"
                    f"parent.postMessage({{name:{name},run:{json.dumps(run)}}},'*');"
                    "</script>").encode("utf-8")
            mime = "text/html; charset=utf-8"
        elif path == "/frame-script.js":
            body = f"marks.script = {json.dumps(run)};".encode("ascii")
            mime = "application/javascript"
        elif path == "/frame-pixel.png":
            body, mime = pixel(), "image/png"
        elif path.startswith("/party-") and path.endswith(".js") and path[7:-3] in PARTY_NAMES:
            name = json.dumps(path[7:-3])
            body = f"marks[{name}] = {json.dumps(run)};".encode("ascii")
            mime = "application/javascript"
        elif path == "/promo/pixel.png":
            body, mime = pixel(), "image/png"
        elif path in RESOURCES:
            name = json.dumps(RESOURCES[path])
            body = f"marks[{name}] = {json.dumps(run)};".encode("ascii")
            mime = "application/javascript"
        else:
            self.send(404)
            return

        with self.server.lock:
            if path in ("/test", "/party-test", "/frame-test", "/page-ad-manager/view", "/cosmetic-test") and case["html_at"] is None:
                case["html_at"] = time.perf_counter()
            self.record("GET", path, run, case, 200, len(body))
        self.send(200, body, mime, "unsafe-url" if path == "/source-domain-test" else None)

    def send_method_control(self, path, run, case):
        if case is None or not path.startswith("/method-filter/"):
            self.send(404)
            return
        with self.server.lock:
            self.record(self.command, path, run, case, 204, 0)
        self.send(204)

    def do_BREW(self):
        self.send_method_control(*self.route())

    def do_HEAD(self):
        path, run, case = self.route()
        if case is not None and path == f"/implicit-query/{run}/head":
            with self.server.lock:
                self.record("HEAD", path, run, case, 200, 0)
            self.send_response(200)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if path.startswith("/method-filter/"):
            self.send_method_control(path, run, case)
            return
        if case is None or path != "/scriptlet-fetch/head":
            self.send(404)
            return
        with self.server.lock:
            self.record("HEAD", path, run, case, 200, 0)
        self.send_response(200)
        self.send_header("Content-Length", "13")
        self.end_headers()

    def do_POST(self):
        path, run, case = self.route()
        length = int(self.headers.get("Content-Length", "0"))
        if length == 0 and path.startswith("/method-filter/"):
            self.send_method_control(path, run, case)
            return
        if case is not None and path == "/scriptlet-xhr/ad" and length == 0:
            body = b"xhr server response"
            with self.server.lock:
                self.record("POST", path, run, case, 200, len(body))
            self.send(200, body)
            return
        if case is not None and path == "/csp-report/submit" and 0 < length <= 8192:
            report = json.loads(self.rfile.read(length))
            if not isinstance(report.get("csp-report"), dict):
                self.send(400)
                return
            with self.server.lock:
                self.record("POST", path, run, case, 204, length)
            self.send(204)
            return
        if case is not None and path == "/ping-resource/asset" and 0 < length <= 4096:
            self.rfile.read(length)
            with self.server.lock:
                self.record("POST", path, run, case, 204, length)
            self.send(204)
            return
        if case is not None and path == f"/implicit-query/{run}/post" and length == len(b"payload-427"):
            received = self.rfile.read(length)
            if received != b"payload-427":
                self.send(400)
                return
            body = urlsplit(self.path).query.encode("ascii")
            with self.server.lock:
                self.record("POST", path, run, case, 200, len(received))
                case["implicit_query_post_body"] = received.decode("ascii")
            self.send(200, body)
            return
        if case is not None and path == f"/query-prune/{run}/post" and length == 1:
            if self.rfile.read(length) != b"x":
                self.send(400)
                return
            body = urlsplit(self.path).query.encode("ascii")
            with self.server.lock:
                self.record("POST", path, run, case, 200, len(body))
            self.send(200, body)
            return
        report_limit = 4096
        if case is not None and case["label"] == "json-response-prune" and path == "/json-response/report":
            # Preserve the oversize control's complete raw, clone, and parsed representations.
            report_limit = 128 * 1024
        elif case is not None and case.get("response_text") and path == "/result":
            # Keep exact Fetch, clone and XHR bytes for the text predicate controls.
            report_limit = 16 * 1024
        elif path not in ("/result", "/cosmetic-observation", "/popup27-seen"):
            self.send(404)
            return
        if case is None or not 0 < length <= report_limit:
            self.send(404)
            return
        result = json.loads(self.rfile.read(length))
        with self.server.lock:
            self.record("POST", path, run, case, 200, length)
            if path == "/popup27-seen":
                case["popup27_seen"].append(result)
                self.send(200)
                return
            if path == "/cosmetic-observation":
                case["cosmetic_observations"][result["index"]] = result["page"]
                if "details" in result:
                    case["cosmetic_details"][result["index"]] = result["details"]
                self.send(200)
                return
            if case["result"] is not None:
                self.send(409)
                return
            case["result"] = result
            case["result_at"] = time.perf_counter()
            case["ready"].set()
        self.send(200)


class Browser:
    def __init__(self, executable, profile, url):
        self.profile = profile
        self.started = time.perf_counter()
        self.process = subprocess.Popen(
            [str(executable), "-no-remote", "-profile", str(profile), url])
        self.graceful = None
        self.close_message = ""

    def close(self):
        process = self.process
        if process.poll() is not None:
            self.graceful = process.returncode == 0
            return

        try:
            self.close_message = self.request_close()
        except (OSError, subprocess.SubprocessError) as error:
            self.close_message = str(error)
        finally:
            try:
                self.graceful = process.wait(timeout=10) == 0
            except subprocess.TimeoutExpired:
                self.graceful = False
                process.kill()
                process.wait()

    def request_close(self):
        if WINDOWS:
            # The HTML may arrive before Windows exposes the main window.
            command = (
                f"$browser = Get-Process -Id {self.process.pid} -ErrorAction SilentlyContinue; "
                "for ($i = 0; $browser -and !$browser.HasExited -and $i -lt 25; $i++) { "
                "$browser.Refresh(); if ($browser.CloseMainWindow()) { exit 0 }; "
                "Start-Sleep -Milliseconds 200 }"
            )
            subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive",
                            "-Command", command], check=True, timeout=8)
            return "Windows close request sent"

        if MACOS:
            # Target only the browser process created for this profile.
            command = (
                'ObjC.import("AppKit"); '
                f'const browser = $.NSRunningApplication.runningApplicationWithProcessIdentifier({self.process.pid}); '
                'if (!browser.terminate) throw Error("Pale Moon did not accept the quit request");'
            )
            subprocess.run(["osascript", "-l", "JavaScript", "-e", command], check=True, timeout=8)
            return "macOS close request sent"

        # Send an EWMH close request only to a window owned by this process.
        close_error = ""
        for _ in range(25):
            if self.process.poll() is not None:
                return ""
            try:
                scan = subprocess.run(["wmctrl", "-lp"], capture_output=True,
                                      text=True, check=True, timeout=2)
                for entry in scan.stdout.splitlines():
                    window, _, pid, *_ = entry.split(maxsplit=4)
                    if pid == str(self.process.pid):
                        subprocess.run(["wmctrl", "-ic", window], check=True, timeout=2)
                        return window
                close_error = ""
            except subprocess.CalledProcessError as error:
                # The window manager can fail a request while updating its window list.
                close_error = str(error)
            time.sleep(0.2)
        return close_error or "Window not found"


def create_profile(base, name):
    profile = base / name
    profile.mkdir()
    (profile / "user.js").write_text("""
user_pref("extensions.dromyuq.testDiagnostics", true);
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.tabs.warnOnClose", false);
user_pref("browser.warnOnQuit", false);
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("app.update.enabled", false);
user_pref("extensions.update.enabled", false);
user_pref("browser.pagethumbnails.capturing_disabled", true);
""", encoding="utf-8")
    return profile


def stage(profile, package, slot="dromyuq-test"):
    # UXP's XPI staging migrator reads this archive and honors em:unpack.
    incoming = profile / "extensions" / "staged-xpis" / slot
    incoming.mkdir(parents=True)
    shutil.copyfile(package, incoming / package.name)


def package_parts(path):
    with zipfile.ZipFile(path) as package:
        native = [name for name in package.namelist() if name.split("/")[-1] == NATIVE_ENTRY]
        if len(native) != 1:
            raise RuntimeError(f"Expected one native library in {path.name}")
        return {name: hashlib.sha256(package.read(name)).hexdigest()
                for name in ("install.rdf", "bootstrap.js", native[0])}

def installed_parts(profile, expected):
    installed = profile / "extensions" / ADDON
    actual = {name: sha(installed / name) for name in expected}
    if actual != expected:
        raise RuntimeError("Installed extension contents differ from the selected package")
    return {"path": str(installed), "files": actual}

def diagnostic_lines(profile):
    path = profile / "dromyuq-diagnostics.log"
    return path.read_text(encoding="utf-8", errors="replace").splitlines() if path.exists() else []


def wait_diagnostic(browser, start, prefix, timeout):
    end = time.monotonic() + timeout
    while time.monotonic() < end and browser.process.poll() is None:
        lines = diagnostic_lines(browser.profile)
        for index, line in enumerate(lines[start:], start):
            if line.startswith(prefix):
                return index
        time.sleep(0.1)
    raise RuntimeError(f"Missing browser diagnostic {prefix!r} in {browser.profile}")


def check_run(stand, run, browser, offset, expected, report, timeout, decisions=None):
    case = stand.runs[run]
    deadline = time.monotonic() + timeout
    while not case["ready"].wait(0.2):
        if browser.process.poll() is not None or time.monotonic() >= deadline:
            raise RuntimeError(f"No page result for {case['label']} ({run})")
    result = case["result"]
    with stand.lock:
        events = list(case["requests"])

    native = diagnostic_lines(browser.profile)[offset:]
    seen = Counter(event["path"] for event in events if event["method"] == "GET")
    wanted = Counter({"/test": 1})
    want_native = Counter()
    filtering = expected is not None
    blocked, exception = expected if filtering else (set(), False)
    errors = []

    for path, name in RESOURCES.items():
        allowed = name not in blocked
        page = result.get(name, {})
        if allowed:
            wanted[path] += 1
        if page.get("loaded") is not allowed:
            errors.append(f"{name} load should be {allowed}")
        if name != "pixel" and page.get("executed") is not allowed:
            errors.append(f"{name} execution should be {allowed}")
        if name == "pixel" and (page.get("width"), page.get("height")) != (1, 1):
            errors.append("pixel did not decode to 1x1")
        if filtering:
            decision, line = (1, 1) if not allowed else (0, 0)
            if exception and name == "ok":
                decision, line = 2, 2
            if decisions is not None:
                decision, line = decisions[name]
            want_native[(3 if name == "pixel" else 2, 0, decision, line)] += 1

    actual_native = Counter(tuple(map(int, match.groups())) for line in native
                            if (match := re.fullmatch(
                                r"match type=(\d+) status=(-?\d+) decision=(\d+) line=(\d+)", line)))
    # Pale Moon can load tab icons while the fixture's allowed image is active.
    # Keep one required no-match image decision, and all other diagnostics.
    allowed_image = (3, 0, 0, 0)
    if 0 < want_native[allowed_image] < actual_native[allowed_image]:
        actual_native[allowed_image] = want_native[allowed_image]
    if seen != wanted or any(event["status"] != 200 or event["bytes"] == 0 for event in events):
        errors.append(f"HTTP counts/status differ from {dict(wanted)}")
    if actual_native != want_native or "channel error" in native:
        errors.append(f"Native counts differ from {dict(want_native)}")

    row = {
        "scenario": case["label"], "run": run, "pid": browser.process.pid,
        "profile": str(browser.profile), "get_counts": dict(seen),
        "native_log": native, "page": result, "errors": errors,
        "spawn_to_html_ms": round((case["html_at"] - browser.started) * 1000, 2),
        "spawn_to_result_ms": round((case["result_at"] - browser.started) * 1000, 2),
    }
    report["scenarios"].append(row)
    print(case["label"] + (": passed" if not errors else ": " + "; ".join(errors)),
          flush=True)
    if errors:
        raise RuntimeError(f"Failed {case['label']}: {'; '.join(errors)}")
    return row


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def browser_info(path):
    with path.open("rb") as binary:
        header = binary.read(20)
        if WINDOWS:
            binary.seek(0x3C)
            offset, = struct.unpack("<I", binary.read(4))
            binary.seek(offset)
            signature, machine = struct.unpack("<4sH", binary.read(6))
            machines = {0x8664: "AMD64", 0xAA64: "ARM64"}
            architecture = machines.get(machine) if signature == b"PE\0\0" else None
        elif MACOS:
            # Thin 64-bit Mach-O. Universal binaries require explicit slice selection.
            if header[:4] == b"\xcf\xfa\xed\xfe":
                cpu, = struct.unpack("<I", header[4:8])
                architecture = {0x01000007: "AMD64", 0x0100000C: "ARM64"}.get(cpu)
            else:
                architecture = None
        else:
            if header.startswith(b"\x7fELF\x02\x01"):
                machine, = struct.unpack("<H", header[18:20])
                architecture = {0x3E: "AMD64", 0xB7: "ARM64"}.get(machine)
            else:
                architecture = None
    if not architecture:
        raise RuntimeError("The browser executable has an unsupported platform or architecture.")
    ini_path = path.parent / "application.ini"
    if MACOS and not ini_path.is_file():
        ini_path = path.parent.parent / "Resources" / "application.ini"
    ini = ini_path.read_text(encoding="utf-8")
    fields = dict(re.findall(r"^(Version|BuildID|ID)=(.+)$", ini, re.MULTILINE))
    return {**fields, "machine": architecture, "sha256": sha(path), "executable": str(path)}


def without_library(source, destination):
    with zipfile.ZipFile(source) as package, zipfile.ZipFile(destination, "x") as broken:
        for entry in package.infolist():
            if entry.filename != NATIVE_ENTRY:
                broken.writestr(entry, package.read(entry))


def read_status_probe(browser, timeout, filename="status-probe.json"):
    path = browser.profile / filename
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline and browser.process.poll() is None:
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (FileNotFoundError, json.JSONDecodeError):
            time.sleep(0.1)
    raise RuntimeError(f"No {filename} from the status dialog in {browser.profile}")


def check_status_dialogs(args, profile_root, report):
    fixture = Path(__file__).with_name("status-probe")
    probe = args.evidence / "status-probe.xpi"
    with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
        for name in ("install.rdf", "bootstrap.js"):
            package.write(fixture / name, name)

    loaded = ("Active", "Loaded", "", True)
    disabled = ("Inactive", "Not loaded", "DromYuq is disabled.", False)
    cases = (
        ("missing-rules", None, [("Active", "No rules file", "", True)]),
        ("empty-rules", "", [("Active", "Empty file", "", True)]),
        ("loaded-rules", BOTH_RULES, [loaded, disabled, loaded]),
        ("empty-dynamic-rules", BOTH_RULES, [loaded, disabled, loaded]),
        ("invalid-rules", BLOCK_RULE + "/bad/$unknown",
         [("Inactive", "Load failed", "Invalid rule at line 2.", True)]),
        ("oversized-rules", "!" * (64 * 1024 + 1),
         [("Inactive", "Load failed", "Rules file exceeds 64 KiB.", True)]),
        ("missing-native-library", BOTH_RULES,
         [("Inactive", "Not loaded", "Installed native library is missing.", False)]),
    )
    for name, rules, expected in cases:
        profile = create_profile(profile_root, "status-" + name)
        xpi = (args.evidence / "negative-missing-library.xpi"
               if name == "missing-native-library" else args.xpi)
        stage(profile, xpi)
        stage(profile, probe, "dromyuq-status-probe")
        if rules is not None:
            (profile / "dromyuq-rules.txt").write_text(rules, encoding="utf-8")
        if name == "empty-dynamic-rules":
            (profile / "dromyuq-dynamic-rules.txt").write_text("", encoding="utf-8")

        browser = Browser(args.browser, profile, "about:blank")
        errors = []
        row = {"scenario": name, "pid": browser.process.pid, "errors": errors}
        report["status_dialogs"].append(row)
        try:
            result = read_status_probe(browser, args.timeout)
            row["dialog"] = result
            if "error" in result:
                errors.append(result["error"])
                errors.extend(result.get("scriptErrors", []))
            else:
                if name == "loaded-rules":
                    row["installed"] = installed_parts(profile, package_parts(xpi))
                actual = [status_values(entry) for entry in result["snapshots"]]
                if actual != expected:
                    errors.append(f"Expected {expected!r}, got {actual!r}")
                if name in ("loaded-rules", "empty-dynamic-rules"):
                    expected_dynamic = "Empty file" if name == "empty-dynamic-rules" else "No rules file"
                    if result["snapshots"][0]["dynamicRules"] != expected_dynamic:
                        errors.append(f"Expected dynamic status {expected_dynamic!r}")
        except (OSError, RuntimeError) as error:
            errors.append(str(error))
        finally:
            browser.close()
            row["graceful_exit"] = browser.graceful
            if not browser.graceful:
                errors.append("Browser did not exit normally: " + browser.close_message)

        detail = "; ".join(errors) if errors else "passed"
        print(f"Status dialog {name}: {detail}", flush=True)


    return probe


def status_values(entry):
    return entry["filtering"], entry["rules"], entry["detail"], entry["reloadEnabled"]


def require_status(result, expected):
    if "error" in result:
        raise RuntimeError(result["error"])
    if status_values(result) != expected:
        raise RuntimeError(f"Expected status {expected!r}, got {status_values(result)!r}")


def check_static_cosmetic_exceptions(args, stand, profile_root, probe, report):
    profile = create_profile(profile_root, "static-cosmetic-exceptions")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", "site.dromyuq.test");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    port = stand.server_port
    anchor = f"||site.dromyuq.test:{port}/cosmetic-exception/"
    rules = ("##.generic-ad\nsite.dromyuq.test##.scoped-ad\n##.except-ad\n"
             "site.dromyuq.test#@#.except-ad\n" +
             "@@" + anchor + "generic^$generichide\n" +
             "@@" + anchor + "specific^$specifichide\n" +
             "@@" + anchor + "all^$elemhide\n" +
             "/cosmetic-exception/network.js$script\n")
    (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
    row = {"scenario": "static-cosmetic-exceptions", "scenarios": [], "errors": []}
    report["static_cosmetic_exceptions"] = row
    generic = {"generic": False, "scoped": True, "exception": False}
    specific = {"generic": True, "scoped": False, "exception": False}
    both = {"generic": False, "scoped": False, "exception": False}
    control = {"generic": True, "scoped": True, "exception": False}

    def page(run, path, frame=False):
        suffix = "&frame=1" if frame else ""
        return f"http://site.dromyuq.test:{port}/cosmetic-exception/{path}?run={run}{suffix}"

    def check(browser, run, label, path, top, child=None):
        case = stand.runs[run]
        deadline = time.monotonic() + args.timeout
        while not case["ready"].wait(0.2):
            if browser.process.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError(f"No static cosmetic exception result for {label}")
        with stand.lock:
            events = list(case["requests"])
        wanted = Counter({f"/cosmetic-exception/{path}": 1})
        if child is not None:
            wanted["/cosmetic-exception/specific"] += 1
        gets = Counter(event["path"] for event in events if event["method"] == "GET")
        if gets != wanted or any(event["status"] != 200 or event["bytes"] == 0 for event in events):
            raise RuntimeError(f"{label}: unexpected HTTP requests {dict(gets)!r}")
        expected = {"top": top, "frame": child, "network": "blocked"}
        if case["result"] != expected:
            raise RuntimeError(f"{label}: expected {expected!r}, got {case['result']!r}")
        row["scenarios"].append({"scenario": label, "run": run, "pid": browser.process.pid,
                                 "document_url": page(run, path, child is not None),
                                 "http": events, "page": case["result"], "errors": []})

    initial = stand.new_run("static-generichide")
    browser = Browser(args.browser, profile, page(initial, "generic"))
    row["pid"] = browser.process.pid
    try:
        status = read_status_probe(browser, args.timeout)
        if "error" in status:
            raise RuntimeError(status["error"])
        row["status"] = status
        if status["import"]["imported"] != "8 active rules" or status["import"]["skipped"] != "0":
            raise RuntimeError(f"Unexpected cosmetic exception import status: {status!r}")
        check(browser, initial, "generichide", "generic", generic)
        current = initial
        cases = (("control-after-generic", "control", control, None),
                 ("specifichide", "specific", specific, None),
                 ("control-after-specific", "control", control, None),
                 ("elemhide", "all", both, None),
                 ("control-after-elemhide", "control", control, None),
                 ("frame-own-url", "generic", generic, specific))
        for label, path, top, child in cases:
            following = stand.new_run(label)
            with stand.lock:
                stand.runs[current]["next"] = page(following, path, child is not None)
            check(browser, following, label, path, top, child)
            current = following
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        try:
            (profile / "import-stop").touch()
            done = read_status_probe(browser, 2, "import-done.json")
            if "error" in done:
                row["errors"].append(done["error"])
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")


def check_cosmetic_site_switch(args, stand, profile_root, probe, report):
    profile = create_profile(profile_root, "cosmetic-site-switch")
    hosts = ("other.test", "site.dromyuq.test", "child.site.dromyuq.test",
             "exact.site.dromyuq.test", "nested.exact.site.dromyuq.test", "frame.other.test")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", "' + ",".join(hosts) + '");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "reload-probe").touch()
    (profile / "dromyuq-rules.txt").write_text("/switch/network.js$script\n", encoding="utf-8")
    (profile / "dromyuq-imported-filters.txt").write_text("##.switch-ad\n", encoding="utf-8")
    rules = profile / "dromyuq-dynamic-rules.txt"
    rules.write_text("no-cosmetic-filtering: * on\n"
                     "no-cosmetic-filtering: site.dromyuq.test off\n"
                     "no-cosmetic-filtering: exact.site.dromyuq.test true\n"
                     "no-cosmetic-filtering: nested.exact.site.dromyuq.test false\n", encoding="utf-8")
    row = {"scenario": "cosmetic-site-switch", "snapshots": [], "status": [], "errors": []}
    report["cosmetic_site_switch"] = row

    def page(run, host):
        return f"http://{host}:{stand.server_port}/switch-test?run={run}"

    def validate(browser, run, label, host, hidden, index=0):
        case = stand.runs[run]
        if index:
            with stand.lock:
                case["cosmetic_command"] = {"index": index}
        deadline = time.monotonic() + args.timeout
        while time.monotonic() < deadline and browser.process.poll() is None:
            with stand.lock:
                result = case["cosmetic_observations"].get(index) if index else case["result"]
                events = list(case["requests"])
            if result is not None:
                break
            time.sleep(0.1)
        else:
            raise RuntimeError(f"No cosmetic switch snapshot for {label}")
        expected = {"topHidden": hidden, "frameHidden": hidden, "network": "blocked"}
        if result != expected:
            raise RuntimeError(f"{label}: expected {expected!r}, got {result!r}")
        gets = Counter((event["path"], event["host"]) for event in events if event["method"] == "GET")
        wanted = Counter({("/switch-test", f"{host}:{stand.server_port}"): 1,
                          ("/switch-frame", f"frame.other.test:{stand.server_port}"): 1})
        if gets != wanted or any(event["status"] != 200 or event["bytes"] == 0 for event in events):
            raise RuntimeError(f"{label}: unexpected HTTP requests {dict(gets)!r}")
        row["snapshots"].append({"scenario": label, "host": host, "run": run,
                                 "pid": browser.process.pid, "page": result, "http": events, "errors": []})

    current = stand.new_run("cosmetic-switch-wildcard")
    browser = Browser(args.browser, profile, page(current, hosts[0]))
    row["pid"] = browser.process.pid
    try:
        initial = read_status_probe(browser, args.timeout)
        if "error" in initial:
            raise RuntimeError(initial["error"])
        row["status"].append(initial["snapshots"][0])
        if row["status"][0]["dynamicRules"] != "Loaded":
            raise RuntimeError(f"Unexpected dynamic status: {row['status'][0]!r}")
        validate(browser, current, "wildcard-on", hosts[0], False)
        for host, hidden, label in ((hosts[1], True, "parent-off"),
                                    (hosts[2], True, "inherited-off"),
                                    (hosts[3], False, "exact-true"),
                                    (hosts[4], True, "nested-false")):
            following = stand.new_run(label)
            with stand.lock:
                stand.runs[current]["next"] = page(following, host)
            validate(browser, following, label, host, hidden)
            current = following
        rules.write_text("no-cosmetic-filtering: * off\n"
                         "no-cosmetic-filtering: nested.exact.site.dromyuq.test on\n", encoding="utf-8")
        (profile / "reload-1.go").touch()
        status = read_status_probe(browser, args.timeout, "reload-1.json")
        row["status"].append(status)
        if status["dynamicRules"] != "Loaded":
            raise RuntimeError(f"Cosmetic switch reload failed: {status!r}")
        validate(browser, current, "live-after-reload", hosts[4], False, 1)
        rules.write_text("no-cosmetic-filtering: * off\ninvalid\n", encoding="utf-8")
        (profile / "reload-2.go").touch()
        status = read_status_probe(browser, args.timeout, "reload-2.json")
        row["status"].append(status)
        if (status["dynamicRules"] != "Previous rules kept" or
                status["dynamicDetail"] != "Invalid dynamic rule at line 2."):
            raise RuntimeError(f"Unexpected rejected switch reload: {status!r}")
        validate(browser, current, "live-after-invalid", hosts[4], False, 2)
        following = stand.new_run("wildcard-off-retained")
        with stand.lock:
            stand.runs[current]["next"] = page(following, hosts[0])
        validate(browser, following, "wildcard-off-retained", hosts[0], True)
        current = following
        following = stand.new_run("switch-before-removal")
        with stand.lock:
            stand.runs[current]["next"] = page(following, hosts[4])
        validate(browser, following, "before-removal", hosts[4], False)
        rules.unlink()
        (profile / "reload-3.go").touch()
        status = read_status_probe(browser, args.timeout, "reload-3.json")
        row["status"].append(status)
        if status["dynamicRules"] != "No rules file":
            raise RuntimeError(f"Unexpected status after switch file removal: {status!r}")
        validate(browser, following, "live-after-removal", hosts[4], True, 1)
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        try:
            (profile / "reload-stop").touch()
            done = read_status_probe(browser, 2, "reload-done.json")
            if "error" in done:
                row["errors"].append(done["error"])
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")


def validate_cosmetic_visit(events, run, address, path, label):
    requests = Counter((event["method"], event["path"]) for event in events)
    # Pale Moon can retry a successful transfer before executing the document.
    visits = requests.pop(("GET", path), 0)
    if not visits or requests != {("POST", "/result"): 1}:
        raise RuntimeError(f"{label}: document GETs={visits}, remaining requests={dict(requests)}")
    if any(event["host"] != address or event["query"] != f"run={run}" or
           event["status"] != 200 or event["bytes"] == 0 for event in events):
        raise RuntimeError(f"{label}: unexpected request identity or response")


def check_cosmetic_entities(args, stand, profile_root, probe, report):
    profile = create_profile(profile_root, "cosmetic-entities")
    aliases = ("example.com", "example.co.uk", "sub.example.com",
               "sub.example.co.uk", "notexample.com", "other.test")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", "' + ",".join(aliases) + '");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    rules = ("example.*##.positive\n"
             "~example.*##.negative\n"
             "example.*,other.test##.mixed\n"
             "sub.example.*##.subentity\n"
             "##.exception\n"
             "example.*#@#.exception\n")
    (profile / "import-1.txt").write_text(rules, encoding="utf-8")
    row = {"scenario": "cosmetic-entities", "snapshots": [], "errors": [],
           "oracle": {"rules": rules, "selectors": [".positive", ".negative", ".mixed",
                                                        ".subentity", ".exception", ".control"]}}
    report["cosmetic_entities"] = row
    port = stand.server_port
    hosts = ("example.com", "example.co.uk", "sub.example.com", "sub.example.co.uk",
             "notexample.com", "other.test", "127.0.0.1")

    def wanted(host, active):
        entity = host in hosts[:4]
        subentity = host in hosts[2:4]
        return {"positive": active and entity, "negative": active and not entity,
                "mixed": active and (entity or host == "other.test"),
                "subentity": active and subentity, "exception": active and not entity,
                "control": False}

    def validate(browser, run, host, active, label):
        case = stand.runs[run]
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError(f"No entity page result for {label}")
        with stand.lock:
            events = list(case["requests"])
        validate_cosmetic_visit(events, run, f"{host}:{port}", "/cosmetic-entity-test", label)
        expected = wanted(host, active)
        if case["result"] != expected:
            raise RuntimeError(f"{label}: expected {expected!r}, got {case['result']!r}")
        row["snapshots"].append({"scenario": label, "host": host, "run": run,
                                 "pid": browser.process.pid, "active": active,
                                 "page": case["result"], "http": events})

    initial = stand.new_run("entity-baseline")
    browser = Browser(args.browser, profile,
                      f"http://example.com:{port}/cosmetic-entity-test?run={initial}")
    row["pid"] = browser.process.pid
    try:
        ready = read_status_probe(browser, args.timeout)
        if "error" in ready:
            raise RuntimeError(ready["error"])
        validate(browser, initial, hosts[0], False, "baseline")
        (profile / "import-1.go").touch()
        status = read_status_probe(browser, args.timeout, "import-1.json")
        row["status"] = status
        if status["imported"] != "6 active rules" or status["skipped"] != "0":
            raise RuntimeError(f"Unexpected entity import: {status!r}")
        current = initial
        for host in hosts:
            following = stand.new_run("entity-" + host)
            with stand.lock:
                stand.runs[current]["next"] = f"http://{host}:{port}/cosmetic-entity-test?run={following}"
            validate(browser, following, host, True, host)
            current = following
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        try:
            (profile / "import-stop").touch()
            done = read_status_probe(browser, 2, "import-done.json")
            if "error" in done:
                row["errors"].append(done["error"])
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")


def check_html_entity_script_text(args, stand, profile_root, report, extended=True):
    row = report["html_entity_script_text"] = {"scenarios": [], "errors": []}
    rules = ("dromyuq.*,alias-site.*##^script:has-text(self == top)\n"
             "except.dromyuq.test#@#^script:has-text(self == top)\n"
             "space.dromyuq.test#@#^script:has-text(self==top)\n")
    cases = (
        ("original", "site.notdromyuq.co.uk", False),
        ("entity", "site.dromyuq.co.uk", True),
        ("second-entity", "alias-site.test", True),
        ("exact-exception", "except.dromyuq.test", False),
        ("distinct-space", "space.dromyuq.test", True),
        ("cacheable", "site.dromyuq.test", False),
        ("unknown-body", "site.dromyuq.test", False),
    )
    for label, host, removes in cases:
        if not extended and label not in ("entity", "exact-exception"):
            continue
        profile = create_profile(profile_root, "html-entity-script-text-" + label)
        with (profile / "user.js").open("a", encoding="utf-8") as prefs:
            prefs.write(f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("html-entity-script-text-" + label)
        case = stand.runs[run]
        with stand.lock:
            case["html_entity_script_text"] = label
        url = f"http://{host}:{stand.server_port}/html-entity-script-text/document?run={run}"
        browser = Browser(args.browser, profile, url)
        item = {"scenario": label, "host": host}
        row["scenarios"].append(item)
        try:
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError("No document result")
            with stand.lock:
                item["page"] = case["result"]
            expected = {"target": not removes, "control": True, "scriptCount": 2 if removes else 3,
                        "mode": "CSS1Compat", "doctype": "html", "rootNodes": [10, 1]}
            if item["page"] != expected:
                raise RuntimeError(f"Unexpected final document: {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(f"{label}: {error}")
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser failed to exit normally")


def check_html_head_attributes(args, stand, profile_root, report, extended=True):
    row = report["html_head_attributes"] = {"scenarios": [], "errors": []}
    rules = ('dromyuq.test##^meta[content*="magsrv.com"]\n'
             'dromyuq.*##^[rel="preload"][href*="tracking-"]\n'
             "except.dromyuq.test#@#^meta[content*='magsrv.com']\n"
             "except.dromyuq.test#@#^[rel='preload'][href*='tracking-']\n"
             "case.dromyuq.test#@#^[rel='PRELOAD'][href*='tracking-']\n")
    cases = (
        ("allowed", "site.dromyuq.test", True, True),
        ("exception", "except.dromyuq.test", False, False),
        ("case-exception", "case.dromyuq.test", True, True),
        ("entity", "site.dromyuq.co.uk", False, True),
        ("lookalike", "site.notdromyuq.co.uk", False, False),
        ("cacheable", "site.dromyuq.test", False, False),
        ("validator", "site.dromyuq.test", False, False),
        ("link-header", "site.dromyuq.test", False, False),
        ("duplicate", "site.dromyuq.test", False, False),
        ("unknown-body", "site.dromyuq.test", False, False),
    )
    for label, host, removes_meta, removes_preload in cases:
        if not extended and label not in ("allowed", "exception", "entity"):
            continue
        profile = create_profile(profile_root, "html-head-attributes-" + label)
        with (profile / "user.js").open("a", encoding="utf-8") as prefs:
            prefs.write(f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("html-head-attributes-" + label)
        case = stand.runs[run]
        with stand.lock:
            case["html_head_attributes"] = label
        url = f"http://{host}:{stand.server_port}/html-head-attributes/document?run={run}"
        browser = Browser(args.browser, profile, url)
        item = {"scenario": label, "host": host}
        row["scenarios"].append(item)
        try:
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError("No document result")
            with stand.lock:
                item["page"] = case["result"]
                events = list(case["requests"])
            expected = {"present": {"meta": not removes_meta, "metaControl": True, "preload": not removes_preload,
                                    "preloadControl": True, "generic": not removes_preload, "relControl": True},
                        "kept": "fixture", "mode": "CSS1Compat", "doctype": "html", "rootNodes": [10, 1],
                        "headNodes": 6 - int(removes_meta) - 2 * int(removes_preload)}
            if item["page"] != expected:
                raise RuntimeError(f"Unexpected final document: {item['page']!r}")
            hits = {event["path"] for event in events if event["method"] == "GET"}
            item["preload"] = "/html-head-attributes/tracking-asset.js" in hits
            item["preload_control"] = "/html-head-attributes/TRACKING-asset.js" in hits
            if item["preload"] != (not removes_preload) or not item["preload_control"]:
                raise RuntimeError(f"Unexpected preload requests: {sorted(hits)!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(f"{label}: {error}")
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser failed to exit normally")


def check_html_rule(args, stand, profile_root, report, script_id=False, script_alternation=False):
    rules = "site.dromyuq.test##^#ad\nexcept.site.dromyuq.test#@#^#ad\n"
    script_rules = ("site.dromyuq.test##^script:has-text(NREUM)\n"
                    "except.site.dromyuq.test#@#^script:has-text(NREUM)\n")
    section = "html_script_id" if script_id else "html_rule"
    scenarios = (("active", "site.dromyuq.test", "valid", False),
                 ("exception", "except.site.dromyuq.test", "valid", True),
                 ("out-of-scope", "other.test", "valid", True),
                 ("gzip", "site.dromyuq.test", "gzip", True),
                 ("malformed", "site.dromyuq.test", "malformed", True),
                 ("script-active", "site.dromyuq.test", "script", True),
                 ("script-exception", "except.site.dromyuq.test", "script", True),
                 ("script-out-of-scope", "other.test", "script", True),
                 ("script-nested", "site.dromyuq.test", "script-nested", True),
                 ("script-attribute", "site.dromyuq.test", "script-attribute", True),
                 ("script-raw-less-than", "site.dromyuq.test", "script-raw-less-than", True),
                 ("script-mixed", "site.dromyuq.test", "script-mixed", False))
    if script_id:
        script_rules = ("site.dromyuq.test##^script#tracked-script\n"
                        "except.site.dromyuq.test#@#^script#tracked-script\n"
                        "site.dromyuq.test#@#^#tracked-script\n")
        scenarios = (("active", "site.dromyuq.test", "script-id", True),
                     ("exception", "except.site.dromyuq.test", "script-id", True),
                     ("out-of-scope", "other.test", "script-id", True),
                     ("wrong-tag", "site.dromyuq.test", "script-id-other-element", True),
                     ("duplicate", "site.dromyuq.test", "script-id-duplicate", True),
                     ("duplicate-before", "site.dromyuq.test", "script-id-duplicate-before", True),
                     ("attribute", "site.dromyuq.test", "script-id-attribute", True),
                     ("generic-id", "site.dromyuq.test", "script-id", True))
    if script_alternation:
        section = "html_script_alternation"
        pattern = "/adBottomWrap|doubleclick/"
        script_rules = (f"site.dromyuq.test##^script:has-text({pattern})\n"
                        f"except.site.dromyuq.test#@#^script:has-text({pattern})\n"
                        "nearby.site.dromyuq.test#@#^script:has-text(doubleclick)\n"
                        "site.dromyuq.test##^script:has-text(/NREUM.*/)\n"
                        "site.dromyuq.test##^script:has-text(/NREUM|example/i)\n"
                        "site.dromyuq.test##^script:has-text(/NREUM|a|b|c|d/)\n")
        scenarios = (("first", "site.dromyuq.test", "script-alt-first", True),
                     ("second", "site.dromyuq.test", "script-alt-second", True),
                     ("exception", "except.site.dromyuq.test", "script-alt-first", True),
                     ("typed-exception", "nearby.site.dromyuq.test", "script-alt-second", True),
                     ("out-of-scope", "other.test", "script-alt-second", True),
                     ("case-sensitive", "site.dromyuq.test", "script-alt-case", True),
                     ("unsupported-patterns", "site.dromyuq.test", "script", True))
    row = report[section] = {"rules": rules, "scriptRules": script_rules, "scenarios": [], "errors": []}
    for label, host, form, ad_present in scenarios:
        profile = create_profile(profile_root, section.replace("_", "-") + "-" + label)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        selected_rules = script_rules if form.startswith("script") else rules
        if form == "script-mixed":
            selected_rules = rules + script_rules
        if script_id and label == "generic-id":
            selected_rules = "site.dromyuq.test##^#tracked-script\n"
        if script_id and label == "duplicate-before":
            selected_rules += "site.dromyuq.test##^#ad\n"
        (profile / "dromyuq-imported-filters.txt").write_text(selected_rules, encoding="utf-8")
        warm, run = stand.new_run("html-rule-warm-" + label), stand.new_run("html-rule-" + label)
        browser = Browser(args.browser, profile, stand.url(warm))
        item = {"scenario": label, "host": host, "form": form}
        row["scenarios"].append(item)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/html-rule/parent?run={run}&form={form}"
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No HTML rule result for {label}")
            with stand.lock:
                item["page"] = case["result"]
                item["http"] = list(case["requests"])
            expected = {"standards": True, "ad": ad_present, "text": "Привет 광고 Werbung", "tail": "original-tail"}
            if form.startswith("script"):
                target_kept = (label not in ("active", "generic-id") if script_id else
                               host != "site.dromyuq.test" or form not in ("script", "script-mixed"))
                if script_alternation:
                    target_kept = label not in ("first", "second", "typed-exception")
                expected.update(targetExecuted=target_kept, benignExecuted=True, scriptCount=2 if target_kept else 1)
                if script_id:
                    expected["trackedTag"] = {"wrong-tag": "DIV", "duplicate-before": "SPAN"}.get(
                        label, "SCRIPT" if target_kept else None)
            samples = [event for event in item["http"]
                       if event["method"] == "GET" and event["path"] == "/html-rule/sample"]
            if item["page"] != expected or len(samples) != 1:
                raise RuntimeError(f"{label}: unexpected HTML result {item['page']!r}, sample GETs={len(samples)}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            item["native_log"] = diagnostic_lines(profile)
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_cosmetic_filter(args, stand, profile_root, probe, report):
    # These test-only aliases map to loopback in this disposable profile.
    profile = create_profile(profile_root, "cosmetics")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", '
                     '"site.dromyuq.test,blocked.dromyuq.test,page.other.test");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    alternatives = "|".join(["Sponsorisé", "Anzeige"] + [f"広告{index}" for index in range(31)])
    too_long_expression = "|".join(["広告"] * 172)
    (profile / "import-1.txt").write_text(
        "##.generic-ad\n##.generic-except\n#@#.generic-except\n"
        "dromyuq.test##.domain-ad\n"
        "dromyuq.test,~blocked.dromyuq.test##.domain-excluded\n"
        "dromyuq.test##.domain-except\nsite.dromyuq.test#@#.domain-except\n"
        "##.dynamic-ad\n"
        '##[data-filter="partner@ads;{slot}/*literal*/"]\n'
        "##[data-filter='sponsor\\'s; @ads']\n"
        "#@#[data-filter='sponsor\\'s; @ads']\n"
        '##[data-filter="unterminated;@{value}\n'
        '##.unrelated[data-filter="safe"]/* outside string */\n'
        "##.unrelated { display:none !important }\n"
        "dromyuq.test##.style-action:style(color: red !important)\n"
        "dromyuq.test##.style-brace { color: red !important; }\n"
        "dromyuq.test#$#.style-adguard { color: red !important; }\n"
        "dromyuq.test##.style-except:style(color: red !important)\n"
        "site.dromyuq.test#@#.style-except:style(color: red !important)\n"
        "dromyuq.test##.style-except:style(font-weight: bold)\n"
        "site.dromyuq.test##.style-cascade:style(color: red !important)\n"
        "dromyuq.test##.style-cascade:style(color: blue !important)\n"
        "site.dromyuq.test##.style-cascade:style(color: red !important)\n"
        "dromyuq.*##.style-entity:style(color: red)\n"
        r"##.\[\@media\(min-width\:520px\)\]\:px-\[20px\]" "\n"
        r"##.filter\@slot" "\n"
        r"site.dromyuq.test#@#.filter\@slot" "\n"
        "##.filter@slot\n"
        r"##.unrelated\{color:red;} body" "\n"
        "dromyuq.test##.remove-initial:remove()\n"
        "dromyuq.test#$#.remove-brace { remove: true; }\n"
        "dromyuq.*##.remove-except:remove()\n"
        "site.dromyuq.test#@#.remove-except {remove:true;}\n"
        "dromyuq.test##.remove-dynamic:remove()\n"
        "##.unrelated:remove()\n"
        "dromyuq.test##.unrelated:remove(true)\n"
        "dromyuq.test##.attr-edit:remove-attr(data-obsolete)\n"
        "dromyuq.test##.class-edit:remove-class(obsolete)\n"
        "dromyuq.test###class-edit-except:remove-class(obsolete)\n"
        "site.dromyuq.test#@##class-edit-except:remove-class(obsolete)\n"
        "site.dromyuq.test#@#.class-edit:remove-class('obsolete')\n"
        "dromyuq.test#?#.text-edit:has-text(Sponsored):remove-attr(data-obsolete)\n"
        "##.attr-edit:remove-attr(data-keep)\n"
        "dromyuq.test##.class-edit:remove-class(/obsolete/)\n"
        "dromyuq.test##.class-edit:remove-class(obsolete):first-child\n"
        "dromyuq.test##.nested-card:has(> .child:has(.hit))\n"
        "dromyuq.test##div#nested-except:has(.child:has(> .hit))\n"
        "site.dromyuq.test#@#div#nested-except:has(.child:has(> .hit))\n"
        "dromyuq.test###nested-deep:has(.a:has(.b:has(.c:has(> .hit))))\n"
        "##.unrelated:has(.child:has(.hit))\n"
        "dromyuq.test##.unrelated:has(.a:has(.b:has(.c:has(.d:has(.e)))))\n"
        f"dromyuq.test#?#.unicode-card:has-text(/{alternatives}/)\n"
        "dromyuq.test##div#unicode-except:has-text(/Sponsorisé|Anzeige/)\n"
        "site.dromyuq.test#@#div#unicode-except:has-text(/Sponsorisé|Anzeige/)\n"
        "dromyuq.test#?#div#unicode-parent:has(.label:has-text(/広告|Sponsored/))\n"
        "dromyuq.test#?#.unrelated:has-text(/Sponsorisé|Anzeige/i)\n"
        "dromyuq.test#?#.unrelated:has-text(/Sponsorisé.*広告/)\n"
        f"dromyuq.test#?#.unrelated:has-text(/{too_long_expression}/)\n"
        'dromyuq.test#?#.text-chain:has(> .section[data-marker="a>b"] > .label:has-text(Sponsored))\n'
        "dromyuq.test##div#chain-except:has(> .section > .label:has-text(Sponsored))\n"
        "site.dromyuq.test#@#div#chain-except:has(> .section > .label:has-text(Sponsored))\n"
        "dromyuq.test#?#table#chain-deep:has(> tbody > tr > td > a:has-text(Sponsored))\n"
        "dromyuq.test#?#.unrelated:has(> div > div > div > div > div:has-text(Sponsored))\n"
        "dromyuq.test#?#.sibling-except-source:has-text(Sponsored + partner)\n"
        "dromyuq.test##ul#sibling-removed:remove()\n"
        "dromyuq.test#?#.sibling-source:has-text(Sponsored + partner) + ul.sibling-items\n"
        "dromyuq.test#?#.sibling-except-source:has-text(Sponsored + partner) + ul.sibling-items\n"
        "site.dromyuq.test#@?#.sibling-except-source:has-text(Sponsored + partner) + ul.sibling-items\n"
        "dromyuq.test#?#.sibling-source:has-text(Sponsored + partner) ~ ul.sibling-items\n"
        "##.unrelated:style(color: red)\n"
        "dromyuq.test##.unrelated:style(background: url(https://other.test/x))\n"
        'dromyuq.test##.unrelated:style(background: url("data:,resource"))\n'
        r"dromyuq.test##.unrelated:style(background: \75rl(https://other.test/x))" "\n"
        'dromyuq.test##.unrelated:style(-moz-binding: none)\n'
        "dromyuq.test##.unrelated:style(color: var(--color))\n"
        "dromyuq.test##.unrelated:style(color: red; invalid-property: none)\n"
        "dromyuq.test##.unrelated:style(color: red; } body { display:none)\n"
        "!#if false\n##.unrelated\n!#endif\n"
        "##.unrelated\\\n", encoding="utf-8")
    row = {"scenario": "cosmetic-rules", "sessions": [], "snapshots": [], "errors": []}
    report["cosmetic_filter"] = row

    def page_url(run, host):
        return f"http://{host}:{stand.server_port}/cosmetic-test?run={run}"

    def expected(generic=False, domain=False, excluded=False, exception=False, dynamic=None,
                 after_remove=False):
        return {"document": True, "generic-ad": generic, "generic-except": False,
                "domain-ad": domain, "domain-excluded": excluded,
                "domain-except": exception, "quoted-ad": generic, "quoted-near": False,
                "quoted-except": False, "unrelated": False, "dynamic-ad": dynamic,
                "style-action": domain, "style-brace": domain, "style-adguard": domain,
                "style-except": exception, "style-except-bold": domain,
                "style-cascade": domain and not exception, "style-entity": domain,
                "escaped-ad": generic, "escaped-except": generic and (exception or not domain),
                "remove-initial": domain or after_remove, "remove-brace": domain or after_remove,
                "remove-except": exception, "remove-dynamic": not after_remove,
                "attr-edit": domain or after_remove, "attr-keep": True,
                "class-edit": domain or after_remove, "class-keep": True,
                "class-edit-except": exception, "class-edit-dynamic": domain if dynamic is not None else None,
                "text-edit": domain or after_remove, "text-edit-control": False,
                "nested-target": domain, "nested-control": False, "nested-except": exception,
                "nested-dynamic": domain if dynamic is not None else None, "nested-deep": domain,
                "unicode-split": domain, "unicode-ascii": domain, "unicode-near": False,
                "unicode-except": exception, "unicode-parent": domain,
                "chain-target": domain, "chain-control": False,
                "chain-except": exception, "chain-deep": domain,
                "sibling-source": False, "sibling-target": domain, "sibling-far": False,
                "sibling-except": exception, "sibling-except-source": domain,
                "sibling-dynamic": domain if dynamic is not None else None,
                "sibling-removed": domain or after_remove}

    def validate_page(browser, run, label, host, want):
        case = stand.runs[run]
        deadline = time.monotonic() + args.timeout
        while not case["ready"].wait(0.2):
            if browser.process.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError(f"No cosmetic page result for {label}")
        with stand.lock:
            events = list(case["requests"])
        validate_cosmetic_visit(events, run, f"{host}:{stand.server_port}", "/cosmetic-test", label)
        if case["result"] != want:
            raise RuntimeError(f"{label}: expected DOM {want!r}, got {case['result']!r}")
        row["snapshots"].append({"scenario": label, "run": run, "pid": browser.process.pid,
                                 "document_host": host, "page": case["result"], "errors": []})
        print(f"Cosmetic filter {label}: passed", flush=True)

    def observe(browser, run, label, host, want, index, add_dynamic=False, removal_budget=None):
        case = stand.runs[run]
        with stand.lock:
            case["cosmetic_command"] = {"index": index, "addDynamic": add_dynamic}
            if removal_budget is not None:
                case["cosmetic_command"]["removalBudget"] = removal_budget
        deadline = time.monotonic() + args.timeout
        while time.monotonic() < deadline and browser.process.poll() is None:
            with stand.lock:
                value = case["cosmetic_observations"].get(index)
            if value is not None:
                break
            time.sleep(0.1)
        else:
            raise RuntimeError(f"No live DOM snapshot for {label}")
        if value != want:
            raise RuntimeError(f"{label}: expected DOM {want!r}, got {value!r}")
        row["snapshots"].append({"scenario": label, "run": run, "pid": browser.process.pid,
                                 "document_host": host, "page": value, "errors": []})
        print(f"Cosmetic filter {label}: passed", flush=True)

    def open_browser(label, host, want):
        run = stand.new_run(label)
        browser = Browser(args.browser, profile, page_url(run, host))
        row["sessions"].append({"pid": browser.process.pid})
        try:
            dialog = read_status_probe(browser, args.timeout)
            if "error" in dialog:
                raise RuntimeError(dialog["error"])
            validate_page(browser, run, label, host, want)
            return browser, run, dialog["import"]
        except BaseException:
            browser.close()
            row["sessions"][-1]["graceful_exit"] = browser.graceful
            raise

    def advance(browser, current, label, host, want):
        following = stand.new_run(label)
        with stand.lock:
            stand.runs[current]["next"] = page_url(following, host)
        validate_page(browser, following, label, host, want)
        return following

    def close_browser(browser):
        try:
            (profile / "import-stop").touch()
            done = read_status_probe(browser, 2, "import-done.json")
            if "error" in done:
                row["errors"].append(done["error"])
        finally:
            browser.close()
            row["sessions"][-1]["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append("Browser did not exit normally")

    browser = None
    try:
        browser, current, before = open_browser("baseline", "site.dromyuq.test", expected())
        row["status_before"] = before
        (profile / "import-1.go").touch()
        imported = read_status_probe(browser, args.timeout, "import-1.json")
        row["status_imported"] = imported
        if imported["imported"] != "52 active rules" or imported["skipped"] != "29":
            raise RuntimeError(f"Unexpected cosmetic import status: {imported!r}")
        observe(browser, current, "same-document-after-import", "site.dromyuq.test",
                expected(True, True, True, False, True), 1, add_dynamic=True)
        overwhelmed = expected(True, True, True, False, True)
        overwhelmed["remove-dynamic"] = False
        overwhelmed["nested-target"] = False
        overwhelmed["nested-dynamic"] = False
        overwhelmed["nested-deep"] = False
        overwhelmed["unicode-split"] = False
        overwhelmed["unicode-ascii"] = False
        overwhelmed["unicode-parent"] = False
        overwhelmed["chain-target"] = False
        overwhelmed["chain-deep"] = False
        overwhelmed["sibling-target"] = False
        overwhelmed["sibling-dynamic"] = False
        overwhelmed["sibling-except-source"] = False
        observe(browser, current, "remove-budget-exhausted", "site.dromyuq.test",
                overwhelmed, 2, removal_budget=True)
        observe(browser, current, "remove-budget-recovered", "site.dromyuq.test",
                expected(True, True, True, False, True), 3, removal_budget=False)
        current = advance(browser, current, "new-same-site", "site.dromyuq.test",
                          expected(True, True, True, False))
        current = advance(browser, current, "excluded-subdomain", "blocked.dromyuq.test",
                          expected(True, True, False, True))
        advance(browser, current, "other-domain", "page.other.test", expected(True))
        close_browser(browser)
        browser = None
        for pattern in ("import-*.go", "import-*.json"):
            for path in profile.glob(pattern):
                path.unlink()
        (profile / "import-stop").unlink()
        (profile / "status-probe.json").unlink()

        browser, current, restored = open_browser("after-restart", "site.dromyuq.test",
                                                  expected(True, True, True, False))
        row["status_restored"] = restored
        if restored["imported"] != "52 active rules":
            raise RuntimeError(f"Cosmetic rules did not survive restart: {restored!r}")
        (profile / "import-1.remove").touch()
        (profile / "import-1.go").touch()
        removed = read_status_probe(browser, args.timeout, "import-1.json")
        row["status_removed"] = removed
        if removed["imported"] != "None":
            raise RuntimeError(f"Cosmetic rules were not removed: {removed!r}")
        observe(browser, current, "same-document-after-remove", "site.dromyuq.test",
                expected(dynamic=False, after_remove=True), 1, add_dynamic=True)
        advance(browser, current, "new-document-after-remove", "site.dromyuq.test", expected())
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        if browser is not None:
            close_browser(browser)
    if row["errors"]:
        print("Cosmetic filter: " + "; ".join(row["errors"]), flush=True)


def check_anchored_alternatives(args, stand, profile_root, report):
    selector = r"[class]:has-text(/^\s*(Advertisement|Werbung|广告)\s*$/)"
    rules = (f"site.dromyuq.test#?#{selector}\n"
             f"except.site.dromyuq.test#@?#{selector}\n")
    elements = [{"id": "english", "text": " Advertisement ", "classed": True},
                {"id": "german", "text": "\u00a0Werbung\u00a0", "classed": True},
                {"id": "split", "text": "\u00a0广告 ", "classed": True},
                {"id": "early", "text": "prefix Advertisement", "classed": True},
                {"id": "late", "text": "Werbung suffix", "classed": True},
                {"id": "internal", "text": "Adver tisement", "classed": True},
                {"id": "without-class", "text": "广告", "classed": False}]
    row = report["anchored_alternatives"] = {"rules": rules, "elements": elements, "scenarios": [], "errors": []}
    for host in ("site.dromyuq.test", "except.site.dromyuq.test", "other.test"):
        profile = create_profile(profile_root, "anchored-alternatives-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("anchored-alternatives-" + host)
        url = f"http://{host}:{stand.server_port}/anchored-alternatives/page?run={run}"
        browser = Browser(args.browser, profile, url)
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No anchored alternatives result for {host}")
            with stand.lock:
                item["page"] = case["result"]
            expected = {element["id"]: host == "site.dromyuq.test" and
                        element["id"] in ("english", "german", "split") for element in elements}
            if item["page"] != expected:
                raise RuntimeError(f"{host}: expected {expected!r}, got {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")


def check_procedural_text(args, stand, profile_root, probe, report):
    profile = create_profile(profile_root, "procedural-text")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", '
                     '"site.dromyuq.test,sub.site.dromyuq.test,other.test");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    rules = ("site.dromyuq.test#?#.card:has-text(Sponsored)\n"
             "site.dromyuq.test##.except-css:has-text(Sponsored)\n"
             "site.dromyuq.test#@#.except-css:has-text(Sponsored)\n"
             "site.dromyuq.test#?#.except-procedural:has-text(Sponsored)\n"
             "site.dromyuq.test#@?#.except-procedural:has-text(Sponsored)\n"
             "site.dromyuq.test#?#.minimum:min-text-length(3)\n"
             "site.dromyuq.test##.min-change:min-text-length(14)\n"
             "site.dromyuq.test##.min-zero:min-text-length(0)\n"
             "site.dromyuq.test#?#.min-except:min-text-length(3)\n"
             "site.dromyuq.test#@?#.min-except:min-text-length(03)\n")
    invalid = ["site.dromyuq.test#?#.minimum:min-text-length(-1)",
               "site.dromyuq.test#?#.minimum:min-text-length(2147483647)"]
    unsupported = invalid + [
        "site.dromyuq.test#?#.card:has-text(Sponsored):min-text-length(3)",
        "site.dromyuq.test#?#.card:min-text-length(3):has-text(Sponsored)",
        "site.dromyuq.test#?#.card:has(.minimum:min-text-length(3))",
    ]
    rules += "\n".join(unsupported) + "\n"
    (profile / "import-1.txt").write_text(rules, encoding="utf-8")
    row = {"scenario": "procedural-text", "snapshots": [], "sessions": [],
           "oracle": {"rules": rules, "unsupported": unsupported,
                      "invalid": invalid, "elements": [
               {"id": "exact", "classes": ["card"], "text": "Sponsored item"},
               {"id": "split", "classes": ["card"], "text": "Sponsored item"},
               {"id": "case", "classes": ["card"], "text": "sponsored item"},
               {"id": "other", "classes": [], "text": "Sponsored item"},
               {"id": "except-css", "classes": ["except-css"], "text": "Sponsored item"},
               {"id": "except-procedural", "classes": ["except-procedural"], "text": "Sponsored item"},
               {"id": "changed", "classes": ["card"], "text": "Ordinary item"},
               {"id": "min-equal", "classes": ["minimum"], "text": "A\U0001f60a"},
               {"id": "min-short", "classes": ["minimum"], "text": "AB"},
               {"id": "min-zero", "classes": ["min-zero"], "text": ""},
               {"id": "min-except", "classes": ["min-except"], "text": "ABC"},
               {"id": "min-changed", "classes": ["min-change"], "text": "Ordinary item"}]}, "errors": []}
    report["procedural_text"] = row
    keys = tuple(element["id"] for element in row["oracle"]["elements"])

    def wanted(active, changed=False):
        result = dict.fromkeys(keys, False)
        for key in ("exact", "split", "min-equal", "min-zero"):
            result[key] = active
        result["changed"] = result["min-changed"] = active and changed
        return result

    def wait_page(browser, run, label, expected):
        case = stand.runs[run]
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError(f"No procedural text page for {label}")
        value = case["result"]
        if value != expected:
            raise RuntimeError(f"{label}: expected {expected!r}, got {value!r}")
        row["snapshots"].append({"scenario": label, "pid": browser.process.pid,
                                 "run": run, "page": value})

    def observe(browser, run, label, expected, index, text=None, large=None):
        case = stand.runs[run]
        command = {"index": index, "waitForVisible": label == "text-remove"}
        if text is not None:
            command["text"] = text
        if large is not None:
            command["large"] = large
        with stand.lock:
            case["cosmetic_command"] = command
        deadline = time.monotonic() + args.timeout
        value = None
        while time.monotonic() < deadline and browser.process.poll() is None:
            with stand.lock:
                value = case["cosmetic_observations"].get(index)
            if value is not None:
                break
            time.sleep(0.1)
        if value != expected:
            raise RuntimeError(f"{label}: expected {expected!r}, got {value!r}")
        row["snapshots"].append({"scenario": label, "pid": browser.process.pid,
                                 "run": run, "page": value})

    def navigate(browser, current, host, label, active):
        following = stand.new_run(label)
        with stand.lock:
            stand.runs[current]["next"] = f"http://{host}:{stand.server_port}/procedural-text-test?run={following}&min=1"
        wait_page(browser, following, label, wanted(active))
        return following

    def close(browser):
        try:
            (profile / "import-stop").touch()
            done = read_status_probe(browser, 2, "import-done.json")
            if "error" in done:
                row["errors"].append(done["error"])
        finally:
            browser.close()
            row["sessions"][-1]["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append("Browser did not exit normally")

    browser = None
    try:
        initial = stand.new_run("procedural-baseline")
        browser = Browser(args.browser, profile,
                          f"http://site.dromyuq.test:{stand.server_port}/procedural-text-test?run={initial}&min=1")
        row["sessions"].append({"pid": browser.process.pid})
        ready = read_status_probe(browser, args.timeout)
        if "error" in ready:
            raise RuntimeError(ready["error"])
        wait_page(browser, initial, "baseline", wanted(False))
        (profile / "import-1.go").touch()
        status = read_status_probe(browser, args.timeout, "import-1.json")
        row["import_status"] = status
        if status["imported"] != "10 active rules" or status["skipped"] != str(len(unsupported)):
            raise RuntimeError(f"Unexpected procedural import: {status!r}")
        observe(browser, initial, "after-import", wanted(True), 1)
        observe(browser, initial, "text-add", wanted(True, True), 2, "Sponsored item")
        observe(browser, initial, "text-remove", wanted(True), 3, "Ordinary item")
        observe(browser, initial, "budget-exhausted", wanted(False), 4, large=True)
        observe(browser, initial, "budget-recovered", wanted(True), 5, large=False)
        current = navigate(browser, initial, "sub.site.dromyuq.test", "subdomain", True)
        current = navigate(browser, current, "other.test", "other-domain", False)
        close(browser)
        browser = None
        for pattern in ("import-*.go", "import-*.json"):
            for path in profile.glob(pattern):
                path.unlink()
        (profile / "import-stop").unlink()
        (profile / "status-probe.json").unlink()
        restored = stand.new_run("procedural-restored")
        browser = Browser(args.browser, profile,
                          f"http://site.dromyuq.test:{stand.server_port}/procedural-text-test?run={restored}&min=1")
        row["sessions"].append({"pid": browser.process.pid})
        status = read_status_probe(browser, args.timeout)
        if "error" in status or status["import"]["imported"] != "10 active rules":
            raise RuntimeError(f"Unexpected procedural restore: {status!r}")
        wait_page(browser, restored, "restored", wanted(True))
        (profile / "import-1.remove").touch()
        (profile / "import-1.go").touch()
        removed = read_status_probe(browser, args.timeout, "import-1.json")
        if removed["imported"] != "None":
            raise RuntimeError(f"Unexpected procedural removal: {removed!r}")
        observe(browser, restored, "removed", wanted(False), 1)
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        if browser is not None:
            close(browser)
    for snapshot in row["snapshots"]:
        label = snapshot["scenario"]
        snapshot["oracleContext"] = {
            "host": ("sub.site.dromyuq.test" if label == "subdomain" else
                     "other.test" if label == "other-domain" else "site.dromyuq.test"),
            "active": label not in ("baseline", "removed", "budget-exhausted"),
            "changedText": "Sponsored item" if label == "text-add" else "Ordinary item",
            "budgetExhausted": label == "budget-exhausted",
        }


def check_procedural_regex(args, stand, profile_root, probe, report):
    profile = create_profile(profile_root, "procedural-regex")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", '
                     '"site.dromyuq.test,sub.site.dromyuq.test,other.test");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    rules = ("site.dromyuq.test#?#.card:has-text(/^Sponsored/i)\n"
             "site.dromyuq.test##.except-css:has-text(/^sponsored/)\n"
             "site.dromyuq.test##.except-css:has-text(//)\n"
             "site.dromyuq.test#?#.except-procedural:has-text(/^Sponsored/i)\n"
             "site.dromyuq.test#@?#.except-procedural:has-text(/^Sponsored/i)\n"
             "site.dromyuq.test#?#.other:has-text(/^Sponsored/m)\n"
             "site.dromyuq.test#?#.other:has-text(/(?=Sponsored)/)\n")
    (profile / "import-1.txt").write_text(rules, encoding="utf-8")
    row = {"scenario": "procedural-regex", "snapshots": [], "sessions": [],
           "oracle": {"rules": rules, "unsupported": rules.splitlines()[-2:], "elements": [
               {"id": "exact", "classes": ["card"], "text": "Sponsored item"},
               {"id": "split", "classes": ["card"], "text": "Sponsored item"},
               {"id": "case", "classes": ["card"], "text": "sponsored item"},
               {"id": "other", "classes": [], "text": "Sponsored item"},
               {"id": "except-css", "classes": ["except-css"], "text": "Sponsored item"},
               {"id": "except-procedural", "classes": ["except-procedural"], "text": "Sponsored item"},
               {"id": "changed", "classes": ["card"], "text": "Ordinary item"}]}, "errors": []}
    report["procedural_regex"] = row
    keys = ("exact", "split", "case", "other", "except-css", "except-procedural", "changed")

    def wanted(active, changed=False):
        result = dict.fromkeys(keys, False)
        result["exact"] = result["split"] = result["case"] = active
        result["changed"] = active and changed
        return result

    def wait_page(browser, run, label, expected):
        case = stand.runs[run]
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError(f"No procedural text page for {label}")
        value = case["result"]
        if value != expected:
            raise RuntimeError(f"{label}: expected {expected!r}, got {value!r}")
        row["snapshots"].append({"scenario": label, "pid": browser.process.pid,
                                 "run": run, "page": value})

    def observe(browser, run, label, expected, index, text=None, large=None, detached=None):
        case = stand.runs[run]
        command = {"index": index, "waitForVisible": label == "text-remove"}
        if text is not None:
            command["text"] = text
        if large is not None:
            command["large"] = large
        if detached is not None:
            command["detached"] = detached
        with stand.lock:
            case["cosmetic_command"] = command
        deadline = time.monotonic() + args.timeout
        value = None
        while time.monotonic() < deadline and browser.process.poll() is None:
            with stand.lock:
                value = case["cosmetic_observations"].get(index)
            if value is not None:
                break
            time.sleep(0.1)
        with stand.lock:
            details = case["cosmetic_details"].get(index, [])
        row.setdefault("observation_details", []).append({"scenario": label, "run": run,
                                                         "page": value, "samples": details})
        if value != expected:
            raise RuntimeError(f"{label}: expected {expected!r}, got {value!r}")
        if args.procedural_regex_only and label in ("after-import", "removed"):
            expected_markers = 1 if label == "after-import" else 0
            if not details or details[-1].get("originalMarkers") != expected_markers:
                raise RuntimeError(f"{label}: expected {expected_markers} originally owned markers, got {details!r}")
        if detached is not None:
            attached = detached == "add"
            sample = details[-1] if details else {}
            if sample.get("probeConnected") is not attached or sample.get("probeMarkers") != int(attached):
                raise RuntimeError(f"{label}: unexpected owned marker on detachable control: {sample!r}")
        else:
            row["snapshots"].append({"scenario": label, "pid": browser.process.pid,
                                     "run": run, "page": value})

    def navigate(browser, current, host, label, active):
        following = stand.new_run(label)
        with stand.lock:
            stand.runs[current]["next"] = f"http://{host}:{stand.server_port}/procedural-text-test?run={following}"
        wait_page(browser, following, label, wanted(active))
        return following

    def close(browser):
        try:
            (profile / "import-stop").touch()
            done = read_status_probe(browser, 2, "import-done.json")
            if "error" in done:
                row["errors"].append(done["error"])
        finally:
            browser.close()
            row["sessions"][-1]["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append("Browser did not exit normally")

    def force_marker_gc(browser, key):
        trigger = profile / "procedural-marker-gc.go"
        receipt = profile / "procedural-marker-gc.json"
        trigger.touch()
        try:
            row[key] = read_status_probe(browser, args.timeout, receipt.name)
            if row[key] != {"forceGC": True}:
                raise RuntimeError(f"Marker GC control failed: {row[key]!r}")
        finally:
            trigger.unlink(missing_ok=True)
            receipt.unlink(missing_ok=True)

    browser = None
    try:
        initial = stand.new_run("procedural-baseline")
        browser = Browser(args.browser, profile,
                          f"http://site.dromyuq.test:{stand.server_port}/procedural-text-test?run={initial}")
        row["sessions"].append({"pid": browser.process.pid})
        ready = read_status_probe(browser, args.timeout)
        if "error" in ready:
            raise RuntimeError(ready["error"])
        wait_page(browser, initial, "baseline", wanted(False))
        (profile / "import-1.go").touch()
        status = read_status_probe(browser, args.timeout, "import-1.json")
        row["import_status"] = status
        if status["imported"] != "5 active rules" or status["skipped"] != "2":
            raise RuntimeError(f"Unexpected procedural import: {status!r}")
        observe(browser, initial, "after-import", wanted(True), 1)
        observe(browser, initial, "text-add", wanted(True, True), 2, "Sponsored item")
        if args.procedural_marker_gc:
            force_marker_gc(browser, "marker_gc")
        observe(browser, initial, "text-remove", wanted(True), 3, "Ordinary item")
        observe(browser, initial, "anchor-control", wanted(True), 4, "Prefix Sponsored item")
        if args.procedural_regex_only:
            observe(browser, initial, "attach-marked-control", wanted(True), 5, detached="add")
            observe(browser, initial, "release-detached-control", wanted(True), 6, detached="remove")
        current = navigate(browser, initial, "sub.site.dromyuq.test", "subdomain", True)
        current = navigate(browser, current, "other.test", "other-domain", False)
        close(browser)
        browser = None
        for pattern in ("import-*.go", "import-*.json"):
            for path in profile.glob(pattern):
                path.unlink()
        (profile / "import-stop").unlink()
        (profile / "status-probe.json").unlink()
        restored = stand.new_run("procedural-restored")
        browser = Browser(args.browser, profile,
                          f"http://site.dromyuq.test:{stand.server_port}/procedural-text-test?run={restored}")
        row["sessions"].append({"pid": browser.process.pid})
        status = read_status_probe(browser, args.timeout)
        if "error" in status or status["import"]["imported"] != "5 active rules":
            raise RuntimeError(f"Unexpected procedural restore: {status!r}")
        wait_page(browser, restored, "restored", wanted(True))
        if args.procedural_marker_gc:
            force_marker_gc(browser, "marker_gc_teardown")
        (profile / "import-1.remove").touch()
        (profile / "import-1.go").touch()
        removed = read_status_probe(browser, args.timeout, "import-1.json")
        if removed["imported"] != "None":
            raise RuntimeError(f"Unexpected procedural removal: {removed!r}")
        observe(browser, restored, "removed", wanted(False), 1)
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        if browser is not None:
            close(browser)
    for snapshot in row["snapshots"]:
        label = snapshot["scenario"]
        snapshot["oracleContext"] = {
            "host": ("sub.site.dromyuq.test" if label == "subdomain" else
                     "other.test" if label == "other-domain" else "site.dromyuq.test"),
            "active": label not in ("baseline", "removed", "budget-exhausted"),
            "changedText": ("Sponsored item" if label == "text-add" else
                            "Prefix Sponsored item" if label == "anchor-control" else "Ordinary item"),
            "budgetExhausted": label == "budget-exhausted",
        }


def check_large_cosmetic_scope(args, stand, profile_root, probe, report):
    row = report["large_cosmetic_scope"] = {"scenarios": [], "errors": []}
    allowed = ["site.dromyuq.test"] + [f"scope{index}.test" for index in range(64)]
    scope = ",".join(allowed + ["~excluded.site.dromyuq.test"])
    over_limit = ",".join(["site.dromyuq.test"] + [f"over{index}.test" for index in range(320)])
    rules = (scope + "##.large-hidden\n" + scope + "#@#.large-exception\n"
             "##.large-exception\n" + over_limit + "##.large-over-limit\n")
    for host in ("site.dromyuq.test", "excluded.site.dromyuq.test", "other.test"):
        profile = create_profile(profile_root, "large-cosmetic-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "import-probe").touch()
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("large-cosmetic-" + host)
        url = f"http://{host}:{stand.server_port}/large-cosmetic-scope?run={run}"
        browser = Browser(args.browser, profile, url)
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            item["status"] = status
            if status["import"]["imported"] != "3 active rules" or status["import"]["skipped"] != "1":
                raise RuntimeError(f"{host}: unexpected import status {status!r}")
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No large cosmetic result for {host}")
            active = host == "site.dromyuq.test"
            expected = {"hidden": active, "exception": not active, "over-limit": False}
            item["page"] = case["result"]
            if item["page"] != expected:
                raise RuntimeError(f"{host}: expected {expected!r}, got {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            (profile / "import-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: {browser.close_message}")


def check_escaped_text_subject(args, stand, profile_root, report):
    row = report["escaped_text_subject"] = {"errors": []}
    profile = create_profile(profile_root, "escaped-text-subject")
    stage(profile, args.xpi)
    (profile / "dromyuq-imported-filters.txt").write_text(
        r"127.0.0.1#?#.escaped\>:has-text(Advertisement)" + "\n", encoding="utf-8")
    run = stand.new_run("escaped-text-subject")
    browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/escaped-text-test?run={run}")
    try:
        case = stand.runs[run]
        deadline = time.monotonic() + args.timeout
        while not case["ready"].wait(0.2):
            if browser.process.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError("No escaped text subject result")
        row["page"] = case["result"]
        if row["page"] != {"escaped": True, "control": False}:
            raise RuntimeError(f"Unexpected escaped text subject result {row['page']!r}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append(browser.close_message)


def check_text_removal(args, stand, profile_root, report):
    row = report["text_removal"] = {"scenarios": [], "errors": []}
    rules = ("site.dromyuq.test#?#head > style:-abp-contains(page-shell) {remove:true;}\n"
             "except.site.dromyuq.test#@?#head > style:has-text(page-shell):remove()\n")
    row["oracleRules"] = rules
    for host in ("site.dromyuq.test", "except.site.dromyuq.test", "other.test"):
        profile = create_profile(profile_root, "text-removal-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("text-removal-" + host)
        url = f"http://{host}:{stand.server_port}/text-removal-test?run={run}"
        browser = Browser(args.browser, profile, url)
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No text removal result for {host}")
            expected = {"target": host != "site.dromyuq.test", "control": True}
            item["page"] = case["result"]
            if item["page"] != expected:
                raise RuntimeError(f"{host}: expected {expected!r}, got {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: {browser.close_message}")


def check_literal_patterns(args, stand, profile_root, report):
    row = report["literal_patterns"] = {"errors": []}
    profile = create_profile(profile_root, "literal-patterns")
    stage(profile, args.xpi)
    run = stand.new_run("literal-patterns")
    origin = f"http://127.0.0.1:{stand.server_port}"
    url = f"{origin}/literal-patterns-test?run={run}"
    rules = (".js?i=*&referrer_url=\n.js?rh=*&bh=\n"
             "/addyn|*;adtech;\n/addyn|*|adtech;\n/adiframe|*|adtech;\n/ads/!rotator/*\n"
             "%2Fevent.gif%3F\n%2Fo.gif&\n%2Fopen.aspx%3F\n%2Frw%2Fbeacon_\n"
             "/fdn/bootstrap/|$script\n")
    cases = (
        ("filename-query", "/bundle.js?i=7&referrer_url=somewhere", False),
        ("filename-alias", "/bundle.js?rh=7&bh=somewhere", False),
        ("pipe-semicolon", "/addyn|mid;adtech;asset", False),
        ("pipe-pair", "/addyn|mid|adtech;asset", False),
        ("iframe-pipe", "/adiframe|mid|adtech;asset", False),
        ("exclamation", "/ads/!rotator/banner.js", False),
        ("escaped-pipe", "/addyn%7Cmid|adtech;asset", True),
        ("escaped-exclamation", "/ads/%21rotator/banner.js", True),
        ("absent-field", "/bundle.js?i=7&referrer_uri=somewhere", True),
        ("event-encoded", "/asset.js?q=%2fevent.gif%3fvalue", False),
        ("event-decoded", "/asset.js?q=/event.gif?value", True),
        ("event-double", "/asset.js?q=%252Fevent.gif%253Fvalue", True),
        ("o-encoded", "/asset.js?q=%2fo.gif&value=1", False),
        ("o-decoded", "/asset.js?q=/o.gif&value=1", True),
        ("o-double", "/asset.js?q=%252Fo.gif&value=1", True),
        ("open-encoded", "/asset.js?q=%2fopen.aspx%3fvalue", False),
        ("open-decoded", "/asset.js?q=/open.aspx?value", True),
        ("open-double", "/asset.js?q=%252Fopen.aspx%253Fvalue", True),
        ("beacon-encoded", "/asset.js?q=%2frw%2Fbeacon_value", False),
        ("beacon-decoded", "/asset.js?q=/rw/beacon_value", True),
        ("beacon-double", "/asset.js?q=%252Frw%252Fbeacon_value", True),
        ("terminal-slash", "/fdn/bootstrap/", False),
        ("terminal-query", "/fdn/bootstrap/?extra=1", True),
        ("terminal-no-slash", "/fdn/bootstrap", True),
    )
    requests = [{"name": name, "url": origin + path + ("" if name in ("terminal-slash", "terminal-no-slash") else
                  ("&" if "?" in path else "?") + f"run={run}")}
                for name, path, _ in cases]
    stand.runs[run]["literal_pattern_requests"] = requests
    row["oracle"] = {"rules": rules, "origin": url, "requests": requests}
    (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
    browser = Browser(args.browser, profile, url)
    try:
        case = stand.runs[run]
        deadline = time.monotonic() + args.timeout
        while not case["ready"].wait(0.2):
            if browser.process.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError("No literal URL punctuation result")
        with stand.lock:
            row.update({"http": list(case["requests"]), "page": case["result"]})
        expected_page = {name: loaded for name, _, loaded in cases}
        expected_http = Counter((urlsplit(request["url"]).path, urlsplit(request["url"]).query)
                                for request in requests if expected_page[request["name"]])
        actual_http = Counter((event["path"], event["query"]) for event in row["http"]
                              if event["method"] == "GET" and event["path"] != "/literal-patterns-test")
        if row["page"] != expected_page or actual_http != expected_http:
            raise RuntimeError(f"Unexpected URL punctuation decisions: {row['page']!r}; requests: {actual_http!r}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append(browser.close_message)


def check_terminal_has(args, stand, profile_root, report):
    row = report["terminal_has"] = {"scenarios": [], "errors": []}
    rules = ("site.dromyuq.test#?#.terminal:has(ul.product)\n"
             "site.dromyuq.test#?#a.structural:has(div:last-child:has-text(Hide))\n"
             "site.dromyuq.test#?#.self-text:has(:has-text(Supported by))\n"
             "site.dromyuq.test#?#div[class^=\"css-\"]:has(>a:has(span:has-text(Sponsored)))\n"
             "site.dromyuq.test#@?#div[class^=\"css-\"]:has(>a span:has-text(Sponsored))\n"
             "except.site.dromyuq.test#@?#div[class^=\"css-\"]:has(>a:has(span:has-text(Sponsored)))\n"
             "site.dromyuq.test#?#.video-holder > center > :has-text(/^Advertisement$/)\n"
             "except.site.dromyuq.test#@?#.video-holder > center > :has-text(/^Advertisement$/)\n"
             "site.dromyuq.test#?#.mixed .item:has(> .goods .label:has-text(/^AD$/))\n"
             "site.dromyuq.test#?#.has-pair:has(> .marker):has(.label:has-text(/^Sponsored$/))\n"
             "site.dromyuq.test#@?#.has-pair:has(.label:has-text(/^Sponsored$/)):has(> .marker)\n"
             "except.site.dromyuq.test#@?#.has-pair:has(> .marker):has(.label:has-text(/^Sponsored$/))\n"
             "site.dromyuq.test#?#.has-reverse:has(.label:has-text(Sponsored)):has(> .marker)\n"
             "site.dromyuq.test#?#.padded-text:has(a:has-text(/(?:Ad|Sponsorisé)[\\u200B-\\u200D\\uFEFF]*$/))\n"
             "except.site.dromyuq.test#@?#.padded-text:has(a:has-text(/(?:Ad|Sponsorisé)[\\u200B-\\u200D\\uFEFF]*$/))\n"
             "site.dromyuq.test#?#.exact-text:has(a:has-text(/^(?:AD|An[uú]ncio|광고|広告)$/))\n"
             "except.site.dromyuq.test#@?#.exact-text:has(a:has-text(/^(?:AD|An[uú]ncio|광고|広告)$/))\n"
             "site.dromyuq.test#@?#.exact-text:has(a:has-text(/^(?:AD|Anuncio|Anúncio|광고|広告)$/))\n")
    row["oracleRules"] = rules
    adjacent = ("#adjacent-outlet > .adjacent-card"
                ":has(a.link[data-ad] div.frame > div.label:has-text(/^(?:AD|An[uú]ncio|광고|広告)$/))"
                ":has(+ .adjacent-card a.link:not([data-ad]))")
    adjacent_rules = f"site.dromyuq.test#?#{adjacent}\nexcept.site.dromyuq.test#@?#{adjacent}\n"
    row["adjacentOracleRules"] = adjacent_rules
    unsupported = "site.dromyuq.test#?#.crossing:has(> .goods .container .label:has-text(/^AD$/))\n"
    for host in ("site.dromyuq.test", "except.site.dromyuq.test", "other.test"):
        profile = create_profile(profile_root, "terminal-has-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules + adjacent_rules + unsupported, encoding="utf-8")
        run = stand.new_run("terminal-has-" + host)
        url = f"http://{host}:{stand.server_port}/terminal-has-test?run={run}"
        browser = Browser(args.browser, profile, url)
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No terminal has result for {host}")
            active = host == "site.dromyuq.test" or host == "except.site.dromyuq.test"
            implicit_active = host == "site.dromyuq.test"
            expected = {"has-yes": active, "has-no": False, "last-yes": active, "last-no": False,
                        "self-yes": active, "self-child": active, "self-no": False,
                        "has-both": implicit_active, "has-text-only": False, "has-structure-only": False,
                        "has-reverse": active, "padded-text-split": implicit_active,
                        "padded-text-plain": implicit_active, "padded-text-tail": False, "padded-text-middle": False,
                        "exact-text-split": implicit_active, "exact-text-ascii": implicit_active,
                        "exact-text-short": implicit_active, "exact-text-prefix": False,
                        "exact-text-newline": False, "exact-text-class-near": False,
                        "adjacent-match": implicit_active, "adjacent-far": False, "adjacent-excluded": False,
                        "adjacent-no-text": False, "adjacent-wrong-child": False,
                        "mixed-yes": active, "mixed-deep": False, "mixed-wrong": False, "mixed-boundary": False,
                        "nested-has-yes": implicit_active, "nested-has-deep": False, "nested-has-wrong": False,
                        "implicit-yes": implicit_active, "implicit-no": False, "implicit-exception": implicit_active,
                        "implicit-sibling": False, "implicit-parent": False, "implicit-deep": implicit_active}
            item["page"] = case["result"]
            if item["page"] != expected:
                raise RuntimeError(f"{host}: expected {expected!r}, got {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: {browser.close_message}")


def check_xpath_inequality(args, stand, profile_root, report):
    row = report["xpath_inequality"] = {"scenarios": [], "errors": []}
    selector = ('[data-test^="homepage-section-"] > section[data-container]'
                ':xpath(self::*[.//img[@alt="Promoted"]/@src != '
                '//div[starts-with(@data-test,"homepage-section-")]/section[@data-container]'
                '[substring(normalize-space(.),1,1) != ""]'
                '[contains("0123456789", substring(normalize-space(.),1,1))]'
                '//img[@alt="Promoted"]/@src])')
    rules = (f'site.dromyuq.test#?#{selector}\n'
             f'except.site.dromyuq.test#@?#{selector}\n')
    cases = (
        ("empty-left", [], ["/xpath-inequality/a"], "1", False, "site.dromyuq.test"),
        ("namespaced-src", [], ["/xpath-inequality/b"], "1", False, "site.dromyuq.test"),
        ("empty-right", ["/xpath-inequality/a"], [], "1", False, "site.dromyuq.test"),
        ("equal-singletons", ["/xpath-inequality/a"], ["/xpath-inequality/a"], "1", False, "site.dromyuq.test"),
        ("different", ["/xpath-inequality/a"], ["/xpath-inequality/b"], "1", True, "site.dromyuq.test"),
        ("existential", ["/xpath-inequality/a", "/xpath-inequality/b"], ["/xpath-inequality/a"],
         "1", True, "site.dromyuq.test"),
        ("whitespace-digit", ["/xpath-inequality/a"], ["/xpath-inequality/b"], "  &#9; 7", True, "site.dromyuq.test"),
        ("whitespace-only", ["/xpath-inequality/a"], ["/xpath-inequality/b"], "  &#9; ", False, "site.dromyuq.test"),
        ("nondigit", ["/xpath-inequality/a"], ["/xpath-inequality/b"], " X", False, "site.dromyuq.test"),
        ("domain-control", ["/xpath-inequality/a"], ["/xpath-inequality/b"], "1", True, "other.test"),
        ("exact-exception", ["/xpath-inequality/a"], ["/xpath-inequality/b"], "1", True,
         "except.site.dromyuq.test"),
    )
    for label, subject, reference, reference_text, expected, host in cases:
        profile = create_profile(profile_root, "xpath-inequality-" + label)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         'user_pref("network.dns.localDomains", "site.dromyuq.test,except.site.dromyuq.test,other.test");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("xpath-inequality-" + label)
        case = stand.runs[run]
        case["xpath_inequality_fixture"] = {"subject": subject, "reference": reference, "reference_text": reference_text,
                                            "namespaced": label == "namespaced-src"}
        browser = Browser(args.browser, profile, f"http://{host}:{stand.server_port}/xpath-inequality-test?run={run}")
        item = {"scenario": label, "pid": browser.process.pid, "expectedXPath": expected}
        row["scenarios"].append(item)
        try:
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No XPath fixture result for {label}")
            item["page"] = case["result"]
            expected_hidden = expected and host == "site.dromyuq.test"
            if case["result"] != {"oracle": expected, "hidden": expected_hidden}:
                raise RuntimeError(f"{label}: expected oracle={expected}, hidden={expected_hidden}, got {case['result']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(browser.close_message)


def check_abp_properties_lifecycle(args, stand, profile_root, report):
    rules = ("127.0.0.1##:-abp-properties(padding-left: 37px;)\n"
             "127.0.0.1##.classic\n"
             "127.0.0.1##:-abp-properties(padding-left: 37px;):remove()\n")
    row = report["abp_properties_lifecycle"] = {"scenarios": [], "errors": []}
    fixture = Path(__file__).with_name("status-probe")
    probe = args.evidence / "abp-properties-status-probe.xpi"
    with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
        for name in ("install.rdf", "bootstrap.js"):
            package.write(fixture / name, name)
    for label in ("delayed", "overflow"):
        profile = create_profile(profile_root, "abp-properties-" + label)
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "import-probe").touch()
        (profile / "import-1.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("abp-lifecycle-warm"), stand.new_run("abp-lifecycle")
        browser = Browser(args.browser, profile, stand.url(warm))
        case = stand.runs[run]
        item = {"scenario": label}
        row["scenarios"].append(item)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            (profile / "import-1.go").touch()
            item["import"] = read_status_probe(browser, args.timeout, "import-1.json")
            if item["import"].get("imported") != "2 active rules" or item["import"].get("skipped") != "1":
                raise RuntimeError(f"Unexpected ABP import report: {item['import']!r}")
            with stand.lock:
                stand.runs[warm]["next"] = f"http://127.0.0.1:{stand.server_port}/abp-properties/{label}?run={run}"
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No ABP lifecycle result for {label}")
            with stand.lock:
                item["page"] = case["result"]
            expected = ({"before": False, "after": True, "classic": True} if label == "delayed"
                        else {"target": False, "classic": True})
            if item["page"] != expected:
                raise RuntimeError(f"Unexpected ABP {label} result: {item['page']!r}")
            if label == "delayed":
                (profile / "import-2.remove").touch()
                (profile / "import-2.go").touch()
                item["removed"] = read_status_probe(browser, args.timeout, "import-2.json")
                if item["removed"].get("imported") != "None":
                    raise RuntimeError(f"Could not remove ABP rules: {item['removed']!r}")
                with stand.lock:
                    case["cosmetic_command"] = {"index": 1}
                deadline = time.monotonic() + args.timeout
                while time.monotonic() < deadline and browser.process.poll() is None:
                    with stand.lock:
                        item["after_removal"] = case["cosmetic_observations"].get(1)
                    if item["after_removal"] is not None:
                        break
                    time.sleep(0.1)
                if item.get("after_removal") != {"target": False, "classic": False}:
                    raise RuntimeError(f"ABP styles survived removal: {item.get('after_removal')!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            (profile / "import-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_abp_properties(args, stand, profile_root, report):
    rules = ("site.dromyuq.test##:-abp-properties(height: 300px; width: 315px;)\n"
             "site.dromyuq.test#?#:-abp-properties(*data:image*)\n"
             "site.dromyuq.test##:-abp-properties(padding-left: 37px;)\n"
             "site.dromyuq.test##:-abp-properties(margin-left: 123px; position: absolute;)\n"
             "except.site.dromyuq.test#@#:-abp-properties(margin-left: 123px; position: absolute;)\n")
    row = report["abp_properties"] = {"rules": rules, "scenarios": [], "errors": []}
    for host in ("site.dromyuq.test", "except.site.dromyuq.test", "other.test"):
        profile = create_profile(profile_root, "abp-properties-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("abp-properties-" + host)
        browser = Browser(args.browser, profile, f"http://{host}:{stand.server_port}/abp-properties/page?run={run}")
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No ABP properties result for {host}")
            with stand.lock:
                item["page"] = case["result"]
            stylesheet = next((request for request in case["requests"]
                               if request["path"] == "/abp-properties/style.css"), None)
            if not stylesheet or stylesheet["status"] != 200:
                raise RuntimeError(f"Missing same-origin stylesheet response for {host}")
            active = host != "other.test"
            expected = {"pair": active, "split": False, "inline": False, "wild": active,
                        "external": active, "except": host == "site.dromyuq.test", "control": False}
            if item["page"] != expected:
                raise RuntimeError(f"Unexpected stylesheet properties for {host}: {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")


def check_matches_css_base(args, stand, profile_root, report):
    rules = ("site.dromyuq.test#?#.position-probe:matches-css(position: absolute)\n"
             "site.dromyuq.test#?#.position-except:matches-css(position: absolute)\n"
             "site.dromyuq.test#@?#.position-except:matches-css(position: absolute)\n"
             "site.dromyuq.test#?##visibility:matches-css(visibility: visible)\n"
             "site.dromyuq.test#?##opacity:matches-css(opacity: 0)\n"
             "site.dromyuq.test#@?##opacity:matches-css(z-index: 0)\n"
             "site.dromyuq.test#?##z-index:matches-css(z-index: 17)\n"
             "site.dromyuq.test#?##background:matches-css(background-image: /^linear-gradient/)\n")
    row = report["matches_css_base"] = {"rules": rules, "scenarios": [], "errors": []}
    for host in ("site.dromyuq.test", "other.test"):
        profile = create_profile(profile_root, "matches-css-base-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("matches-css-base-" + host)
        browser = Browser(args.browser, profile, f"http://{host}:{stand.server_port}/matches-css-base/page?run={run}")
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No base CSS result for {host}")
            with stand.lock:
                item["page"] = case["result"]
            active = host == "site.dromyuq.test"
            first = {"positive": active, "negative": False, "exception": False, "late": False, "control": False,
                     "visibility": active, "opacity": active, "z-index": active, "background": active}
            later = dict(first, late=active)
            if item["page"] != {"first": first, "second": later, "third": later, "poisoned": 0}:
                raise RuntimeError(f"Unexpected base CSS behavior for {host}: {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")


def check_matches_pseudo(args, stand, profile_root, report):
    mixed = r'.mixed:matches-css-before(content: /^\s*\"(Advertis.+|Werbung|广告)\"\s*$/)'
    legacy = r'.legacy-content:matches-css-before(content: /^\s*"(Advertis.+|Werbung)"\s*$/)'
    rules = ('site.dromyuq.test#?#.probe:matches-css-before(content: "Sponsored")\n'
             'site.dromyuq.test#?#.probe:matches-css-after(content: /^"Advertisement"$/)\n'
             'except.site.dromyuq.test#@?#.probe:matches-css-before(content: "Sponsored")\n' +
             f"site.dromyuq.test##{mixed}\nexcept.site.dromyuq.test#@#{mixed}\nsite.dromyuq.test##{legacy}\n")
    row = report["matches_pseudo"] = {"rules": rules, "scenarios": [], "errors": []}
    for host in ("site.dromyuq.test", "except.site.dromyuq.test", "other.test"):
        profile = create_profile(profile_root, "matches-pseudo-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("matches-pseudo-" + host)
        browser = Browser(args.browser, profile, f"http://{host}:{stand.server_port}/matches-pseudo/page?run={run}")
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No pseudo CSS result for {host}")
            with stand.lock:
                item["page"] = case["result"]
            expected = {"before": host == "site.dromyuq.test", "after": host != "other.test",
                        "wrong": False, "near": False, "control": False}
            active = host == "site.dromyuq.test"
            expected.update({"mixed-prefix": active, "mixed-short": False, "mixed-exact": active,
                             "mixed-case": False, "mixed-chinese": active, "mixed-near": False,
                             "mixed-after": False, "mixed-late": active, "legacy-content": host != "other.test"})
            if item["page"] != expected:
                raise RuntimeError(f"{host}: expected {expected!r}, got {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")


def check_matches_media(args, stand, profile_root, report):
    rules = ("site.dromyuq.test##.slot:matches-media((min-width: 700px))\n"
             "site.dromyuq.test##.except-slot:matches-media((min-width: 700px))\n"
             "site.dromyuq.test#@#.except-slot:matches-media((min-width: 700px))\n"
             "site.dromyuq.test##.malformed:matches-media((min-width: nonsense))\n")
    row = report["matches_media"] = {"rules": rules, "scenarios": [], "errors": []}
    for host in ("site.dromyuq.test", "other.test"):
        profile = create_profile(profile_root, "matches-media-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("matches-media-warm"), stand.new_run("matches-media")
        browser = Browser(args.browser, profile, stand.url(warm))
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/matches-media/parent?run={run}"
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No matches-media result for {host}")
            with stand.lock:
                item["page"] = case["result"]
            def state(wide):
                return {"slot": wide and host == "site.dromyuq.test", "exception": False,
                        "control": False, "malformed": False}
            if item["page"] != {"states": [state(True), state(False), state(True)]}:
                raise RuntimeError(f"Unexpected matches-media behavior for {host}: {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")


def check_matches_attr(args, stand, profile_root, report):
    rules = ('site.dromyuq.test##div[id]:matches-attr("/trackid$/")\n'
             'site.dromyuq.test##button:matches-attr("data-token"="approved")\n'
             'site.dromyuq.test##button:matches-attr("/^data-proof-/"="/^ok[0-9]$/")\n'
             'except.site.dromyuq.test#@#button:matches-attr("data-token"="approved")\n')
    elements = [
        {"id": "any-match", "tag": "div", "attrs": {"id": "any-match", "data-trackid": ""}},
        {"id": "any-other", "tag": "div", "attrs": {"id": "any-other", "data-trackidx": "value"}},
        {"id": "literal-match", "tag": "button", "attrs": {"id": "literal-match", "data-token": "approved"}},
        {"id": "literal-near", "tag": "button", "attrs": {"id": "literal-near", "data-token": "unapproved"}},
        {"id": "split", "tag": "button", "attrs": {"id": "split", "data-token": "other", "data-other": "approved"}},
        {"id": "regex-match", "tag": "button", "attrs": {"id": "regex-match", "data-proof-id": "ok7"}},
        {"id": "regex-near", "tag": "button", "attrs": {"id": "regex-near", "data-proof-id": "ok77"}},
        {"id": "control", "tag": "p", "attrs": {"id": "control", "data-trackid": "yes"}},
    ]
    row = report["matches_attr"] = {"rules": rules, "elements": elements, "scenarios": [], "errors": []}
    for host in ("site.dromyuq.test", "except.site.dromyuq.test", "other.test"):
        profile = create_profile(profile_root, "matches-attr-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("matches-attr-" + host)
        browser = Browser(args.browser, profile, f"http://{host}:{stand.server_port}/matches-attr/page?run={run}")
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No matches-attr result for {host}")
            with stand.lock:
                item["page"] = case["result"]
            expected = dict.fromkeys((element["id"] for element in elements), False)
            if host != "other.test":
                expected["any-match"] = expected["regex-match"] = True
                expected["literal-match"] = host == "site.dromyuq.test"
            if item["page"] != expected:
                raise RuntimeError(f"{host}: expected {expected!r}, got {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")


def check_watch_attr_class(args, stand, profile_root, report):
    rules = ("site.dromyuq.test##.pi-btn--play.pi-btn:watch-attr(disabled):remove-class(is-locked)\n"
             "except.site.dromyuq.test#@#.pi-btn--play.pi-btn:watch-attrs(disabled):remove-class(is-locked)\n"
             "site.dromyuq.test##.ordinary:remove-class(is-locked)\n"
             "site.dromyuq.test##.malformed:watch-attr([disabled]):remove-class(is-locked)\n")
    row = report["watch_attr_class"] = {"scenarios": [], "errors": []}
    for label, host in (("active", "site.dromyuq.test"), ("exception", "except.site.dromyuq.test"),
                        ("out-of-scope", "other.test")):
        profile = create_profile(profile_root, "watch-attr-class-" + label)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("watch-attr-class-" + label)
        browser = Browser(args.browser, profile, f"http://{host}:{stand.server_port}/watch-attr-class/page?run={run}")
        item = {"scenario": label}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No watch-attr class result for {label}")
            with stand.lock:
                item["page"] = case["result"]
            locked = [label != "active", True, label == "out-of-scope", True]
            expected = {"initial": locked, "after": locked, "disabled": True}
            if item["page"] != expected:
                raise RuntimeError(f"{label}: expected {expected!r}, got {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_matches_path(args, stand, profile_root, report):
    chain = ':not(:matches-path(/fanza/)) section:has(> div.c-section-title-button > a[href^="/fanza/"])'
    card = ":not(:matches-path(/fanza/)) .p-image-cards__item:has(> a.gtm-event-click)"
    rules = ("site.dromyuq.test##:matches-path(/shop) .path-shop\n"
             "site.dromyuq.test##:not(:matches-path(/fanza/)) .path-not-fanza\n"
             "site.dromyuq.test##:matches-path(%2Fshop) .path-escaped\n"
             "except.site.dromyuq.test#@#:matches-path(/shop) .path-shop\n" +
             f"site.dromyuq.test##{chain}\nsite.dromyuq.test##{card}\nexcept.site.dromyuq.test#@#{chain}\n" +
             "site.dromyuq.test##:matches-path(/shop) .positive-path:has(> span.target)\n")
    row = report["matches_path"] = {"rules": rules, "scenarios": [], "errors": []}
    cases = (("path", "site.dromyuq.test", "shop", "", (True, True, False)),
             ("escaped-query", "site.dromyuq.test", "other", "&q=%2Fshop", (False, True, True)),
             ("hash-only", "site.dromyuq.test", "other", "#shop-fanza", (False, True, False)),
             ("fanza-path", "site.dromyuq.test", "fanza", "", (False, False, False)),
             ("fanza-query", "site.dromyuq.test", "other", "&q=/fanza/", (False, False, False)),
             ("exception", "except.site.dromyuq.test", "shop", "", (False, True, False)),
             ("out-of-scope", "other.test", "shop", "", (False, False, False)))
    for label, host, path, suffix, values in cases:
        profile = create_profile(profile_root, "matches-path-" + label)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("matches-path-" + label)
        url = f"http://{host}:{stand.server_port}/matches-path/{path}?run={run}{suffix}"
        browser = Browser(args.browser, profile, url)
        item = {"scenario": label, "url": url}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No matches-path result for {label}")
            with stand.lock:
                item["page"] = case["result"]
            initial = dict(zip(("shop", "not-fanza", "escaped", "control"), (*values, False)))
            initial.update(chain=values[1] and label != "exception", card=values[1], late=False,
                           positive=host.endswith("site.dromyuq.test") and path == "shop")
            initial.update({"chain-near": False, "chain-wrong": False, "card-near": False})
            expected = {"initial": initial, "after": {**initial, "late": values[1]}}
            if item["page"] != expected:
                raise RuntimeError(f"{label}: expected {expected!r}, got {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_procedural_relations(args, stand, profile_root, probe, report):
    profile = create_profile(profile_root, "procedural-relations")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", '
                     '"site.dromyuq.test,sub.site.dromyuq.test,other.test");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    rules = ("site.dromyuq.test#?#.outer:has(.label:has-text(Sponsored))\n"
             "site.dromyuq.test#?#.direct:has(> .label:has-text(/^Sponsored/i))\n"
             "site.dromyuq.test#?#.except:has(.label:has-text(Sponsored))\n"
             "site.dromyuq.test#@?#.except:has(.label:has-text(Sponsored))\n"
             "site.dromyuq.test#?#.up-css:upward(.up-parent)\n"
             "site.dromyuq.test#?#span.up-self:upward(.up-self)\n"
             "site.dromyuq.test#?#.up-numeric:upward(2)\n"
             "site.dromyuq.test#?#.up-no-ancestor:upward(.absent-parent)\n"
             "site.dromyuq.test#?#.up-text:has-text(Sponsored):upward(1)\n"
             "site.dromyuq.test#?#.up-except:upward(.up-except-parent)\n"
             "site.dromyuq.test#@?#.up-except:upward(.up-except-parent)\n"
             "site.dromyuq.test#?#.up-min:min-text-length(5):upward(1)\n"
             "site.dromyuq.test#?#.up-both:upward(1)\n"
             "site.dromyuq.test#?#.up-both:upward(2)\n")
    (profile / "import-1.txt").write_text(rules, encoding="utf-8")
    imported_count = f"{len(rules.splitlines())} active rules"
    row = {"scenario": "procedural-relations", "snapshots": [], "sessions": [],
           "oracle": {"rules": rules, "elements": [
               {"id": "outer", "classes": ["outer"], "children": [
                   {"classes": ["label"], "text": "Sponsored item"}]},
               {"id": "outer-near", "classes": ["outer"], "children": [
                   {"classes": ["label"], "text": "sponsored item"}]},
               {"id": "direct", "classes": ["direct"], "children": [
                   {"classes": ["label"], "text": "sponsored item"}]},
               {"id": "direct-deep", "classes": ["direct"], "children": [
                   {"classes": [], "children": [{"classes": ["label"], "text": "Sponsored item"}]}]},
               {"id": "exception", "classes": ["except"], "children": [
                   {"classes": ["label"], "text": "Sponsored item"}]},
               {"id": "changed", "classes": ["outer"], "children": [
                   {"id": "changed-label", "classes": ["label"], "text": "Ordinary item"}]},
               {"id": "control", "classes": ["control"], "children": [
                   {"classes": ["label"], "text": "Sponsored item"}]}]}, "errors": []}
    report["procedural_relations"] = row
    keys = ("outer", "outer-near", "direct", "direct-deep", "exception", "changed", "control",
            "up-nearest", "up-nearest-inner", "up-self", "up-number", "up-missing", "up-text",
            "up-text-positive", "up-except", "up-min", "up-both-inner", "up-both-outer")

    def wanted(active, changed=False):
        result = dict.fromkeys(keys, False)
        result["outer"] = result["direct"] = active
        result["changed"] = active and changed
        for key in ("up-nearest-inner", "up-self", "up-number", "up-text-positive", "up-min",
                    "up-both-inner", "up-both-outer"):
            result[key] = active
        return result

    def wait_page(browser, run, label, expected):
        case = stand.runs[run]
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError(f"No procedural text page for {label}")
        value = case["result"]
        if value != expected:
            raise RuntimeError(f"{label}: expected {expected!r}, got {value!r}")
        row["snapshots"].append({"scenario": label, "pid": browser.process.pid,
                                 "run": run, "page": value})

    def observe(browser, run, label, expected, index, text=None, large=None):
        case = stand.runs[run]
        command = {"index": index, "waitForVisible": label == "text-remove"}
        if text is not None:
            command["text"] = text
        if large is not None:
            command["large"] = large
        with stand.lock:
            case["cosmetic_command"] = command
        deadline = time.monotonic() + args.timeout
        value = None
        while time.monotonic() < deadline and browser.process.poll() is None:
            with stand.lock:
                value = case["cosmetic_observations"].get(index)
            if value is not None and (not command["waitForVisible"] or value == expected):
                break
            time.sleep(0.1)
        if value != expected:
            raise RuntimeError(f"{label}: expected {expected!r}, got {value!r}")
        row["snapshots"].append({"scenario": label, "pid": browser.process.pid,
                                 "run": run, "page": value})

    def navigate(browser, current, host, label, active):
        following = stand.new_run(label)
        with stand.lock:
            stand.runs[current]["next"] = f"http://{host}:{stand.server_port}/procedural-relations-test?run={following}"
        wait_page(browser, following, label, wanted(active))
        return following

    def close(browser):
        try:
            (profile / "import-stop").touch()
            done = read_status_probe(browser, 2, "import-done.json")
            if "error" in done:
                row["errors"].append(done["error"])
        finally:
            browser.close()
            row["sessions"][-1]["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append("Browser did not exit normally")

    browser = None
    try:
        initial = stand.new_run("procedural-baseline")
        browser = Browser(args.browser, profile,
                          f"http://site.dromyuq.test:{stand.server_port}/procedural-relations-test?run={initial}")
        row["sessions"].append({"pid": browser.process.pid})
        ready = read_status_probe(browser, args.timeout)
        if "error" in ready:
            raise RuntimeError(ready["error"])
        wait_page(browser, initial, "baseline", wanted(False))
        (profile / "import-1.go").touch()
        status = read_status_probe(browser, args.timeout, "import-1.json")
        row["import_status"] = status
        if status["imported"] != imported_count or status["skipped"] != "0":
            raise RuntimeError(f"Unexpected procedural import: {status!r}")
        observe(browser, initial, "after-import", wanted(True), 1)
        observe(browser, initial, "text-add", wanted(True, True), 2, "Sponsored item")
        observe(browser, initial, "text-remove", wanted(True), 3, "Ordinary item")
        current = navigate(browser, initial, "sub.site.dromyuq.test", "subdomain", True)
        current = navigate(browser, current, "other.test", "other-domain", False)
        close(browser)
        browser = None
        for pattern in ("import-*.go", "import-*.json"):
            for path in profile.glob(pattern):
                path.unlink()
        (profile / "import-stop").unlink()
        (profile / "status-probe.json").unlink()
        restored = stand.new_run("procedural-restored")
        browser = Browser(args.browser, profile,
                          f"http://site.dromyuq.test:{stand.server_port}/procedural-relations-test?run={restored}")
        row["sessions"].append({"pid": browser.process.pid})
        status = read_status_probe(browser, args.timeout)
        if "error" in status or status["import"]["imported"] != imported_count:
            raise RuntimeError(f"Unexpected procedural restore: {status!r}")
        wait_page(browser, restored, "restored", wanted(True))
        (profile / "import-1.remove").touch()
        (profile / "import-1.go").touch()
        removed = read_status_probe(browser, args.timeout, "import-1.json")
        if removed["imported"] != "None":
            raise RuntimeError(f"Unexpected procedural removal: {removed!r}")
        observe(browser, restored, "removed", wanted(False), 1)
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        if browser is not None:
            close(browser)
    for snapshot in row["snapshots"]:
        label = snapshot["scenario"]
        snapshot["oracleContext"] = {
            "host": ("sub.site.dromyuq.test" if label == "subdomain" else
                     "other.test" if label == "other-domain" else "site.dromyuq.test"),
            "active": label not in ("baseline", "removed", "budget-exhausted"),
            "changedText": ("Sponsored item" if label == "text-add" else
                            "Prefix Sponsored item" if label == "anchor-control" else "Ordinary item"),
            "budgetExhausted": label == "budget-exhausted",
        }


def check_entity_script_regex(args, stand, profile_root, report):
    rules = (r"/\/[0-9a-f]{12}\.js$/$script,1p,domain=sample.*|partner.example|~blocked.sample.co.uk" "\n"
             r"@@/\/except\/[0-9a-f]{12}\.js$/$script,1p,from=sample.*|partner.example|~blocked.sample.co.uk" "\n"
             r"/\/cancel-[0-9a-f]{12}\.js$/$script,1p,domain=sample.*|partner.example" "\n"
             r"/\/cancel-[0-9a-f]{12}\.js$/$script,badfilter,first-party,from=PARTNER.example|SAMPLE.*" "\n")
    row = report["entity_script_regex"] = {"rules": rules, "scenarios": [], "errors": []}
    hosts = ("www.sample.co.uk", "partner.example", "blocked.sample.co.uk", "other.test")
    third = "asset.other.test"
    for host in hosts:
        profile = create_profile(profile_root, "entity-script-regex-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('user_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{",".join((*hosts, third))}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("entity-script-regex-warm"), stand.new_run("entity-script-regex")
        port = stand.server_port
        origin = f"http://{host}:{port}"
        browser = Browser(args.browser, profile, f"{origin}/xhr-abort/warm?run={warm}")
        item = {"source": host}
        row["scenarios"].append(item)
        fixture = (
            ("exact", host, "exact/0123456789ab.js", False),
            ("third-party", third, "third/0123456789ab.js", False),
            ("image", host, "image/0123456789ab.js", True),
            ("query", host, "query/0123456789ab.js?version=1", False),
            ("excepted", host, "except/0123456789ab.js", False),
            ("cancelled", host, "cancel-0123456789ab.js", False),
        )
        requests = [{"name": name, "url": f"http://{target}:{port}/pattern/{run}/{asset}", "image": image}
                    for name, target, asset, image in fixture]
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            case = stand.runs[run]
            with stand.lock:
                case["pattern_cases"] = requests
                stand.runs[warm]["next"] = f"{origin}/pattern-test?run={run}"
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError("No browser entity script regex result")
            with stand.lock:
                item["page"], events = case["result"], list(case["requests"])
            for request in requests:
                name = request["name"]
                url = urlsplit(request["url"])
                seen = sum(event["method"] == "GET" and event["host"] == url.netloc and event["path"] == url.path
                           and event["query"] == url.query for event in events)
                passed = name != "exact" or host not in hosts[:2]
                if seen != int(passed) or item["page"].get(name) != {"loaded": passed, "executed": passed}:
                    raise RuntimeError(f"{host} {name}: page {item['page'].get(name)!r}, GETs={seen}")
            item["traffic"] = [event for event in events if event["path"].startswith(f"/pattern/{run}/")]
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(browser.close_message)


def check_entity_path(args, stand, profile_root, probe, report):
    rules = ("/entity391-script.js$script,domain=sample.*\n"
             "/entity391-prefix/*$image,domain=sample.*|partner.example|~blocked.sample.co.uk\n"
             "/entity391-regex.*/$script,domain=sample.*\n")
    row = report["entity_path"] = {"rules": rules, "scenarios": [], "errors": []}
    hosts = ("sample.org", "www.sample.co.uk", "blocked.sample.co.uk", "child.blocked.sample.co.uk",
             "notsample.org", "sample.other.test", "partner.example", "other.test", "asset.other.test")
    for host in hosts[:-1]:
        profile = create_profile(profile_root, "entity-path-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{",".join(hosts)}");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "import-probe").touch()
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("entity-path-warm"), stand.new_run("entity-path")
        port = stand.server_port
        definitions = (("script", "/entity391-script.js", False),
                       ("script-near", "/entity391-script-js", False),
                       ("image", "/entity391-prefix/banner", True),
                       ("image-near", "/entity391-prefixx/banner", True),
                       ("image-script", "/entity391-prefix/script", False))
        requests = [{"name": name, "url": f"http://asset.other.test:{port}{path}?run={run}&pattern={name}",
                     "image": image}
                    for name, path, image in definitions]
        stand.runs[run]["pattern_cases"] = requests
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{port}/xhr-abort/warm?run={warm}")
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            item["status"] = status
            if ("error" in status or status.get("import", {}).get("imported") != "2 active rules" or
                    status.get("import", {}).get("skipped") != "1"):
                raise RuntimeError(f"Unexpected entity path import: {status!r}")
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{port}/pattern-test?run={run}"
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No entity path result for {host}")
            with stand.lock:
                item["page"], item["http"] = case["result"], list(case["requests"])
            script_blocked = host in ("sample.org", "www.sample.co.uk", "blocked.sample.co.uk",
                                      "child.blocked.sample.co.uk")
            image_blocked = host in ("sample.org", "www.sample.co.uk", "partner.example")
            for name, _, _ in definitions:
                allowed = not ((name == "script" and script_blocked) or (name == "image" and image_blocked))
                hits = sum(e["method"] == "GET" and parse_qs(e["query"]).get("pattern") == [name]
                           for e in item["http"])
                if item["page"].get(name) != {"loaded": allowed, "executed": allowed} or hits != int(allowed):
                    raise RuntimeError(f"{host} {name}: result {item['page'].get(name)!r}, GETs={hits}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            (profile / "import-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")


def check_entity_denyallow(args, stand, profile_root, probe, report):
    cases = (("frame-only", "*$frame,denyallow=safe.test,domain=shop.*\n"),
             ("xhr-frame-third", "*$xhr,frame,3p,domain=shop.*,denyallow=safe.test\n"))
    row = report["entity_denyallow"] = {"scenarios": [], "errors": []}
    hosts = ("shop.org", "other.test", "safe.test", "sub.safe.test", "ads.other.test")
    for label, rules in cases:
        for host in hosts[:2]:
            profile = create_profile(profile_root, "entity-denyallow-" + label + "-" + host)
            with (profile / "user.js").open("a", encoding="utf-8") as output:
                output.write('\nuser_pref("network.proxy.type", 0);\n'
                             'user_pref("network.dns.disableIPv6", true);\n'
                             f'user_pref("network.dns.localDomains", "{",".join(hosts)}");\n')
            stage(profile, args.xpi)
            stage(profile, probe, "dromyuq-status-probe")
            (profile / "import-probe").touch()
            (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
            warm, run = stand.new_run("entity-denyallow-warm"), stand.new_run("entity-denyallow")
            port = stand.server_port
            browser = Browser(args.browser, profile, f"http://127.0.0.1:{port}/xhr-abort/warm?run={warm}")
            item = {"scenario": label, "host": host}
            row["scenarios"].append(item)
            try:
                status = read_status_probe(browser, args.timeout)
                item["status"] = status
                if ("error" in status or status.get("import", {}).get("imported") != "1 active rule" or
                        status.get("import", {}).get("skipped") != "0"):
                    raise RuntimeError(f"Unexpected entity denyallow import: {status!r}")
                with stand.lock:
                    stand.runs[warm]["next"] = f"http://{host}:{port}/entity-denyallow/page?run={run}"
                case = stand.runs[run]
                if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                    raise RuntimeError(f"No denyallow result for {host}")
                with stand.lock:
                    item["page"], item["http"] = case["result"], list(case["requests"])
                for target in hosts[2:] + ("shop.org",):
                    blocked_frame = host == "shop.org" and target == "ads.other.test"
                    if host == "shop.org" and target == "shop.org" and label == "frame-only":
                        blocked_frame = True
                    blocked_xhr = host == "shop.org" and target == "ads.other.test" and label == "xhr-frame-third"
                    for kind, blocked in (("frame", blocked_frame), ("xhr", blocked_xhr), ("script", False)):
                        hits = [e for e in item["http"] if e["method"] == "GET" and
                                e["path"] == "/entity-denyallow/" + kind and
                                parse_qs(e["query"]).get("host") == [target]]
                        if len(hits) != int(not blocked):
                            raise RuntimeError(f"{label} {host} {target} {kind}: GETs={len(hits)}")
                    if bool(item["page"]["frames"].get(target)) != (not blocked_frame):
                        raise RuntimeError(f"{label} {host} {target}: wrong frame result {item['page']!r}")
                    if item["page"]["xhr"].get(target) != (None if blocked_xhr else "allowed"):
                        raise RuntimeError(f"{label} {host} {target}: wrong fetch result {item['page']!r}")
                    if item["page"]["scripts"].get(target) is not True:
                        raise RuntimeError(f"{label} {host} {target}: script control failed {item['page']!r}")
            except (OSError, RuntimeError, KeyError) as error:
                row["errors"].append(str(error))
            finally:
                (profile / "import-stop").touch()
                browser.close()
                item["graceful_exit"] = browser.graceful
                if not browser.graceful:
                    row["errors"].append(f"{label} {host}: browser did not quit gracefully")


def check_source_entities(args, stand, profile_root, probe, report):
    destination = f"||asset.other.test:{stand.server_port}"
    rules = (f"{destination}/entity381-domain.js$script,domain=sample.*|partner.example|~blocked.sample.co.uk\n"
             f"{destination}/entity381-from.js$script,from=sample.*|partner.example|~blocked.sample.co.uk\n"
             f"{destination}/entity381-invalid.js$script,domain=~sample.*\n"
             f"@@{destination}/entity381-exception.js$script,domain=sample.*\n"
             f"{destination}/entity381-exception.js$script,domain=sample.*\n")
    row = report["source_entities"] = {"rules": rules, "scenarios": [], "errors": []}
    hosts = ("sample.org", "www.sample.org", "sample.co.uk", "deep.sample.co.uk",
             "blocked.sample.co.uk", "child.blocked.sample.co.uk", "notsample.org",
             "sample.other.test", "partner.example", "www.partner.example", "outsider.test", "asset.other.test")
    for host in hosts[:-1]:
        profile = create_profile(profile_root, "source-entities-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{",".join(hosts)}");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "import-probe").touch()
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("source-entities-warm"), stand.new_run("source-entities")
        port = stand.server_port
        requests = [{"name": name, "url": f"http://asset.other.test:{port}/entity381-{name}.js?run={run}&pattern={name}",
                     "image": False}
                    for name in ("domain", "from", "exception", "control")]
        stand.runs[run]["pattern_cases"] = requests
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{port}/xhr-abort/warm?run={warm}")
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            item["status"] = status
            if ("error" in status or status.get("import", {}).get("imported") != "4 active rules" or
                    status.get("import", {}).get("skipped") != "1"):
                raise RuntimeError(f"Unexpected source entity import: {status!r}")
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{port}/pattern-test?run={run}"
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No source entity result for {host}")
            with stand.lock:
                item["page"], item["http"] = case["result"], list(case["requests"])
            blocked = host in ("sample.org", "www.sample.org", "sample.co.uk", "deep.sample.co.uk",
                               "partner.example", "www.partner.example")
            for name in ("domain", "from", "exception", "control"):
                allowed = not blocked or name in ("exception", "control")
                hits = sum(e["method"] == "GET" and parse_qs(e["query"]).get("pattern") == [name]
                           for e in item["http"])
                if item["page"].get(name) != {"loaded": allowed, "executed": allowed} or hits != int(allowed):
                    raise RuntimeError(f"{host} {name}: result {item['page'].get(name)!r}, GETs={hits}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            (profile / "import-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")


def check_source_domains(args, stand, profile_root, probe, report):
    profile = create_profile(profile_root, "source-domains")
    hosts = ("site.dromyuq.test", "sub.site.dromyuq.test", "excluded.site.dromyuq.test",
             "allow.site.dromyuq.test", "other.test", "notsite.dromyuq.test")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", "' + ",".join(hosts) + '");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    port = stand.server_port
    target = f"||127.0.0.1:{port}/source-domain/script.js"
    rules = (target + "$script,to=127.0.0.1,domain=site.dromyuq.test|~excluded.site.dromyuq.test\n" +
             "@@" + target + "$script,from=allow.site.dromyuq.test\n")
    (profile / "import-1.txt").write_text(rules, encoding="utf-8")
    row = {"scenario": "source-domain-filter", "scenarios": [], "errors": []}
    row["oracle"] = {"rules": rules, "url": f"http://127.0.0.1:{port}/source-domain/script.js"}
    report["source_domain_filter"] = row

    def page_url(run, host):
        return f"http://{host}:{port}/source-domain-test?run={run}"

    def check(browser, run, host, imported, offset):
        case = stand.runs[run]
        deadline = time.monotonic() + args.timeout
        while not case["ready"].wait(0.2):
            if browser.process.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError(f"No source-domain page result for {host}")
        with stand.lock:
            events = list(case["requests"])
        blocked = imported and host in hosts[:2]
        wanted = Counter({"/source-domain-test": 1, "/source-domain/control.js": 1})
        if not blocked:
            wanted["/source-domain/script.js"] = 1
        gets = Counter(event["path"] for event in events if event["method"] == "GET")
        if gets != wanted:
            raise RuntimeError(f"{host}: unexpected HTTP requests {dict(gets)!r}")
        if (sum(event["method"] == "POST" and event["path"] == "/result" for event in events) != 1 or
                any(event["status"] != 200 or event["bytes"] == 0 for event in events)):
            raise RuntimeError(f"{host}: unexpected response")
        for event in events:
            if event["path"].startswith("/source-domain/"):
                if event["host"] != f"127.0.0.1:{port}" or event["referer"] != page_url(run, host):
                    raise RuntimeError(f"{host}: unexpected script host or Referer")
            elif event["host"] != f"{host}:{port}":
                raise RuntimeError(f"{host}: unexpected document host")
        markers = case["result"]
        expected = {"script": {"loaded": not blocked, "executed": not blocked},
                    "control": {"loaded": True, "executed": True}}
        if markers != expected:
            raise RuntimeError(f"{host}: unexpected script effects {markers!r}")
        native = diagnostic_lines(profile)[offset:]
        decisions = Counter(tuple(map(int, match.groups())) for line in native
                            if (match := re.fullmatch(
                                r"match type=(\d+) status=(-?\d+) decision=(\d+) line=(\d+)", line)))
        target_decision = (1, 1) if blocked else ((2, 2) if imported and host == hosts[3] else (0, 0))
        wanted_native = Counter({(2, 0, 0, 0): 1})
        wanted_native[(2, 0, *target_decision)] += 1
        if decisions != wanted_native or "channel error" in native:
            raise RuntimeError(f"{host}: unexpected native decisions {dict(decisions)!r}")
        row["scenarios"].append({"scenario": "after-import" if imported else "baseline",
                                 "document_host": host, "run": run, "pid": browser.process.pid,
                                 "document_url": page_url(run, host),
                                 "http": events, "page": markers, "native_log": native, "errors": []})

    initial = stand.new_run("source-domain-before")
    browser = Browser(args.browser, profile, page_url(initial, hosts[0]))
    row["pid"] = browser.process.pid
    try:
        status = read_status_probe(browser, args.timeout)
        if "error" in status:
            raise RuntimeError(status["error"])
        check(browser, initial, hosts[0], False, 0)
        current = initial
        for host in hosts[1:]:
            offset = len(diagnostic_lines(profile))
            following = stand.new_run("source-domain-before")
            with stand.lock:
                stand.runs[current]["next"] = page_url(following, host)
            check(browser, following, host, False, offset)
            current = following
        (profile / "import-1.go").touch()
        row["status"] = read_status_probe(browser, args.timeout, "import-1.json")
        if row["status"]["imported"] != "2 active rules" or row["status"]["skipped"] != "0":
            raise RuntimeError(f"Unexpected source-domain import status: {row['status']!r}")
        for host in hosts:
            offset = len(diagnostic_lines(profile))
            following = stand.new_run("source-domain-after")
            with stand.lock:
                stand.runs[current]["next"] = page_url(following, host)
            check(browser, following, host, True, offset)
            current = following
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        try:
            (profile / "import-stop").touch()
            done = read_status_probe(browser, 2, "import-done.json")
            if "error" in done:
                row["errors"].append(done["error"])
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")


def check_remote_font_switch(args, stand, profile_root, probe, report):
    font = Path(__file__).parent / "fixtures" / "fonts" / "ahem.ttf"
    row = {"scenario": "remote-font-switch", "fixture_sha256": sha(font), "scenarios": [], "errors": []}
    report["remote_font_switch"] = row
    port = stand.server_port
    static_base = f"||127.0.0.1:{port}/font-resource/match"
    imported_rules = static_base + "^$font\n@@" + static_base + "?kind=exception^$font\n"
    allow_url = f"127.0.0.1 http://127.0.0.1:{port}/font-resource/match font allow\n"
    scenarios = (
        ("switch-only", "127.0.0.1", None, "no-remote-fonts: * on\n", "", {"match", "exception", "control"}),
        ("switch-over-exceptions", "127.0.0.1", None, "no-remote-fonts: * true\n" + allow_url,
         imported_rules, {"match", "exception", "control"}),
        ("exact-off", "127.0.0.1", None, "no-remote-fonts: * on\nno-remote-fonts: 127.0.0.1 off\n",
         imported_rules, {"match"}),
        ("site-on", "site.dromyuq.test", None, "no-remote-fonts: * off\nno-remote-fonts: site.dromyuq.test on\n",
         "", {"match", "exception", "control"}),
        ("other-site", "other.test", None, "no-remote-fonts: * off\nno-remote-fonts: site.dromyuq.test on\n",
         "", set()),
        ("top-on-font-host-off", "site.dromyuq.test", "other.test",
         "no-remote-fonts: * off\nno-remote-fonts: site.dromyuq.test on\n", "", {"match", "exception", "control"}),
        ("top-off-font-host-on", "other.test", "site.dromyuq.test",
         "no-remote-fonts: * off\nno-remote-fonts: site.dromyuq.test on\n", "", set()),
    )
    for label, host, font_host, dynamic, imported, blocked in scenarios:
        profile = create_profile(profile_root, "remote-font-" + label)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         'user_pref("network.dns.localDomains", "site.dromyuq.test,other.test");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "import-probe").touch()
        (profile / "dromyuq-dynamic-rules.txt").write_text(dynamic, encoding="utf-8")
        if imported:
            (profile / "dromyuq-imported-filters.txt").write_text(imported, encoding="utf-8")
        run = stand.new_run("remote-font-" + label)
        suffix = f"&fontHost={font_host}" if font_host else ""
        browser = Browser(args.browser, profile, f"http://{host}:{port}/font-resource-test?run={run}{suffix}")
        item = {"scenario": label, "host": host, "font_host": font_host or host,
                "pid": browser.process.pid, "errors": []}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            if "error" in status:
                raise RuntimeError(status["error"])
            item["status"] = status
            expected_import = "2 active rules" if imported else "None"
            if (status["import"]["imported"] != expected_import or
                    status["snapshots"][0]["dynamicRules"] != "Loaded"):
                raise RuntimeError(f"Unexpected remote-font switch status: {status!r}")
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No font page result for {label}")
            with stand.lock:
                events = list(case["requests"])
            gets = Counter(parse_qs(event["query"]).get("kind", [""])[0] for event in events
                           if event["method"] == "GET" and event["path"].startswith("/font-resource/"))
            for event in events:
                if event["method"] != "GET" or not event["path"].startswith("/font-resource/"):
                    continue
                kind = parse_qs(event["query"]).get("kind", [""])[0]
                expected_host = host if kind == "script" else (font_host or host)
                if event["host"] != f"{expected_host}:{port}":
                    raise RuntimeError(f"{label}/{kind}: unexpected request host {event['host']!r}")
            for name in ("match", "exception", "control", "script"):
                allowed = name not in blocked
                marker = case["result"].get(name, {})
                if bool(gets[name]) is not allowed or marker.get("loaded") is not allowed:
                    raise RuntimeError(f"{label}/{name}: unexpected GET or load: {marker!r}, GETs={gets[name]}")
                if name == "script" and marker.get("executed") is not True:
                    raise RuntimeError(f"{label}: script control did not execute")
            if (sum(event["method"] == "POST" and event["path"] == "/result" for event in events) != 1 or
                    any(event["status"] != 200 or event["bytes"] == 0 for event in events)):
                raise RuntimeError(f"{label}: unexpected HTTP response")
            item.update({"get_counts": dict(gets), "http": events, "page": case["result"],
                         "native_log": diagnostic_lines(profile)})
        except (OSError, RuntimeError, KeyError) as error:
            item["errors"].append(str(error))
        finally:
            try:
                (profile / "import-stop").touch()
                done = read_status_probe(browser, 2, "import-done.json")
                if "error" in done:
                    item["errors"].append(done["error"])
            except (OSError, RuntimeError) as error:
                item["errors"].append(str(error))
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                item["errors"].append("Browser did not exit normally")
            row["errors"].extend(item["errors"])


def check_inline_font(args, stand, profile_root, report):
    row = report["inline_font"] = {"scenarios": [], "errors": []}
    block = "||127.0.0.1^$inline-font\n"
    exception = f"@@||127.0.0.1:{stand.server_port}/inline-font-test?$inline-font\n"
    cases = (
        ("baseline", "", "", True, True),
        ("static", block, "", False, True),
        ("exception", block + exception, "", True, True),
        ("switch", "", "no-remote-fonts: 127.0.0.1 on\n", False, False),
    )
    for label, rules, dynamic, inline, external in cases:
        profile = create_profile(profile_root, "inline-font-" + label)
        stage(profile, args.xpi)
        if rules:
            (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        if dynamic:
            (profile / "dromyuq-dynamic-rules.txt").write_text(dynamic, encoding="utf-8")
        run = stand.new_run("inline-font-" + label)
        url = f"http://127.0.0.1:{stand.server_port}/inline-font-test?run={run}"
        browser = Browser(args.browser, profile, url)
        item = {"scenario": label, "url": url, "rules": rules}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No inline-font result for {label}")
            item["page"] = case["result"]
            if item["page"] != {"inline": inline, "external": external}:
                raise RuntimeError(f"{label}: unexpected font load results {item['page']!r}")
            with stand.lock:
                requests = [event for event in case["requests"] if event["path"] == "/font-resource/control"]
            if bool(requests) != external:
                raise RuntimeError(f"{label}: unexpected external font transfers {requests!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(browser.close_message)


def check_font_resource(args, stand, profile_root, probe, report):
    font = Path(__file__).parent / "fixtures" / "fonts" / "ahem.ttf"
    row = {"scenario": "font-resource", "fixture_sha256": sha(font), "scenarios": [], "errors": []}
    report["font_resource"] = row
    port = stand.server_port
    static_base = f"||127.0.0.1:{port}/font-resource/match"
    target = f"http://127.0.0.1:{port}/font-resource/match"
    cases = (
        ("baseline", "", "", set()),
        ("font-block", static_base + "^$font\n", "", {"match", "exception"}),
        ("font-exception", static_base + "^$font\n@@" + static_base +
         "?kind=exception^$font\n", "", {"match"}),
        ("font-negated", static_base + "^$~font\n", "", {"script"}),
        ("dynamic-font", "", f"127.0.0.1 {target} font block\n", {"match", "exception"}),
    )
    for label, imported, dynamic, blocked in cases:
        profile = create_profile(profile_root, "font-" + label)
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "import-probe").touch()
        if imported:
            (profile / "dromyuq-imported-filters.txt").write_text(imported, encoding="utf-8")
        if dynamic:
            (profile / "dromyuq-dynamic-rules.txt").write_text(dynamic, encoding="utf-8")
        run = stand.new_run("font-" + label)
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{port}/font-resource-test?run={run}")
        item = {"scenario": label, "pid": browser.process.pid, "errors": []}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            if "error" in status:
                raise RuntimeError(status["error"])
            item["status"] = status
            expected_count = imported.count("\n")
            expected_import = f"{expected_count} active rule{'s' if expected_count != 1 else ''}" if imported else "None"
            if status["import"]["imported"] != expected_import:
                raise RuntimeError(f"Unexpected font import status: {status!r}")
            if dynamic and status["snapshots"][0]["dynamicRules"] != "Loaded":
                raise RuntimeError(f"Dynamic font rules did not load: {status!r}")
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No font page result for {label}")
            with stand.lock:
                events = list(case["requests"])
            gets = Counter(parse_qs(event["query"]).get("kind", [""])[0] for event in events
                           if event["method"] == "GET" and event["path"].startswith("/font-resource/"))
            for name in ("match", "exception", "control", "script"):
                allowed = name not in blocked
                marker = case["result"].get(name, {})
                if bool(gets[name]) is not allowed or marker.get("loaded") is not allowed:
                    raise RuntimeError(f"{label}/{name}: unexpected GET or load: {marker!r}, GETs={gets[name]}")
                if name == "script" and marker.get("executed") is not allowed:
                    raise RuntimeError(f"{label}: unexpected script execution")
            if (sum(event["method"] == "POST" and event["path"] == "/result" for event in events) != 1 or
                    any(event["status"] != 200 or event["bytes"] == 0 for event in events)):
                raise RuntimeError(f"{label}: unexpected HTTP response")
            item.update({"get_counts": dict(gets), "http": events, "page": case["result"],
                         "native_log": diagnostic_lines(profile)})
        except (OSError, RuntimeError, KeyError) as error:
            item["errors"].append(str(error))
        finally:
            try:
                (profile / "import-stop").touch()
                done = read_status_probe(browser, 2, "import-done.json")
                if "error" in done:
                    item["errors"].append(done["error"])
            except (OSError, RuntimeError) as error:
                item["errors"].append(str(error))
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                item["errors"].append("Browser did not exit normally")
            row["errors"].extend(item["errors"])


def check_large_media_switch(args, stand, profile_root, report):
    row = report["large_media_switch"] = {"scenarios": [], "errors": []}
    denied = "large-media.dromyuq.test"
    override = "allowed." + denied
    rules = f"no-large-media: {denied} on\nno-large-media: {override} off\n"
    cases = (
        ("boundary", denied, None, [True, False, True, False, 50 * 1024]),
        ("override", override, None, [True, True, True, True, 50 * 1024]),
        ("zero", denied, 0, [False, False, False, False, 50 * 1024]),
    )
    for label, host, pref, expected in cases:
        profile = create_profile(profile_root, "large-media-switch-" + label)
        stage(profile, args.xpi)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
            if pref is not None:
                output.write(f'user_pref("extensions.dromyuq.largeMediaThresholdKiB", {pref});\n')
        (profile / "dromyuq-dynamic-rules.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("large-media-switch-" + label)
        url = f"http://{host}:{stand.server_port}/large-media/page?run={run}"
        browser = Browser(args.browser, profile, url)
        item = {"scenario": label, "host": host, "threshold_kib": pref, "expected": expected}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No large media result for {label}")
            with stand.lock:
                item.update({"page": case["result"], "http": list(case["requests"])})
            if item["page"] != expected:
                raise RuntimeError(f"{label}: expected {expected!r}, got {item['page']!r}")
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_no_scripting(args, stand, profile_root, report):
    row = report["no_scripting"] = {"scenarios": [], "errors": []}
    denied = "script-disabled.test"
    allowed = "allow.script-disabled.test"
    frame_host = "scripting-frame.test"
    rules = (f"no-scripting: {denied} true\nno-scripting: {allowed} false\n"
             f"no-scripting: {frame_host} false\n* * 1p-script allow\n* * 3p-script allow\n")
    port = stand.server_port
    static_rules = (f"$inline-script,domain={denied}|{frame_host}\n"
                    f"@@||{allowed}^$inline-script\n")
    row["inlineScriptRules"] = static_rules
    scenarios = (("switch-block", denied, rules, "", {"top", "frame"}, True),
                 ("switch-off", allowed, rules, "", set(), False),
                 ("inline-both", denied, "", static_rules, {"top", "frame"}, False),
                 ("inline-exception", allowed, "", static_rules, {"frame"}, False))
    for label, host, dynamic, static, removed_inline, all_blocked in scenarios:
        profile = create_profile(profile_root, "no-scripting-" + label)
        stage(profile, args.xpi)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host},{frame_host}");\n')
        if dynamic:
            (profile / "dromyuq-dynamic-rules.txt").write_text(dynamic, encoding="utf-8")
        if static:
            (profile / "dromyuq-imported-filters.txt").write_text(static, encoding="utf-8")
        run = stand.new_run("no-scripting-" + label)
        documents = {"top": f"http://{host}:{port}/no-scripting/top?run={run}",
                     "frame": f"http://{frame_host}:{port}/no-scripting/frame?run={run}"}
        browser = Browser(args.browser, profile, documents["top"])
        item = {"host": host, "scenario": label, "documents": documents}
        row["scenarios"].append(item)
        try:
            assets_allowed = {(role, kind) for role in ("top", "frame")
                              for kind in ("same-script", "cross-script", "inline", "data")}
            expected = set() if all_blocked else assets_allowed - {(role, "inline") for role in removed_inline}
            deadline = time.monotonic() + args.timeout
            stable_since = None
            while time.monotonic() < deadline and browser.process.poll() is None:
                with stand.lock:
                    events = list(stand.runs[run]["requests"])
                docs = {event["path"] for event in events if event["path"] != "/no-scripting/asset"}
                parsed = [parse_qs(event["query"]) for event in events if event["path"] == "/no-scripting/asset"]
                assets = {(query["role"][0], query["kind"][0]) for query in parsed}
                item.update({"http": events, "assets": sorted(assets)})
                if assets - expected:
                    raise RuntimeError(f"{host}: no-scripting allowed unexpected requests {sorted(assets - expected)}")
                if docs == {"/no-scripting/top", "/no-scripting/frame"} and assets == expected:
                    if stable_since is None:
                        stable_since = time.monotonic()
                    elif time.monotonic() - stable_since >= 1:
                        break
                time.sleep(0.1)
            else:
                raise RuntimeError(f"{host}: no-scripting missing expected results {sorted(expected - assets)}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(browser.close_message)


def check_imported_csp(args, stand, profile_root, probe, report):
    row = report["imported_csp"] = {"scenarios": [], "errors": []}
    profile = create_profile(profile_root, "imported-csp")
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    origin = f"http://127.0.0.1:{stand.server_port}"
    rules = ("$csp=script-src 'none',domain=127.0.0.1\n"
             f"|{origin}/csp-product/*$csp=style-src 'none'\n"
             f"@@|{origin}/csp-product/frame?$csp=script-src 'none',subdocument\n"
             f"@@|{origin}/csp-product/control?$csp\n")
    imported_path = profile / "dromyuq-imported-filters.txt"
    imported_path.write_text(rules, encoding="utf-8")
    (profile / "import-probe").touch()

    def check(label, kind, expected_assets, expect_active):
        for name in ("status-probe.json", "import-done.json", "import-stop"):
            (profile / name).unlink(missing_ok=True)
        run = stand.new_run("csp-" + label)
        offset = len(diagnostic_lines(profile))
        browser = Browser(args.browser, profile, f"{origin}/csp-product/{kind}?run={run}")
        item = {"scenario": label, "expected": sorted(expected_assets)}
        row["scenarios"].append(item)
        try:
            dialog = read_status_probe(browser, args.timeout)
            count = dialog.get("import", {}).get("imported")
            if count != ("4 active rules" if expect_active else "None"):
                raise RuntimeError(f"{label}: unexpected CSP import status {dialog!r}")
            item["status"] = dialog["import"]
            deadline = time.monotonic() + args.timeout
            asset_path = "/csp-product/asset"
            expected_docs = {"/csp-product/top", "/csp-product/frame"} if kind == "top" else {"/csp-product/control"}
            stable_since = None
            while time.monotonic() < deadline and browser.process.poll() is None:
                with stand.lock:
                    events = list(stand.runs[run]["requests"])
                docs = {event["path"] for event in events if event["path"] != asset_path}
                queries = [parse_qs(event["query"]) for event in events if event["path"] == asset_path]
                assets = {(query["kind"][0], query["type"][0]) for query in queries}
                item.update({"http": events, "assets": sorted(assets)})
                if assets - expected_assets:
                    raise RuntimeError(f"{label}: CSP allowed unexpected requests {sorted(assets - expected_assets)}")
                if docs == expected_docs and assets == expected_assets:
                    if stable_since is None:
                        stable_since = time.monotonic()
                    elif time.monotonic() - stable_since >= 0.5:
                        return
                time.sleep(0.1)
            raise RuntimeError(f"{label}: missing CSP document or asset results: {item!r}")
        finally:
            try:
                (profile / "import-stop").touch()
                done = read_status_probe(browser, 2, "import-done.json")
                if "error" in done:
                    row["errors"].append(str(done["error"]))
            except (OSError, RuntimeError) as error:
                row["errors"].append(str(error))
            browser.close()
            item["native_log"] = diagnostic_lines(profile)[offset:]
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(browser.close_message)

    try:
        check("both-policies-and-exact-exception", "top", {("frame", "script")}, True)
        check("broad-exception-after-restart", "control", {("control", "script"), ("control", "style")}, True)
        imported_path.unlink()
        check("absent-import-retains-server-csp", "top",
              {(kind, asset) for kind in ("top", "frame") for asset in ("script", "style")}, False)
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))


def check_remove_attr_stay(args, stand, profile_root, report):
    rules = ("site.dromyuq.test##+js(ra, class|style, [data-stay], stay)\n"
             "site.dromyuq.test##+js(ra, class|style, [data-once], complete)\n"
             "site.dromyuq.test##+js(set-attr, .feedback, title, true)\n"
             "site.dromyuq.test##+js(ra, title, .feedback, stay)\n"
             "except.site.dromyuq.test#@#+js(remove-attr, class|style, [data-stay], stay)\n")
    row = report["remove_attr_stay"] = {"rules": rules, "scenarios": [], "errors": []}
    fixture = Path(__file__).with_name("status-probe")
    probe = args.evidence / "status-probe.xpi"
    with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
        for name in ("install.rdf", "bootstrap.js"):
            package.write(fixture / name, name)
    for host in ("site.dromyuq.test", "except.site.dromyuq.test", "other.test"):
        profile = create_profile(profile_root, "remove-attr-stay-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        if host == "site.dromyuq.test":
            stage(profile, probe, "dromyuq-status-probe")
            (profile / "import-probe").touch()
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("attr-stay-warm"), stand.new_run("attr-stay")
        browser = Browser(args.browser, profile, stand.url(warm))
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/remove-attr-stay/page?run={run}"
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No persistent remove-attr result for {host}")
            with stand.lock:
                item["page"] = case["result"]
            def attrs(cls, style): return {"class": cls, "style": style, "title": "kept"}
            active = host == "site.dromyuq.test"
            scoped = host != "other.test"
            empty = attrs(None, None)
            initial = {"stay": empty if active else attrs("initial", "color:red"),
                       "once": empty if scoped else attrs("initial", "color:red"),
                       "neighbor": attrs("neighbor", "color:red"), "feedbackTitle": None}
            final = {"stay": empty if active else attrs("again", "color:blue"),
                     "once": attrs("again", "color:blue"), "neighbor": attrs("neighbor", "color:red"),
                     "late": empty if active else attrs("later", "color:green"), "feedbackTitle": None}
            if item["page"] != {"initial": initial, "final": final, "idleChanges": 0}:
                raise RuntimeError(f"Unexpected persistent remove-attr for {host}: {item['page']!r}")
            if active:
                (profile / "import-1.remove").touch()
                (profile / "import-1.go").touch()
                state = read_status_probe(browser, args.timeout, "import-1.json")
                if state.get("imported") != "None":
                    raise RuntimeError(f"Could not remove the stay rule: {state!r}")
                with stand.lock:
                    case["cosmetic_command"] = {"index": 1}
                deadline = time.monotonic() + args.timeout
                while time.monotonic() < deadline and browser.process.poll() is None:
                    with stand.lock:
                        item["after_removal"] = case["cosmetic_observations"].get(1)
                    if item["after_removal"] is not None:
                        break
                    time.sleep(0.1)
                if item.get("after_removal") != attrs("after-removal", "color:green"):
                    raise RuntimeError(f"Stay update persisted after import removal: {item.get('after_removal')!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            if host == "site.dromyuq.test":
                (profile / "import-stop").touch()
                try:
                    state = read_status_probe(browser, 2, "import-done.json")
                    if state.get("error"):
                        row["errors"].append(state["error"])
                except (OSError, RuntimeError) as error:
                    row["errors"].append(str(error))
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")


def check_attribute_scriptlet(args, stand, profile_root, report):
    row = report["attribute_scriptlet"] = {"scenarios": [], "errors": []}
    target = "[data-dryq-target]"
    rules = (f"127.0.0.1##+js(set-attr, {target}, data-dryq-value, TrUe)\n"
             f"127.0.0.1##+js(set-attr, {target}, data-dryq-count, 0008)\n"
             f"127.0.0.1##+js(set-attr, {target}, data-dryq-empty)\n"
             f"127.0.0.1##+js(set-attr, {target}, data-dryq-unsupported, word)\n"
             f"127.0.0.1##+js(set-attr, {target}, onclick, 1)\n"
             "127.0.0.1##+js(set-attr, #nested div:not([data-mark]) > div, data-mark, true)\n"
             "127.0.0.1##+js(set-attr, #text-only:not(:empty), data-mark, true)\n"
             f"127.0.0.1##+js(ra, data-remove|title, {target}, complete)\n"
             f"127.0.0.1##+js(remove-attr, onmouseenter, {target}, complete)\n"
             "127.0.0.1##+js(remove-attr, aria-description, , idle)\n"
             "127.0.0.1##+js(rc, strip-a|strip-b, .fixture-target, complete stay)\n"
             "127.0.0.1##+js(remove-class, default-cut)\n"
             "127.0.0.1##+js(rc, foo, #class-parent:not(.bar) .child, complete)\n"
             "127.0.0.1##+js(rc, bar, #class-parent, complete)\n")
    for label, excepted in (("active", False), ("excepted", True)):
        profile = create_profile(profile_root, "attribute-scriptlet-" + label)
        stage(profile, args.xpi)
        profile_rules = rules
        if excepted:
            profile_rules += (f"127.0.0.1#@#+js(set-attr, {target}, data-dryq-count, 0008)\n"
                              f"127.0.0.1#@#+js(remove-attr, data-remove|title, {target}, complete)\n"
                              "127.0.0.1#@#+js(remove-class, strip-a|strip-b, .fixture-target, complete stay)\n")
        (profile / "dromyuq-imported-filters.txt").write_text(profile_rules, encoding="utf-8")
        run = stand.new_run("attribute-scriptlet-" + label)
        url = f"http://127.0.0.1:{stand.server_port}/scriptlet-attribute/page?run={run}"
        browser = Browser(args.browser, profile, url)
        item = {"scenario": label, "rules": profile_rules}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No attribute scriptlet result for {label}")
            with stand.lock:
                item["page"] = case["result"]
            target_expected = {"value": "TrUe", "count": None if excepted else "8", "empty": "", "unsupported": None}
            control = {"value": "control", "count": None, "empty": None, "unsupported": None}
            expected = {"initial": target_expected, "late": target_expected, "control": control, "handler": None,
                        "nested": ["true", "true"], "afterText": None,
                        "removed": [["yes", "visible"] if excepted else [None, None], ["yes", "visible"],
                                    ["yes", "visible"]], "mouseHandler": "return false",
                        "passive": [None, "passive", None],
                        "classResults": [
                            ["fixture-target", "strip-a", "strip-b", "keep"] if excepted else ["fixture-target", "keep"]
                        ] * 3 + [["strip-a", "strip-b", "keep"], ["keep"], ["child"]]}
            if item["page"] != expected:
                raise RuntimeError(f"{label}: expected {expected!r}, got {item['page']!r}")
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_static_stack_disjoint(args, stand, profile_root, probe, report):
    rules = ("sitevar.*##+js(aost, Promise, dryqRootConflictNeedle)\n"
             "staticvariant.test##+js(aost, Promise.all, dryqNestedConflictNeedle)\n")
    row = report["static_stack_disjoint"] = {"rules": rules, "scenarios": [], "errors": []}
    hosts = ("sitevar.org", "staticvariant.test", "other.test")
    for host in hosts:
        profile = create_profile(profile_root, "static-stack-disjoint-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{",".join(hosts)}");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "import-probe").touch()
        (profile / "import-1.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("static-disjoint-warm"), stand.new_run("static-disjoint")
        origin = f"http://127.0.0.1:{stand.server_port}"
        browser = Browser(args.browser, profile, f"{origin}/xhr-abort/warm?run={warm}")
        case = stand.runs[run]
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            if "error" in status:
                raise RuntimeError(status["error"])
            (profile / "import-1.go").touch()
            item["import"] = read_status_probe(browser, args.timeout, "import-1.json")
            if item["import"].get("imported") != "2 active rules" or item["import"].get("skipped") != "0":
                raise RuntimeError(f"Unexpected disjoint stack import: {item['import']!r}")
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/native-static-stack/conflict?run={run}"
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No disjoint stack result for {host}")
            with stand.lock:
                item["page"] = case["result"]
            expected = {"root": {"type": None if host == "sitevar.org" else "function",
                                 "error": "ReferenceError" if host == "sitevar.org" else None},
                        "nested": {"type": None if host == "staticvariant.test" else "function",
                                   "error": "ReferenceError" if host == "staticvariant.test" else None}}
            if item["page"] != expected:
                raise RuntimeError(f"Unexpected disjoint stack result for {host}: {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            (profile / "import-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")


def check_native_static_conflict(args, stand, profile_root, probe, report):
    root_rule = "127.0.0.1##+js(aost, Promise, dryqRootConflictNeedle)\n"
    nested_rule = "127.0.0.1##+js(aost, Promise.all, dryqNestedConflictNeedle)\n"
    row = report["native_static_conflict"] = {"scenarios": [], "errors": []}
    for label, rules in (("root-first", root_rule + nested_rule), ("nested-first", nested_rule + root_rule)):
        profile = create_profile(profile_root, "native-static-conflict-" + label)
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "import-probe").touch()
        (profile / "import-1.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("native-static-conflict-warm"), stand.new_run("native-static-conflict")
        origin = f"http://127.0.0.1:{stand.server_port}"
        browser = Browser(args.browser, profile, f"{origin}/xhr-abort/warm?run={warm}")
        case = stand.runs[run]
        item = {"scenario": label, "rules": rules}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            if "error" in status:
                raise RuntimeError(status["error"])
            (profile / "import-1.go").touch()
            item["import"] = read_status_probe(browser, args.timeout, "import-1.json")
            if item["import"].get("imported") != "1 active rule" or item["import"].get("skipped") != "1":
                raise RuntimeError(f"Unexpected conflicting stack import for {label}: {item['import']!r}")
            with stand.lock:
                stand.runs[warm]["next"] = f"{origin}/native-static-stack/conflict?run={run}"
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No native static conflict result for {label}")
            with stand.lock:
                item["page"] = case["result"]
            expected = {"root": {"type": None, "error": "ReferenceError"},
                        "nested": {"type": "function", "error": None}}
            if item["page"] != expected:
                raise RuntimeError(f"Unexpected stack conflict for {label}: {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            (profile / "import-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_native_static_stack(args, stand, profile_root, probe, report):
    rules = ("site.dromyuq.test##+js(aost, Math.floor, dryqStaticFloorNeedle)\n"
             "site.dromyuq.test##+js(aost, Math.floor, dryqStaticFloorWriteNeedle)\n"
             "site.dromyuq.test##+js(abort-on-stack-trace, Promise.all, dryqStaticPromiseNeedle)\n")
    exceptions = ("except.site.dromyuq.test#@#+js(abort-on-stack-trace, Math.floor, dryqStaticFloorNeedle)\n"
                  "except.site.dromyuq.test#@#+js(aost, Math.floor, dryqStaticFloorWriteNeedle)\n"
                  "except.site.dromyuq.test#@#+js(aost, Promise.all, dryqStaticPromiseNeedle)\n")
    row = report["native_static_stack"] = {"scenarios": [], "errors": []}
    for host in ("site.dromyuq.test", "except.site.dromyuq.test", "other.test"):
        profile = create_profile(profile_root, "native-static-stack-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "reload-probe").touch()
        stored = profile / "dromyuq-imported-filters.txt"
        stored.write_text(rules + exceptions, encoding="utf-8")
        warm, run = stand.new_run("native-static-warm"), stand.new_run("native-static")
        case = stand.runs[run]
        case["hold_arrived"], case["hold_release"] = threading.Event(), threading.Event()
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/xhr-abort/warm?run={warm}")
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/native-static-stack/page?run={run}"
            if not case["hold_arrived"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No native static checkpoint for {host}")
            stored.write_text("||unused-native-static-reload.example^\n", encoding="utf-8")
            (profile / "reload-1.go").touch()
            item["reload"] = read_status_probe(browser, args.timeout, "reload-1.json")
            if item["reload"].get("detail") != "Rules reloaded.":
                raise RuntimeError(f"Native static reload failed: {item['reload']!r}")
            case["hold_release"].set()
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No native static result for {host}")
            with stand.lock:
                item["page"] = case["result"]
            active = host == "site.dromyuq.test"
            ordinary = {"floor": 2, "floorIdentity": True, "allIdentity": True, "invalid": True}
            before = "ReferenceError" if active else None
            setter_checks = {"value": "after" if active else "before", "writable": True, "enumerable": False,
                             "configurable": False, "denied": "fixed", "proxyCalls": 0}
            expected = {"floorRead": before, "floorWrite": before, "promiseRead": before, "ordinary": ordinary,
                        "setterChecks": setter_checks,
                        "after": {"floor": None, "promise": None, "getterFloor": None, "getterAll": None,
                                  "ordinary": ordinary}}
            if item["page"] != expected:
                raise RuntimeError(f"Unexpected native static stack for {host}: {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            case["hold_release"].set()
            (profile / "reload-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")


def check_html_insert_stack_abort(args, stand, profile_root, probe, report):
    row = report["html_insert_stack_abort"] = {"scenarios": [], "errors": []}
    pattern = r"/[A-Z] .+chunks\/\d{4}\./"
    for excepted in (False, True):
        label = "exception" if excepted else "active"
        profile = create_profile(profile_root, "html-insert-stack-" + label)
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "reload-probe").touch()
        rules = f"127.0.0.1##+js(aost, HTMLElement.prototype.insertBefore, {pattern})\n"
        if excepted:
            rules += f"127.0.0.1#@#+js(abort-on-stack-trace.js, HTMLElement.prototype.insertBefore, {pattern})\n"
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("html-insert-stack-warm"), stand.new_run("html-insert-stack")
        case = stand.runs[run]
        case["hold_arrived"], case["hold_release"] = threading.Event(), threading.Event()
        origin = f"http://127.0.0.1:{stand.server_port}"
        browser = Browser(args.browser, profile, f"{origin}/xhr-abort/warm?run={warm}")
        item = {"scenario": label}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            if "error" in status:
                raise RuntimeError(status["error"])
            with stand.lock:
                stand.runs[warm]["next"] = f"{origin}/stack-insert/page?run={run}"
            if not case["hold_arrived"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"{label}: no native insertion reload checkpoint")
            (profile / "reload-1.go").touch()
            item["reload"] = read_status_probe(browser, args.timeout, "reload-1.json")
            if item["reload"].get("detail") != "Rules reloaded.":
                raise RuntimeError(f"{label}: invalid reload status")
            case["hold_release"].set()
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"{label}: no native insertion stack report")
            with stand.lock:
                item["page"] = case["result"]
            native_call = {"native": True, "inserted": True}
            trapped_call = native_call if excepted else {"name": "ReferenceError", "scrubbed": True}
            expected = {"before": {"own": not excepted, "svgNative": True}, "ordinary": native_call, "assigned": True,
                        "matching": trapped_call, "crossFrame": trapped_call,
                        "after": {"own": False, "native": True, "saved": None if excepted else True}}
            if item["page"] != expected:
                raise RuntimeError(f"{label}: expected {expected!r}, got {item['page']!r}")
        except (OSError, RuntimeError, KeyError, ValueError) as error:
            row["errors"].append(str(error))
        finally:
            case["hold_release"].set()
            (profile / "reload-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_decode_stack_abort(args, stand, profile_root, probe, report):
    row = report["decode_stack_abort"] = {"scenarios": [], "errors": []}
    pattern = r"/(?=^(?!.*\.js))/"
    for label in ("active", "exception", "overlap"):
        excepted = label == "exception"
        profile = create_profile(profile_root, "decode-stack-" + label)
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "import-probe").touch()
        rules = (f"127.0.0.1##+js(aost, decodeURI, {pattern})\n"
                 "other.test##+js(acs, decodeURI, separate-inline-scope)\n")
        if excepted:
            rules += f"127.0.0.1#@#+js(abort-on-stack-trace.js, decodeURI, {pattern})\n"
        if label == "overlap":
            rules += "127.0.0.1##+js(acs, decodeURI, combined-inline-needle)\n"
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("decode-stack-warm"), stand.new_run("decode-stack-" + label)
        origin = f"http://127.0.0.1:{stand.server_port}"
        browser = Browser(args.browser, profile, f"{origin}/xhr-abort/warm?run={warm}")
        item = {"scenario": label}
        row["scenarios"].append(item)
        try:
            item["status"] = read_status_probe(browser, args.timeout)
            imported = item["status"].get("import", {})
            count = "2 active rules" if label == "active" else "3 active rules"
            if imported.get("imported") != count or imported.get("skipped") != "0":
                raise RuntimeError(f"{label}: unexpected decodeURI rule import: {imported!r}")
            with stand.lock:
                stand.runs[warm]["next"] = f"{origin}/stack-decode/page.js?run={run}#inline"
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"{label}: no negative stack result")
            with stand.lock:
                item["page"] = case["result"]
            blocked = "A" if excepted else "ReferenceError"
            inline = "ReferenceError" if label == "overlap" else "A"
            expected = {"trapped": not excepted, "inline": blocked, "file": "A", "route": blocked,
                        "fromFileInline": inline, "afterErrorReplacement": inline}
            observed = {key: value for key, value in item["page"].items() if key != "stackExample"}
            if observed != expected:
                raise RuntimeError(f"{label}: expected {expected!r}, got {item['page']!r}")
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        finally:
            (profile / "import-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_admiral_stack_abort(args, stand, profile_root, probe, report):
    row = report["admiral_stack_abort"] = {"scenarios": [], "errors": []}
    rules = ("site.dromyuq.test##+js(aost, admiral, .js?)\n"
             "except.site.dromyuq.test#@#+js(abort-on-stack-trace.js, admiral, .js?)\n"
             "unrelated.dromyuq.test##+js(set, admiral, noopFunc)\n")
    for host, active in (("site.dromyuq.test", True), ("except.site.dromyuq.test", False), ("other.test", False)):
        profile = create_profile(profile_root, "admiral-stack-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "reload-probe").touch()
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("admiral-stack-warm"), stand.new_run("admiral-stack")
        case = stand.runs[run]
        case["hold_arrived"], case["hold_release"] = threading.Event(), threading.Event()
        port = stand.server_port
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{port}/xhr-abort/warm?run={warm}")
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            if "error" in status:
                raise RuntimeError(status["error"])
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{port}/stack-admiral/page?run={run}"
            if not case["hold_arrived"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"{host}: no stack abort reload checkpoint")
            (profile / "reload-1.go").touch()
            item["reload"] = read_status_probe(browser, args.timeout, "reload-1.json")
            if item["reload"].get("detail") != "Rules reloaded.":
                raise RuntimeError(f"{host}: unexpected reload status {item['reload']!r}")
            case["hold_release"].set()
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"{host}: no stack abort report")
            with stand.lock:
                result = item["page"] = case["result"]
            value = "ordinary" if active else "matching"
            errors = [{"name": "ReferenceError", "scrubbed": True}] * 2 if active else []
            before = {"initiallyUndefined": True, "value": value, "read": None if active else "ordinary",
                      "write": None if active else True, "errors": errors, "getter": "function" if active else "undefined"}
            after = {"value": value, "writable": True, "enumerable": True, "configurable": True,
                     "retained": value if active else None}
            if result != {"before": before, "after": after}:
                raise RuntimeError(f"{host}: unexpected stack abort result {result!r}")
        except (OSError, RuntimeError, KeyError, ValueError) as error:
            row["errors"].append(str(error))
        finally:
            case["hold_release"].set()
            (profile / "reload-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")


def check_stack_abort(args, stand, profile_root, report):
    row = report["stack_abort"] = {"scenarios": [], "errors": []}
    filter_text = ("127.0.0.1##+js(aost, Promise, dryqStackReadNeedle)\n"
                   "127.0.0.1##+js(abort-on-stack-trace, ResizeObserver, dryqStackWriteNeedle)\n")
    for label in ("active", "excepted", "tampered", "outside-scope"):
        profile = create_profile(profile_root, "stack-abort-" + label)
        with (profile / "user.js").open("a", encoding="utf-8") as preferences:
            preferences.write('\nuser_pref("network.dns.localDomains", "site.dromyuq.test");\n')
        stage(profile, args.xpi)
        rules = filter_text
        if label == "excepted":
            rules += "127.0.0.1#@#+js(abort-on-stack-trace, Promise, dryqStackReadNeedle)\n"
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        warm = stand.new_run("stack-abort-warm-" + label)
        run = stand.new_run("stack-abort-" + label)
        host = "site.dromyuq.test" if label == "outside-scope" else "127.0.0.1"
        origin = f"http://{host}:{stand.server_port}"
        case = stand.runs[run]
        case["overwrite"] = label == "tampered"
        browser = Browser(args.browser, profile, f"{origin}/scriptlet-stack/warm?run={warm}")
        item = {"scenario": label, "rules": rules}
        row["scenarios"].append(item)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            with stand.lock:
                stand.runs[warm]["next"] = f"{origin}/scriptlet-stack/page?run={run}"
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No stack abort result for {label}")
            with stand.lock:
                item["page"] = case["result"]
            read_outcome = "ReferenceError" if label == "active" else "passed"
            write_outcome = "ReferenceError" if label in ("active", "excepted") else "passed"
            expected = {"original": [True, True], "reading": {"outcome": read_outcome, "sanitized": True},
                        "writing": {"outcome": write_outcome, "sanitized": True}, "restored": True,
                        "control": True, "tamperCalls": 0}
            if item["page"] != expected:
                raise RuntimeError(f"{label}: expected {expected!r}, got {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            item["native_log"] = diagnostic_lines(profile)
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_aopr_chain(args, stand, profile_root, probe, report):
    rules = ("site.dromyuq.test##+js(aopr, dryqAd294.ready)\n"
             "site.dromyuq.test##+js(abort-on-property-read, dryqPlayer294.utils.Timer)\n"
             "site.dromyuq.test##+js(aopr, dryqCleanup294.leaf)\n"
             "site.dromyuq.test##+js(aopr, dryqAccessor294.branch.value)\n"
             "except.site.dromyuq.test#@#+js(abort-on-property-read, dryqAd294.ready)\n"
             "except.site.dromyuq.test#@#+js(aopr, dryqPlayer294.utils.Timer)\n"
             "except.site.dromyuq.test#@#+js(aopr, dryqCleanup294.leaf)\n"
             "site.dromyuq.test##+js(aopr, dryqAd294.__proto__.bad)\n")
    row = report["aopr_chain"] = {"rules": rules, "scenarios": [], "errors": []}
    for host in ("site.dromyuq.test", "except.site.dromyuq.test", "other.test"):
        profile = create_profile(profile_root, "aopr-chain-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "reload-probe").touch()
        stored = profile / "dromyuq-imported-filters.txt"
        stored.write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("aopr-chain-warm"), stand.new_run("aopr-chain")
        origin = f"http://{host}:{stand.server_port}"
        browser = Browser(args.browser, profile, f"{origin}/xhr-abort/warm?run={warm}")
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            with stand.lock:
                stand.runs[warm]["next"] = f"/aopr-chain/page?run={run}"
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No aopr chain result for {host}")
            with stand.lock:
                item["page"] = case["result"]
            active = host == "site.dromyuq.test"
            def value(text):
                return {"value": "ReferenceError" if active else text, "native": active}
            expected = {"two": value("updated"), "three": value("updated"), "sibling": "sibling", "other": "other",
                        "getterBefore": 0, "getterAfter": 1, "getterValue": "ordinary",
                        "replacedTwo": value("replacement"), "replacedThree": value("replacement"),
                        "replacedSibling": "new-sibling", "replacedOther": "new-other",
                        "oldRoot": {"value": "replacement", "native": False},
                        "oldMiddle": {"value": "replacement", "native": False},
                        "takenRoot": {"value": "takeover", "native": False},
                        "takenMiddle": {"value": "takeover", "native": False}, "liveBeforeReload": value("latest")}
            if item["page"] != expected:
                raise RuntimeError(f"Unexpected aopr chains for {host}: {item['page']!r}")
            if active:
                stored.write_text("||unused-aopr-reload.example^\n", encoding="utf-8")
                (profile / "reload-1.go").touch()
                item["reload"] = read_status_probe(browser, args.timeout, "reload-1.json")
                if item["reload"].get("detail") != "Rules reloaded.":
                    raise RuntimeError(f"aopr reload failed: {item['reload']!r}")
                with stand.lock:
                    case["cosmetic_command"] = {"index": 1}
                deadline = time.monotonic() + args.timeout
                while time.monotonic() < deadline and browser.process.poll() is None:
                    with stand.lock:
                        observation = case["cosmetic_observations"].get(1)
                    if observation is not None:
                        break
                    time.sleep(0.1)
                else:
                    raise RuntimeError("No aopr cleanup observation")
                item["after"] = observation
                expected_after = {"two": {"value": "takeover", "native": False},
                                  "three": {"value": "takeover", "native": False},
                                  "liveAfterReload": {"value": "latest", "native": False},
                                  "sibling": "taken-sibling", "other": "taken-other"}
                if observation != expected_after:
                    raise RuntimeError(f"Unexpected aopr cleanup: {observation!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            (profile / "reload-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")


def check_raf_scriptlet(args, stand, profile_root, probe, report):
    rules = ("site.dromyuq.test##+js(norafif, ()=>e())\n"
             "except.site.dromyuq.test#@#+js(norafif, ()=>e())\n")
    row = report["raf_scriptlet"] = {"rules": rules, "scenarios": [], "errors": []}
    for host in ("site.dromyuq.test", "except.site.dromyuq.test", "other.test"):
        profile = create_profile(profile_root, "raf-scriptlet-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host},other.test");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "reload-probe").touch()
        stored = profile / "dromyuq-imported-filters.txt"
        stored.write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("raf-warm"), stand.new_run("raf-page")
        browser = Browser(args.browser, profile, stand.url(warm))
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/raf-proof/page?run={run}"
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No RAF result for {host}")
            with stand.lock:
                item["page"] = case["result"]
            base = {"matched": 1, "passed": 1, "cancelled": 0, "typeError": True, "nativeIds": True}
            page = dict(base, matched=0 if host == "site.dromyuq.test" else 1)
            if item["page"] != {"page": page, "child": base}:
                raise RuntimeError(f"Unexpected RAF behavior for {host}: {item['page']!r}")
            if host == "site.dromyuq.test":
                stored.write_text("||unused-raf-reload.example^\n", encoding="utf-8")
                (profile / "reload-1.go").touch()
                item["reload"] = read_status_probe(browser, args.timeout, "reload-1.json")
                if item["reload"].get("detail") != "Rules reloaded.":
                    raise RuntimeError(f"RAF reload failed: {item['reload']!r}")
                with stand.lock:
                    case["cosmetic_command"] = {"index": 1}
                deadline = time.monotonic() + args.timeout
                while time.monotonic() < deadline and browser.process.poll() is None:
                    with stand.lock:
                        observation = case["cosmetic_observations"].get(1)
                    if observation is not None:
                        break
                    time.sleep(0.1)
                else:
                    raise RuntimeError("No RAF cleanup observation")
                item["after"] = observation
                if observation != {"matched": 1, "numericId": True, "replacementKept": True}:
                    raise RuntimeError(f"Unexpected RAF cleanup: {observation!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            (profile / "reload-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")


def check_set_cookie_reload(args, stand, profile_root, report):
    row = report["set_cookie_reload"] = {"scenarios": [], "errors": []}
    cases = (("alias", "site.dromyuq.test", "missing", "set-cookie-reload, dryq_set331, 1", False, 2, True),
             ("named", "site.dromyuq.test", "missing", "set-cookie, dryq_set331, 1,,reload,1", False, 2, True),
             ("equal", "site.dromyuq.test", "equal", "set-cookie-reload, dryq_set331, 1", False, 1, True),
             ("no-reload", "site.dromyuq.test", "missing", "set-cookie, dryq_set331, 1", False, 1, True),
             ("exception", "except.site.dromyuq.test", "missing", "set-cookie-reload, dryq_set331, 1", True, 1, False),
             ("out-of-scope", "other.test", "missing", "set-cookie-reload, dryq_set331, 1", False, 1, False),
             ("churn", "site.dromyuq.test", "churn", "set-cookie-reload, dryq_set331, 1", False, 2, True),
             ("httponly", "site.dromyuq.test", "httponly", "set-cookie-reload, dryq_set331, 1", False, 1, False))
    for label, host, form, args_text, excepted, count, visible in cases:
        profile = create_profile(profile_root, "set-cookie-" + label)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        rules = f"site.dromyuq.test##+js({args_text})\n"
        if excepted:
            rules += "except.site.dromyuq.test#@#+js(set-cookie, dryq_set331, 1,,reload,1)\n"
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("set-cookie-warm"), stand.new_run("set-cookie-" + label)
        browser = Browser(args.browser, profile, stand.url(warm))
        item = {"scenario": label, "host": host, "rules": rules}
        row["scenarios"].append(item)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            with stand.lock:
                page = f"http://{host}:{stand.server_port}/set-cookie-proof/page"
                stand.runs[warm]["next"] = f"{page}?run={run}&form={form}"
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No set-cookie result for {label}")
            with stand.lock:
                item["page"] = case["result"]
                item["http"] = list(case["requests"])
            hits = [e for e in item["http"] if e["method"] == "GET" and e["path"] == "/set-cookie-proof/page"]
            if len(hits) != count or ("dryq_set331" in item["page"]["visible"]) is not visible:
                raise RuntimeError(f"{label}: unexpected cookie/reloads: {item['page']!r}, GETs={len(hits)}")
            expected_server = {"desired": visible, "httpOnlyUnchanged": label == "httponly",
                               "targetPresent": visible or label == "httponly"}
            if item["page"]["server"] != expected_server:
                raise RuntimeError(f"{label}: unexpected cookie received by server: {item['page']['server']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_cookie_remover(args, stand, profile_root, report):
    rules = ("site.dromyuq.test##+js(remove-cookie, dryq_target)\n"
             "except.site.dromyuq.test#@#+js(cookie-remover, dryq_target)\n")
    row = report["cookie_remover"] = {"rules": rules, "scenarios": [], "errors": []}
    for host in ("site.dromyuq.test", "except.site.dromyuq.test", "other.test"):
        profile = create_profile(profile_root, "cookie-remover-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("cookie-proof-warm"), stand.new_run("cookie-proof")
        browser = Browser(args.browser, profile, stand.url(warm))
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/cookie-proof/seed?run={run}"
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No cookie proof result for {host}")
            with stand.lock:
                item["page"] = case["result"]
                item["http"] = list(case["requests"])
            active = host == "site.dromyuq.test"
            before = ["dryq_neighbor"] + ([] if active else ["dryq_target_initial"])
            after = sorted(before + ["dryq_target_late"])
            server = sorted((["dryq_neighbor", "dryq_target_secret"] if active else
                             ["dryq_neighbor", "dryq_target_initial", "dryq_target_late", "dryq_target_secret"]))
            expected = {"before": before, "afterWrite": after, "server": server,
                        "visible": ["dryq_neighbor"] if active else after}
            if item["page"] != expected:
                raise RuntimeError(f"Unexpected cookie behavior for {host}: {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            item["native_log"] = diagnostic_lines(profile)
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")


def check_navigator_gpc(args, stand, profile_root, probe, report):
    row = report["navigator_gpc"] = {"scenarios": [], "errors": []}
    rule_host = "site.dromyuq.test"
    instance = "navigator.globalPrivacyControl"
    prototype = "Navigator.prototype.globalPrivacyControl"
    scenarios = (
        ("native-enabled", True, rule_host, (), False),
        ("instance", True, rule_host, (instance,), False),
        ("prototype", True, rule_host, (prototype,), False),
        ("both", True, rule_host, (instance, prototype), False),
        ("exception", True, rule_host, (prototype,), True),
        ("out-of-scope", True, "other.dromyuq.test", (prototype,), False),
        ("native-disabled", False, rule_host, (), False),
    )
    for label, enabled, host, targets, excepted in scenarios:
        profile = create_profile(profile_root, "navigator-gpc-" + label)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n'
                         f'user_pref("privacy.GPCheader.enabled", {json.dumps(enabled)});\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "reload-probe").touch()
        (profile / "navigator-gpc-reload").touch()
        if targets:
            rule = "".join(f"{rule_host}##+js(set-constant, {target}, false)\n" for target in targets)
            if excepted:
                rule += "".join(f"{host}#@#+js(set.js, {target}, false)\n" for target in targets)
            (profile / "dromyuq-imported-filters.txt").write_text(rule, encoding="utf-8")
        warm, run = stand.new_run("navigator-gpc-warm"), stand.new_run("navigator-gpc-" + label)
        case = stand.runs[run]
        case["hold_arrived"], case["hold_release"] = threading.Event(), threading.Event()
        browser = Browser(args.browser, profile, stand.url(warm))
        item = {"scenario": label, "native_pref": enabled, "rule_targets": targets}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            if "error" in status:
                raise RuntimeError(status["error"])
            item["initial_status"] = status
            if targets:
                item["import"] = status.get("import", {})
                count = len(targets) * (2 if excepted else 1)
                wanted = (f"{count} active {'rule' if count == 1 else 'rules'}", "0")
                actual = (item["import"].get("imported"), item["import"].get("skipped"))
                if actual != wanted:
                    raise RuntimeError(f"{label}: import counters expected {wanted!r}, got {actual!r}")
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/navigator-gpc/page?run={run}"
            if not case["hold_arrived"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No navigator GPC reload checkpoint for {label}")
            (profile / "reload-1.go").touch()
            item["reload"] = read_status_probe(browser, args.timeout, "reload-1.json")
            if item["reload"].get("detail") != "Rules reloaded.":
                raise RuntimeError(f"{label}: reload did not restore native bindings: {item['reload']!r}")
            case["hold_release"].set()
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No navigator GPC report for {label}")
            with stand.lock:
                item["page"] = case["result"]
                item["requests"] = list(case["requests"])
            page = item["page"]
            first = page["firstInline"]
            if first.get("errors") or page.get("fetchError"):
                raise RuntimeError(f"{label}: fixture errors: {page!r}")
            effective = first.get("effective", {})
            if effective.get("type") != "boolean" or not isinstance(effective.get("value"), bool):
                raise RuntimeError(f"{label}: native GPC API was not a boolean: {first!r}")
            active = bool(targets and host == rule_host and not excepted)
            if effective["value"] != (enabled and not active):
                raise RuntimeError(f"{label}: unexpected page GPC value: {effective!r}")
            foreign = first.get("foreignReceiver", {})
            if (foreign.get("name") != "TypeError" or not foreign.get("pageOwned") or
                    (active and not foreign.get("scrubbed")) or first.get("foreignNavigator") is not enabled):
                raise RuntimeError(f"{label}: unexpected behavior for a foreign receiver: {first!r}")
            getter = first.get("prototypeGetter", {})
            if (getter.get("error") or getter.get("type") != "boolean" or
                    getter.get("value") != (enabled and not (active and prototype in targets)) or
                    first.get("ownGPC", {}).get("present") != (active and instance in targets)):
                raise RuntimeError(f"{label}: unexpected GPC descriptor or getter: {first!r}")
            expected_header = ["1"] if enabled else []
            for path in ("/navigator-gpc/page", "/navigator-gpc/echo"):
                events = [event for event in item["requests"] if event["method"] == "GET" and event["path"] == path]
                if len(events) != 1 or events[0].get("sec_gpc") != expected_header:
                    raise RuntimeError(f"{label}: {path} native Sec-GPC mismatch: {events!r}")
            if page.get("fetchEcho", {}).get("sec_gpc") != expected_header:
                raise RuntimeError(f"{label}: fetch header echo differs: {page.get('fetchEcho')!r}")
            if page.get("after") != {"value": enabled, "own": False, "retained": enabled}:
                raise RuntimeError(f"{label}: original native API did not return after reload: {page.get('after')!r}")
        except (OSError, RuntimeError, KeyError, TypeError) as error:
            row["errors"].append(str(error))
        finally:
            case["hold_release"].set()
            (profile / "reload-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_nowebrtc(args, stand, profile_root, probe, report):
    row = report["nowebrtc"] = {"scenarios": [], "errors": []}
    rules = ("site.dromyuq.test##+js(nowebrtc)\n"
             "except.site.dromyuq.test#@#+js(nowebrtc.js)\n"
             "site.dromyuq.test##+js(nowebrtc, extra)\n")
    for host in ("site.dromyuq.test", "except.site.dromyuq.test", "other.test"):
        profile = create_profile(profile_root, "nowebrtc-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "import-probe").touch()
        (profile / "import-1.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("nowebrtc-warm"), stand.new_run("nowebrtc")
        browser = Browser(args.browser, profile, stand.url(warm))
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            if "error" in status:
                raise RuntimeError(status["error"])
            (profile / "import-1.go").touch()
            item["import"] = read_status_probe(browser, args.timeout, "import-1.json")
            if item["import"].get("imported") != "2 active rules" or item["import"].get("skipped") != "1":
                raise RuntimeError(f"Unexpected nowebrtc import: {item['import']!r}")
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/nowebrtc/page?run={run}"
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No nowebrtc result for {host}")
            with stand.lock:
                item["page"] = case["result"]
            expected = {"rtc": "undefined", "webkit": "undefined", "timeout": "function",
                        "fetch": "function", "createElement": "function", "replacementKept": True}
            if item["page"] != expected:
                raise RuntimeError(f"Unexpected nowebrtc globals: {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            (profile / "import-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")


def check_current_script_ordered(args, stand, profile_root, report):
    row = report["current_script_ordered"] = {"scenarios": [], "errors": []}
    pattern = r"/Array\.isArray.+?\.unshift|\|pubads|blocker/"
    for excepted in (False, True):
        label = "exception" if excepted else "active"
        profile = create_profile(profile_root, "current-script-ordered-" + label)
        stage(profile, args.xpi)
        rules = f"127.0.0.1##+js(acs, decodeURI, {pattern})\n"
        if excepted:
            rules += f"127.0.0.1#@#+js(abort-current-script.js, decodeURI, {pattern})\n"
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("current-script-ordered-" + label)
        browser = Browser(args.browser, profile,
                          f"http://127.0.0.1:{stand.server_port}/scriptlet-current-ordered/page?run={run}")
        item = {"scenario": label}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"{label}: no current-script ordered pattern result")
            with stand.lock:
                item["page"] = case["result"]
            matched = "A" if excepted else "ReferenceError"
            expected = {"gap": matched, "noGap": "A", "lineBreak": "A", "reverse": "A",
                        "pubads": matched, "pubadsNear": "A", "other": matched}
            if item["page"] != expected:
                raise RuntimeError(f"{label}: expected {expected!r}, got {item['page']!r}")
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_current_script_abort(args, stand, profile_root, report):
    row = report["current_script_abort"] = {"scenarios": [], "errors": []}
    filter_text = ("127.0.0.1##+js(acs, __dryqAcs237, dryq-active237)\n"
                   "127.0.0.1##+js(acis, document.createElement, /dryq-active237/)\n")
    for label in ("active", "excepted", "overlapping-traps"):
        excepted = label == "excepted"
        profile = create_profile(profile_root, "current-script-abort-" + label)
        stage(profile, args.xpi)
        rules = filter_text
        if excepted:
            rules += "127.0.0.1#@#+js(abort-current-inline-script, __dryqAcs237, dryq-active237)\n"
        if label == "overlapping-traps":
            rules += "127.0.0.1##+js(aopr, ReferenceError)\n"
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("current-script-abort-" + label)
        url = f"http://127.0.0.1:{stand.server_port}/scriptlet-current-script/page?run={run}"
        browser = Browser(args.browser, profile, url)
        item = {"scenario": label, "rules": rules}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No current-script abort result for {label}")
            with stand.lock:
                item["page"] = case["result"]
            active = [7, "written"] if excepted else ["ReferenceError", "ReferenceError"]
            expected = {"active": [*active, "ReferenceError"],
                        "control": [8 if excepted else 7, "B"], "callback": [9, "I"], "fixtureErrors": []}
            if item["page"] != expected:
                raise RuntimeError(f"{label}: expected {expected!r}, got {item['page']!r}")
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")



def check_xhr_abort_traffic(args, stand, profile_root, report):
    row = report["xhr_abort_traffic"] = {"scenarios": [], "errors": []}
    for label, active in (("active", True), ("control", False)):
        profile = create_profile(profile_root, "xhr-abort-" + label)
        stage(profile, args.xpi)
        rules = "127.0.0.1##+js(no-xhr-if, url:/xhr-abort/matching method:/^GET$/)\n" if active else ""
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("xhr-abort-warm-" + label), stand.new_run("xhr-abort-" + label)
        origin = f"http://127.0.0.1:{stand.server_port}"
        browser = Browser(args.browser, profile, f"{origin}/xhr-abort/warm?run={warm}")
        item = {"scenario": label, "rules": rules}
        row["scenarios"].append(item)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            with stand.lock:
                stand.runs[warm]["next"] = f"/xhr-abort/page?run={run}&active={int(active)}"
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No XHR abort result for {label}")
            with stand.lock:
                page = item["page"] = case["result"]
                item["traffic"] = [event for event in case["requests"]
                                   if event["path"] in ("/xhr-abort/matching", "/xhr-abort/control")]
            traffic = Counter((event["method"], event["path"]) for event in item["traffic"])
            expected = Counter({("GET", "/xhr-abort/control"): 1})
            if not active:
                expected[("GET", "/xhr-abort/matching")] = 1
            if traffic != expected or page.get("error"):
                raise RuntimeError(f"{label}: unexpected traffic or page: {traffic!r}, {page!r}")
            if page.get("response") != {"status": 200, "text": "xhr abort control response"}:
                raise RuntimeError(f"{label}: control response failed: {page!r}")
            if active and (page.get("retry") not in ("returned", "InvalidStateError") or
                           "matching:load" in page.get("beforeRetry", []) or
                           page.get("events", []).count("control:load") != 1):
                raise RuntimeError(f"{label}: unexpected retry or stale events: {page!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            item["native_log"] = diagnostic_lines(profile)
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_xhr_scriptlet(args, stand, profile_root, report, *, warmed=False):
    row = report["xhr_scriptlet"] = {"scenarios": [], "errors": []}
    filter_text = "127.0.0.1##+js(no-xhr-if, url:/scriptlet-xhr/ad method:/^GET$/)\n"
    expected_events = [["readystatechange", state, True, False] for state in (1, 2, 3, 4)]
    expected_events.extend((["load", 4, True, False], ["loadend", 4, True, False]))
    for label, excepted in (("active", False), ("excepted", True)):
        profile = create_profile(profile_root, "xhr-scriptlet-" + label)
        stage(profile, args.xpi)
        rules = filter_text
        if excepted:
            rules += filter_text.replace("##+js(no-xhr-if", "#@#+js(prevent-xhr", 1)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("xhr-scriptlet-" + label)
        origin = f"http://127.0.0.1:{stand.server_port}"
        warm = stand.new_run("xhr-scriptlet-warm-" + label) if warmed else None
        initial = (f"{origin}/xhr-abort/warm?run={warm}" if warmed else
                   f"{origin}/scriptlet-xhr/page?run={run}")
        browser = Browser(args.browser, profile, initial)
        item = {"scenario": label, "rules": rules}
        row["scenarios"].append(item)
        try:
            if warmed:
                wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
                with stand.lock:
                    stand.runs[warm]["next"] = f"/scriptlet-xhr/page?run={run}"
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No XHR scriptlet result for {label}")
            with stand.lock:
                page = item["page"] = case["result"]
                traffic = item["traffic"] = [event for event in case["requests"]
                                              if event["path"] in ("/scriptlet-xhr/ad", "/scriptlet-xhr/control")]
            if page.get("error") or not page.get("syntaxError") or not page.get("nativeBrand"):
                raise RuntimeError(f"{label}: XHR lifecycle failed: {page!r}")
            for name in ("matching", "control", "differentMethod", "timeoutControl"):
                observation = page[name]
                is_prevented = name == "matching" and not excepted
                contents = "" if is_prevented else "xhr server response"
                path = "control" if name == "control" else "ad"
                url = f"/scriptlet-xhr/{path}?run={run}"
                expected = {"status": 200, "statusText": "OK", "readyState": 4, "contents": contents,
                            "response": contents, "responseURL": url if is_prevented else origin + url}
                if (observation["snapshot"] != expected or observation["initial"] != 1 or
                        observation["duplicateSendErrors"] != ["InvalidStateError", "InvalidStateError"] or
                        observation["invalidOpens"] != ["SyntaxError", "SyntaxError"]):
                    raise RuntimeError(f"{label} {name}: unexpected XHR response {observation!r}")
                if is_prevented and observation["events"] != expected_events:
                    raise RuntimeError(f"{label} {name}: unexpected emulated event sequence {observation['events']!r}")
                if not is_prevented and observation["events"][-2:] != [
                        ["load", 4, True, True], ["loadend", 4, True, True]]:
                    raise RuntimeError(f"{label} {name}: native completion events were lost")
            expected_reuse = None if excepted else {"abortedState": 1, "staleLoads": 0, "reused": "xhr server response"}
            if page["abortAndReopen"] != expected_reuse:
                raise RuntimeError(f"{label}: stale state after abort or reopen: {page['abortAndReopen']!r}")
            actual = Counter((event["method"], event["path"]) for event in traffic)
            expected_traffic = Counter({("GET", "/scriptlet-xhr/control"): 1 if excepted else 2,
                                        ("POST", "/scriptlet-xhr/ad"): 1,
                                        ("GET", "/scriptlet-xhr/ad"): 2 if excepted else 1})
            if actual != expected_traffic:
                raise RuntimeError(f"{label}: unexpected XHR server traffic {actual}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if warmed:
                item["native_log"] = diagnostic_lines(profile)
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")



def check_json_scriptlet(args, stand, profile_root, report):
    row = report["json_scriptlet"] = {"scenarios": [], "errors": []}
    filter_text = "127.0.0.1##+js(json-prune, ads.banner impression, meta.enabled meta.flags)\n"
    prototype_rule = "127.0.0.1##+js(json-prune, __proto__.dryqDoesNotPollute)\n"
    for label, excepted in (("active", False), ("excepted", True)):
        profile = create_profile(profile_root, "json-scriptlet-" + label)
        stage(profile, args.xpi)
        rules = filter_text + prototype_rule
        if excepted:
            rules += filter_text.replace("##", "#@#", 1)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("json-scriptlet-" + label)
        url = f"http://127.0.0.1:{stand.server_port}/scriptlet-json/page?run={run}"
        browser = Browser(args.browser, profile, url)
        item = {"scenario": label, "rules": rules}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No JSON scriptlet result for {label}")
            with stand.lock:
                item["page"] = case["result"]
            matching = {"ads": {"keep": "content"}, "meta": {"enabled": False, "flags": None}}
            if excepted:
                matching["ads"]["banner"] = "ad"
                matching["impression"] = 4
            expected = {"matching": matching,
                        "missingNeedle": {"impression": 4, "ads": {"banner": "ad", "keep": "content"},
                                          "meta": {"enabled": False}},
                        "proxyReads": 0, "nativeSyntaxError": True, "revived": 4, "primitive": 43,
                        "prototypeClean": True, "ownPrototypeField": True}
            if item["page"] != expected:
                raise RuntimeError(f"{label}: expected {expected!r}, got {item['page']!r}")
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_trusted_storage_timestamps(args, stand, profile_root, report, quoted_alias=False):
    rules = ("site.dromyuq.test##+js(trusted-set-local-storage-item, ts-now, $now$)\n"
             "site.dromyuq.test##+js(trusted-set-session-storage-item, ts-iso, $currentISODate$)\n"
             "site.dromyuq.test##+js(trusted-set-local-storage-item, ts-date, $currentDate$)\n"
             "site.dromyuq.test##+js(trusted-set-session-storage-item, ts-embedded, prefix$now$/$now$suffix)\n"
             "site.dromyuq.test##+js(trusted-set-local-storage-item, ts-literal, fixed-value)\n")
    exception = "except.site.dromyuq.test#@#+js(trusted-set-local-storage-item, ts-now, $now$)\n"
    section = "trusted_storage_timestamps"
    if quoted_alias:
        section = "quoted_storage_scriptlets"
        rules += ("site.dromyuq.test#%#//scriptlet('trusted-set-session-storage-item', 'ts-alias', '9999999999999')\n"
                  "site.dromyuq.test#%#//scriptlet('trusted-set-local-storage-item', 'ts-unquoted', invalid)\n"
                  "site.dromyuq.test#%#//scriptlet('trusted-set-local-storage-item', 'ts-malformed', 'bad'x)\n"
                  "site.dromyuq.test#%#//scriptlet('trusted-set-local-storage-item', 'ts-trailing', 'bad',)\n")
        exception = ("except.site.dromyuq.test#@%#//scriptlet('trusted-set-local-storage-item', 'ts-now', '$now$')\n"
                     "except.site.dromyuq.test#@#+js(trusted-set-session-storage-item, ts-alias, 9999999999999)\n")
    row = report[section] = {"scenarios": [], "errors": []}
    cases = (("trusted", "site.dromyuq.test", True, False),
             ("untrusted", "site.dromyuq.test", False, False),
             ("exception", "except.site.dromyuq.test", True, True),
             ("out-of-scope", "other.test", True, False))
    for label, host, trusted, excepted in cases:
        profile = create_profile(profile_root, section + "-" + label)
        encoded = (rules + (exception if excepted else "")).encode("utf-8")
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
            if trusted:
                output.write(f'user_pref("extensions.dromyuq.trustedListSHA256", "{hashlib.sha256(encoded).hexdigest()}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_bytes(encoded)
        warm, run = stand.new_run("storage-time-warm"), stand.new_run("storage-time")
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/xhr-abort/warm?run={warm}")
        item = {"scenario": label, "host": host, "trusted": trusted}
        row["scenarios"].append(item)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/trusted-storage-time/page?run={run}"
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No storage timestamp result for {label}")
            with stand.lock:
                item["page"] = case["result"]
            page = item["page"]
            values = page["values"]
            if label in ("untrusted", "out-of-scope"):
                if any(value is not None for value in values.values()):
                    raise RuntimeError(f"Unexpected storage writes for {label}: {values!r}")
                continue
            observed = page["observed"]
            near = lambda value: isinstance(value, (int, float)) and abs(observed - value) <= 30000
            embedded = re.fullmatch(r"prefix([0-9]+)/\1suffix", values["embedded"] or "")
            iso = values["iso"] or ""
            expected_alias = "9999999999999" if quoted_alias and not excepted else None
            if values["alias"] != expected_alias or any(values[key] is not None
                                                        for key in ("malformed", "unquoted", "trailing")):
                raise RuntimeError(f"Unexpected quoted storage values for {label}: {values!r}")
            if (values["literal"] != "fixed-value" or not embedded or not near(int(embedded.group(1))) or
                    not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z", iso) or
                    not near(page["isoParsed"]) or not near(page["dateParsed"]) or
                    (values["now"] is not None if excepted else
                     not (values["now"] and values["now"].isdigit() and near(int(values["now"]))))):
                raise RuntimeError(f"Unexpected storage timestamps for {label}: {page!r}")
        except (OSError, RuntimeError, KeyError, TypeError, ValueError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")



def check_filtered_json(args, stand, profile_root, probe, report):
    edit = 'trusted-json-edit, [?.kind=="ad"].visibility.status="hidden")'
    rules = ('site.dromyuq.test##+js(' + edit + '\n' +
             'site.dromyuq.test##+js(trusted-json-edit, [?.kind!="ad"].visibility.status="hidden")\n')
    exception = 'except.site.dromyuq.test#@#+js(' + edit + '\n'
    row = report["filtered_json"] = {"scenarios": [], "errors": []}
    cases = (("trusted", "site.dromyuq.test", True, False),
             ("untrusted", "site.dromyuq.test", False, False),
             ("exception", "except.site.dromyuq.test", True, True),
             ("out-of-scope", "other.test", True, False))
    for label, host, trusted, excepted in cases:
        profile = create_profile(profile_root, "filtered-json-" + label)
        encoded = (rules + (exception if excepted else "")).encode("utf-8")
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
            if trusted:
                output.write(f'user_pref("extensions.dromyuq.trustedListSHA256", "{hashlib.sha256(encoded).hexdigest()}");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "import-probe").touch()
        (profile / "dromyuq-imported-filters.txt").write_bytes(encoded)
        warm, run = stand.new_run("filtered-json-warm"), stand.new_run("filtered-json")
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/xhr-abort/warm?run={warm}")
        item = {"scenario": label, "host": host}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            item["status"] = status
            if "error" in status:
                raise RuntimeError(status["error"])
            expected_import = "2 active rules" if excepted else "1 active rule"
            expected_skipped = "1" if trusted else "2"
            if ((trusted and status.get("import", {}).get("imported") != expected_import) or
                    status.get("import", {}).get("skipped") != expected_skipped):
                raise RuntimeError(f"Unexpected filtered JSON import for {label}: {status!r}")
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/filtered-json/page?run={run}"
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No filtered JSON result for {label}")
            with stand.lock:
                item["page"] = case["result"]
            active = trusted and not excepted and host == "site.dromyuq.test"
            original = [{"kind": "ad", "visibility": {"status": "visible", "keep": 1}},
                        {"kind": "story", "visibility": {"status": "visible"}},
                        {"kind": "ad", "visibility": {}},
                        {"kind": ["ad"], "visibility": {"status": "visible"}},
                        {"kind": "AD", "visibility": {"status": "visible"}}, {"kind": "ad"}]
            expected_array = json.loads(json.dumps(original))
            if active:
                expected_array[0]["visibility"]["status"] = "hidden"
            self_value = {"kind": "ad", "visibility": {"status": "hidden" if active else "visible"}}
            unchanged = {"kind": "ad", "visibility": {"status": "visible"}}
            expected = {"array": expected_array, "self": self_value,
                        "map": {"entry": unchanged, "items": [unchanged]}, "revived": original, "manyChanged": 0}
            if item["page"] != expected:
                raise RuntimeError(f"Unexpected filtered JSON for {label}: {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            (profile / "import-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")

def check_json_prune_wildcard(args, stand, profile_root, probe, report):
    queries = ("messages.*.ads messages.*.renderedAdsHtml", "*.props.videoPlayerAds", "*, rot_url", "entries.*",
               "guard.prune, guard.* *")
    rules = "".join(f"site.dromyuq.test##+js(json-prune, {query})\n" for query in queries)
    exceptions = "".join(f"except.site.dromyuq.test#@#+js(json-prune, {query})\n" for query in queries)
    row = report["json_prune_wildcard"] = {"scenarios": [], "errors": []}
    for host, active in (("site.dromyuq.test", True), ("except.site.dromyuq.test", False), ("other.test", False)):
        profile = create_profile(profile_root, "json-prune-wildcard-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "import-probe").touch()
        (profile / "dromyuq-imported-filters.txt").write_text(rules + exceptions, encoding="utf-8")
        warm, run = stand.new_run("json-prune-wildcard-warm"), stand.new_run("json-prune-wildcard")
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/xhr-abort/warm?run={warm}")
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            item["status"] = status
            if ("error" in status or status.get("import", {}).get("imported") != "10 active rules" or
                    status.get("import", {}).get("skipped") != "0"):
                raise RuntimeError(f"Unexpected JSON wildcard import: {status!r}")
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/json-prune-wildcard/page?run={run}"
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No JSON wildcard result for {host}")
            with stand.lock:
                item["page"] = case["result"]
            def message(index):
                value = {"keep": index}
                if not active:
                    value.update({"ads": index, "renderedAdsHtml": "a" if index == 1 else "b"})
                return value
            props = lambda ad, keep: {"keep": keep} if active else {"videoPlayerAds": ad, "keep": keep}
            terminal = {"__proto__": {"keep": 1}, "constructor": {"keep": 2}, "prototype": {"keep": 3}}
            if not active:
                terminal.update({"rot_url": "ad", "safe": 1})
            expected = {"array": {"messages": [message(1), message(2)]},
                        "object": {"messages": {"first": message(1), "second": message(2)}},
                        "props": {"one": {"props": props(1, 2)}, "two": {"props": props(3, 4)}},
                        "terminal": terminal, "absent": {"safe": 1, "__proto__": {"keep": 1}},
                        "needle": {"*": True, "guard": {"*": True} if active else {"*": True, "prune": 1}},
                        "needleAbsent": {"guard": {"*": True, "prune": 1}},
                        "sparse": {"length": 3, "keys": [] if active else ["0", "1", "2"],
                                   "values": [None, None, None] if active else ["a", "b", "c"]},
                        "tooMany": {"length": 257, "keys": 257}, "prototypeClean": True}
            if item["page"] != expected:
                raise RuntimeError(f"Unexpected JSON wildcard result for {host}: {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            (profile / "import-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")

def check_json_response_reload(args, stand, profile_root, probe, report):
    row = report["json_response_reload"] = {"errors": []}
    host = "site.dromyuq.test"
    profile = create_profile(profile_root, "json-response-reload")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     f'user_pref("network.dns.localDomains", "{host}");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "reload-probe").touch()
    stored = profile / "dromyuq-imported-filters.txt"
    stored.write_text(host + "##+js(json-prune-fetch-response, ads.banner, meta.enabled, propsToMatch, /json-reload/edit-)\n",
                      encoding="utf-8")
    warm, run = stand.new_run("json-response-reload-warm"), stand.new_run("json-response-reload")
    case = stand.runs[run]
    case["hold_headers"], case["header_seen"], case["hold_release"] = threading.Event(), threading.Event(), threading.Event()
    port = stand.server_port
    browser = Browser(args.browser, profile, f"http://127.0.0.1:{port}/xhr-abort/warm?run={warm}")
    try:
        wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
        with stand.lock:
            stand.runs[warm]["next"] = f"http://{host}:{port}/json-reload/page?run={run}"
        if not case["hold_headers"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("No held JSON response headers")
        row["headers_flushed"] = True
        row["fetch_headers_seen_before_reload"] = case["header_seen"].wait(2)
        stored.write_text("||json-reload-control.invalid^\n", encoding="utf-8")
        (profile / "reload-1.go").touch()
        row["reload"] = read_status_probe(browser, args.timeout, "reload-1.json")
        if row["reload"].get("detail") != "Rules reloaded.":
            raise RuntimeError(f"JSON response reload failed: {row['reload']!r}")
        case["hold_release"].set()
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("No JSON response reload result")
        with stand.lock:
            row["page"], row["http"] = case["result"], list(case["requests"])
        original = '{"ads":{"banner":"ad","keep":"ok"},"meta":{"enabled":true}}'
        edited = '{"ads":{"keep":"ok"},"meta":{"enabled":true}}'.ljust(len(original))
        for key, name in (("before", "edit-before"), ("hold", "edit-hold"), ("after", "edit-after"),
                          ("control", "control")):
            url = f"http://{host}:{port}/json-reload/{name}?run={run}"
            expected = {"metadata": {"status": 200, "url": url, "type": "basic", "length": str(len(original)),
                                     "mime": "application/json; charset=utf-8"},
                        "raw": edited if key == "before" else original}
            if row["page"].get(key) != expected:
                raise RuntimeError(f"Unexpected JSON reload {key}: {row['page'].get(key)!r}")
            hits = [event for event in row["http"] if event["method"] == "GET" and event["path"] == "/json-reload/" + name]
            if len(hits) != 1:
                raise RuntimeError(f"Expected one origin GET for {name}, got {len(hits)}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        case["hold_release"].set()
        (profile / "reload-stop").touch()
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("JSON response reload browser did not quit gracefully")


def check_composed_json_response(args, stand, profile_root, probe, report, descendant=False):
    section = "descendant_json_response" if descendant else "composed_json_response"
    row = report[section] = {"scenarios": [], "errors": []}
    for reverse in (False, True):
        label = "filter-first" if reverse else "trusted-first"
        profile = create_profile(profile_root, section.replace("_", "-") + "-" + label)
        rules = []
        for api in ("fetch", "xhr"):
            query = '$..timeline.first.type="ad"' if api == "fetch" else '..timeline.first.type="ad"'
            if descendant:
                trusted = f"trusted-json-edit-{api}-response, {query}, propsToMatch, /composed-json-response/data"
            else:
                trusted = f'trusted-json-edit-{api}-response, .result.timeline.first.type="ad"'
            filtered = f'json-edit-{api}-response, .result.timeline.*[?.type=="ad"]'
            prune = f'json-prune-{api}-response, extra'
            ordered = (filtered, trusted, prune) if reverse else (trusted, filtered, prune)
            rules.extend(f"site.dromyuq.test##+js({rule})\n" for rule in ordered)
            if descendant:
                rules.append(f"site.dromyuq.test##+js(trusted-json-edit-{api}-response, ..marker=0)\n")
        encoded = "".join(rules).encode("utf-8")
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         'user_pref("network.dns.localDomains", "site.dromyuq.test");\n'
                         f'user_pref("extensions.dromyuq.trustedListSHA256", "{hashlib.sha256(encoded).hexdigest()}");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "reload-probe").touch()
        (profile / "dromyuq-imported-filters.txt").write_bytes(encoded)
        warm, run = stand.new_run("composed-json-response-warm"), stand.new_run("composed-json-response")
        case = stand.runs[run]
        case["descendant"] = descendant
        case["hold_arrived"], case["hold_release"] = threading.Event(), threading.Event()
        port = stand.server_port
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{port}/xhr-abort/warm?run={warm}")
        item = {"scenario": label}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            item["status"] = status
            if "error" in status:
                raise RuntimeError(status["error"])
            with stand.lock:
                stand.runs[warm]["next"] = (f"http://site.dromyuq.test:{port}/composed-json-response/page"
                                           f"?run={run}&descendant={int(descendant)}")
            if not case["hold_arrived"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No composed JSON revocation checkpoint for {label}")
            (profile / "revoke-trust-only.go").touch()
            item["revocation"] = read_status_probe(browser, args.timeout, "revoke-trust-only.json")
            if item["revocation"] != {"hadUserValue": True, "cleared": True}:
                raise RuntimeError(f"Composed JSON revocation failed: {item['revocation']!r}")
            case["hold_release"].set()
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No composed JSON response result for {label}")
            with stand.lock:
                item["page"], item["http"] = case["result"], list(case["requests"])
            if "error" in item["page"]:
                raise RuntimeError(item["page"]["error"])
            if descendant and item["page"].get("checks") != {"budgetFetch": True, "budgetXHR": True}:
                raise RuntimeError(f"Unexpected descendant budget fallback for {label}: {item['page'].get('checks')!r}")
            source = {"result": {"timeline": {"first": {"type": "story"}, "second": {"type": "ad"},
                                               "third": {"type": "story"}}}, "extra": 1}
            if descendant:
                source["backup"] = [{"timeline": {"first": {"type": "story"}}},
                                    {"timeline": {"first": {"other": 1}}}]
                source["overlap"] = {"marker": {"marker": 1}}
            original = json.dumps(source, separators=(",", ":"))
            for phase in (1, 2):
                timeline = {"third": {"type": "story"}}
                if phase == 2 or reverse:
                    timeline = {"first": {"type": "ad" if phase == 1 else "story"}, **timeline}
                transformed = {"result": {"timeline": timeline}}
                if descendant:
                    transformed["backup"] = [{"timeline": {"first": {"type": "ad" if phase == 1 else "story"}}},
                                             {"timeline": {"first": {"other": 1}}}]
                    transformed["overlap"] = {"marker": 0} if phase == 1 else source["overlap"]
                compact = json.dumps(transformed, separators=(",", ":"))
                raw = compact + " " * (len(original) - len(compact))
                for api in ("fetch", "xhr"):
                    url = f"http://site.dromyuq.test:{port}/composed-json-response/data?run={run}&api={api}&phase={phase}"
                    expected = {"raw": raw, "status": 200, "url": url, "length": str(len(original)),
                                "mime": "application/json; charset=utf-8"}
                    if api == "fetch":
                        expected.update({"clone": raw, "type": "basic"})
                    observed = item["page"]["before" if phase == 1 else "after"][api]
                    if observed != expected:
                        raise RuntimeError(f"Unexpected {label} phase={phase} {api}: {observed!r}")
                    hits = [event for event in item["http"] if event["method"] == "GET" and
                            event["path"] == "/composed-json-response/data" and
                            parse_qs(event["query"]).get("api") == [api] and
                            parse_qs(event["query"]).get("phase") == [str(phase)]]
                    if len(hits) != 1:
                        raise RuntimeError(f"Unexpected composed JSON GET count for {label} {phase} {api}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            case["hold_release"].set()
            (profile / "reload-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")

def check_composed_json_boundaries(args, stand, profile_root, probe, report):
    rules = ('site.dromyuq.test##+js(json-prune-fetch-response, rows.1, , propsToMatch, /composed-extra/normalize)\n'
             'site.dromyuq.test##+js(json-edit-fetch-response, .rows.*[?.type=="ad"], propsToMatch, /composed-extra)\n'
             'site.dromyuq.test##+js(json-prune-fetch-response, ad, rows.0, propsToMatch, /composed-extra/normalize)\n')
    row = report["composed_json_boundaries"] = {"errors": []}
    profile = create_profile(profile_root, "composed-json-boundaries")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", "site.dromyuq.test");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
    warm, run = stand.new_run("composed-json-boundaries-warm"), stand.new_run("composed-json-boundaries")
    port = stand.server_port
    browser = Browser(args.browser, profile, f"http://127.0.0.1:{port}/xhr-abort/warm?run={warm}")
    try:
        status = read_status_probe(browser, args.timeout)
        row["status"] = status
        if ("error" in status or status.get("import", {}).get("imported") != "3 active rules" or
                status.get("import", {}).get("skipped") != "0"):
            raise RuntimeError(f"Unexpected composed JSON boundary import: {status!r}")
        with stand.lock:
            stand.runs[warm]["next"] = f"http://site.dromyuq.test:{port}/composed-extra/page?run={run}"
        case = stand.runs[run]
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("No composed JSON boundary result")
        with stand.lock:
            row["page"], row["http"] = case["result"], list(case["requests"])
        examples = {
            "nested": ({"rows": [[{"type": "ad"}, {"type": "story"}], {"type": "ad"}]},
                       {"rows": [[{"type": "story"}]]}),
            "normalize": ({"rows": [{"type": "ad"}, {"type": "story"}, {"type": "keep"}], "ad": 1},
                          {"rows": [None, {"type": "keep"}]}),
        }
        for name, (source, result) in examples.items():
            original = json.dumps(source, separators=(",", ":"))
            compact = json.dumps(result, separators=(",", ":"))
            raw = compact + " " * (len(original) - len(compact))
            expected = {"raw": raw, "length": str(len(original)), "status": 200, "type": "basic",
                        "url": f"http://site.dromyuq.test:{port}/composed-extra/{name}?run={run}"}
            if row["page"].get(name) != expected:
                raise RuntimeError(f"Unexpected composed JSON boundary {name}: {row['page'].get(name)!r}")
            hits = [event for event in row["http"] if event["method"] == "GET" and
                    event["path"] == "/composed-extra/" + name]
            if len(hits) != 1:
                raise RuntimeError(f"Unexpected composed JSON boundary GET count for {name}: {len(hits)}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        (profile / "import-stop").touch()
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Composed JSON boundary browser did not quit gracefully")

def check_filtered_json_response(args, stand, profile_root, probe, report, response_text=False):
    selectors = ('.result.timeline.*[?.type*="\'+\'"]', '.result.timeline.*[?.prefix^="ad-"]',
                 '.result.timeline.*[?.suffix$="-ad"]', '.result.timeline.*[?.prefix^="1"]') if response_text else (
                 '.result.timeline.*[?.type=="ad"]',)
    suffix = ", propsToMatch, /filtered-json-response/eligible"
    tokens = ("json-edit-fetch-response", "json-edit-xhr-response")
    rules = "".join(f"site.dromyuq.test##+js({token}, {selector}{suffix})\n"
                    for token in tokens for selector in selectors)
    rules += "".join(f"except.site.dromyuq.test#@#+js({token}.js, {selector}{suffix})\n"
                     for token in tokens for selector in selectors)
    if response_text:
        needle = "/filtered-json-response/eligible-bad-coercion"
        pruning = "".join(f"site.dromyuq.test##+js(json-prune-{api}-response, extra, , propsToMatch, {needle})\n"
                          f"except.site.dromyuq.test#@#+js(json-prune-{api}-response, extra, , propsToMatch, {needle})\n"
                          for api in ("fetch", "xhr"))
        rules = (pruning + rules + 'site.dromyuq.test##+js(json-edit-fetch-response, .result.timeline.*[?.type*=1])\n'
                 'site.dromyuq.test##+js(json-edit, ..result.timeline.*[?.type*="ad"])\n')
    section = "json_response_text" if response_text else "filtered_json_response"
    row = report[section] = {"scenarios": [], "errors": []}
    for host, active in (("site.dromyuq.test", True), ("except.site.dromyuq.test", False), ("other.test", False)):
        profile = create_profile(profile_root, section.replace("_", "-") + "-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "import-probe").touch()
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("filtered-json-response-warm"), stand.new_run("filtered-json-response")
        case = stand.runs[run]
        case["response_text"] = response_text
        port = stand.server_port
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{port}/xhr-abort/warm?run={warm}")
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            item["status"] = status
            expected_imported = len(selectors) * 4 + (4 if response_text else 0)
            if ("error" in status or status.get("import", {}).get("imported") != f"{expected_imported} active rules" or
                    status.get("import", {}).get("skipped") != ("2" if response_text else "0")):
                raise RuntimeError(f"Unexpected filtered JSON response import: {status!r}")
            with stand.lock:
                stand.runs[warm]["next"] = (f"http://{host}:{port}/filtered-json-response/page"
                                           f"?run={run}&text={int(response_text)}")
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No filtered JSON response result for {host}")
            with stand.lock:
                item["page"], item["http"] = case["result"], list(case["requests"])
            if "error" in item["page"]:
                raise RuntimeError(item["page"]["error"])
            values = [{"type": "story", "id": 1}, {"type": "ad", "id": 2},
                      {"type": ["ad"], "id": 3}, {"type": "ad", "id": 4}, {"type": "AD", "id": 5}]
            removed_ids = {2, 4}
            if response_text:
                values = JSON_RESPONSE_TEXT_ROWS
                removed_ids = {2, 3, 4, 5, 7}
            names = ["eligible-array", "eligible-object", "nomatch"]
            if response_text:
                names.append("eligible-bad-coercion")
            for name in names:
                rows = JSON_RESPONSE_UNCOERCIBLE if name == "eligible-bad-coercion" else values
                timeline = ({f"item{index}": value for index, value in enumerate(rows)}
                            if name == "eligible-object" else rows)
                original = {"result": {"timeline": timeline, "keep": "yes"}, "extra": "stay"}
                source = json.dumps(original, separators=(",", ":"))
                raw = source
                if active and name in ("eligible-array", "eligible-object"):
                    remaining = ({key: value for key, value in timeline.items() if value["id"] not in removed_ids}
                                 if isinstance(timeline, dict) else [value for value in timeline
                                                                   if value["id"] not in removed_ids])
                    changed = {"result": {"timeline": remaining, "keep": "yes"}, "extra": "stay"}
                    compact = json.dumps(changed, separators=(",", ":"))
                    raw = compact + " " * (len(source) - len(compact))
                for api in ("fetch", "xhr"):
                    url = f"http://{host}:{port}/filtered-json-response/{name}?run={run}&api={api}"
                    expected = {"raw": raw, "status": 200, "url": url, "length": str(len(source)),
                                "mime": "application/json; charset=utf-8"}
                    if api == "fetch":
                        expected.update({"clone": raw, "type": "basic"})
                    if item["page"][name][api] != expected:
                        raise RuntimeError(f"Unexpected {host} {name} {api}: {item['page'][name][api]!r}")
                    hits = [event for event in item["http"] if event["method"] == "GET" and
                            event["path"] == "/filtered-json-response/" + name and
                            parse_qs(event["query"]).get("api") == [api]]
                    if len(hits) != 1:
                        raise RuntimeError(f"Unexpected GET count for {name} {api}: {len(hits)}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            (profile / "import-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")

def check_json_response_prune(args, stand, profile_root, probe, report):
    prefix = "site.dromyuq.test##+js("
    fetch_rule = "json-prune-fetch-response, ads.banner, meta.enabled, propsToMatch, /json-response/eligible"
    xhr_rule = "json-prune-xhr-response, ads.keep, meta.enabled, propsToMatch, /json-response/eligible"
    rules = (prefix + fetch_rule + ")\n" + prefix + xhr_rule + ")\n" +
             "except.site.dromyuq.test#@#+js(" + fetch_rule.replace("json-prune-fetch-response,", "json-prune-fetch-response.js,") + ")\n" +
             "except.site.dromyuq.test#@#+js(" + xhr_rule.replace("json-prune-xhr-response,", "json-prune-xhr-response.js,") + ")\n" +
             prefix + "json-prune-fetch-response, __proto__.polluted)\n" +
             prefix + "json-prune-xhr-response, ads.*)\n")
    for operation in ("rows.1, ", "ad, rows.1"):
        ordered = f"json-prune-fetch-response, {operation}, propsToMatch, /json-response/ordered"
        rules += prefix + ordered + ")\n"
        rules += "except.site.dromyuq.test#@#+js(" + ordered + ")\n"
    row = report["json_response_prune"] = {"scenarios": [], "errors": []}
    for host, active in (("site.dromyuq.test", True), ("except.site.dromyuq.test", False), ("other.test", False)):
        profile = create_profile(profile_root, "json-response-prune-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "import-probe").touch()
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("json-response-prune-warm"), stand.new_run("json-response-prune")
        port = stand.server_port
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{port}/xhr-abort/warm?run={warm}")
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            item["status"] = status
            if ("error" in status or status.get("import", {}).get("imported") != "8 active rules" or
                    status.get("import", {}).get("skipped") != "2"):
                raise RuntimeError(f"Unexpected JSON response import: {status!r}")
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{port}/json-response/page?run={run}"
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No JSON response result for {host}")
            with stand.lock:
                item["page"], item["http"] = case["result"], list(case["requests"])
            if "error" in item["page"]:
                raise RuntimeError(item["page"]["error"])
            names = ("eligible-normal", "eligible-no-needle", "nomatch", "eligible-nostore",
                     "eligible-oversize", "eligible-redirect", "ordered")
            for child in (False, True):
                values = item["page"]["child"] if child else item["page"]
                for name in (("eligible-normal",) if child else names):
                    for api in ("fetch", "xhr"):
                        original = {"ads": {"banner": "ad", "keep": "ok"}, "meta": {"enabled": True}}
                        if name == "eligible-no-needle":
                            original["meta"] = {}
                        if name == "eligible-oversize":
                            original["padding"] = "x" * (16 * 1024)
                        if name == "ordered":
                            original = {"rows": ["one", "gone", "keep"], "ad": 1}
                        raw = json.dumps(original, separators=(",", ":"))
                        parsed = json.loads(raw)
                        if active and not child and name == "eligible-normal":
                            del parsed["ads"]["banner" if api == "fetch" else "keep"]
                            compact = json.dumps(parsed, separators=(",", ":"))
                            raw = compact + " " * (len(raw) - len(compact))
                        if active and not child and name == "ordered" and api == "fetch":
                            parsed["rows"][1] = None
                            del parsed["ad"]
                            compact = json.dumps(parsed, separators=(",", ":"))
                            raw = compact + " " * (len(raw) - len(compact))
                        path = "eligible-target" if name == "eligible-redirect" else name
                        url = f"http://{host}:{port}/json-response/{path}?run={run}&api={api}"
                        if child:
                            url += "&child=1"
                        metadata = {"status": 200, "url": url, "length": str(len(raw)),
                                    "mime": "application/json; charset=utf-8"}
                        if api == "fetch":
                            metadata["type"] = "basic"
                        expected = {"metadata": metadata, "raw": raw, "parsed": parsed}
                        if api == "fetch":
                            expected["clone"] = raw
                        observed = values[name][api]
                        if observed != expected:
                            raise RuntimeError(f"Unexpected {host} child={child} {name} {api}: {observed!r}")
                        requested = [event for event in item["http"] if event["method"] == "GET" and
                                     event["path"] == "/json-response/" + name and
                                     parse_qs(event["query"]).get("api") == [api] and
                                     ("child" in parse_qs(event["query"])) == child]
                        if len(requested) != 1:
                            raise RuntimeError(f"Unexpected origin GET count for {name} {api}: {len(requested)}")
                        if name == "eligible-redirect":
                            targets = [event for event in item["http"] if event["method"] == "GET" and
                                       event["path"] == "/json-response/eligible-target" and
                                       parse_qs(event["query"]).get("api") == [api]]
                            if len(targets) != 1:
                                raise RuntimeError(f"Unexpected redirected GET count for {api}: {len(targets)}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            (profile / "import-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")

def check_prevent_innerhtml(args, stand, profile_root, probe, report):
    query = r"prevent-innerHTML, *, /-logo\.svg/i"
    rules = (f"site.dromyuq.test##+js({query})\n" +
             f"except.site.dromyuq.test#@#+js({query.replace('prevent-innerHTML,', 'prevent-innerHTML.js,')})\n" +
             "site.dromyuq.test##+js(prevent-innerHTML, .unsafe, marker)\n" +
             "site.dromyuq.test##+js(prevent-innerHTML, *, /unsafe.+/)\n")
    row = report["prevent_innerhtml"] = {"scenarios": [], "errors": []}
    for label, host, active in (("active", "site.dromyuq.test", True),
                                ("exception", "except.site.dromyuq.test", False),
                                ("foreign", "other.test", False)):
        profile = create_profile(profile_root, "prevent-innerhtml-" + label)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / ("reload-probe" if active else "import-probe")).touch()
        stored = profile / "dromyuq-imported-filters.txt"
        stored.write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("prevent-innerhtml-warm"), stand.new_run("prevent-innerhtml")
        case = stand.runs[run]
        if active:
            case["hold_arrived"], case["hold_release"] = threading.Event(), threading.Event()
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/xhr-abort/warm?run={warm}")
        item = {"scenario": label}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            item["status"] = status
            if "error" in status:
                raise RuntimeError(status["error"])
            if not active and (status.get("import", {}).get("imported") != "2 active rules" or
                               status.get("import", {}).get("skipped") != "2"):
                raise RuntimeError(f"Unexpected prevent-innerHTML import: {status!r}")
            with stand.lock:
                suffix = "&reload=1" if active else ""
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/prevent-innerhtml/page?run={run}{suffix}"
            if active:
                if not case["hold_arrived"].wait(args.timeout) or browser.process.poll() is not None:
                    raise RuntimeError("No prevent-innerHTML reload checkpoint")
                stored.write_text("||innerhtml-reload-control.invalid^\n", encoding="utf-8")
                (profile / "reload-1.go").touch()
                item["reload"] = read_status_probe(browser, args.timeout, "reload-1.json")
                if item["reload"].get("detail") != "Rules reloaded.":
                    raise RuntimeError(f"prevent-innerHTML reload failed: {item['reload']!r}")
                case["hold_release"].set()
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No prevent-innerHTML result for {label}")
            with stand.lock:
                item["page"] = case["result"]
            before = {"blocked": "seed" if active else "<b>brand-LOGO.svg</b>", "normal": "<b>ordinary</b>",
                      "object": "<b>brand-logo.svg</b>", "foreign": "<b>brand-logo.svg</b>",
                      "conversions": 1, "badSetter": True, "badGetter": True}
            expected = {"before": before}
            if active:
                expected["after"] = {"value": "<b>brand-logo.svg</b>", "badSetter": True}
            if item["page"] != expected:
                raise RuntimeError(f"Unexpected prevent-innerHTML result for {label}: {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            if active:
                case["hold_release"].set()
            (profile / ("reload-stop" if active else "import-stop")).touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")

def check_json_wildcard_alias(args, stand, profile_root, probe, report):
    row = report["json_wildcard_alias"] = {"errors": []}
    profile = create_profile(profile_root, "json-wildcard-alias")
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "json-wildcard-alias-probe").touch()
    run = stand.new_run("json-wildcard-alias")
    browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/xhr-abort/warm?run={run}")
    try:
        evidence = read_status_probe(browser, args.timeout, "json-wildcard-alias-result.json")
        row["evidence"] = evidence
        if evidence != {"result": {"firstHasA": False, "firstBX": 1, "secondHasB": False, "detachedB": 1}}:
            raise RuntimeError(f"Unexpected wildcard alias result: {evidence!r}")
    except (OSError, RuntimeError, KeyError, ValueError) as error:
        row["errors"].append(str(error))
    finally:
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Wildcard alias proof browser did not quit gracefully")


def check_json_descendant_delete(args, stand, profile_root, probe, report):
    row = report["json_descendant_delete"] = {"scenarios": [], "errors": []}
    queries = ("..playGateQueue", ".bannerConfig..advertise.*")
    rules = ("".join(f"site.dromyuq.test##+js(json-edit, {query})\n" for query in queries) +
             "".join(f"except.site.dromyuq.test#@#+js(json-edit.js, {query})\n" for query in queries) +
             "site.dromyuq.test##+js(json-edit, ..__proto__)\n"
             "site.dromyuq.test##+js(json-edit, ..playGateQueue=true)\n")
    original = {"playGateQueue": ["root"],
                "outside": {"advertise": ["outside"], "playGateQueue": "outside-queue"},
                "bannerConfig": {"advertise": {"a": 1, "b": 2},
                                 "nested": [{"advertise": [3, 4], "playGateQueue": "array-row"},
                                            {"advertise": 17, "load": True},
                                            {"advertise": {"x": {"advertise": [5]}}}]}}
    filtered = {"outside": {"advertise": ["outside"]},
                "bannerConfig": {"advertise": {}, "nested": [{"advertise": []}, {"advertise": 17, "load": True},
                                                              {"advertise": {}}]}}
    for label, host in (("active", "site.dromyuq.test"), ("exception", "except.site.dromyuq.test"),
                        ("out-of-scope", "other.dromyuq.test")):
        item = {"scenario": label}
        row["scenarios"].append(item)
        profile = create_profile(profile_root, "json-descendant-delete-" + label)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "reload-probe").touch()
        (profile / "json-descendant-filter-reload").touch()
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("json-descendant-delete-warm"), stand.new_run("json-descendant-delete")
        case = stand.runs[run]
        case["hold_arrived"], case["hold_release"] = threading.Event(), threading.Event()
        port = stand.server_port
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{port}/xhr-abort/warm?run={warm}")
        try:
            item["status"] = read_status_probe(browser, args.timeout)
            imported = item["status"].get("import", {})
            if imported.get("imported") != "4 active rules" or imported.get("skipped") != "2":
                raise RuntimeError(f"Unexpected JSON descendant delete import: {imported!r}")
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{port}/json-descendant-delete/page?run={run}"
            if not case["hold_arrived"].wait(args.timeout) or browser.process.poll() is not None:
                with stand.lock:
                    item["pageBeforeReload"] = case["result"]
                raise RuntimeError(f"No JSON descendant delete reload checkpoint for {label}: "
                                   f"{item['pageBeforeReload']!r}")
            (profile / "reload-1.go").touch()
            item["reload"] = read_status_probe(browser, args.timeout, "reload-1.json")
            if item["reload"].get("detail") != "Rules reloaded.":
                raise RuntimeError(f"Unexpected JSON descendant delete reload: {item['reload']!r}")
            case["hold_release"].set()
            if not case["ready"].wait(args.timeout):
                raise RuntimeError(f"No JSON descendant delete result for {label}")
            with stand.lock:
                item["page"] = case["result"]
            expected = {"active": filtered if label == "active" else original, "limit": 257, "childLimit": 257,
                        "reviver": original, "after": original, "stale": original}
            if item["page"] != expected:
                raise RuntimeError(f"Unexpected JSON descendant deletion for {label}: {item['page']!r}")
        except (OSError, RuntimeError, KeyError, ValueError) as error:
            row["errors"].append(str(error))
        finally:
            case["hold_release"].set()
            (profile / "reload-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_json_descendant_filter(args, stand, profile_root, probe, report):
    row = report["json_descendant_filter"] = {"scenarios": [], "errors": []}
    first = 'json-edit, ..props.children.*[?.key=="admiral-script"]'
    second = 'json-edit, ..nested.items.*[?.key=="again"]'
    scripts = ("json-prune, mix.props.children.0", first, second,
               "json-prune, props.children.*.nested.items.*.secret")
    rules = ("".join(f"site.dromyuq.test##+js({script})\n" for script in scripts) +
             "".join(f"except.site.dromyuq.test#@#+js({script})\n" for script in scripts) +
             'site.dromyuq.test##+js(json-edit, ..props.children.*[?.key=="admiral-script"].key=true)\n')
    removed = {"key": "admiral-script"}
    survivor = {"key": "survivor"}
    nested_keep = {"key": "nested-keep"}
    keeper = {"key": "keep", "nested": {"items": [{"key": "again"}, dict(survivor, secret=True)]}}
    original = {"props": {"children": [dict(removed, irrelevance="first"), keeper,
                [removed, nested_keep, [removed]], {"key": True}]},
                "other": {"props": {"children": {"remove": removed, "keep": {"key": "object-keep"}}}},
                "mix": {"props": {"children": [{"key": "hole"}, removed, {"key": "final"}]}}}
    filtered = {"props": {"children": [{"key": "keep", "nested": {"items": [survivor]}},
                [nested_keep, [removed]], {"key": True}]},
                "other": {"props": {"children": {"keep": {"key": "object-keep"}}}},
                "mix": {"props": {"children": [None, {"key": "final"}]}}}
    for label, host in (("active", "site.dromyuq.test"), ("exception", "except.site.dromyuq.test"),
                        ("out-of-scope", "other.dromyuq.test")):
        item = {"scenario": label}
        row["scenarios"].append(item)
        profile = create_profile(profile_root, "json-descendant-filter-" + label)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "reload-probe").touch()
        (profile / "json-descendant-filter-reload").touch()
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        port = stand.server_port
        warm, run = stand.new_run("json-descendant-filter-warm"), stand.new_run("json-descendant-filter")
        case = stand.runs[run]
        case["hold_arrived"], case["hold_release"] = threading.Event(), threading.Event()
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{port}/xhr-abort/warm?run={warm}")
        try:
            status = read_status_probe(browser, args.timeout)
            item["status"] = status
            imported = status.get("import", {})
            if imported.get("imported") != "8 active rules" or imported.get("skipped") != "1":
                raise RuntimeError(f"Unexpected JSON descendant filter import: {status!r}")
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{port}/json-descendant-filter/page?run={run}"
            if not case["hold_arrived"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No JSON descendant filter reload checkpoint for {label}")
            (profile / "reload-1.go").touch()
            item["reload"] = read_status_probe(browser, args.timeout, "reload-1.json")
            if item["reload"].get("detail") != "Rules reloaded.":
                raise RuntimeError(f"Unexpected JSON descendant filter reload: {item['reload']!r}")
            case["hold_release"].set()
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No JSON descendant filter result for {label}")
            with stand.lock:
                page = item["page"] = case["result"]
            active = label == "active"
            if (page.get("normal") != (filtered if active else original) or
                    page.get("revived") != original or page.get("speciesHits") != 0 or page.get("budget") != 270 or
                    not page.get("restoredArray") or page.get("reviverCalls", 0) < 10 or
                    page.get("methodReplaced") is not True or page.get("ownerReplaced") is not True or
                    page.get("ownerRestored") is not active or page.get("retainedAfterReload") != original):
                raise RuntimeError(f"Unexpected JSON descendant filter result for {label}: {page!r}")
        except (OSError, RuntimeError, KeyError, ValueError) as error:
            row["errors"].append(str(error))
        finally:
            case["hold_release"].set()
            (profile / "reload-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_json_descendants(args, stand, profile_root, probe, report):
    edit = "trusted-json-edit, ..flag=true)"
    rules = ("site.dromyuq.test##+js(" + edit + "\n"
             "site.dromyuq.test##+js(trusted-json-edit, ..__proto__=true)\n"
             "site.dromyuq.test##+js(trusted-json-edit, ..flag[0]=true)\n")
    exception = "except.site.dromyuq.test#@#+js(trusted-json-edit.js, ..flag=true)\n"
    row = report["json_descendants"] = {"scenarios": [], "errors": []}
    cases = (("trusted", "site.dromyuq.test", True, False),
             ("untrusted", "site.dromyuq.test", False, False),
             ("exception", "except.site.dromyuq.test", True, True),
             ("out-of-scope", "other.test", True, False))
    for label, host, trusted, excepted in cases:
        profile = create_profile(profile_root, "json-descendants-" + label)
        encoded = (rules + (exception if excepted else "")).encode("utf-8")
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
            if trusted:
                output.write(f'user_pref("extensions.dromyuq.trustedListSHA256", "{hashlib.sha256(encoded).hexdigest()}");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "import-probe").touch()
        (profile / "dromyuq-imported-filters.txt").write_bytes(encoded)
        warm, run = stand.new_run("json-descendants-warm"), stand.new_run("json-descendants")
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/xhr-abort/warm?run={warm}")
        item = {"scenario": label, "host": host}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            item["status"] = status
            if "error" in status:
                raise RuntimeError(status["error"])
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/json-descendants/page?run={run}"
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No JSON descendants result for {label}")
            with stand.lock:
                item["page"] = case["result"]
            active = trusted and not excepted and host == "site.dromyuq.test"
            expected = {"flag": active, "nested": {"flag": True if active else {"prior": 1},
                        "list": [{"flag": True if active else [1, 2]}, {"other": 1}]},
                        "__proto__": {"flag": False}}
            original = {"flag": False, "nested": {"flag": {"prior": 1}, "list": [{"flag": [1, 2]}, {"other": 1}]},
                        "__proto__": {"flag": False}}
            if (item["page"]["normal"] != expected or item["page"]["revived"] != original or
                    not item["page"]["prototypeClean"] or item["page"]["manyChanged"] != 0):
                raise RuntimeError(f"Unexpected JSON descendants for {label}: {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            (profile / "import-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_trusted_json_edit(args, stand, profile_root, probe, report):
    prefix = "site.dromyuq.test##+js(trusted-json-edit, "
    edit = '.config.flag=true)'
    rules = ("||json-edit-reload-control.invalid^\n" + prefix + edit + "\n" +
             prefix + '.config.number=17)\n' + prefix + '.config.text="new")\n' +
             "site.dromyuq.test##+js(json-prune, ads.banner)\n" +
             prefix + '.__proto__.polluted=true)\n' + prefix + '.config[0]=true)\n' +
             prefix + '.config.flag={})\n' + prefix + '.config.text="${now}")\n' +
             prefix + '.config.foo-bar=true)\n' + prefix + '.config.0=true)\n' + prefix + '.config.$flag=true)\n')
    exception = "except.site.dromyuq.test#@#+js(trusted-json-edit, " + edit + "\n"
    row = report["trusted_json_edit"] = {"scenarios": [], "errors": []}
    cases = (("trusted", "site.dromyuq.test", True, False),
             ("untrusted", "site.dromyuq.test", False, False),
             ("exception", "except.site.dromyuq.test", True, True),
             ("out-of-scope", "other.test", True, False))
    for label, host, trusted, excepted in cases:
        profile = create_profile(profile_root, "trusted-json-edit-" + label)
        encoded = (rules + (exception if excepted else "")).encode("utf-8")
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
            if trusted:
                output.write(f'user_pref("extensions.dromyuq.trustedListSHA256", "{hashlib.sha256(encoded).hexdigest()}");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "reload-probe").touch()
        (profile / "dromyuq-imported-filters.txt").write_bytes(encoded)
        warm, run = stand.new_run("json-edit-warm"), stand.new_run("json-edit")
        case = stand.runs[run]
        case["hold_arrived"], case["hold_release"] = threading.Event(), threading.Event()
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/xhr-abort/warm?run={warm}")
        item = {"scenario": label, "host": host}
        row["scenarios"].append(item)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/trusted-json-edit/page?run={run}"
            if not case["hold_arrived"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No JSON edit checkpoint for {label}")
            (profile / "revoke-trust-1.go").touch()
            (profile / "reload-1.go").touch()
            item["reload"] = read_status_probe(browser, args.timeout, "reload-1.json")
            if item["reload"].get("detail") != "Rules reloaded.":
                raise RuntimeError(f"Trust revocation failed: {item['reload']!r}")
            case["hold_release"].set()
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No JSON edit result for {label}")
            with stand.lock:
                item["page"] = case["result"]
            applies = trusted and label != "out-of-scope"
            original_config = {"flag": False, "number": 2, "text": "old", "foo-bar": False, "0": False, "$flag": False}
            before_config = dict(original_config, flag=applies and not excepted, number=17 if applies else 2,
                                 text="new" if applies else "old")
            initial_ads = {"keep": "ok"} if label != "out-of-scope" else {"banner": "ad", "keep": "ok"}
            before = {"value": {"config": before_config, "ads": initial_ads}, "missing": {"config": {}},
                      "revived": {"config": original_config,
                                  "ads": {"banner": "ad", "keep": "ok"}}, "visits": 1, "invalid": True}
            after = {"value": {"config": original_config, "ads": {"banner": "ad", "keep": "ok"}},
                     "missing": {"config": {}}, "revived": before["revived"], "visits": 1, "invalid": True}
            if item["page"] != {"before": before, "after": after, "retained": after}:
                raise RuntimeError(f"Unexpected JSON edit result for {label}: {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            case["hold_release"].set()
            (profile / "reload-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_trusted_set_attr(args, stand, profile_root, probe, report):
    prefix = "site.dromyuq.test##+js("
    trusted = ("trusted-set-attr, body, data-allok, y", "trusted-set-attr, script.slot, data-loaded, 'loaded'")
    rules = ("".join(prefix + rule + ")\n" for rule in trusted) +
             prefix + "set-attr, script.slot, data-normal, true)\n" +
             "".join(prefix + "trusted-set-attr, script.slot, " + attr + ")\n"
                     for attr in ("onerror, x", "src, x", "style, x", "data-copy, [title]")))
    exceptions = ("except.site.dromyuq.test#@#+js(trusted-set-attr.js, body, data-allok, y)\n"
                  "except.site.dromyuq.test#@#+js(trusted-set-attr.js, script.slot, data-loaded, 'loaded')\n")
    encoded = (rules + exceptions).encode("utf-8")
    row = report["trusted_set_attr"] = {"scenarios": [], "errors": []}
    cases = (("trusted", "site.dromyuq.test", "correct"), ("trusted-import", "site.dromyuq.test", "correct"),
             ("untrusted", "site.dromyuq.test", "absent"),
             ("wrong-pin", "site.dromyuq.test", "wrong"), ("exception", "except.site.dromyuq.test", "correct"),
             ("out-of-scope", "other.test", "correct"))
    for label, host, trust in cases:
        profile = create_profile(profile_root, "trusted-set-attr-" + label)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
            if trust != "absent":
                pin = hashlib.sha256(encoded).hexdigest() if trust == "correct" else "0" * 64
                output.write(f'user_pref("extensions.dromyuq.trustedListSHA256", "{pin}");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        revoke = label == "trusted"
        (profile / ("reload-probe" if revoke else "import-probe")).touch()
        (profile / "dromyuq-imported-filters.txt").write_bytes(encoded)
        warm, run = stand.new_run("trusted-set-attr-warm"), stand.new_run("trusted-set-attr")
        case = stand.runs[run]
        if revoke:
            case["hold_arrived"], case["hold_release"] = threading.Event(), threading.Event()
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/xhr-abort/warm?run={warm}")
        item = {"scenario": label, "host": host}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            item["status"] = status
            if "error" in status:
                raise RuntimeError(status["error"])
            if not revoke:
                expected_count, expected_skipped = (("5 active rules", "4") if trust == "correct" else
                                                     ("3 active rules", "6"))
                if (status.get("import", {}).get("imported") != expected_count or
                        status.get("import", {}).get("skipped") != expected_skipped):
                    raise RuntimeError(f"Unexpected trusted attribute import for {label}: {status!r}")
            with stand.lock:
                suffix = "&revoke=1" if revoke else ""
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/trusted-set-attr/page?run={run}{suffix}"
            if revoke:
                if not case["hold_arrived"].wait(args.timeout) or browser.process.poll() is not None:
                    raise RuntimeError("No trusted attribute revocation checkpoint")
                (profile / "revoke-trust-only.go").touch()
                item["revocation"] = read_status_probe(browser, args.timeout, "revoke-trust-only.json")
                if item["revocation"] != {"hadUserValue": True, "cleared": True}:
                    raise RuntimeError(f"Trusted attribute revocation failed: {item['revocation']!r}")
                case["hold_release"].set()
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No trusted attribute result for {label}")
            with stand.lock:
                item["page"] = case["result"]
            active = trust == "correct" and host == "site.dromyuq.test"
            ordinary = host != "other.test"
            attrs = {"trusted": "loaded" if active else None, "ordinary": "true" if ordinary else None,
                     "unsafe": False, "copy": None}
            expected = {"before": {"body": "y" if active else None, "initial": attrs, "late": attrs}}
            if revoke:
                expected["after"] = {"body": "y", "late": {**attrs, "trusted": "changed"},
                                     "newNode": {**attrs, "trusted": None}}
            if item["page"] != expected:
                raise RuntimeError(f"Unexpected trusted attribute result for {label}: {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            if revoke:
                case["hold_release"].set()
            (profile / ("reload-stop" if revoke else "import-stop")).touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")

def check_trusted_set_attr_adoption(args, stand, profile_root, report):
    row = report["trusted_set_attr_adoption"] = {"errors": []}
    profile = create_profile(profile_root, "trusted-set-attr-adoption")
    rules = b"127.0.0.1##+js(trusted-set-attr, script.slot, data-loaded, 'loaded')\n"
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write(f'\nuser_pref("extensions.dromyuq.trustedListSHA256", "{hashlib.sha256(rules).hexdigest()}");\n')
    stage(profile, args.xpi)
    (profile / "dromyuq-imported-filters.txt").write_bytes(rules)
    warm, run = stand.new_run("trusted-set-attr-adoption-warm"), stand.new_run("trusted-set-attr-adoption")
    browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/xhr-abort/warm?run={warm}")
    try:
        wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
        with stand.lock:
            stand.runs[warm]["next"] = f"http://127.0.0.1:{stand.server_port}/trusted-set-attr/adoption?run={run}"
        case = stand.runs[run]
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("No trusted attribute adoption result")
        with stand.lock:
            row["page"] = case["result"]
        page = row["page"]
        if page.get("supported"):
            expected = {"supported": True, "adopted": True, "first": "loaded", "second": None,
                        "ownerChanged": True}
            if page != expected:
                raise RuntimeError(f"Unexpected trusted attribute adoption: {page!r}")
        else:
            row["limitation"] = "Synchronous DOMAttrModified is unavailable in this browser"
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Trusted attribute adoption browser did not quit gracefully")

def check_trusted_selector_arguments(args, stand, profile_root, probe, report):
    prefix = "site.dromyuq.test##+js(trusted-replace-argument, "
    query = 'document.querySelector, 0, json:"main", condition, ads-original)'
    rules = ("||selector-reload-control.invalid^\n" + prefix + query + "\n" +
             prefix + 'document.getElementById, 0, json:"replacement", condition, /^[a-zA-Z]{6}$/)\n' +
             prefix + 'Document.prototype.getElementById, 0, json:"replacement", condition, /^[a-zA-Z]{8}$/)\n' +
             prefix + 'document.getElementsByClassName, 0, json:"rewritten", condition, legacy)\n' +
             prefix + 'document.querySelector, 0, json:"main", condition, chain-middle)\n' +
             prefix + 'document.querySelector, 0, json:"#chain-middle", condition, chain-origin)\n')
    exception = "except.site.dromyuq.test#@#+js(trusted-replace-argument.js, " + query + "\n"
    row = report["trusted_selector_arguments"] = {"scenarios": [], "errors": []}
    cases = (("trusted", "site.dromyuq.test", True, False),
             ("untrusted", "site.dromyuq.test", False, False),
             ("exception", "except.site.dromyuq.test", True, True),
             ("out-of-scope", "other.test", True, False))
    for label, host, trusted, excepted in cases:
        profile = create_profile(profile_root, "trusted-selectors-" + label)
        encoded = (rules + (exception if excepted else "")).encode("utf-8")
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
            if trusted:
                output.write(f'user_pref("extensions.dromyuq.trustedListSHA256", "{hashlib.sha256(encoded).hexdigest()}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_bytes(encoded)
        warm, run = stand.new_run("selectors-warm"), stand.new_run("selectors")
        revoke = label == "trusted"
        case = stand.runs[run]
        if revoke:
            stage(profile, probe, "dromyuq-status-probe")
            (profile / "reload-probe").touch()
            case["hold_arrived"], case["hold_release"] = threading.Event(), threading.Event()
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/xhr-abort/warm?run={warm}")
        item = {"scenario": label, "host": host, "trusted": trusted}
        row["scenarios"].append(item)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            with stand.lock:
                suffix = "&revoke=1" if revoke else ""
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/trusted-selectors/page?run={run}{suffix}"
            if revoke:
                if not case["hold_arrived"].wait(args.timeout) or browser.process.poll() is not None:
                    raise RuntimeError("Selector page did not reach the trust-revocation checkpoint")
                (profile / "revoke-trust-1.go").touch()
                (profile / "reload-1.go").touch()
                item["reload"] = read_status_probe(browser, args.timeout, "reload-1.json")
                if item["reload"].get("detail") != "Rules reloaded.":
                    raise RuntimeError(f"Selector trust revocation reload failed: {item['reload']!r}")
                case["hold_release"].set()
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No DOM selector result for {label}")
            with stand.lock:
                item["page"] = case["result"]
            enabled = trusted and label != "out-of-scope"
            expected = {
                "query": "new" if enabled and not excepted else "query-original",
                "chain": "new" if enabled else "chain-original",
                "id": "new" if enabled else "original",
                "prototype": "new" if enabled else "prototype",
                "classes": "new" if enabled else "class-original",
                "otherReceiver": "detached", "nonString": "query-original",
                "ordinary": "new", "syntaxError": True, "receiverError": True,
            }
            expected["own"] = [enabled, enabled, enabled]
            if revoke:
                expected.update(after="query-original", retained="query-original", ownedAfter=False)
            if item["page"] != expected:
                raise RuntimeError(f"Unexpected DOM selector arguments for {label}: {item['page']!r}")
        except (OSError, RuntimeError, KeyError, TypeError, ValueError) as error:
            row["errors"].append(str(error))
        finally:
            if revoke:
                case["hold_release"].set()
                (profile / "reload-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_storage_scriptlet(args, stand, profile_root, probe, report):
    row = report["storage_scriptlet"] = {"scenarios": [], "errors": []}
    rules = (
        "127.0.0.1##+js(set-local-storage-item, dryq-value, YeS)\n",
        "127.0.0.1##+js(set-session-storage-item, dryq-value, emptyArr)\n",
        "127.0.0.1##+js(set-local-storage-item, dryq-old, $remove$)\n",
        "127.0.0.1##+js(set-session-storage-item, dryq-unlisted, unsupported215)\n",
        "127.0.0.1##+js(trusted-set-local-storage-item, dryq-trusted, 'local arbitrary, value')\n",
        "127.0.0.1##+js(trusted-set-session-storage-item, dryq-trusted, 'session arbitrary, value')\n",
    )
    cases = (("active", "127.0.0.1"), ("excepted", "127.0.0.1"), ("other-origin", "storage-control215.test"),
             ("trusted", "127.0.0.1"), ("modified", "127.0.0.1"), ("trusted-zip", "127.0.0.1"),
             ("reloaded", "127.0.0.1"))
    for label, host in cases:
        excepted = label == "excepted"
        applies = label in ("active", "modified", "trusted-zip", "reloaded")
        trusted = label in ("trusted", "trusted-zip")
        transition = label in ("trusted", "reloaded")
        profile = create_profile(profile_root, "storage-scriptlet-" + label)
        if host != "127.0.0.1":
            with (profile / "user.js").open("a", encoding="utf-8") as output:
                output.write('\nuser_pref("network.proxy.type", 0);\n'
                             'user_pref("network.dns.disableIPv6", true);\n'
                             f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        profile_rules = "".join(rules[4:] if label == "trusted" else rules)
        if transition:
            stage(profile, probe, "dromyuq-status-probe")
            (profile / "reload-probe").touch()
        if excepted:
            profile_rules += "".join(rule.replace("##", "#@#", 1) for rule in rules[:3])
        encoded = profile_rules.encode("utf-8")
        if label == "trusted-zip":
            zipped = io.BytesIO()
            with zipfile.ZipFile(zipped, "w", compression=zipfile.ZIP_DEFLATED) as archive:
                archive.writestr("index.txt", encoded)
            encoded = zipped.getvalue()
        if trusted or label == "modified":
            digest = hashlib.sha256(encoded).hexdigest()
            with (profile / "user.js").open("a", encoding="utf-8") as output:
                output.write(f'\nuser_pref("extensions.dromyuq.trustedListSHA256", "{digest}");\n')
        if label == "modified":
            encoded += b"\n"
        stored = profile / "dromyuq-imported-filters.txt"
        stored.write_bytes(encoded)
        run = stand.new_run("storage-scriptlet-" + label)
        origin = f"http://{host}:{stand.server_port}/scriptlet-storage/seed"
        url = f"{origin}?run={run}" + ("&transition=1" if transition else "")
        browser = Browser(args.browser, profile, url)
        item = {"scenario": label, "host": host, "trusted": trusted, "rules": profile_rules}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No storage scriptlet result for {label}")
            with stand.lock:
                item["page"] = case["result"]
            expected = {"local": "YeS" if applies else "before",
                        "session": "[]" if applies else "session-before",
                        "removed": None if applies else "remove-me",
                        "neighbor": "keep", "unlisted": "unchanged",
                        "trustedLocal": "local arbitrary, value" if trusted else "original",
                        "trustedSession": "session arbitrary, value" if trusted else "session-original",
                        "imageLoaded": True}
            if item["page"] != expected:
                raise RuntimeError(f"{label}: expected {expected!r}, got {item['page']!r}")
            if transition:
                if label == "trusted":
                    (profile / "revoke-trust-1.go").touch()
                    expected.update(trustedLocal="original", trustedSession="session-original")
                    states = ("after_revoke",)
                else:
                    replacement = profile_rules.replace("dryq-value, YeS", "dryq-value, false", 1)
                    if replacement == profile_rules:
                        raise RuntimeError("Storage reload fixture did not change the saved rule")
                    replacement += "/scriptlet-storage/control.png$image\n"
                    stored.write_bytes(replacement.encode("utf-8"))
                    expected.update(local="false", imageLoaded=False)
                    states = ("after_reload", "after_invalid_reload")
                for index, name in enumerate(states, 1):
                    if name == "after_invalid_reload":
                        stored.write_bytes(b"127.0.0.1##+js(unsupported229, never-applies)\n")
                    (profile / f"reload-{index}.go").touch()
                    reload = read_status_probe(browser, args.timeout, f"reload-{index}.json")
                    if "error" in reload:
                        raise RuntimeError(reload["error"])
                    next_run = stand.new_run("storage-scriptlet-" + name)
                    with stand.lock:
                        keep_polling = "&transition=1" if index < len(states) else ""
                        case["next"] = f"{origin}?run={next_run}{keep_polling}"
                    case = stand.runs[next_run]
                    if not case["ready"].wait(args.timeout):
                        raise RuntimeError(f"No storage result for {name}")
                    with stand.lock:
                        item[name] = case["result"]
                        image_requested = any(event["path"] == "/scriptlet-storage/control.png"
                                              for event in case["requests"])
                    if image_requested is not expected["imageLoaded"]:
                        raise RuntimeError(f"{name}: unexpected request for the control image")
                    if item[name] != expected:
                        raise RuntimeError(f"{name}: expected {expected!r}, got {item[name]!r}")
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        finally:
            if transition:
                (profile / "reload-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_fetch_mode_and_finite_url(args, stand, profile_root, probe, report):
    prefix = "site.dromyuq.test##+js(no-fetch-if, "
    mode = "mode:no-cors)"
    regex = r"url:/regex.a|regex.b/)"
    rules = "||fetch-mode-reload-control.invalid^\n" + prefix + mode + "\n" + prefix + regex + "\n"
    exceptions = ("except.site.dromyuq.test#@#+js(prevent-fetch, " + mode + "\n" +
                  "except.site.dromyuq.test#@#+js(prevent-fetch, " + regex + "\n")
    row = report["fetch_mode_and_finite_url"] = {"scenarios": [], "errors": []}
    for host in ("site.dromyuq.test", "except.site.dromyuq.test", "other.test"):
        profile = create_profile(profile_root, "fetch-mode-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "reload-probe").touch()
        stored = profile / "dromyuq-imported-filters.txt"
        stored.write_text(rules + exceptions, encoding="utf-8")
        warm, run = stand.new_run("fetch-mode-warm"), stand.new_run("fetch-mode")
        case = stand.runs[run]
        case["hold_arrived"], case["hold_release"] = threading.Event(), threading.Event()
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/xhr-abort/warm?run={warm}")
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/fetch-mode-finite/page?run={run}"
            if not case["hold_arrived"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No fetch checkpoint for {host}")
            stored.write_text("||unused-fetch-mode-reload.example^\n", encoding="utf-8")
            (profile / "reload-1.go").touch()
            item["reload"] = read_status_probe(browser, args.timeout, "reload-1.json")
            if item["reload"].get("detail") != "Rules reloaded.":
                raise RuntimeError(f"Fetch reload failed: {item['reload']!r}")
            case["hold_release"].set()
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No fetch mode result for {host}")
            with stand.lock:
                item["page"], item["http"] = case["result"], list(case["requests"])
            synthetic = {"mode", "regexA", "regexB"} if host == "site.dromyuq.test" else set()
            paths = {"regexA":"regexXa", "regexB":"regexYb", "regexNear":"regexXYa", "regexCase":"REGEXXa"}
            for name in ("mode", "default", "cors", "regexA", "regexB", "regexNear", "regexCase",
                         "getter", "inherited", "request", "after", "retained"):
                expected = {"status": 200, "body": "" if name in synthetic else "real response", "error": None}
                if item["page"].get(name) != expected:
                    raise RuntimeError(f"{host} {name}: unexpected response {item['page'].get(name)!r}")
                path = "/fetch-mode-finite/" + paths.get(name, name)
                hits = sum(e["method"] == "GET" and e["path"] == path for e in item["http"])
                if hits != int(name not in synthetic):
                    raise RuntimeError(f"{host} {name}: unexpected origin GET count {hits}")
            if item["page"].get("invalid", {}).get("error") != "TypeError" or item["page"].get("reads") != 1:
                raise RuntimeError(f"{host}: native option behavior changed: {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            case["hold_release"].set()
            (profile / "reload-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")


def check_fetch_scriptlet(args, stand, profile_root, report):
    row = report["fetch_scriptlet"] = {"scenarios": [], "errors": []}
    rules = ("127.0.0.1##+js(no-fetch-if, 'url:/scriptlet-fetch/ad')\n"
             "127.0.0.1##+js(no-fetch-if, url:'/scriptlet-fetch/control')\n"
             "127.0.0.1##+js(no-fetch-if, method:/^HEAD$/i)\n"
             "127.0.0.1##+js(no-fetch-if, url:/scriptlet-fetch/compound method:POST)\n")
    for label, excepted in (("active", False), ("url-exception", True)):
        profile = create_profile(profile_root, "fetch-scriptlet-" + label)
        stage(profile, args.xpi)
        profile_rules = rules + ("127.0.0.1#@#+js(prevent-fetch, url:/scriptlet-fetch/ad)\n" if excepted else "")
        (profile / "dromyuq-imported-filters.txt").write_text(profile_rules, encoding="utf-8")
        run = stand.new_run("fetch-scriptlet-" + label)
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/scriptlet-fetch/page?run={run}")
        item = {"scenario": label, "rules": profile_rules}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No fetch scriptlet result for {label}")
            with stand.lock:
                page = case["result"]
                events = list(case["requests"])
            item.update({"page": page, "http": events})
            if "error" in page:
                raise RuntimeError(f"{label}: page error: {page['error']}")
            for name in ("ad", "head", "control", "request", "complex", "complexControl",
                         "compoundImplicit", "compoundExplicit"):
                result = page[name]
                if not result["promise"] or not result["response"] or result["status"] != 200 or result["statusText"] != "OK":
                    raise RuntimeError(f"{label}: invalid {name} response: {result!r}")
            synthetic = ("head", "compoundImplicit") if excepted else ("ad", "head", "compoundImplicit")
            synthetic_paths = {"head": "head", "compoundImplicit": "compound-implicit"}
            for name in synthetic:
                result = page[name]
                expected_url = page["raw"] if name == "ad" else f"/scriptlet-fetch/{synthetic_paths[name]}?run={run}"
                if result["body"] != "" or result["length"] != "0" or result["url"] != expected_url:
                    raise RuntimeError(f"{label}: invalid synthetic {name}: {result!r}")
            for name in (("ad",) if excepted else ()) + ("control", "request", "complex", "complexControl",
                                                        "compoundExplicit"):
                if page[name]["body"] != "real response":
                    raise RuntimeError(f"{label}: {name} did not receive the real response: {page[name]!r}")
            if page["reads"] != 1 or page["controlReads"] != 1:
                raise RuntimeError(f"{label}: wrapper caused extra getter reads: {page!r}")
            hits = [(event["method"], event["path"]) for event in events]
            for name in ("control", "ad-request", "ad-options", "options-control", "compound-explicit"):
                if hits.count(("GET", "/scriptlet-fetch/" + name)) != 1:
                    raise RuntimeError(f"{label}: incorrect HTTP hits: {hits!r}")
            if (hits.count(("GET", "/scriptlet-fetch/ad")) != int(excepted) or
                ("HEAD", "/scriptlet-fetch/head") in hits or ("GET", "/scriptlet-fetch/compound-implicit") in hits):
                raise RuntimeError(f"{label}: unexpected blocked HTTP hits: {hits!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(browser.close_message)


def check_text_removal_targets(args, stand, profile_root, report):
    row = report["text_removal_targets"] = {"scenarios": [], "errors": []}
    rules = ("127.0.0.1##+js(rmnt, #text, /remove354/i)\n"
             "127.0.0.1##+js(remove-node-text, noscript, FALLBACK354)\n")
    for label in ("active", "exception"):
        profile = create_profile(profile_root, "text-targets-" + label)
        stage(profile, args.xpi)
        source = rules
        if label == "exception":
            source += rules.replace("##", "#@#").replace("rmnt, #text", "remove-node-text, #text")
        (profile / "dromyuq-imported-filters.txt").write_text(source, encoding="utf-8")
        warm, run = stand.new_run("text-targets-warm"), stand.new_run("text-targets")
        origin = f"http://127.0.0.1:{stand.server_port}"
        browser = Browser(args.browser, profile, f"{origin}/xhr-abort/warm?run={warm}")
        item = {"scenario": label}
        row["scenarios"].append(item)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            with stand.lock:
                stand.runs[warm]["next"] = f"{origin}/text-targets/page?run={run}"
            if not stand.runs[run]["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No text target result for {label}")
            with stand.lock:
                item["page"] = stand.runs[run]["result"]
            text = "" if label == "active" else "REMOVE354"
            fallback = "" if label == "active" else "FALLBACK354"
            expected = {"remove": text, "keep": "KEEP354", "changed": text, "fallback": fallback,
                        "other": "KEEP354", "inline": "REMOVE354", "afterLoad": "REMOVE354"}
            if item["page"] != expected:
                raise RuntimeError(f"Unexpected text targets for {label}: {item['page']!r}")
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_rmnt_scriptlet(args, stand, profile_root, report):
    row = report["rmnt_scriptlet"] = {"scenarios": [], "errors": []}
    script_rule = "127.0.0.1##+js(rmnt, script, REMOVE203)\n"
    style_rule = "127.0.0.1##+js(remove-node-text, style, REMOVE203)\n"
    regex_rule = "127.0.0.1##+js(rmnt, script, /remove203|SECOND203/i)\n"
    named_script = "127.0.0.1##+js(rmnt, script, POS302, includes, OVERRIDE302, excludes, SAFE302)\n"
    named_style = "127.0.0.1##+js(rmnt, style, POS302, includes, OVERRIDE302, excludes, SAFE302)\n"
    cases = (
        ("active", script_rule + style_rule, False, False),
        ("script-exception-alias", script_rule + style_rule +
         "127.0.0.1#@#+js(remove-node-text, script, REMOVE203)\n", True, False),
        ("style-exception-canonical", script_rule + style_rule +
         "127.0.0.1#@#+js(rmnt, style, REMOVE203)\n", False, True),
        ("finite-regex", regex_rule + style_rule, False, False),
        ("finite-regex-exception", regex_rule + style_rule +
         "127.0.0.1#@#+js(remove-node-text, script, /remove203|SECOND203/i)\n", True, False),
        ("named", script_rule + style_rule + named_script + named_style, False, False),
        ("named-exception", script_rule + style_rule + named_script + named_style +
         named_script.replace("##+js(rmnt", "#@#+js(remove-node-text", 1) +
         named_style.replace("##+js(rmnt", "#@#+js(remove-node-text", 1), False, False),
        ("sentinel", script_rule + style_rule +
         "127.0.0.1##+js(rmnt, style, /^/gms, excludes, SAFE302)\n", False, False),
    )
    for label, rules, script_excepted, style_excepted in cases:
        profile = create_profile(profile_root, "rmnt203-" + label)
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("rmnt203-" + label)
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/rmnt203/page?run={run}")
        item = {"scenario": label, "pid": browser.process.pid, "rules": rules}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No rmnt page result for {label}")
            with stand.lock:
                item.update({"page": case["result"], "http": list(case["requests"])})
            page = case["result"]
            if page["parser"] != ("REMOVE203" if script_excepted else None):
                raise RuntimeError(f"{label}: unexpected parser script execution: {page!r}")
            for key in ("dynamic", "explicit", "delayed"):
                if page[key] != "REMOVE203":
                    raise RuntimeError(f"{label}: {key} script did not execute: {page!r}")
            if page["delayedState"] != "loading":
                raise RuntimeError(f"{label}: delayed insertion was not during loading: {page!r}")
            if not page["control"]:
                raise RuntimeError(f"{label}: unrelated control did not execute")
            if ("REMOVE203" in page["inertText"]) != script_excepted:
                raise RuntimeError(f"{label}: unexpected inert script text: {page!r}")
            if ("REMOVE203" in page["styleText"]) != style_excepted:
                raise RuntimeError(f"{label}: unexpected style text: {page!r}")
            named = label == "named"
            if (page["override302"] != ("" if named else "OVERRIDE302") or
                    page["style302"] != ("" if named or label == "sentinel" else "/* OVERRIDE302 */") or
                    page["protected302"] != "/* SAFE302 */" or
                    page["positional302"] != "POS302" or page["excluded302"] != "OVERRIDE302 SAFE302"):
                raise RuntimeError(f"{label}: unexpected named rmnt behavior: {page!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(browser.close_message)


    profile = create_profile(profile_root, "rmnt203-sentinel-script")
    stage(profile, args.xpi)
    rules = "127.0.0.1##+js(rmnt, script, /^/gms, excludes, KEEP302)\n"
    (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
    run = stand.new_run("rmnt203-sentinel-script")
    browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/rmnt203/sentinel?run={run}")
    item = {"scenario": "sentinel-script", "rules": rules}
    row["scenarios"].append(item)
    try:
        case = stand.runs[run]
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("No sentinel script result")
        with stand.lock:
            item["page"] = case["result"]
        if item["page"] != {"clear": "", "keep": "KEEP302"}:
            raise RuntimeError(f"Unexpected sentinel script result: {item['page']!r}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        browser.close()
        item["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("sentinel script browser did not quit gracefully")


def check_native_script_noop(args, stand, profile_root, report):
    rules = ("site.dromyuq.test##+js(set, HTMLScriptElement.prototype.onload, noopFunc)\n"
             "site.dromyuq.test##+js(set, HTMLScriptElement.prototype.onerror, noopFunc)\n"
             "except.site.dromyuq.test#@#+js(set-constant, HTMLScriptElement.prototype.onload, noopFunc)\n"
             "except.site.dromyuq.test#@#+js(set-constant, HTMLScriptElement.prototype.onerror, noopFunc)\n")
    row = report["native_script_noop"] = {"scenarios": [], "errors": []}
    for host, active in (("site.dromyuq.test", True), ("except.site.dromyuq.test", False), ("other.test", False)):
        profile = create_profile(profile_root, "native-script-noop-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("native-script-noop-warm"), stand.new_run("native-script-noop")
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/xhr-abort/warm?run={warm}")
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/native-script-noop/page?run={run}"
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No native script noop result for {host}")
            with stand.lock:
                item["page"] = case["result"]
            expected_handler = {"callable": active, "returnsUndefined": active, "assigned": not active,
                                "listener": True, "inlineCalled": True, "divCalled": True, "baseCalled": True}
            expected = {"load": expected_handler, "error": expected_handler, "clean": True}
            if item["page"] != expected:
                raise RuntimeError(f"Unexpected native script noop result for {host}: {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")

def check_native_script_noop_reload(args, stand, profile_root, probe, report):
    row = report["native_script_noop_reload"] = {"errors": []}
    profile = create_profile(profile_root, "native-script-noop-reload")
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "reload-probe").touch()
    stored = profile / "dromyuq-imported-filters.txt"
    stored.write_text("127.0.0.1##+js(set, HTMLScriptElement.prototype.onload, noopFunc)\n", encoding="utf-8")
    warm, run = stand.new_run("native-script-noop-reload-warm"), stand.new_run("native-script-noop-reload")
    case = stand.runs[run]
    case["hold_arrived"], case["hold_release"] = threading.Event(), threading.Event()
    browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/xhr-abort/warm?run={warm}")
    try:
        wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
        with stand.lock:
            stand.runs[warm]["next"] = f"http://127.0.0.1:{stand.server_port}/native-script-noop/reload?run={run}"
        if not case["hold_arrived"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("No native script noop reload checkpoint")
        stored.write_text("||noop-reload-control.invalid^\n", encoding="utf-8")
        (profile / "reload-1.go").touch()
        row["reload"] = read_status_probe(browser, args.timeout, "reload-1.json")
        if row["reload"].get("detail") != "Rules reloaded.":
            raise RuntimeError(f"Native script noop reload failed: {row['reload']!r}")
        case["hold_release"].set()
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("No native script noop reload result")
        with stand.lock:
            row["page"] = case["result"]
        expected = {"before": {"callable": True, "returnsUndefined": True},
                    "after": {"nativeValue": True, "retainedWrite": True, "fakeGetTypeError": True, "fakeSetTypeError": True}}
        if row["page"] != expected:
            raise RuntimeError(f"Unexpected native script noop cleanup: {row['page']!r}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        case["hold_release"].set()
        (profile / "reload-stop").touch()
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Native script noop reload browser did not quit gracefully")

def check_constant_handlers(args, stand, profile_root, report):
    row = report["constant_handlers"] = {"scenarios": [], "errors": []}
    rules = ("site.dromyuq.test##+js(set-constant, HTMLScriptElement.prototype.onerror, undefined)\n"
             "site.dromyuq.test##+js(set-constant, HTMLImageElement.prototype.onerror, undefined)\n"
             "except.site.dromyuq.test#@#+js(set-constant, HTMLScriptElement.prototype.onerror, undefined)\n"
             "except.site.dromyuq.test#@#+js(set-constant, HTMLImageElement.prototype.onerror, undefined)\n")
    row["oracleRules"] = rules
    for host, active in (("site.dromyuq.test", True), ("except.site.dromyuq.test", False), ("other.test", False)):
        profile = create_profile(profile_root, "constant-handlers-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host},other.test");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("constant-handlers-" + host)
        browser = Browser(args.browser, profile, f"http://{host}:{stand.server_port}/constant-handlers/page?run={run}")
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No constant handler result for {host}")
            with stand.lock:
                item["page"] = case["result"]
            controls = {"divCalled": True, "loadCalled": True, "inlineCalled": True,
                        "nativeCalled": True, "objectClean": True}
            normal = {"shadow": False, "called": True, "listener": True}
            shadow = {"shadow": True, "called": False, "listener": True}
            expected = {"script": shadow if active else normal, "image": shadow if active else normal,
                        "controls": controls, "child": {"script": normal, "image": normal, "controls": controls}}
            if item["page"] != expected:
                raise RuntimeError(f"{host}: unexpected constant handlers: {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")


def check_scriptlet_wide_scope(args, stand, profile_root, report):
    scope = ",".join(f"late{index}.test" for index in range(128))
    overflow = scope + ",overflow.test"
    malformed_scope = ",".join(["late113.test", "_invalid.test"] + [f"malformed{index}.test" for index in range(15)])
    rules = (f"{scope}##+js(set, __dryqWideLate319, true)\n"
             f"{scope}##+js(set, __dryqWideExcept319, true)\n"
             "late113.test#@#+js(set-constant, __dryqWideExcept319, true)\n"
             "late113.test##+js(set, __dryqWideOverflow319, true)\n"
             f"{overflow}#@#+js(set, __dryqWideOverflow319, true)\n"
             "late113.test##+js(aopw, __dryqWideGuard319)\n"
             f"{malformed_scope}#@#+js(aopw, __dryqWideGuard319)\n"
             "late57.test,late113.test##+js(set, __dryqWideSmall319, true)\n")
    row = report["scriptlet_wide_scope"] = {"rules": rules, "scenarios": [], "errors": []}
    for host in ("late57.test", "late113.test", "other.test"):
        profile = create_profile(profile_root, "scriptlet-wide-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("scriptlet-wide-warm"), stand.new_run("scriptlet-wide")
        browser = Browser(args.browser, profile, stand.url(warm))
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/scriptlet-wide/page?run={run}"
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No wide scriptlet result for {host}")
            with stand.lock:
                item["page"] = case["result"]
            expected = {"late": host != "other.test", "exception": host == "late57.test",
                        "overflow": False, "small": host != "other.test", "guardWrite": True}
            if item["page"] != expected:
                raise RuntimeError(f"Unexpected wide scriptlet behavior for {host}: {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            item["native_log"] = diagnostic_lines(profile)
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")


def check_popup_class_scriptlet(args, stand, profile_root, report, extended=True):
    row = report["popup_class_scriptlet"] = {"scenarios": [], "errors": []}
    scope = "popup.dromyuq.test"
    allowed = "!/^about:blank#[0-9a-z]+$/"
    rules = (f"{scope}##+js(nowoif, {allowed})\n"
             f"except.{scope}#@#+js(prevent-window-open, {allowed})\n")
    for host, active in ((scope, True), (f"except.{scope}", False), ("other.dromyuq.test", False)):
        if not extended and not active:
            continue
        profile = create_profile(profile_root, "popup-class-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as prefs:
            prefs.write('user_pref("dom.disable_open_during_load", false);\n'
                        f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("popup-class-" + host)
        url = f"http://{host}:{stand.server_port}/scriptlet-popup-class?run={run}"
        browser = Browser(args.browser, profile, url)
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError("No popup scriptlet result")
            with stand.lock:
                item["page"] = case["result"]
            expected = {"matching": True, "uppercase": not active, "empty": not active,
                        "whitespace": not active, "named": not active, "object": True, "coercions": 1}
            if item["page"] != expected:
                raise RuntimeError(f"Expected {expected!r}, got {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(f"{host}: {error}")
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: {browser.close_message}")


def check_constant_scriptlet(args, stand, profile_root, report):
    row = report["constant_scriptlet"] = {"scenarios": [], "errors": []}
    rules = ("site.dromyuq.test##+js(set, __dryqConstant, true)\n"
             "site.dromyuq.test##+js(set-constant, __dryqEmpty, '')\n"
             "site.dromyuq.test##+js(set, __dryqOmittedConstant.inside.exact)\n"
             "site.dromyuq.test##+js(set, __dryqOmittedConstant.inside.explicit)\n"
             "except.site.dromyuq.test#@#+js(set-constant, __dryqOmittedConstant.inside.exact)\n"
             "except.site.dromyuq.test#@#+js(set-constant, __dryqOmittedConstant.inside.explicit, '')\n"
             "site.dromyuq.test##+js(set-constant, __dryqUndefined, undefined)\n"
             "except.site.dromyuq.test#@#+js(set-constant, __dryqConstant, true)\n"
             "broad.site.dromyuq.test#@#+js()\n"
             "site.dromyuq.test##+js(set-constant, __dryqLower, -32767)\n"
             "site.dromyuq.test##+js(set, __dryqUpper, 32767)\n"
             "site.dromyuq.test##+js(set, __dryqOutOfRange, 32768)\n"
             "site.dromyuq.test##+js(set, __dryqArray, emptyArr)\n"
             "site.dromyuq.test##+js(set, __dryqObject, {})\n"
             "except.site.dromyuq.test#@#+js(set-constant, __dryqLower, -32767)\n"
             "site.dromyuq.test##+js(set, __dryqNoop, noopFunc)\n"
             "site.dromyuq.test##+js(set, __dryqTrueFunction, trueFunc)\n"
             "site.dromyuq.test##+js(set, __dryqFalseFunction, falseFunc)\n"
             "site.dromyuq.test##+js(set, __dryqThrowFunction, throwFunc)\n"
             "except.site.dromyuq.test#@#+js(set-constant, __dryqNoop, noopFunc)\n"
             "dromyuq.*,~except.site.dromyuq.*##+js(set, __dryqEntity, true)\n"
             "except.site.dromyuq.*##+js(set, __dryqEntity, true)\n"
             "dromyuq.*##+js(set, __dryqEntityException, true)\n"
             "except.site.dromyuq.*,~except.site.dromyuq.test#@#+js(set, __dryqEntityException, true)\n"
             "site.dromyuq.test##+js(nowoif, _blank)\n"
             "except.site.dromyuq.test#@#+js(prevent-window-open, '_blank')\n"
             "dromyuq.co.uk##+js(window.open-defuser, !/KEEP|allowed217/i)\n"
             "notdromyuq.co.uk##+js(no-window-open-if)\n"
             "site.dromyuq.test##+js(set, __dryqGlobalConstant, true)\n"
             "#@#+js(set-constant, __dryqGlobalConstant, true)\n"
             "##+js(set, __dryqGlobalActivation, true)\n"
             "site.dromyuq.test##+js(nostif, dryqBlocked(left\\, right), 8)\n"
             "site.dromyuq.test##+js(nosiif, !/DRYQREPEATCONTROL|unused212/i, 10-20)\n"
             "except.site.dromyuq.test#@#+js(prevent-setTimeout, 'dryqBlocked(left, right)', 8)\n"
             "except.site.dromyuq.test#@#+js(prevent-setInterval, !/DRYQREPEATCONTROL|unused212/i, 10-20)\n"
             "site.dromyuq.test##+js(nostif, dryqNoDelay)\n"
             "site.dromyuq.test#@#+js(prevent-setTimeout, dryqNoDelay,,)\n"
             "except.site.dromyuq.test#@#+js(prevent-setTimeout, dryqNoDelay)\n"
             "site.dromyuq.test##+js(nano-stb, /DRYQSPEEDTIMEOUT/i, 1000, 0.015)\n"
             "site.dromyuq.test##+js(nano-sib, dryqSpeedInterval, *, .01)\n"
             "except.site.dromyuq.test#@#+js(adjust-setTimeout, /DRYQSPEEDTIMEOUT/i, 1000, 0.015)\n"
             "except.site.dromyuq.test#@#+js(adjust-setInterval, dryqSpeedInterval, *, .01)\n"
             "site.dromyuq.test##+js(aeld, /^dryq-event$/, \"dryqScopedHit()\")\n"
             "except.site.dromyuq.test#@#+js(prevent-addEventListener, /^dryq-event$/, dryqScopedHit())\n"
             "site.dromyuq.test##+js(set, __dryqChainRoot.flag, true)\n"
             "site.dromyuq.test##+js(set-constant, __dryqChainRoot.level, 9)\n"
             "except.site.dromyuq.test#@#+js(set-constant, __dryqChainRoot.flag, true)\n"
             "site.dromyuq.test##+js(set, __dryqChainAccessor.flag, true)\n"
             "site.dromyuq.test##+js(set, __dryqChainProxy.flag, true)\n"
             "site.dromyuq.test##+js(set, __dryqDeepConstant.inside.flag, true)\n"
             "site.dromyuq.test##+js(set-constant, __dryqDeepConstant.inside.level, 7)\n"
             "except.site.dromyuq.test#@#+js(set-constant, __dryqDeepConstant.inside.flag, true)\n"
             "site.dromyuq.test##+js(set, __dryqDeepAccessor.inside.flag, true)\n"
             "site.dromyuq.test##+js(set, __dryqDeepProxy.inside.flag, true)\n"
             "site.dromyuq.test##+js(set, __dryqMissingConstant.inside.flag, true)\n"
             "site.dromyuq.test##+js(set, __dryqAliasedConstant.left.flag, 9)\n"
             "site.dromyuq.test##+js(set, __dryqAliasedConstant.right.flag, 09)\n"
             "site.dromyuq.test##+js(set, __dryqSelfConstant.flag, true)\n"
             "site.dromyuq.test##+js(set, __dryqSelfConstant.branch.flag, true)\n"
             "site.dromyuq.test##+js(aopr, __dryqAbortRead)\n"
             "site.dromyuq.test##+js(aopw, __dryqAbortWrite)\n"
             "except.site.dromyuq.test#@#+js(abort-on-property-read, __dryqAbortRead)\n"
             "except.site.dromyuq.test#@#+js(abort-on-property-write, __dryqAbortWrite)\n")
    wide_scope = ",".join(f"wide-{index}.test" for index in range(128))
    rules += (f"{wide_scope},site.dromyuq.test##+js(set, __dryqLimitPositive, true)\n"
              "site.dromyuq.test##+js(set, __dryqLimitExempt, true)\n"
              f"{wide_scope},site.dromyuq.test#@#+js(set-constant, __dryqLimitExempt, true)\n"
              "site.dromyuq.test##+js(set, __dryqLimitExcluded, true)\n"
              f"{wide_scope},~site.dromyuq.test##+js(set, __dryqLimitExcluded, true)\n")
    row["oracleRules"] = rules
    cases = (
        ("site.dromyuq.test", True, True, True),
        ("except.site.dromyuq.test", False, True, False),
        ("broad.site.dromyuq.test", False, False, False),
        ("other.test", False, False, False),
        ("site.dromyuq.co.uk", False, False, True),
        ("site.notdromyuq.co.uk", False, False, False),
        ("global.site.dromyuq.test", False, False, False),
    )
    for host, constant, additional, entity in cases:
        profile = create_profile(profile_root, "constant-scriptlet-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("dom.disable_open_during_load", false);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
        stage(profile, args.xpi)
        global_exception = host == "global.site.dromyuq.test"
        profile_rules = rules + ("#@#+js()\n" if global_exception else "")
        (profile / "dromyuq-imported-filters.txt").write_text(profile_rules, encoding="utf-8")
        run = stand.new_run("constant-scriptlet-" + host)
        url = f"http://{host}:{stand.server_port}/scriptlet-constant-test?run={run}"
        browser = Browser(args.browser, profile, url)
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No constant scriptlet result for {host}")
            blocked_names = {
                "site.dromyuq.test": {"_blank"},
                "site.dromyuq.co.uk": {"_blank", "dryq-control"},
                "site.notdromyuq.co.uk": {"_blank", "dryq-keep", "dryq-control"},
            }.get(host, set())
            expected = {"present": constant, "first": constant, "empty": additional, "undef": additional,
                        "omittedConstant": {"exact": constant, "explicit": additional},
                        "remained": constant, "ignoredNull": constant, "surrendered": True,
                        "ordinary": True, "strictError": False, "lower": constant, "upper": additional,
                        "rejectedInteger": True, "containers": additional, "referenceStays": additional,
                        "callableResult": {"noop": constant, "true": additional, "false": additional, "throw": additional},
                        "entity": entity, "entityException": entity,
                        "globalConstant": False, "globalActivation": False,
                        "windowOpen": {name: name in blocked_names for name in ("_blank", "dryq-keep", "dryq-control")},
                        "timers": {"timeoutMatch": host != "site.dromyuq.test", "delayControl": True,
                                   "argumentControl": True, "intervalMatch": host != "site.dromyuq.test",
                                   "intervalControl": True, "canceled": False, "nativeIds": True,
                                   "implicitDelay": host != "site.dromyuq.test",
                                   "adjustedTimeout": constant, "adjustedInterval": constant, "adjustmentControl": True},
                        "listeners": {name: {"matched": int(host != "site.dromyuq.test"), "otherType": 1,
                                             "otherHandler": 1, "toStringReads": 0}
                                      for name in ("window", "document", "element")},
                        "listenerReceiver": {"fake": True, "proxy": True, "protoTraps": 0},
                        "scriptletLimits": {"widePositive": False, "wideException": False, "wideNegative": False},
                        "propertyAborts": {
                            "read": {"value": "ReferenceError" if constant else "readable", "native": constant},
                            "write": {"value": "ReferenceError" if constant else "written", "native": constant},
                            "control": {"value": "kept", "native": False}},
                        "deepConstant": {
                            "first": {"flag": constant, "level": additional, "other": "first"},
                            "branch": {"flag": False, "level": False, "other": "branch"},
                            "root": {"flag": constant, "level": additional, "other": "root"},
                            "detached": {"flag": False, "level": False}, "accessorReads": 0, "proxyReads": 0,
                            "previousBranch": {"flag": constant, "level": additional}, "missing": additional,
                            "alias": [additional, False, additional], "self": [additional, additional, False]},
                        "constantChain": {
                            "first": {"flag": constant, "level": additional, "other": "first",
                                      "accessor": additional},
                            "replacement": {"flag": constant, "level": additional, "other": "replacement"},
                            "afterOverride": {"other": "page-owned", "flag": False, "enumerable": False},
                            "accessorReads": 0, "proxyReads": 0, "rootTrap": additional}}
            item["page"] = case["result"]
            if item["page"] != expected:
                raise RuntimeError(f"{host}: expected {expected!r}, got {item['page']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: {browser.close_message}")


def check_request_cookie_filter(args, stand, profile_root, probe, report):
    row = report["request_cookie_filter"] = {"scenarios": [], "errors": []}
    base = "/request-cookie-filter/"
    # The fixture has an explicit port between the host and path. Scope the path with to=.
    target = "$script,3p,to=asset.other.test"
    first = "$script,3p,to=first.dromyuq.test"
    condition = ",requestheader=Cookie:*doubleclick.net*"
    active_rules = (f"{base}{target}{condition}\n{base}{first}{condition}\n"
                    f"@@{base}header-except.js{target}{condition}\n@@{base}ordinary-except.js{target}\n")
    expected_wire = {"blocked.js": (True, True), "nonmatch.js": (True, False), "missing.js": (False, False),
                     "header-except.js": (True, True), "ordinary-except.js": (True, True), "first.js": (True, True),
                     "response-match.js": (False, False), "response-override.js": (True, True)}
    scripts = list(expected_wire)
    for label, rules, blocked in (
            ("enabled", active_rules, {"blocked.js", "response-match.js"}),
            ("unavailable-exception", active_rules + f"@@{base}{target},requestheader=Cookie:/excluded/i\n", set()),
            ("cross-token-exception", active_rules + f"@@{base}{target},responseheader=Cookie:other.test\n", set()),
            ("no-list", "", set())):
        profile = create_profile(profile_root, "request-cookie-filter-" + label)
        with (profile / "user.js").open("a", encoding="utf-8") as preferences:
            preferences.write('\nuser_pref("network.proxy.type", 0);\n'
                              'user_pref("network.dns.disableIPv6", true);\n'
                              'user_pref("network.dns.localDomains", "first.dromyuq.test,asset.other.test");\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "import-probe").touch()
        if rules:
            (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("request-cookie-filter-warm"), stand.new_run("request-cookie-filter-" + label)
        origin, third = f"http://first.dromyuq.test:{stand.server_port}", f"http://asset.other.test:{stand.server_port}"
        case = stand.runs[run]
        case["request_cookie_filter"] = {"origin": origin, "thirdOrigin": third, "scripts": scripts}
        case["request_cookie_wire"] = []
        browser = Browser(args.browser, profile, stand.url(warm))
        scenario = {"scenario": label}
        row["scenarios"].append(scenario)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            scenario["status"] = read_status_probe(browser, args.timeout)
            if rules:
                imported = scenario["status"].get("import", {})
                expected_import = ("4 active rules", "0") if label == "enabled" else ("1 active rule", "4")
                if (imported.get("imported"), imported.get("skipped")) != expected_import:
                    raise RuntimeError(f"Unexpected request Cookie import for {label}: {imported!r}")
            with stand.lock:
                stand.runs[warm]["next"] = f"{third}{base}seed-third?run={run}"
            if not case["ready"].wait(args.timeout):
                raise RuntimeError(f"No request Cookie result for {label}")
            with stand.lock:
                scenario["page"], scenario["wire"] = case["result"], list(case["request_cookie_wire"])
            expected_page = {"outcomes": {kind: "error" if kind in blocked else "load" for kind in scripts},
                             "seen": [kind for kind in scripts if kind not in blocked]}
            if scenario["page"] != expected_page:
                raise RuntimeError(f"Unexpected request Cookie filter behavior for {label}: {scenario['page']!r}")
            wire = {event["kind"]: (event["headerPresent"], event["matched"]) for event in scenario["wire"]}
            if wire != expected_wire or len(scenario["wire"]) != len(expected_wire):
                raise RuntimeError(f"Unexpected outgoing request Cookie controls for {label}: {wire!r}")
        except (OSError, RuntimeError, KeyError, ValueError) as error:
            row["errors"].append(str(error))
        finally:
            (profile / "import-stop").touch()
            browser.close()
            scenario["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_header_filter(args, stand, profile_root, report):
    row = report["header_filter"] = {"errors": []}
    profile = create_profile(profile_root, "header-filter")
    stage(profile, args.xpi)
    run = stand.new_run("header-filter")
    origin = f"http://127.0.0.1:{stand.server_port}"
    url = f"{origin}/header-filter-test?run={run}"
    prefix = f"|{origin}/header-filter/"

    def rule(name, option, leader=""):
        return f"{leader}{prefix}{name}?{option}\n"

    marker = "$xhr,header=X-Dromyuq-Sample"
    rules = (rule("present", marker) + rule("absent", marker) + rule("literal", marker + ":marker") +
             rule("different", marker + ":marker") + rule("out-of-scope", marker + ",domain=other.test") +
             rule("script", marker) + rule("ordinary", marker) + rule("ordinary", "$xhr", "@@") +
             rule("exact", marker) + rule("exact", marker + ":marker", "@@") +
             rule("broad", marker) + rule("broad", "$xhr,header", "@@") +
             rule("dynamic-allow", marker) + rule("repeated-first", "$xhr,responseheader=X-Dromyuq-Sample:marker") +
             rule("repeated-second", marker + ":marker") + rule("single-comma", marker + ":marker") +
             rule("repeated-exception", marker) + rule("repeated-exception", marker + ":marker", "@@"))
    dynamic = f"127.0.0.1 {origin}/header-filter/dynamic-allow xmlhttprequest allow\n"
    cases = (
        ("present", "anything", False), ("absent", None, True),
        ("literal", "prefix-MaRkEr-suffix", False), ("different", "ordinary", True),
        ("out-of-scope", "marker", True), ("script", "marker", True),
        ("ordinary", "marker", True), ("exact", "marker", True), ("broad", "marker", False),
        ("dynamic-allow", "marker", True),
        ("repeated-first", ("marker", "ordinary"), False),
        ("repeated-second", ("ordinary", "marker"), True),
        ("single-comma", "ordinary, marker", False),
        ("repeated-exception", ("ordinary", "marker"), False),
    )
    requests = []
    for name, value, _ in cases:
        values = () if value is None else (value,) if isinstance(value, str) else value
        requests.append({"name": name, "url": f"{origin}/header-filter/{name}?run={run}",
                         "type": "script" if name == "script" else "xmlhttprequest",
                         "headers": [{"name": "x-DROMYUQ-sample", "value": item} for item in values]})
    stand.runs[run]["header_filter_cases"] = {item["name"]: item for item in requests}
    row["oracle"] = {"rules": rules, "dynamic": dynamic, "origin": url, "requests": requests}
    (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
    (profile / "dromyuq-dynamic-rules.txt").write_text(dynamic, encoding="utf-8")
    browser = Browser(args.browser, profile, url)
    try:
        case = stand.runs[run]
        deadline = time.monotonic() + args.timeout
        while not case["ready"].wait(0.2):
            if browser.process.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError("No response header filtering result")
        with stand.lock:
            row.update({"http": list(case["requests"]), "page": case["result"]})
        expected_page = {name: loaded for name, _, loaded in cases}
        received = Counter(event["path"].rsplit("/", 1)[-1] for event in row["http"]
                           if event["method"] == "GET" and event["path"].startswith("/header-filter/"))
        if row["page"] != expected_page or received != Counter(expected_page.keys()):
            raise RuntimeError(f"Unexpected response header decisions: {row['page']!r}; requests: {received!r}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append(browser.close_message)


def check_dddata_popup_filter(args, stand, profile_root, report):
    row = report["dddata_popup_filter"] = {"scenarios": [], "errors": []}
    fixture = Path(__file__).with_name("status-probe")
    probe = args.evidence / "dddata-status-probe.xpi"
    with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
        for name in ("install.rdf", "bootstrap.js"):
            package.write(fixture / name, name)
    cases = (
        ("blocked", "|dddata:text$popup\n", 1, 0, 1),
        ("third-party", "|dddata:text$popup,third-party\n", 1, 0, 1),
        ("first-party", "|dddata:text$popup,first-party\n", 1, 0, 0),
        ("unsupported-scope", "|dddata:text$popup,domain=127.0.0.1\n", 0, 1, 0),
        ("excepted", "|dddata:text$popup\n@@|dddata:text$popup,third-party\n", 2, 0, 0),
        ("unsupported", "|dddata:text$popup,unsupported-option\n", 0, 1, 0),
    )
    for label, rules, accepted, skipped, blocked in cases:
        profile = create_profile(profile_root, "dddata-filter-" + label)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("dom.disable_open_during_load", false);\n'
                         'user_pref("browser.link.open_newwindow", 3);\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "import-probe").touch()
        (profile / "import-1.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("dddata-filter-warm"), stand.new_run("dddata-filter")
        origin = f"http://127.0.0.1:{stand.server_port}"
        browser = Browser(args.browser, profile, f"{origin}/xhr-abort/warm?run={warm}")
        case = stand.runs[run]
        item = {"scenario": label, "rules": rules}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            if "error" in status:
                raise RuntimeError(status["error"])
            (profile / "import-1.go").touch()
            item["import"] = read_status_probe(browser, args.timeout, "import-1.json")
            expected = f"{accepted} active rule" + ("" if accepted == 1 else "s") if accepted else "None"
            if item["import"].get("imported") != expected or item["import"].get("skipped") != str(skipped):
                raise RuntimeError(f"Unexpected dddata import for {label}: {item['import']!r}")
            with stand.lock:
                stand.runs[warm]["next"] = f"{origin}/dddata-filter/page?run={run}"
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No dddata popup result for {label}")
            with stand.lock:
                item["page"] = case["result"]
            if not item["page"]["data"]["opened"] or item["page"]["schemeless"] != "/dddata-filter/167.206.10.148/ad.js":
                raise RuntimeError(f"Unexpected data or ordinary URL control for {label}: {item['page']!r}")
            (profile / "counter-1.go").touch()
            item["counter"] = read_status_probe(browser, args.timeout, "counter-1.json")
            if item["counter"] != {"value": str(blocked)}:
                raise RuntimeError(f"Unexpected dddata block count for {label}: {item['counter']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            (profile / "import-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")

def check_opaque_popup_filter(args, stand, profile_root, report):
    row = report["opaque_popup_filter"] = {"scenarios": [], "errors": []}
    scope = "$popup,domain=127.0.0.1\n"
    block = "|blob:" + scope
    site_switch = "no-popups: * on\n"
    site_override = site_switch + "no-popups: 127.0.0.1 off\n"
    except_blob = block + "@@|blob:" + scope
    script_block = "|javascript:*setTimeout$popup\n"
    data_block = "|data:text$popup,domain=~clker.com\n"
    cases = (
        ("baseline", "", "", False, False, False, False),
        ("blocked", block, "", False, False, False, True),
        ("scoped-exception", except_blob, "", False, False, False, False),
        ("broad-exception", block + "@@" + scope, "", False, False, False, False),
        ("separate-window", block, "", False, True, False, True),
        ("named-reuse", block, "", False, False, True, False),
        ("same-tab", block, "", False, False, False, False),
        ("about-control", "", "", True, False, False, False),
        ("about-blocked", "|about:" + scope, "", True, False, False, True),
        ("switch-only", "", site_switch, False, False, False, True),
        ("switch-over-exception", except_blob, site_switch, False, False, False, True),
        ("switch-off", except_blob, site_override, False, False, False, False),
        ("switch-about", "", site_switch, True, False, False, False),
        ("switch-reused", "", site_switch, False, False, True, False),
        ("switch-same-tab", "", site_switch, False, False, False, False),
        ("javascript-control", "", "", False, False, False, False),
        ("javascript-blocked", script_block, "", False, False, False, True),
        ("javascript-exception", script_block + "@@|javascript:*setTimeout" + scope, "", False, False, False, False),
        ("javascript-same-tab", script_block, "", False, False, False, False),
        ("data-control", "", "", False, False, False, False),
        ("data-blocked", data_block, "", False, False, False, True),
        ("data-exception", data_block + "@@|data:text^" + scope, "", False, False, False, False),
    )
    for label, rules, dynamic, about, separate, reused, blocked in cases:
        same_tab = label.endswith("same-tab")
        profile = create_profile(profile_root, "opaque-popup-filter-" + label)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("dom.disable_open_during_load", false);\n'
                         'user_pref("browser.link.open_newwindow", 3);\n'
                         'user_pref("browser.link.open_newwindow.restriction", 2);\n')
        stage(profile, args.xpi)
        if rules:
            (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        if dynamic:
            (profile / "dromyuq-dynamic-rules.txt").write_text(dynamic, encoding="utf-8")
        run = stand.new_run("opaque-popup-filter-" + label)
        case = stand.runs[run]
        script, data = label.startswith("javascript-"), label.startswith("data-")
        case["opaque_popup_spec"] = {"about": about, "script": script, "data": data,
                                     "separate": separate, "reused": reused, "same_tab": same_tab}
        url = f"http://127.0.0.1:{stand.server_port}/opaque-popup-test?run={run}"
        browser = Browser(args.browser, profile, url)
        item = {"scenario": label, "pid": browser.process.pid, "oracleRules": rules}
        row["scenarios"].append(item)
        try:
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No opaque popup result for {label}")
            with stand.lock:
                observed = [request for request in case["requests"] if request["path"] == "/opaque-popup/loaded"]
            result = case["result"]
            item.update({"page": result, "requests": observed, "native": diagnostic_lines(profile)})
            if len(observed) != (0 if blocked or about or script or data else 1):
                raise RuntimeError(f"{label}: unexpected blob document requests {observed!r}")
            if script:
                expected_marker = "same-tab" if same_tab else None if blocked else "new-popup"
                if result.get("scriptMarker") != expected_marker:
                    raise RuntimeError(f"{label}: unexpected JavaScript marker {result!r}")
            if data and result.get("dataLocation") != (None if blocked else "about:blank"):
                raise RuntimeError(f"{label}: unexpected data target {result!r}")
            if same_tab and script:
                continue
            if same_tab:
                if result != {"sameTab": True}:
                    raise RuntimeError(f"{label}: same-tab blob did not navigate {result!r}")
            elif (result.get("closed") is not blocked or result.get("reused") is not reused or
                  (not blocked and not result.get("opened"))):
                raise RuntimeError(f"{label}: unexpected popup result {result!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: {browser.close_message}")


def check_csp_report_switch(args, stand, profile_root, report):
    row = report["csp_report_switch"] = {"scenarios": [], "errors": []}
    target = "report.dromyuq.test"
    override = "allowed." + target
    block = f"no-csp-reports: {target} true\n"
    cases = (
        ("baseline", target, "", {target}),
        ("destination-block", target, block, set()),
        ("child-override", override, block + f"no-csp-reports: {override} false\n", {override}),
    )
    for label, report_host, rules, expected in cases:
        profile = create_profile(profile_root, "csp-report-switch-" + label)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         'user_pref("security.csp.reporting.enabled", true);\n'
                         f'user_pref("network.dns.localDomains", "{target},{override}");\n')
        stage(profile, args.xpi)
        if rules:
            (profile / "dromyuq-dynamic-rules.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("csp-report-switch-" + label)
        url = f"http://{report_host}:{stand.server_port}/csp-report-switch-test?run={run}"
        browser = Browser(args.browser, profile, url)
        item = {"scenario": label, "pid": browser.process.pid, "oracleRules": rules}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No CSP report switch result for {label}")
            with stand.lock:
                events = list(case["requests"])
            reports = {event["host"].split(":", 1)[0] for event in events
                       if event["method"] == "POST" and event["path"] == "/csp-report/submit"
                       and event["status"] == 204}
            control = any(event["method"] == "GET" and event["path"] == "/csp-report/control.png"
                          and event["host"].split(":", 1)[0] == target for event in events)
            item.update({"report_hosts": sorted(reports), "control": control, "inline_ran": case["result"],
                         "http": events})
            if reports != expected or not control or case["result"] is not False:
                raise RuntimeError(f"{label}: expected reports from {sorted(expected)}, found {sorted(reports)}. "
                                   f"Control requested: {control}, inline script ran: {case['result']}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: {browser.close_message}")


def check_implicit_query_prune(args, stand, profile_root, probe, report):
    row = report["implicit_query_prune"] = {"errors": []}
    profile = create_profile(profile_root, "implicit-query-prune")
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    warm, run = stand.new_run("implicit-query-warm"), stand.new_run("implicit-query")
    port = stand.server_port
    origin = f"http://127.0.0.1:{port}"
    base = f"{origin}/implicit-query/{run}/"
    implicit = ("fetch", "xhr", "script", "image", "stylesheet", "font", "media", "exact", "ordinary",
                "blocked", "post", "head")
    rules = "".join(f"|{base}{name}?$removeparam=track\n" for name in implicit)
    rules += (f"|{base}typed?$xhr,removeparam=track\n" + f"@@|{base}exact?$removeparam=track\n" +
              f"@@|{base}ordinary?$xhr\n" + f"|{base}blocked?$xhr\n" +
              f"|{base}unsupported?$script,removeparam=track\n")
    (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
    browser = Browser(args.browser, profile, f"{origin}/xhr-abort/warm?run={warm}")
    try:
        status = read_status_probe(browser, args.timeout)
        row["status"] = status
        if ("error" in status or status.get("import", {}).get("imported") != "16 active rules" or
                status.get("import", {}).get("skipped") != "1"):
            raise RuntimeError(f"Unexpected implicit query import: {status!r}")
        with stand.lock:
            stand.runs[warm]["next"] = f"{origin}/implicit-query/page?run={run}"
        case = stand.runs[run]
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("No implicit query prune result")
        with stand.lock:
            row["page"], row["http"] = case["result"], list(case["requests"])
            row["post_body"] = case.get("implicit_query_post_body")
        original = f"run={run}&track=remove&keep=1"
        stripped = f"run={run}&keep=1"
        expected = {"fetch": stripped, "xhr": stripped, "script": True, "image": True, "stylesheet": True,
                    "font": True, "media": True, "typedScript": True, "typedXHR": stripped,
                    "exact": original, "ordinary": stripped, "blocked": None, "post": original, "head": 200}
        if row["page"] != expected or row["post_body"] != "payload-427":
            raise RuntimeError(f"Unexpected implicit query result: {row['page']!r}, POST={row['post_body']!r}")
        expected_http = Counter()
        for name in ("fetch", "xhr", "image", "stylesheet", "font", "media", "ordinary"):
            expected_http[("GET", name, stripped)] += 1
        expected_http[("GET", "script", stripped + "&kind=script")] += 1
        expected_http[("GET", "typed", original + "&kind=script")] += 1
        expected_http[("GET", "typed", stripped)] += 1
        expected_http[("GET", "exact", original)] += 1
        expected_http[("POST", "post", original)] += 1
        expected_http[("HEAD", "head", original)] += 1
        actual = Counter((event["method"], event["path"].rsplit("/", 1)[-1], event["query"])
                         for event in row["http"] if event["path"].startswith(f"/implicit-query/{run}/"))
        if actual != expected_http:
            raise RuntimeError(f"Unexpected implicit query origin traffic: {dict(actual)!r}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        (profile / "import-stop").touch()
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Implicit query browser did not quit gracefully")

def check_query_prune(args, stand, profile_root, report):
    row = report["query_prune"] = {"errors": []}
    profile = create_profile(profile_root, "query-prune")
    stage(profile, args.xpi)
    run = stand.new_run("query-prune")
    origin = f"http://127.0.0.1:{stand.server_port}"
    url = f"{origin}/query-prune-test?run={run}"
    base = f"{origin}/query-prune/{run}/"

    def rule(name, option, leader=""):
        return f"{leader}|{base}{name}?{option}\n"

    rules = (rule("primary", "$xmlhttprequest,domain=127.0.0.1,removeparam=utm_source") +
             rule("alias", "$xhr,queryprune=track") +
             rule("exact", "$xhr,removeparam=utm_source") +
             rule("exact", "$xhr,queryprune=utm_source", "@@") +
             rule("blanket", "$xhr,removeparam=utm_source") +
             rule("blanket", "$xhr,removeparam", "@@") +
             rule("ordinary-allow", "$xhr,removeparam=utm_source") +
             rule("ordinary-allow", "$xhr", "@@") +
             rule("out-of-scope", "$xhr,domain=unrelated.test,removeparam=utm_source") +
             rule("dynamic-allow", "$xhr,removeparam=utm_source") +
             rule("blocked", "$xhr,removeparam=utm_source") +
             rule("blocked", "$xhr") +
             rule("post", "$xhr,removeparam=utm_source") +
             rule("all", "$xhr,removeparam") +
             rule("all", "$xhr,removeparam=keep", "@@") +
             rule("all-excepted", "$xhr,queryprune") +
             rule("all-excepted", "$xhr,removeparam", "@@") +
             rule("all-but-keep", "$xhr,removeparam=~keep") +
             rule("exclude-excepted", "$xhr,removeparam=~keep") +
             rule("exclude-excepted", "$xhr,queryprune=~keep", "@@") +
             rule("regex", r"$removeparam=/^tag=(?:hit|a\,b)$/i,xhr") +
             rule("regex-negated", r"$xhr,removeparam=~/^tag=keep$/") +
             rule("regex-exact", r"$xhr,removeparam=/^tag=hit$/") +
             rule("regex-exact", r"$xhr,queryprune=/^tag=hit$/", "@@") +
             rule("regex-broad", r"$xhr,removeparam=/^tag=hit$/") +
             rule("regex-broad", "$xhr,removeparam", "@@"))
    source = f"run={run}&utm_source=first&keep=a%2Fb&utm_source=second&keep=2&&UTM_SOURCE=kept&%75tm_source=raw&empty="
    stripped = f"run={run}&keep=a%2Fb&keep=2&&UTM_SOURCE=kept&%75tm_source=raw&empty"
    alias = f"run={run}&track=remove&keep=2"
    regex_query = f"run={run}&tag=hit&tag=keep&Tag=HIT&tag=a%2Cb&tag=a+b"
    cases = [
        ("primary", source, stripped, "GET"),
        ("alias", alias, f"run={run}&keep=2", "GET"),
        ("exact", source, source, "GET"),
        ("blanket", source, source, "GET"),
        ("ordinary-allow", source, stripped, "GET"),
        ("out-of-scope", source, source, "GET"),
        ("dynamic-allow", source, stripped, "GET"),
        ("blocked", source, None, "GET"),
        ("post", source, source, "POST"),
        ("all", source, "", "GET"),
        ("all-excepted", source, source, "GET"),
        ("all-but-keep", source, "keep=a%2Fb&keep=2", "GET"),
        ("exclude-excepted", source, source, "GET"),
        ("regex", regex_query, f"run={run}&tag=keep&tag=a+b", "GET"),
        ("regex-negated", regex_query, "tag=keep", "GET"),
        ("regex-exact", regex_query, regex_query, "GET"),
        ("regex-broad", regex_query, regex_query, "GET"),
    ]
    requests = [{"name": name, "url": f"{base}{name}?{query}", "method": method}
                for name, query, _, method in cases]
    stand.runs[run]["query_prune_cases"] = requests
    row["oracle"] = {"rules": rules, "origin": url, "requests": requests}
    (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
    (profile / "dromyuq-dynamic-rules.txt").write_text(
        f"127.0.0.1 {base}dynamic-allow xmlhttprequest allow\n", encoding="utf-8")
    browser = Browser(args.browser, profile, url)
    try:
        case = stand.runs[run]
        deadline = time.monotonic() + args.timeout
        while not case["ready"].wait(0.2):
            if browser.process.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError("No query pruning result")
        with stand.lock:
            row.update({"http": list(case["requests"]), "page": case["result"]})
        expected_page = {name: result for name, _, result, _ in cases}
        expected_http = Counter((method, f"/query-prune/{run}/{name}", result)
                                for name, _, result, method in cases if result is not None)
        actual_http = Counter((event["method"], event["path"], event["query"])
                              for event in row["http"] if event["path"].startswith("/query-prune/"))
        if row["page"] != expected_page or actual_http != expected_http:
            raise RuntimeError(f"Unexpected query pruning decisions: {row['page']!r}; requests: {actual_http!r}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append(browser.close_message)


def check_http_methods(args, stand, profile_root, report):
    row = report["http_methods"] = {"errors": []}
    profile = create_profile(profile_root, "http-methods")
    with (profile / "user.js").open("a", encoding="utf-8") as preferences:
        preferences.write('\nuser_pref("network.dns.localDomains", "site.dromyuq.test");\n')
    stage(profile, args.xpi)
    rules = (
        "/method-filter/positive$xmlhttprequest,method=get|head\n"
        "/method-filter/negative$xmlhttprequest,method=~get|~head\n"
        "/method-filter/mixed$xmlhttprequest,method=get|~post\n"
        "/method-filter/exception$xmlhttprequest\n"
        "@@/method-filter/exception$xmlhttprequest,method=get\n"
        "@@/method-filter/important$xmlhttprequest\n"
        "/method-filter/important$xmlhttprequest,method=get,important\n"
        "/method-filter/scoped$xmlhttprequest,method=post,domain=site.dromyuq.test\n"
        "/method-filter/wrong-scope$xmlhttprequest,method=post,domain=other.test\n"
        "/method-filter/canceled$xmlhttprequest,method=get|post\n"
        "/method-filter/canceled$xmlhttprequest,method=post|get,badfilter\n"
    )
    (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
    requests = [
        ("positive", "GET", False), ("positive", "HEAD", False), ("positive", "POST", True),
        ("negative", "GET", True), ("negative", "HEAD", True), ("negative", "POST", False),
        ("negative", "BREW", True),
        ("mixed", "GET", False), ("mixed", "HEAD", False), ("mixed", "POST", True),
        ("exception", "GET", True), ("exception", "POST", False),
        ("important", "GET", False), ("important", "POST", True),
        ("scoped", "GET", True), ("scoped", "POST", False), ("wrong-scope", "POST", True),
        ("canceled", "GET", True), ("canceled", "POST", True),
    ]
    run = stand.new_run("http-methods")
    case = stand.runs[run]
    case["method_requests"] = [{"name": name, "method": method} for name, method, _ in requests]
    origin = f"http://site.dromyuq.test:{stand.server_port}"
    row["oracle"] = {"rules": rules, "origin": origin,
                     "requests": [{"url": f"{origin}/method-filter/{name}", "method": method}
                                  for name, method, _ in requests]}
    browser = Browser(args.browser, profile, f"{origin}/method-filter-test?run={run}")
    try:
        deadline = time.monotonic() + args.timeout
        while not case["ready"].wait(0.2):
            if browser.process.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError("No HTTP method filtering browser result")
        with stand.lock:
            row["page"] = case["result"]
            row["traffic"] = [event for event in case["requests"] if event["path"].startswith("/method-filter/")]
        expected = [allowed for _, _, allowed in requests]
        received = Counter((event["path"].rsplit("/", 1)[-1], event["method"]) for event in row["traffic"])
        expected_traffic = Counter((name, method) for name, method, allowed in requests if allowed)
        if row["page"] != expected or received != expected_traffic:
            raise RuntimeError(f"Unexpected method decisions {row['page']!r} and traffic {received!r}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append(browser.close_message)


def check_fingerprint2_redirect(args, stand, profile_root, report):
    rules = ("/fingerprint2-resource/facade.js$script,redirect=fingerprint2.js\n"
             "/fingerprint2-resource/noop.js$script,redirect=noop.js\n"
             "/fingerprint2-resource/excepted.js$script,redirect=fingerprint2.js\n"
             "@@/fingerprint2-resource/excepted.js$script\n")
    row = report["fingerprint2_redirect"] = {"rules": rules, "errors": []}
    profile = create_profile(profile_root, "fingerprint2-redirect")
    stage(profile, args.xpi)
    (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
    warm, run = stand.new_run("fingerprint2-warm"), stand.new_run("fingerprint2")
    origin = f"http://127.0.0.1:{stand.server_port}"
    browser = Browser(args.browser, profile, f"{origin}/xhr-abort/warm?run={warm}")
    try:
        wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
        with stand.lock:
            stand.runs[warm]["next"] = f"/fingerprint2-proof/page?run={run}"
        case = stand.runs[run]
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("No fingerprint2 facade result")
        with stand.lock:
            row["page"] = case["result"]
            row["http"] = list(case["requests"])
        gets = Counter(e["path"] for e in row["http"] if e["method"] == "GET" and
                       e["path"].startswith("/fingerprint2-resource/"))
        for label in ("facade", "noop", "excepted", "control"):
            item = row["page"][label]
            original = label in ("excepted", "control")
            origin_requested = bool(gets[f"/fingerprint2-resource/{label}.js"])
            if not item["loaded"] or item["original"] is not original or origin_requested is not original:
                raise RuntimeError(f"Unexpected fingerprint2 resource {label}: {item!r}, GETs={gets!r}")
            if item["hasAPI"] is not (label == "facade"):
                raise RuntimeError(f"Unexpected fingerprint2 API for {label}: {item!r}")
        facade = row["page"]["facade"]
        methods = facade["methods"]
        token = methods["id"]
        if (not facade["alias"] or not isinstance(token, str) or re.fullmatch(r"[0-9a-f]{32}", token) is None or
                methods["hash"] != token or not methods["fresh"] or not methods["isolated"] or not methods["missingSafe"] or
                methods["plain"] != {"args": [[]], "async": True} or
                methods["options"] != {"args": [[]], "async": True} or
                methods["instance"] != {"args": [token, []], "async": True}):
            raise RuntimeError(f"Unexpected fingerprint2 facade: {facade!r}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        browser.close()
        row["graceful_exit"] = browser.graceful
        row["native_log"] = diagnostic_lines(profile)
        if not browser.graceful:
            row["errors"].append("Fingerprint2 browser did not quit gracefully")


def check_trusted_node_text(args, stand, profile_root, report):
    row = report["trusted_node_text"] = {"scenarios": [], "errors": []}
    positive = "site.dromyuq.test##+js(trusted-rpnt, script, D343_ORIGINAL, D343_MODIFIED)\n"
    exception = "except.site.dromyuq.test#@#+js(replace-node-text, script, D343_ORIGINAL, D343_MODIFIED)\n"
    cases = (("trusted", "site.dromyuq.test", True, False),
             ("untrusted", "site.dromyuq.test", False, False),
             ("exception", "except.site.dromyuq.test", True, True),
             ("out-of-scope", "other.test", True, False),
             ("options", "site.dromyuq.test", True, False),
             ("options-excluded", "site.dromyuq.test", True, False),
             ("condition", "site.dromyuq.test", True, False),
             ("condition-missed", "site.dromyuq.test", True, False),
             ("condition-precedence", "site.dromyuq.test", True, False))
    for label, host, trusted, excepted in cases:
        profile = create_profile(profile_root, "trusted-node-text-" + label)
        if label in ("options", "options-excluded"):
            veto = "VETO343" if label == "options" else "D343_ORIGINAL"
            source = ("site.dromyuq.test##+js(trusted-rpnt, script, /D343_ORIGINAL/i, D343_MODIFIED, "
                      f"includes, D343_ORIGINAL, excludes, {veto}, sedCount, 1)\n")
        elif label.startswith("condition"):
            condition = "window.value343" if label == "condition" else "VETO343"
            includes = ", includes, window.value343" if label == "condition-precedence" else ""
            source = ("site.dromyuq.test##+js(rpnt, script, D343_ORIGINAL, D343_MODIFIED, "
                      f"condition, {condition}{includes})\n")
        else:
            source = positive + (exception if excepted else "")
        rules = source.encode("utf-8")
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host}");\n')
            if trusted:
                output.write(f'user_pref("extensions.dromyuq.trustedListSHA256", "{hashlib.sha256(rules).hexdigest()}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_bytes(rules)
        warm, run = stand.new_run("trusted-node-warm"), stand.new_run("trusted-node-text")
        origin = f"http://127.0.0.1:{stand.server_port}"
        browser = Browser(args.browser, profile, f"{origin}/xhr-abort/warm?run={warm}")
        item = {"scenario": label, "host": host, "trusted": trusted}
        row["scenarios"].append(item)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/trusted-node-text/page?run={run}"
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No trusted node text result for {label}")
            with stand.lock:
                item["page"] = case["result"]
                item["http"] = list(case["requests"])
            page = item["page"]
            target = ("D343_MODIFIED" if label in ("trusted", "options", "condition", "condition-precedence")
                      else "D343_ORIGINAL")
            second = "D343_MODIFIED" if label == "trusted" else "D343_ORIGINAL"
            external_gets = [e for e in item["http"] if e["method"] == "GET" and e["path"] == "/trusted-node-text/external.js"]
            if (page.get("value") != target or page.get("seen") != target or
                    page.get("second") != second or
                    page.get("order") != ["target", "next", "second", "external", "reporter", "dynamic"] or
                    page.get("forbidden") is not None or page.get("external") != "D343_ORIGINAL" or
                    page.get("dynamic") != "D343_ORIGINAL" or page.get("nonce") != "dryq343" or
                    page.get("targetText") != f"window.order343.push('target');window.value343='{target}';" or
                    page.get("secondText") != f"window.order343.push('second');window.second343='{second}';" or
                    page.get("forbiddenText") != "window.forbidden343='D343_ORIGINAL';" or
                    page.get("dynamicText") != "window.dynamic343='D343_ORIGINAL'; window.order343.push('dynamic');" or
                    len(external_gets) != 1):
                raise RuntimeError(f"Unexpected trusted node text for {label}: {page!r}, GETs={len(external_gets)}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            item["native_log"] = diagnostic_lines(profile)
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_trusted_node_text_revocation(args, stand, profile_root, probe, report):
    row = report["trusted_node_text_revocation"] = {"errors": []}
    profile = create_profile(profile_root, "trusted-node-text-revocation")
    rules = b"site.dromyuq.test##+js(trusted-rpnt, script, D343_ORIGINAL, D343_MODIFIED)\n"
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", "site.dromyuq.test");\n'
                     f'user_pref("extensions.dromyuq.trustedListSHA256", "{hashlib.sha256(rules).hexdigest()}");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "reload-probe").touch()
    (profile / "dromyuq-imported-filters.txt").write_bytes(rules)
    warm, run = stand.new_run("trusted-revoke-warm"), stand.new_run("trusted-revoke")
    case = stand.runs[run]
    case["hold_arrived"], case["hold_release"], case["first_executed"] = threading.Event(), threading.Event(), threading.Event()
    browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/xhr-abort/warm?run={warm}")
    try:
        wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
        with stand.lock:
            stand.runs[warm]["next"] = f"http://site.dromyuq.test:{stand.server_port}/trusted-node-text/revoke?run={run}"
        if not case["hold_arrived"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("Parser did not reach the blocking external script")
        if not case["first_executed"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("First parser script did not execute before trust revocation")
        (profile / "revoke-trust-1.go").touch()
        (profile / "reload-1.go").touch()
        row["reload"] = read_status_probe(browser, args.timeout, "reload-1.json")
        if row["reload"].get("detail") != "Rules reloaded.":
            raise RuntimeError(f"Trust revocation reload failed: {row['reload']!r}")
        case["hold_release"].set()
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("No post-revocation parser result")
        with stand.lock:
            row["page"] = case["result"]
            row["http"] = list(case["requests"])
        expected = {"first": "D343_MODIFIED", "second": "D343_ORIGINAL",
                    "order": ["first", "external", "second", "reporter"],
                    "firstText": "window.revokeOrder343.push('first');window.first343='D343_MODIFIED';fetch('/trusted-node-text/first'+location.search);",
                    "secondText": "window.revokeOrder343.push('second');window.second343='D343_ORIGINAL';"}
        if row["page"] != expected:
            raise RuntimeError(f"Unexpected mid-parser trust revocation: {row['page']!r}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        case["hold_release"].set()
        (profile / "reload-stop").touch()
        browser.close()
        row["graceful_exit"] = browser.graceful
        row["native_log"] = diagnostic_lines(profile)
        if not browser.graceful:
            row["errors"].append("Trust revocation browser did not quit gracefully")


def check_trusted_node_text_hash_csp(args, stand, profile_root, report):
    row = report["trusted_node_text_hash_csp"] = {"errors": []}
    profile = create_profile(profile_root, "trusted-node-text-hash-csp")
    rules = b"site.dromyuq.test##+js(trusted-rpnt, script, D343_ORIGINAL, D343_MODIFIED)\n"
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", "site.dromyuq.test");\n'
                     f'user_pref("extensions.dromyuq.trustedListSHA256", "{hashlib.sha256(rules).hexdigest()}");\n')
    stage(profile, args.xpi)
    (profile / "dromyuq-imported-filters.txt").write_bytes(rules)
    warm, run = stand.new_run("trusted-hash-warm"), stand.new_run("trusted-hash")
    browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/xhr-abort/warm?run={warm}")
    try:
        wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
        with stand.lock:
            stand.runs[warm]["next"] = f"http://site.dromyuq.test:{stand.server_port}/trusted-node-text/hash?run={run}"
        case = stand.runs[run]
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("No trusted hash CSP result")
        with stand.lock:
            row["page"] = case["result"]
            row["http"] = list(case["requests"])
        expected = {"runs": 1, "value": "D343_ORIGINAL",
                    "text": "window.hashRuns343=(window.hashRuns343||0)+1;window.hashValue343='D343_ORIGINAL';"}
        if row["page"] != expected:
            raise RuntimeError(f"Hash-authorized script changed: {row['page']!r}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        browser.close()
        row["graceful_exit"] = browser.graceful
        row["native_log"] = diagnostic_lines(profile)
        if not browser.graceful:
            row["errors"].append("Hash CSP browser did not quit gracefully")


def check_ima_resource(args, stand, profile_root, report):
    row = report["ima_resource"] = {"errors": []}
    profile = create_profile(profile_root, "ima-resource")
    stage(profile, args.xpi)
    template = "/ima-resource/{}.js$script,redirect=google-ima.js{}\n"
    rules = ("/ima-resource/canonical.js$redirect=google-ima.js,domain=127.0.0.1\n" +
             template.format("excepted", "") +
             template.format("important", ",important") +
             "@@/ima-resource/excepted.js$script\n@@/ima-resource/important.js$script\n")
    (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
    row["rules"] = rules
    warm, run = stand.new_run("ima-warm"), stand.new_run("ima-resource")
    origin = f"http://127.0.0.1:{stand.server_port}"
    browser = Browser(args.browser, profile, f"{origin}/xhr-abort/warm?run={warm}")
    try:
        wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
        with stand.lock:
            stand.runs[warm]["next"] = f"/ima-proof/page?run={run}"
        case = stand.runs[run]
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("No IMA replacement browser result")
        with stand.lock:
            row["page"] = case["result"]
            row["http"] = list(case["requests"])
        gets = Counter(e["path"] for e in row["http"] if e["method"] == "GET" and
                       e["path"].startswith("/ima-resource/"))
        if gets["/ima-resource/ad-tag"]:
            raise RuntimeError("IMA replacement requested the ad tag")
        for label in ("canonical", "excepted", "control", "important"):
            original = label in ("excepted", "control")
            item = row["page"].get(label)
            if not item or not item["loaded"] or item["original"] is not original or item["hasAPI"] is original:
                raise RuntimeError(f"Unexpected IMA resource {label}: {item!r}")
            if gets[f"/ima-resource/{label}.js"] != int(original):
                raise RuntimeError(f"Unexpected IMA origin request for {label}: {gets!r}")
            expected_events = ["loaded", "LOADED", "LOADED", "STARTED", "CONTENT_PAUSE_REQUESTED",
                               "AD_BUFFERING", "FIRST_QUARTILE", "MIDPOINT", "THIRD_QUARTILE",
                               "COMPLETE", "ALL_ADS_COMPLETED", "CONTENT_RESUME_REQUESTED"]
            if not original and (item.get("events") != expected_events or item.get("immediate") != ["loaded", "LOADED"] or
                                 item.get("errors") != [{"code": 1205, "vast": 1205, "type": "adPlayError"}] or
                                 item.get("scope") != {"called": 2, "same": True} or item.get("cancelledCalls") != 0 or
                                 item.get("versions") != ["3.764.0", "3.764.0"] or not item.get("currentAd")):
                raise RuntimeError(f"Unexpected IMA lifecycle for {label}: {item!r}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("IMA resource browser did not quit gracefully")


def check_chartbeat_resource(args, stand, profile_root, report):
    row = report["chartbeat_resource"] = {"errors": []}
    profile = create_profile(profile_root, "chartbeat-resource")
    stage(profile, args.xpi)
    template = "/chartbeat-resource/{}.js$script,redirect={}\n"
    rules = (template.format("canonical", "chartbeat.js") +
             template.format("alias", "static.chartbeat.com/chartbeat.js") +
             template.format("noop", "noop.js") +
             template.format("excepted", "chartbeat.js") +
             template.format("frozen", "chartbeat.js") + template.format("capped", "chartbeat.js") +
             "@@/chartbeat-resource/excepted.js$script\n")
    (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
    row["rules"] = rules
    warm, run = stand.new_run("chartbeat-warm"), stand.new_run("chartbeat-resource")
    origin = f"http://127.0.0.1:{stand.server_port}"
    browser = Browser(args.browser, profile, f"{origin}/xhr-abort/warm?run={warm}")
    try:
        wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
        with stand.lock:
            stand.runs[warm]["next"] = f"/chartbeat-proof/page?run={run}"
        case = stand.runs[run]
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("No Chartbeat replacement browser result")
        with stand.lock:
            row["page"] = case["result"]
            row["http"] = list(case["requests"])
        gets = Counter(e["path"] for e in row["http"]
                       if e["method"] == "GET" and e["path"].startswith("/chartbeat-resource/"))
        for label in ("canonical", "alias", "noop", "excepted", "control", "frozen", "capped"):
            stub = label in ("canonical", "alias", "frozen", "capped")
            methods = stub and label != "frozen"
            hiders_left = int(not stub or label == "capped")
            original = label in ("excepted", "control")
            expected = {"loaded": True, "original": original, "activity": methods, "virtualPage": methods,
                        "hidersLeft": hiders_left, "frozenKept": label == "frozen", "unrelated": True}
            count = gets[f"/chartbeat-resource/{label}.js"]
            if row["page"].get(label) != expected or bool(count) != original:
                raise RuntimeError(f"{label}: expected {expected!r}, got {row['page'].get(label)!r}; GETs={count}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Chartbeat resource browser did not quit gracefully")


def check_adsbygoogle_replacement(args, stand, profile_root, report, extended=True):
    row = report["adsbygoogle_replacement"] = {"scenarios": [], "errors": []}
    port = stand.server_port
    site, asset = "site.dromyuq.test", "asset.other.test"
    source_path = "/adsbygoogle-fixture/script.js"
    source = f"http://{asset}:{port}{source_path}"
    pattern = f"|{source}?"
    redirect = "redirect=googlesyndication_adsbygoogle.js"
    active = f"{pattern}$script,{redirect},domain={site}\n"
    cases = {
        "replace": (site, active),
        "array": (site, active),
        "expiry": (site, active),
        "ownership": (site, active),
        "wrong-scope": ("other.dromyuq.test", active),
        "ordinary-allow": (site, active + f"@@{pattern}$script\n"),
        "exact-exception": (site, active + f"@@{pattern}$" + redirect + "\n"),
        "broad-exception": (site, active + f"@@{pattern}$redirect-rule\n"),
        "untyped": (site, f"{pattern}$" + redirect + f",domain={site}\n"),
        "wrong-type": (site, active),
        "script-csp": (site, active),
        "frame-csp": (site, active),
    }
    unchanged = {"ad": None, "ads": None, "frame": None}
    for label, (host, rules) in cases.items():
        if not extended and label not in ("replace", "ordinary-allow", "script-csp"):
            continue
        profile = create_profile(profile_root, "adsbygoogle-replacement-" + label)
        with (profile / "user.js").open("a", encoding="utf-8") as prefs:
            prefs.write(f'user_pref("network.dns.localDomains", "{host},{asset}");\n')
        stage(profile, args.xpi)
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("adsbygoogle-replacement-" + label)
        case = stand.runs[run]
        with stand.lock:
            case["adsbygoogle_fixture"] = {"mode": label, "source": f"{source}?run={run}"}
        url = f"http://{host}:{port}/adsbygoogle-fixture/page?run={run}"
        browser = Browser(args.browser, profile, url)
        item = {"scenario": label, "host": host}
        row["scenarios"].append(item)
        active_shim = label in ("replace", "array", "expiry", "ownership", "frame-csp")
        blocks_script = label in ("exact-exception", "broad-exception", "script-csp")
        loads_original = not active_shim and not blocks_script
        try:
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError("No script replacement fixture result")
            with stand.lock:
                page = case["result"]
                item["page"] = page
                hits = [event for event in case["requests"]
                        if event["method"] == "GET" and event["path"] == source_path]
                frame_control = any(event["method"] == "GET" and event["path"] == "/adsbygoogle-fixture/frame-control"
                                    for event in case["requests"])
            item["original_gets"] = len(hits)
            item["frame_control_get"] = frame_control
            if len(hits) != int(loads_original) or page.get("original") is not (loads_original and label != "wrong-type"):
                raise RuntimeError(f"Unexpected original request or execution count: {len(hits)}, {page!r}")
            result = "fetched" if label == "wrong-type" else "error" if blocks_script else "load"
            if page.get("script") != result:
                raise RuntimeError(f"Unexpected native script event: {page!r}")
            expected_api = ({"loaded": True, "push": True, "undefinedResult": True}
                            if active_shim and label != "array" else None)
            if page.get("api") != expected_api or page.get("existingPreserved") is not (label == "array"):
                raise RuntimeError(f"Unexpected adsbygoogle global: {page!r}")
            nodes = page["nodes"]
            if nodes["existing"] != {"ad": "unchanged", "ads": "unchanged", "frame": None}:
                raise RuntimeError("An existing completed placeholder was modified")
            if label != "frame-csp":
                for name in ("initial", "inserted", "changed"):
                    node = nodes[name]
                    if label == "ownership" and name == "initial":
                        if node != {"ad": None, "ads": "loading", "frame": None}:
                            raise RuntimeError(f"Replacement continued after document adoption: {node!r}")
                        continue
                    if label == "ownership" and name == "inserted":
                        frame = node.get("frame") or {}
                        if node.get("ads") != "done" or node.get("ad") != "loading" or not frame or frame["loaded"]:
                            raise RuntimeError(f"Replacement continued after selector loss: {node!r}")
                        continue
                    if active_shim:
                        frame = node.get("frame") or {}
                        if (node.get("ad") != "filled" or node.get("ads") != "done" or frame.get("loaded") != "true" or
                                not re.fullmatch(r"aswift_[1-9]\d?", frame.get("id", "")) or
                                frame.get("name") != frame.get("id") or frame.get("local") is not True):
                            raise RuntimeError(f"Unexpected {name} placeholder: {node!r}")
                    elif node != unchanged:
                        raise RuntimeError(f"Unexpected placeholder after pass-through: {name}: {node!r}")
            if label in ("replace", "frame-csp") and frame_control is not (label == "replace"):
                raise RuntimeError(f"Unexpected native frame request with CSP mode {label}: {page!r}")
            if label == "expiry" and page.get("expired") != unchanged:
                raise RuntimeError("The observer still updates placeholders after its timeout")
            if label == "ownership" and page.get("ownership") != {"adopted": True, "deselected": True}:
                raise RuntimeError("Synchronous placeholder ownership changes were not exercised")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(f"{label}: {error}")
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser failed to exit normally")


def check_local_replacements(args, stand, profile_root, probe, report):
    row = report["local_replacements"] = {"errors": []}
    profile = create_profile(profile_root, "local-replacements")
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    port = stand.server_port
    host = "127.0.0.1"
    base = f"||{host}:{port}/replacement/"
    scoped = f",domain={host}\n"
    rules = (base + "replace.js^$rewrite=abp-resource:blank-js" + scoped +
             base + "replace.mp4^$rewrite=abp-resource:blank-mp4" + scoped +
             base + "allow.js^$redirect=noopjs" + scoped +
             "@@" + base + "allow.js^$script\n" +
             base + "dynamic-allow.js^$redirect=noop.js" + scoped +
             "/redirect(?=unsupported)/$redirect=noop.js\n" +
             base + "replace.gif^$redirect=1x1.gif" + scoped +
             base + "replace-2x2.png^$image,redirect=2x2.png,1p" + scoped +
             base + "replace-3x2.png^$redirect=3x2.png" + scoped +
             base + "replace-32x32.png^$image,redirect=32x32.png" + scoped +
             base + "allow.png^$redirect=2x2.png" + scoped +
             "@@" + base + "allow.png^$image\n" +
             base + "dynamic-allow.png^$redirect=2x2.png" + scoped +
             base + "dynamic-block.png^$redirect=2x2.png" + scoped +
             base + "wrong-party.png^$redirect=2x2.png,3p" + scoped +
             base + "wrong-scope.png^$redirect=2x2.png,domain=example.test\n" +
             base + "equal-first.png^$redirect=3x2.png" + scoped +
             base + "equal-first.png^$redirect=2x2.png" + scoped +
             base + "equal-reverse.png^$redirect=2x2.png" + scoped +
             base + "equal-reverse.png^$redirect=3x2.png" + scoped +
             base + "rule-alone.png^$image,redirect-rule=1x1.gif" + scoped +
             base + "rule-blocked.png^$image\n" +
             base + "rule-blocked.png^$image,redirect-rule=2x2.png" + scoped +
             base + "rule-allowed.png^$image\n" +
             base + "rule-allowed.png^$image,redirect-rule=2x2.png" + scoped +
             "@@" + base + "rule-allowed.png^$image\n" +
             base + "rule-except.png^$image\n" +
             base + "rule-except.png^$image,redirect-rule=1x1.gif:5" + scoped +
             base + "rule-except.png^$image,redirect-rule=2x2.png:1" + scoped +
             "@@" + base + "rule-except.png^$image,redirect-rule=1x1.gif:5" + scoped +
             base + "rule-tie.png^$image\n" +
             base + "rule-tie.png^$image,redirect-rule=1x1.gif:5" + scoped +
             base + "rule-tie.png^$image,redirect-rule=2x2.png:5" + scoped +
             base + "priority-upper-except.png^$image,redirect=1x1.gif:5" + scoped +
             base + "priority-upper-except.png^$image,redirect=2x2.png:1" + scoped +
             "@@" + base + "priority-upper-except.png^$image,redirect=1x1.gif:5" + scoped +
             base + "priority-exact.png^$image,redirect=1x1.gif:2" + scoped +
             "@@" + base + "priority-exact.png^$image,redirect-rule=1x1.gif:2" + scoped +
             base + "priority-allow.png^$image,redirect=1x1.gif:2,important" + scoped +
             "@@" + base + "priority-allow.png^$image\n" +
             base + "priority-lower.png^$image,redirect=1x1.gif:5" + scoped +
             base + "priority-lower.png^$image,redirect=2x2.png:-5,important" + scoped +
             base + "priority-important-exact.png^$image,redirect=1x1.gif:2,important" + scoped +
             "@@" + base + "priority-important-exact.png^$image,redirect=1x1.gif:2" + scoped +
             base + "priority-broad.png^$image,redirect=1x1.gif:2" + scoped +
             "@@" + base + "priority-broad.png^$image,redirect-rule" + scoped +
             base + "priority-important-broad.png^$image,redirect=1x1.gif:2,important" + scoped +
             "@@" + base + "priority-important-broad.png^$image,redirect-rule" + scoped +
             base + "priority-alone.png^$image,redirect-rule=1x1.gif:2,important" + scoped +
             base + "priority-blocked.png^$image\n" +
             base + "priority-blocked.png^$image,redirect-rule=1x1.gif:2,important" + scoped +
             base + "priority-manual.png^$image,redirect=1x1.gif:2,important" + scoped +
             base + "priority-dynamic.png^$image,redirect=1x1.gif:2,important" + scoped +
             "@@" + base + "priority-dynamic-block.png^$image\n" +
             base + "priority-dynamic-block.png^$image,redirect-rule=1x1.gif:2,important" + scoped +
             base + "unsupported-rewrite.js^$rewrite=abp-resource:blank-js,important" + scoped)
    (profile / "dromyuq-rules.txt").write_text("@@/replacement/priority-manual.png$image\n", encoding="utf-8")
    (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
    (profile / "dromyuq-dynamic-rules.txt").write_text(
        f"{host} http://{host}:{port}/replacement/dynamic-allow.js script allow\n"
        f"{host} http://{host}:{port}/replacement/dynamic-allow.png image allow\n"
        f"{host} http://{host}:{port}/replacement/priority-dynamic.png image allow\n"
        f"{host} http://{host}:{port}/replacement/priority-dynamic-block.png image block\n"
        f"{host} http://{host}:{port}/replacement/dynamic-block.png image block\n", encoding="utf-8")
    run = stand.new_run("local-replacements")
    try:
        with zipfile.ZipFile(args.xpi) as package:
            source = package.read("bootstrap.js").decode("utf-8")
        payload = re.search(r'const MEDIA_REPLACEMENT = "data:video/mp4;base64," \+(.*?);', source, re.S)
        if not payload:
            raise RuntimeError("Missing code-owned media replacement payload")
        encoded = "".join(re.findall(r'"([A-Za-z0-9+/=]+)"', payload.group(1)))
        decoded = base64.b64decode(encoded, validate=True)
        if not decoded:
            raise RuntimeError("Empty code-owned media replacement payload")
        images = re.search(r"const IMAGE_REPLACEMENTS = new Map\(\[(.*?)\n\]\);", source, re.S)
        if images is None:
            raise RuntimeError("Missing code-owned image replacements")
        image_replacements = {}
        image_assets = r'\["([^"]+)", "data:(image/(?:gif|png));base64," \+(.*?)\]'
        for token, mime, fragments in re.findall(image_assets, images.group(1), re.S):
            payload = "".join(re.findall(r'"([A-Za-z0-9+/=]+)"', fragments))
            contents = base64.b64decode(payload, validate=True)
            magic = b"GIF89a" if mime == "image/gif" else b"\x89PNG\r\n\x1a\n"
            if not contents.startswith(magic):
                raise RuntimeError(f"Incorrect packaged MIME for {token}")
            image_replacements[token] = (contents, mime)
        if set(image_replacements) != {"1x1.gif", "2x2.png", "3x2.png", "32x32.png"}:
            raise RuntimeError("Incomplete set of packaged image replacements")
        stand.runs[run].update({"replacement_media_base64": encoded, "replacement_media_bytes": decoded,
                               "replacement_images": image_replacements})
        row["media_fixture"] = {"bytes": len(decoded), "sha256": hashlib.sha256(decoded).hexdigest()}
    except (OSError, KeyError, ValueError, RuntimeError, zipfile.BadZipFile) as error:
        row["errors"].append(str(error))
        return
    browser = Browser(args.browser, profile, f"http://{host}:{port}/replacement-test?run={run}")
    try:
        dialog = read_status_probe(browser, args.timeout)
        row["status"] = dialog.get("import", {})
        if row["status"].get("imported") != "54 active rules" or row["status"].get("skipped") != "2":
            raise RuntimeError(f"Unexpected local replacement import status {dialog!r}")
        case = stand.runs[run]
        deadline = time.monotonic() + args.timeout
        while not case["ready"].wait(0.2):
            if browser.process.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError("No local replacement browser result")
        with stand.lock:
            row.update({"page": case["result"], "http": list(case["requests"])})
        allowed = {"allow.js", "dynamic-allow.js", "control.js"}
        allowed_images = {"allow.png", "dynamic-allow.png", "wrong-party.png", "wrong-scope.png", "control.png",
                          "rule-alone.png", "rule-allowed.png", "priority-alone.png", "priority-manual.png",
                          "priority-dynamic.png"}
        allowed_requests = allowed | allowed_images | {"control.mp4"}
        image_sizes = {"1x1.gif": (1, 1), "2x2.png": (2, 2), "3x2.png": (3, 2), "32x32.png": (32, 32)}
        expected_payloads = {token: {"width": width, "height": height, "transparent": True}
                             for token, (width, height) in image_sizes.items()}
        expected_images = {name: {"width": 1, "height": 1, "transparent": False} for name in allowed_images}
        replacements = {"replace.gif": "1x1.gif", "replace-2x2.png": "2x2.png", "replace-3x2.png": "3x2.png",
                        "replace-32x32.png": "32x32.png", "dynamic-block.png": "2x2.png",
                        "rule-blocked.png": "2x2.png", "priority-allow.png": "1x1.gif",
                        "priority-lower.png": "1x1.gif", "priority-important-exact.png": "1x1.gif",
                        "priority-important-broad.png": "1x1.gif", "priority-blocked.png": "1x1.gif",
                        "priority-dynamic-block.png": "1x1.gif"}
        for name, token in replacements.items():
            width, height = image_sizes[token]
            expected_images[name] = {"width": width, "height": height, "tainted": True}
        for name in ("equal-first.png", "equal-reverse.png", "rule-except.png", "rule-tie.png",
                     "priority-upper-except.png", "priority-exact.png", "priority-broad.png"):
            expected_images[name] = {"loadError": True}
        expected = {"replacement": True, "exception": True, "dynamic": True, "control": True,
                    "video": {"width": 32, "height": 32, "duration": 1},
                    "videoControl": {"width": 32, "height": 32, "duration": 1},
                    "videoDirect": {"width": 32, "height": 32, "duration": 1},
                    "marks": {name: True for name in allowed}, "images": expected_images,
                    "imagePayloads": expected_payloads}
        seen = Counter(event["path"].rsplit("/", 1)[-1] for event in row["http"]
                       if event["method"] == "GET" and event["path"].startswith("/replacement/"))
        if row["page"] != expected or set(seen) != allowed_requests or any(count < 1 for count in seen.values()):
            raise RuntimeError(f"Unexpected local replacement result {row['page']!r}, requests {dict(seen)!r}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        with stand.lock:
            row.setdefault("http", list(stand.runs[run]["requests"]))
            row.setdefault("page", stand.runs[run]["result"])
        row["native_log"] = diagnostic_lines(profile)
        try:
            (profile / "import-stop").touch()
            done = read_status_probe(browser, 2, "import-done.json")
            if "error" in done:
                row["errors"].append(str(done["error"]))
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append(browser.close_message)


def check_scoped_request_types(args, stand, profile_root, report):
    row = report["scoped_request_types"] = {"scenarios": [], "errors": []}
    allowed_host = "control.test"
    filtered_host = "scope.test"
    target_host = "asset.scope-only.test"
    network_rule = f"$xmlhttprequest,third-party,domain={filtered_host}\n"
    rules = (network_rule + f"@@$generichide,domain={filtered_host}\n"
             "##.scope-only-generic\n")
    port = stand.server_port
    for host in (filtered_host, allowed_host):
        profile = create_profile(profile_root, "scope-only-" + host)
        stage(profile, args.xpi)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host},{target_host}");\n')
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("scope-only-" + host)
        origin = f"http://{host}:{port}"
        page_url = f"{origin}/scope-only-test?run={run}"
        query = f"/scope-only/asset?run={run}&kind="
        item = {"host": host, "oracle": {"origin": page_url, "rules": network_rule, "requests": [
            {"name": "same", "url": f"{origin}{query}same"},
            {"name": "cross", "url": f"http://{target_host}:{port}{query}cross"},
        ]}}
        row["scenarios"].append(item)
        browser = Browser(args.browser, profile, page_url)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No scope-only browser result for {host}")
            with stand.lock:
                observed = [parse_qs(event["query"])["kind"][0] for event in case["requests"]
                            if event["method"] == "GET" and event["path"] == "/scope-only/asset"]
                item.update({"page": case["result"], "http": list(case["requests"]),
                             "requested": sorted(observed)})
            filtered = host == filtered_host
            expected = {"same": True, "cross": not filtered, "genericHidden": not filtered}
            if item["page"] != expected or Counter(observed) != Counter(
                    name for name in ("same", "cross") if expected[name]):
                raise RuntimeError(f"{host}: unexpected scope-only result {item['page']!r}, requests {observed!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{host}: {browser.close_message}")


def check_other_resource(args, stand, profile_root, report):
    row = report["other_resource"] = {"scenarios": [], "errors": []}
    pattern = "/other-resource/asset?"
    block = pattern + "*$other\n"
    cases = (
        ("baseline", "", {"fetch", "prefetch"}),
        ("other-block", block, {"fetch"}),
        ("other-exception", block + "@@" + pattern + "*kind=prefetch$other\n", {"fetch", "prefetch"}),
    )
    for label, rules, expected in cases:
        profile = create_profile(profile_root, "other-resource-" + label)
        stage(profile, args.xpi)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.prefetch-next", true);\n')
        if rules:
            (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run("other-resource-" + label)
        origin = f"http://127.0.0.1:{stand.server_port}/other-resource-test?run={run}"
        browser = Browser(args.browser, profile, origin)
        item = {"scenario": label, "pid": browser.process.pid}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No other resource page result for {label}")
            with stand.lock:
                observed = {parse_qs(event["query"])["kind"][0] for event in case["requests"]
                            if event["method"] == "GET" and event["path"] == "/other-resource/asset"}
            item.update({"requested": sorted(observed), "native_log": diagnostic_lines(profile)})
            if observed != expected:
                raise RuntimeError(f"{label}: expected {sorted(expected)} GETs, found {sorted(observed)}")
            if rules:
                decision = 1 if label == "other-block" else 2
                expected_trace = f"match type=1 status=0 decision={decision} line={decision}"
                if expected_trace not in item["native_log"]:
                    raise RuntimeError(f"{label}: missing TYPE_OTHER trace {expected_trace}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: {browser.close_message}")


def check_websocket_resource(args, stand, profile_root, report):
    row = report["websocket_resource"] = {"scenarios": [], "errors": []}
    for label in ("baseline", "anchored-block", "patternless-block", "scoped-exception", "dynamic-block", "dynamic-allow"):
        profile = create_profile(profile_root, "websocket-" + label)
        stage(profile, args.xpi)
        run = stand.new_run("websocket-" + label)
        origin = f"http://127.0.0.1:{stand.server_port}/websocket-resource-test?run={run}"
        asset = f"127.0.0.1:{stand.server_port}/websocket-resource/asset?run={run}&kind="
        static_block = f"|ws://127.0.0.1:{stand.server_port}/websocket-resource/asset?*$websocket\n"
        rules = {
            "baseline": "",
            "anchored-block": static_block,
            "patternless-block": "$websocket,domain=127.0.0.1\n",
            "scoped-exception": "$websocket,domain=127.0.0.1\n@@$websocket,domain=127.0.0.1\n",
            "dynamic-block": "",
            "dynamic-allow": static_block,
        }[label]
        dynamic = ""
        if label in ("dynamic-block", "dynamic-allow"):
            action = label.removeprefix("dynamic-")
            dynamic = f"127.0.0.1 ws://{asset} websocket {action}\n"
            (profile / "dromyuq-dynamic-rules.txt").write_text(dynamic, encoding="utf-8")
        if rules:
            (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        browser = Browser(args.browser, profile, origin)
        item = {"scenario": label, "pid": browser.process.pid, "oracle": {
            "rules": rules, "dynamic": dynamic, "origin": origin, "requests": [
                {"name": "socket", "url": "ws://" + asset + "socket", "type": "websocket"},
                {"name": "fetch", "url": "http://" + asset + "fetch", "type": "xmlhttprequest"},
            ]}}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No WebSocket page result for {label}")
            with stand.lock:
                events = list(case["requests"])
            actual = {parse_qs(event["query"])["kind"][0] for event in events
                      if event["method"] == "GET" and event["path"] == "/websocket-resource/asset"}
            expected = {"fetch"} if label in ("anchored-block", "patternless-block", "dynamic-block") else {"socket", "fetch"}
            item.update({"http": events, "native_log": diagnostic_lines(profile),
                         "page": case["result"], "requested": sorted(actual)})
            if actual != expected:
                raise RuntimeError(f"{label}: expected {sorted(expected)} GETs, found {sorted(actual)}")
            page = item["page"]
            socket_allowed = "socket" in expected
            if not isinstance(page, dict) or page.get("opened") is not socket_allowed:
                raise RuntimeError(f"{label}: unexpected WebSocket handshake result {page!r}")
            if page.get("failed") is not (not socket_allowed):
                raise RuntimeError(f"{label}: unexpected WebSocket error state {page!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: {browser.close_message}")


def check_ping_resource(args, stand, profile_root, report):
    row = report["ping_resource"] = {"scenarios": [], "errors": []}
    rule = "/ping-resource/asset?"
    cases = (
        ("baseline", "", {"ping", "beacon", "fetch"}, True),
        ("default-beacon", "", {"beacon", "fetch"}, False),
        ("ping-block", rule + "*$ping\n", {"fetch"}, True),
        ("beacon-exception", rule + "*$beacon\n@@" + rule + "*kind=beacon$ping,domain=127.0.0.1\n",
         {"beacon", "fetch"}, True),
        ("negated-ping", rule + "*$~ping\n", {"ping", "beacon"}, True),
    )
    types = {"ping": "ping", "beacon": "beacon", "fetch": "xmlhttprequest"}
    for label, rules, expected, enabled in cases:
        profile = create_profile(profile_root, "ping-" + label)
        stage(profile, args.xpi)
        if rules:
            (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        if enabled:
            with (profile / "user.js").open("a", encoding="utf-8") as output:
                output.write('\nuser_pref("browser.send_pings", true);\n')
        run = stand.new_run("ping-" + label)
        url = f"http://127.0.0.1:{stand.server_port}/ping-resource-test?run={run}"
        asset = f"http://127.0.0.1:{stand.server_port}/ping-resource/asset?run={run}&kind="
        browser = Browser(args.browser, profile, url)
        names = types if enabled else {name: kind for name, kind in types.items() if name != "ping"}
        oracle = {"rules": rules, "origin": url,
                  "requests": [{"name": name, "url": asset + name, "type": kind} for name, kind in names.items()]}
        item = {"scenario": label, "pid": browser.process.pid, "oracle": oracle}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No ping resource page result for {label}")
            time.sleep(0.5)
            with stand.lock:
                events = list(case["requests"])
            actual = {parse_qs(event["query"])["kind"][0] for event in events
                      if event["method"] == "POST" and event["path"] == "/ping-resource/asset"}
            item.update({"http": events, "native_log": diagnostic_lines(profile), "requested": sorted(actual)})
            if actual != expected:
                raise RuntimeError(f"{label}: expected {sorted(expected)} POSTs, found {sorted(actual)}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: {browser.close_message}")


def check_object_resource(args, stand, profile_root, report):
    row = report["object_resource"] = {"scenarios": [], "errors": []}
    rule = "/object-resource/asset?"
    cases = (
        ("baseline", "", {"object", "embed", "image", "frame"}),
        ("object-with-exception", rule + "*$object\n@@" + rule + "*kind=embed$object-subrequest\n",
         {"embed", "image", "frame"}),
        ("negated-object", rule + "*$~object\n", {"object", "embed"}),
    )
    request_types = {"object": "object", "embed": "object", "image": "image", "frame": "sub_frame"}
    for label, rules, expected in cases:
        profile = create_profile(profile_root, label)
        stage(profile, args.xpi)
        if rules:
            (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        run = stand.new_run(label)
        url = f"http://127.0.0.1:{stand.server_port}/object-resource-test?run={run}"
        browser = Browser(args.browser, profile, url)
        asset = f"http://127.0.0.1:{stand.server_port}/object-resource/asset?run={run}&kind="
        oracle = {"rules": rules, "origin": url,
                  "requests": [{"name": kind, "url": asset + kind, "type": request_type}
                               for kind, request_type in request_types.items()]}
        item = {"scenario": label, "pid": browser.process.pid, "oracle": oracle}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No object resource page result for {label}")
            with stand.lock:
                events = list(case["requests"])
            actual = {parse_qs(event["query"])["kind"][0] for event in events
                      if event["method"] == "GET" and event["path"] == "/object-resource/asset"}
            native = diagnostic_lines(profile)
            item.update({"http": events, "native_log": native, "requested": sorted(actual)})
            if actual != expected:
                raise RuntimeError(f"{label}: expected {sorted(expected)} GETs, found {sorted(actual)}")
            if label == "object-with-exception" and any(
                    witness not in native for witness in
                    ("match type=5 status=0 decision=1 line=1", "match type=5 status=0 decision=2 line=2")):
                raise RuntimeError("Object block or typed exception did not reach the native matcher")
            if label == "negated-object" and any(
                    witness not in native for witness in
                    ("match type=3 status=0 decision=1 line=1", "match type=7 status=0 decision=1 line=1")):
                raise RuntimeError("Negated object rule did not block both control resource types")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: {browser.close_message}")


def check_media_resource(args, stand, profile_root, probe, report):
    row = {"scenario": "media-resource", "scenarios": [], "errors": []}
    report["media_resource"] = row
    port = stand.server_port
    static_base = f"||127.0.0.1:{port}/media-resource/match"
    target = f"http://127.0.0.1:{port}/media-resource/match"
    cases = (
        ("baseline", "", "", set()),
        ("media-block", static_base + "^$media\n", "", {"match", "exception"}),
        ("media-exception", static_base + "^$media\n@@" + static_base +
         "?kind=exception^$media\n", "", {"match"}),
        ("media-negated", static_base + "^$~media\n", "", {"script"}),
        ("dynamic-media", "", f"127.0.0.1 {target} media block\n", {"match", "exception"}),
    )
    for label, imported, dynamic, blocked in cases:
        profile = create_profile(profile_root, "media-" + label)
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "import-probe").touch()
        if imported:
            (profile / "dromyuq-imported-filters.txt").write_text(imported, encoding="utf-8")
        if dynamic:
            (profile / "dromyuq-dynamic-rules.txt").write_text(dynamic, encoding="utf-8")
        run = stand.new_run("media-" + label)
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{port}/media-resource-test?run={run}")
        item = {"scenario": label, "pid": browser.process.pid, "errors": []}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            if "error" in status:
                raise RuntimeError(status["error"])
            item["status"] = status
            expected_count = imported.count("\n")
            expected_import = f"{expected_count} active rule{'s' if expected_count != 1 else ''}" if imported else "None"
            if status["import"]["imported"] != expected_import:
                raise RuntimeError(f"Unexpected media import status: {status!r}")
            if dynamic and status["snapshots"][0]["dynamicRules"] != "Loaded":
                raise RuntimeError(f"Dynamic media rules did not load: {status!r}")
            case = stand.runs[run]
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No media page result for {label}")
            with stand.lock:
                events = list(case["requests"])
            gets = Counter(parse_qs(event["query"]).get("kind", [""])[0] for event in events
                           if event["method"] == "GET" and event["path"].startswith("/media-resource/"))
            for name in ("match", "exception", "control", "script"):
                allowed = name not in blocked
                marker = case["result"].get(name, {})
                if bool(gets[name]) is not allowed or marker.get("loaded") is not allowed:
                    raise RuntimeError(f"{label}/{name}: unexpected GET or load: {marker!r}, GETs={gets[name]}")
                if name == "script":
                    if marker.get("executed") is not allowed:
                        raise RuntimeError(f"{label}: unexpected script execution")
                elif marker.get("duration") is not allowed or (allowed and marker.get("readyState", 0) < 2):
                    raise RuntimeError(f"{label}/{name}: audio metadata or loaded data differs: {marker!r}")
            if (sum(event["method"] == "POST" and event["path"] == "/result" for event in events) != 1 or
                    any(event["status"] != 200 or event["bytes"] == 0 for event in events)):
                raise RuntimeError(f"{label}: unexpected HTTP response")
            item.update({"get_counts": dict(gets), "http": events, "page": case["result"],
                         "native_log": diagnostic_lines(profile)})
        except (OSError, RuntimeError, KeyError) as error:
            item["errors"].append(str(error))
        finally:
            try:
                (profile / "import-stop").touch()
                done = read_status_probe(browser, 2, "import-done.json")
                if "error" in done:
                    item["errors"].append(done["error"])
            except (OSError, RuntimeError) as error:
                item["errors"].append(str(error))
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                item["errors"].append("Browser did not exit normally")
            row["errors"].extend(item["errors"])


def check_resource_types(args, stand, profile_root, probe, report):
    profile = create_profile(profile_root, "resource-types")
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    port = stand.server_port
    rules = (f"||127.0.0.1:{port}/resource-type/blocked-$css,xhr,~script\n"
             f"||127.0.0.1:{port}/resource-type/negative-data^$~script,~css\n"
             f"||127.0.0.1:{port}/resource-type/control-data^$script,css,xhr,~script\n")
    (profile / "import-1.txt").write_text(rules, encoding="utf-8")
    row = {"scenario": "resource-type-filter", "scenarios": [], "errors": []}
    report["resource_type_filter"] = row
    cases = (
        ("cssBlocked", "blocked-css", "stylesheet"), ("cssControl", "control-css", "stylesheet"),
        ("xhrBlocked", "blocked-data", "xmlhttprequest"), ("xhrControl", "control-data", "xmlhttprequest"),
        ("fetchBlocked", "blocked-data", "xmlhttprequest"), ("fetchControl", "control-data", "xmlhttprequest"),
        ("scriptControl", "blocked-data", "script"), ("scriptNegativeControl", "negative-data", "script"),
        ("xhrNegativeBlocked", "negative-data", "xmlhttprequest"),
    )

    def page_url(run):
        return f"http://127.0.0.1:{port}/resource-type-test?run={run}"

    def check(browser, run, imported, offset):
        case = stand.runs[run]
        deadline = time.monotonic() + args.timeout
        while not case["ready"].wait(0.2):
            if browser.process.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError("No resource-type page result")
        with stand.lock:
            events = list(case["requests"])
        gets = Counter((event["path"], parse_qs(event["query"]).get("kind", [""])[0])
                       for event in events if event["method"] == "GET")
        wanted = Counter({("/resource-type-test", ""): 1,
                          ("/resource-type/control-css", "cssControl"): 1,
                          ("/resource-type/control-data", "xhrControl"): 1,
                          ("/resource-type/control-data", "fetchControl"): 1,
                          ("/resource-type/blocked-data", "scriptControl"): 1,
                          ("/resource-type/negative-data", "scriptNegativeControl"): 1})
        if not imported:
            wanted.update({("/resource-type/blocked-css", "cssBlocked"): 1,
                           ("/resource-type/blocked-data", "xhrBlocked"): 1,
                           ("/resource-type/blocked-data", "fetchBlocked"): 1,
                           ("/resource-type/negative-data", "xhrNegativeBlocked"): 1})
        if gets != wanted:
            raise RuntimeError(f"Unexpected resource-type GETs: {dict(gets)!r}")
        if (sum(event["method"] == "POST" and event["path"] == "/result" for event in events) != 1 or
                any(event["status"] != 200 or event["bytes"] == 0 for event in events)):
            raise RuntimeError("Unexpected resource-type response")
        markers = case["result"]
        expected = {"cssBlocked": not imported, "cssControl": True,
                    "xhrBlocked": not imported, "xhrControl": True,
                    "fetchBlocked": not imported, "fetchControl": True,
                    "scriptControl": True, "scriptNegativeControl": True,
                    "xhrNegativeBlocked": not imported, "blockedWeight": "400" if imported else "700",
                    "controlWeight": "700"}
        if markers != expected:
            raise RuntimeError(f"Unexpected resource-type effects: {markers!r}")
        native = diagnostic_lines(profile)[offset:]
        decisions = Counter(tuple(map(int, match.groups())) for line in native
                            if (match := re.fullmatch(
                                r"match type=(\d+) status=(-?\d+) decision=(\d+) line=(\d+)", line)))
        normalized = Counter()
        for (resource_type, status, decision, line), count in decisions.items():
            # Pale Moon can request tab icons independently of the fixture.
            if (resource_type, status, decision, line) == (3, 0, 0, 0):
                continue
            normalized[(11 if resource_type == 20 else resource_type, status, decision, line)] += count
        wanted_native = Counter({(2, 0, 0, 0): 2})
        if imported:
            wanted_native.update({(4, 0, 0, 0): 1, (4, 0, 1, 1): 1,
                                  (11, 0, 0, 0): 2, (11, 0, 1, 1): 2, (11, 0, 1, 2): 1})
        xhr_missing = imported and any(decisions[(11, 0, decision, line)] < 1
                                       for decision, line in ((0, 0), (1, 1), (1, 2)))
        if normalized != wanted_native or xhr_missing or "channel error" in native:
            raise RuntimeError(f"Unexpected resource-type native decisions: {dict(decisions)!r}")
        row["scenarios"].append({"scenario": "after-import" if imported else "baseline",
                                 "run": run, "pid": browser.process.pid,
                                 "get_counts": [{"path": path, "kind": kind, "count": count}
                                                for (path, kind), count in sorted(gets.items())],
                                 "page": markers, "native_log": native, "errors": []})

    initial = stand.new_run("resource-types-before")
    browser = Browser(args.browser, profile, page_url(initial))
    row["pid"] = browser.process.pid
    try:
        status = read_status_probe(browser, args.timeout)
        if "error" in status:
            raise RuntimeError(status["error"])
        check(browser, initial, False, 0)
        (profile / "import-1.go").touch()
        row["status"] = read_status_probe(browser, args.timeout, "import-1.json")
        if row["status"]["imported"] != "2 active rules" or row["status"]["skipped"] != "1":
            raise RuntimeError(f"Unexpected resource-type import status: {row['status']!r}")
        offset = len(diagnostic_lines(profile))
        following = stand.new_run("resource-types-after")
        with stand.lock:
            stand.runs[initial]["next"] = page_url(following)
        check(browser, following, True, offset)
        row["oracle"] = {"rules": rules, "origin": page_url(following), "requests": [
            {"name": name, "url": f"http://127.0.0.1:{port}/resource-type/{path}?run={following}&kind={name}",
             "type": resource} for name, path, resource in cases
        ]}
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        try:
            (profile / "import-stop").touch()
            done = read_status_probe(browser, 2, "import-done.json")
            if "error" in done:
                row["errors"].append(done["error"])
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")


def check_stylesheet_exclusion(args, stand, profile_root, probe, report):
    # Both aliases are redirected to localhost only in the disposable profile.
    profile = create_profile(profile_root, "stylesheet-exclusion")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", '
                     '"script.dromyuq.test,page.other.test");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    (profile / "import-1.txt").write_text(
        "! Original test fixture\n[Adblock Plus 2.0]\n"
        "-ad-manager/$~stylesheet\n||ads.test^$redirect=unsupported-fixture-token\n", encoding="utf-8")
    row = {"scenario": "stylesheet-exclusion-filter", "scenarios": [], "errors": []}
    report["stylesheet_exclusion_filter"] = row

    def page_url(run):
        return f"http://page.other.test:{stand.server_port}/page-ad-manager/view?run={run}"

    def check(browser, run, label, imported, offset):
        case = stand.runs[run]
        deadline = time.monotonic() + args.timeout
        while not case["ready"].wait(0.2):
            if browser.process.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError(f"No stylesheet exclusion result for {label}")
        with stand.lock:
            events = list(case["requests"])
        gets = Counter(event["path"] for event in events if event["method"] == "GET")
        wanted = Counter({"/page-ad-manager/view": 1, "/asset-ad-manager/style.css": 1,
                          "/stylesheet-control.js": 1})
        if not imported:
            wanted.update({"/asset-ad-manager/script.js": 1,
                           "/asset-ad-manager/pixel.png": 1, "/asset-ad-manager/frame": 1})
        if gets != wanted:
            raise RuntimeError(f"{label}: expected HTTP {dict(wanted)}, got {dict(gets)}")
        if sum(event["method"] == "POST" and event["path"] == "/result" for event in events) != 1:
            raise RuntimeError(f"{label}: expected one page report")
        for event in events:
            if event["status"] != 200 or event["bytes"] == 0:
                raise RuntimeError(f"{label}: an observed response failed")
            host = "page.other.test" if event["path"] in ("/page-ad-manager/view", "/result") else "script.dromyuq.test"
            if event["host"] != f"{host}:{stand.server_port}":
                raise RuntimeError(f"{label}: unexpected origin in the HTTP log")

        markers = case["result"]
        expected_script = {"loaded": not imported, "executed": not imported}
        expected_image = {"loaded": not imported, "width": 0 if imported else 1,
                          "height": 0 if imported else 1}
        if (markers.get("document") is not True or markers.get("frame") is not (not imported) or
                markers.get("script") != expected_script or markers.get("image") != expected_image or
                markers.get("control") != {"loaded": True, "executed": True} or
                markers.get("stylesheet") != {"loaded": True, "color": "rgb(17, 34, 51)"}):
            raise RuntimeError(f"{label}: unexpected stylesheet or resource markers: {markers!r}")
        native = diagnostic_lines(profile)[offset:]
        decisions = Counter(tuple(map(int, match.groups())) for line in native
                            if (match := re.fullmatch(
                                r"match type=(\d+) status=(-?\d+) decision=(\d+) line=(\d+)", line)))
        if imported:
            wanted_native = Counter({(2, 0, 0, 0): 1, (2, 0, 1, 3): 1,
                                     (3, 0, 1, 3): 1, (7, 0, 1, 3): 1})
        else:
            wanted_native = Counter({(2, 0, 0, 0): 2, (3, 0, 0, 0): 1})
        if decisions != wanted_native or "channel error" in native:
            raise RuntimeError(f"{label}: unexpected native decisions {dict(decisions)}")
        row["scenarios"].append({"scenario": label, "run": run, "pid": browser.process.pid,
                                 "document_host": "page.other.test", "resource_host": "script.dromyuq.test",
                                 "get_counts": dict(gets), "page": markers,
                                 "native_log": native, "errors": []})
        print(f"Stylesheet exclusion {label}: passed", flush=True)

    initial = stand.new_run("stylesheet-before-import")
    browser = Browser(args.browser, profile, page_url(initial))
    row["pid"] = browser.process.pid
    try:
        dialog = read_status_probe(browser, args.timeout)
        if "error" in dialog:
            raise RuntimeError(dialog["error"])
        check(browser, initial, "stylesheet-before-import", False, 0)
        (profile / "import-1.go").touch()
        imported = read_status_probe(browser, args.timeout, "import-1.json")
        row["status"] = imported
        if imported["imported"] != "1 active rule" or imported["skipped"] != "1":
            raise RuntimeError(f"Unexpected stylesheet exclusion import status: {imported!r}")
        exported = (profile / "import-report-1.txt").read_text(encoding="utf-8")
        if "Compatible: 1" not in exported or "Line 4: Unsupported rule syntax or options" not in exported:
            raise RuntimeError("The unsupported stylesheet fixture rule was not reported")
        row["report"] = exported
        offset = len(diagnostic_lines(profile))
        following = stand.new_run("stylesheet-after-import")
        with stand.lock:
            stand.runs[initial]["next"] = page_url(following)
        check(browser, following, "stylesheet-after-import", True, offset)
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        try:
            (profile / "import-stop").touch()
            done = read_status_probe(browser, 2, "import-done.json")
            if "error" in done:
                row["errors"].append(done["error"])
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")
    if row["errors"]:
        print("Stylesheet exclusion: " + "; ".join(row["errors"]), flush=True)


def check_subdocument_filter(args, stand, profile_root, probe, report):
    # Test aliases resolve to 127.0.0.1 only inside the disposable profile.
    profile = create_profile(profile_root, "subdocument")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", '
                     '"page.dromyuq.test,script.dromyuq.test,page.other.test");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    (profile / "import-1.txt").write_text(
        "! Original test fixture\n[Adblock Plus 2.0]\n"
        "&subaffid=%$subdocument,third-party\n||ads.test^$redirect=unsupported-fixture-token\n"
        "&outeronly=%$subdocument\n",
        encoding="utf-8")
    row = {"scenario": "third-party-subdocument-filter", "scenarios": [], "errors": []}
    report["subdocument_filter"] = row

    def page_url(run, host):
        # A matching URL on the document itself must remain navigable.
        return (f"http://{host}:{stand.server_port}/frame-test?run={run}"
                "&subaffid=%25fixture&outeronly=%25fixture")

    def check(browser, run, label, page_host, blocked, offset, imported):
        case = stand.runs[run]
        deadline = time.monotonic() + args.timeout
        while not case["ready"].wait(0.2):
            if browser.process.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError(f"No subdocument page result for {label}")
        with stand.lock:
            events = list(case["requests"])
        gets = Counter(event["path"] for event in events if event["method"] == "GET")
        wanted = Counter({"/frame-test": 1, "/frame-control": 1,
                          "/frame-script.js": 1, "/frame-pixel.png": 1})
        if not blocked:
            wanted["/frame-match"] = 1
        if gets != wanted:
            raise RuntimeError(f"{label}: expected HTTP {dict(wanted)}, got {dict(gets)}")
        if sum(event["method"] == "POST" and event["path"] == "/result" for event in events) != 1:
            raise RuntimeError(f"{label}: expected one page report")
        for event in events:
            if event["status"] != 200 or event["bytes"] == 0:
                raise RuntimeError(f"{label}: an observed response failed")
            host = page_host if event["path"] in ("/frame-test", "/result") else "script.dromyuq.test"
            if event["host"] != f"{host}:{stand.server_port}":
                raise RuntimeError(f"{label}: unexpected origin in the HTTP log")
            if event["path"] in ("/frame-test", "/frame-script.js", "/frame-pixel.png", "/frame-match"):
                if "&subaffid=%25fixture" not in event["query"]:
                    raise RuntimeError(f"{label}: missing matching URL parameter")
            if event["path"] == "/frame-test" and "&outeronly=%25fixture" not in event["query"]:
                raise RuntimeError(f"{label}: missing top-level sentinel parameter")

        markers = case["result"]
        if (markers.get("document") is not True or
                markers.get("frames") != {"match": not blocked, "control": True} or
                markers.get("script") != {"loaded": True, "executed": True} or
                markers.get("image") != {"loaded": True, "width": 1, "height": 1}):
            raise RuntimeError(f"{label}: unexpected page, child frame or resource markers: {markers!r}")
        native = diagnostic_lines(profile)[offset:]
        decisions = Counter(tuple(map(int, match.groups())) for line in native
                            if (match := re.fullmatch(
                                r"match type=(\d+) status=(-?\d+) decision=(\d+) line=(\d+)", line)))
        wanted_native = Counter({(2, 0, 0, 0): 1, (3, 0, 0, 0): 1})
        if imported:
            wanted_native[(7, 0, 0, 0)] = 1 if blocked else 2
            if blocked:
                wanted_native[(7, 0, 1, 3)] = 1
        if decisions != wanted_native or "channel error" in native:
            raise RuntimeError(f"{label}: unexpected native decisions {dict(decisions)}")
        row["scenarios"].append({"scenario": label, "run": run, "pid": browser.process.pid,
                                 "document_host": page_host, "subdocument_host": "script.dromyuq.test",
                                 "get_counts": dict(gets), "page": markers,
                                 "native_log": native, "errors": []})
        print(f"Subdocument filter {label}: passed", flush=True)

    def advance(browser, current, label, host, blocked):
        offset = len(diagnostic_lines(profile))
        following = stand.new_run(label)
        with stand.lock:
            stand.runs[current]["next"] = page_url(following, host)
        check(browser, following, label, host, blocked, offset, True)
        return following

    initial = stand.new_run("subdocument-before-import")
    browser = Browser(args.browser, profile, page_url(initial, "page.other.test"))
    row["pid"] = browser.process.pid
    try:
        dialog = read_status_probe(browser, args.timeout)
        if "error" in dialog:
            raise RuntimeError(dialog["error"])
        check(browser, initial, "subdocument-before-import", "page.other.test", False, 0, False)
        (profile / "import-1.go").touch()
        imported = read_status_probe(browser, args.timeout, "import-1.json")
        row["status"] = imported
        if imported["imported"] != "2 active rules" or imported["skipped"] != "1":
            raise RuntimeError(f"Unexpected subdocument import status: {imported!r}")
        exported = (profile / "import-report-1.txt").read_text(encoding="utf-8")
        if "Compatible: 2" not in exported or "Line 4: Unsupported rule syntax or options" not in exported:
            raise RuntimeError("The unsupported subdocument fixture rule was not reported")
        row["report"] = exported
        cross = advance(browser, initial, "different-base-domain-frame", "page.other.test", True)
        advance(browser, cross, "same-base-domain-frame", "page.dromyuq.test", False)
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        try:
            (profile / "import-stop").touch()
            done = read_status_probe(browser, 2, "import-done.json")
            if "error" in done:
                row["errors"].append(done["error"])
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")
    if row["errors"]:
        print("Subdocument filter: " + "; ".join(row["errors"]), flush=True)


def check_party_filter(args, stand, profile_root, probe, report):
    # Both base domains are resolved to loopback by this disposable profile.
    # The source rule is an original fixture with the exact EasyList pattern.
    profile = create_profile(profile_root, "third-party")
    prefs = profile / "user.js"
    with prefs.open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", '
                     '"page.dromyuq.test,script.dromyuq.test,page.other.test");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    (profile / "import-1.txt").write_text(
        "! Original test fixture\n[Adblock Plus 2.0]\n"
        "&rb=&uuid=$third-party\n||ads.test^$redirect=unsupported-fixture-token\n", encoding="utf-8")
    row = {"scenario": "third-party-query-filter", "scenarios": [], "errors": []}
    report["party_filter"] = row

    def page_url(run, host):
        return f"http://{host}:{stand.server_port}/party-test?run={run}"

    def check(browser, run, label, page_host, blocked, offset):
        case = stand.runs[run]
        deadline = time.monotonic() + args.timeout
        while not case["ready"].wait(0.2):
            if browser.process.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError(f"No third-party page result for {label}")
        with stand.lock:
            events = list(case["requests"])
        gets = Counter(event["path"] for event in events if event["method"] == "GET")
        wanted = Counter({"/party-test": 1, "/party-missing.js": 1, "/party-near.js": 1})
        if not blocked:
            wanted["/party-match.js"] = 1
            wanted["/party-uppercase.js"] = 1
        if gets != wanted:
            raise RuntimeError(f"{label}: expected HTTP {dict(wanted)}, got {dict(gets)}")
        for event in events:
            if event["status"] != 200 or event["bytes"] == 0:
                raise RuntimeError(f"{label}: an observed response failed")
            expected_host = page_host if event["path"] in ("/party-test", "/result") else "script.dromyuq.test"
            if event["host"] != f"{expected_host}:{stand.server_port}":
                raise RuntimeError(f"{label}: unexpected origin in the HTTP log")
        if sum(event["method"] == "POST" and event["path"] == "/result" for event in events) != 1:
            raise RuntimeError(f"{label}: expected one page report")
        for name in PARTY_NAMES:
            allowed = name not in ("match", "uppercase") or not blocked
            marker = case["result"].get(name, {})
            if marker.get("loaded") is not allowed or marker.get("executed") is not allowed:
                raise RuntimeError(f"{label}: unexpected loading or execution of {name}")
        native = diagnostic_lines(profile)[offset:]
        decisions = Counter(tuple(map(int, match.groups())) for line in native
                            if (match := re.fullmatch(
                                r"match type=(\d+) status=(-?\d+) decision=(\d+) line=(\d+)", line)))
        wanted_native = Counter({(2, 0, 0, 0): 2 if blocked else 4})
        if blocked:
            wanted_native[(2, 0, 1, 3)] = 2
        if decisions != wanted_native or "channel error" in native:
            raise RuntimeError(f"{label}: unexpected native decisions {dict(decisions)}")
        row["scenarios"].append({"scenario": label, "run": run, "pid": browser.process.pid,
                                 "document_host": page_host, "script_host": "script.dromyuq.test",
                                 "get_counts": dict(gets), "page": case["result"],
                                 "native_log": native, "errors": []})
        print(f"Third-party filter {label}: passed", flush=True)

    def advance(browser, current, label, host, blocked):
        offset = len(diagnostic_lines(profile))
        following = stand.new_run(label)
        with stand.lock:
            stand.runs[current]["next"] = page_url(following, host)
        check(browser, following, label, host, blocked, offset)
        return following

    initial = stand.new_run("third-party-before-import")
    browser = Browser(args.browser, profile, page_url(initial, "page.other.test"))
    row["pid"] = browser.process.pid
    try:
        dialog = read_status_probe(browser, args.timeout)
        if "error" in dialog:
            raise RuntimeError(dialog["error"])
        check(browser, initial, "third-party-before-import", "page.other.test", False, 0)
        (profile / "import-1.go").touch()
        imported = read_status_probe(browser, args.timeout, "import-1.json")
        row["status"] = imported
        if imported["imported"] != "1 active rule" or imported["skipped"] != "1":
            raise RuntimeError(f"Unexpected third-party import status: {imported!r}")
        exported = (profile / "import-report-1.txt").read_text(encoding="utf-8")
        if "Compatible: 1" not in exported or "Line 4: Unsupported rule syntax or options" not in exported:
            raise RuntimeError("The unsupported third-party fixture rule was not reported")
        row["report"] = exported
        cross = advance(browser, initial, "different-base-domain", "page.other.test", True)
        same = advance(browser, cross, "same-base-domain", "page.dromyuq.test", False)
        advance(browser, same, "different-base-domain-again", "page.other.test", True)
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        try:
            (profile / "import-stop").touch()
            done = read_status_probe(browser, 2, "import-done.json")
            if "error" in done:
                row["errors"].append(done["error"])
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")
    if row["errors"]:
        print("Third-party filter: " + "; ".join(row["errors"]), flush=True)


def check_party_aliases(args, stand, profile_root, probe, report):
    profile = create_profile(profile_root, "party-aliases")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", '
                     '"page.dromyuq.test,page.other.test,script.dromyuq.test");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    entries = [("first-1p", "1p", "first"), ("first-name", "first-party", "first"),
               ("first-not-third", "~third-party", "first"), ("first-not-3p", "~3p", "first"),
               ("third-3p", "3p", "third"), ("third-name", "third-party", "third"),
               ("third-not-1p", "~1p", "third"), ("third-not-first", "~first-party", "third"),
               ("both", "1p,3p", "both"), ("duplicate-first", "1p,first-party", "skip"),
               ("duplicate-third", "3p,~third-party", "skip"),
               ("paired-first", "1p,~third-party", "first"),
               ("paired-third", "3p,~1p", "third"), ("control", None, "control")]
    rules = "".join(f"/alias/{name}.js$script,{option}\n" for name, option, _ in entries if option)
    (profile / "import-1.txt").write_text(rules, encoding="utf-8")
    row = {"scenario": "party-aliases", "scenarios": [], "oracle": {"rules": rules}, "errors": []}
    report["party_alias_filter"] = row
    port = stand.server_port

    def page(run, host):
        return f"http://{host}:{port}/pattern-test?run={run}"

    def new_case(label, host):
        run = stand.new_run(label)
        cases = [{"name": name, "url": f"http://script.dromyuq.test:{port}/alias/{name}.js?run={run}&pattern={name}",
                  "image": False, "group": group, "trackScriptExecutions": True} for name, _, group in entries]
        stand.runs[run]["pattern_cases"] = cases
        return run, page(run, host), cases

    def check(browser, run, origin, cases, imported, same, offset):
        case = stand.runs[run]
        deadline = time.monotonic() + args.timeout
        while not case["ready"].wait(0.2):
            if browser.process.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError("No party-alias page result")
        with stand.lock:
            events = list(case["requests"])
        gets = [event for event in events if event["method"] == "GET"]
        wanted_native = Counter()
        for index, item in enumerate(cases):
            blocked = imported and (item["group"] == "both" or item["group"] == ("first" if same else "third"))
            parsed = urlsplit(item["url"])
            observed = [event for event in gets if event["path"] == parsed.path and
                        event["query"] == parsed.query and event["host"] == parsed.netloc]
            marker = case["result"].get(item["name"], {})
            allowed = not blocked
            if (bool(observed) is not allowed or marker.get("loaded") is not allowed or
                    marker.get("executed") is not allowed or marker.get("executions") != int(allowed)):
                raise RuntimeError(f"{item['name']}: unexpected GET or execution {marker!r}, GETs={len(observed)}")
            wanted_native[(2, 0, int(blocked), index + 1 if blocked else 0)] += 1
        if (sum(event["method"] == "POST" and event["path"] == "/result" for event in events) != 1 or
                any(event["status"] != 200 or event["bytes"] == 0 for event in events)):
            raise RuntimeError("Unexpected party-alias HTTP response")
        native = diagnostic_lines(profile)[offset:]
        decisions = Counter(tuple(map(int, match.groups())) for line in native
                            if (match := re.fullmatch(
                                r"match type=(\d+) status=(-?\d+) decision=(\d+) line=(\d+)", line)))
        allowed_decision = (2, 0, 0, 0)
        if (any(decisions[key] != count for key, count in wanted_native.items() if key != allowed_decision) or
                decisions[allowed_decision] < wanted_native[allowed_decision] or
                any(key not in wanted_native for key in decisions) or "channel error" in native):
            raise RuntimeError(f"Unexpected party-alias native decisions: {dict(decisions)!r}")
        row["scenarios"].append({"scenario": "after-import" if imported else "baseline",
                                 "party": "first" if same else "third", "origin": origin,
                                 "requests": cases, "pid": browser.process.pid,
                                 "http": events, "page": case["result"], "native_log": native, "errors": []})

    first, origin, cases = new_case("party-alias-before-first", "page.dromyuq.test")
    browser = Browser(args.browser, profile, origin)
    try:
        status = read_status_probe(browser, args.timeout)
        if "error" in status:
            raise RuntimeError(status["error"])
        check(browser, first, origin, cases, False, True, 0)
        current = first
        for imported, same, host in ((False, False, "page.other.test"),
                                     (True, True, "page.dromyuq.test"),
                                     (True, False, "page.other.test")):
            if imported and not row.get("status"):
                (profile / "import-1.go").touch()
                row["status"] = read_status_probe(browser, args.timeout, "import-1.json")
                if row["status"]["imported"] != "11 active rules" or row["status"]["skipped"] != "2":
                    raise RuntimeError(f"Unexpected party-alias import status: {row['status']!r}")
                exported = (profile / "import-report-1.txt").read_text(encoding="utf-8")
                if any(f"Line {line}: Unsupported rule syntax or options" not in exported for line in (10, 11)):
                    raise RuntimeError("Duplicate party aliases were not reported as skipped")
                row["report"] = exported
            offset = len(diagnostic_lines(profile))
            following, origin, cases = new_case("party-alias-next", host)
            with stand.lock:
                stand.runs[current]["next"] = origin
            check(browser, following, origin, cases, imported, same, offset)
            current = following
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        try:
            (profile / "import-stop").touch()
            done = read_status_probe(browser, 2, "import-done.json")
            if "error" in done:
                row["errors"].append(done["error"])
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")


def check_hostname_underscore(args, stand, profile_root, report):
    row = report["hostname_underscore"] = {"errors": []}
    target = "fb_servpub-a.akamaihd.net"
    subdomain = f"sub.{target}"
    lookalike = "fb-servpub-a.akamaihd.net"
    control_path = "/dromyuq-underscore-control.js"
    profile = create_profile(profile_root, "hostname-underscore")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     f'user_pref("network.dns.localDomains", "{target},{subdomain},{lookalike}");\n')
    stage(profile, args.xpi)
    (profile / "dromyuq-imported-filters.txt").write_text(f"||{target}^\n@@{control_path}\n", encoding="utf-8")
    warm, run = stand.new_run("hostname-underscore-warm"), stand.new_run("hostname-underscore")
    origin = f"http://127.0.0.1:{stand.server_port}"
    specs = [("blocked", target, "/asset.js", False), ("subdomain", subdomain, "/asset.js", False),
             ("exception", target, control_path, True), ("subdomain-exception", subdomain, control_path, True),
             ("lookalike", lookalike, "/asset.js", True)]
    stand.runs[run]["pattern_cases"] = [
        {"name": name, "url": f"http://{host}:{stand.server_port}{path}?run={run}&pattern={name}",
         "image": False, "trackScriptExecutions": True}
        for name, host, path, _ in specs
    ]
    browser = Browser(args.browser, profile, f"{origin}/xhr-abort/warm?run={warm}")
    try:
        wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
        with stand.lock:
            stand.runs[warm]["next"] = f"/pattern-test?run={run}"
        case = stand.runs[run]
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("No underscore hostname browser result")
        with stand.lock:
            row["page"] = case["result"]
            row["http"] = list(case["requests"])
        gets = Counter((e["host"].split(":")[0], e["path"]) for e in row["http"] if e["method"] == "GET")
        for name, host, path, allowed in specs:
            expected = {"loaded": allowed, "executed": allowed, "executions": int(allowed)}
            if row["page"].get(name) != expected or bool(gets[host, path]) != allowed:
                raise RuntimeError(f"{name}: unexpected result={row['page'].get(name)!r}, GETs={gets[host, path]}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        browser.close()
        row["graceful_exit"] = browser.graceful
        row["native_log"] = diagnostic_lines(profile)
        if not browser.graceful:
            row["errors"].append("Underscore hostname browser did not quit gracefully")


def check_query_brackets(args, stand, profile_root, report):
    rules = "?[AQB]&ndh=1&t=\n/cdn-cgi/pe/bag2?r[]=*eth-pocket.de\n"
    row = report["query_brackets"] = {"rules": rules, "errors": []}
    profile = create_profile(profile_root, "query-brackets")
    stage(profile, args.xpi)
    (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
    warm, run = stand.new_run("query-brackets-warm"), stand.new_run("query-brackets")
    origin = f"http://127.0.0.1:{stand.server_port}"
    specs = (("aqb-raw", "/asset.js?[AQB]&ndh=1&t=x", False),
             ("aqb-encoded", "/asset.js?%5BAQB%5D&ndh=1&t=x", True),
             ("aqb-near", "/asset.js?[AQC]&ndh=1&t=x", True),
             ("bag-raw", "/cdn-cgi/pe/bag2?r[]=xeth-pocket.de", False),
             ("bag-encoded", "/cdn-cgi/pe/bag2?r%5B%5D=xeth-pocket.de", True),
             ("bag-near", "/cdn-cgi/pe/bag2?r[]=xeth-pocketXde", True),
             ("bag-wrong-key", "/cdn-cgi/pe/bag2?s[]=xeth-pocket.de", True))
    requests = [{"name": name, "url": origin + path + f"&run={run}&pattern={name}",
                 "image": False, "trackScriptExecutions": True} for name, path, _ in specs]
    stand.runs[run]["pattern_cases"] = requests
    row["oracle"] = {"rules": rules, "origin": f"{origin}/pattern-test?run={run}", "requests": requests}
    browser = Browser(args.browser, profile, f"{origin}/xhr-abort/warm?run={warm}")
    try:
        wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
        with stand.lock:
            stand.runs[warm]["next"] = f"/pattern-test?run={run}"
        case = stand.runs[run]
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("No query bracket browser result")
        with stand.lock:
            row["page"] = case["result"]
            row["http"] = list(case["requests"])
        for (name, _, allowed), request in zip(specs, requests):
            parsed = urlsplit(request["url"])
            hits = [e for e in row["http"] if e["method"] == "GET" and
                    e["path"] == parsed.path and e["query"] == parsed.query]
            expected = {"loaded": allowed, "executed": allowed, "executions": int(allowed)}
            if row["page"].get(name) != expected or bool(hits) is not allowed:
                raise RuntimeError(f"{name}: expected {expected!r}, got {row['page'].get(name)!r}; GETs={len(hits)}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        browser.close()
        row["graceful_exit"] = browser.graceful
        row["native_log"] = diagnostic_lines(profile)
        if not browser.graceful:
            row["errors"].append("Query bracket browser did not quit gracefully")


def check_ipv6_filter(args, stand, profile_root, report):
    rules = ("||[::1]^\n@@||[::1]^$document\n@@||[::1]^$xmlhttprequest\n"
             "@@/ipv6-filter-proof/allowed.js$script\n")
    row = report["ipv6_filter"] = {"rules": rules, "errors": []}
    profile = create_profile(profile_root, "ipv6-filter")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n')
    stage(profile, args.xpi)
    (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
    warm, run = stand.new_run("ipv6-filter-warm"), stand.new_run("ipv6-filter")
    origin = f"http://[::1]:{stand.server_port}"
    requests = []
    for label, host in (("compressed", "[::1]"), ("expanded", "[0:0:0:0:0:0:0:1]")):
        for kind in ("blocked", "allowed"):
            name = label + "-" + kind
            url = f"http://{host}:{stand.server_port}/ipv6-filter-proof/{kind}.js"
            requests.append({"name": name, "url": f"{url}?run={run}&pattern={name}",
                             "image": False, "trackScriptExecutions": True})
    stand.runs[run]["pattern_cases"] = requests
    browser = Browser(args.browser, profile, f"{origin}/xhr-abort/warm?run={warm}")
    try:
        wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
        with stand.lock:
            stand.runs[warm]["next"] = f"/pattern-test?run={run}"
        case = stand.runs[run]
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("No IPv6 filtering result")
        with stand.lock:
            row["page"] = case["result"]
            row["http"] = list(case["requests"])
        row["requests"] = requests
        for item in requests:
            name = item["name"]
            allowed = name.endswith("-allowed")
            hits = [e for e in row["http"] if e["method"] == "GET" and
                    parse_qs(e["query"]).get("pattern") == [name]]
            expected = {"loaded": allowed, "executed": allowed, "executions": int(allowed)}
            if row["page"].get(name) != expected or bool(hits) is not allowed:
                raise RuntimeError(f"{name}: expected {expected!r}, got {row['page'].get(name)!r}, GETs={len(hits)}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        browser.close()
        row["graceful_exit"] = browser.graceful
        row["native_log"] = diagnostic_lines(profile)
        if not browser.graceful:
            row["errors"].append("IPv6 filter browser did not quit gracefully")


def check_empty_text_image(args, stand, profile_root, probe, report):
    host, port = "127.0.0.1", stand.server_port
    base = f"||{host}:{port}/empty-text/"
    rules = (base + "canonical^$image,redirect=nooptext\n" +
             base + "alias^$image,redirect=noop.txt\n" +
             base + "excepted^$image,redirect=nooptext\n" +
             "@@" + base + "excepted^$image\n" +
             base + "untyped^$redirect=nooptext\n" +
             base + "xhr^$xmlhttprequest,redirect=nooptext\n")
    row = report["empty_text_image"] = {"rules": rules, "errors": []}
    profile = create_profile(profile_root, "empty-text-image")
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
    warm, run = stand.new_run("empty-text-image-warm"), stand.new_run("empty-text-image")
    requests = [{"name": name, "url": f"http://{host}:{port}/empty-text/{name}?run={run}&pattern={name}",
                 "image": True, "allowed": allowed}
                for name, allowed in (("canonical", False), ("alias", False),
                                      ("excepted", True), ("control", True))]
    stand.runs[run]["pattern_cases"] = requests
    browser = Browser(args.browser, profile, f"http://{host}:{port}/xhr-abort/warm?run={warm}")
    try:
        status = read_status_probe(browser, args.timeout)
        row["status"] = status
        if ("error" in status or status.get("import", {}).get("imported") != "4 active rules" or
                status.get("import", {}).get("skipped") != "2"):
            raise RuntimeError(f"Unexpected empty text image import: {status!r}")
        with stand.lock:
            stand.runs[warm]["next"] = f"http://{host}:{port}/pattern-test?run={run}"
        case = stand.runs[run]
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("No empty text image result")
        with stand.lock:
            row["page"], row["http"] = case["result"], list(case["requests"])
        for request in requests:
            hits = [e for e in row["http"] if e["method"] == "GET" and
                    parse_qs(e["query"]).get("pattern") == [request["name"]]]
            allowed = request["allowed"]
            if row["page"].get(request["name"]) != {"loaded": allowed, "executed": allowed} or len(hits) != int(allowed):
                raise RuntimeError(f"{request['name']}: got {row['page'].get(request['name'])!r}, GETs={len(hits)}")
        trace = "replacement redirect resource=image uri=data:text/plain;base64,Cg=="
        native_log = diagnostic_lines(profile)
        if native_log.count(trace) != 2:
            raise RuntimeError(f"Expected two empty text channel redirects, found {native_log.count(trace)}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        row["native_log"] = diagnostic_lines(profile)
        (profile / "import-stop").touch()
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Empty text image browser did not quit gracefully")


def check_easyprivacy_five(args, stand, profile_root, probe, report):
    rules = ("=token376*apiKey=$script,~third-party\n"
             "=token376*page=$script,~third-party\n"
             "^endpoint=track^$image\n"
             "img.asset376.test$image\n"
             "omni.asset376.test$image\n")
    row = report["easyprivacy_five"] = {"rules": rules, "errors": []}
    profile = create_profile(profile_root, "easyprivacy-five")
    hosts = ("app.dromyuq.test", "third.other.test", "img.asset376.test", "sub.img.asset376.test",
             "img.asset376.test.other.test", "omni.asset376.test", "sub.omni.asset376.test")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     f'user_pref("network.dns.localDomains", "{",".join(hosts)}");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
    warm, run = stand.new_run("easyprivacy-five-warm"), stand.new_run("easyprivacy-five")
    port = stand.server_port
    first, third = hosts[:2]
    definitions = [
        ("key-first", first, "/asset?token=token376&apiKey=value", False, False),
        ("key-case", first, "/asset?token=TOKEN376&apikey=value", False, False),
        ("key-third", third, "/asset?token=token376&apiKey=value", False, True),
        ("key-image", first, "/asset?token=token376&apiKey=value", True, True),
        ("page-first", first, "/asset?token=token376&page=value", False, False),
        ("page-near", first, "/asset?token=token37&page=value", False, True),
        ("endpoint", first, "/asset?endpoint=track&more=yes", True, False),
        ("endpoint-before", first, "/asset?myendpoint=track&more=yes", True, True),
        ("endpoint-after", first, "/asset?endpoint=tracker&more=yes", True, True),
        ("endpoint-script", first, "/asset?endpoint=track&more=yes", False, True),
    ]
    for name, base, sub in (("image-a", hosts[2], hosts[3]), ("image-b", hosts[5], hosts[6])):
        definitions.extend([
            (name + "-base", base, "/asset?image=1", True, False),
            (name + "-sub", sub, "/asset?image=1", True, False),
            (name + "-path", first, "/" + base + "/asset?image=1", True, True),
            (name + "-query", first, "/asset?target=" + base, True, True),
            (name + "-script", base, "/asset?image=1", False, True),
        ])
    definitions.append(("image-suffix", hosts[4], "/asset?image=1", True, True))
    requests = [{"name": name, "url": f"http://{host}:{port}{path}&run={run}&pattern={name}",
                 "image": image, "allowed": allowed}
                for name, host, path, image, allowed in definitions]
    requests.append({"name": "endpoint-eof",
                     "url": f"http://{first}:{port}/asset?run={run}&pattern=endpoint-eof&endpoint=track",
                     "image": True, "allowed": False})
    stand.runs[run]["pattern_cases"] = requests
    browser = Browser(args.browser, profile, f"http://127.0.0.1:{port}/xhr-abort/warm?run={warm}")
    try:
        status = read_status_probe(browser, args.timeout)
        row["status"] = status
        if ("error" in status or status.get("import", {}).get("imported") != "5 active rules" or
                status.get("import", {}).get("skipped") != "0"):
            raise RuntimeError(f"Unexpected EasyPrivacy import: {status!r}")
        with stand.lock:
            stand.runs[warm]["next"] = f"http://{first}:{port}/pattern-test?run={run}"
        case = stand.runs[run]
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("No EasyPrivacy pattern result")
        with stand.lock:
            row["page"], row["http"] = case["result"], list(case["requests"])
        for request in requests:
            hits = [e for e in row["http"] if e["method"] == "GET" and
                    parse_qs(e["query"]).get("pattern") == [request["name"]]]
            allowed = request["allowed"]
            if row["page"].get(request["name"]) != {"loaded": allowed, "executed": allowed} or len(hits) != int(allowed):
                raise RuntimeError(f"{request['name']}: got {row['page'].get(request['name'])!r}, GETs={len(hits)}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        (profile / "import-stop").touch()
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("EasyPrivacy pattern browser did not quit gracefully")


def check_dot_js_third_party(args, stand, profile_root, report):
    fragments = (".1.1.1.l80.js", ".n.2.1.js", ".n.2.1.l50.js", ".n.2.1.l60.js")
    rules = "".join(fragment + "^$third-party\n" for fragment in fragments)
    row = report["dot_js_third_party"] = {"rules": rules, "errors": []}
    profile = create_profile(profile_root, "dot-js-third-party")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", "app.dromyuq.test,third.other.test");\n')
    stage(profile, args.xpi)
    (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
    warm, run = stand.new_run("dot-js-warm"), stand.new_run("dot-js-third-party")
    port = stand.server_port
    requests = []
    for index, fragment in enumerate(fragments):
        for label, host, suffix, allowed in (("third", "third.other.test", "", False),
                                             ("first", "app.dromyuq.test", "", True),
                                             ("near", "third.other.test", "X", True)):
            name = f"{label}-{index}"
            url = f"http://{host}:{port}/asset{fragment}{suffix}"
            requests.append({"name": name, "url": f"{url}?run={run}&pattern={name}",
                             "image": False, "trackScriptExecutions": True, "allowed": allowed})
    stand.runs[run]["pattern_cases"] = requests
    row["oracle"] = {"rules": rules, "origin": f"http://app.dromyuq.test:{port}/pattern-test?run={run}",
                     "requests": requests}
    browser = Browser(args.browser, profile, f"http://127.0.0.1:{port}/xhr-abort/warm?run={warm}")
    try:
        wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
        with stand.lock:
            stand.runs[warm]["next"] = row["oracle"]["origin"]
        case = stand.runs[run]
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError("No third-party dot JS result")
        with stand.lock:
            row["page"] = case["result"]
            row["http"] = list(case["requests"])
        for item in requests:
            hits = [e for e in row["http"] if e["method"] == "GET" and
                    parse_qs(e["query"]).get("pattern") == [item["name"]]]
            allowed = item["allowed"]
            expected = {"loaded": allowed, "executed": allowed, "executions": int(allowed)}
            if row["page"].get(item["name"]) != expected or bool(hits) is not allowed:
                raise RuntimeError(f"{item['name']}: got {row['page'].get(item['name'])!r}, GETs={len(hits)}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        browser.close()
        row["graceful_exit"] = browser.graceful
        row["native_log"] = diagnostic_lines(profile)
        if not browser.graceful:
            row["errors"].append("Dot JS browser did not quit gracefully")


def check_webtracking_domain(args, stand, profile_root, report, *, saturated=False, probe=None):
    prefill = "".join(f"/scope-fill$domain=source{index}.test\n" for index in range(448)) if saturated else ""
    rules = prefill + "/webtracking/*$~document,~subdocument,domain=~excluded.dromyuq.test\n"
    row = report["webtracking_domain"] = {"rules": rules, "scenarios": [], "errors": []}
    for host in ("active.dromyuq.test", "excluded.dromyuq.test"):
        profile = create_profile(profile_root, "webtracking-domain-" + host)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("network.proxy.type", 0);\n'
                         'user_pref("network.dns.disableIPv6", true);\n'
                         f'user_pref("network.dns.localDomains", "{host},resource.other.test");\n')
        stage(profile, args.xpi)
        if saturated:
            stage(profile, probe, "dromyuq-status-probe")
            (profile / "import-probe").touch()
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("webtracking-warm"), stand.new_run("webtracking-domain")
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{stand.server_port}/xhr-abort/warm?run={warm}")
        item = {"host": host}
        row["scenarios"].append(item)
        try:
            wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
            if saturated:
                status = read_status_probe(browser, args.timeout)
                item["status"] = status
                if ("error" in status or status.get("import", {}).get("imported") != "449 active rules" or
                        status.get("import", {}).get("skipped") != "0"):
                    raise RuntimeError(f"Unexpected saturated import: {status!r}")
            with stand.lock:
                stand.runs[warm]["next"] = f"http://{host}:{stand.server_port}/webtracking-proof/page?run={run}"
            case = stand.runs[run]
            if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                raise RuntimeError(f"No webtracking result for {host}")
            with stand.lock:
                item["page"] = case["result"]
                item["http"] = list(case["requests"])
            allowed = host == "excluded.dromyuq.test"
            expected = {"target": {"loaded": allowed, "executed": allowed},
                        "near": {"loaded": True, "executed": True}, "frame": True}
            gets = Counter(e["path"] for e in item["http"] if e["method"] == "GET")
            if (item["page"] != expected or bool(gets["/webtracking/target.js"]) is not allowed or
                    not gets["/webtrackings/near.js"] or not gets["/webtracking/frame"]):
                raise RuntimeError(f"Unexpected webtracking behavior for {host}: {item['page']!r}, GETs={gets!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            if saturated:
                (profile / "import-stop").touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            item["native_log"] = diagnostic_lines(profile)
            if not browser.graceful:
                row["errors"].append(f"{host}: browser did not quit gracefully")


def check_network_patterns(args, stand, profile_root, probe, report):
    profile = create_profile(profile_root, "network-patterns")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", '
                     '"script.dromyuq.test,sub.script.dromyuq.test,otherscript.dromyuq.test,'
                     'prefix.dromyuq.test,sub.prefix.dromyuq.test,prefix.dromyuq.test-suffix.test,'
                     'nearprefix.dromyuq.test,plainprefix.dromyuq.test-suffix.test,'
                     'label.edge.dromyuq.test,label.other.label.edge.dromyuq.test,'
                     'nearlabel.edge.dromyuq.test");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    row = {"scenario": "network-patterns", "scenarios": [], "errors": []}
    report["network_patterns"] = row
    before = stand.new_run("patterns-before")
    after = stand.new_run("patterns-after")
    port = stand.server_port

    def cases(run):
        base = f"http://script.dromyuq.test:{port}"
        query = lambda name: f"?run={run}&pattern={name}"
        paths = [
            ("exact", base + "/exact.js" + query("exact"), False, True),
            ("exact-query", base + "/exact.js" + query("exact") + "&extra=1", False, False),
            ("domain", base + "/banner" + query("domain"), False, True),
            ("subdomain", f"http://sub.script.dromyuq.test:{port}/banner" + query("subdomain"), False, True),
            ("separator-slash", base + "/banner/child" + query("separator-slash"), False, True),
            ("separator-equals", base + "/banner=value" + query("separator-equals"), False, True),
            ("near-host", f"http://otherscript.dromyuq.test:{port}/banner" + query("near-host"), False, False),
            ("near-path", base + "/bannerX" + query("near-path"), False, False),
            ("percent", base + "/banner%20" + query("percent"), False, False),
            ("query-only", base + "/control" + query("query-only") + "&text=script.dromyuq.test/banner", False, False),
            ("wild-empty", base + f"/pattern/{run}/wild-empty/promo/pixel.gif", False, True),
            ("wild-text", base + f"/pattern/{run}/wild-text/promo/ad-pixel.gif", False, True),
            ("wild-suffix", base + f"/pattern/{run}/wild-suffix/promo/pixel.gifx", False, False),
            ("wild-query", base + f"/pattern/{run}/wild-query/promo/pixel.gif?extra=1", False, False),
            ("except-script", base + "/except" + query("except-script"), False, False),
            ("except-image", base + "/except" + query("except-image"), True, True),
            ("capacity-hit", base + "/capacity-hit" + query("capacity-hit"), False, True),
            ("capacity-near", base + "/capacity-hitX" + query("capacity-near"), False, False),
            ("capacity-exception", base + "/capacity-exception" + query("capacity-exception"), False, False),
            ("sidebar-image", base + "/wide-ad-sidebar.png" + query("sidebar-image"), True, True),
            ("sidebar-script", base + "/wide-ad-sidebar.png" + query("sidebar-script"), False, False),
            ("sidebar-near", base + "/wide-ad-sidebar-png" + query("sidebar-near"), True, False),
            ("pagespeed-image", base + "/wide-ad.jpg.pagespeed.webp" + query("pagespeed-image"), True, True),
            ("banner-image", base + "/wide-banner-ads-large.png" + query("banner-image"), True, True),
            ("banner-script", base + "/wide-banner-ads-large.png" + query("banner-script"), False, False),
            ("contrib-script", base + "/wide-contrib-ads.js" + query("contrib-script"), False, True),
            ("dash-boundary", base + "/vendor-ad-slot" + query("dash-boundary"), False, True),
            ("dash-near", base + "/vendor-ad-slot.png" + query("dash-near"), False, False),
            ("dash-percent", base + "/vendor-ad-slot%20" + query("dash-percent"), False, False),
            ("dash-exception", base + "/vendor-ad-slot" + query("dash-exception"), True, False),
            ("dash-wild-empty", base + "/vendor-promobeacon.js" + query("dash-wild-empty"), False, True),
            ("dash-wild-child", base + "/vendor-promo/child/beacon.js" + query("dash-wild-child"), False, True),
            ("dash-wild-near", base + "/vendor-promo/child/beacon.png" + query("dash-wild-near"), False, False),
            ("dot-image", base + "/banner.120X600.png" + query("dot-image"), True, True),
            ("dot-script", base + "/banner.120X600.png" + query("dot-script"), False, False),
            ("underscore-hit", base + "/a_728x90_b.js" + query("underscore-hit"), False, True),
            ("underscore-near", base + "/a_728x90-b.js" + query("underscore-near"), False, False),
            ("equals-hit", base + "/asset.js" + query("equals-hit") + "&size=336x280,1", False, True),
            ("equals-near", base + "/asset.js" + query("equals-near") + "&size=336x280_1", False, False),
            ("scheme-fragment", base + "/scheme-fragment" + query("scheme-fragment"), False, True),
            ("scheme-near", base + "/scheme-fragment-2" + query("scheme-near"), False, False),
            ("scheme-in-query", base + "/asset.js" + query("scheme-in-query") +
             f"&text=https://script.dromyuq.test:{port}/scheme-fragment?", False, True),
            ("prefix-host", f"http://prefix.dromyuq.test:{port}/img" + query("prefix-host"), True, True),
            ("prefix-subdomain", f"http://sub.prefix.dromyuq.test:{port}/img" + query("prefix-subdomain"), True, True),
            ("prefix-extension", f"http://prefix.dromyuq.test-suffix.test:{port}/img" + query("prefix-extension"), True, False),
            ("plain-prefix-extension", f"http://plainprefix.dromyuq.test-suffix.test:{port}/img" + query("plain-prefix-extension"), True, True),
            ("prefix-near-host", f"http://nearprefix.dromyuq.test:{port}/img" + query("prefix-near-host"), True, False),
            ("prefix-in-query", base + "/img" + query("prefix-in-query") + "&text=prefix.dromyuq.test", True, False),
            ("label-repeat", f"http://label.other.label.edge.dromyuq.test:{port}/slot/a.js" + query("label-repeat"), False, True),
            ("label-query", f"http://label.edge.dromyuq.test:{port}/asset.js" + query("label-query") + "&target=/slot/a.js", False, True),
            ("label-near", f"http://nearlabel.edge.dromyuq.test:{port}/slot/a.js" + query("label-near"), False, False),
            ("label-path", base + "/label.edge.dromyuq.test/slot/a.js" + query("label-path"), False, False),
            ("label-exception", f"http://label.edge.dromyuq.test:{port}/slot/allow.js" + query("label-exception"), False, False),
            ("scheme-wild-host", base + "/wild-scope/hit.js" + query("scheme-wild-host"), False, True),
            ("scheme-wild-query", base + "/asset.js" + query("scheme-wild-query") +
             f"&text=https://script.dromyuq.test:{port}/wild-scope/hit.js", False, True),
            ("scheme-wild-near", base + "/wild-scopes/hit.js" + query("scheme-wild-near"), False, False),
            ("scheme-wild-type", base + "/wild-scope/hit.js" + query("scheme-wild-type"), True, False),
            ("scheme-wild-exception", base + "/wild-scope/allow.js" + query("scheme-wild-exception"), False, False),
            ("overflow-hit", base + "/overflow-witness/hit/end.js" + query("overflow-hit"), False, True),
            ("overflow-near", base + "/overflow-witness/hit/end.png" + query("overflow-near"), False, False),
            ("overflow-type", base + "/overflow-witness/hit/end.js" + query("overflow-type"), True, False),
            ("overflow-exception", base + "/overflow-witness/allow/end.js" + query("overflow-exception"), False, False),
            ("all-script", base + "/all-resources" + query("all-script"), False, True),
            ("all-image", base + "/all-resources" + query("all-image"), True, True),
            ("all-excluded-script", base + "/all-excluded" + query("all-excluded-script"), False, False),
            ("all-excluded-image", base + "/all-excluded" + query("all-excluded-image"), True, True),
        ]
        return [{"name": name, "url": url, "image": image, "blocked": blocked,
                 "trackScriptExecutions": not image}
                for name, url, image, blocked in paths]

    for run in (before, after):
        stand.runs[run]["pattern_cases"] = cases(run)
    exact = cases(after)[0]["url"]
    fixed_rule_count = 160
    generic_rule_count = 192
    first_overflow_witness = fixed_rule_count + 25 + generic_rule_count + 1
    rules = (f"|{exact}|\n||script.dromyuq.test:{port}/banner^$script\n"
             f"*/promo/*pixel.gif|\n||script.dromyuq.test:{port}/except^\n"
             f"@@||script.dromyuq.test:{port}/except^$script\n"
             f"||script.dromyuq.test:{port}/capacity-exception^$script\n" +
             "".join(f"||script.dromyuq.test:{port}/capacity-filler-{index}^$script\n"
                     for index in range(fixed_rule_count)) +
             f"||script.dromyuq.test:{port}/capacity-hit^$script\n"
             f"@@||script.dromyuq.test:{port}/capacity-exception^$script\n"
             "-ad-sidebar.$image\n-ad.jpg.pagespeed.$image\n"
             "-banner-ads-$~script\n-contrib-ads.$~stylesheet\n"
             "-ad-slot^\n@@-ad-slot^$image\n-promo*beacon.js$script\n"
             ".120x600.$image\n_728x90_$script\n=336x280,\n"
             "||prefix.dromyuq.test$image\n||plainprefix.dromyuq.test\n"
             "||label.edge.*/slot/$script\n@@||label.edge.*/slot/allow.js$script\n" +
             f"://script.dromyuq.test:{port}/scheme-fragment?$script\n"
             "://script.*.test:*/wild-scope/*$script\n"
             "@@://script.*.test:*/wild-scope/allow.js$script\n" +
             "".join(f"/pad{index:02x}*gap|$script\n" for index in range(generic_rule_count)) +
             "/overflow-witness/*/end.js$script\n"
             "@@/overflow-witness/allow*/end.js$script\n"
             "/all-resources^$all\n"
             "/all-excluded^$all,~script\n")
    (profile / "import-1.txt").write_text(rules, encoding="utf-8")

    def page(run):
        return f"http://127.0.0.1:{port}/pattern-test?run={run}"

    row["oracle"] = {"rules": rules, "origin": page(after), "requests": cases(after)}

    def check(browser, run, imported, offset):
        case = stand.runs[run]
        deadline = time.monotonic() + args.timeout
        while not case["ready"].wait(0.2):
            if browser.process.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError("No network-pattern page result")
        with stand.lock:
            events = list(case["requests"])
        gets = [event for event in events if event["method"] == "GET"]
        for item in case["pattern_cases"]:
            expected = not (imported and item["blocked"])
            parsed = urlsplit(item["url"])
            matching = [event for event in gets if event["path"] == parsed.path and
                        event["query"] == parsed.query and event["host"] == parsed.netloc]
            marker = case["result"].get(item["name"], {})
            # Pale Moon can retry an allowed transfer without executing the script twice.
            if (bool(matching) is not expected or marker.get("loaded") is not expected or
                    marker.get("executed") is not expected or
                    (item["trackScriptExecutions"] and marker.get("executions") != int(expected))):
                raise RuntimeError(f"{item['name']}: unexpected GET or execution: {marker!r}, GETs={len(matching)}")
        if any(event["status"] != 200 or event["bytes"] == 0 for event in events):
            raise RuntimeError("A network-pattern response failed")
        native = diagnostic_lines(profile)[offset:]
        if imported:
            expected_hit = f"match type=2 status=0 decision=1 line={fixed_rule_count + 7}"
            expected_exception = f"match type=2 status=0 decision=2 line={fixed_rule_count + 8}"
            if native.count(expected_hit) != 1 or expected_exception not in native:
                raise RuntimeError("Late fixed rule or exception missing from native decisions")
            overflow_hit = f"match type=2 status=0 decision=1 line={first_overflow_witness}"
            overflow_exception = f"match type=2 status=0 decision=2 line={first_overflow_witness + 1}"
            if overflow_hit not in native or overflow_exception not in native:
                raise RuntimeError("Indexed overflow rule or exception missing from native decisions")
        row["scenarios"].append({"scenario": "after-import" if imported else "baseline",
                                 "pid": browser.process.pid, "page": case["result"],
                                 "http": events, "native_log": native, "errors": []})

    browser = Browser(args.browser, profile, page(before))
    try:
        status = read_status_probe(browser, args.timeout)
        if "error" in status:
            raise RuntimeError(status["error"])
        check(browser, before, False, 0)
        (profile / "import-1.go").touch()
        row["status"] = read_status_probe(browser, args.timeout, "import-1.json")
        if row["status"]["imported"] != f"{first_overflow_witness + 3} active rules" or row["status"]["skipped"] != "0":
            raise RuntimeError(f"Unexpected pattern import status: {row['status']!r}")
        offset = len(diagnostic_lines(profile))
        with stand.lock:
            stand.runs[before]["next"] = page(after)
        check(browser, after, True, offset)
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        try:
            (profile / "import-stop").touch()
            done = read_status_probe(browser, 2, "import-done.json")
            if "error" in done:
                row["errors"].append(done["error"])
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")


def check_regex_import(args, stand, profile_root, probe, report):
    profile = create_profile(profile_root, "regex-import")
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    rules = (r"/\/rx\/banner[0-9]{2}\.js(?:\?|$)/$script" "\n"
             r"@@/\/rx\/banner07\.js(?:\?|$)/$script" "\n"
             r"/\/rx\/encoded%2Ftag(?:\?|$)/$image" "\n"
             r"/\/rx\/scoped\.js(?:\?|$)/$script,domain=127.0.0.1" "\n"
             r"/\/rx\/invalid(?=\.js)/$script" "\n"
             r"/\/rx\/Case[0-9]\.js(?:\?|$)/$script,match-case" "\n"
             r"@@/\/rx\/Case7\.js(?:\?|$)/$match-case,script" "\n"
             r"/\/rx\/word\/banner\.js\b/$script" "\n"
             r"/\/rx\/inside\/ad\B/$script" "\n"
             "/rx/plain-case.js$script,match-case\n")
    (profile / "dromyuq-imported-filters.txt").write_bytes(rules.encode("ascii"))
    (profile / "import-probe").touch()
    run = stand.new_run("regex-import")
    origin = f"http://127.0.0.1:{stand.server_port}/pattern-test?run={run}"
    paths = (
        ("banner", "/rx/BANNER42.js", False, True),
        ("digits-near", "/rx/banner4.js", False, False),
        ("type-near", "/rx/banner42.js", True, False),
        ("excepted", "/rx/banner07.js", False, False),
        ("encoded", "/rx/encoded%2Ftag", True, True),
        ("decoded-near", "/rx/encoded/tag", True, False),
        ("source-scoped", "/rx/scoped.js", False, True),
        ("unsupported", "/rx/invalid.js", False, False),
        ("case-exact", "/rx/Case8.js", False, True),
        ("case-near", "/rx/case8.js", False, False),
        ("case-excepted", "/rx/Case7.js", False, False),
        ("literal-case", "/rx/plain-case.js", False, False),
        ("word-boundary", "/rx/word/banner.js", False, True),
        ("word-continuation", "/rx/word/banner.js_1", False, False),
        ("non-word-boundary", "/rx/inside/ad_tail.js", False, True),
        ("non-word-boundary-near", "/rx/inside/ad.js", False, False),
    )
    requests = [{"name": name, "url": f"http://127.0.0.1:{stand.server_port}{path}?run={run}&pattern={name}",
                 "image": image, "blocked": blocked}
                for name, path, image, blocked in paths]
    stand.runs[run]["pattern_cases"] = requests
    row = {"scenario": "regex-import", "oracle": {"rules": rules, "origin": origin, "requests": requests},
           "errors": []}
    report["regex_import"] = row
    browser = Browser(args.browser, profile, origin)
    try:
        status = read_status_probe(browser, args.timeout)
        if "error" in status:
            raise RuntimeError(status["error"])
        row["status"] = status["import"]
        if row["status"]["imported"] != "8 active rules" or row["status"]["skipped"] != "2":
            raise RuntimeError(f"Unexpected regex import status: {row['status']!r}")
        case = stand.runs[run]
        deadline = time.monotonic() + args.timeout
        while not case["ready"].wait(0.2):
            if browser.process.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError("No regex fixture page result")
        with stand.lock:
            row["http"] = list(case["requests"])
            row["page"] = case["result"]
        for item in requests:
            url = urlsplit(item["url"])
            received = any(event["method"] == "GET" and
                           (event["host"], event["path"], event["query"]) == (url.netloc, url.path, url.query)
                           for event in row["http"])
            allowed = not item["blocked"]
            marker = row["page"].get(item["name"], {})
            if received is not allowed or marker.get("loaded") is not allowed or marker.get("executed") is not allowed:
                raise RuntimeError(f"{item['name']}: unexpected GET or execution {marker!r}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        try:
            (profile / "import-stop").touch()
            done = read_status_probe(browser, 2, "import-done.json")
            if "error" in done:
                row["errors"].append(done["error"])
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")


def check_badfilter_import(args, stand, profile_root, probe, report):
    profile = create_profile(profile_root, "badfilter-import")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", '
                     '"app.dromyuq.test,script.dromyuq.test,wildcard.dromyuq.test,'
                     'allowed.dromyuq.test");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    port = stand.server_port
    anchor = f"||script.dromyuq.test:{port}/bad40/"
    (profile / "dromyuq-rules.txt").write_text("@@/bad40/manual-allow$script\n", encoding="utf-8")
    (profile / "dromyuq-dynamic-rules.txt").write_text(
        f"app.dromyuq.test http://script.dromyuq.test:{port}/bad40/dynamic-allow script allow\n",
        encoding="utf-8")
    seed = anchor + "seed^$script\n"
    mixed = (anchor + "dup^$script,badfilter\n" + anchor + "dup^$script\n" + anchor + "dup^$script\n" +
             anchor + "partial^$image,script\n" + anchor + "partial^$script,badfilter\n" +
             anchor + "scope^$script,domain=app.dromyuq.test\n" +
             anchor + "scope^$script,domain=other.test,badfilter\n" +
             anchor + "except^$script\n@@" + anchor + "except^$script\n@@" +
             anchor + "except^$script,badfilter\n" +
             anchor + "priority^$script,important\n@@" + anchor + "priority^$script\n" +
             anchor + "ordinary^$script\n@@" + anchor + "ordinary^$script\n" +
             anchor + "source-miss^$script,important,domain=other.test\n@@" + anchor + "source-miss^$script\n" +
             anchor + "party-miss^$script,important,third-party\n@@" + anchor + "party-miss^$script\n" +
             anchor + "type-miss^$image,important\n@@" + anchor + "type-miss^$script\n" +
             anchor + "manual-allow^$script,important\n" +
             anchor + "dynamic-allow^$script,important\n" +
             anchor + "destination-exact^$script,to=script.dromyuq.test\n" +
             anchor + "destination-suffix^$script,to=dromyuq.test\n" +
             anchor + "destination-negative^$script,to=~script.dromyuq.test\n" +
             anchor + "destination-excluded^$script,to=dromyuq.test|~script.dromyuq.test\n" +
             anchor + "destination-source^$script,to=script.dromyuq.test,from=app.dromyuq.test\n" +
             anchor + "destination-source-miss^$script,to=script.dromyuq.test,from=other.test\n" +
             "/bad40/destination-literal$script,to=script.dromyuq.test\n"
             "*$script,from=app.dromyuq.test,to=wildcard.dromyuq.test\n"
             "/bad40/denyallow.js$script,from=app.dromyuq.test,denyallow=allowed.dromyuq.test\n"
             "/bad40/strict-first.js$script,strict1p\n"
             "/bad40/strict-third.js$script,strict3p\n"
             "/bad40/site-first-strict-third.js$script,1p,strict3p\n"
             "/bad40/ordinary-third.js$script,third-party\n")
    empty = anchor + "empty^$script\n" + anchor + "empty^$badfilter,script\n"
    row = {"scenario": "badfilter-import", "stages": [], "errors": []}
    report["badfilter_import"] = row
    specs = (("seed", "seed", False), ("dup", "dup", False),
             ("partial-script", "partial", False), ("partial-image", "partial", True),
             ("scope", "scope", False), ("except", "except", False),
             ("empty", "empty", False), ("control", "control", False),
             ("priority", "priority", False), ("ordinary", "ordinary", False),
             ("source-miss", "source-miss", False), ("party-miss", "party-miss", False),
             ("type-miss", "type-miss", False), ("manual-allow", "manual-allow", False),
             ("dynamic-allow", "dynamic-allow", False),
             ("destination-exact", "destination-exact", False),
             ("destination-suffix", "destination-suffix", False),
             ("destination-negative", "destination-negative", False),
             ("destination-excluded", "destination-excluded", False),
             ("destination-source", "destination-source", False),
             ("destination-source-miss", "destination-source-miss", False),
             ("destination-literal", "destination-literal", False))

    def new_page(label):
        run = stand.new_run(label)
        requests = [{"name": name, "image": image, "trackScriptExecutions": not image,
                     "url": f"http://script.dromyuq.test:{port}/bad40/{path}?run={run}&pattern={name}"}
                    for name, path, image in specs]
        requests.append({"name": "scoped-wildcard", "image": False, "trackScriptExecutions": True,
                         "url": f"http://wildcard.dromyuq.test:{port}/bad40/wildcard"
                                f"?run={run}&pattern=scoped-wildcard"})
        for name, host in (("denyallow-block", "script.dromyuq.test"),
                           ("denyallow-pass", "allowed.dromyuq.test")):
            requests.append({"name": name, "image": False, "trackScriptExecutions": True,
                             "url": f"http://{host}:{port}/bad40/denyallow.js"
                                    f"?run={run}&pattern={name}"})
        for path in ("strict-first", "strict-third", "site-first-strict-third", "ordinary-third"):
            for label, host in (("exact", "app.dromyuq.test"), ("sibling", "script.dromyuq.test")):
                name = f"{path}-{label}"
                requests.append({"name": name, "image": False, "trackScriptExecutions": True,
                                 "url": f"http://{host}:{port}/bad40/{path}.js?run={run}&pattern={name}"})
        stand.runs[run]["pattern_cases"] = requests
        return run, f"http://app.dromyuq.test:{port}/pattern-test?run={run}", requests

    def check(browser, run, requests, blocked, label, status=None, report_text=None):
        case = stand.runs[run]
        deadline = time.monotonic() + args.timeout
        while not case["ready"].wait(0.2):
            if browser.process.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError(f"No badfilter page result for {label}")
        with stand.lock:
            events = list(case["requests"])
        gets = [event for event in events if event["method"] == "GET"]
        for item in requests:
            allowed = item["name"] not in blocked
            parsed = urlsplit(item["url"])
            found = [event for event in gets if event["path"] == parsed.path and
                     event["query"] == parsed.query and event["host"] == parsed.netloc]
            marker = case["result"].get(item["name"], {})
            if (bool(found) is not allowed or marker.get("loaded") is not allowed or
                    marker.get("executed") is not allowed or
                    (item["image"] and len(found) != int(allowed)) or
                    (item["trackScriptExecutions"] and marker.get("executions") != int(allowed))):
                raise RuntimeError(f"{label}/{item['name']}: unexpected GET or execution {marker!r}, GETs={len(found)}")
        if (sum(event["method"] == "POST" and event["path"] == "/result" for event in events) != 1 or
                any(event["status"] != 200 or event["bytes"] == 0 for event in events)):
            raise RuntimeError(f"{label}: unexpected HTTP response")
        entry = {"scenario": label, "run": run, "pid": browser.process.pid,
                 "http": events, "page": case["result"], "errors": []}
        if status is not None:
            entry["status"] = status
        if report_text is not None:
            entry["report"] = report_text
            entry["cancelled"] = int(re.search(r"(?m)^Cancelled by badfilter: (\d+)$", report_text).group(1))
            entry["directives"] = int(re.search(r"(?m)^Badfilter directives: (\d+)$", report_text).group(1))
        row["stages"].append(entry)

    initial, origin, requests = new_page("badfilter-baseline")
    browser = Browser(args.browser, profile, origin)
    row["pid"] = browser.process.pid
    try:
        ready = read_status_probe(browser, args.timeout)
        if "error" in ready:
            raise RuntimeError(ready["error"])
        check(browser, initial, requests, set(), "baseline")
        current = initial
        stages = (("seed", seed, "1 active rule", 0, 0, {"seed"}),
                  ("mixed", mixed, "28 active rules", 3, 4,
                   {"partial-image", "scope", "except", "priority", "destination-exact",
                    "destination-suffix", "destination-source", "destination-literal",
                    "scoped-wildcard", "denyallow-block", "strict-first-exact",
                    "strict-third-sibling", "site-first-strict-third-sibling"}),
                  ("empty", empty, "0 active rules", 1, 1, set()))
        for index, (label, text, active, cancelled, directives, blocked) in enumerate(stages, 1):
            source = text.encode("utf-8")
            (profile / f"import-{index}.txt").write_bytes(source)
            (profile / f"import-{index}.go").touch()
            status = read_status_probe(browser, args.timeout, f"import-{index}.json")
            if status["imported"] != active or status["skipped"] != "0":
                raise RuntimeError(f"{label}: unexpected import status: {status!r}")
            if (profile / "dromyuq-imported-filters.txt").read_bytes() != source:
                raise RuntimeError(f"{label}: active import was not replaced")
            report_text = None
            if directives:
                if not status["reportEnabled"]:
                    raise RuntimeError(f"{label}: badfilter report unavailable")
                report_text = (profile / f"import-report-{index}.txt").read_text(encoding="utf-8")
                expected_lines = [2, 3, 9] if label == "mixed" else [1]
                reported_lines = [int(number) for number in re.findall(
                    r"(?m)^Cancelled line (\d+): Cancelled by badfilter \|", report_text)]
                wanted_header = (f"Compatible: {active.split()[0]}\nSkipped: 0\nIgnored: 0\n"
                                 f"Cancelled by badfilter: {cancelled}\nBadfilter directives: {directives}\n\n")
                if not report_text.startswith(wanted_header) or reported_lines != expected_lines:
                    raise RuntimeError(f"{label}: unexpected badfilter report: {report_text!r}")
            following, origin, requests = new_page("badfilter-" + label)
            with stand.lock:
                stand.runs[current]["next"] = origin
            check(browser, following, requests, blocked, label, status, report_text)
            current = following
        (profile / "import-4.remove").touch()
        (profile / "import-4.go").touch()
        status = read_status_probe(browser, args.timeout, "import-4.json")
        if (status["imported"] != "None" or status["removeEnabled"] or status["reportEnabled"] or
                (profile / "dromyuq-imported-filters.txt").exists()):
            raise RuntimeError(f"removed: unexpected import status: {status!r}")
        following, origin, requests = new_page("badfilter-removed")
        with stand.lock:
            stand.runs[current]["next"] = origin
        check(browser, following, requests, set(), "removed", status)
    except (OSError, RuntimeError, KeyError, AttributeError) as error:
        row["errors"].append(str(error))
    finally:
        try:
            (profile / "import-stop").touch()
            done = read_status_probe(browser, 2, "import-done.json")
            if "error" in done:
                row["errors"].append(done["error"])
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")


def check_import(args, stand, profile_root, probe, report):
    manual = "/control.js$script\n@@/promo/ok.js$script\n"
    mixed = ("! Fixture – byte preservation\n[Adblock Plus 2.0]\n||127.0.0.1^$script\n"
             "example.test##+js(noop," + "ad" * 50 + ")\n||ads.test^$redirect=unsupported-fixture-token\n!#if false\n"
             "||conditional.test^\n!#endif\n")
    decisions_before = {"ad": (0, 0), "ok": (2, 2), "control": (1, 1), "pixel": (0, 0)}
    decisions_imported = {"ad": (1, 3), "ok": (2, 2), "control": (1, 1), "pixel": (0, 0)}
    profile = create_profile(profile_root, "import")
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "dromyuq-rules.txt").write_text(manual, encoding="utf-8")
    (profile / "import-probe").touch()
    row = {"scenario": "filter-list-import", "sessions": [], "http": [],
           "status": [], "blocked_requests": [], "errors": []}
    report["imports"].append(row)

    def open_browser(label, decisions):
        run = stand.new_run(label)
        offset = len(diagnostic_lines(profile))
        browser = Browser(args.browser, profile, stand.url(run))
        row["sessions"].append({"pid": browser.process.pid})
        try:
            dialog = read_status_probe(browser, args.timeout)
            if "error" in dialog:
                raise RuntimeError(dialog["error"])
            check_run(stand, run, browser, offset,
                      ({name for name, value in decisions.items() if value[0] == 1}, True),
                      row_http, args.timeout, decisions)
            return browser, run, dialog["import"]
        except BaseException:
            browser.close()
            row["sessions"][-1]["graceful_exit"] = browser.graceful
            raise

    def command(browser, number, source=None, remove=False):
        if source is not None:
            (profile / f"import-{number}.txt").write_bytes(source)
        if remove:
            (profile / f"import-{number}.remove").touch()
        (profile / f"import-{number}.go").touch()
        status = read_status_probe(browser, args.timeout, f"import-{number}.json")
        row["status"].append(status)
        return status

    def next_page(browser, current, label, decisions):
        offset = len(diagnostic_lines(profile))
        upcoming = stand.new_run(label)
        stand.advance(current, upcoming)
        check_run(stand, upcoming, browser, offset,
                  ({name for name, value in decisions.items() if value[0] == 1}, True),
                  row_http, args.timeout, decisions)
        return upcoming

    def check_counter(browser, number, expected):
        (profile / f"counter-{number}.go").touch()
        sample = read_status_probe(browser, args.timeout, f"counter-{number}.json")
        row["blocked_requests"].append(sample)
        if sample != {"value": str(expected)}:
            raise RuntimeError(f"Expected {expected} blocked requests, got {sample!r}")

    def close_browser(browser):
        try:
            (profile / "import-stop").touch()
            result = read_status_probe(browser, 2, "import-done.json")
            if "error" in result:
                row["errors"].append(result["error"])
        finally:
            browser.close()
            row["sessions"][-1]["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append("Browser did not exit normally")

    row_http = {"scenarios": row["http"]}
    browser = None
    try:
        browser, current, initial = open_browser("import-before", decisions_before)
        check_counter(browser, 1, 1)
        row["status"].append(initial)
        if (initial["imported"] != "None" or not initial["importEnabled"] or
                not initial["actionsVisible"] or initial["previewVisible"]):
            raise RuntimeError(f"Unexpected initial imported rules: {initial!r}")
        imported = command(browser, 1, mixed.encode("utf-8"))
        if (imported["imported"] != "1 active rule" or imported["skipped"] != "5" or
                not imported["removeEnabled"] or not imported["reportEnabled"] or
                not imported["actionsVisible"] or not imported["previewVisible"] or
                not imported["previewScrollable"] or "Line 4:" not in imported["preview"]):
            raise RuntimeError(f"Unexpected imported status: {imported!r}")
        exported = (profile / "import-report-1.txt").read_text(encoding="utf-8")
        for expected in ("Compatible: 1", "Skipped: 5", "Line 4:", "Line 5:",
                         "Line 6:", "Line 7:", "Line 8:"):
            if expected not in exported:
                raise RuntimeError(f"Missing imported report entry {expected!r}")
        for expected in ("Line 4: Unsupported rule syntax or options",
                         "Line 5: Unsupported rule syntax or options",
                         "Line 6: Conditional block or preprocessing directive",
                         "Line 7: Conditional block or preprocessing directive",
                         "Line 8: Conditional block or preprocessing directive"):
            if expected not in exported:
                raise RuntimeError(f"Missing skip reason {expected!r}")
        if (profile / "dromyuq-imported-filters.txt").read_bytes() != mixed.encode("utf-8"):
            raise RuntimeError("Stored filter list differs from the original bytes")
        row["report"] = exported
        current = next_page(browser, current, "import-applied", decisions_imported)
        check_counter(browser, 2, 3)
        rejected = command(browser, 2, b"example.test##+js(noop)\n")
        if (rejected["imported"] != "1 active rule" or rejected["skipped"] != "1" or
                rejected["detail"] != "No compatible rules. Previous import kept."):
            raise RuntimeError(f"Unexpected rejected import status: {rejected!r}")
        current = next_page(browser, current, "import-rejected", decisions_imported)
        check_counter(browser, 3, 5)
        close_browser(browser)
        browser = None
        for pattern in ("import-*.go", "import-*.json", "counter-*.go", "counter-*.json"):
            for path in profile.glob(pattern):
                path.unlink()
        (profile / "import-stop").unlink()
        (profile / "status-probe.json").unlink()

        browser, current, restored = open_browser("import-restored", decisions_imported)
        check_counter(browser, 1, 2)
        row["status"].append(restored)
        if (restored["imported"] != "1 active rule" or not restored["actionsVisible"] or
                not restored["previewVisible"] or not restored["previewScrollable"]):
            raise RuntimeError(f"Import did not survive browser restart: {restored!r}")
        removed = command(browser, 1, remove=True)
        if (removed["imported"] != "None" or removed["detail"] != "Imported list removed." or
                not removed["actionsVisible"] or removed["previewVisible"]):
            raise RuntimeError(f"Unexpected removal status: {removed!r}")
        next_page(browser, current, "import-removed", decisions_before)
        check_counter(browser, 2, 3)
        if (profile / "dromyuq-rules.txt").read_text(encoding="utf-8") != manual:
            raise RuntimeError("Removing the imported list modified manual rules")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        if browser is not None:
            close_browser(browser)
    if row["errors"]:
        print("Import: " + "; ".join(row["errors"]), flush=True)
    else:
        print("Import, failure retention, restart and removal: passed", flush=True)


def check_import_bundle(args, stand, profile_root, probe, report):
    row = report["import_bundle"] = {"errors": [], "scenarios": [], "status": []}
    profile = create_profile(profile_root, "import-bundle")
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    stored = profile / "dromyuq-imported-filters.txt"

    def zip_bytes(entries, compression=zipfile.ZIP_DEFLATED):
        output = io.BytesIO()
        with zipfile.ZipFile(output, "w", compression=compression) as archive:
            for name, source in entries.items():
                archive.writestr(name, source)
        return output.getvalue()

    original = zip_bytes({
        "index.txt": ("! bundle fixture\n!#if ext_ublock\n!#include lists/one.txt\n!#endif\n"
                      "!#if false\n!#include missing.txt\n!#endif\n"
                      "/promo/pixel.png$image\n@@/promo/ok.js$script\n"),
        "lists/one.txt": "\ufeff! include with CRLF\r\n/promo/ad.js$script\r\n!#include two.txt",
        "lists/two.txt": ("!#if !false\n/control.js$script\nexample.test##+js(no-such-scriptlet)\n"
                          "/promo/pixel.png$image,badfilter\n!#endif\n"),
    })
    traversal = zip_bytes({"index.txt": "!#include ../outside.txt\n/promo/ok.js$script\n"})
    cycle = zip_bytes({"index.txt": "!#include second.txt\n", "second.txt": "!#include index.txt\n"})
    missing = zip_bytes({"index.txt": "!#include lost.txt\n"})
    wrong_name = bytearray(zip_bytes({"index.txt": "/promo/ok.js$script\n"}))
    wrong_name[30] = ord("j")
    wrong_crc = bytearray(zip_bytes({"index.txt": "/promo/ok.js$script\n"}, zipfile.ZIP_STORED))
    wrong_crc[30 + len("index.txt")] = ord("?")
    invalid = ((traversal, "Invalid ZIP include path."), (cycle, "ZIP include cycle: index.txt."),
               (missing, "ZIP include not found: lost.txt."), (wrong_name, "ZIP local and central entries differ."),
               (wrong_crc, "ZIP member failed its integrity check: index.txt."))
    browser = None

    decisions = {"ad": (1, 5), "control": (1, 8), "ok": (2, 17), "pixel": (0, 0)}

    def stop():
        try:
            (profile / "import-stop").touch()
            done = read_status_probe(browser, 2, "import-done.json")
            if "error" in done:
                row["errors"].append(str(done["error"]))
        finally:
            browser.close()
            if not browser.graceful:
                row["errors"].append(browser.close_message)

    def verify(current, label):
        offset = len(diagnostic_lines(profile))
        run = stand.new_run(label)
        stand.advance(current, run)
        check_run(stand, run, browser, offset, ({"ad", "control"}, True), row, args.timeout, decisions)
        return run

    try:
        initial = stand.new_run("bundle-before")
        browser = Browser(args.browser, profile, stand.url(initial))
        setup = read_status_probe(browser, args.timeout)
        if setup["import"]["imported"] != "None":
            raise RuntimeError(f"Unexpected initial bundle profile status {setup!r}")
        for index, (content, error) in enumerate(((original, None), *invalid), 1):
            (profile / f"import-{index}.txt").write_bytes(content)
            (profile / f"import-{index}.go").touch()
            status = read_status_probe(browser, args.timeout, f"import-{index}.json")
            row["status"].append(status)
            if status["imported"] != "3 active rules" or stored.read_bytes() != original:
                raise RuntimeError(f"Archive command {index} did not preserve the exact valid bundle: {status!r}")
            if index == 1:
                exported = (profile / "import-report-1.txt").read_text(encoding="utf-8")
                row["report"] = exported
                if "File lists/two.txt line 3: Unsupported rule syntax or options" not in exported or "no-such-scriptlet" not in exported:
                    raise RuntimeError(f"Missing child source or line excerpt in archive report: {exported!r}")
            else:
                if status["detail"] != f"{error} Previous import kept.":
                    raise RuntimeError(f"Unexpected rejection for archive command {index}: {status!r}")
            if list(profile.glob("dromyuq-import-staging*.zip")):
                raise RuntimeError("The import left its owned staging archive behind")
            initial = verify(initial, f"bundle-command-{index}")
        stop()
        browser = None
        for pattern in ("import-*.go", "import-*.json", "import-*.txt"):
            for path in profile.glob(pattern):
                path.unlink()
        (profile / "import-stop").unlink()
        (profile / "status-probe.json").unlink()

        run = stand.new_run("bundle-restored")
        offset = len(diagnostic_lines(profile))
        browser = Browser(args.browser, profile, stand.url(run))
        restored = read_status_probe(browser, args.timeout)["import"]
        row["status"].append(restored)
        if restored["imported"] != "3 active rules":
            raise RuntimeError(f"Stored archive alone did not restore its included rules: {restored!r}")
        check_run(stand, run, browser, offset, ({"ad", "control"}, True), row, args.timeout, decisions)
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        if browser is not None:
            try:
                stop()
            except (OSError, RuntimeError) as error:
                row["errors"].append(str(error))


SYNTAX_REPORT_OPTIONS = frozenset({
    b"all", b"badfilter", b"csp", b"denyallow", b"domain", b"from", b"header",
    b"important", b"inline-font", b"inline-script", b"ipaddress", b"match-case",
    b"method", b"object", b"other", b"permissions", b"ping", b"popunder",
    b"queryprune", b"redirect", b"redirect-rule", b"removeparam", b"replace",
    b"strict1p", b"strict3p", b"to", b"top", b"uritransform", b"urlskip",
    b"webrtc", b"websocket",
})


def skipped_syntax_shape(rule):
    """Recognize reporting shapes without copying list text into CI evidence."""
    rule = rule.strip()
    network = rule.removeprefix(b"@@")
    _, regex_separator, regex_options = network[1:].rpartition(b"/$")
    is_regex = network.startswith(b"/") and (bool(regex_separator) or network.endswith(b"/"))
    if not is_regex and not rule.startswith(b"@@"):
        cosmetic = re.search(rb"#@?[?$%]?#", rule)
        if cosmetic:
            if cosmetic.group() not in (b"##", b"#@#"):
                return "extended-cosmetic", set()
            body = rule[cosmetic.end():]
            for prefix, family in ((b"+js(", "scriptlet"),
                                   (b"^responseheader(", "response-header"),
                                   (b"^", "html")):
                if body.startswith(prefix):
                    return family, set()
            return "element-hiding", set()

    if is_regex:
        family = "network-regex"
        options = regex_options if regex_separator else b""
    else:
        _, separator, options = network.partition(b"$")
        family = "network-options" if separator else "network-pattern"
    names = {token.split(b"=", 1)[0].strip().removeprefix(b"~")
             for token in options.split(b",") if token.strip()}
    labels = {name.decode("ascii") for name in names & SYNTAX_REPORT_OPTIONS}
    if names - SYNTAX_REPORT_OPTIONS:
        labels.add("unlisted")
    return family, labels


def diagnose_network_limits(executable, source, physical_lines, browser_limits, timeout):
    replay_counts = (192, 256)
    arguments = [executable, "--stdin"]
    for count in replay_counts:
        arguments.extend(("--replay-count", str(count)))
    result = subprocess.run(arguments, input=source, capture_output=True, timeout=timeout, check=True)
    diagnostics = json.loads(result.stdout)
    if diagnostics["lines"] != physical_lines:
        raise RuntimeError("Native diagnostic line count differs from the browser input")
    reasons = {entry["line"]: entry["reason"] for entry in diagnostics["limits"]}
    if len(reasons) != len(diagnostics["limits"]) or set(reasons) != browser_limits:
        raise RuntimeError("Native capacity-limited lines differ from the browser report")
    counts = dict(sorted(Counter(reasons.values()).items()))
    capacity = diagnostics["network_capacity"]
    measured = capacity["count_rejected_fitting_states"] + capacity["count_rejected_exceeding_states"]
    if measured != counts.get("network_count", 0):
        raise RuntimeError("The state-headroom measurement does not cover every pattern-count limit")
    replays = diagnostics["network_replays"]
    if tuple(replay["pattern_limit"] for replay in replays) != replay_counts:
        raise RuntimeError("The native diagnostic did not run all requested pattern limits")
    for replay in replays:
        replay["additional_imported"] = replay["imported_rules"] - diagnostics["imported"]
    return counts, capacity, replays


def check_real_list(args, profile_root, probe, report):
    if args.filter_list.stat().st_size > 8 * 1024 * 1024:
        raise RuntimeError("The external filter list exceeds 8 MiB")
    source = args.filter_list.read_bytes()
    digest = hashlib.sha256(source).hexdigest()
    trusted = args.trust_filter_list_sha256
    if trusted and digest != trusted:
        raise RuntimeError("External filter list does not match its trusted SHA-256")
    source_lines = source.removesuffix(b"\n").split(b"\n")
    profile = create_profile(profile_root, "import-real-list")
    if trusted:
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write(f'\nuser_pref("extensions.dromyuq.trustedListSHA256", "{trusted}");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    (profile / "import-1.txt").write_bytes(source)
    browser = Browser(args.browser, profile, "about:blank")
    row = {"scenario": "external-filter-list", "source_sha256": digest, "trusted_source": bool(trusted),
           "source_bytes": len(source), "errors": []}
    versions = [match.group(1).decode("ascii") for line in source_lines[:128]
                if (match := re.fullmatch(rb"! Version: ([0-9]{12})", line.strip()))]
    row["source_version"] = versions[0] if versions else None
    report["imports"].append(row)
    try:
        ready = read_status_probe(browser, args.timeout)
        if "error" in ready:
            raise RuntimeError(ready["error"])
        (profile / "import-1.go").touch()
        status = read_status_probe(browser, args.timeout, "import-1.json")
        match = re.fullmatch(r"(\d+) active rules?", status["imported"])
        skip_count = int(status["skipped"])
        if not match or int(match.group(1)) <= 0 or skip_count < 0:
            raise RuntimeError("External list did not produce a valid import")
        if not (profile / "dromyuq-imported-filters.txt").is_file():
            raise RuntimeError("The imported profile snapshot is missing")
        # Source lines and local paths stay in the disposable profile. Only
        # aggregate numbers and the SHA-256 are retained in the CI report.
        row["compatible"] = int(match.group(1))
        row["skipped"] = skip_count
        # Find the rule in the current upstream input instead of hard-coding
        # its mutable line number. Inspect only its disposition in the report.
        targets = {b"&rb=&uuid=$third-party": "known_filter",
                   b"&subaffid=%$subdocument,third-party": "subdocument_filter",
                   b"-ad-manager/$~stylesheet": "stylesheet_exclusion_filter",
                   b"-ad-sidebar.$image": "sidebar_image_filter",
                   b"-ad.jpg.pagespeed.$image": "pagespeed_image_filter",
                   b"-banner-ads-$~script": "banner_script_exclusion_filter",
                   b"-contrib-ads.$~stylesheet": "contrib_stylesheet_exclusion_filter"}
        results = {name: {"positions": [], "classifications": {}}
                   for name in targets.values()}
        for number, line in enumerate(source_lines, 1):
            name = targets.get(line.strip())
            if name is not None:
                results[name]["positions"].append(number)
                results[name]["classifications"][number] = "supported"
        positions = {number: entry["classifications"] for entry in results.values()
                     for number in entry["positions"]}
        reasons = {
            "Unsupported rule syntax or options": "syntax",
            "Conditional block or preprocessing directive": "conditional",
            "Invalid UTF-8, NUL or line ending": "encoding",
            "URL pattern or index size limit exceeded": "network_limit",
            "Cosmetic selector or index size limit exceeded": "cosmetic_limit",
        }
        counts = dict.fromkeys(reasons.values(), 0)
        syntax_families = Counter()
        syntax_options = Counter()
        browser_limits = set()
        skipped_lines = []
        previous_line = 0
        report_path = profile / "import-report-1.txt"
        with (report_path.open(encoding="utf-8") if skip_count or report_path.is_file() else nullcontext(())) as skipped:
            for entry in skipped:
                match = re.match(r"Line (\d+): ([^|]+) \|", entry)
                if not match:
                    continue
                number = int(match.group(1))
                category = reasons.get(match.group(2).strip())
                if not previous_line < number <= len(source_lines) or category is None:
                    raise RuntimeError("External skipped-rule report has an invalid entry")
                previous_line = number
                counts[category] += 1
                details = {"line": number, "category": category}
                if category == "syntax":
                    family, options = skipped_syntax_shape(source_lines[number - 1])
                    syntax_families[family] += 1
                    syntax_options.update(options)
                    details.update(family=family, options=sorted(options))
                elif category == "network_limit":
                    browser_limits.add(number)
                skipped_lines.append(details)
                if number in positions:
                    if category != "conditional":
                        raise RuntimeError("A known filter was skipped unexpectedly")
                    positions[number][number] = category
        if sum(counts.values()) != row["skipped"]:
            raise RuntimeError("External skipped-rule report disagrees with the status dialog")
        row["skipped_reasons"] = counts
        row["skipped_lines"] = skipped_lines
        row["syntax_rule_families"] = dict(sorted(syntax_families.items()))
        row["syntax_rule_options"] = dict(sorted(syntax_options.items()))
        if args.import_diagnostics is not None:
            counts_by_reason, capacity, replays = diagnose_network_limits(
                args.import_diagnostics, source, len(source_lines), browser_limits, args.timeout)
            row["network_limits_by_reason"] = counts_by_reason
            row["generic_network_capacity"] = capacity
            row["generic_network_pattern_replays"] = replays
        row.update(results)
    except (OSError, RuntimeError, KeyError, ValueError, subprocess.SubprocessError) as error:
        row["errors"].append(str(error))
    finally:
        try:
            (profile / "import-stop").touch()
            done = read_status_probe(browser, 2, "import-done.json")
            if "error" in done:
                row["errors"].append(done["error"])
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        finally:
            browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")
    if row["errors"]:
        print("External filter list: " + "; ".join(row["errors"]), flush=True)
    else:
        print(f"External filter list: {row['compatible']} compatible, {row['skipped']} skipped "
              f"{row['skipped_reasons']}", flush=True)


def check_navigation_owner(args, stand, profile_root, report):
    fixture = Path(__file__).with_name("navigation-probe")
    package_path = args.evidence / "navigation-probe.xpi"
    with zipfile.ZipFile(package_path, "x", compression=zipfile.ZIP_DEFLATED) as package:
        for name in ("install.rdf", "bootstrap.js"):
            package.write(fixture / name, name)
    profile = create_profile(profile_root, "navigation-owner")
    stage(profile, package_path, "navigation-probe")
    run = stand.new_run("navigation-owner")
    prefix = f"http://127.0.0.1:{stand.server_port}/owner-target?run={run}"
    (profile / "owner-origin.txt").write_text(prefix, encoding="ascii")
    row = {"scenario": "navigation-owner", "errors": []}
    report["navigation_owner"] = row
    browser = Browser(args.browser, profile, "about:blank")
    row["pid"] = browser.process.pid
    try:
        deadline = time.monotonic() + args.timeout
        expected = {"top", "background", "frame"}
        while time.monotonic() < deadline and browser.process.poll() is None:
            try:
                result = json.loads((profile / "owner-observations.json").read_text(encoding="utf-8"))
            except (FileNotFoundError, json.JSONDecodeError):
                time.sleep(0.1)
                continue
            with stand.lock:
                events = list(stand.runs[run]["requests"])
            kinds = [parse_qs(event["query"]).get("case", [""])[0] for event in events
                     if event["method"] == "GET" and event["path"] == "/owner-target"]
            if (Counter(entry["case"] for entry in result["observations"]) == Counter(expected) and
                    Counter(kinds) == Counter(expected)):
                break
            time.sleep(0.1)
        else:
            raise RuntimeError("Navigation owner fixture did not observe all three HTTP targets")
        if not result["before"]["selectedIsMain"]:
            raise RuntimeError("The background tab was selected before navigation")
        for entry in result["observations"]:
            if (not entry["contextPresent"] or not entry["topPresent"] or
                    not entry["navigationPresent"] or not entry["docshellPresent"] or
                    not entry["handlerPresent"] or not entry["ownerIsTabBrowser"] or
                    not entry["ownerIsExpected"] or not entry["selectedIsMain"] or
                    entry["ownerIsSelected"] != (entry["case"] != "background")):
                raise RuntimeError(f"Unexpected navigation owner: {entry!r}")
        if any(event["status"] != 200 or event["bytes"] == 0 for event in events):
            raise RuntimeError("Navigation owner fixture response failed")
        row["before"] = result["before"]
        row["observations"] = result["observations"]
        row["http"] = events
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        try:
            (profile / "owner-stop").touch()
            row["cleanup"] = read_status_probe(browser, 2, "owner-done.json")
            if not row["cleanup"].get("closedBackground") or not row["cleanup"].get("selectedIsMain"):
                row["errors"].append("The fixture background tab did not close cleanly")
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")


def publish_document_command(profile, step, data):
    destination = profile / f"document-command-{step}.json"
    pending = destination.with_suffix(".tmp")
    pending.write_text(json.dumps(data), encoding="utf-8")
    pending.replace(destination)


def check_strict_site_switch(args, stand, profile_root, report):
    profile = create_profile(profile_root, "strict-site-switch")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", '
                     '"source.other.test,child.dest.dromyuq.test,disabled.dest.dromyuq.test");\n')
    stage(profile, args.xpi)
    package_path = args.evidence / "blocked-document-probe.xpi"
    stage(profile, package_path, "blocked-document-probe")
    (profile / "dromyuq-imported-filters.txt").write_text(
        "/strict35/target$document\n/strict35/script.js$script\n", encoding="utf-8")
    dynamic = profile / "dromyuq-dynamic-rules.txt"
    dynamic.write_text("no-strict-blocking: * on\n", encoding="utf-8")
    row = {"scenario": "strict-site-switch", "steps": [], "scenarios": [], "errors": []}
    report["strict_site_switch"] = row
    port = stand.server_port
    browser = Browser(args.browser, profile, "about:blank")
    row["pid"] = browser.process.pid
    step = 0

    def command(action, url=None):
        nonlocal step
        step += 1
        data = {"action": action}
        if url is not None:
            data["url"] = url
        publish_document_command(profile, step, data)
        result = read_status_probe(browser, args.timeout, f"document-result-{step}.json")
        row["steps"].append({"action": action, "result": result})
        if "error" in result:
            raise RuntimeError(f"{action}: {result['error']}; state={result.get('state')!r}")
        return result

    def check_status(status):
        if status.get("dynamicRules") != "Loaded" or status.get("importedCount") != 2:
            raise RuntimeError(f"Strict switch or imported rules not loaded: {status!r}")

    def source_page():
        run = stand.new_run("strict-source")
        command("navigate", f"http://source.other.test:{port}/strict35/source?run={run}")

    def visit(label, host, allowed):
        run = stand.new_run(label)
        url = f"http://{host}:{port}/strict35/target?run={run}"
        result = command("navigate" if allowed else "block", url)
        case = stand.runs[run]
        if allowed:
            deadline = time.monotonic() + args.timeout
            while not case["ready"].wait(0.2):
                if browser.process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"No script decision for {label}")
        with stand.lock:
            events = list(case["requests"])
        gets = Counter(event["path"] for event in events if event["method"] == "GET")
        wanted = Counter({"/strict35/target": 1}) if allowed else Counter()
        if gets != wanted or any(event["status"] != 200 or event["bytes"] == 0 for event in events):
            raise RuntimeError(f"{label}: unexpected HTTP requests {dict(gets)!r}")
        if allowed and case["result"] != {"scriptLoaded": False, "scriptExecuted": False}:
            raise RuntimeError(f"{label}: ordinary static script filtering changed: {case['result']!r}")
        if not allowed and not (result.get("proceedEnabled") and result.get("backEnabled")):
            raise RuntimeError(f"{label}: expected an authorized blocked page: {result!r}")
        row["scenarios"].append({"scenario": label, "host": host, "url": url, "result": result,
                                 "http": events, "page": case["result"], "errors": []})

    try:
        ready = read_status_probe(browser, args.timeout, "document-ready.json")
        if not ready.get("ready"):
            raise RuntimeError("Strict switch probe did not start")
        check_status(command("status"))
        source_page()
        visit("wildcard-on", "127.0.0.1", True)
        dynamic.write_text("no-strict-blocking: * on\nno-strict-blocking: 127.0.0.1 off\n", encoding="utf-8")
        check_status(command("reload"))
        source_page()
        visit("exact-off", "127.0.0.1", False)
        dynamic.write_text("no-strict-blocking: * off\nno-strict-blocking: dest.dromyuq.test true\n"
                           "no-strict-blocking: disabled.dest.dromyuq.test false\n", encoding="utf-8")
        check_status(command("reload"))
        source_page()
        visit("destination-inherited", "child.dest.dromyuq.test", True)
        source_page()
        visit("destination-exact-false", "disabled.dest.dromyuq.test", False)
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        row["native_log"] = diagnostic_lines(profile)
        try:
            (profile / "document-stop").touch()
            row["cleanup"] = read_status_probe(browser, 2, "document-done.json")
            if not row["cleanup"].get("selectedIsMain"):
                row["errors"].append("Fixture did not preserve the main tab")
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")


def check_trusted_uri_transform(args, stand, profile_root, probe, report, extended=True):
    row = report["trusted_uri_transform"] = {"scenarios": [], "errors": []}
    origin = f"http://127.0.0.1:{stand.server_port}"
    base = f"{origin}/uri-transform/"
    fixture = Path(__file__).with_name("blocked-document-probe")
    blocked_probe = args.evidence / "uri-transform-blocked-probe.xpi"
    with zipfile.ZipFile(blocked_probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
        for name in ("install.rdf", "bootstrap.js"):
            package.write(fixture / name, name)
    watch = r"/watch\.php/video.php/"
    erase = r"/manga\/window\.location\.href//"
    routes = {
        "allowed": "allowed/watch.php/watch.php", "empty": "empty/manga/window.location.href",
        "ordinary-allow": "ordinary-allow/watch.php", "exact-exception": "exact-exception/watch.php",
        "broad-exception": "broad-exception/watch.php", "untrusted": "untrusted/watch.php",
        "revoked": "revoked/watch.php", "bypass": "bypass/watch.php", "blocked": "blocked/watch.php",
        "target-blocked": "target-blocked/watch.php", "redirected": "redirected/watch.php", "iframe": "iframe/watch.php",
        "query-only": "query-only/index.php", "conflict": "conflict/watch.php",
    }
    rules = "".join(f"|{base}{route}?$doc,uritransform={erase if label == 'empty' else watch}\n"
                    for label, route in routes.items())
    rules += (f"@@|{base}{routes['ordinary-allow']}?$doc\n"
              f"@@|{base}{routes['exact-exception']}?$doc,uritransform={watch}\n"
              f"@@|{base}{routes['broad-exception']}?$doc,uritransform\n"
              f"|{base}{routes['allowed']}?$removeparam=track\n"
              f"|{base}{routes['conflict']}?$doc,uritransform=/watch\\.php/other.php/\n"
              f"|{base}{routes['blocked']}?$doc\n"
              f"|{base}target-blocked/video.php?$doc\n"
              f"|{base}unsupported/watch.php?$doc,frame,uritransform={watch}\n")
    encoded = rules.encode("utf-8")
    for label in (routes if extended else ("allowed", "blocked")):
        route = routes[label]
        blocked = label in ("blocked", "target-blocked")
        profile = create_profile(profile_root, "uri-transform-" + label)
        if label != "untrusted":
            with (profile / "user.js").open("a", encoding="utf-8") as prefs:
                prefs.write(f'\nuser_pref("extensions.dromyuq.trustedListSHA256", "{hashlib.sha256(encoded).hexdigest()}");\n')
        if label == "bypass":
            (profile / "dromyuq-dynamic-rules.txt").write_text("no-strict-blocking: 127.0.0.1 on\n", encoding="utf-8")
        (profile / "dromyuq-imported-filters.txt").write_bytes(encoded)
        stage(profile, args.xpi)
        stage(profile, blocked_probe if blocked else probe,
              "blocked-document-probe" if blocked else "dromyuq-status-probe")
        if label == "revoked":
            (profile / "reload-probe").touch()
        elif not blocked:
            (profile / "import-probe").touch()
        warm, run = stand.new_run("uri-transform-warm"), stand.new_run("uri-transform-" + label)
        query = f"run={run}&track=old&p=%2f" + ("&src=watch.php" if label == "query-only" else "")
        direct = f"{base}{route}?{query}#fragment"
        expected_route = (route.replace("watch.php", "video.php", 1) if label in ("allowed", "ordinary-allow") else
                          route.replace("manga/window.location.href", "", 1) if label == "empty" else route)
        expected_url = f"{base}{expected_route}?{query}#fragment"
        initial = "about:blank" if blocked else f"{base}seed?run={warm}"
        browser = Browser(args.browser, profile, initial)
        item = {"scenario": label}
        row["scenarios"].append(item)
        try:
            case = stand.runs[run]
            if blocked:
                ready = read_status_probe(browser, args.timeout, "document-ready.json")
                if not ready.get("ready"):
                    raise RuntimeError("Blocked document probe did not start")
                baseline = f"{base}seed?run={run}"
                publish_document_command(profile, 1, {"action": "navigate", "url": baseline})
                item["baseline"] = read_status_probe(browser, args.timeout, "document-result-1.json")
                if item["baseline"].get("url") != baseline:
                    raise RuntimeError(f"Document baseline failed: {item['baseline']!r}")
                publish_document_command(profile, 2, {"action": "block", "url": direct})
                item["block"] = read_status_probe(browser, args.timeout, "document-result-2.json")
                if not item["block"].get("url", "").startswith("chrome://dromyuq/content/blocked-document.xul#"):
                    raise RuntimeError(f"Expected strict document block: {item['block']!r}")
                if label == "blocked":
                    publish_document_command(profile, 3, {"action": "proceed", "url": direct})
                    item["proceed"] = read_status_probe(browser, args.timeout, "document-result-3.json")
                    if item["proceed"] != {"pressed": True, "url": direct}:
                        raise RuntimeError(f"Unexpected original proceed result: {item['proceed']!r}")
            else:
                item["status"] = read_status_probe(browser, args.timeout)
                if "error" in item["status"]:
                    raise RuntimeError(f"URI transform startup failed: {item['status']!r}")
                if label == "revoked":
                    (profile / "revoke-trust-only.go").touch()
                    item["revoke"] = read_status_probe(browser, args.timeout, "revoke-trust-only.json")
                    if item["revoke"] != {"hadUserValue": True, "cleared": True}:
                        raise RuntimeError(f"Trust was not revoked: {item['revoke']!r}")
                navigate = direct
                if label in ("iframe", "redirected"):
                    target = "frame" if label == "iframe" else "server-hop"
                    navigate = f"{base}{target}?{query}#fragment"
                with stand.lock:
                    stand.runs[warm]["next"] = navigate
            if label != "target-blocked":
                if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                    raise RuntimeError(f"No URI transform result for {label}")
                item["page"] = case["result"]
                if item["page"] != {"href": expected_url}:
                    raise RuntimeError(f"Unexpected URI transform for {label}: {item['page']!r}")
            with stand.lock:
                item["http"] = list(case["requests"])
                item["cookie"] = case.get("uri_transform_cookie")
            requests = [entry for entry in item["http"] if entry["method"] == "GET" and
                        entry["path"].startswith("/uri-transform/") and
                        entry["path"] not in ("/uri-transform/seed", "/uri-transform/frame", "/uri-transform/server-hop")]
            expected_gets = [] if label == "target-blocked" else [("/uri-transform/" + expected_route, query)]
            if [(entry["path"], entry["query"]) for entry in requests] != expected_gets:
                raise RuntimeError(f"Unexpected URI transform wire requests for {label}: {requests!r}")
            if label == "allowed" and item["cookie"] != {"old": False, "new": True}:
                raise RuntimeError(f"Destination path cookies were not recomputed: {item['cookie']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            stop = "document-stop" if blocked else "reload-stop" if label == "revoked" else "import-stop"
            (profile / stop).touch()
            browser.close()
            item["native_log"] = diagnostic_lines(profile)
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")


def check_urlskip(args, stand, profile_root, probe, report, extended=True):
    row = report["urlskip"] = {"scenarios": [], "errors": []}
    port = stand.server_port
    origin, target = f"http://first.dromyuq.test:{port}", f"http://asset.other.test:{port}"
    base = "/urlskip/"
    source_path, target_path = base + "tracker/watch.php", base + "destination"
    source_pattern = f"|{origin}{source_path}?"
    plain_rule = source_pattern + "$urlskip=?url\n"
    encoded_rule = source_pattern + "$doc,urlskip=?token -base64\n"
    variants = {
        "plain": plain_rule,
        "base64": encoded_rule,
        "invalid-base64": encoded_rule,
        "credentials": plain_rule,
        "unsupported-scheme": plain_rule,
        "exact-exception": plain_rule + f"@@{source_pattern}$document,urlskip=?url\n",
        "bare-exception": plain_rule + f"@@{source_pattern}$urlskip\n",
        "unknown-exception": plain_rule + f"@@{source_pattern}$xmlhttprequest,urlskip=?url\n",
        "untrusted": plain_rule,
        "revoked": plain_rule,
        "source-blocked": plain_rule + source_pattern + "$document\n",
        "target-blocked": plain_rule + f"|{target}{target_path}?$document\n",
        "query-first": plain_rule + source_pattern + "$removeparam=track\n",
        "transform-first": plain_rule + source_pattern + r"$doc,uritransform=/watch\.php/video.php/" + "\n",
        "frame": plain_rule,
        "server-hop": plain_rule,
    }
    fixture = Path(__file__).with_name("blocked-document-probe")
    blocked_probe = args.evidence / "urlskip-blocked-probe.xpi"
    with zipfile.ZipFile(blocked_probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
        for name in ("install.rdf", "bootstrap.js"):
            package.write(fixture / name, name)
    for label, rules in variants.items():
        if not extended and label not in ("plain", "base64", "target-blocked", "revoked"):
            continue
        blocked = label in ("source-blocked", "target-blocked")
        skips = label in ("plain", "base64")
        run = stand.new_run("urlskip-" + label)
        query = f"?run={run}"
        destination = target + target_path + query + "#fixture"
        embedded = destination
        if label == "plain":
            embedded = destination.replace("#fixture", "&label=a b#fixture")
            destination = embedded.replace(" ", "%20")
        elif label == "credentials":
            embedded = embedded.replace("http://", "http://fixture@", 1)
        elif label == "unsupported-scheme":
            embedded = "data:text/plain,fixture"
        if label in ("base64", "invalid-base64"):
            token = base64.b64encode(embedded.encode("ascii")).decode("ascii") if label == "base64" else "###"
            option = "&token=" + quote(token, safe="")
        elif label == "plain":
            option = "&%75rl=" + quote(embedded, safe="").replace("%20", "+") + "&url=ignored"
        else:
            option = "&url=" + quote(embedded, safe="")
        query += option
        source = origin + source_path + query + ("&track=old" if label == "query-first" else "")
        outgoing = destination if skips else source
        if label == "query-first":
            outgoing = source.removesuffix("&track=old")
        if label == "transform-first":
            outgoing = source.replace(source_path, base + "tracker/video.php", 1)
        profile = create_profile(profile_root, "urlskip-" + label)
        encoded = rules.encode("ascii")
        with (profile / "user.js").open("a", encoding="utf-8") as prefs:
            prefs.write('user_pref("network.dns.localDomains", "first.dromyuq.test,asset.other.test");\n')
            if label != "untrusted":
                digest = hashlib.sha256(encoded).hexdigest()
                prefs.write(f'user_pref("extensions.dromyuq.trustedListSHA256", "{digest}");\n')
        (profile / "dromyuq-imported-filters.txt").write_bytes(encoded)
        stage(profile, args.xpi)
        stage(profile, blocked_probe if blocked else probe,
              "blocked-document-probe" if blocked else "dromyuq-status-probe")
        if not blocked:
            (profile / ("reload-probe" if label == "revoked" else "import-probe")).touch()
        case = stand.runs[run]
        with stand.lock:
            case["urlskip_origins"] = (origin, target)
            case["urlskip_source"] = source
        initial = "about:blank" if blocked else target + base + "seed?run=" + run
        browser = Browser(args.browser, profile, initial)
        item = {"scenario": label}
        row["scenarios"].append(item)
        try:
            if blocked:
                if not read_status_probe(browser, args.timeout, "document-ready.json").get("ready"):
                    raise RuntimeError("Blocked document probe did not start")
                start = origin + base + "start?run=" + run
                publish_document_command(profile, 1, {"action": "navigate", "url": start})
                if read_status_probe(browser, args.timeout, "document-result-1.json").get("url") != start:
                    raise RuntimeError("Blocked document baseline did not reach its owning page")
                expected = source if label == "source-blocked" else destination
                publish_document_command(profile, 2, {"action": "block", "url": source, "expectedTarget": expected})
                item["block"] = read_status_probe(browser, args.timeout, "document-result-2.json")
                if not item["block"].get("url", "").startswith("chrome://dromyuq/content/blocked-document.xul#"):
                    raise RuntimeError(f"Expected a strict document block: {item['block']!r}")
            else:
                item["status"] = read_status_probe(browser, args.timeout)
                if "error" in item["status"]:
                    raise RuntimeError(f"Could not read import status: {item['status']!r}")
                if label == "revoked":
                    (profile / "revoke-trust-only.go").touch()
                    item["revoke"] = read_status_probe(browser, args.timeout, "revoke-trust-only.json")
                    if item["revoke"] != {"hadUserValue": True, "cleared": True}:
                        raise RuntimeError("Trust revocation did not reach the browser")
                with stand.lock:
                    intermediate = origin + base + label + "?run=" + run
                    case["next"] = intermediate if label in ("frame", "server-hop") else source
                if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                    raise RuntimeError("Missing final navigation report")
                with stand.lock:
                    item["page"] = case["result"]
                    item["wire"] = case.get("urlskip_wire")
                if item["page"] != {"href": outgoing}:
                    raise RuntimeError(f"Unexpected final document: {item['page']!r}")
                if skips and item["wire"] != {"target_cookie": True, "source_cookie": False, "referrer": False,
                                               "authorization": False}:
                    raise RuntimeError(f"Unexpected destination headers: {item['wire']!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(f"{label}: {error}")
        finally:
            stop = "document-stop" if blocked else "reload-stop" if label == "revoked" else "import-stop"
            (profile / stop).touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser failed to exit normally")
        with stand.lock:
            hits = [(event["host"], event["path"]) for event in case["requests"] if event["method"] == "GET" and
                    (event["path"].startswith(base + "tracker/") or event["path"] == target_path)]
        item["get_hits"] = hits
        expected_hits = [] if blocked else [(urlsplit(outgoing).netloc, urlsplit(outgoing).path)]
        if hits != expected_hits:
            row["errors"].append(f"{label}: unexpected tracker or destination GETs: {hits!r}")


def check_document_query_prune(args, stand, profile_root, probe, report):
    row = report["document_query_prune"] = {"scenarios": [], "errors": []}
    port = stand.server_port
    origin = f"http://127.0.0.1:{port}"
    base = f"{origin}/document-query/"
    rules = "".join(f"|{base}{name}?$removeparam=track\n" for name in
                    ("allowed", "except", "iframe", "bypass", "blocked"))
    rules += (f"@@|{base}except?$removeparam=track\n" + f"|{base}blocked?$document\n" +
              f"|{base}unsupported?$document,removeparam=track\n")
    blocked_fixture = Path(__file__).with_name("blocked-document-probe")
    blocked_probe = args.evidence / "document-query-blocked-probe.xpi"
    with zipfile.ZipFile(blocked_probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
        for name in ("install.rdf", "bootstrap.js"):
            package.write(blocked_fixture / name, name)
    for label in ("allowed", "except", "iframe", "bypass", "blocked"):
        profile = create_profile(profile_root, "document-query-" + label)
        stage(profile, args.xpi)
        blocked = label == "blocked"
        stage(profile, blocked_probe if blocked else probe,
              "blocked-document-probe" if blocked else "dromyuq-status-probe")
        if not blocked:
            (profile / "import-probe").touch()
        if label == "bypass":
            (profile / "dromyuq-dynamic-rules.txt").write_text("no-strict-blocking: 127.0.0.1 on\n", encoding="utf-8")
        (profile / "dromyuq-imported-filters.txt").write_text(rules, encoding="utf-8")
        warm, run = stand.new_run("document-query-warm"), stand.new_run("document-query")
        url = f"{base}{label}?run={run}&track=remove&keep=1#fragment"
        initial = "about:blank" if blocked else f"{origin}/xhr-abort/warm?run={warm}"
        browser = Browser(args.browser, profile, initial)
        item = {"scenario": label}
        row["scenarios"].append(item)
        try:
            if blocked:
                ready = read_status_probe(browser, args.timeout, "document-ready.json")
                if not ready.get("ready"):
                    raise RuntimeError("Blocked document probe did not start")
                baseline = f"{base}baseline?run={run}"
                publish_document_command(profile, 1, {"action": "navigate", "url": baseline})
                item["baseline"] = read_status_probe(browser, args.timeout, "document-result-1.json")
                if item["baseline"].get("url") != baseline:
                    raise RuntimeError(f"Document baseline failed: {item['baseline']!r}")
                publish_document_command(profile, 2, {"action": "block", "url": url})
                item["block"] = read_status_probe(browser, args.timeout, "document-result-2.json")
                if ("error" in item["block"] or not item["block"].get("url", "").startswith(
                        "chrome://dromyuq/content/blocked-document.xul#")):
                    raise RuntimeError(f"Expected strict document block: {item['block']!r}")
            else:
                status = read_status_probe(browser, args.timeout)
                item["status"] = status
                if ("error" in status or status.get("import", {}).get("imported") != "7 active rules" or
                        status.get("import", {}).get("skipped") != "1"):
                    raise RuntimeError(f"Unexpected document query import: {status!r}")
                with stand.lock:
                    stand.runs[warm]["next"] = f"{base}frame?run={run}" if label == "iframe" else url
                case = stand.runs[run]
                if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
                    raise RuntimeError(f"No document query result for {label}")
                with stand.lock:
                    item["page"] = case["result"]
                expected = (f"{base}allowed?run={run}&keep=1#fragment" if label == "allowed" else url)
                if item["page"] != {"href": expected}:
                    raise RuntimeError(f"Unexpected document URL for {label}: {item['page']!r}")
            with stand.lock:
                item["http"] = list(stand.runs[run]["requests"])
            target = f"/document-query/{label}"
            hits = [event for event in item["http"] if event["method"] == "GET" and event["path"] == target]
            expected_query = f"run={run}&keep=1" if label == "allowed" else f"run={run}&track=remove&keep=1"
            if len(hits) != (0 if blocked else 1) or (hits and hits[0]["query"] != expected_query):
                raise RuntimeError(f"Unexpected document origin GET for {label}: {hits!r}")
        except (OSError, RuntimeError, KeyError) as error:
            row["errors"].append(str(error))
        finally:
            (profile / ("document-stop" if blocked else "import-stop")).touch()
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append(f"{label}: browser did not quit gracefully")

def check_document_filter(args, stand, profile_root, report, regex=False, destination_scoped=False):
    fixture = Path(__file__).with_name("blocked-document-probe")
    label = "document-regex-filter" if regex else "document-filter"
    if destination_scoped:
        label = "destination-document-regex-filter"
    package_name = f"{label}-probe.xpi" if regex else "blocked-document-probe.xpi"
    package_path = args.evidence / package_name
    with zipfile.ZipFile(package_path, "x", compression=zipfile.ZIP_DEFLATED) as package:
        for name in ("install.rdf", "bootstrap.js"):
            package.write(fixture / name, name)
    profile = create_profile(profile_root, label)
    stage(profile, args.xpi)
    stage(profile, package_path, "blocked-document-probe")
    port = stand.server_port
    host = "document.dromyuq.test" if destination_scoped else "127.0.0.1"
    if destination_scoped:
        with (profile / "user.js").open("a", encoding="utf-8") as prefs:
            prefs.write('user_pref("network.dns.localDomains", "document.dromyuq.test,document.dromyuq.edu,'
                        'document.dromyuq.gov,document.dromyuq.govx");\n')
    rule_base = f"||127.0.0.1:{port}/document34-target"
    rules = rule_base + "^$document\n@@" + rule_base + "?case=allowed^$document\n"
    if regex:
        rules = (r"/\/document34-target\?case=(?:blocked|allowed)&phase=[a-z]+&run=[a-f0-9]{32}$/$doc" "\n"
                 r"@@/\/document34-target\?case=allowed&/$document" "\n"
                 r"/\/document34-target\?case=cancelled&/$document" "\n"
                 r"/\/document34-target\?case=cancelled&/$doc,badfilter" "\n")
    if destination_scoped:
        scope = ",match-case,to=~edu|~gov\n"
        rules = (r"/\/document34-target\?case=(?:blocked|allowed)&phase=[a-z]+&run=[a-f0-9]{32}$/$doc" + scope +
                 r"@@/\/document34-target\?case=allowed&/$document" + scope +
                 r"/\/document34-target\?case=cancelled&/$document" + scope +
                 r"/\/document34-target\?case=cancelled&/$doc,badfilter,match-case,to=~GOV|~EDU" "\n")
    (profile / "document-filter.txt").write_text(rules, encoding="utf-8")
    run = stand.new_run(label)
    base = f"http://{host}:{port}/document34-target"
    baseline = f"{base}?case=blocked&phase=baseline&run={run}"
    allowed = f"{base}?case=allowed&phase=exception&run={run}"
    blocked = f"{base}?case=blocked&phase=blocked&run={run}"
    blocked_back = f"{base}?case=blocked&phase=back&run={run}"
    cancelled = f"{base}?case=cancelled&phase=cancelled&run={run}"
    frame = f"http://{host}:{port}/document34-frame?run={run}"
    row = {"scenario": label, "steps": [], "errors": []}
    report[label.replace("-", "_")] = row
    browser = Browser(args.browser, profile, "about:blank")
    row["pid"] = browser.process.pid
    step = 0

    def command(action, url=None, expected_target=None):
        nonlocal step
        step += 1
        data = {"action": action}
        if url is not None:
            data["url"] = url
        if expected_target is not None:
            data["expectedTarget"] = expected_target
        publish_document_command(profile, step, data)
        result = read_status_probe(browser, args.timeout, f"document-result-{step}.json")
        row["steps"].append({"action": action, "result": result})
        if "error" in result:
            raise RuntimeError(f"{action}: {result['error']}; state={result.get('state')!r}")
        return result

    def counts():
        with stand.lock:
            events = list(stand.runs[run]["requests"])
        result = Counter(parse_qs(event["query"]).get("phase", [""])[0] for event in events
                         if event["method"] == "GET" and event["path"] == "/document34-target")
        if any(event["status"] != 200 or event["bytes"] == 0 for event in events):
            raise RuntimeError("Document fixture HTTP response failed")
        return result, events

    def expect(wanted):
        actual, _ = counts()
        if actual != Counter(wanted):
            raise RuntimeError(f"Unexpected document GETs: expected {wanted!r}, got {dict(actual)!r}")

    try:
        ready = read_status_probe(browser, args.timeout, "document-ready.json")
        if not ready.get("ready"):
            raise RuntimeError("Document fixture probe did not start")
        command("navigate", baseline)
        expect({"baseline": 1})
        if not command("import").get("snapshotExists"):
            raise RuntimeError("Document rules did not produce an imported snapshot")
        command("navigate", allowed)
        expected_before = {"baseline": 1, "exception": 1}
        expect(expected_before)
        if regex:
            command("navigate", cancelled)
            expected_before["cancelled"] = 1
            expect(expected_before)
        if destination_scoped:
            command("navigate", f"{base}?case=BLOCKED&phase=uppercase&run={run}")
            expected_before["uppercase"] = 1
            for suffix in ("edu", "gov"):
                excluded = f"http://document.dromyuq.{suffix}:{port}/document34-target"
                command("navigate", f"{excluded}?case=blocked&phase={suffix}&run={run}")
                expected_before[suffix] = 1
            adjacent = f"http://document.dromyuq.govx:{port}/document34-target"
            adjacent_target = f"{adjacent}?case=blocked&phase=adjacent&run={run}"
            command("block", adjacent_target, adjacent_target)
            expect(expected_before)

        command("navigate", frame)
        deadline = time.monotonic() + args.timeout
        while time.monotonic() < deadline and browser.process.poll() is None:
            if counts()[0]["iframe"] == 1:
                break
            time.sleep(0.1)
        else:
            raise RuntimeError("The matching iframe did not reach the server")
        expected_before["iframe"] = 1
        expect(expected_before)
        command("block", blocked, blocked if regex else None)
        expect(expected_before)
        copy = command("copy")
        if not copy.get("disabled") or not copy.get("selectedIsMain"):
            raise RuntimeError(f"Copied blocked page was unexpectedly authorized: {copy!r}")
        expect(expected_before)
        proceed = command("proceed", blocked)
        if not proceed.get("pressed"):
            raise RuntimeError("Original proceed button was not activated")
        expect({**expected_before, "blocked": 1})
        stale = command("stale")
        if stale.get("url") != blocked:
            raise RuntimeError(f"Stale action changed the approved document: {stale!r}")
        expect({**expected_before, "blocked": 1})
        command("block", blocked)
        expect({**expected_before, "blocked": 1})
        command("navigate", allowed)
        expected_final = {**expected_before, "exception": 2, "blocked": 1}
        expect(expected_final)
        command("block", blocked_back)
        expect(expected_final)
        back = command("back", allowed)
        if not back.get("pressed") or back.get("url") != allowed:
            raise RuntimeError(f"Go back did not restore the previous allowed document: {back!r}")
        final_counts, _ = counts()
        if (any(final_counts[phase] != count for phase, count in expected_final.items() if phase != "exception") or
                final_counts["exception"] < 2 or set(final_counts) - expected_final.keys()):
            raise RuntimeError(f"Unexpected document requests after Go back: {dict(final_counts)!r}")
        row["http"] = counts()[1]
        row["native_log"] = diagnostic_lines(profile)
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        row["native_log"] = diagnostic_lines(profile)
        with stand.lock:
            row["http"] = list(stand.runs[run]["requests"])
        try:
            (profile / "document-stop").touch()
            row["cleanup"] = read_status_probe(browser, 2, "document-done.json")
            if not row["cleanup"].get("selectedIsMain"):
                row["errors"].append("Fixture did not preserve the main tab")
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")


def check_popup_attribution(args, stand, profile_root, probe, report):
    profile = create_profile(profile_root, "popup-attribution")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("dom.disable_open_during_load", false);\n'
                     'user_pref("browser.link.open_newwindow", 3);\n')
    stage(profile, probe, "popup-status-probe")
    (profile / "popup-probe").touch()
    run = stand.new_run("popup-attribution")
    origin = f"http://127.0.0.1:{stand.server_port}/popup-fixture?run={run}"
    row = {"scenario": "popup-attribution", "origin": origin, "errors": []}
    report["popup_attribution"] = row
    browser = Browser(args.browser, profile, origin)
    row["pid"] = browser.process.pid
    try:
        ready = read_status_probe(browser, args.timeout, "popup-ready.json")
        if ready.get("ready") is not True:
            raise RuntimeError(f"Popup observer did not start: {ready!r}")
        case = stand.runs[run]
        with stand.lock:
            case["next"] = "popup-ready"
        deadline = time.monotonic() + args.timeout
        expected = {"direct", "blank", "noopener", "same-tab"}
        kinds = []
        while time.monotonic() < deadline and browser.process.poll() is None:
            with stand.lock:
                events = list(case["requests"])
            kinds = [parse_qs(event["query"]).get("kind", [""])[0] for event in events
                     if event["method"] == "GET" and event["path"] == "/popup-target"]
            if case["ready"].is_set() and Counter(kinds) == Counter(expected):
                break
            time.sleep(0.1)
        else:
            raise RuntimeError(f"Missing popup fixture requests: {kinds!r}")
        if any(event["status"] != 200 or event["bytes"] == 0 for event in events):
            raise RuntimeError("A popup fixture HTTP response failed")
        row["http"] = events
        row["page"] = case["result"]
        (profile / "popup-stop").touch()
        row["observations"] = read_status_probe(browser, args.timeout, "popup-observations.json")
        observed = [parse_qs(urlsplit(entry["url"]).query).get("kind", [""])[0]
                    for entry in row["observations"]["entries"]]
        if Counter(observed) != Counter(expected):
            raise RuntimeError(f"The request observer missed popup targets: {observed!r}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        if "observations" not in row and browser.process.poll() is None:
            try:
                (profile / "popup-stop").touch()
                row["observations"] = read_status_probe(browser, 2, "popup-observations.json")
            except (OSError, RuntimeError) as error:
                row["errors"].append(f"Popup cleanup failed: {error}")
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")


def check_dynamic_url_rules(args, stand, profile_root, probe, report):
    profile = create_profile(profile_root, "dynamic-url-rules")
    hosts = ("sub.page.one.test", "page.one.test", "allow.dromyuq.test",
             "block.dromyuq.test", "free.dromyuq.test")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", "' + ",".join(hosts) + '");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "reload-probe").touch()
    static = "/url/noop-static$script\n"
    (profile / "dromyuq-rules.txt").write_text(static, encoding="utf-8")
    port = stand.server_port
    allow = f"http://allow.dromyuq.test:{port}/url/"
    block = f"http://block.dromyuq.test:{port}/url/"
    host_rules = ("page.one.test allow.dromyuq.test * allow\n"
                  "page.one.test block.dromyuq.test * block\n")
    url_rules = (f"page.one.test {allow}block script block\n"
                 f"page.one.test {block}allow script allow\n"
                 f"page.one.test {block}noop script noop\n"
                 f"page.one.test {allow}long script block\n"
                 f"page.one.test {allow}long/allow script allow\n"
                 f"page.one.test {block}type * block\n"
                 f"page.one.test {block}type script allow\n"
                 f"page.one.test {block}source script block\n"
                 f"sub.page.one.test {block}source script allow\n")
    rules = profile / "dromyuq-dynamic-rules.txt"
    rules.write_text(host_rules, encoding="utf-8")
    row = {"scenario": "dynamic-url-rules", "scenarios": [], "status": [], "errors": [],
           "oracle": {"hostname": host_rules, "url": url_rules, "static": static}}
    report["dynamic_url_rules"] = row
    specs = [
        ("url-block", allow + "block", False, False, True, True),
        ("url-allow", block + "allow", False, True, False, False),
        ("noop-static", block + "noop-static", False, True, True, True),
        ("noop-control", block + "noop-control", False, True, False, False),
        ("long-base", allow + "long/blocked", False, False, True, True),
        ("long-allow", allow + "long/allow/asset", False, False, False, False),
        ("type-script", block + "type", False, True, False, False),
        ("type-image", block + "type", True, True, True, True),
        ("source-specific", block + "source", False, True, False, True),
        ("host-fallback", block + "unmatched", False, True, True, True),
        ("free-control", f"http://free.dromyuq.test:{port}/url/control", False, False, False, False),
    ]

    def new_case(host):
        run = stand.new_run("dynamic-url-rules")
        requests = [{"name": name, "url": f"{url}?run={run}&pattern={name}", "image": image,
                     "baselineBlocked": baseline, "childBlocked": child, "parentBlocked": parent,
                     "trackScriptExecutions": not image}
                    for name, url, image, baseline, child, parent in specs]
        stand.runs[run]["pattern_cases"] = requests
        return run, f"http://{host}:{port}/pattern-test?run={run}", requests

    def check(browser, run, origin, requests, imported, child, offset):
        case = stand.runs[run]
        deadline = time.monotonic() + args.timeout
        while not case["ready"].wait(0.2):
            if browser.process.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError("No dynamic URL rules page result")
        with stand.lock:
            events = list(case["requests"])
        gets = [event for event in events if event["method"] == "GET"]
        for item in requests:
            blocked = item["childBlocked" if child else "parentBlocked"] if imported else item["baselineBlocked"]
            parsed = urlsplit(item["url"])
            observed = [event for event in gets if event["path"] == parsed.path and
                        event["query"] == parsed.query and event["host"] == parsed.netloc]
            marker = case["result"].get(item["name"], {})
            allowed = not blocked
            # A permitted transfer may be retried. The script must execute once.
            if (bool(observed) is not allowed or marker.get("loaded") is not allowed or
                    marker.get("executed") is not allowed or
                    (item["trackScriptExecutions"] and marker.get("executions") != int(allowed))):
                raise RuntimeError(f"{item['name']}: unexpected GET or execution: {marker!r}, GETs={len(observed)}")
        if (sum(event["method"] == "POST" and event["path"] == "/result" for event in events) != 1 or
                any(event["status"] != 200 or event["bytes"] == 0 for event in events)):
            raise RuntimeError("Unexpected dynamic URL rules HTTP response")
        row["scenarios"].append({"scenario": "after-reload" if imported else "baseline",
                                 "source": "child" if child else "parent", "origin": origin,
                                 "pid": browser.process.pid, "requests": requests, "http": events,
                                 "page": case["result"], "native_log": diagnostic_lines(profile)[offset:],
                                 "errors": []})

    current, origin, requests = new_case(hosts[0])
    browser = Browser(args.browser, profile, origin)
    row["pid"] = browser.process.pid
    try:
        result = read_status_probe(browser, args.timeout)
        if "error" in result:
            raise RuntimeError(result["error"])
        initial = result["snapshots"][0]
        row["status"].append(initial)
        if initial["dynamicRules"] != "Loaded":
            raise RuntimeError(f"Unexpected initial dynamic URL status: {initial!r}")
        check(browser, current, origin, requests, False, True, 0)
        for imported, child in ((False, False), (True, True), (True, False)):
            if imported and len(row["status"]) == 1:
                rules.write_text(host_rules + url_rules, encoding="utf-8")
                (profile / "reload-1.go").touch()
                status = read_status_probe(browser, args.timeout, "reload-1.json")
                row["status"].append(status)
                if status["dynamicRules"] != "Loaded" or status["dynamicDetail"]:
                    raise RuntimeError(f"Unexpected dynamic URL reload status: {status!r}")
            offset = len(diagnostic_lines(profile))
            following, origin, requests = new_case(hosts[0] if child else hosts[1])
            with stand.lock:
                stand.runs[current]["next"] = origin
            check(browser, following, origin, requests, imported, child, offset)
            current = following
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        try:
            (profile / "reload-stop").touch()
            done = read_status_probe(browser, 2, "reload-done.json")
            if "error" in done:
                row["errors"].append(done["error"])
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")


def check_popup_site_switch(args, stand, profile_root, probe, report):
    row = {"scenario": "popup-site-switch", "scenarios": [], "errors": []}
    report["popup_site_switch"] = row
    port = stand.server_port
    base = f"||127.0.0.1:{port}/popup27-target"
    imported_rules = base + "^$popup\n@@" + base + "?case=exception^$popup\n"
    prefix = f"http://127.0.0.1:{port}/popup27-target"
    row["oracleRules"] = imported_rules
    normal_targets = ("direct", "blank", "exception", "reused", "noopener", "same-tab")
    static_targets = ("exception", "reused", "noopener", "same-tab")

    def profile_for(name, dynamic, imported=False, reload=False):
        profile = create_profile(profile_root, name)
        with (profile / "user.js").open("a", encoding="utf-8") as output:
            output.write('\nuser_pref("dom.disable_open_during_load", false);\n'
                         'user_pref("browser.link.open_newwindow", 3);\n')
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        (profile / "dromyuq-dynamic-rules.txt").write_text(dynamic, encoding="utf-8")
        if imported:
            (profile / "dromyuq-imported-filters.txt").write_text(imported_rules, encoding="utf-8")
        if reload:
            (profile / "reload-probe").touch()
        return profile

    for label, dynamic, imported, names in (
            ("switch-only", "no-popups: * on\n", False, ("noopener", "same-tab")),
            ("switch-over-exception", "no-popups: * true\n", True, ("noopener", "same-tab")),
            ("exact-off", "no-popups: * on\nno-popups: 127.0.0.1 off\n", True, static_targets),
            ("popup-url-block", f"* {prefix} popup block\n", False,
             ("reused", "noopener", "same-tab")),
            ("generic-url-block", f"* {prefix} * block\n", False, normal_targets),
            ("generic-url-allow", f"* {prefix} * allow\n", True, normal_targets),
            ("host-allow", "* 127.0.0.1 * allow\n", True, normal_targets),
            ("popup-noop", f"* {prefix} * allow\n* {prefix} popup noop\n", True, static_targets)):
        profile = profile_for("popup-switch-" + label, dynamic, imported)
        run = stand.new_run(label)
        browser = Browser(args.browser, profile, f"http://127.0.0.1:{port}/popup27-test?run={run}")
        item = {"scenario": label, "pid": browser.process.pid, "imported": imported, "errors": [],
                "dynamic": dynamic, "origin": f"http://127.0.0.1:{port}/popup27-test?run={run}",
                "target": f"{prefix}?case=direct&run={run}", "expectedDirectBlocked": "direct" not in names}
        row["scenarios"].append(item)
        try:
            status = read_status_probe(browser, args.timeout)
            if "error" in status or status["snapshots"][0]["dynamicRules"] != "Loaded":
                raise RuntimeError(f"Unexpected popup switch status: {status!r}")
            item["status"] = status["snapshots"][0]
            case = stand.runs[run]
            expected = Counter(names)
            deadline = time.monotonic() + args.timeout
            while time.monotonic() < deadline and browser.process.poll() is None:
                with stand.lock:
                    markers = list(case["popup27_seen"])
                if case["ready"].is_set() and Counter(m.get("kind") for m in markers if m.get("executed")) == expected:
                    break
                time.sleep(0.1)
            else:
                raise RuntimeError(f"Missing popup targets: {markers!r}")
            time.sleep(0.5)
            with stand.lock:
                events = list(case["requests"])
                markers = list(case["popup27_seen"])
            gets = Counter(parse_qs(event["query"]).get("case", [""])[0] for event in events
                           if event["method"] == "GET" and event["path"] == "/popup27-target")
            if gets != expected or Counter(m.get("kind") for m in markers if m.get("executed")) != expected:
                raise RuntimeError(f"Unexpected popup requests: {dict(gets)!r}, {markers!r}")
            if any(event["status"] != 200 or event["bytes"] == 0 for event in events):
                raise RuntimeError("Unexpected popup HTTP response")
            if any(case["result"].get(name) is not True for name in
                   ("directClosed", "blankClosed", "exceptionClosed", "reusedClosed")):
                raise RuntimeError(f"Fixture popup did not close: {case['result']!r}")
            item.update({"http": events, "page": case["result"], "target_markers": markers})
        except (OSError, RuntimeError, KeyError) as error:
            item["errors"].append(str(error))
        finally:
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                item["errors"].append("Browser did not exit normally")
            row["errors"].extend(item["errors"])

    profile = profile_for("popup-switch-reused", "no-popups: * off\n", reload=True)
    run = stand.new_run("popup-switch-reused")
    browser = Browser(args.browser, profile, f"http://127.0.0.1:{port}/popup30-reuse-test?run={run}")
    item = {"scenario": "reused-after-enable", "pid": browser.process.pid, "errors": []}
    row["scenarios"].append(item)
    try:
        status = read_status_probe(browser, args.timeout)
        if "error" in status or status["snapshots"][0]["dynamicRules"] != "Loaded":
            raise RuntimeError(f"Unexpected initial switch status: {status!r}")
        case = stand.runs[run]
        if not case["ready"].wait(args.timeout) or case["result"] != {"created": True}:
            raise RuntimeError("Could not create the reusable popup while switch was off")
        (profile / "dromyuq-dynamic-rules.txt").write_text("no-popups: * on\n", encoding="utf-8")
        (profile / "reload-1.go").touch()
        item["status"] = read_status_probe(browser, args.timeout, "reload-1.json")
        if item["status"]["dynamicRules"] != "Loaded":
            raise RuntimeError(f"Could not enable popup switch: {item['status']!r}")
        with stand.lock:
            case["cosmetic_command"] = {"index": 1}
        deadline = time.monotonic() + args.timeout
        while time.monotonic() < deadline and browser.process.poll() is None:
            with stand.lock:
                observed = case["cosmetic_observations"].get(1)
                markers = list(case["popup27_seen"])
                events = list(case["requests"])
            if observed is not None and markers:
                break
            time.sleep(0.1)
        else:
            raise RuntimeError("Reused popup did not navigate after enabling switch")
        gets = [event for event in events if event["method"] == "GET" and event["path"] == "/popup27-target"]
        if (observed != {"closed": True} or markers != [{"kind": "reused", "executed": True}] or
                len(gets) != 1 or parse_qs(gets[0]["query"]).get("case") != ["reused"]):
            raise RuntimeError(f"Unexpected reused popup result: {observed!r}, {markers!r}")
        item.update({"http": events, "page": observed, "target_markers": markers})
    except (OSError, RuntimeError, KeyError) as error:
        item["errors"].append(str(error))
    finally:
        try:
            (profile / "reload-stop").touch()
            done = read_status_probe(browser, 2, "reload-done.json")
            if "error" in done:
                item["errors"].append(done["error"])
        except (OSError, RuntimeError) as error:
            item["errors"].append(str(error))
        browser.close()
        item["graceful_exit"] = browser.graceful
        if not browser.graceful:
            item["errors"].append("Browser did not exit normally")
        row["errors"].extend(item["errors"])


def check_popup_filter(args, stand, profile_root, probe, report):
    profile = create_profile(profile_root, "popup-filter")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("dom.disable_open_during_load", false);\n'
                     'user_pref("browser.link.open_newwindow", 3);\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "import-probe").touch()
    port = stand.server_port
    base = f"||127.0.0.1:{port}/popup27-target"
    regex = rf"/^http:\/\/127\.0\.0\.1:{port}\/popup27-target\?case=(direct|exception)&run=/$popup"
    rules = regex + "\n" + base + "?case=blank^$popup\n@@" + base + "?case=exception^$popup\n"
    (profile / "import-1.txt").write_text(rules, encoding="utf-8")
    row = {"scenario": "popup-filter", "scenarios": [], "errors": [], "oracleRules": rules}
    report["popup_filter"] = row
    initial = stand.new_run("popup-filter-ready")
    browser = Browser(args.browser, profile, stand.url(initial))
    row["pid"] = browser.process.pid
    try:
        ready = read_status_probe(browser, args.timeout)
        if "error" in ready:
            raise RuntimeError(ready["error"])
        if not stand.runs[initial]["ready"].wait(args.timeout):
            raise RuntimeError("Popup setup page did not load")
        current = initial
        for imported in (False, True):
            if imported:
                (profile / "import-1.go").touch()
                row["status"] = read_status_probe(browser, args.timeout, "import-1.json")
                if row["status"]["imported"] != "3 active rules" or row["status"]["skipped"] != "0":
                    raise RuntimeError(f"Unexpected popup import status: {row['status']!r}")
            run = stand.new_run("popup-filter-cases")
            case = stand.runs[run]
            with stand.lock:
                stand.runs[current]["next"] = f"http://127.0.0.1:{port}/popup27-test?run={run}"
            deadline = time.monotonic() + args.timeout
            names = ("exception", "reused", "noopener", "same-tab") if imported else (
                "direct", "blank", "exception", "reused", "noopener", "same-tab")
            expected = Counter(names)
            while time.monotonic() < deadline and browser.process.poll() is None:
                with stand.lock:
                    markers = list(case["popup27_seen"])
                seen = Counter(item.get("kind") for item in markers if item.get("executed") is True)
                if case["ready"].is_set() and seen == expected:
                    break
                time.sleep(0.1)
            else:
                raise RuntimeError(f"Popup target pages did not execute: {markers!r}")
            time.sleep(0.5)
            with stand.lock:
                events = list(case["requests"])
                markers = list(case["popup27_seen"])
            gets = Counter(parse_qs(event["query"]).get("case", [""])[0] for event in events
                           if event["method"] == "GET" and event["path"] == "/popup27-target")
            if gets != expected or Counter(item.get("kind") for item in markers if item.get("executed")) != expected:
                raise RuntimeError(f"Unexpected popup HTTP or execution: {dict(gets)!r}, {markers!r}")
            if any(event["status"] != 200 or event["bytes"] == 0 for event in events):
                raise RuntimeError("A popup fixture HTTP response failed")
            closed = ("directClosed", "blankClosed", "exceptionClosed", "reusedClosed")
            if any(case["result"].get(name) is not True for name in closed):
                raise RuntimeError(f"A fixture popup did not close: {case['result']!r}")
            row["scenarios"].append({"scenario": "after-import" if imported else "baseline",
                                     "http": events, "page": case["result"], "target_markers": markers,
                                     "native_log": diagnostic_lines(profile)})
            if imported:
                origin = f"http://127.0.0.1:{port}"
                row["oracleOrigin"] = f"{origin}/popup27-test?run={run}"
                row["oracleRequests"] = [
                    {"name": name, "url": f"{origin}/popup27-target?case={name}&run={run}", "observed": name in gets}
                    for name in ("direct", "blank", "exception")]
            current = run
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        try:
            (profile / "import-stop").touch()
            done = read_status_probe(browser, 2, "import-done.json")
            if "error" in done:
                row["errors"].append(done["error"])
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")


DYNAMIC_COMMAND_PROBE = r'''"use strict";
const { classes: Cc, interfaces: Ci, utils: Cu } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
let timer, index = 1;
function file(name) { const f = Services.dirsvc.get("ProfD", Ci.nsIFile); f.append(name); return f; }
function read(f) {
  const raw = Cc["@mozilla.org/network/file-input-stream;1"].createInstance(Ci.nsIFileInputStream);
  raw.init(f, 1, 0, 0);
  const input = Cc["@mozilla.org/intl/converter-input-stream;1"].createInstance(Ci.nsIConverterInputStream);
  input.init(raw, "UTF-8", 0, 0); let text = '', chunk = {};
  while (input.readString(4096, chunk)) text += chunk.value;
  input.close(); return text;
}
function write(f, text) {
  const raw = Cc["@mozilla.org/network/file-output-stream;1"].createInstance(Ci.nsIFileOutputStream);
  const temporary = file(f.leafName + ".tmp");
  raw.init(temporary, 0x02 | 0x08 | 0x20, 0o600, 0);
  const output = Cc["@mozilla.org/intl/converter-output-stream;1"].createInstance(Ci.nsIConverterOutputStream);
  output.init(raw, "UTF-8", 0, 0); output.writeString(text); output.close();
  temporary.moveTo(f.parent, f.leafName);
}
function startup() {
  timer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
  timer.initWithCallback(() => {
    const request = file('dynamic-command-' + index + '.json');
    if (!request.exists()) return;
    try {
      const payload = Cc["@mozilla.org/supports-string;1"].createInstance(Ci.nsISupportsString);
      payload.data = read(request);
      Services.obs.notifyObservers(payload, 'dromyuq-dynamic-rules-command', null);
      write(file('dynamic-response-' + index + '.json'), payload.data);
    } catch (e) { write(file('dynamic-response-' + index + '.json'), JSON.stringify({bridgeError: String(e)})); }
    index++;
  }, 50, Ci.nsITimer.TYPE_REPEATING_SLACK);
}
function shutdown() { if (timer) timer.cancel(); }
function install() {} function uninstall() {}
'''


def check_dynamic_editor(args, stand, profile_root, report):
    row = report["dynamic_editor"] = {"steps": [], "errors": []}
    profile = create_profile(profile_root, "dynamic-editor")
    stage(profile, args.xpi)
    fixture = Path(__file__).with_name("status-probe")
    probe = args.evidence / "dynamic-command-probe.xpi"
    with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
        package.write(fixture / "install.rdf", "install.rdf")
        package.writestr("bootstrap.js", DYNAMIC_COMMAND_PROBE)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "dromyuq-rules.txt").write_text("/dynamic-editor-target$script\n", encoding="utf-8")
    disk = profile / "dromyuq-dynamic-rules.txt"
    disk.write_text("", encoding="utf-8")
    allow = "127.0.0.1 127.0.0.1 * allow\n"
    browser = None
    index = 0
    current = None
    port = stand.server_port
    def command(payload):
        nonlocal index
        index += 1
        request = profile / f"dynamic-command-{index}.json"
        temporary = request.with_suffix(".tmp")
        temporary.write_text(json.dumps(payload), encoding="utf-8")
        temporary.replace(request)
        response = read_status_probe(browser, args.timeout, f"dynamic-response-{index}.json")
        row["steps"].append({"request": payload, "response": response})
        return response
    def network(label, allowed):
        nonlocal current
        run = stand.new_run("dynamic-editor-" + label)
        url = f"http://127.0.0.1:{port}/pattern-test?run={run}"
        target = f"http://127.0.0.1:{port}/dynamic-editor-target?run={run}&pattern=target"
        stand.runs[run]["pattern_cases"] = [{"name": "target", "url": target, "image": False}]
        if current is None:
            raise RuntimeError("Network fixture has no warm page")
        with stand.lock:
            stand.runs[current]["next"] = url
        case = stand.runs[run]
        if not case["ready"].wait(args.timeout) or browser.process.poll() is not None:
            raise RuntimeError(f"No dynamic editor network result: {label}")
        with stand.lock:
            page = case["result"]
            hits = [e for e in case["requests"] if e["method"] == "GET" and e["path"] == "/dynamic-editor-target"]
        row["steps"].append({"network": label, "page": page, "hits": len(hits)})
        if bool(hits) is not allowed or page.get("target", {}).get("executed") is not allowed:
            raise RuntimeError(f"Unexpected network decision for {label}: {page!r}, {len(hits)} GETs")
        current = run
    try:
        warm = stand.new_run("dynamic-editor-warm")
        stand.runs[warm]["pattern_cases"] = []
        # A normal loopback page polls /next after posting its result.
        current = warm
        browser = Browser(args.browser, profile, stand.url(warm))
        wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
        initial = command({"action": "get"})
        if not initial.get("ok") or initial.get("workingText") != "" or initial.get("dirty"):
            raise RuntimeError(f"Unexpected initial dynamic state: {initial!r}")
        network("static", False)
        changed = command({"action": "apply", "revision": initial["revision"], "text": allow})
        if not changed.get("ok") or not changed.get("dirty") or disk.read_bytes() != b"":
            raise RuntimeError(f"Apply did not remain temporary: {changed!r}")
        network("applied", True)
        stale = command({"action": "save", "revision": initial["revision"]})
        if stale.get("ok") or disk.read_bytes() != b"":
            raise RuntimeError(f"Stale save changed disk: {stale!r}")
        invalid = command({"action": "apply", "revision": changed["revision"], "text": "not a dynamic rule\n"})
        if invalid.get("ok") or disk.read_bytes() != b"":
            raise RuntimeError(f"Invalid apply accepted: {invalid!r}")
        reverted = command({"action": "revert", "revision": changed["revision"]})
        if not reverted.get("ok") or reverted.get("dirty"):
            raise RuntimeError(f"Revert failed: {reverted!r}")
        network("reverted", False)
        changed = command({"action": "apply", "revision": reverted["revision"], "text": allow})
        saved = command({"action": "save", "revision": changed["revision"]})
        if not saved.get("ok") or saved.get("dirty") or disk.read_text(encoding="utf-8") != allow:
            raise RuntimeError(f"Save failed: {saved!r}")
        network("saved", True)
        browser.close()
        if not browser.graceful:
            raise RuntimeError("Browser did not exit before persistence check")
        index = 0
        for item_index in range(1, 8):
            (profile / f"dynamic-command-{item_index}.json").unlink(missing_ok=True)
            (profile / f"dynamic-response-{item_index}.json").unlink(missing_ok=True)
        warm = stand.new_run("dynamic-editor-restart-warm")
        current = warm
        browser = Browser(args.browser, profile, stand.url(warm))
        wait_diagnostic(browser, 0, "startup abi=1", args.timeout)
        network("after-restart", True)
        saved = command({"action": "get"})
        if not saved.get("ok") or saved.get("savedText") != allow or saved.get("dirty"):
            raise RuntimeError(f"Saved state did not survive restart: {saved!r}")
        changed = command({"action": "apply", "revision": saved["revision"], "text": ""})
        external = "127.0.0.1 * * noop\n"
        disk.write_text(external, encoding="utf-8")
        conflict = command({"action": "save", "revision": changed["revision"]})
        if conflict.get("ok") or disk.read_text(encoding="utf-8") != external:
            raise RuntimeError(f"External change was overwritten: {conflict!r}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        if browser:
            browser.close()
            row["graceful_exit"] = browser.graceful
            row["native_log"] = diagnostic_lines(profile)
            if not browser.graceful:
                row["errors"].append("Dynamic editor browser did not quit gracefully")


def check_dynamic_rules(args, stand, profile_root, probe, report):
    profile = create_profile(profile_root, "dynamic-rules")
    hosts = ("sub.page.one.test", "page.two.test", "block.dromyuq.test", "allow.dromyuq.test",
             "noop.dromyuq.test", "control.dromyuq.test", "frame.third.test", "same.one.test",
             "type.dromyuq.test", "image.one.test")
    with (profile / "user.js").open("a", encoding="utf-8") as output:
        output.write('\nuser_pref("network.proxy.type", 0);\n'
                     'user_pref("network.dns.disableIPv6", true);\n'
                     'user_pref("network.dns.localDomains", "' + ",".join(hosts) + '");\n')
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "reload-probe").touch()
    manual = "/dynamic/static.js$script\n"
    (profile / "dromyuq-rules.txt").write_text(manual, encoding="utf-8")
    rules = profile / "dromyuq-dynamic-rules.txt"
    dynamic = ("page.one.test block.dromyuq.test * block\n"
               "page.one.test allow.dromyuq.test * allow\n"
               "page.one.test noop.dromyuq.test * noop\n"
               "page.one.test control.dromyuq.test * allow\n"
               "page.one.test * 3p-script block\n"
               "page.one.test * 1p-script allow\n"
               "page.one.test * image block\n")
    rules.write_text(dynamic, encoding="utf-8")
    row = {"scenario": "dynamic-rules", "scenarios": [], "status": [], "errors": [],
           "oracle": {"dynamic": dynamic, "static": manual}}
    report["dynamic_rules"] = row
    port = stand.server_port

    def new_case(host, frame=False):
        run = stand.new_run("dynamic-frame" if frame else "dynamic-page")
        specs = [("frame", "block.dromyuq.test", "control")] if frame else [
            ("block", "block.dromyuq.test", "control"),
            ("allow", "allow.dromyuq.test", "static"),
            ("noop", "noop.dromyuq.test", "static"),
            ("noop-control", "noop.dromyuq.test", "control"),
            ("control", "control.dromyuq.test", "control"),
            ("first-type", "same.one.test", "static"),
            ("third-type", "type.dromyuq.test", "control"),
            ("image-type", "image.one.test", "control")]
        requests = [{"name": name, "url": f"http://{destination}:{port}/dynamic/{path}.js?run={run}&pattern={name}",
                     "image": name == "image-type"} for name, destination, path in specs]
        stand.runs[run]["pattern_cases"] = requests
        page = "dynamic-frame-test" if frame else "pattern-test"
        return run, f"http://{host}:{port}/{page}?run={run}", requests

    def check(browser, run, origin, requests, source_one, frame, label, offset):
        case = stand.runs[run]
        deadline = time.monotonic() + args.timeout
        while not case["ready"].wait(0.2):
            if browser.process.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError(f"No dynamic rules result for {label}")
        with stand.lock:
            events = list(case["requests"])
        gets = [event for event in events if event["method"] == "GET"]
        for item in requests:
            name = item["name"]
            blocked = (source_one if name in ("block", "frame", "third-type", "image-type") else
                       not source_one if name in ("allow", "first-type") else name == "noop")
            parsed = urlsplit(item["url"])
            observed = [event for event in gets if event["path"] == parsed.path and
                        event["query"] == parsed.query and event["host"] == parsed.netloc]
            marker = case["result"] if frame else case["result"].get(name, {})
            if (len(observed) != int(not blocked) or marker.get("loaded") is not (not blocked) or
                    marker.get("executed") is not (not blocked)):
                raise RuntimeError(f"{label}/{name}: unexpected request or execution: {marker!r}")
        if (sum(event["method"] == "POST" and event["path"] == "/result" for event in events) != 1 or
                any(event["status"] != 200 or event["bytes"] == 0 for event in events)):
            raise RuntimeError(f"{label}: unexpected HTTP response")
        if frame and sum(event["path"] == "/dynamic-frame-child" for event in gets) != 1:
            raise RuntimeError(f"{label}: cross-origin frame did not load")
        row["scenarios"].append({"scenario": label, "origin": origin, "pid": browser.process.pid,
                                 "requests": requests, "http": events, "page": case["result"],
                                 "native_log": diagnostic_lines(profile)[offset:], "errors": []})

    current, origin, requests = new_case(hosts[0])
    browser = Browser(args.browser, profile, origin)
    row["pid"] = browser.process.pid
    try:
        result = read_status_probe(browser, args.timeout)
        if "error" in result:
            raise RuntimeError(result["error"])
        initial = result["snapshots"][0]
        row["status"].append(initial)
        if initial["dynamicRules"] != "Loaded" or initial["dynamicDetail"]:
            raise RuntimeError(f"Unexpected initial dynamic status: {initial!r}")
        check(browser, current, origin, requests, True, False, "before-source-one", 0)
        for index, (host, frame, label) in enumerate((
                (hosts[1], False, "before-source-two"),
                (hosts[0], True, "before-frame-source-one"),
                (hosts[1], True, "before-frame-source-two"),
                (hosts[0], False, "retained-source-one"),
                (hosts[1], False, "retained-source-two"),
                (hosts[0], True, "retained-frame-source-one"),
                (hosts[1], True, "retained-frame-source-two"))):
            if index == 3:
                rules.write_text("page.one.test block.dromyuq.test * block\ninvalid\n", encoding="utf-8")
                (profile / "reload-1.go").touch()
                status = read_status_probe(browser, args.timeout, "reload-1.json")
                row["status"].append(status)
                if (status["dynamicRules"] != "Previous rules kept" or
                        status["dynamicDetail"] != "Invalid dynamic rule at line 2."):
                    raise RuntimeError(f"Unexpected dynamic reload status: {status!r}")
            offset = len(diagnostic_lines(profile))
            following, origin, requests = new_case(host, frame)
            with stand.lock:
                stand.runs[current]["next"] = origin
            check(browser, following, origin, requests, host == hosts[0], frame, label, offset)
            current = following
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        try:
            (profile / "reload-stop").touch()
            done = read_status_probe(browser, 2, "reload-done.json")
            if "error" in done:
                row["errors"].append(done["error"])
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")


def check_reload(args, stand, profile_root, probe, report):
    both = ({"ad"}, True)
    invalid = BLOCK_RULE + "/bad/$unknown"
    reloaded = "Rules reloaded."
    loaded = ("Active", "Loaded", "", True)
    failed = ("Inactive", "Load failed", "Invalid rule at line 2.", True)
    cases = (
        ("replace-rules", BOTH_RULES, loaded, both, (
            ("invalid", invalid, ("Active", "Previous rules kept", "Invalid rule at line 2.", True), both),
            ("unreadable", None,
             ("Active", "Previous rules kept", "Rules path must be a regular file.", True), both),
            ("different", "||127.0.0.1^$script", ("Active", "Loaded", reloaded, True),
             ({"ad", "ok", "control"}, False)),
            ("empty", "", ("Active", "Empty file", reloaded, True), (set(), False)),
            ("restored", BOTH_RULES, ("Active", "Loaded", reloaded, True), both),
        )),
        ("recover-rules", invalid, failed, None, (
            ("repair", BOTH_RULES, ("Active", "Loaded", reloaded, True), both),
        )),
    )
    for name, initial, initial_status, expected, steps in cases:
        profile = create_profile(profile_root, name)
        stage(profile, args.xpi)
        stage(profile, probe, "dromyuq-status-probe")
        rules = profile / "dromyuq-rules.txt"
        rules.write_text(initial, encoding="utf-8")
        (profile / "reload-probe").touch()

        current = stand.new_run(name)
        browser = Browser(args.browser, profile, stand.url(current))
        row = {"scenario": name, "pid": browser.process.pid, "scenarios": [],
               "status": [], "errors": []}
        report["reloads"].append(row)
        try:
            dialog = read_status_probe(browser, args.timeout)
            if "error" in dialog:
                raise RuntimeError(dialog["error"])
            initial_snapshot, = dialog["snapshots"]
            require_status(initial_snapshot, initial_status)
            row["status"].append(initial_snapshot)
            check_run(stand, current, browser, 0, expected, row, args.timeout)

            for index, (stage_name, source, status, expected) in enumerate(steps, 1):
                if source is None:
                    # In this disposable profile a directory makes the rules path unreadable as a file.
                    rules.unlink()
                    rules.mkdir()
                else:
                    if rules.is_dir():
                        rules.rmdir()
                    candidate = rules.with_suffix(".tmp")
                    candidate.write_text(source, encoding="utf-8")
                    candidate.replace(rules)
                (profile / f"reload-{index}.go").touch()
                snapshot = read_status_probe(browser, args.timeout, f"reload-{index}.json")
                require_status(snapshot, status)
                row["status"].append(snapshot)
                offset = len(diagnostic_lines(profile))
                upcoming = stand.new_run(f"{name}-{stage_name}")
                stand.advance(current, upcoming)
                check_run(stand, upcoming, browser, offset, expected, row, args.timeout)
                current = upcoming
        except (OSError, RuntimeError) as error:
            row["errors"].append(str(error))
        finally:
            try:
                (profile / "reload-stop").touch()
                result = read_status_probe(browser, 2, "reload-done.json")
                if "error" in result:
                    row["errors"].append(result["error"])
            except (OSError, RuntimeError) as error:
                row["errors"].append(str(error))
            finally:
                browser.close()
            row["graceful_exit"] = browser.graceful
            if not browser.graceful:
                row["errors"].append("Browser did not exit normally: " + browser.close_message)
        if row["errors"]:
            print(f"{name}: {'; '.join(row['errors'])}", flush=True)


def measure(rows):
    return {key: statistics.median(row[key] for row in rows)
            for key in ("spawn_to_html_ms", "spawn_to_result_ms")}


def check_upgrade(args, stand, profile_root, probe, report):
    profile = create_profile(profile_root, "upgrade")
    rules = profile / "dromyuq-rules.txt"
    original = BOTH_RULES.encode("utf-8")
    rules.write_bytes(original)
    imported_rules = profile / "dromyuq-imported-filters.txt"
    original_import = b"/control.js$script\n"
    with zipfile.ZipFile(args.upgrade_from) as baseline:
        has_import = any(name.rsplit("/", 1)[-1] == "filter-import.jsm" for name in baseline.namelist())
    if has_import:
        imported_rules.write_bytes(original_import)
    row = {"old_sha256": sha(args.upgrade_from), "candidate_sha256": sha(args.xpi),
           "manual_rules_sha256": hashlib.sha256(original).hexdigest(),
           "imported_rules_sha256": hashlib.sha256(original_import).hexdigest() if has_import else None,
           "stages": [], "errors": []}
    report["upgrade"] = row

    def run_stage(name, package, status_probe):
        stage(profile, package, "upgrade-" + name)
        if status_probe:
            stage(profile, probe, "upgrade-status-probe")
            (profile / "import-probe").touch()
        offset = len(diagnostic_lines(profile))
        run = stand.new_run("upgrade-" + name)
        browser = Browser(args.browser, profile, stand.url(run))
        item = {"stage": name, "pid": browser.process.pid, "errors": []}
        row["stages"].append(item)
        try:
            if status_probe:
                status = read_status_probe(browser, args.timeout)
                item["status"] = status
                if "error" in status:
                    raise RuntimeError(status["error"])
                require_status(status["snapshots"][0], ("Active", "Loaded", "", True))
                expected_import = "1 active rule" if has_import else "None"
                if status["import"]["imported"] != expected_import:
                    raise RuntimeError("Unexpected imported list after upgrade")
            evidence = {"scenarios": []}
            blocked = {"ad", "control"} if has_import else {"ad"}
            decisions = {"ad": (1, 1), "ok": (2, 2), "control": (1, 1), "pixel": (0, 0)} if has_import else None
            check_run(stand, run, browser, offset, (blocked, True), evidence, args.timeout, decisions)
            item["http"] = evidence["scenarios"][0]
            item["installed"] = installed_parts(profile, package_parts(package))
            if rules.read_bytes() != original:
                raise RuntimeError("Manual rules changed during upgrade")
            item["manual_rules_sha256"] = sha(rules)
            if has_import:
                if imported_rules.read_bytes() != original_import:
                    raise RuntimeError("Imported rules changed during upgrade")
                item["imported_rules_sha256"] = sha(imported_rules)
        finally:
            if status_probe:
                try:
                    (profile / "import-stop").touch()
                    done = read_status_probe(browser, 2, "import-done.json")
                    if "error" in done:
                        item["errors"].append(done["error"])
                except (OSError, RuntimeError) as error:
                    item["errors"].append(str(error))
            browser.close()
            item["graceful_exit"] = browser.graceful
            if not browser.graceful:
                item["errors"].append("Browser did not exit normally")
            row["errors"].extend(item["errors"])

    try:
        old_parts = package_parts(args.upgrade_from)
        candidate_parts = package_parts(args.xpi)
        old_code = {name.split("/")[-1]: digest for name, digest in old_parts.items()
                    if name != "install.rdf"}
        candidate_code = {name.split("/")[-1]: digest for name, digest in candidate_parts.items()
                          if name != "install.rdf"}
        if old_code == candidate_code:
            raise RuntimeError("Old and candidate executable components are identical")
        run_stage("old", args.upgrade_from, False)
        if not row["errors"]:
            run_stage("candidate", args.xpi, True)
    except (OSError, RuntimeError, KeyError, zipfile.BadZipFile) as error:
        row["errors"].append(str(error))


def check_dynamic_ui(args, stand, profile_root, report, probe=None):
    row = report["dynamic_ui"] = {"errors": []}
    if probe is None:
        fixture = Path(__file__).with_name("status-probe")
        probe = args.evidence / "status-probe.xpi"
        with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
            for name in ("install.rdf", "bootstrap.js"):
                package.write(fixture / name, name)
    profile = create_profile(profile_root, "dynamic-ui")
    stage(profile, args.xpi)
    stage(profile, probe, "dromyuq-status-probe")
    (profile / "dynamic-ui-probe").touch()
    run = stand.new_run("dynamic-ui")
    browser = Browser(args.browser, profile, stand.url(run))
    try:
        row["probe"] = read_status_probe(browser, args.timeout)
        if "error" in row["probe"]:
            raise RuntimeError(row["probe"]["error"])
        editor = row["probe"]["editor"]
        text = "127.0.0.1 127.0.0.1 * allow\n"
        if (not editor["opened"]["visible"] or not editor["edited"]["apply"] or
                editor["applied"]["apply"] or not editor["applied"]["save"] or
                editor["applied"]["text"] != text or editor["saved"]["save"] or
                editor["saved"]["text"] != text or not editor["invalid"]["message"] or
                editor["invalid"]["message"] == editor["saved"]["message"] or
                editor["invalid"]["text"] != "not a dynamic rule\n" or
                editor["reverted"]["text"] != text or editor["reverted"]["apply"] or
                (profile / "dromyuq-dynamic-rules.txt").read_text(encoding="utf-8") != text):
            raise RuntimeError(f"Unexpected dynamic editor state: {editor!r}")
    except (OSError, RuntimeError, KeyError) as error:
        row["errors"].append(str(error))
    finally:
        browser.close()
        row["graceful_exit"] = browser.graceful
        if not browser.graceful:
            row["errors"].append("Dynamic editor browser did not quit gracefully")


def exercise(args, stand, profile_root, report):
    exe, xpi = args.browser, args.xpi
    both = ({"ad"}, True)
    baseline_samples, enabled_samples = [], []

    def launch(label, profile, expected=None, check_prefix=None):
        run = stand.new_run(label)
        offset = len(diagnostic_lines(profile))
        browser = Browser(exe, profile, stand.url(run))
        try:
            row = check_run(stand, run, browser, offset, expected, report, args.timeout)
            if check_prefix is not None:
                wait_diagnostic(browser, offset, check_prefix, args.timeout)
            return browser, run, row
        except BaseException:
            browser.close()
            raise

    def closed(browser, row):
        browser.close()
        row["graceful_exit"] = browser.graceful
        row["close_message"] = browser.close_message
        if not browser.graceful:
            row["errors"].append("Browser did not exit normally")
            print("Browser did not exit normally: " + browser.close_message, flush=True)

    for index in range(args.samples):
        baseline = create_profile(profile_root, f"baseline-{index + 1}")
        browser, _, row = launch(f"baseline-{index + 1}", baseline)
        closed(browser, row)
        baseline_samples.append(row)

    active = create_profile(profile_root, "active")
    stage(active, xpi)
    rules = active / "dromyuq-rules.txt"
    browser, _, row = launch("missing-rules", active, (set(), False), "startup abi=1")
    closed(browser, row)
    rules.write_text("", encoding="utf-8")
    browser, _, row = launch("empty-rules", active, (set(), False), "startup abi=1")
    closed(browser, row)
    # Exercise the UTF-8 marker emitted by some Windows editors.
    rules.write_text(BLOCK_RULE, encoding="utf-8-sig")
    browser, _, row = launch("block-only", active, ({"ad", "ok"}, False), "startup abi=1")
    closed(browser, row)
    installed = active / "extensions" / ADDON
    with zipfile.ZipFile(xpi) as package:
        library = installed / NATIVE_ENTRY
        if not library.is_file() or library.read_bytes() != package.read(NATIVE_ENTRY):
            raise RuntimeError("The native library was not unpacked from the tested package.")

    rules.write_text(BOTH_RULES, encoding="utf-8")
    browser, _, row = launch("with-exception", active, both, "startup abi=1")
    closed(browser, row)

    for index in range(args.samples):
        # Fresh profile and XPI installation per startup comparison sample.
        sample = create_profile(profile_root, f"timing-active-{index + 1}")
        stage(sample, xpi)
        (sample / rules.name).write_text(BOTH_RULES, encoding="utf-8")
        browser, _, row = launch(f"timing-active-{index + 1}", sample, both, "startup abi=1")
        closed(browser, row)
        enabled_samples.append(row)
    report["timing"] = {"samples_per_state": args.samples,
                        "baseline_median_ms": measure(baseline_samples),
                        "active_median_ms": measure(enabled_samples)}

    invalid = create_profile(profile_root, "invalid-rules")
    stage(invalid, xpi)
    (invalid / rules.name).write_text(BLOCK_RULE + "/bad/$unknown", encoding="utf-8")
    browser, _, row = launch("invalid-rules", invalid, None, "inactive Invalid rule at line 2.")
    closed(browser, row)

    broken_xpi = args.evidence / "negative-missing-library.xpi"
    without_library(xpi, broken_xpi)
    negative = create_profile(profile_root, "negative")
    stage(negative, broken_xpi)
    (negative / rules.name).write_text(BOTH_RULES, encoding="utf-8")
    browser, _, row = launch("missing-native-library", negative, None, "inactive Installed native library")
    closed(browser, row)

    browser, current, row = launch("restart-with-exception", active, both, "startup abi=1")
    try:
        if not args.skip_ui:
            print(f"UI checkpoint, PID {browser.process.pid}: open about:addons in a new tab; disable DromYuq.",
                  flush=True)
            offset = wait_diagnostic(browser, len(diagnostic_lines(active)),
                                     "shutdown", args.ui_timeout)
            moved = library.with_suffix(".test")
            library.rename(moved)
            try:
                report["disabled_library_can_be_renamed"] = True
            finally:
                moved.rename(library)
            next_run = stand.new_run("disabled-in-same-process")
            stand.advance(current, next_run)
            check_run(stand, next_run, browser, offset, None, report, args.timeout)
            print(f"UI checkpoint, PID {browser.process.pid}: enable DromYuq again.", flush=True)
            offset = wait_diagnostic(browser, len(diagnostic_lines(active)),
                                     "startup abi=1", args.ui_timeout)
            final_run = stand.new_run("re-enabled-in-same-process")
            stand.advance(next_run, final_run)
            check_run(stand, final_run, browser, offset, both, report, args.timeout)
        else:
            report["skipped"] = ["disabled-in-same-process", "re-enabled-in-same-process"]
    finally:
        closed(browser, row)


def main():
    parser = argparse.ArgumentParser(
        description="Exercise an installed DromYuq XPI in a separate Pale Moon 64-bit profile.",
        epilog=("Creates new evidence and browser profile directories, uses only a local HTTP "
                "test server, and closes its own browser instances. Exit 0 means every "
                "selected check passed; exit 1 is a test/runtime failure; exit 2 is invalid input."))
    parser.add_argument("--browser", type=Path, required=True, help="stock Pale Moon executable for Windows, Linux or macOS")
    parser.add_argument("--xpi", type=Path, required=True, help="Release DromYuq XPI")
    parser.add_argument("--profiles", type=Path, required=True, help="base for a new run directory")
    parser.add_argument("--evidence", type=Path, required=True, help="new directory for JSON and logs")
    parser.add_argument("--timeout", type=int, default=25, help="per-page seconds (default: 25)")
    parser.add_argument("--ui-timeout", type=int, default=240,
                        help="seconds for each live toggle (default: 240)")
    parser.add_argument("--samples", type=int, default=3, help="startup samples per state (default: 3)")
    parser.add_argument("--filter-list", type=Path,
                        help="optional local UTF-8 filter list for an additional import check")
    parser.add_argument("--trust-filter-list-sha256",
                        help="require this SHA-256 and trust those exact list bytes in the disposable audit profile")
    parser.add_argument("--import-diagnostics", type=Path,
                        help="native import_diagnostics executable to reconcile filter-list capacity skips")
    parser.add_argument("--upgrade-from", type=Path,
                        help="optional older platform XPI to upgrade in a new disposable profile")
    parser.add_argument("--skip-ui", action="store_true", help="omit both manual loopback toggle checkpoints")
    focused = parser.add_mutually_exclusive_group()
    focused.add_argument("--request-cookie-filter-only", action="store_true",
                         help="exercise Cookie request predicates and replay the related response-header control")
    focused.add_argument("--filter-list-only", action="store_true",
                         help="audit only the local list passed with --filter-list")
    focused.add_argument("--dynamic-ui-only", action="store_true",
                         help="run the installed XUL dynamic rules editor check only")
    focused.add_argument("--html-script-id-only", action="store_true",
                         help="verify scoped HTML script IDs and whole-response fallbacks")
    focused.add_argument("--html-script-alternation-only", action="store_true",
                         help="verify bounded alternation in scoped HTML script filters")
    focused.add_argument("--html-rule-only", action="store_true",
                        help="run the isolated imported HTML rule and pass-through checks only")
    focused.add_argument("--html-head-attributes-only", action="store_true",
                         help="verify supported HTML head selectors, header controls and actual preload requests")
    focused.add_argument("--adsbygoogle-replacement-only", action="store_true",
                         help="verify the local adsbygoogle façade and placeholders with native CSP controls")
    focused.add_argument("--html-entity-script-text-only", action="store_true",
                         help="verify scoped literal equality text and HTML pass-through controls")
    focused.add_argument("--dynamic-editor-only", action="store_true",
                        help="run the isolated dynamic rules command and network lifecycle check only")
    focused.add_argument("--xhr-abort-traffic-only", action="store_true",
                        help="run the warmed XHR abort and retry traffic regression only")
    focused.add_argument("--xhr-events-only", action="store_true",
                        help="run the warmed active and excepted XHR event checks only")
    focused.add_argument("--ipv6-filter-only", action="store_true",
                         help="run the IPv6 loopback hostname filtering checks only")
    focused.add_argument("--hostname-underscore-only", action="store_true",
                        help="run the loopback underscore hostname filtering check only")
    focused.add_argument("--popup-class-only", action="store_true",
                         help="check anchored popup predicates alongside existing scriptlet coverage")
    focused.add_argument("--scriptlet-wide-scope-only", action="store_true",
                         help="run the scoped scriptlet membership boundary check only")
    focused.add_argument("--query-brackets-only", action="store_true",
                         help="run the loopback literal bracket query checks only")
    focused.add_argument("--dot-js-third-party-only", action="store_true",
                         help="run dot-led third-party script filtering checks only")
    focused.add_argument("--webtracking-domain-only", action="store_true",
                         help="run the scoped webtracking resource checks only")
    focused.add_argument("--webtracking-overflow-only", action="store_true",
                         help="run webtracking checks after filling source scope capacity")
    focused.add_argument("--cookie-remover-only", action="store_true",
                         help="run isolated JS-visible cookie removal checks only")
    focused.add_argument("--set-cookie-reload-only", action="store_true",
                         help="run isolated set-cookie and bounded reload checks only")
    focused.add_argument("--remove-attr-stay-only", action="store_true",
                         help="run the persistent remove-attr browser check only")
    focused.add_argument("--procedural-regex-only", action="store_true",
                         help="run the procedural regex fixture and observation diagnostics only")
    focused.add_argument("--network-regex-only", action="store_true",
                         help="verify bounded imported network regexes against local wire traffic")
    focused.add_argument("--matches-pseudo-only", action="store_true",
                         help="verify bounded computed pseudo-content matching")
    focused.add_argument("--matches-path-only", action="store_true",
                         help="verify scoped path guards, structural selectors and mutations")
    focused.add_argument("--watch-attr-class-only", action="store_true",
                         help="verify watched class removal, mutations, and cosmetic exceptions")
    parser.add_argument("--procedural-marker-gc", action="store_true",
                        help="force a test-only garbage collection before procedural text removal")
    focused.add_argument("--chartbeat-resource-only", action="store_true",
                         help="run the isolated Chartbeat resource and redirect controls only")
    focused.add_argument("--fingerprint2-redirect-only", action="store_true",
                         help="run the isolated fingerprint2 facade replacement check only")
    focused.add_argument("--trusted-node-text-only", action="store_true",
                         help="run the trusted inline parser text replacement browser check only")
    focused.add_argument("--trusted-storage-timestamps-only", action="store_true",
                         help="run trusted storage timestamp expansion checks only")
    focused.add_argument("--quoted-storage-scriptlets-only", action="store_true",
                         help="verify scoped quoted storage scriptlets, exceptions and trust")
    focused.add_argument("--trusted-selector-arguments-only", action="store_true",
                         help="run trusted DOM selector argument checks only")
    focused.add_argument("--text-removal-targets-only", action="store_true",
                         help="run removal of ordinary text and noscript nodes and the existing rmnt checks")
    focused.add_argument("--abp-properties-only", action="store_true",
                         help="run scoped stylesheet-property and normal cosmetic controls")
    focused.add_argument("--ima-resource-only", action="store_true",
                         help="run the IMA redirect and SDK lifecycle browser checks")
    focused.add_argument("--dddata-popup-only", action="store_true",
                         help="run custom-scheme popup filtering controls")
    focused.add_argument("--trusted-json-edit-only", action="store_true",
                         help="run trusted JSON edits and trust revocation browser checks")
    focused.add_argument("--easyprivacy-five-only", action="store_true",
                         help="run five EasyPrivacy pattern and request controls")
    focused.add_argument("--html-insert-stack-only", action="store_true",
                         help="verify the native HTMLElement insertBefore stack selector and restoration")
    focused.add_argument("--decode-stack-only", action="store_true",
                         help="verify the scoped negative decodeURI stack pattern")
    focused.add_argument("--admiral-stack-only", action="store_true",
                         help="run the scoped admiral page-global stack abort and reload check")
    focused.add_argument("--current-script-ordered-only", action="store_true",
                         help="verify bounded ordered literals in current-script rules")
    focused.add_argument("--native-static-stack-only", action="store_true",
                         help="run native static stack guards and reload checks")
    focused.add_argument("--fetch-mode-and-finite-url-only", action="store_true",
                         help="run fetch mode, finite URL and reload controls")
    focused.add_argument("--source-entities-only", action="store_true",
                         help="run source entity and exclusion network controls")
    focused.add_argument("--json-descendants-only", action="store_true",
                         help="run bounded trusted JSON descendant editing checks")
    focused.add_argument("--entity-script-regex-only", action="store_true",
                         help="check first-party entity script regexes and existing network matching")
    focused.add_argument("--entity-path-only", action="store_true",
                         help="run source entity literal and wildcard path network controls")
    focused.add_argument("--entity-denyallow-only", action="store_true",
                         help="run source entity and denyallow frame/fetch controls")
    focused.add_argument("--static-stack-disjoint-only", action="store_true",
                         help="run disjoint and overlapping static stack guard controls")
    focused.add_argument("--empty-text-image-only", action="store_true",
                         help="run empty text image redirects and import controls")
    focused.add_argument("--filtered-json-only", action="store_true",
                         help="run trusted filtered JSON editing controls")
    focused.add_argument("--native-script-noop-only", action="store_true",
                         help="run scoped native script event noop controls")
    focused.add_argument("--json-prune-wildcard-only", action="store_true",
                         help="run scoped JSON prune wildcard and bounded deletion checks")
    focused.add_argument("--json-descendant-filter-only", action="store_true",
                         help="check scoped delete-only JSON.parse descendant filters")
    focused.add_argument("--json-descendant-delete-only", action="store_true",
                         help="verify native deletion of named JSON descendants and their children")
    focused.add_argument("--json-wildcard-alias-only", action="store_true",
                         help="run privileged private wildcard alias regression proof")
    focused.add_argument("--trusted-set-attr-only", action="store_true",
                         help="run trusted passive attribute and trust revocation checks")
    focused.add_argument("--json-response-prune-only", action="store_true",
                         help="run imported JSON response pruning and pass-through checks")
    focused.add_argument("--prevent-innerhtml-only", action="store_true",
                         help="run scoped native innerHTML prevention and reload controls")
    focused.add_argument("--json-response-reload-only", action="store_true",
                         help="run in-flight JSON response rule reload checks")
    focused.add_argument("--json-response-text-only", action="store_true",
                         help="run private JSON response text comparisons for native Fetch and XHR")
    focused.add_argument("--filtered-json-response-only", action="store_true",
                         help="run filtered JSON response array and object checks")
    focused.add_argument("--descendant-json-response-only", action="store_true",
                         help="run trusted descendant response edits, composition and trust revocation")
    focused.add_argument("--composed-json-response-only", action="store_true",
                         help="run composed JSON response source order and trust revocation checks")
    focused.add_argument("--implicit-query-prune-only", action="store_true",
                         help="run implicit query pruning and typed request controls")
    focused.add_argument("--document-query-prune-only", action="store_true",
                         help="run top-level document query pruning and navigation controls")
    focused.add_argument("--document-regex-only", action="store_true",
                         help="verify explicit document regexes, strict blocking, exceptions and cancellation")
    focused.add_argument("--trusted-uri-transform-only", action="store_true",
                         help="verify literal URI transforms, native redirects, trust and document controls")
    focused.add_argument("--urlskip-only", action="store_true",
                         help="verify trusted URL skipping and native navigation between two local origins")
    focused.add_argument("--navigator-gpc-only", action="store_true",
                         help="observe scoped Navigator GPC rules and verify native Sec-GPC preservation")
    args = parser.parse_args()
    if args.procedural_marker_gc and not args.procedural_regex_only:
        parser.error("--procedural-marker-gc requires --procedural-regex-only")
    if platform.system() not in ("Windows", "Linux", "Darwin"):
        parser.error("this harness supports Windows, Linux and macOS")
    if platform.system() == "Linux" and not shutil.which("wmctrl"):
        parser.error("Linux requires wmctrl and an EWMH-compatible window manager")
    if min(args.timeout, args.ui_timeout, args.samples) <= 0:
        parser.error("timeouts and samples must be positive")
    args.browser, args.xpi = args.browser.resolve(), args.xpi.resolve()
    if not args.browser.is_file() or not args.xpi.is_file() or args.evidence.exists():
        parser.error("browser and XPI must exist; evidence directory must be new")
    if args.filter_list is not None and not args.filter_list.is_file():
        parser.error("filter-list must name an existing file")
    if args.filter_list_only and args.filter_list is None:
        parser.error("filter-list-only requires --filter-list")
    if args.trust_filter_list_sha256 is not None:
        if not args.filter_list_only or not re.fullmatch(r"[A-Fa-f0-9]{64}", args.trust_filter_list_sha256):
            parser.error("trust-filter-list-sha256 requires --filter-list-only and a 64-digit hexadecimal SHA-256")
        args.trust_filter_list_sha256 = args.trust_filter_list_sha256.lower()
    if args.import_diagnostics is not None:
        args.import_diagnostics = args.import_diagnostics.resolve()
        if args.filter_list is None or not args.import_diagnostics.is_file():
            parser.error("import-diagnostics requires a filter list and an existing diagnostic executable")
    if args.upgrade_from is not None:
        args.upgrade_from = args.upgrade_from.resolve()
        if not args.upgrade_from.is_file():
            parser.error("upgrade-from must name an existing XPI")

    timestamp = datetime.now(timezone.utc)
    report = {"os": platform.platform(), "started_utc": timestamp.isoformat(),
              "xpi_sha256": sha(args.xpi), "browser": browser_info(args.browser),
              "scenarios": [], "status_dialogs": [], "reloads": [], "imports": []}
    args.evidence.mkdir(parents=True)
    profiles = args.profiles.resolve() / ("run-" + uuid.uuid4().hex)
    profiles.mkdir(parents=True)
    stand = IPv6Stand(args.evidence) if args.ipv6_filter_only else Stand(args.evidence)
    worker = threading.Thread(target=stand.serve_forever)
    worker.start()
    try:
        if args.request_cookie_filter_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "request-cookie-status-probe.xpi"
            with zipfile.ZipFile(probe, "w", zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_request_cookie_filter(args, stand, profiles, probe, report)
            check_header_filter(args, stand, profiles, report)
        elif args.filter_list_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_real_list(args, profiles, probe, report)
        elif args.matches_path_only:
            check_matches_path(args, stand, profiles, report)
        elif args.watch_attr_class_only:
            check_watch_attr_class(args, stand, profiles, report)
        elif args.matches_pseudo_only:
            check_matches_pseudo(args, stand, profiles, report)
        elif args.network_regex_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_regex_import(args, stand, profiles, probe, report)
        elif args.procedural_regex_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_procedural_regex(args, stand, profiles, probe, report)
        elif args.hostname_underscore_only:
            check_hostname_underscore(args, stand, profiles, report)
        elif args.popup_class_only:
            check_popup_class_scriptlet(args, stand, profiles, report)
            check_constant_scriptlet(args, stand, profiles, report)
        elif args.scriptlet_wide_scope_only:
            check_scriptlet_wide_scope(args, stand, profiles, report)
            check_constant_scriptlet(args, stand, profiles, report)
        elif args.webtracking_overflow_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_webtracking_domain(args, stand, profiles, report, saturated=True, probe=probe)
        elif args.webtracking_domain_only:
            check_webtracking_domain(args, stand, profiles, report)
        elif args.empty_text_image_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_empty_text_image(args, stand, profiles, probe, report)
        elif args.easyprivacy_five_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_easyprivacy_five(args, stand, profiles, probe, report)
        elif args.entity_script_regex_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_entity_script_regex(args, stand, profiles, report)
            check_entity_path(args, stand, profiles, probe, report)
            check_regex_import(args, stand, profiles, probe, report)
        elif args.entity_path_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_entity_path(args, stand, profiles, probe, report)
        elif args.entity_denyallow_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_entity_denyallow(args, stand, profiles, probe, report)
        elif args.source_entities_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_source_entities(args, stand, profiles, probe, report)
        elif args.dot_js_third_party_only:
            check_dot_js_third_party(args, stand, profiles, report)
        elif args.query_brackets_only:
            check_query_brackets(args, stand, profiles, report)
        elif args.set_cookie_reload_only:
            check_set_cookie_reload(args, stand, profiles, report)
        elif args.filtered_json_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_filtered_json(args, stand, profiles, probe, report)
        elif args.native_script_noop_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_native_script_noop(args, stand, profiles, report)
            check_native_script_noop_reload(args, stand, profiles, probe, report)
        elif args.json_prune_wildcard_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_json_prune_wildcard(args, stand, profiles, probe, report)
        elif args.json_response_reload_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_json_response_reload(args, stand, profiles, probe, report)
        elif args.descendant_json_response_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_composed_json_response(args, stand, profiles, probe, report, descendant=True)
        elif args.composed_json_response_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_composed_json_response(args, stand, profiles, probe, report)
            check_composed_json_boundaries(args, stand, profiles, probe, report)
        elif args.json_response_text_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_filtered_json_response(args, stand, profiles, probe, report, response_text=True)
        elif args.filtered_json_response_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_filtered_json_response(args, stand, profiles, probe, report)
        elif args.json_descendant_delete_only or args.json_descendant_filter_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            if args.json_descendant_delete_only:
                check_json_descendant_delete(args, stand, profiles, probe, report)
            check_json_descendant_filter(args, stand, profiles, probe, report)
        elif args.navigator_gpc_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_navigator_gpc(args, stand, profiles, probe, report)
        elif args.document_regex_only:
            check_document_filter(args, stand, profiles, report)
            check_document_filter(args, stand, profiles, report, regex=True)
            check_document_filter(args, stand, profiles, report, regex=True, destination_scoped=True)
        elif args.urlskip_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_urlskip(args, stand, profiles, probe, report)
            check_document_query_prune(args, stand, profiles, probe, report)
            check_trusted_uri_transform(args, stand, profiles, probe, report, extended=False)
        elif args.trusted_uri_transform_only or args.document_query_prune_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            if args.trusted_uri_transform_only:
                check_trusted_uri_transform(args, stand, profiles, probe, report)
            check_document_query_prune(args, stand, profiles, probe, report)
        elif args.implicit_query_prune_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_implicit_query_prune(args, stand, profiles, probe, report)
        elif args.json_response_prune_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_json_response_prune(args, stand, profiles, probe, report)
        elif args.prevent_innerhtml_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_prevent_innerhtml(args, stand, profiles, probe, report)
        elif args.json_wildcard_alias_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_json_wildcard_alias(args, stand, profiles, probe, report)
        elif args.json_descendants_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_json_descendants(args, stand, profiles, probe, report)
        elif args.trusted_json_edit_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_trusted_json_edit(args, stand, profiles, probe, report)
        elif args.static_stack_disjoint_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_static_stack_disjoint(args, stand, profiles, probe, report)
            check_native_static_conflict(args, stand, profiles, probe, report)
        elif args.html_insert_stack_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_html_insert_stack_abort(args, stand, profiles, probe, report)
        elif args.decode_stack_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_decode_stack_abort(args, stand, profiles, probe, report)
        elif args.admiral_stack_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_admiral_stack_abort(args, stand, profiles, probe, report)
        elif args.current_script_ordered_only:
            check_current_script_ordered(args, stand, profiles, report)
        elif args.native_static_stack_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_native_static_stack(args, stand, profiles, probe, report)
            check_native_static_conflict(args, stand, profiles, probe, report)
        elif args.fetch_mode_and_finite_url_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_fetch_mode_and_finite_url(args, stand, profiles, probe, report)
        elif args.trusted_set_attr_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_trusted_set_attr(args, stand, profiles, probe, report)
            check_trusted_set_attr_adoption(args, stand, profiles, report)
        elif args.trusted_selector_arguments_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_trusted_selector_arguments(args, stand, profiles, probe, report)
        elif args.text_removal_targets_only:
            check_text_removal_targets(args, stand, profiles, report)
            check_rmnt_scriptlet(args, stand, profiles, report)
        elif args.abp_properties_only:
            check_abp_properties(args, stand, profiles, report)
            check_abp_properties_lifecycle(args, stand, profiles, report)
        elif args.trusted_storage_timestamps_only:
            check_trusted_storage_timestamps(args, stand, profiles, report)
        elif args.quoted_storage_scriptlets_only:
            check_trusted_storage_timestamps(args, stand, profiles, report, quoted_alias=True)
        elif args.fingerprint2_redirect_only:
            check_fingerprint2_redirect(args, stand, profiles, report)
        elif args.trusted_node_text_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_trusted_node_text(args, stand, profiles, report)
            check_trusted_node_text_hash_csp(args, stand, profiles, report)
            check_trusted_node_text_revocation(args, stand, profiles, probe, report)
            check_rmnt_scriptlet(args, stand, profiles, report)
        elif args.ima_resource_only:
            check_ima_resource(args, stand, profiles, report)
        elif args.dddata_popup_only:
            check_dddata_popup_filter(args, stand, profiles, report)
        elif args.chartbeat_resource_only:
            check_chartbeat_resource(args, stand, profiles, report)
        elif args.remove_attr_stay_only:
            check_remove_attr_stay(args, stand, profiles, report)
        elif args.cookie_remover_only:
            check_cookie_remover(args, stand, profiles, report)
        elif args.ipv6_filter_only:
            check_ipv6_filter(args, stand, profiles, report)
        elif args.xhr_events_only:
            check_xhr_scriptlet(args, stand, profiles, report, warmed=True)
        elif args.xhr_abort_traffic_only:
            check_xhr_abort_traffic(args, stand, profiles, report)
        elif args.html_script_id_only:
            check_html_rule(args, stand, profiles, report, script_id=True)
        elif args.html_script_alternation_only:
            check_html_rule(args, stand, profiles, report, script_alternation=True)
        elif args.html_rule_only:
            check_html_rule(args, stand, profiles, report)
        elif args.html_head_attributes_only:
            check_html_head_attributes(args, stand, profiles, report)
            check_html_rule(args, stand, profiles, report)
            check_html_rule(args, stand, profiles, report, script_id=True)
            check_html_rule(args, stand, profiles, report, script_alternation=True)
        elif args.adsbygoogle_replacement_only:
            fixture = Path(__file__).with_name("status-probe")
            probe = args.evidence / "status-probe.xpi"
            with zipfile.ZipFile(probe, "x", compression=zipfile.ZIP_DEFLATED) as package:
                for name in ("install.rdf", "bootstrap.js"):
                    package.write(fixture / name, name)
            check_adsbygoogle_replacement(args, stand, profiles, report)
            check_local_replacements(args, stand, profiles, probe, report)
        elif args.html_entity_script_text_only:
            check_html_entity_script_text(args, stand, profiles, report)
            check_html_head_attributes(args, stand, profiles, report, extended=False)
            check_html_rule(args, stand, profiles, report)
            check_html_rule(args, stand, profiles, report, script_id=True)
            check_html_rule(args, stand, profiles, report, script_alternation=True)
        elif args.dynamic_editor_only:
            check_dynamic_editor(args, stand, profiles, report)
        elif args.dynamic_ui_only:
            check_dynamic_ui(args, stand, profiles, report)
        else:
            exercise(args, stand, profiles, report)
            probe = check_status_dialogs(args, profiles, report)
            check_reload(args, stand, profiles, probe, report)
            check_popup_attribution(args, stand, profiles, probe, report)
            check_navigation_owner(args, stand, profiles, report)
            check_document_filter(args, stand, profiles, report)
            check_document_filter(args, stand, profiles, report, regex=True, destination_scoped=True)
            check_strict_site_switch(args, stand, profiles, report)
            check_dynamic_rules(args, stand, profiles, probe, report)
            check_dynamic_editor(args, stand, profiles, report)
            check_dynamic_ui(args, stand, profiles, report, probe)
            check_popup_filter(args, stand, profiles, probe, report)
            check_popup_site_switch(args, stand, profiles, probe, report)
            check_dynamic_url_rules(args, stand, profiles, probe, report)
            check_import(args, stand, profiles, probe, report)
            check_import_bundle(args, stand, profiles, probe, report)
            check_badfilter_import(args, stand, profiles, probe, report)
            check_regex_import(args, stand, profiles, probe, report)
            if args.upgrade_from is not None:
                check_upgrade(args, stand, profiles, probe, report)
            check_party_filter(args, stand, profiles, probe, report)
            check_party_aliases(args, stand, profiles, probe, report)
            check_subdocument_filter(args, stand, profiles, probe, report)
            check_stylesheet_exclusion(args, stand, profiles, probe, report)
            check_cosmetic_entities(args, stand, profiles, probe, report)
            check_cosmetic_filter(args, stand, profiles, probe, report)
            check_html_rule(args, stand, profiles, report)
            check_html_rule(args, stand, profiles, report, script_id=True)
            check_html_rule(args, stand, profiles, report, script_alternation=True)
            check_html_head_attributes(args, stand, profiles, report, extended=False)
            check_html_entity_script_text(args, stand, profiles, report, extended=False)
            check_procedural_text(args, stand, profiles, probe, report)
            check_anchored_alternatives(args, stand, profiles, report)
            check_procedural_regex(args, stand, profiles, probe, report)
            check_procedural_relations(args, stand, profiles, probe, report)
            check_matches_path(args, stand, profiles, report)
            check_watch_attr_class(args, stand, profiles, report)
            check_matches_attr(args, stand, profiles, report)
            check_matches_media(args, stand, profiles, report)
            check_matches_pseudo(args, stand, profiles, report)
            check_matches_css_base(args, stand, profiles, report)
            check_xpath_inequality(args, stand, profiles, report)
            check_terminal_has(args, stand, profiles, report)
            check_literal_patterns(args, stand, profiles, report)
            check_text_removal(args, stand, profiles, report)
            check_escaped_text_subject(args, stand, profiles, report)
            check_large_cosmetic_scope(args, stand, profiles, probe, report)
            check_cosmetic_site_switch(args, stand, profiles, probe, report)
            check_static_cosmetic_exceptions(args, stand, profiles, probe, report)
            check_resource_types(args, stand, profiles, probe, report)
            check_media_resource(args, stand, profiles, probe, report)
            check_font_resource(args, stand, profiles, probe, report)
            check_inline_font(args, stand, profiles, report)
            check_object_resource(args, stand, profiles, report)
            check_ping_resource(args, stand, profiles, report)
            check_no_scripting(args, stand, profiles, report)
            check_large_media_switch(args, stand, profiles, report)
            check_imported_csp(args, stand, profiles, probe, report)
            check_local_replacements(args, stand, profiles, probe, report)
            check_adsbygoogle_replacement(args, stand, profiles, report, extended=False)
            check_opaque_popup_filter(args, stand, profiles, report)
            check_csp_report_switch(args, stand, profiles, report)
            check_query_prune(args, stand, profiles, report)
            check_implicit_query_prune(args, stand, profiles, probe, report)
            check_document_query_prune(args, stand, profiles, probe, report)
            check_trusted_uri_transform(args, stand, profiles, probe, report, extended=False)
            check_urlskip(args, stand, profiles, probe, report, extended=False)
            check_popup_class_scriptlet(args, stand, profiles, report, extended=False)
            check_json_descendant_filter(args, stand, profiles, probe, report)
            check_json_descendant_delete(args, stand, profiles, probe, report)
            check_header_filter(args, stand, profiles, report)
            check_request_cookie_filter(args, stand, profiles, probe, report)
            check_fetch_scriptlet(args, stand, profiles, report)
            check_storage_scriptlet(args, stand, profiles, probe, report)
            check_trusted_storage_timestamps(args, stand, profiles, report, quoted_alias=True)
            check_attribute_scriptlet(args, stand, profiles, report)
            check_trusted_set_attr(args, stand, profiles, probe, report)
            check_trusted_set_attr_adoption(args, stand, profiles, report)
            check_xhr_scriptlet(args, stand, profiles, report)
            check_json_scriptlet(args, stand, profiles, report)
            check_json_prune_wildcard(args, stand, profiles, probe, report)
            check_json_wildcard_alias(args, stand, profiles, probe, report)
            check_json_response_prune(args, stand, profiles, probe, report)
            check_json_response_reload(args, stand, profiles, probe, report)
            check_composed_json_response(args, stand, profiles, probe, report)
            check_composed_json_response(args, stand, profiles, probe, report, descendant=True)
            check_composed_json_boundaries(args, stand, profiles, probe, report)
            check_filtered_json_response(args, stand, profiles, probe, report, response_text=True)
            check_prevent_innerhtml(args, stand, profiles, probe, report)
            check_current_script_abort(args, stand, profiles, report)
            check_current_script_ordered(args, stand, profiles, report)
            check_nowebrtc(args, stand, profiles, probe, report)
            check_raf_scriptlet(args, stand, profiles, probe, report)
            check_aopr_chain(args, stand, profiles, probe, report)
            check_stack_abort(args, stand, profiles, report)
            check_admiral_stack_abort(args, stand, profiles, probe, report)
            check_decode_stack_abort(args, stand, profiles, probe, report)
            check_html_insert_stack_abort(args, stand, profiles, probe, report)
            check_navigator_gpc(args, stand, profiles, probe, report)
            check_constant_scriptlet(args, stand, profiles, report)
            check_constant_handlers(args, stand, profiles, report)
            check_native_script_noop(args, stand, profiles, report)
            check_native_script_noop_reload(args, stand, profiles, probe, report)
            check_rmnt_scriptlet(args, stand, profiles, report)
            check_trusted_node_text(args, stand, profiles, report)
            check_http_methods(args, stand, profiles, report)
            check_scoped_request_types(args, stand, profiles, report)
            check_other_resource(args, stand, profiles, report)
            check_websocket_resource(args, stand, profiles, report)
            check_remote_font_switch(args, stand, profiles, probe, report)
            check_source_domains(args, stand, profiles, probe, report)
            check_network_patterns(args, stand, profiles, probe, report)
            if args.filter_list is not None:
                check_real_list(args, profiles, probe, report)
    except Exception as error:
        report["error"] = str(error)
        print(error, flush=True)
    finally:
        stand.close()
        worker.join()
        report["finished_utc"] = datetime.now(timezone.utc).isoformat()
        (args.evidence / "matrix.json").write_text(json.dumps(report, indent=2), encoding="utf-8")

    checks = report["scenarios"] + report["status_dialogs"] + report["reloads"] + report["imports"]
    if "dynamic_ui" in report:
        checks.append(report["dynamic_ui"])
    if "rmnt_scriptlet" in report:
        checks.append(report["rmnt_scriptlet"])
    if "fetch_mode_and_finite_url" in report:
        checks.append(report["fetch_mode_and_finite_url"])
    if "fetch_scriptlet" in report:
        checks.append(report["fetch_scriptlet"])
    if "storage_scriptlet" in report:
        checks.append(report["storage_scriptlet"])
    if "current_script_abort" in report:
        checks.append(report["current_script_abort"])
    if "current_script_ordered" in report:
        checks.append(report["current_script_ordered"])
    if "nowebrtc" in report:
        checks.append(report["nowebrtc"])
    if "ima_resource" in report:
        checks.append(report["ima_resource"])
    if "chartbeat_resource" in report:
        checks.append(report["chartbeat_resource"])
    if "fingerprint2_redirect" in report:
        checks.append(report["fingerprint2_redirect"])
    if "trusted_node_text" in report:
        checks.append(report["trusted_node_text"])
    if "trusted_node_text_hash_csp" in report:
        checks.append(report["trusted_node_text_hash_csp"])
    if "trusted_node_text_revocation" in report:
        checks.append(report["trusted_node_text_revocation"])
    if "filtered_json" in report:
        checks.append(report["filtered_json"])
    if "native_script_noop_reload" in report:
        checks.append(report["native_script_noop_reload"])
    if "native_script_noop" in report:
        checks.append(report["native_script_noop"])
    if "json_prune_wildcard" in report:
        checks.append(report["json_prune_wildcard"])
    if "composed_json_boundaries" in report:
        checks.append(report["composed_json_boundaries"])
    if "composed_json_response" in report:
        checks.append(report["composed_json_response"])
    if "descendant_json_response" in report:
        checks.append(report["descendant_json_response"])
    if "filtered_json_response" in report:
        checks.append(report["filtered_json_response"])
    if "json_response_text" in report:
        checks.append(report["json_response_text"])
    if "json_response_prune" in report:
        checks.append(report["json_response_prune"])
    if "prevent_innerhtml" in report:
        checks.append(report["prevent_innerhtml"])
    if "json_response_reload" in report:
        checks.append(report["json_response_reload"])
    if "json_descendants" in report:
        checks.append(report["json_descendants"])
    if "json_wildcard_alias" in report:
        checks.append(report["json_wildcard_alias"])
    if "trusted_json_edit" in report:
        checks.append(report["trusted_json_edit"])
    if "trusted_set_attr_adoption" in report:
        checks.append(report["trusted_set_attr_adoption"])
    if "trusted_set_attr" in report:
        checks.append(report["trusted_set_attr"])
    if "trusted_selector_arguments" in report:
        checks.append(report["trusted_selector_arguments"])
    if "text_removal_targets" in report:
        checks.append(report["text_removal_targets"])
    if "trusted_storage_timestamps" in report:
        checks.append(report["trusted_storage_timestamps"])
    if "quoted_storage_scriptlets" in report:
        checks.append(report["quoted_storage_scriptlets"])
    if "cookie_remover" in report:
        checks.append(report["cookie_remover"])
    if "set_cookie_reload" in report:
        checks.append(report["set_cookie_reload"])
    if "remove_attr_stay" in report:
        checks.append(report["remove_attr_stay"])
    if "raf_scriptlet" in report:
        checks.append(report["raf_scriptlet"])
    if "aopr_chain" in report:
        checks.append(report["aopr_chain"])
    if "static_stack_disjoint" in report:
        checks.append(report["static_stack_disjoint"])
    if "native_static_conflict" in report:
        checks.append(report["native_static_conflict"])
    if "native_static_stack" in report:
        checks.append(report["native_static_stack"])
    if "admiral_stack_abort" in report:
        checks.append(report["admiral_stack_abort"])
    if "decode_stack_abort" in report:
        checks.append(report["decode_stack_abort"])
    if "html_insert_stack_abort" in report:
        checks.append(report["html_insert_stack_abort"])
    if "stack_abort" in report:
        checks.append(report["stack_abort"])
    if "xhr_scriptlet" in report:
        checks.append(report["xhr_scriptlet"])
    if "xhr_abort_traffic" in report:
        checks.append(report["xhr_abort_traffic"])
    if "json_scriptlet" in report:
        checks.append(report["json_scriptlet"])
    if "attribute_scriptlet" in report:
        checks.append(report["attribute_scriptlet"])
    if "other_resource" in report:
        checks.append(report["other_resource"])
    if "xpath_inequality" in report:
        checks.append(report["xpath_inequality"])
    if "websocket_resource" in report:
        checks.append(report["websocket_resource"])
    if "ping_resource" in report:
        checks.append(report["ping_resource"])
    if "object_resource" in report:
        checks.append(report["object_resource"])
    if "party_filter" in report:
        checks.append(report["party_filter"])
    if "party_alias_filter" in report:
        checks.append(report["party_alias_filter"])
    if "subdocument_filter" in report:
        checks.append(report["subdocument_filter"])
    if "stylesheet_exclusion_filter" in report:
        checks.append(report["stylesheet_exclusion_filter"])
    if "large_cosmetic_scope" in report:
        checks.append(report["large_cosmetic_scope"])
    if "escaped_text_subject" in report:
        checks.append(report["escaped_text_subject"])
    if "text_removal" in report:
        checks.append(report["text_removal"])
    if "literal_patterns" in report:
        checks.append(report["literal_patterns"])
    if "terminal_has" in report:
        checks.append(report["terminal_has"])
    if "procedural_relations" in report:
        checks.append(report["procedural_relations"])
    if "matches_path" in report:
        checks.append(report["matches_path"])
    if "watch_attr_class" in report:
        checks.append(report["watch_attr_class"])
    if "matches_attr" in report:
        checks.append(report["matches_attr"])
    if "matches_media" in report:
        checks.append(report["matches_media"])
    if "matches_pseudo" in report:
        checks.append(report["matches_pseudo"])
    if "abp_properties_lifecycle" in report:
        checks.append(report["abp_properties_lifecycle"])
    if "abp_properties" in report:
        checks.append(report["abp_properties"])
    if "matches_css_base" in report:
        checks.append(report["matches_css_base"])
    if "procedural_regex" in report:
        checks.append(report["procedural_regex"])
    if "procedural_text" in report:
        checks.append(report["procedural_text"])
    if "anchored_alternatives" in report:
        checks.append(report["anchored_alternatives"])
    if "cosmetic_entities" in report:
        checks.append(report["cosmetic_entities"])
    if "cosmetic_filter" in report:
        checks.append(report["cosmetic_filter"])
    if "html_rule" in report:
        checks.append(report["html_rule"])
    if "html_head_attributes" in report:
        checks.append(report["html_head_attributes"])
    if "html_entity_script_text" in report:
        checks.append(report["html_entity_script_text"])
    if "html_script_id" in report:
        checks.append(report["html_script_id"])
    if "html_script_alternation" in report:
        checks.append(report["html_script_alternation"])
    if "cosmetic_site_switch" in report:
        checks.append(report["cosmetic_site_switch"])
    if "static_cosmetic_exceptions" in report:
        checks.append(report["static_cosmetic_exceptions"])
    if "no_scripting" in report:
        checks.append(report["no_scripting"])
    if "large_media_switch" in report:
        checks.append(report["large_media_switch"])
    if "imported_csp" in report:
        checks.append(report["imported_csp"])
    if "import_bundle" in report:
        checks.append(report["import_bundle"])
    if "popup_class_scriptlet" in report:
        checks.append(report["popup_class_scriptlet"])
    if "constant_scriptlet" in report:
        checks.append(report["constant_scriptlet"])
    if "scriptlet_wide_scope" in report:
        checks.append(report["scriptlet_wide_scope"])
    if "constant_handlers" in report:
        checks.append(report["constant_handlers"])
    if "header_filter" in report:
        checks.append(report["header_filter"])
    if "request_cookie_filter" in report:
        checks.append(report["request_cookie_filter"])
    if "http_methods" in report:
        checks.append(report["http_methods"])
    if "dddata_popup_filter" in report:
        checks.append(report["dddata_popup_filter"])
    if "opaque_popup_filter" in report:
        checks.append(report["opaque_popup_filter"])
    if "csp_report_switch" in report:
        checks.append(report["csp_report_switch"])
    if "implicit_query_prune" in report:
        checks.append(report["implicit_query_prune"])
    if "query_prune" in report:
        checks.append(report["query_prune"])
    if "local_replacements" in report:
        checks.append(report["local_replacements"])
    if "adsbygoogle_replacement" in report:
        checks.append(report["adsbygoogle_replacement"])
    if "scoped_request_types" in report:
        checks.append(report["scoped_request_types"])
    if "resource_type_filter" in report:
        checks.append(report["resource_type_filter"])
    if "media_resource" in report:
        checks.append(report["media_resource"])
    if "inline_font" in report:
        checks.append(report["inline_font"])
    if "font_resource" in report:
        checks.append(report["font_resource"])
    if "remote_font_switch" in report:
        checks.append(report["remote_font_switch"])
    if "entity_script_regex" in report:
        checks.append(report["entity_script_regex"])
    if "entity_path" in report:
        checks.append(report["entity_path"])
    if "entity_denyallow" in report:
        checks.append(report["entity_denyallow"])
    if "source_entities" in report:
        checks.append(report["source_entities"])
    if "source_domain_filter" in report:
        checks.append(report["source_domain_filter"])
    if "network_patterns" in report:
        checks.append(report["network_patterns"])
    if "ipv6_filter" in report:
        checks.append(report["ipv6_filter"])
    if "hostname_underscore" in report:
        checks.append(report["hostname_underscore"])
    if "query_brackets" in report:
        checks.append(report["query_brackets"])
    if "empty_text_image" in report:
        checks.append(report["empty_text_image"])
    if "easyprivacy_five" in report:
        checks.append(report["easyprivacy_five"])
    if "dot_js_third_party" in report:
        checks.append(report["dot_js_third_party"])
    if "webtracking_domain" in report:
        checks.append(report["webtracking_domain"])
    if "popup_attribution" in report:
        checks.append(report["popup_attribution"])
    if "navigation_owner" in report:
        checks.append(report["navigation_owner"])
    if "json_descendant_filter" in report:
        checks.append(report["json_descendant_filter"])
    if "json_descendant_delete" in report:
        checks.append(report["json_descendant_delete"])
    if "navigator_gpc" in report:
        checks.append(report["navigator_gpc"])
    if "document_query_prune" in report:
        checks.append(report["document_query_prune"])
    if "trusted_uri_transform" in report:
        checks.append(report["trusted_uri_transform"])
    if "urlskip" in report:
        checks.append(report["urlskip"])
    if "document_filter" in report:
        checks.append(report["document_filter"])
    if "document_regex_filter" in report:
        checks.append(report["document_regex_filter"])
    if "destination_document_regex_filter" in report:
        checks.append(report["destination_document_regex_filter"])
    if "regex_import" in report:
        checks.append(report["regex_import"])
    if "badfilter_import" in report:
        checks.append(report["badfilter_import"])
    if "strict_site_switch" in report:
        checks.append(report["strict_site_switch"])
    if "dynamic_rules" in report:
        checks.append(report["dynamic_rules"])
    if "dynamic_editor" in report:
        checks.append(report["dynamic_editor"])
    if "popup_filter" in report:
        checks.append(report["popup_filter"])
    if "popup_site_switch" in report:
        checks.append(report["popup_site_switch"])
    if "dynamic_url_rules" in report:
        checks.append(report["dynamic_url_rules"])
    if "upgrade" in report:
        checks.append(report["upgrade"])
    return 1 if "error" in report or any(row["errors"] for row in checks) else 0


if __name__ == "__main__":
    raise SystemExit(main())
