// Copyright 2026 ttldtor
// SPDX-License-Identifier: BSL-1.0
"use strict";

const { classes: Cc, interfaces: Ci, utils: Cu, results: Cr } = Components;
const { Services } = Cu.import("resource://gre/modules/Services.jsm", {});
const REQUEST = "http-on-modify-request";
const NO_SCRIPTING_CSP = "script-src http: https:";
const NO_INLINE_SCRIPT_CSP = "script-src 'unsafe-eval' * blob: data:";
const NO_INLINE_FONT_CSP = "font-src *";
const INLINE_SCRIPT_POLICY = 1;
const INLINE_FONT_POLICY = 2;
// Replacements are code-owned. Imported rules select a token, never a URI.
const SCRIPT_REPLACEMENT = "data:application/javascript,void%200;";
// Independently implemented bounded compatibility shim; it never initiates requests.
const CHARTBEAT_REPLACEMENT = "data:application/javascript," + encodeURIComponent(`
(() => {
  try {
    let api = window.pSUPERFLY;
    if (!api || (typeof api !== "object" && typeof api !== "function")) api = {};
    api.activity = function () {};
    api.virtualPage = function () {};
    window.pSUPERFLY = api;
  } catch (_) {}
  try {
    const MAX_STYLE_VISITS = 1024, MAX_STYLE_REMOVALS = 64;
    const styles = document.getElementsByTagName("style");
    let index = 0, visited = 0, removed = 0;
    while (index < styles.length && visited < MAX_STYLE_VISITS && removed < MAX_STYLE_REMOVALS) {
      const style = styles[index];
      ++visited;
      if (style.id.startsWith("chartbeat-flicker-control") && style.parentNode) {
        style.parentNode.removeChild(style);
        ++removed;
      } else {
        ++index;
      }
    }
  } catch (_) {}
})();`);
// Original compatibility facade: the identifier is random memory-only state, never a device fingerprint.
const FINGERPRINT2_REPLACEMENT = "data:application/javascript," + encodeURIComponent(`
(() => {
  "use strict";
  let bytes = new Uint8Array(16);
  try {
    window.crypto.getRandomValues(bytes);
  } catch (_) {
    try {
      for (let index = 0; index < bytes.length; index++) bytes[index] = Math.floor(Math.random() * 256);
    } catch (_) {
      bytes = new Uint8Array(16);
    }
  }
  let token = "";
  for (let index = 0; index < bytes.length; index++) token += bytes[index].toString(16).padStart(2, "0");
  function FingerprintFacade() {}
  FingerprintFacade.get = function (options, callback) {
    const done = callback === undefined ? options : callback;
    if (typeof done === "function") setTimeout(() => done([]), 1);
  };
  FingerprintFacade.getPromise = function () { return Promise.resolve([]); };
  FingerprintFacade.getV18 = function () { return token; };
  FingerprintFacade.x64hash128 = function () { return token; };
  FingerprintFacade.prototype.get = function (options, callback) {
    const done = callback === undefined ? options : callback;
    if (typeof done === "function") setTimeout(() => done(token, []), 1);
  };
  window.Fingerprint2 = FingerprintFacade;
  window.Fingerprint = FingerprintFacade;
})();`);
// Original bounded placeholder facade. Its only frame destination is an authored empty local document.
const ADSBYGOOGLE_REPLACEMENT = "data:application/javascript," + encodeURIComponent(`
(() => {
  "use strict";
  try {
    const slot = Object.getOwnPropertyDescriptor(window, "adsbygoogle");
    if (slot && !Object.prototype.hasOwnProperty.call(slot, "value")) return;
    if (!slot && "adsbygoogle" in window) return;
    if (slot && slot.value) {
      if (typeof slot.value !== "object") return;
    } else {
      if (slot && !slot.writable) return;
      const value = {loaded: true, push: function () {}};
      Object.defineProperty(window, "adsbygoogle", slot ? {value} :
        {value, writable: true, enumerable: true, configurable: true});
    }
  } catch (_) { return; }

  const originalDocument = document;
  const MAX_PLACEHOLDERS = 64, MAX_PASS_ELEMENTS = 4096, MAX_TOTAL_ELEMENTS = 16384;
  const MAX_PASSES = 128, MAX_OBSERVATIONS = 4096, LIFETIME_MS = 20000;
  // Authored source: <!doctype html><meta charset=utf-8><title></title>.
  const EMPTY_FRAME = "data:text/html;charset=utf-8,%3C!doctype%20html%3E" +
    "%3Cmeta%20charset%3Dutf-8%3E%3Ctitle%3E%3C%2Ftitle%3E";
  const STATUS = "data-adsbygoogle-status", AD_STATUS = "data-ad-status";
  const pending = new Set();
  let observer = null, frameTask = null, deadlineTask = null;
  let alive = true, watching = true, sequence = 0, passes = 0;
  let remaining = MAX_TOTAL_ELEMENTS, observations = MAX_OBSERVATIONS;
  let requestFrame, cancelFrame, later, cancelLater, listen, unlisten;

  function stopWatching() {
    if (!watching) return;
    watching = false;
    if (observer) { try { observer.disconnect(); } catch (_) {} }
    observer = null;
    if (frameTask !== null) { try { cancelFrame(frameTask); } catch (_) {} }
    frameTask = null;
  }
  function forget(entry) {
    pending.delete(entry);
    try { entry.frame.removeEventListener("load", entry.loaded); } catch (_) {}
  }
  function stop() {
    if (!alive) return;
    alive = false;
    stopWatching();
    if (deadlineTask !== null) { try { cancelLater(deadlineTask); } catch (_) {} }
    deadlineTask = null;
    for (const entry of pending) forget(entry);
    pending.clear();
    try { unlisten("pagehide", stop); } catch (_) {}
  }
  function liveTarget(node) {
    const root = originalDocument.documentElement;
    return node.ownerDocument === originalDocument && root && root.contains(node) &&
      node.namespaceURI === "http://www.w3.org/1999/xhtml" && node.localName === "ins" &&
      node.classList.contains("adsbygoogle");
  }
  function eligible(node) {
    // Loading/completed attributes do not replace the live selector/owner guard during later effects.
    return liveTarget(node) && !(node.hasAttribute(STATUS) && node.hasAttribute(AD_STATUS));
  }
  function setup(placeholder) {
    if (!alive || sequence >= MAX_PLACEHOLDERS || !eligible(placeholder)) return;
    const frame = originalDocument.createElement("iframe"), id = "aswift_" + (++sequence);
    frame.setAttribute("id", id);
    frame.setAttribute("name", id);
    frame.setAttribute("src", EMPTY_FRAME);
    const entry = {frame, loaded: null};
    entry.loaded = event => {
      if (!alive || !event.isTrusted || event.target !== frame) return;
      forget(entry);
      const owned = () => alive && liveTarget(placeholder) && frame.parentNode === placeholder &&
        frame.getAttribute("id") === id && frame.getAttribute("name") === id &&
        frame.getAttribute("src") === EMPTY_FRAME;
      if (!owned() || placeholder.getAttribute(STATUS) !== "loading" ||
          placeholder.getAttribute(AD_STATUS) !== "loading" || frame.hasAttribute("data-load-complete")) return;
      placeholder.setAttribute(STATUS, "done");
      if (!owned() || placeholder.getAttribute(STATUS) !== "done" ||
          placeholder.getAttribute(AD_STATUS) !== "loading") return;
      placeholder.setAttribute(AD_STATUS, "filled");
      if (!owned() || placeholder.getAttribute(STATUS) !== "done" ||
          placeholder.getAttribute(AD_STATUS) !== "filled") return;
      frame.setAttribute("data-load-complete", "true");
    };
    const previousAdStatus = placeholder.getAttribute(AD_STATUS);
    pending.add(entry);
    frame.addEventListener("load", entry.loaded);
    placeholder.setAttribute(STATUS, "loading");
    if (!alive || !liveTarget(placeholder) || placeholder.getAttribute(STATUS) !== "loading" ||
        placeholder.getAttribute(AD_STATUS) !== previousAdStatus) { forget(entry); return; }
    placeholder.setAttribute(AD_STATUS, "loading");
    if (!alive || !liveTarget(placeholder) || placeholder.getAttribute(STATUS) !== "loading" ||
        placeholder.getAttribute(AD_STATUS) !== "loading") { forget(entry); return; }
    placeholder.appendChild(frame);
  }
  function scan() {
    if (!alive || !watching) return;
    if (++passes > MAX_PASSES) { stopWatching(); return; }
    try {
      const targets = [], walker = originalDocument.createTreeWalker(originalDocument, 1, null, false);
      let node = walker.nextNode(), visited = 0;
      while (node && visited < MAX_PASS_ELEMENTS && remaining > 0) {
        ++visited;
        --remaining;
        if (eligible(node)) targets.push(node);
        if (targets.length >= MAX_PLACEHOLDERS - sequence) break;
        node = walker.nextNode();
      }
      if (node && (visited === MAX_PASS_ELEMENTS || remaining === 0)) stopWatching();
      for (const target of targets) {
        if (!alive || sequence >= MAX_PLACEHOLDERS) break;
        setup(target);
      }
      if (sequence >= MAX_PLACEHOLDERS || passes >= MAX_PASSES || remaining === 0) stopWatching();
    } catch (_) { stop(); }
  }
  function schedule() {
    if (!alive || !watching || frameTask !== null) return;
    frameTask = requestFrame(() => { frameTask = null; scan(); });
  }
  try {
    requestFrame = window.requestAnimationFrame.bind(window);
    cancelFrame = window.cancelAnimationFrame.bind(window);
    later = window.setTimeout.bind(window);
    cancelLater = window.clearTimeout.bind(window);
    listen = window.addEventListener.bind(window);
    unlisten = window.removeEventListener.bind(window);
    observer = new MutationObserver(records => {
      if (!alive || !watching) return;
      for (const record of records) {
        if (--observations < 0) { stopWatching(); return; }
        if (record.type === "attributes") { schedule(); return; }
        for (const node of record.addedNodes) {
          if (--observations < 0) { stopWatching(); return; }
          if (node.nodeType === 1) { schedule(); return; }
        }
      }
    });
    observer.observe(originalDocument, {childList: true, subtree: true, attributes: true, attributeFilter: ["class"]});
    listen("pagehide", stop);
    deadlineTask = later(stop, LIFETIME_MS);
    scan();
  } catch (_) { stop(); }
})();`);
// Original IMA compatibility events for pages that must resume content without an ad request.
const GOOGLE_IMA_REPLACEMENT = "data:application/javascript," + encodeURIComponent(`
(() => {
  "use strict";
  try {
    const googleSlot = Object.getOwnPropertyDescriptor(window, "google");
    if (googleSlot && (!Object.prototype.hasOwnProperty.call(googleSlot, "value") ||
        !googleSlot.value || (typeof googleSlot.value !== "object" && typeof googleSlot.value !== "function"))) return;
    if (googleSlot && !googleSlot.configurable && !googleSlot.writable) return;
    const google = googleSlot ? googleSlot.value : {};
    if ("ima" in google || !Object.isExtensible(google)) return;
    if (!googleSlot && !Object.isExtensible(window)) return;

    const VERSION = "3.764.0";
    const MAX_LISTENERS = 64;
    const MAX_PENDING_TASKS = 32;
    const MAX_REQUESTS = 16;
    const later = window.setTimeout.bind(window);
    const cancel = window.clearTimeout.bind(window);
    const states = new WeakMap();
    const events = Object.freeze({
      LOADED: "loaded", STARTED: "start", CONTENT_PAUSE_REQUESTED: "contentPauseRequested",
      AD_BUFFERING: "adBuffering", FIRST_QUARTILE: "firstQuartile", MIDPOINT: "midpoint",
      THIRD_QUARTILE: "thirdQuartile", COMPLETE: "complete", ALL_ADS_COMPLETED: "allAdsCompleted",
      CONTENT_RESUME_REQUESTED: "contentResumeRequested", PAUSED: "pause", RESUMED: "resume",
      SKIPPED: "skip", VOLUME_CHANGED: "volumeChange", VOLUME_MUTED: "volumeMuted",
      CLICK: "click", DURATION_CHANGE: "durationChange", LOG: "log", AD_METADATA: "adMetadata",
      AD_BREAK_READY: "adBreakReady", AD_BREAK_FETCH_ERROR: "adBreakFetchError", AD_CAN_PLAY: "adCanPlay",
      AD_PROGRESS: "adProgress", IMPRESSION: "impression", INTERACTION: "interaction", LINEAR_CHANGED: "linearChanged",
      SKIPPABLE_STATE_CHANGED: "skippableStateChanged", USER_CLOSE: "userClose", VIDEO_CLICKED: "videoClicked",
      VIDEO_ICON_CLICKED: "videoIconClicked",
    });

    class EventSource {
      constructor() {
        states.set(this, { alive: true, listeners: [], tasks: new Set() });
      }
      addEventListener(type, listener, capture, scope) {
        const state = states.get(this);
        if (!state || !state.alive || typeof type !== "string" || type.length > 64 ||
            typeof listener !== "function" || state.listeners.length >= MAX_LISTENERS) return;
        if (!state.listeners.some(item => item.type === type && item.listener === listener && item.scope === scope)) {
          state.listeners.push({ type, listener, scope });
        }
      }
      removeEventListener(type, listener, capture, scope) {
        const state = states.get(this);
        if (state) state.listeners = state.listeners.filter(item =>
          item.type !== type || item.listener !== listener || item.scope !== scope);
      }
      destroy() {
        const state = states.get(this);
        if (!state || !state.alive) return;
        state.alive = false;
        state.listeners = [];
        for (const task of state.tasks) cancel(task);
        state.tasks.clear();
      }
    }

    function enqueue(source, action) {
      const state = states.get(source);
      if (!state || !state.alive || state.tasks.size >= MAX_PENDING_TASKS) return;
      const task = later(() => {
        state.tasks.delete(task);
        if (state.alive) action();
      }, 1);
      state.tasks.add(task);
    }
    function emit(source, event) {
      const state = states.get(source);
      if (!state || !state.alive) return;
      for (const item of state.listeners.slice()) {
        if (!state.alive) break;
        if (item.type !== event.type || !state.listeners.includes(item)) continue;
        try { item.listener.call(item.scope === undefined ? source : item.scope, event); } catch (_) {}
      }
    }

    class Ad {
      getAdId() { return ""; }
      getAdSystem() { return ""; }
      getTitle() { return ""; }
      getDescription() { return ""; }
      getDuration() { return 0; }
      getSkipTimeOffset() { return 0; }
      getMediaUrl() { return ""; }
      getContentType() { return ""; }
      getHeight() { return 0; }
      getWidth() { return 0; }
      isLinear() { return true; }
      isSkippable() { return true; }
      getCompanionAds() { return []; }
      getAdPodInfo() {
        return { getAdPosition: () => 1, getTotalAds: () => 1, getIsBumper: () => false,
          getMaxDuration: () => 0, getPodIndex: () => 0, getTimeOffset: () => 0 };
      }
    }
    const currentAd = new Ad();
    class AdEvent {
      constructor(type, ad = currentAd, data = {}) { this.type = type; this.ad = ad; this.data = data; }
      getAd() { return this.ad; }
      getAdData() { return this.data; }
      getType() { return this.type; }
    }
    AdEvent.Type = events;
    class AdError {
      getErrorCode() { return 1205; }
      getVastErrorCode() { return 1205; }
      getType() { return "adPlayError"; }
      getMessage() { return "No ads available."; }
      getInnerError() { return null; }
      toString() { return this.getMessage(); }
    }
    AdError.Type = Object.freeze({ AD_LOAD: "adLoadError", AD_PLAY: "adPlayError" });
    class AdErrorEvent extends AdEvent {
      constructor(error, context) { super("adError"); this.error = error; this.context = context; }
      getError() { return this.error; }
      getUserRequestContext() { return this.context; }
    }
    AdErrorEvent.Type = Object.freeze({ AD_ERROR: "adError" });

    class AdsRenderingSettings {
      constructor() { this.enablePreloading = false; this.restoreCustomPlaybackStateOnAdBreakComplete = false; }
    }
    class AdsRequest {
      setAdWillAutoPlay() {}
      setAdWillPlayMuted() {}
      setContinuousPlayback() {}
    }
    class AdDisplayContainer {
      initialize() {}
      destroy() {}
    }
    class AdsManager extends EventSource {
      constructor() {
        super();
        Object.assign(states.get(this), { preloading: false, started: false, volume: 1 });
      }
      init() {
        const state = states.get(this);
        if (state && state.alive && state.preloading) {
          emit(this, new AdEvent("loaded", currentAd));
        }
      }
      start() {
        const state = states.get(this);
        if (!state || !state.alive || state.started) return;
        state.started = true;
        const sequence = [
          "loaded", "start", "contentPauseRequested", "adBuffering", "firstQuartile", "midpoint", "thirdQuartile",
          "complete", "allAdsCompleted", "contentResumeRequested",
        ];

        let index = 0;
        const next = () => {
          emit(this, new AdEvent(sequence[index++], currentAd));
          if (index < sequence.length) enqueue(this, next);
        };
        enqueue(this, next);
      }
      getCurrentAd() { return currentAd; }
      getCuePoints() { return []; }
      getRemainingTime() { return 0; }
      getAdSkippableState() { return true; }
      isCustomClickTrackingUsed() { return false; }
      isCustomPlaybackUsed() { return false; }
      getVolume() { const state = states.get(this); return state ? state.volume : 1; }
      setVolume(value) {
        const state = states.get(this);
        if (state && state.alive && typeof value === "number" && Number.isFinite(value)) {
          state.volume = Math.max(0, Math.min(1, value));
        }
      }
      resize() {}
      pause() {}
      resume() {}
      skip() {}
      stop() { this.destroy(); }
      focus() {}
      collapse() {}
      expand() {}
      updateAdsRenderingSettings(value) {
        const state = states.get(this);
        if (state && state.alive) state.preloading = Boolean(value && value.enablePreloading);
      }
    }
    class AdsManagerLoadedEvent extends AdEvent {
      constructor(manager, context) { super("adsManagerLoaded"); this.manager = manager; this.context = context; }
      getAdsManager(playback, settings) {
        this.manager.updateAdsRenderingSettings(settings);
        return this.manager;
      }
      getUserRequestContext() { return this.context; }
    }
    AdsManagerLoadedEvent.Type = Object.freeze({ ADS_MANAGER_LOADED: "adsManagerLoaded" });
    class AdsLoader extends EventSource {
      constructor() {
        super();
        Object.assign(states.get(this), { managers: new Set(), requests: 0 });
      }
      requestAds(request, context) {
        const state = states.get(this);
        if (!state || !state.alive || state.requests >= MAX_REQUESTS) return;
        state.requests++;
        const manager = new AdsManager();
        state.managers.add(manager);
        enqueue(this, () => {
          emit(this, new AdsManagerLoadedEvent(manager, context));
          enqueue(this, () => emit(this, new AdErrorEvent(new AdError(), context)));
        });
      }
      getSettings() { return settings; }
      getVersion() { return VERSION; }
      contentComplete() {}
      destroy() {
        const state = states.get(this);
        if (!state) return;
        super.destroy();
        for (const manager of state.managers) EventSource.prototype.destroy.call(manager);
        state.managers.clear();
      }
    }
    const settings = Object.freeze({
      setAutoPlayAdBreaks() {}, setVpaidMode() {}, setLocale() {}, setPlayerType() {}, setPlayerVersion() {},
      setCookiesEnabled() {}, setDisableCustomPlaybackForIOS10Plus() {},
      getVpaidMode() { return 0; }, getLocale() { return ""; }, getPlayerType() { return ""; },
    });
    const ima = {
      Ad, AdEvent, AdError, AdErrorEvent, AdsRequest, AdsRenderingSettings, AdDisplayContainer,
      AdsManager, AdsManagerLoadedEvent, AdsLoader, settings, VERSION,
      ViewMode: Object.freeze({ NORMAL: "normal", FULLSCREEN: "fullscreen" }),
      ImaSdkSettings: { VpaidMode: Object.freeze({ DISABLED: 0, ENABLED: 1, INSECURE: 2 }) },
      UiElements: Object.freeze({ AD_ATTRIBUTION: "adAttribution", COUNTDOWN: "countdown" }),
    };
    Object.defineProperty(google, "ima", { configurable: true, enumerable: true, writable: true, value: ima });
    if (!googleSlot) Object.defineProperty(window, "google", {
      configurable: true, enumerable: true, writable: true, value: google,
    });
  } catch (_) {}
})();`);
const SCRIPT_REPLACEMENTS = new Map([
  ["", SCRIPT_REPLACEMENT], ["chartbeat.js", CHARTBEAT_REPLACEMENT], ["fingerprint2.js", FINGERPRINT2_REPLACEMENT],
  ["google-ima.js", GOOGLE_IMA_REPLACEMENT], ["googlesyndication_adsbygoogle.js", ADSBYGOOGLE_REPLACEMENT]
]);
// One second of black H.264 video at 64x64. Keep the frame dimensions within the Windows decoder limits.
const MEDIA_REPLACEMENT = "data:video/mp4;base64," +
  "AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAANMbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAA+gAAQAAAQAA" +
  "AAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAA" +
  "AnZ0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAA+gAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAA" +
  "AAAAAAAAAAAAAABAAAAAAEAAAABAAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAPoAAAAAAABAAAAAAHubWRpYQAAACBtZGhk" +
  "AAAAAAAAAAAAAAAAAAAoAAAAKABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABmW1p" +
  "bmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAVlzdGJsAAAAuXN0c2QA" +
  "AAAAAAAAAQAAAKlhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAEAAQABIAAAASAAAAAAAAAABFUxhdmM2MC4zMS4xMDIgbGli" +
  "eDI2NAAAAAAAAAAAAAAAGP//AAAAL2F2Y0MBQsAK/+EAF2dCwArZBCbARAAAAwAEAAADAFA8SJkgAQAFaMuDyyAAAAAQcGFzcAAA" +
  "AAEAAAABAAAAFGJ0cnQAAAAAAAAXSAAAF0gAAAAYc3R0cwAAAAAAAAABAAAACgAABAAAAAAUc3RzcwAAAAAAAAABAAAAAQAAABxz" +
  "dHNjAAAAAAAAAAEAAAABAAAACgAAAAEAAAA8c3RzegAAAAAAAAAAAAAACgAAAo8AAAAKAAAACgAAAAoAAAAKAAAACgAAAAoAAAAK" +
  "AAAACgAAAAoAAAAUc3RjbwAAAAAAAAABAAADfAAAAGJ1ZHRhAAAAWm1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAA" +
  "AAAAAAAAAAAALWlsc3QAAAAlqXRvbwAAAB1kYXRhAAAAAQAAAABMYXZmNjAuMTYuMTAwAAAACGZyZWUAAALxbWRhdAAAAnEGBf//" +
  "bdxF6b3m2Ui3lizYINkj7u94MjY0IC0gY29yZSAxNjQgcjMxMDggMzFlMTlmOSAtIEguMjY0L01QRUctNCBBVkMgY29kZWMgLSBD" +
  "b3B5bGVmdCAyMDAzLTIwMjMgLSBodHRwOi8vd3d3LnZpZGVvbGFuLm9yZy94MjY0Lmh0bWwgLSBvcHRpb25zOiBjYWJhYz0wIHJl" +
  "Zj0zIGRlYmxvY2s9MTowOjAgYW5hbHlzZT0weDE6MHgxMTEgbWU9aGV4IHN1Ym1lPTcgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBt" +
  "aXhlZF9yZWY9MSBtZV9yYW5nZT0xNiBjaHJvbWFfbWU9MSB0cmVsbGlzPTEgOHg4ZGN0PTAgY3FtPTAgZGVhZHpvbmU9MjEsMTEg" +
  "ZmFzdF9wc2tpcD0xIGNocm9tYV9xcF9vZmZzZXQ9LTIgdGhyZWFkcz0yIGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVh" +
  "ZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBjb25zdHJhaW5lZF9pbnRyYT0wIGJmcmFt" +
  "ZXM9MCB3ZWlnaHRwPTAga2V5aW50PTI1MCBrZXlpbnRfbWluPTEwIHNjZW5lY3V0PTQwIGludHJhX3JlZnJlc2g9MCByY19sb29r" +
  "YWhlYWQ9NDAgcmM9Y3JmIG1idHJlZT0xIGNyZj0yMy4wIHFjb21wPTAuNjAgcXBtaW49MCBxcG1heD02OSBxcHN0ZXA9NCBpcF9y" +
  "YXRpbz0xLjQwIGFxPTE6MS4wMACAAAAAFmWIhA/yYoAAw+ycnJ1111111111114AAAAGQZo4H+EYAAAABkGaVAf4RgAAAAZBmmA/" +
  "wjAAAAAGQZqAP8IwAAAABkGaoD/CMAAAAAZBmsA/wjAAAAAGQZrgP8IwAAAABkGbADvCMAAAAAZBmyA3wjA=";
// Original silent MP3: 4410 zero PCM samples at 44100 Hz, a nominal 100 ms, encoded deterministically.
const MP3_REPLACEMENT = "data:audio/mpeg;base64," +
  "//tAwAAAAAAAAAAAAAAAAAAAAAAASW5mbwAAAA8AAAAFAAACwABoaGhoaGhoaGhoaGhoaGhoaGhojo6Ojo6Ojo6Ojo6Ojo6O" +
  "jo6Ojo60tLS0tLS0tLS0tLS0tLS0tLS0tNra2tra2tra2tra2tra2tra2tra//////////////////////////8AAAAATGF2" +
  "ZiBsYW1lAAAAAAAAAAAAAAAAJAMGAAAAAAAAAsDL8WviAAAAAAD/+xDEAAPAAAGkAAAAIAAANIAAAARMQU1FMy4xMDBVVVVV" +
  "VVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/7" +
  "EsQpg8AAAaQAAAAgAAA0gAAABFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV" +
  "VVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/7EMRTg8AAAaQAAAAgAAA0gAAABFVVVVVVVVVVVVVVVVVVVVVVVVVV" +
  "VVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//sSxH0DwAAB" +
  "pAAAACAAADSAAAAEVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV" +
  "VVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//sQxKcDwAABpAAAACAAADSAAAAEVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV" +
  "VVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVU=";
const MEDIA_REPLACEMENTS = new Map([["", MEDIA_REPLACEMENT], ["noop-0.1s.mp3", MP3_REPLACEMENT]]);
const FRAME_REPLACEMENT = "data:text/html;charset=utf-8,%3C!doctype%20html%3E%3Cmeta%20charset%3Dutf-8%3E" +
  "%3Ctitle%3E%3C%2Ftitle%3E";
const NOOP_TEXT_REPLACEMENT = "data:text/plain;base64,Cg==";
// Code-owned image-request replacements, including transparent bitmaps of the requested dimensions.
const IMAGE_REPLACEMENTS = new Map([
  ["nooptext", NOOP_TEXT_REPLACEMENT],
  ["noop.txt", NOOP_TEXT_REPLACEMENT],
  ["1x1.gif", "data:image/gif;base64," +
    "R0lGODlhAQABAIAAAPDw8A2qHCH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=="],
  ["2x2.png", "data:image/png;base64," +
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAA" +
    "DsMAAA7DAcdvqGQAAAALSURBVBhXY2BABwAAEgABp3qZbgAAAABJRU5ErkJggg=="],
  ["3x2.png", "data:image/png;base64," +
    "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAA" +
    "DsMAAA7DAcdvqGQAAAALSURBVBhXY2DABQAAGgABbLeDLwAAAABJRU5ErkJggg=="],
  ["32x32.png", "data:image/png;base64," +
    "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAA" +
    "DsMAAA7DAcdvqGQAAAAaSURBVFhH7cEBAQAAAIIg/69uSEABAAAA7wYQIAABwWAsnwAAAABJRU5ErkJggg=="]
]);
const RESPONSES = ["http-on-examine-response", "http-on-examine-cached-response"];
const STATUS_REQUEST = "dromyuq-status-request";
const STATUS_CHANGED = "dromyuq-status-changed";
const RELOAD_RULES = "dromyuq-reload-rules";
const IMPORT_LIST = "dromyuq-import-filter-list";
const REMOVE_IMPORT = "dromyuq-remove-imported-list";
const SAVE_REPORT = "dromyuq-save-import-report";
const DYNAMIC_COMMAND = "dromyuq-dynamic-rules-command";
const STATUS_TOPICS = [STATUS_REQUEST, RELOAD_RULES, IMPORT_LIST, REMOVE_IMPORT, SAVE_REPORT, DYNAMIC_COMMAND];
const IMPORT_MODULE = "chrome://dromyuq/content/filter-import.jsm";
const ACTIVITY_MODULE = "chrome://dromyuq/content/filter-activity.jsm";
const COSMETIC_MODULE = "chrome://dromyuq/content/cosmetic.jsm";
const SCRIPTLET_MODULE = "chrome://dromyuq/content/scriptlets.jsm";
const NODE_TEXT_SCRIPTLET_MODULE = "chrome://dromyuq/content/node-text-scriptlets.jsm";
const ATTRIBUTE_SCRIPTLET_MODULE = "chrome://dromyuq/content/attribute-scriptlets.jsm";
const XHR_SCRIPTLET_MODULE = "chrome://dromyuq/content/xhr-scriptlets.jsm";
const PROCEDURAL_TEXT_MODULE = "chrome://dromyuq/content/procedural-text.jsm";
const PROCEDURAL_XPATH_MODULE = "chrome://dromyuq/content/procedural-xpath.jsm";
const DYNAMIC_MODULE = "chrome://dromyuq/content/dynamic.jsm";
const DOCUMENT_MODULE = "chrome://dromyuq/content/document-blocking.jsm";
const POPUP_POLICY_MODULE = "chrome://dromyuq/content/popup-policy.jsm";
// A new revision can load alongside the globals held by older in-flight listeners.
const HTML_FILTERS_MODULE = "chrome://dromyuq/content/html-filters.jsm?revision=html-head-and-script";
const HTML_RESPONSE_MODULE = "chrome://dromyuq/content/html-response.jsm?revision=html-head-and-script";
const MAX_ACTIVE_HTML_RESPONSES = 8;
const MAX_ACTIVE_JSON_RESPONSES = 8;
const MAX_RULE_BYTES = 64 * 1024;
const MAX_HOST_BYTES = 254;
const MAX_PATH_BYTES = 16 * 1024;
const MAX_FILTER_URL_BYTES = 17000;
const HTTP_METHODS = ["CONNECT", "DELETE", "GET", "HEAD", "OPTIONS", "PATCH", "POST", "PUT"];
const NO_HTTP_METHOD = Object.freeze([null, 0]);
const ABI_VERSION = 1;
const BLOCK = 1;
const EXCEPTION = 2;
const RESOURCE_SCRIPT = 1;
const RESOURCE_IMAGE = 2;
const RESOURCE_SUBDOCUMENT = 3;
const RESOURCE_STYLESHEET = 4;
const RESOURCE_XMLHTTPREQUEST = 5;
const RESOURCE_POPUP = 6;
const RESOURCE_POPUNDER = 18;
const POPUNDER_CANDIDATE_MS = 10000;
const RESOURCE_MEDIA = 7;
const RESOURCE_DOCUMENT = 8;
const RESOURCE_FONT = 9;
const RESOURCE_GENERICHIDE = 10;
const RESOURCE_SPECIFICHIDE = 11;
const RESOURCE_OBJECT = 12;
const RESOURCE_PING = 13;
const RESOURCE_WEBSOCKET = 14;
const RESOURCE_OTHER = 15;
const RESOURCE_INLINE_SCRIPT = 16;
const RESOURCE_INLINE_FONT = 17;
const QUERY_PRUNE_RESOURCES = new Set([
  RESOURCE_XMLHTTPREQUEST, RESOURCE_SCRIPT, RESOURCE_IMAGE, RESOURCE_STYLESHEET, RESOURCE_FONT, RESOURCE_MEDIA
]);
const URI_TRANSFORM_ATTEMPT_PROPERTY = "dromyuq.uriTransformAttempted";
const URL_SKIP_ATTEMPT_PROPERTY = "dromyuq.urlSkipAttempted";
const COSMETIC_CONTEXTS = [[1, RESOURCE_GENERICHIDE], [2, RESOURCE_SPECIFICHIDE]];
const DYNAMIC_RESOURCE_TYPES = {
  [RESOURCE_SCRIPT]: "script",
  [RESOURCE_IMAGE]: "image",
  [RESOURCE_SUBDOCUMENT]: "sub_frame",
  [RESOURCE_STYLESHEET]: "stylesheet",
  [RESOURCE_XMLHTTPREQUEST]: "xmlhttprequest",
  [RESOURCE_MEDIA]: "media",
  [RESOURCE_FONT]: "font",
  [RESOURCE_OBJECT]: "object",
  [RESOURCE_PING]: "ping",
  [RESOURCE_OTHER]: "other",
  [RESOURCE_WEBSOCKET]: "websocket"
};
const PARTY_UNKNOWN = 0;
const PARTY_FIRST = 1;
const PARTY_THIRD = 2;
const DIAGNOSTIC_HOSTS = new Set(["127.0.0.1", "script.dromyuq.test"]);
let engine = null;
let listTools = null;
let activityTools = null;
let cosmeticTools = null;
let scriptletTools = null;
let dynamicTools = null;
let documentTools = null;
let popupPolicy = null;
let htmlFilters = null;
let htmlResponse = null;
const activeHTMLResponses = new Set();
const activeJSONResponses = new Set();
let effectiveTLD = null;
let diagnostics = false;
let statusRegistered = false;
let status = { active: false, canReload: false, rules: "Not loaded", detail: "" };

class StartupError extends Error {}
class RuleLoadError extends Error {}

const statusProvider = {
  observe(subject, topic, data) {
    switch (topic) {
      case RELOAD_RULES:
        replaceRules(false);
        break;
      case IMPORT_LIST:
        importList(subject.QueryInterface(Ci.nsIFile));
        break;
      case REMOVE_IMPORT:
        removeImport();
        break;
      case SAVE_REPORT:
        saveImportReport(subject.QueryInterface(Ci.nsIFile));
        break;
      case DYNAMIC_COMMAND:
        dynamicCommand(subject.QueryInterface(Ci.nsISupportsString));
        break;
      case STATUS_REQUEST:
        subject.QueryInterface(Ci.nsISupportsString).data = serializeStatus(true, data === "activity");
        break;
    }
  }
};

function serializeStatus(includePage = false, includeJournal = false) {
  const digest = engine && engine.trustedImportDigest;
  const trusted = Boolean(digest && digest === scriptletTools.configuredTrustDigest());
  const importDetail = (status.importDetail || "") + (trusted ? " Trusted by its SHA-256." : "");
  const current = {...status, importDetail, blockedRequests: engine ? engine.blockedRequests : 0};
  if (includePage && engine) {
    let document = null, host = "";
    try {
      const browser = Services.wm.getMostRecentWindow("navigator:browser");
      document = browser && browser.gBrowser.selectedBrowser.contentDocument;
      host = document ? pageHost(document.nodePrincipal.URI) : "";
    } catch (_) {
      // The selected tab can close while the dialog is reading its counters.
    }
    current.pageActivity = engine.activity.snapshot(document, host, includeJournal);
  }
  return JSON.stringify(current);
}

function publishStatus(rules, detail = "") {
  const report = engine && engine.importReport;
  status = {
    active: Boolean(engine && (engine.handle || engine.imported || engine.dynamic)),
    canReload: Boolean(engine),
    rules,
    detail,
    dynamicRules: engine ? engine.dynamicRules : "Not loaded",
    dynamicDetail: engine ? engine.dynamicDetail : "",
    importedCount: engine ? engine.importedCount : 0,
    hasImportedList: Boolean(engine && engine.imported),
    importSkipped: report ? report.skipped : null,
    importCancelled: report ? report.cancelled : 0,
    importControls: report ? report.controls : 0,
    canSaveImportReport: Boolean(report && report.hasFindings),
    importDetail: engine ? engine.importDetail : "",
    importPreview: report ? report.preview : ""
  };
  Services.obs.notifyObservers(null, STATUS_CHANGED, serializeStatus());
}

function writeTestLog(message) {
  if (!diagnostics) {
    return;
  }
  try {
    const file = Services.dirsvc.get("ProfD", Ci.nsIFile);
    file.append("dromyuq-diagnostics.log");
    const stream = Cc["@mozilla.org/network/file-output-stream;1"]
      .createInstance(Ci.nsIFileOutputStream);
    stream.init(file, 0x02 | 0x08 | 0x10, 0o600, 0);
    try {
      const line = message + "\n";
      stream.write(line, line.length);
    } finally {
      stream.close();
    }
  } catch (error) {
    Cu.reportError(error);
  }
}

function reportInactive(message) {
  Services.console.logStringMessage("DromYuq inactive. " + message);
  writeTestLog("inactive " + message);
}

function readRules(ctypes) {
  try {
    return readRuleSource(ctypes);
  } catch (error) {
    if (error instanceof RuleLoadError) {
      throw error;
    }
    throw new RuleLoadError("Could not read the rules file.");
  }
}

function manualFile() {
  const file = Services.dirsvc.get("ProfD", Ci.nsIFile);
  file.append("dromyuq-rules.txt");
  return file;
}

function readRuleSource(ctypes) {
  const file = manualFile();
  if (!file.exists()) {
    return { buffer: null, length: 0, rules: "No rules file" };
  }
  if (!file.isFile()) {
    throw new RuleLoadError("Rules path must be a regular file.");
  }
  const input = Cc["@mozilla.org/network/file-input-stream;1"]
    .createInstance(Ci.nsIFileInputStream);
  input.init(file, 1, 0, 0);

  try {
    const binary = Cc["@mozilla.org/binaryinputstream;1"]
      .createInstance(Ci.nsIBinaryInputStream);
    binary.setInputStream(input);
    const length = binary.available();
    if (length > MAX_RULE_BYTES) {
      throw new RuleLoadError("Rules file exceeds 64 KiB.");
    }

    if (length === 0) {
      return { buffer: null, length: 0, rules: "Empty file" };
    }
    const data = binary.readByteArray(length);
    const buffer = ctypes.uint8_t.array(length)(data);
    if (binary.available() !== 0) {
      throw new RuleLoadError("Rules file changed while being read.");
    }
    return { buffer, length, rules: "Loaded", lines: activityTools.sourceLines(Uint8Array.from(data)) };
  } finally {
    input.close();
  }
}

const NATIVE_LIBRARY_MAX_BYTES = 32 * 1024 * 1024;
const NATIVE_LIBRARY_COPY_BYTES = 64 * 1024;

function removeNativeFiles(dll, directory) {
  try {
    if (dll && dll.exists()) dll.remove(false);
    if (directory && directory.exists()) directory.remove(false);
  } catch (error) {
    Cu.reportError(error);
  }
}

function installedNativeLibrary(installPath, name) {
  if (installPath.isDirectory()) {
    const dll = installPath.clone();
    dll.append(name);
    if (!dll.isFile()) throw new StartupError("Installed native library is missing.");
    return {dll, directory: null};
  }

  const reader = Cc["@mozilla.org/libjar/zip-reader;1"].createInstance(Ci.nsIZipReader);
  const directory = Services.dirsvc.get("ProfLD", Ci.nsIFile);
  directory.append("dromyuq-native");
  let created = false, dll = null, input = null, output = null, opened = false;
  try {
    reader.open(installPath);
    opened = true;
    if (!reader.hasEntry(name)) throw new StartupError("Installed native library is missing.");
    const entry = reader.getEntry(name);
    if (!entry || entry.isDirectory || entry.realSize < 1 || entry.realSize > NATIVE_LIBRARY_MAX_BYTES) {
      throw new StartupError("Installed native library is invalid.");
    }
    directory.createUnique(Ci.nsIFile.DIRECTORY_TYPE, 0o700);
    created = true;
    dll = directory.clone();
    dll.append(name);
    dll.create(Ci.nsIFile.NORMAL_FILE_TYPE, 0o600);
    input = Cc["@mozilla.org/binaryinputstream;1"].createInstance(Ci.nsIBinaryInputStream);
    input.setInputStream(reader.getInputStream(name));
    output = Cc["@mozilla.org/network/file-output-stream;1"].createInstance(Ci.nsIFileOutputStream);
    output.init(dll, 0x02, 0, 0);
    const writer = Cc["@mozilla.org/binaryoutputstream;1"].createInstance(Ci.nsIBinaryOutputStream);
    writer.setOutputStream(output);
    let remaining = entry.realSize;
    while (remaining) {
      const bytes = input.readByteArray(Math.min(NATIVE_LIBRARY_COPY_BYTES, remaining));
      if (!bytes.length) throw new StartupError("Installed native library is truncated.");
      writer.writeByteArray(bytes, bytes.length);
      remaining -= bytes.length;
    }
    if (input.available() !== 0) throw new StartupError("Installed native library has an unexpected size.");
    output.close();
    output = null;
    input.close();
    input = null;
    reader.close();
    opened = false;
    return {dll, directory};
  } catch (error) {
    if (output) {
      try { output.close(); } catch (_) { }
    }
    if (input) {
      try { input.close(); } catch (_) { }
    }
    if (opened) {
      try { reader.close(); } catch (_) { }
    }
    if (created) removeNativeFiles(dll, directory);
    throw error;
  }
}

function openNative(data) {
  const { ctypes } = Cu.import("resource://gre/modules/ctypes.jsm", {});
  const nativeNames = { WINNT: "dromyuq.dll", Linux: "libdromyuq.so",
                        Darwin: "libdromyuq.dylib" };
  const nativeName = nativeNames[Services.appinfo.OS];
  if (!nativeName) {
    throw new StartupError("Unsupported operating system.");
  }
  const {dll, directory} = installedNativeLibrary(data.installPath, nativeName);
  let library = null;
  try {
    library = ctypes.open(dll.path);
    const abi = ctypes.default_abi;
    const u32 = ctypes.uint32_t;
    const i32 = ctypes.int32_t;
    const chars = ctypes.char.ptr;
    const pointer = ctypes.voidptr_t;
    const version = library.declare("dromyuqAbiVersion", abi, u32)();
    if (version !== ABI_VERSION) {
      throw new StartupError("Incompatible native ABI version.");
    }

    const release = library.declare("dromyuqRelease", abi, ctypes.void_t, pointer);
    const create = library.declare("dromyuqCreate", abi, i32, ctypes.uint8_t.ptr, u32,
                                   pointer.ptr, u32.ptr);
    const match = library.declare("dromyuqMatch", abi, i32, pointer, chars, u32,
                                  chars, u32, chars, u32, u32, i32.ptr, u32.ptr);
    const importFilters = library.declare("dromyuqImportFilters", abi, i32, ctypes.uint8_t.ptr, u32,
                                          ctypes.uint8_t.ptr, u32, pointer.ptr, u32.ptr);
    const preparseFilters = library.declare("dromyuqPreparseFilters", abi, i32, ctypes.uint8_t.ptr, u32,
                                            ctypes.uint8_t.ptr, u32, u32.ptr);
    const matchWithSite = library.declare("dromyuqMatchWithSite", abi, i32, pointer, chars, u32,
                                          chars, u32, chars, u32, u32, chars, u32, u32, chars, u32,
                                          i32.ptr, u32.ptr);
    const matchWithSiteAndMethod = library.declare("dromyuqMatchWithSiteAndMethod", abi, i32, pointer, chars, u32,
                                                   chars, u32, chars, u32, u32, chars, u32, u32, chars, u32,
                                                   chars, u32, i32.ptr, u32.ptr);
    let matchWithSiteAndMethodAndSourceEntity = null;
    try {
      matchWithSiteAndMethodAndSourceEntity = library.declare("dromyuqMatchWithSiteAndMethodAndSourceEntity",
        abi, i32, pointer, chars, u32, chars, u32, chars, u32, u32, chars, u32, u32, chars, u32,
        chars, u32, chars, u32, i32.ptr, u32.ptr);
    } catch (error) {
      // Older ABI 1 libraries retain ordinary DNS scopes without an entity context.
    }
    const httpMethodBuffers = new Map();
    for (const method of HTTP_METHODS) {
      const buffer = [ctypes.char.array()(method), method.length];
      httpMethodBuffers.set(method, buffer);
      httpMethodBuffers.set(method.toLowerCase(), buffer);
    }
    const matchPopupURL = library.declare("dromyuqMatchPopupURL", abi, i32, pointer, chars, u32,
                                          chars, u32, i32.ptr, u32.ptr);
    const getCosmeticExceptions = library.declare("dromyuqCosmeticExceptions", abi, u32, pointer);
    const getInlinePolicyTypes = library.declare("dromyuqInlinePolicyTypes", abi, u32, pointer);
    const addTextRegex = library.declare("dromyuqAddTextRegex", abi, i32, pointer,
                                        ctypes.uint8_t.ptr, u32, u32, u32.ptr);
    const matchTextRegex = library.declare("dromyuqMatchTextRegex", abi, i32, pointer, u32,
                                          ctypes.uint8_t.ptr, u32, u32.ptr, i32.ptr);
    return { ctypes, library, nativeFile: dll, nativeDirectory: directory,
             pointer, create, match, release, version, importFilters, preparseFilters, matchWithSite,
             matchWithSiteAndMethod, matchWithSiteAndMethodAndSourceEntity, httpMethodBuffers, matchPopupURL,
             getCosmeticExceptions, getInlinePolicyTypes, addTextRegex, matchTextRegex,
             cosmeticExceptionTypes: 0, inlinePolicyTypes: 0,
             handle: null, imported: null, csp: [], redirects: [], queryRules: [], uriTransforms: [], urlSkips: [],
             headerRules: [],
             importedCount: 0, importReport: null,
             hasImportedNetworkRules: false, popunderCandidates: new WeakMap(), html: null, dynamic: null,
             dynamicEditor: null, activity: activityTools.create(),
             manualLines: null, importedLines: null,
             dynamicRules: "Not loaded", dynamicDetail: "",
             importDetail: "", blockedRequests: 0, dll: diagnostics ? dll.path : "" };
  } catch (error) {
    if (library) library.close();
    if (directory) removeNativeFiles(dll, directory);
    throw error;
  }
}

function createRules(state) {
  const { ctypes } = state;
  const source = readRules(ctypes);
  const handle = state.pointer();
  const line = ctypes.uint32_t();
  const start = Date.now();
  const result = state.create(source.buffer, source.length, handle.address(),
                              line.address());
  const prepareMs = Date.now() - start;
  if (result !== 0 || handle.isNull()) {
    if (!handle.isNull()) {
      state.release(handle);
    }
    throw new RuleLoadError(line.value ? "Invalid rule at line " + line.value + "."
                                      : "Could not create native ruleset.");
  }

  return { handle, rules: source.rules, prepareMs, lines: source.lines };
}

function adoptDynamicRules(state, candidate) {
  const previous = state.dynamic;
  state.dynamic = candidate.index;
  state.dynamicEditor = candidate.editor;
  state.dynamicRules = candidate.status;
  state.dynamicDetail = "";
  if (previous !== state.dynamic && ((previous && previous.cosmeticSwitches.size) ||
      (state.dynamic && state.dynamic.cosmeticSwitches.size))) {
    try {
      cosmeticTools.refresh();
    } catch (error) {
      state.dynamicDetail = "Rules applied. Could not refresh element hiding in open tabs.";
    }
  }
}

function dynamicCommand(exchange) {
  const state = engine;
  const tools = dynamicTools;
  let reply;
  let changed = false;
  try {
    if (!state || !tools) throw new RuleLoadError("Dynamic rules are unavailable.");
    if (!state.dynamicEditor) state.dynamicEditor = tools.createEditor();
    if (exchange.data.length > tools.maxCommandLength) {
      throw new tools.DynamicRuleError("Dynamic rules command exceeds its size limit.");
    }
    let request;
    try { request = JSON.parse(exchange.data); }
    catch (_) { throw new tools.DynamicRuleError("Invalid dynamic rules command JSON."); }
    const candidate = tools.edit(state.dynamicEditor, state.dynamic, request);
    if (request.action !== "get") {
      adoptDynamicRules(state, candidate);
      changed = true;
    }
    reply = { ok: true, ...tools.snapshot(state.dynamicEditor), error: "" };
  } catch (error) {
    const snapshot = tools && state && state.dynamicEditor ? tools.snapshot(state.dynamicEditor) : {};
    const known = error instanceof RuleLoadError || (tools && error instanceof tools.DynamicRuleError);
    reply = { ok: false, ...snapshot,
      error: known ? error.message : "Could not update dynamic rules." };
  }
  exchange.data = JSON.stringify(reply);
  // Broadcast status only, never editor text or a draft that could replace another dialog's input.
  if (changed) publishStatus(status.rules, status.detail);
}

function replaceDynamicRules(state) {
  try {
    if (!state.dynamicEditor) state.dynamicEditor = dynamicTools.createEditor();
    if (dynamicTools.isDirty(state.dynamicEditor)) {
      state.dynamicDetail = "Temporary dynamic rules kept.";
      return;
    }
    const candidate = dynamicTools.load();
    adoptDynamicRules(state, candidate);
  } catch (error) {
    state.dynamicRules = state.dynamic ? "Previous rules kept" : "Load failed";
    state.dynamicDetail = error instanceof dynamicTools.DynamicRuleError
      ? error.message : "Could not read the dynamic rules file.";
    return;
  }
}

function replaceRules(initial) {
  const state = engine;
  if (!state) {
    return;
  }
  replaceDynamicRules(state);
  if (!initial) {
    loadStoredImport(state, "reload");
  }

  let candidate;
  try {
    candidate = createRules(state);
  } catch (error) {
    const message = error instanceof RuleLoadError ? error.message
                                                   : "Could not create native ruleset.";
    if (state.handle) {
      publishStatus("Previous rules kept", message);
      Services.console.logStringMessage("DromYuq kept the previous rules. " + message);
    } else {
      publishStatus("Load failed", message);
      if (state.imported || state.dynamic) {
        Services.console.logStringMessage("DromYuq could not load its rules file. " + message);
      } else {
        reportInactive(message);
      }
    }
    return;
  }

  // The matcher and the button run on the main thread. Publish the new
  // handle before releasing the old one and sending any status notifications.
  const previous = state.handle;
  state.handle = candidate.handle;
  state.manualLines = candidate.lines;
  if (previous) {
    state.release(previous);
  }
  publishStatus(candidate.rules, initial ? "" : "Rules reloaded.");

  if (initial) {
    writeTestLog("startup abi=" + state.version + " app=" + Services.appinfo.ID +
                 " version=" + Services.appinfo.version + " build=" + Services.appinfo.appBuildID +
                 " platform=" + Services.appinfo.XPCOMABI +
                 " prepareMs=" + candidate.prepareMs + " dll=" + state.dll);
  }
}

function cosmeticsDisabled(document) {
  const index = engine && engine.dynamic;
  if (!index || !index.cosmeticSwitches.size) {
    return false;
  }
  return dynamicTools.disablesCosmetics(index, topPageHost(document.defaultView));
}

function cosmeticModes(document) {
  if (cosmeticsDisabled(document)) {
    return 0;
  }
  const state = engine;
  let modes = cosmeticTools.ALL_HIDING;
  if (!state || !state.imported || !state.cosmeticExceptionTypes) {
    return modes;
  }

  try {
    const uri = document.documentURIObject || Services.io.newURI(document.documentURI, null, null);
    const spec = filterURL(uri);
    const host = pageHost(uri);
    const path = requestPath(uri);
    if (!spec || !host || host.length > MAX_HOST_BYTES || path.length > MAX_PATH_BYTES) {
      return modes;
    }
    const { ctypes } = state;
    const schemeBytes = ctypes.char.array()(uri.scheme);
    const hostBytes = ctypes.char.array()(host);
    const pathBytes = ctypes.char.array()(path);
    const urlBytes = ctypes.char.array()(spec);
    const decision = ctypes.int32_t();
    const line = ctypes.uint32_t();
    const request = [schemeBytes, schemeBytes.length - 1, hostBytes, hostBytes.length - 1,
                     pathBytes, pathBytes.length - 1];
    const context = nativeSourceContext(state, host, host, PARTY_FIRST);
    for (const [mode, resource] of COSMETIC_CONTEXTS) {
      if (!(state.cosmeticExceptionTypes & mode)) {
        continue;
      }
      const result = matchImportedWithContext(state, state.imported, [...request, resource], urlBytes,
        context, [decision.address(), line.address()]);
      if (result === 0 && decision.value === EXCEPTION) {
        modes &= ~mode;
      }
    }
  } catch (error) {
    // A closing document may lose its URI while the current sheets are refreshed.
  }
  return modes;
}

function replaceCosmetics(rules) {
  try {
    cosmeticTools.replace(rules, cosmeticModes, recordCosmeticActivity);
    return true;
  } catch (error) {
    Cu.reportError(error);
    return false;
  }
}

function loadImport(state, file, mode) {
  const persist = mode === "import";
  state.importReport = null;
  let candidate;
  let adopted = false;
  try {
    const bytes = listTools.read(file);
    candidate = listTools.compile(state, bytes);
    state.importReport = candidate.report;
    if (!candidate.report.accepted && !candidate.report.controls) {
      state.importDetail = state.imported ? "No compatible rules. Previous import kept."
                                           : "No compatible rules.";
      return;
    }

    const cosmeticExceptionTypes = state.getCosmeticExceptions(candidate.handle);
    const inlinePolicyTypes = state.getInlinePolicyTypes(candidate.handle);
    const importedLines = activityTools.sourceLines(candidate.report.bytes, candidate.report.provenance);
    if (persist) {
      try {
        listTools.saveList(bytes);
      } catch (error) {
        throw new listTools.ImportError("Could not save the selected list.");
      }
    }

    // Publish the replacement on the main thread after the file commit.
    const previous = state.imported;
    const previousCsp = state.csp;
    const previousRedirects = state.redirects;
    const previousQueryRules = state.queryRules;
    const previousURITransforms = state.uriTransforms;
    const previousURLSkips = state.urlSkips;
    const previousHeaderRules = state.headerRules;
    state.imported = candidate.handle;
    state.importedLines = importedLines;
    state.trustedImportDigest = candidate.trustedDigest;
    state.csp = candidate.csp;
    state.redirects = candidate.redirects;
    state.queryRules = candidate.queryRules;
    state.uriTransforms = candidate.uriTransforms;
    state.urlSkips = candidate.urlSkips;
    state.headerRules = candidate.headerRules;
    replaceHTMLIndex(state, candidate.html);
    state.importedCount = candidate.report.accepted;
    state.hasImportedNetworkRules = candidate.report.networkCount > 0;
    state.popunderCandidates = new WeakMap();
    state.cosmeticExceptionTypes = cosmeticExceptionTypes;
    state.inlinePolicyTypes = inlinePolicyTypes;
    adopted = true;
    try {
      state.importDetail = persist ? "Filter list imported."
                                  : mode === "reload" ? "Imported filter list reloaded." : "Imported list restored.";
      if (!replaceCosmetics(candidate.cosmetics)) {
        state.importDetail += " Could not update element hiding.";
      }
      scriptletTools.replace(candidate.scriptlets, candidate.trustedDigest);
    } finally {
      listTools.releaseCsp(state, previousCsp);
      listTools.releaseCsp(state, previousRedirects);
      listTools.releaseCsp(state, previousQueryRules);
      listTools.releaseCsp(state, previousURITransforms);
      listTools.releaseCsp(state, previousURLSkips);
      listTools.releaseCsp(state, previousHeaderRules);
      if (previous) {
        state.release(previous);
      }
    }
  } catch (error) {
    const message = error instanceof listTools.ImportError ? error.message
                                                          : "Could not read the selected filter list.";
    state.importDetail = state.imported ? message + " Previous import kept." : message;
  } finally {
    if (mode === "reload" && !adopted && (!candidate || candidate.trustedDigest !== state.trustedImportDigest)) {
      revokeImportedTrust(state);
    }
    if (candidate && !adopted) {
      listTools.releaseCsp(state, candidate.csp);
      listTools.releaseCsp(state, candidate.redirects);
      listTools.releaseCsp(state, candidate.queryRules);
      listTools.releaseCsp(state, candidate.uriTransforms);
      listTools.releaseCsp(state, candidate.urlSkips);
      listTools.releaseCsp(state, candidate.headerRules);
      state.release(candidate.handle);
    }
  }
}

function revokeImportedTrust(state) {
  if (state.trustedImportDigest) {
    state.trustedImportDigest = null;
    scriptletTools.revokeTrust();
  }
}

function loadStoredImport(state, mode) {
  try {
    const file = listTools.storedFile();
    if (file.exists() || state.imported) {
      loadImport(state, file, mode);
    }
  } catch (error) {
    if (mode === "reload") {
      revokeImportedTrust(state);
    }
    state.importDetail = state.imported ? "Could not read the stored filter list. Previous import kept."
                                       : "Could not read the stored filter list.";
  }
}

function importList(file) {
  if (engine) {
    loadImport(engine, file, "import");
    publishStatus(status.rules, status.detail);
  }
}

function removeImport() {
  const state = engine;
  if (!state || !state.imported) {
    return;
  }

  try {
    const file = listTools.storedFile();
    if (file.exists()) {
      file.remove(false);
    }
    const previous = state.imported;
    const previousCsp = state.csp;
    const previousRedirects = state.redirects;
    const previousQueryRules = state.queryRules;
    const previousURITransforms = state.uriTransforms;
    const previousURLSkips = state.urlSkips;
    const previousHeaderRules = state.headerRules;
    state.imported = null;
    state.importedLines = null;
    state.csp = [];
    state.redirects = [];
    state.queryRules = [];
    state.uriTransforms = [];
    state.urlSkips = [];
    state.headerRules = [];
    replaceHTMLIndex(state, null);
    state.importedCount = 0;
    state.hasImportedNetworkRules = false;
    state.popunderCandidates = new WeakMap();
    state.cosmeticExceptionTypes = 0;
    state.inlinePolicyTypes = 0;
    state.importReport = null;
    try {
      state.trustedImportDigest = null;
    state.importDetail = "Imported list removed.";
      if (!replaceCosmetics(null)) {
        state.importDetail += " Could not clear element hiding.";
      }
      scriptletTools.replace(null);
    } finally {
      listTools.releaseCsp(state, previousCsp);
      listTools.releaseCsp(state, previousRedirects);
      listTools.releaseCsp(state, previousQueryRules);
      listTools.releaseCsp(state, previousURITransforms);
      listTools.releaseCsp(state, previousURLSkips);
      listTools.releaseCsp(state, previousHeaderRules);
      state.release(previous);
    }
  } catch (error) {
    state.importDetail = "Could not remove the imported list.";
  }
  publishStatus(status.rules, status.detail);
}

function saveImportReport(file) {
  if (!engine || !engine.importReport || !engine.importReport.hasFindings) {
    return;
  }

  try {
    if (file.equals(manualFile()) || file.equals(listTools.storedFile()) || file.equals(dynamicTools.rulesFile())) {
      throw new Error("Cannot replace a rules file.");
    }
    listTools.saveReport(file, engine.importReport);
    engine.importDetail = "Import report saved.";
  } catch (error) {
    engine.importDetail = "Could not save the import report.";
  }
  publishStatus(status.rules, status.detail);
}

function entityFromBaseDomain(host, base) {
  // The caller supplies a registrable base returned by the browser's effective TLD service.
  const valid = value => typeof value === "string" && value.length <= 253 && value.split(".").every(label =>
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
  if (!valid(host) || !valid(base)) return "";
  const suffix = base.indexOf(".");
  return suffix > 0 && (host === base || host.endsWith("." + base))
    ? host.slice(0, host.length - (base.length - suffix)) : "";
}

function siteForHost(host, context) {
  const normalized = host.toLowerCase().replace(/\.$/, "");
  try {
    const base = effectiveTLD.getBaseDomainFromHost(normalized);
    if (context) {
      try {
        context.entity = entityFromBaseDomain(normalized, base);
      } catch (error) {
        // Entity availability cannot invalidate an authoritative registrable site.
        context.entity = "";
      }
    }
    return base;
  } catch (error) {
    if (error.result === Cr.NS_ERROR_HOST_IS_IP_ADDRESS ||
        error.result === Cr.NS_ERROR_INSUFFICIENT_DOMAIN_LEVELS) {
      return normalized;
    }
    throw error;
  }
}

function loadingHost(info) {
  try {
    const principal = info.loadingPrincipal;
    const context = principal && principal.URI;
    return context && (context.scheme === "http" || context.scheme === "https") ? context.asciiHost : "";
  } catch (error) {
    return "";
  }
}

function requestParty(host, sourceHost) {
  if (!sourceHost) {
    return PARTY_UNKNOWN;
  }
  try {
    if (!effectiveTLD) {
      effectiveTLD = Cc["@mozilla.org/network/effective-tld-service;1"]
        .getService(Ci.nsIEffectiveTLDService);
    }
    return siteForHost(host) === siteForHost(sourceHost) ? PARTY_FIRST : PARTY_THIRD;
  } catch (error) {
    return PARTY_UNKNOWN;
  }
}

function nativeSourceContext(state, host, sourceHost, knownParty) {
  const source = sourceHost && sourceHost.length <= MAX_HOST_BYTES ? state.ctypes.char.array()(sourceHost) : null;
  const context = { party: PARTY_UNKNOWN, source, entity: null };
  let entity = "";
  try {
    if (sourceHost) {
      if (!effectiveTLD) {
        effectiveTLD = Cc["@mozilla.org/network/effective-tld-service;1"]
          .getService(Ci.nsIEffectiveTLDService);
      }
      const site = {};
      const sourceSite = siteForHost(sourceHost, source ? site : undefined);
      entity = site.entity || "";
      context.party = siteForHost(host) === sourceSite ? PARTY_FIRST : PARTY_THIRD;
    }
  } catch (error) {
    // Missing, opaque, invalid and IP source entities remain explicitly unknown.
  }
  if (entity) {
    try {
      context.entity = state.ctypes.char.array()(entity);
    } catch (error) {
      // An unavailable entity buffer must not change the already classified request party.
    }
  }
  if (knownParty !== undefined) context.party = knownParty;
  return context;
}

function matchImportedWithContext(state, handle, request, url, context, outputs, method) {
  const { party, source, entity } = context;
  const sourceSize = source ? source.length - 1 : 0;
  const urlSize = url ? url.length - 1 : 0;
  if (state.matchWithSiteAndMethodAndSourceEntity) {
    return state.matchWithSiteAndMethodAndSourceEntity(handle, ...request, url, urlSize, party,
      source, sourceSize, entity, entity ? entity.length - 1 : 0, ...(method || NO_HTTP_METHOD), ...outputs);
  }
  return method
    ? state.matchWithSiteAndMethod(handle, ...request, url, urlSize, party, source, sourceSize, ...method, ...outputs)
    : state.matchWithSite(handle, ...request, url, urlSize, party, source, sourceSize, ...outputs);
}

function* topWindows(channel) {
  const group = channel.loadGroup;
  for (const callbacks of [channel.notificationCallbacks, group && group.notificationCallbacks]) {
    if (!callbacks) {
      continue;
    }
    try {
      const top = callbacks.getInterface(Ci.nsILoadContext).topWindow;
      if (top) {
        yield top;
      }
    } catch (error) {
      // Some channels only provide the context through their load group.
    }
  }
}

function pageHost(uri) {
  return uri && (uri.scheme === "http" || uri.scheme === "https") ? uri.asciiHost : "";
}

function topPageHost(window) {
  try {
    return pageHost(window.top.document.nodePrincipal.URI);
  } catch (error) {
    // An inaccessible top document has no known site policy.
    return "";
  }
}

function topDocumentHost(channel, requireConsistent = false) {
  let selected = "";
  for (const top of topWindows(channel)) {
    try {
      const host = pageHost(top.document.nodePrincipal.URI);
      if (host) {
        if (!requireConsistent) {
          return host;
        }
        if (selected && selected !== host) {
          return "";
        }
        selected = host;
      }
    } catch (error) {
      // The window can go away while a request is being initialized.
    }
  }
  return selected;
}

function activityPage(state, channel, info) {
  try {
    const source = info.loadingDocument;
    const window = source && source.defaultView;
    if (!window || window.closed || window.document !== source ||
        !info.loadingPrincipal || !info.loadingPrincipal.equals(source.nodePrincipal)) return null;
    const owner = window.top;
    let document = null;
    for (const top of topWindows(channel)) {
      if (top !== owner) return null;
      const candidate = top.document;
      if (!pageHost(candidate.nodePrincipal.URI) || (document && document !== candidate)) return null;
      document = candidate;
    }
    return state.activity.observe(document);
  } catch (_) {
    return null;
  }
}

function activityURL(uri) {
  const path = requestPath(uri).split("?", 1)[0];
  return (uri.scheme + "://" + uri.asciiHostPort + path).slice(0, 512);
}

function recordCosmeticActivity(document, outcome, line) {
  const state = engine;
  if (!state || !state.importedLines) return;
  try {
    const window = document.defaultView;
    if (!window || window.closed || window.document !== document) return;
    const top = window.top.document;
    if (!pageHost(top.nodePrincipal.URI)) return;
    const rule = activityTools.sourceRule(state.importedLines, line);
    if (rule) state.activity.recordCosmetic(top, outcome, activityURL(document.documentURIObject), rule);
  } catch (_) {
    // Recording a cosmetic action is optional during document teardown.
  }
}

function dynamicRuleForActivity(rule) {
  const fields = rule.split(" ");
  if (/^https?:\/\//i.test(fields[1])) {
    const uri = Services.io.newURI(fields[1], null, null);
    fields[1] = activityURL(uri) + (fields[1].includes("?") ? "?\u2026" : "");
  }
  return fields.join(" ");
}

function recordActivity(state, page, result, uri, resource, origin, line, dynamicRule) {
  if (!page) return;
  try {
    const source = origin === "Manual" ? state.manualLines : state.importedLines;
    const rule = dynamicRule ? {text: dynamicRuleForActivity(dynamicRule)} : activityTools.sourceRule(source, line);
    state.activity.record(page, result, activityURL(uri), DYNAMIC_RESOURCE_TYPES[resource], origin, rule);
  } catch (_) {
    // Observability must not change a request decision.
  }
}

function initialPopupWindow(top, trigger) {
  try {
    const opener = top.opener;
    if (!opener || opener === top || top.closed || opener.closed || top.location.href !== "about:blank") {
      return null;
    }
    const docShell = top.QueryInterface(Ci.nsIInterfaceRequestor)
      .getInterface(Ci.nsIWebNavigation).QueryInterface(Ci.nsIDocShell);
    if (docShell.hasLoadedNonBlankURI !== false) {
      return null;
    }
    const document = top.document;
    const principal = opener.document.nodePrincipal;
    const sourceHost = pageHost(principal.URI);
    return sourceHost && trigger.equals(principal) ? { top, opener, document, sourceHost } : null;
  } catch (error) {
    // A detached window cannot establish the opening context.
    return null;
  }
}

function initialPopup(channel, info) {
  const trigger = info.triggeringPrincipal;
  if (trigger) {
    for (const top of topWindows(channel)) {
      const popup = initialPopupWindow(top, trigger);
      if (popup) {
        return popup;
      }
    }
  }
  return null;
}

function rememberPopunderCandidate(state, popup, channel) {
  try {
    const { top, opener } = popup;
    if (opener !== opener.top) {
      return;
    }
    const owner = opener.document;
    const now = opener.performance.now();
    const prior = state.popunderCandidates.get(owner);
    if (prior && now < prior.expires) {
      // A second child makes the attribution ambiguous until the original deadline.
      if (prior.child && prior.child.deref() !== top) {
        prior.child = null;
      }
      return;
    }
    if (channel.requestMethod !== "GET" || !channel.originalURI || !channel.originalURI.equals(channel.URI)) {
      return;
    }
    state.popunderCandidates.set(owner, {
      child: new WeakRef(top),
      initial: new WeakRef(popup.document),
      target: channel.URI,
      expires: now + POPUNDER_CANDIDATE_MS
    });
  } catch (error) {
    // A detached or inaccessible popup does not qualify as a candidate.
  }
}

function popunderSource(state, channel, info) {
  if (channel.requestMethod !== "GET" || !info.triggeringPrincipal ||
      !channel.originalURI || !channel.originalURI.equals(channel.URI)) {
    return "";
  }
  let source = "";
  let owner = null;
  for (const top of topWindows(channel)) {
    try {
      const document = top.document;
      if (owner === document) {
        continue;
      }
      if (owner) {
        return "";
      }
      owner = document;
      const candidate = state.popunderCandidates.get(document);
      state.popunderCandidates.delete(document);
      if (!candidate || !candidate.child || top.closed || top !== top.top ||
          top.performance.now() >= candidate.expires ||
          !info.triggeringPrincipal.equals(document.nodePrincipal)) {
        continue;
      }
      const docShell = top.QueryInterface(Ci.nsIInterfaceRequestor)
        .getInterface(Ci.nsIWebNavigation).QueryInterface(Ci.nsIDocShell);
      const scriptNavigation = Ci.nsIDocShell.LOAD_CMD_NORMAL | (Ci.nsIWebNavigation.LOAD_FLAGS_STOP_CONTENT << 16);
      if (docShell.loadType !== scriptNavigation) {
        continue;
      }
      const child = candidate.child.deref();
      if (!child || child.closed || child.opener !== top || child.document === candidate.initial.deref() ||
          child.location.href !== candidate.target.spec) {
        continue;
      }
      const principal = child.document.nodePrincipal;
      if (principal.URI && principal.URI.equals(candidate.target)) {
        source = pageHost(principal.URI);
      }
    } catch (error) {
      return "";
    }
  }
  return source;
}

function matchesPopunder(state, handle, channel, info, url) {
  if (!url) {
    return false;
  }
  const source = popunderSource(state, channel, info);
  const uri = channel.URI;
  const rawPath = requestPath(uri);
  if (!source || !uri.asciiHost || uri.asciiHost.length > MAX_HOST_BYTES ||
      !rawPath || rawPath.length > MAX_PATH_BYTES) {
    return false;
  }
  const { ctypes } = state;
  const scheme = ctypes.char.array()(uri.scheme);
  const host = ctypes.char.array()(uri.asciiHost);
  const path = ctypes.char.array()(rawPath);
  const target = ctypes.char.array()(url);
  const decision = ctypes.int32_t();
  const line = ctypes.uint32_t();
  const request = [scheme, scheme.length - 1, host, host.length - 1, path, path.length - 1, RESOURCE_POPUNDER];
  const outputs = [decision.address(), line.address()];
  const context = nativeSourceContext(state, uri.asciiHost, source);
  if (state.dynamic && dynamicTools.allowsPopunder(state.dynamic, source, uri.asciiHost,
                                                 context.party === PARTY_THIRD, url)) {
    return false;
  }
  return matchImportedWithContext(state, handle, request, target, context, outputs) === 0 && decision.value === BLOCK;
}

function closeBlockedPopup(popup, expectedEngine = null) {
  Services.tm.mainThread.dispatch({
    run() {
      try {
        if ((!expectedEngine || engine === expectedEngine) &&
            !popup.top.closed && popup.top.opener === popup.opener &&
            popup.top.document === popup.document && popup.top.location.href === "about:blank") {
          popup.top.close();
        }
      } catch (error) {
        // The rejected navigation can already have destroyed the window.
      }
    }
  }, Ci.nsIThread.DISPATCH_NORMAL);
}

function matchesImportedOpaquePopup(state, sourceHost, rawURL) {
  if (!state.imported || sourceHost.length > MAX_HOST_BYTES || rawURL.length > MAX_FILTER_URL_BYTES) {
    return false;
  }
  const { ctypes } = state;
  const url = ctypes.char.array()(rawURL);
  const source = ctypes.char.array()(sourceHost);
  const decision = ctypes.int32_t();
  const line = ctypes.uint32_t();
  const result = state.matchPopupURL(state.imported, url, url.length - 1, source, source.length - 1,
                                    decision.address(), line.address());
  return result === 0 && decision.value === BLOCK;
}

function shouldRejectNonHttpPopup(top, principal, rawURL, scheme) {
  const state = engine;
  const policy = state && state.dynamic;
  // uBO does not apply the site switch to the blank target itself.
  const hasPopupSwitch = policy && rawURL !== "about:blank" && scheme !== "dddata" && policy.popupSwitches.size;
  if (!state || (!state.imported && !hasPopupSwitch)) {
    return false;
  }
  const popup = initialPopupWindow(top, principal);
  if (!popup) {
    return false;
  }
  const switched = hasPopupSwitch && dynamicTools.blocksPopups(policy, topPageHost(popup.opener));
  if (!switched && !matchesImportedOpaquePopup(state, popup.sourceHost, rawURL)) {
    return false;
  }
  ++state.blockedRequests;
  closeBlockedPopup(popup, state);
  return true;
}

function dynamicMatch(state, channel, host, resource, url, onRule) {
  const top = topDocumentHost(channel);
  if (!top) {
    return null;
  }
  const party = requestParty(host, top);
  const thirdParty = party === PARTY_UNKNOWN ? null : party === PARTY_THIRD;
  return dynamicTools.match(state.dynamic, top, host, DYNAMIC_RESOURCE_TYPES[resource], thirdParty, url, onRule);
}

function requestMethodContext(state, channel) {
  try {
    return state.httpMethodBuffers.get(channel.requestMethod) || NO_HTTP_METHOD;
  } catch (error) {
    return NO_HTTP_METHOD;
  }
}

function blockRequest(state, channel) {
  if (channel.status === Cr.NS_OK) {
    channel.cancel(Cr.NS_ERROR_ABORT);
    ++state.blockedRequests;
    return true;
  }
  return false;
}

function replacementMatch(state, request, spec, context) {
  const resource = request[request.length - 1];
  const type = resource === RESOURCE_SCRIPT ? "script" : resource === RESOURCE_MEDIA ? "media" :
    resource === RESOURCE_IMAGE ? "image" : resource === RESOURCE_SUBDOCUMENT ? "subdocument" : "";
  const groups = state.redirects.filter(candidate => candidate.resource === type);
  if (!groups.length || !spec) {
    return null;
  }
  const { ctypes } = state;
  const url = ctypes.char.array()(spec);
  const decision = ctypes.int32_t();
  const line = ctypes.uint32_t();
  let legacyLine = 0;
  let importantLegacyLine = 0;
  let broadException = false;
  let failed = false;
  const exceptions = new Set();
  const candidates = new Map();
  for (const group of groups) {
    const result = matchImportedWithContext(state, group.handle, request, url, context,
      [decision.address(), line.address()]);
    if (result !== 0) { failed = true; continue; }
    if (decision.value !== BLOCK) continue;
    const sourceLine = group.lines[line.value - 1];
    if (!sourceLine) { failed = true; continue; }
    if (group.exception) {
      if (group.broad) broadException = true;
      else exceptions.add(group.raw);
      continue;
    }
    if (group.legacy && (!legacyLine || sourceLine < legacyLine)) legacyLine = sourceLine;
    if (group.legacy && group.important && (!importantLegacyLine || sourceLine < importantLegacyLine))
      importantLegacyLine = sourceLine;
    if (group.blockOnly) continue;
    const uri = type === "script" ? SCRIPT_REPLACEMENTS.get(group.token) :
      type === "media" ? MEDIA_REPLACEMENTS.get(group.token) :
      type === "subdocument" ? FRAME_REPLACEMENT : IMAGE_REPLACEMENTS.get(group.token);
    const previous = candidates.get(group.raw);
    if (!previous || (group.important && !previous.important) ||
        (group.important === previous.important && sourceLine < previous.line)) {
      candidates.set(group.raw, { uri, priority: group.priority, line: sourceLine, important: group.important });
    }
  }
  const selected = { legacyLine, importantLegacyLine, uri: null, line: legacyLine };
  if (failed || !candidates.size) return selected;
  if (broadException) {
    for (const [raw, candidate] of candidates) {
      if (!candidate.important) candidates.delete(raw);
    }
  }
  if (!candidates.size) return selected;
  const priority = Math.max(...Array.from(candidates.values(), candidate => candidate.priority));
  let winner = null;
  for (const [raw, candidate] of candidates) {
    if (candidate.priority !== priority) continue;
    // Keep an exact exception in its numeric tier: do not fall back to a lower-priority payload.
    if (!candidate.important && exceptions.has(raw)) return selected;
    // Pinned equal-priority container order is outside this slice. Different payload ties keep the block.
    if (!candidate.uri || (winner && candidate.uri !== winner.uri)) return selected;
    if (!winner || candidate.line < winner.line) winner = candidate;
  }
  return winner ? { legacyLine, importantLegacyLine, uri: winner.uri, line: winner.line } : selected;
}

function requestPath(uri) {
  const path = uri.path;
  const fragment = path.indexOf("#");
  return fragment < 0 ? path : path.slice(0, fragment);
}

const MAX_QUERY_PARAMETERS = 128;
const MAX_QUERY_REGEX_OPERATIONS = 1000000;

function canPruneQuery(channel, resource, navigation) {
  const uri = channel.URI;
  if (channel.requestMethod !== "GET" || channel.status !== Cr.NS_OK ||
      (uri.scheme !== "http" && uri.scheme !== "https")) return false;
  if (resource === RESOURCE_DOCUMENT) {
    // Only the existing strict-document owner can authorize a direct top-level navigation rewrite.
    return Boolean(navigation && navigation.method === "GET" && navigation.url === uri.spec &&
      channel.originalURI.spec === uri.spec &&
      channel.loadInfo.externalContentPolicyType === Ci.nsIContentPolicy.TYPE_DOCUMENT);
  }
  return QUERY_PRUNE_RESOURCES.has(resource);
}

function uriTransformFrameOwner(channel, uri) {
  const info = channel.loadInfo;
  if (channel.requestMethod !== "GET" || channel.status !== Cr.NS_OK || channel.originalURI.spec !== uri.spec ||
      !info || info.externalContentPolicyType !== Ci.nsIContentPolicy.TYPE_SUBDOCUMENT) return null;
  const document = info.loadingDocument;
  const principal = document && document.nodePrincipal;
  if (!principal || !pageHost(principal.URI) || !info.loadingPrincipal || !info.loadingPrincipal.equals(principal) ||
      !info.triggeringPrincipal || !info.triggeringPrincipal.equals(principal)) return null;
  let owner = null;
  for (const callbacks of [channel.notificationCallbacks, channel.loadGroup && channel.loadGroup.notificationCallbacks]) {
    if (!callbacks) continue;
    let context;
    try { context = callbacks.getInterface(Ci.nsILoadContext); } catch (_) { continue; }
    const window = context.associatedWindow, top = context.topWindow;
    if (!window || !top || window === top || window.top !== top || window.closed || top.closed) return null;
    const parent = window.parent, frame = window.frameElement;
    if (!parent || parent === window || parent.closed || parent.document !== document || document.defaultView !== parent ||
        !frame || frame.ownerDocument !== document || frame.contentWindow !== window ||
        frame.namespaceURI !== "http://www.w3.org/1999/xhtml" || frame.localName !== "iframe" ||
        !document.documentElement || !document.documentElement.contains(frame) || !frame.getAttribute("src") ||
        frame.hasAttribute("srcdoc") || frame.src !== uri.spec || (owner && owner !== frame)) return null;
    owner = frame;
  }
  return owner;
}

function transformNavigationURI(state, channel, request, spec, context, navigation) {
  const resource = request[request.length - 1];
  const frame = resource === RESOURCE_SUBDOCUMENT;
  if (!state.uriTransforms.length || !spec || (frame ? !state.uriTransforms.some(group => group.frame) :
      resource !== RESOURCE_DOCUMENT || !canPruneQuery(channel, RESOURCE_DOCUMENT, navigation))) return false;
  const snapshot = state.uriTransforms, digest = state.trustedImportDigest;
  let ownerDocument = null, ownerFrame = null;
  const current = () => engine === state && state.uriTransforms === snapshot && digest !== null &&
    digest === state.trustedImportDigest && digest === scriptletTools.configuredTrustDigest() &&
    (frame ? ownerFrame !== null && ownerFrame === uriTransformFrameOwner(channel, channel.URI) :
             ownerDocument !== null && ownerDocument === navigation.browser.contentDocument &&
             navigation.previousURI === navigation.browser.currentURI.spec &&
             canPruneQuery(channel, RESOURCE_DOCUMENT, navigation));
  try {
    if (frame) ownerFrame = uriTransformFrameOwner(channel, channel.URI);
    else ownerDocument = navigation.previousDocument.deref();
    if (!current() || channel.QueryInterface(Ci.nsIUploadChannel).uploadStream) return false;
    const attempts = channel.QueryInterface(Ci.nsIWritablePropertyBag2);
    if (attempts.hasKey(URI_TRANSFORM_ATTEMPT_PROPERTY)) return true;
    const uri = channel.URI, original = uri.asciiSpec, source = uri.QueryInterface(Ci.nsIURL);
    const path = source.filePath, prefix = uri.prePath + path;
    const tail = original.slice(prefix.length);
    const boundedPath = original.length <= MAX_FILTER_URL_BYTES && original.startsWith(prefix) &&
      (!tail || tail[0] === "?" || tail[0] === "#");
    const {ctypes} = state, url = ctypes.char.array()(spec);
    const decision = ctypes.int32_t(), line = ctypes.uint32_t();
    let selected = null;
    for (const group of snapshot) {
      if (group.frame !== frame) continue;
      const result = matchImportedWithContext(state, group.handle, request, url, context,
        [decision.address(), line.address()]);
      if (result !== 0) return true;
      if (decision.value !== BLOCK || !group.needle) continue;
      if (!boundedPath) return true;
      const at = path.indexOf(group.needle);
      // The pinned expression scans the full URL; only its first, wholly-path occurrence belongs to this slice.
      if (at < 0 || original.indexOf(group.needle) !== uri.prePath.length + at) continue;
      const changed = path.slice(0, at) + group.replacement + path.slice(at + group.needle.length);
      if (changed === path) continue;
      if (selected !== null && selected !== changed) return true;
      selected = changed;
    }
    if (selected === null) return false;
    const target = uri.clone().QueryInterface(Ci.nsIURL);
    target.filePath = selected;
    if (target.asciiSpec.length > MAX_FILTER_URL_BYTES || target.asciiSpec !== uri.prePath + selected + tail ||
        target.scheme !== uri.scheme || target.asciiHost !== uri.asciiHost || target.port !== uri.port ||
        target.userPass !== uri.userPass || target.prePath !== uri.prePath ||
        target.query !== source.query || target.ref !== uri.ref) return true;
    if (!current() || channel.URI.asciiSpec !== original) {
      return true;
    }
    // Use only native redirect; never replay a body, rewrite headers or fall back to loadURI.
    // Native channel properties survive replacement without retaining XPConnect wrappers as weak keys.
    attempts.setPropertyAsBool(URI_TRANSFORM_ATTEMPT_PROPERTY, true);
    if (!attempts.getPropertyAsBool(URI_TRANSFORM_ATTEMPT_PROPERTY)) return true;
    channel.redirectTo(target);
    return true;
  } catch (_) {
    // A failed or uncertain transform leaves this request intact and cannot stack a query rewrite after it.
    return true;
  }
}

function pruneQuery(state, channel, request, spec, context, navigation) {
  // Only supported GET subresources or owned direct strict navigations are rewritten; no body is replayed.
  if (!state.queryRules.length || !spec || !canPruneQuery(channel, request[request.length - 1], navigation)) {
    return false;
  }
  const original = channel.URI.asciiSpec;
  const queryAt = original.indexOf("?");
  const firstFragment = original.indexOf("#");
  if (queryAt < 0 || (firstFragment >= 0 && firstFragment < queryAt)) {
    return false;
  }
  const fragmentAt = original.indexOf("#", queryAt + 1);
  const end = fragmentAt < 0 ? original.length : fragmentAt;
  const query = original.slice(queryAt + 1, end);
  const parameters = [];
  for (let start = 0; start < query.length;) {
    let next = query.indexOf("&", start);
    if (next < 0) {
      next = query.length;
    }
    const pair = query.slice(start, next);
    const separator = pair.indexOf("=");
    parameters.push({ key: separator < 0 ? pair : pair.slice(0, separator),
                      value: separator < 0 ? "" : pair.slice(separator + 1) });
    if (parameters.length > MAX_QUERY_PARAMETERS) {
      return true;
    }
    start = next + 1;
  }
  const names = new Set(parameters.map(pair => pair.key));
  const removed = new Set();
  const removedEntries = new Set();
  const regexBudget = { regex: MAX_QUERY_REGEX_OPERATIONS };
  const { ctypes } = state;
  const url = ctypes.char.array()(spec);
  const decision = ctypes.int32_t();
  const line = ctypes.uint32_t();
  for (const group of state.queryRules) {
    const negated = group.key.startsWith("~");
    const literal = negated ? group.key.slice(1) : group.key;
    if (!group.match && literal && (negated ? names.size === 1 && names.has(literal) : !names.has(literal))) {
      continue;
    }
    const result = matchImportedWithContext(state, group.handle, request, url, context,
      [decision.address(), line.address()]);
    if (result !== 0) {
      return true;
    }
    if (decision.value === BLOCK) {
      if (group.match) {
        for (const [index, pair] of parameters.entries()) {
          let value = pair.value;
          try {
            value = decodeURIComponent(value);
          } catch (error) {
            // Preserve an invalid escape sequence as received.
          }
          const text = pair.key + "=" + value;
          if (/[^\x00-\x7F]/.test(text)) {
            continue;
          }
          const matched = group.match(text, regexBudget);
          if (matched === null) {
            return true;
          }
          if (matched !== negated) {
            removedEntries.add(index);
          }
        }
        continue;
      }
      if (literal && !negated) {
        removed.add(literal);
        continue;
      }
      for (const name of names) {
        if (name !== literal || !negated) {
          removed.add(name);
        }
      }
    }
  }
  if (!removed.size && !removedEntries.size) {
    return false;
  }
  // Rebuild only after actual removal. uBO omits '=' for empty retained values.
  const retained = parameters.filter((pair, index) => !removed.has(pair.key) && !removedEntries.has(index))
    .map(pair => pair.value ? pair.key + "=" + pair.value : pair.key);
  const transformed = original.slice(0, queryAt) + (retained.length ? "?" + retained.join("&") : "") +
    original.slice(end);
  const target = Services.io.newURI(transformed, null, null);
  if (target.prePath === channel.URI.prePath && target.scheme === channel.URI.scheme) {
    channel.redirectTo(target);
  }
  return true;
}

function parseURLSkipDestination(parameters, {parameter, base64}) {
  let value = parameters.get(parameter);
  if (!value || value.length > MAX_FILTER_URL_BYTES) return null;
  try {
    value = value.replace(/ /g, "%20");
    if (base64) value = atob(value);
    const authority = /^https?:\/\/([^/?#]+)/i.exec(value);
    if (!authority || authority[1].includes("@") || /[\x00-\x20\x7F\\]/.test(value)) return null;
    const target = Services.io.newURI(new URL(value).href, null, null);
    if ((target.scheme !== "http" && target.scheme !== "https") || target.userPass || !target.asciiHost ||
        target.asciiSpec.length > MAX_FILTER_URL_BYTES) return null;
    return target;
  } catch (_) {
    return null;
  }
}

function skipNavigationURL(state, channel, request, spec, context, navigation) {
  const snapshot = state.urlSkips, digest = state.trustedImportDigest;
  if (!snapshot.length || !digest || !spec || request[request.length - 1] !== RESOURCE_DOCUMENT ||
      !canPruneQuery(channel, RESOURCE_DOCUMENT, navigation)) return;
  try {
    const owner = navigation.previousDocument.deref();
    const current = () => engine === state && snapshot === state.urlSkips && digest === state.trustedImportDigest &&
      digest === scriptletTools.configuredTrustDigest() && owner && owner === navigation.browser.contentDocument &&
      navigation.previousURI === navigation.browser.currentURI.spec;
    if (!current() || channel.QueryInterface(Ci.nsIUploadChannel).uploadStream) return;
    const attempts = channel.QueryInterface(Ci.nsIWritablePropertyBag2);
    if (attempts.hasKey(URL_SKIP_ATTEMPT_PROPERTY) || attempts.hasKey(URI_TRANSFORM_ATTEMPT_PROPERTY)) return;
    const original = channel.URI.asciiSpec;
    if (!spec.includes("?") || original.length > MAX_FILTER_URL_BYTES) return;
    if (typeof URL !== "function" || typeof atob !== "function") Cu.importGlobalProperties(["URL", "atob"]);
    const parameters = new URL(original).searchParams;
    const {ctypes} = state, url = ctypes.char.array()(spec);
    const decision = ctypes.int32_t(), line = ctypes.uint32_t();
    let destination = null;
    for (const group of snapshot) {
      const result = matchImportedWithContext(state, group.handle, request, url, context,
        [decision.address(), line.address()]);
      if (result !== 0) return;
      if (decision.value !== BLOCK || !group.parameter) continue;
      const target = parseURLSkipDestination(parameters, group);
      if (!target || target.asciiSpec.split("#", 1)[0] === spec) continue;
      if (destination && target.asciiSpec !== destination.asciiSpec) return;
      destination = target;
    }
    if (!destination || !current() || !canPruneQuery(channel, RESOURCE_DOCUMENT, navigation) ||
        channel.URI.asciiSpec !== original) return;
    // Keep credentials and referrer handling on the original native redirect path.
    attempts.setPropertyAsBool(URL_SKIP_ATTEMPT_PROPERTY, true);
    if (attempts.getPropertyAsBool(URL_SKIP_ATTEMPT_PROPERTY)) channel.redirectTo(destination);
  } catch (_) {
    // Leave the original navigation intact if any native guard or redirect operation fails.
  }
}

function filterURL(uri) {
  try {
    const spec = uri.asciiSpec;
    const fragment = spec.indexOf("#");
    const length = fragment < 0 ? spec.length : fragment;
    return length > 0 && length <= MAX_FILTER_URL_BYTES ? spec.slice(0, length) : null;
  } catch (error) {
    return null;
  }
}

function appendCspPolicies(channel, policies, type, path) {
  if (!policies.length) {
    return;
  }
  const header = "Content-Security-Policy";
  let existing = "";
  try {
    existing = channel.getResponseHeader(header);
  } catch (error) {
    // A response without a Content-Security-Policy header is valid.
  }
  // Cached and network notifications can visit the same response.
  const applied = new Set(existing.split(",").map(value => value.trim()));
  const additions = policies.filter(policy => !applied.has(policy));
  if (additions.length) {
    channel.setResponseHeader(header, additions.join(", "), true);
    if (diagnostics && path.startsWith("/csp-product/")) {
      writeTestLog("csp-append type=" + type + " policies=" + additions.length);
    }
  }
}

const MAX_RESPONSE_HEADER_VALUE = 8192;

function filterResponseHeaders(state, channel, uri, info, resource = RESOURCE_XMLHTTPREQUEST) {
  if (!state.imported || !state.headerRules.length || channel.status !== Cr.NS_OK) {
    return;
  }
  const requestHeaders = resource === RESOURCE_SCRIPT;
  const groups = state.headerRules.filter(group => Boolean(group.request) === requestHeaders);
  if (!groups.length) return;
  const host = uri.asciiHost;
  const path = requestPath(uri);
  const spec = filterURL(uri);
  if (!spec || !host || host.length > MAX_HOST_BYTES || path.length > MAX_PATH_BYTES) {
    return;
  }
  if (state.dynamic && dynamicMatch(state, channel, host, resource, spec) === "allow") {
    return;
  }
  const { ctypes } = state;
  const scheme = ctypes.char.array()(uri.scheme);
  const destination = ctypes.char.array()(host);
  const requestPathBytes = ctypes.char.array()(path);
  const request = [scheme, scheme.length - 1, destination, destination.length - 1,
                   requestPathBytes, requestPathBytes.length - 1, resource];
  const url = ctypes.char.array()(spec);
  const sourceHost = loadingHost(info);
  const context = nativeSourceContext(state, host, sourceHost);
  const decision = ctypes.int32_t();
  const line = ctypes.uint32_t();
  const outputs = [decision.address(), line.address()];
  const ordinary = matchImportedWithContext(state, state.imported, request, url, context, outputs,
    requestMethodContext(state, channel));
  if (ordinary !== 0 || decision.value === EXCEPTION) {
    return;
  }
  const values = new Map();
  let blocked = false;
  for (const group of groups) {
    const result = matchImportedWithContext(state, group.handle, request, url, context, outputs);
    if (result !== 0) {
      return;
    }
    if (decision.value !== BLOCK && decision.value !== EXCEPTION) {
      continue;
    }
    if (!values.has(group.name)) {
      let value = null;
      try {
        // The ordinary getter can combine repeated fields. Match the first raw value.
        channel.getOriginalResponseHeader(group.name, {
          visitHeader(name, originalValue) {
            if (value === null) {
              value = originalValue;
            }
          }
        });
      } catch (error) {
        if (error.result !== Cr.NS_ERROR_NOT_AVAILABLE) {
          return;
        }
      }
      if (requestHeaders && value === null) {
        try {
          // The pinned engine searches response fields before its request snapshot, even for requestheader.
          // Read only the admitted Cookie field, after the native request context has matched.
          value = channel.getRequestHeader("Cookie");
        } catch (error) {
          if (error.result !== Cr.NS_ERROR_NOT_AVAILABLE) return;
        }
      }
      if (value !== null && value.length > MAX_RESPONSE_HEADER_VALUE) {
        return;
      }
      values.set(group.name, value === null ? null : value.toLowerCase());
    }
    const value = values.get(group.name);
    if (value === null || (group.value && !value.includes(group.value))) {
      continue;
    }
    if (decision.value === EXCEPTION) {
      return;
    }
    blocked = true;
  }
  if (blocked) {
    blockRequest(state, channel);
  }
}

function blockLargeMediaResponse(state, channel) {
  if (!dynamicTools.blocksLargeMedia(state.dynamic, topDocumentHost(channel, true))) {
    return;
  }
  const threshold = dynamicTools.largeMediaThresholdKiB();
  if (threshold === 0) {
    blockRequest(state, channel);
    return;
  }
  const length = channel.contentLength;
  if (Number.isSafeInteger(length) && length >= threshold * 1024) {
    blockRequest(state, channel);
  }
}

function replaceHTMLIndex(state, index) {
  state.html = index;
  for (const response of activeHTMLResponses) response.invalidate();
  for (const response of activeJSONResponses) response.invalidate();
}

function installHTMLResponse(state, channel, host, topHost) {
  if (!host || host.length > MAX_HOST_BYTES || !topHost || !htmlFilters || !htmlResponse ||
      activeHTMLResponses.size >= MAX_ACTIVE_HTML_RESPONSES ||
      (state.dynamic && dynamicTools.disablesCosmetics(state.dynamic, topHost))) return;

  const index = state.html;
  const ids = htmlFilters.select(index, host);
  if (!ids.length) return;

  let response = null;
  let released = false;
  response = htmlResponse.install(channel, ids,
    () => engine === state && state.html === index &&
      (!state.dynamic || !dynamicTools.disablesCosmetics(state.dynamic, topHost)),
    () => {
      released = true;
      if (response) activeHTMLResponses.delete(response);
    });
  if (response && !released) activeHTMLResponses.add(response);
}

function installJSONResponse(state, channel, info, type) {
  if (!htmlResponse || !scriptletTools || !scriptletTools.hasJSONResponses() ||
      activeJSONResponses.size >= MAX_ACTIVE_JSON_RESPONSES || !htmlResponse.acceptJSON(channel)) return;
  try {
    const uri = channel.URI;
    if (channel.originalURI.spec !== uri.spec) return;
    let owner = null;
    for (const callbacks of [channel.notificationCallbacks, channel.loadGroup && channel.loadGroup.notificationCallbacks]) {
      if (!callbacks) continue;
      let context;
      try { context = callbacks.getInterface(Ci.nsILoadContext); } catch (_) { continue; }
      const associated = context.associatedWindow;
      const top = context.topWindow;
      if (!associated || !top || associated !== top || (owner && owner !== top)) return;
      owner = top;
    }
    if (!owner || owner.closed) return;
    const document = owner.document;
    if (!document || info.loadingDocument !== document) return;
    const principal = document.nodePrincipal;
    if (!principal || !info.loadingPrincipal || !info.loadingPrincipal.equals(principal) ||
        !principal.URI || principal.URI.prePath !== uri.prePath) return;
    const host = pageHost(principal.URI);
    if (!host || (state.dynamic && dynamicTools.disablesCosmetics(state.dynamic, host))) return;
    const fetchType = Ci.nsIContentPolicy.TYPE_FETCH;
    const xhrType = Ci.nsIContentPolicy.TYPE_XMLHTTPREQUEST;
    if (typeof fetchType !== "number" || typeof xhrType !== "number" || fetchType === xhrType) return;
    let internal;
    try { internal = info.internalContentPolicyType; } catch (_) { }
    if (typeof internal === "number" && internal !== type) return;
    const kind = type === fetchType ? "fetch" : type === xhrType ? "xhr" : null;
    if (!kind) return;
    const plan = scriptletTools.selectJSONResponse(host, kind, uri.spec);
    if (!plan) return;
    let response = null, released = false;
    response = htmlResponse.installJSON(channel, plan, () => {
      try {
        return engine === state && !owner.closed && owner.document === document &&
          document.nodePrincipal.equals(principal) && (!state.dynamic || !dynamicTools.disablesCosmetics(state.dynamic, host));
      } catch (_) { return false; }
    }, () => {
      released = true;
      if (response) activeJSONResponses.delete(response);
    });
    if (response && !released) activeJSONResponses.add(response);
  } catch (_) {
    // Unknown or changed ownership leaves the native response intact.
  }
}

const responseObserver = {
  observe(subject, topic) {
    const state = engine;
    const dynamic = state && state.dynamic && (state.dynamic.hosts.size || state.dynamic.urls.size);
    const scriptingSwitch = state && state.dynamic && state.dynamic.scriptingSwitches.size;
    const headerRules = state && state.imported && state.headerRules.length;
    const htmlRules = state && state.html && topic === "http-on-examine-response";
    const inlinePolicies = state && state.imported && state.inlinePolicyTypes;
    const remoteFontSwitch = state && state.dynamic && state.dynamic.remoteFontSwitches.size;
    const largeMediaSwitch = state && state.dynamic && state.dynamic.largeMediaSwitches.size;
    const jsonRules = state && topic === "http-on-examine-response" && scriptletTools && scriptletTools.hasJSONResponses();
    if (!state || ((!state.imported || !state.csp.length) && !inlinePolicies && !dynamic &&
                   !scriptingSwitch && !remoteFontSwitch && !headerRules && !largeMediaSwitch && !htmlRules && !jsonRules)) {
      return;
    }
    try {
      const channel = subject.QueryInterface(Ci.nsIHttpChannel);
      const uri = channel.URI;
      if (uri.scheme !== "http" && uri.scheme !== "https") {
        return;
      }
      const info = channel.loadInfo;
      const type = info && info.externalContentPolicyType;
      if (largeMediaSwitch && topic === "http-on-examine-response" &&
          (type === Ci.nsIContentPolicy.TYPE_IMAGE || type === Ci.nsIContentPolicy.TYPE_MEDIA)) {
        blockLargeMediaResponse(state, channel);
        return;
      }
      if (type === Ci.nsIContentPolicy.TYPE_XMLHTTPREQUEST || type === Ci.nsIContentPolicy.TYPE_FETCH) {
        const eligibleJSON = jsonRules && htmlResponse && htmlResponse.acceptJSON(channel);
        filterResponseHeaders(state, channel, uri, info);
        if (eligibleJSON && channel.status === Cr.NS_OK) installJSONResponse(state, channel, info, type);
        return;
      }
      if (type === Ci.nsIContentPolicy.TYPE_SCRIPT) {
        if (topic === "http-on-examine-response") filterResponseHeaders(state, channel, uri, info, RESOURCE_SCRIPT);
        return;
      }
      if (type !== Ci.nsIContentPolicy.TYPE_DOCUMENT && type !== Ci.nsIContentPolicy.TYPE_SUBDOCUMENT) {
        return;
      }
      const host = uri.asciiHost;
      const topHost = type === Ci.nsIContentPolicy.TYPE_DOCUMENT ? host : topDocumentHost(channel, true);
      if (htmlRules) installHTMLResponse(state, channel, host, topHost);
      const path = requestPath(uri);
      const spec = filterURL(uri);
      const dynamicDocument = dynamic && topHost && spec && host &&
        host.length <= MAX_HOST_BYTES && path.length <= MAX_PATH_BYTES;
      // Decide before adding any extension policy. The channel retains its original CSP fields.
      if (dynamicDocument && dynamicTools.bypassesExtensionCsp(state.dynamic, topHost, spec)) return;
      const scriptingDisabled = scriptingSwitch && dynamicTools.disablesScripting(state.dynamic, topHost);
      const fontsDisabled = remoteFontSwitch && dynamicTools.blocksRemoteFonts(state.dynamic, topHost);
      const policies = scriptingDisabled ? [NO_SCRIPTING_CSP] : [];
      if (fontsDisabled) {
        policies.push(NO_INLINE_FONT_CSP);
      }
      let inlineAction = null;
      if (!scriptingDisabled && dynamicDocument) {
        const party = requestParty(host, topHost);
        const thirdParty = party === PARTY_UNKNOWN ? null : party === PARTY_THIRD;
        // Dynamic rules use the top site; their virtual target is the protected document.
        inlineAction = dynamicTools.match(state.dynamic, topHost, host, "inline-script", thirdParty, spec);
        if (inlineAction === "block") {
          policies.push(NO_INLINE_SCRIPT_CSP);
        }
      }
      if (!state.imported || (!state.csp.length && !inlinePolicies) || !spec || !host ||
          host.length > MAX_HOST_BYTES || path.length > MAX_PATH_BYTES) {
        appendCspPolicies(channel, policies, type, path);
        return;
      }
      const sourceHost = type === Ci.nsIContentPolicy.TYPE_DOCUMENT ? host : loadingHost(info);
      const { ctypes } = state;
      const scheme = ctypes.char.array()(uri.scheme);
      const destination = ctypes.char.array()(host);
      const requestPathBytes = ctypes.char.array()(path);
      const url = ctypes.char.array()(spec);
      const context = nativeSourceContext(state, host, sourceHost);
      const resource = type === Ci.nsIContentPolicy.TYPE_DOCUMENT ? RESOURCE_DOCUMENT : RESOURCE_SUBDOCUMENT;
      const decision = ctypes.int32_t();
      const line = ctypes.uint32_t();
      const request = [scheme, scheme.length - 1, destination, destination.length - 1,
                       requestPathBytes, requestPathBytes.length - 1];
      const outputs = [decision.address(), line.address()];
      const matchInline = (kind, sourceContext) =>
        matchImportedWithContext(state, state.imported, [...request, kind], url, sourceContext, outputs) === 0 &&
        decision.value === BLOCK;

      // Inline scripts use the protected document. Inline fonts keep the normal frame initiator.
      if ((inlinePolicies & INLINE_SCRIPT_POLICY) && !scriptingDisabled &&
          inlineAction !== "block" && inlineAction !== "allow" &&
          matchInline(RESOURCE_INLINE_SCRIPT, nativeSourceContext(state, host, host))) {
        policies.push(NO_INLINE_SCRIPT_CSP);
      }
      if ((inlinePolicies & INLINE_FONT_POLICY) && !fontsDisabled &&
          matchInline(RESOURCE_INLINE_FONT, context)) {
        policies.push(NO_INLINE_FONT_CSP);
      }
      const builtinPolicyCount = policies.length;
      for (const group of state.csp) {
        const result = matchImportedWithContext(state, group.handle, [...request, resource], url, context, outputs);
        if (diagnostics && path.startsWith("/csp-product/")) {
          writeTestLog("csp-match type=" + type + " status=" + result + " decision=" + decision.value +
                       " line=" + line.value);
        }
        if (result !== 0) {
          // A modifier matcher error cannot undo independently applied built-in policies.
          policies.length = builtinPolicyCount;
          break;
        }
        if (decision.value === BLOCK && group.policy) {
          policies.push(group.policy);
        }
      }
      appendCspPolicies(channel, policies, type, path);
    } catch (error) {
      writeTestLog("CSP response error " + (error.name || "Error") + " " + (error.result || 0));
    }
  }
};

const observer = {
  observe(subject) {
    const state = engine;
    const imported = state && state.hasImportedNetworkRules ? state.imported : null;
    const policy = state && state.dynamic;
    const dynamic = policy && (policy.hosts.size || policy.urls.size);
    const popupSwitch = policy && policy.popupSwitches.size;
    const remoteFontSwitch = policy && policy.remoteFontSwitches.size;
    const scriptingSwitch = policy && policy.scriptingSwitches.size;
    const cspReportSwitch = policy && policy.cspReportSwitches.size;
    if (!state || (!state.handle && !imported && !dynamic && !popupSwitch &&
                   !remoteFontSwitch && !scriptingSwitch && !cspReportSwitch)) {
      return;
    }
    try {
      const channel = subject.QueryInterface(Ci.nsIHttpChannel);
      const uri = channel.URI;
      const scheme = uri.scheme;
      if (scheme !== "http" && scheme !== "https") {
        return;
      }

      const info = channel.loadInfo;
      if (!info) {
        return;
      }
      const type = info.externalContentPolicyType;
      if (type === Ci.nsIContentPolicy.TYPE_SCRIPT && scriptingSwitch &&
          dynamicTools.disablesScripting(policy, topDocumentHost(channel, true))) {
        blockRequest(state, channel);
        return;
      }
      if (type === Ci.nsIContentPolicy.TYPE_FONT && remoteFontSwitch &&
          dynamicTools.blocksRemoteFonts(policy, topDocumentHost(channel))) {
        blockRequest(state, channel);
        return;
      }
      if (type === Ci.nsIContentPolicy.TYPE_CSP_REPORT && cspReportSwitch &&
          dynamicTools.blocksCspReports(policy, uri.asciiHost)) {
        blockRequest(state, channel);
        return;
      }
      const contextual = imported || dynamic;
      const popup = (imported || popupSwitch || dynamic) && type === Ci.nsIContentPolicy.TYPE_DOCUMENT
        ? initialPopup(channel, info) : null;
      let resource;
      let navigation;
      let requestURL;
      let filterScheme = scheme;
      if (popup) {
        if (imported) {
          rememberPopunderCandidate(state, popup, channel);
        }
        const site = popupSwitch || dynamic ? topPageHost(popup.opener) : "";
        const switched = popupSwitch && dynamicTools.blocksPopups(policy, site);
        let popupAction;
        if (!switched && dynamic && site) {
          const host = uri.asciiHost;
          const party = requestParty(host, site);
          const thirdParty = party === PARTY_UNKNOWN ? null : party === PARTY_THIRD;
          requestURL = policy.urls.size ? filterURL(uri) : undefined;
          popupAction = dynamicTools.matchPopup(policy, site, host, thirdParty, requestURL);
        }
        if (switched || popupAction === "block") {
          if (blockRequest(state, channel)) {
            closeBlockedPopup(popup);
          }
          return;
        }
        if (popupAction === "allow" || !imported) {
          return;
        }
        resource = RESOURCE_POPUP;
      } else if (type === Ci.nsIContentPolicy.TYPE_DOCUMENT && imported) {
        requestURL = filterURL(uri);
        if (matchesPopunder(state, imported, channel, info, requestURL) && blockRequest(state, channel)) {
          return;
        }
        navigation = documentTools.begin(topWindows(channel), requestURL, uri.spec, channel.requestMethod);
        if (!navigation || (policy && dynamicTools.bypassesStrictBlocking(policy, uri.asciiHost))) {
          return;
        }
        resource = RESOURCE_DOCUMENT;
      } else if (type === Ci.nsIContentPolicy.TYPE_SCRIPT) {
        resource = RESOURCE_SCRIPT;
      } else if (type === Ci.nsIContentPolicy.TYPE_IMAGE) {
        resource = RESOURCE_IMAGE;
      } else if (type === Ci.nsIContentPolicy.TYPE_SUBDOCUMENT && contextual) {
        resource = RESOURCE_SUBDOCUMENT;
      } else if (type === Ci.nsIContentPolicy.TYPE_STYLESHEET && contextual) {
        resource = RESOURCE_STYLESHEET;
      } else if ((type === Ci.nsIContentPolicy.TYPE_XMLHTTPREQUEST ||
                  type === Ci.nsIContentPolicy.TYPE_FETCH) && contextual) {
        resource = RESOURCE_XMLHTTPREQUEST;
      } else if (type === Ci.nsIContentPolicy.TYPE_MEDIA && contextual) {
        resource = RESOURCE_MEDIA;
      } else if (type === Ci.nsIContentPolicy.TYPE_FONT && contextual) {
        resource = RESOURCE_FONT;
      } else if (contextual && (type === Ci.nsIContentPolicy.TYPE_OBJECT ||
                                type === Ci.nsIContentPolicy.TYPE_OBJECT_SUBREQUEST)) {
        resource = RESOURCE_OBJECT;
      } else if (contextual && (type === Ci.nsIContentPolicy.TYPE_PING ||
                                type === Ci.nsIContentPolicy.TYPE_BEACON)) {
        resource = RESOURCE_PING;
      } else if (contextual && type === Ci.nsIContentPolicy.TYPE_OTHER && loadingHost(info)) {
        resource = RESOURCE_OTHER;
      } else if (contextual && type === Ci.nsIContentPolicy.TYPE_WEBSOCKET) {
        // The channel exposes the HTTP upgrade URL. Filter the logical WebSocket URL.
        resource = RESOURCE_WEBSOCKET;
        filterScheme = scheme === "https" ? "wss" : "ws";
        const spec = filterURL(uri);
        requestURL = spec === null ? null : filterScheme + spec.slice(scheme.length);
      } else {
        return;
      }

      const host = uri.asciiHost;
      const path = requestPath(uri);
      if (host.length > MAX_HOST_BYTES || path.length > MAX_PATH_BYTES) {
        return;
      }
      const page = !popup && !navigation && resource !== RESOURCE_DOCUMENT ? activityPage(state, channel, info) : null;
      let dynamicBlocked = false;
      let dynamicAllowed = false;
      let dynamicRule = null;
      if (dynamic && !popup && !navigation) {
        if (requestURL === undefined && policy.urls.size) {
          requestURL = filterURL(uri);
        }
        const action = dynamicMatch(state, channel, host, resource, requestURL,
          page ? rule => { dynamicRule = rule; } : null);
        if (action === "block") {
          if (!state.redirects.length || (resource !== RESOURCE_SCRIPT && resource !== RESOURCE_MEDIA &&
                                          resource !== RESOURCE_IMAGE && resource !== RESOURCE_SUBDOCUMENT)) {
            if (blockRequest(state, channel)) {
              recordActivity(state, page, "Blocked", uri, resource, "Dynamic", 0, dynamicRule);
            }
            return;
          }
          dynamicBlocked = true;
        }
        if (action === "allow") {
          recordActivity(state, page, "Allowed", uri, resource, "Dynamic", 0, dynamicRule);
          const frameTransform = resource === RESOURCE_SUBDOCUMENT && state.uriTransforms.some(group => group.frame);
          if (!frameTransform && (!state.queryRules.length || !canPruneQuery(channel, resource))) {
            return;
          }
          dynamicAllowed = true;
        }
      }
      const manualResource = resource === RESOURCE_SCRIPT || resource === RESOURCE_IMAGE;
      if ((!state.handle || !manualResource) && !imported) {
        if (dynamicBlocked) {
          if (blockRequest(state, channel)) {
            recordActivity(state, page, "Blocked", uri, resource, "Dynamic", 0, dynamicRule);
          }
        }
        return;
      }
      const ctypes = state.ctypes;
      const schemeBytes = ctypes.char.array()(filterScheme);
      const hostBytes = ctypes.char.array()(host);
      const pathBytes = ctypes.char.array()(path);
      const decision = ctypes.int32_t();
      const line = ctypes.uint32_t();
      const request = [schemeBytes, schemeBytes.length - 1, hostBytes, hostBytes.length - 1,
                       pathBytes, pathBytes.length - 1, resource];
      const outputs = [decision.address(), line.address()];

      let result = !dynamicAllowed && state.handle && manualResource
        ? state.match(state.handle, ...request, ...outputs)
        : 0;
      if (dynamicAllowed) {
        decision.value = EXCEPTION;
      }
      const manualAllowed = decision.value === EXCEPTION;
      let ruleSource = "Manual";
      if (result === 0 && decision.value !== EXCEPTION && imported) {
        const manualDecision = decision.value;
        const manualLine = line.value;
        const spec = requestURL === undefined ? filterURL(uri) : requestURL;
        const url = spec === null ? null : ctypes.char.array()(spec);
        const sourceHost = navigation ? host : (popup ? popup.sourceHost : loadingHost(info));
        const context = nativeSourceContext(state, host, sourceHost, navigation ? PARTY_FIRST : undefined);
        result = matchImportedWithContext(state, imported, request, url, context, outputs,
          requestMethodContext(state, channel));
        ruleSource = "Imported";
        if (result === 0 && manualDecision === BLOCK && decision.value !== EXCEPTION) {
          decision.value = manualDecision;
          line.value = manualLine;
          ruleSource = "Manual";
        }
      }
      const documentDiagnostics = navigation && diagnostics && DIAGNOSTIC_HOSTS.has(host) &&
        (path === "/document34-target" || path.startsWith("/document34-target?"));
      let redirected = false;
      if (result === 0 && (dynamicBlocked || (!manualAllowed && !dynamicAllowed))) {
        const spec = requestURL === undefined ? filterURL(uri) : requestURL;
        const sourceHost = loadingHost(info);
        const replacement = replacementMatch(state, request, spec, nativeSourceContext(state, host, sourceHost));
        if (replacement) {
          if (decision.value === EXCEPTION && replacement.importantLegacyLine) {
            decision.value = BLOCK;
            line.value = replacement.importantLegacyLine;
            ruleSource = "Imported";
          }
          if (dynamicBlocked || decision.value !== EXCEPTION) {
            if (replacement.legacyLine && decision.value !== BLOCK) {
              decision.value = BLOCK;
              line.value = replacement.legacyLine;
              ruleSource = "Imported";
            }
            const blocked = dynamicBlocked || decision.value === BLOCK;
            const frameEligible = resource !== RESOURCE_SUBDOCUMENT ||
              (channel.requestMethod === "GET" && channel.originalURI && channel.originalURI.equals(uri));
            if (blocked && replacement.uri && frameEligible && channel.status === Cr.NS_OK) {
              try {
                channel.redirectTo(Services.io.newURI(replacement.uri, null, null));
                line.value = replacement.line;
                ++state.blockedRequests;
                redirected = true;
                recordActivity(state, page, "Local replacement", uri, resource, "Imported", replacement.line, null);
                if (diagnostics && DIAGNOSTIC_HOSTS.has(host) && replacement.uri === NOOP_TEXT_REPLACEMENT) {
                  writeTestLog("replacement redirect resource=image uri=" + NOOP_TEXT_REPLACEMENT);
                }
                if (diagnostics && DIAGNOSTIC_HOSTS.has(host) && replacement.uri === FRAME_REPLACEMENT) {
                  writeTestLog("replacement redirect resource=subdocument uri=" + FRAME_REPLACEMENT);
                }
              } catch (error) {
                // A failed replacement retains the blocking decision.
                writeTestLog("replacement redirect failed");
              }
            }
          }
        }
      }
      if (!redirected && (dynamicBlocked || (result === 0 && decision.value === BLOCK)) &&
          blockRequest(state, channel)) {
        recordActivity(state, page, "Blocked", uri, resource, dynamicBlocked ? "Dynamic" : ruleSource,
          line.value, dynamicBlocked ? dynamicRule : null);
        if (popup) {
          closeBlockedPopup(popup);
        } else if (navigation) {
          documentTools.show(navigation, line.value, documentDiagnostics ? writeTestLog : null);
        }
      }

      if (!redirected && !dynamicBlocked && result === 0 && decision.value !== BLOCK) {
        if (decision.value === EXCEPTION && !dynamicAllowed) {
          recordActivity(state, page, "Allowed", uri, resource, ruleSource, line.value, null);
        }
        const spec = requestURL === undefined ? filterURL(uri) : requestURL;
        const sourceHost = navigation ? host : loadingHost(info);
        const context = nativeSourceContext(state, host, sourceHost, navigation ? PARTY_FIRST : undefined);
        if (!transformNavigationURI(state, channel, request, spec, context, navigation) &&
            !pruneQuery(state, channel, request, spec, context, navigation)) {
          skipNavigationURL(state, channel, request, spec, context, navigation);
        }
      }

      if (diagnostics && DIAGNOSTIC_HOSTS.has(host) &&
          (resource <= RESOURCE_SUBDOCUMENT || popup || documentDiagnostics || path.startsWith("/resource-type/") ||
           path.startsWith("/font-resource/") || path.startsWith("/object-resource/") ||
           path.startsWith("/ping-resource/") || path.startsWith("/websocket-resource/") ||
           path.startsWith("/other-resource/"))) {
        writeTestLog("match type=" + type + " status=" + result +
                     " decision=" + decision.value + " line=" + line.value);
      }
    } catch (error) {
      writeTestLog("channel error " + error);
    }
  }
};

function startup(data) {
  if (statusRegistered) {
    return;
  }

  const registered = [];
  try {
    for (const topic of STATUS_TOPICS) {
      Services.obs.addObserver(statusProvider, topic, false);
      registered.push(topic);
    }
  } catch (error) {
    for (const topic of registered) {
      Services.obs.removeObserver(statusProvider, topic);
    }
    throw error;
  }
  statusRegistered = true;
  diagnostics = Services.prefs.getBoolPref("extensions.dromyuq.testDiagnostics", false);
  let state;
  const responseTopics = [];
  let requestRegistered = false;
  try {
    cosmeticTools = Cu.import(COSMETIC_MODULE, {}).CosmeticFilters;
    scriptletTools = Cu.import(SCRIPTLET_MODULE, {}).ScriptletFilters;
    listTools = Cu.import(IMPORT_MODULE, {}).FilterImport;
    activityTools = Cu.import(ACTIVITY_MODULE, {}).FilterActivity;
    dynamicTools = Cu.import(DYNAMIC_MODULE, {}).DynamicRules;
    documentTools = Cu.import(DOCUMENT_MODULE, {}).DocumentBlocking;
    popupPolicy = Cu.import(POPUP_POLICY_MODULE, {}).PopupPolicy;
    htmlFilters = Cu.import(HTML_FILTERS_MODULE, {}).HTMLFilters;
    htmlResponse = Cu.import(HTML_RESPONSE_MODULE, {}).HTMLResponse;
    state = openNative(data);
    documentTools.start();
    popupPolicy.start(shouldRejectNonHttpPopup);
    scriptletTools.start();
    Services.obs.addObserver(observer, REQUEST, false);
    requestRegistered = true;
    for (const topic of RESPONSES) {
      Services.obs.addObserver(responseObserver, topic, false);
      responseTopics.push(topic);
    }
  } catch (error) {
    for (const topic of responseTopics) {
      Services.obs.removeObserver(responseObserver, topic);
    }
    if (requestRegistered) {
      Services.obs.removeObserver(observer, REQUEST);
    }
    if (documentTools) {
      documentTools.stop();
    }
    if (popupPolicy) {
      popupPolicy.stop();
    }
    if (scriptletTools) {
      scriptletTools.stop();
    }
    if (state) {
      closeNative(state);
    }
    const knownError = error instanceof StartupError;
    const message = knownError ? error.message : "Could not start the native engine.";
    publishStatus("Not loaded", message);
    reportInactive(message);
    return;
  }

  engine = state;
  loadStoredImport(state, "startup");
  replaceRules(true);
}

function closeNative(state) {
  const imported = state.imported;
  state.imported = null;
  try {
    if (scriptletTools) {
      scriptletTools.replace(null);
    }
    listTools.releaseCsp(state, state.csp);
    listTools.releaseCsp(state, state.redirects);
    listTools.releaseCsp(state, state.queryRules);
    listTools.releaseCsp(state, state.uriTransforms);
    listTools.releaseCsp(state, state.urlSkips);
    listTools.releaseCsp(state, state.headerRules);
    state.csp = [];
    state.redirects = [];
    state.queryRules = [];
    state.uriTransforms = [];
    state.urlSkips = [];
    state.headerRules = [];
    replaceHTMLIndex(state, null);
    try {
      if (imported && cosmeticTools) {
        replaceCosmetics(null);
      }
      if (state.handle) {
        state.release(state.handle);
      }
    } finally {
      if (imported) {
        state.release(imported);
      }
    }
  } finally {
    state.handle = null;
    state.addTextRegex = null;
    state.matchTextRegex = null;
    state.dynamic = null;
    state.dynamicEditor = null;
    state.create = null;
    state.importFilters = null;
    state.preparseFilters = null;
    state.matchWithSite = null;
    state.matchWithSiteAndMethod = null;
    state.matchWithSiteAndMethodAndSourceEntity = null;
    state.httpMethodBuffers.clear();
    state.matchPopupURL = null;
    state.getCosmeticExceptions = null;
    state.getInlinePolicyTypes = null;
    state.cosmeticExceptionTypes = 0;
    state.inlinePolicyTypes = 0;
    state.match = null;
    state.release = null;
    state.library.close();
    if (state.nativeDirectory) removeNativeFiles(state.nativeFile, state.nativeDirectory);
  }
}

function shutdown() {
  if (!statusRegistered) {
    return;
  }

  for (const topic of STATUS_TOPICS) {
    Services.obs.removeObserver(statusProvider, topic);
  }
  statusRegistered = false;

  // Clear the active reference before detaching the request observer and
  // releasing the native objects. Status listeners never see that handle.
  const state = engine;
  engine = null;
  try {
    if (state) {
      try {
        Services.obs.removeObserver(observer, REQUEST);
        for (const topic of RESPONSES) {
          Services.obs.removeObserver(responseObserver, topic);
        }
      } finally {
        closeNative(state);
      }
      writeTestLog("shutdown");
    }
  } finally {
    effectiveTLD = null;
    // In-flight listeners still need their stream module to finish delivery after disable.
    htmlResponse = null;
    htmlFilters = null;
    if (documentTools) {
      documentTools.stop();
      documentTools = null;
      Cu.unload(DOCUMENT_MODULE);
    }
    if (popupPolicy) {
      popupPolicy.stop();
      popupPolicy = null;
      Cu.unload(POPUP_POLICY_MODULE);
    }
    if (dynamicTools) {
      dynamicTools = null;
      Cu.unload(DYNAMIC_MODULE);
    }
    if (listTools) {
      listTools = null;
      Cu.unload(IMPORT_MODULE);
    }
    if (popupPolicy) {
      popupPolicy.stop();
    }
    if (scriptletTools) {
      try {
        scriptletTools.stop();
      } finally {
        scriptletTools = null;
        Cu.unload(SCRIPTLET_MODULE);
        Cu.unload(NODE_TEXT_SCRIPTLET_MODULE);
        Cu.unload(ATTRIBUTE_SCRIPTLET_MODULE);
        Cu.unload(XHR_SCRIPTLET_MODULE);
      }
    }
    try {
      if (cosmeticTools) {
        try {
          cosmeticTools.stop();
        } finally {
          cosmeticTools = null;
          Cu.unload(COSMETIC_MODULE);
          Cu.unload(PROCEDURAL_TEXT_MODULE);
          Cu.unload(PROCEDURAL_XPATH_MODULE);
        }
      }
    } finally {
      publishStatus("Not loaded", "DromYuq is disabled.");
    }
  }
}

function install() {}
function uninstall() {}
