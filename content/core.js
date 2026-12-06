// core.js — namespace, metadata parsing, DOM extraction, quality analysis, baseline.
(function () {
  "use strict";

  const YTCAL = (window.YTCAL = window.YTCAL || {});
  const TAG = "[ytcal]";

  const log = (...a) => console.log(TAG, ...a);
  const warn = (...a) => console.warn(TAG, ...a);

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  // No real video/like/comment count comes anywhere near this. Anything above it is a
  // parsing artefact (e.g. a long digit run fed to parseFloat), not data — reject it so it
  // cannot overflow the score (a bogus 1.2e144 views turned into a 3e143 views/hour row).
  const MAX_COUNT = 1e12;
  const saneCount = (n) => (Number.isFinite(n) && n >= 0 && n <= MAX_COUNT ? n : null);

  function thresholds() {
    return (window.YTCAL_FEATURES && window.YTCAL_FEATURES.thresholds) || {};
  }

  // ------------------------------------------------------------------ parsing

  function parseFraction(raw) {
    let t = String(raw).replace(/\s/g, "");
    if (t.includes(",") && t.includes(".")) {
      // The last separator is the decimal separator.
      if (t.lastIndexOf(",") > t.lastIndexOf(".")) t = t.replace(/\./g, "").replace(",", ".");
      else t = t.replace(/,/g, "");
    } else if (t.includes(",")) {
      t = t.replace(",", ".");
    }
    const n = parseFloat(t);
    return Number.isFinite(n) ? n : 0;
  }

  // Parses viewer counts from localized YouTube labels.
  // Handles Polish ("71 tys.", "2,42 tys.", "27 597", "84 tysiące") and English ("1.2M").
  function parseLocalizedNumber(text) {
    if (text == null) return null;
    const s = String(text).toLowerCase().replace(/\u00a0/g, " ").trim();
    if (!s) return null;
    const units = [
      [/([\d][\d\s.,]*)\s*(mld|miliard\w*|billion)\b/, 1e9],
      [/([\d][\d\s.,]*)\s*(mln|milion\w*|million|m)\b/, 1e6],
      [/([\d][\d\s.,]*)\s*(tys\w*|k)\b/, 1e3],
    ];
    for (const [re, mult] of units) {
      const m = s.match(re);
      if (m) return saneCount(Math.round(parseFraction(m[1]) * mult));
    }
    // Never silently under-count: if a scale word is present but unmatched, bail out.
    if (/(tys|mln|milion|mld|miliard)/.test(s)) return null;
    const m = s.match(/([\d][\d\s.,]*)/);
    if (!m) return null;
    return saneCount(Math.round(parseFraction(m[1])));
  }

  // Parses video age from localized YouTube labels (e.g. "7 godz. temu", "1 day ago").
  function parseAgeHours(text) {
    if (text == null) return null;
    const s = String(text).toLowerCase().replace(/\u00a0/g, " ").trim();
    if (!s) return null;
    if (/przed chwil|just now|moment|second|sekund|sek\./.test(s)) {
      const m = s.match(/(\d+)\s*sek/);
      return m ? +m[1] / 3600 : 0.001;
    }
    let m;
    if ((m = s.match(/(\d+)\s*(minut|min\b|minute)/))) return +m[1] / 60;
    if ((m = s.match(/(\d+)\s*(godz|godzin|hour|hr)/))) return +m[1];
    if ((m = s.match(/(\d+)\s*(dni|dzień|dzien|day)/))) return +m[1] * 24;
    if ((m = s.match(/(\d+)\s*(tyg|tygo|week)/))) return +m[1] * 24 * 7;
    if ((m = s.match(/(\d+)\s*(miesi|mies|month)/))) return +m[1] * 24 * 30;
    if ((m = s.match(/(\d+)\s*(rok|lat|year)/))) return +m[1] * 24 * 365;
    if (/\brok\s+temu\b/.test(s)) return 24 * 365;
    if (/\bmiesi[aą]c\s+temu\b/.test(s)) return 24 * 30;
    if (/\btydzie[nń]\s+temu\b/.test(s)) return 24 * 7;
    if (/\bdzie[nń]\s+temu\b|wczoraj|yesterday/.test(s)) return 24;
    if (/\bgodzin[eę]\s+temu\b/.test(s)) return 1;
    return null;
  }

  // Extracts a view count from free text such as "105 tys. wyświetleń" or "1,234,567 views".
  function extractViews(text) {
    if (!text) return null;
    const m = String(text).match(
      /([\d][\d\s.,]*(?:tys[^\s]*|mln|milion[^\s]*|mld|miliard[^\s]*|million|billion|m|k)?)\s*(?:wyświetl|widz|views?)/i
    );
    return m ? parseLocalizedNumber(m[1]) : null;
  }

  // Parses a video length from a thumbnail badge: aria "1 godzina i 24 sekundy",
  // or clock text "1:00:24" / "6:03". Returns seconds.
  function parseDurationSec(text) {
    if (!text) return null;
    const s = String(text).toLowerCase();
    let sec = 0;
    let found = false;
    let m;
    if ((m = s.match(/(\d+)\s*(?:godzin|godz|hour|hr)/))) {
      sec += +m[1] * 3600;
      found = true;
    }
    if ((m = s.match(/(\d+)\s*(?:minut|min\b|minute)/))) {
      sec += +m[1] * 60;
      found = true;
    }
    if ((m = s.match(/(\d+)\s*(?:sekund|sek\b|sec\b|second)/))) {
      sec += +m[1];
      found = true;
    }
    if (found) return sec;
    const c = String(text)
      .trim()
      .match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
    if (c) return (+(c[1] || 0)) * 3600 + (+c[2]) * 60 + (+c[3]);
    return null;
  }

  const MONTHS = {
    sty: 0, lut: 1, mar: 2, kwi: 3, maj: 4, cze: 5, lip: 6, sie: 7, wrz: 8, "paź": 9, paz: 9, lis: 10, gru: 11,
    jan: 0, feb: 1, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
  };

  // Parses an absolute date such as "3 paź 2026" / "3 Oct 2026" into a Date (UTC).
  function parseMonthDate(text) {
    if (!text) return null;
    const m = String(text).toLowerCase().match(/(\d{1,2})\s+([a-ząćęłńóśźż]{3,})\s+(\d{4})/);
    if (!m) return null;
    const mon = MONTHS[m[2].slice(0, 3)];
    if (mon == null) return null;
    return new Date(Date.UTC(+m[3], mon, +m[1]));
  }

  // ---------------------------------------------------------------------- DOM

  const ITEM_SELECTOR = [
    "ytd-rich-item-renderer:not([is-mini-game-card-shelf])",
    "ytd-video-renderer",
    "ytd-compact-video-renderer",
    "ytd-grid-video-renderer",
    "ytd-playlist-video-renderer",
    "ytd-radio-renderer",
    "ytd-compact-radio-renderer",
    "ytd-playlist-renderer",
    "ytd-compact-playlist-renderer",
    "yt-lockup-view-model",
  ].join(",");

  const PLAYLIST_TAG_RE = /^ytd-(?:compact-)?(?:playlist|radio)-renderer$/;
  const PLAYLIST_MARKER_SELECTOR = [
    "yt-collection-thumbnail-view-model",
    "yt-collections-stack",
    '[class*="ytLockupViewModelCollectionStack"]',
    "ytd-playlist-thumbnail",
    'a[href*="start_radio=1"]',
    'a[href*="list=RD"]',
    'a[href^="/playlist?"]',
  ].join(",");

  function findItems() {
    return Array.from(document.querySelectorAll(ITEM_SELECTOR));
  }

  function isOutermost(el) {
    return !el.parentElement || !el.parentElement.closest(ITEM_SELECTOR);
  }

  function isPlaylist(el) {
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toLowerCase();
    if (tag === "ytd-playlist-video-renderer" || tag === "ytd-playlist-panel-video-renderer") {
      return false;
    }
    if (PLAYLIST_TAG_RE.test(tag)) return true;
    return typeof el.querySelector === "function" && !!el.querySelector(PLAYLIST_MARKER_SELECTOR);
  }

  function getPlaylistId(el) {
    if (!el || typeof el.querySelector !== "function") return null;
    const base = typeof location !== "undefined" ? location.origin : "https://www.youtube.com";
    const a = el.querySelector('a[href*="list="]');
    if (a) {
      try {
        const u = new URL(a.getAttribute("href"), base);
        const list = u.searchParams.get("list");
        if (list) return list;
      } catch (_) {}
    }
    const host = el.querySelector('[class*="content-id-"]');
    if (host && typeof host.className === "string") {
      const m = host.className.match(/\bcontent-id-([\w-]+)/);
      if (m) return m[1];
    }
    return null;
  }

  function getVideoId(el) {
    const base = typeof location !== "undefined" ? location.origin : "https://www.youtube.com";
    const a = el.querySelector('a[href*="/watch?v="], a[href*="/shorts/"]');
    if (a) {
      try {
        const u = new URL(a.getAttribute("href"), base);
        const v = u.searchParams.get("v");
        if (v) return v;
        const m = u.pathname.match(/\/shorts\/([\w-]{6,})/);
        if (m) return m[1];
      } catch (_) {}
    }
    return el.getAttribute("video-id") || null;
  }

  function getTileId(el) {
    if (isPlaylist(el)) {
      const pid = getPlaylistId(el) || getVideoId(el);
      return pid ? `pl:${pid}` : null;
    }
    return getVideoId(el);
  }

  const WATCHED_BAR_SELECTOR = [
    'yt-thumbnail-overlay-progress-bar-view-model [class*="WatchedProgressBarSegment"]',
    "ytd-thumbnail-overlay-resume-playback-renderer #progress",
  ].join(",");

  function parseWidthPercent(bar) {
    if (!bar) return null;
    let raw = bar.style && bar.style.width ? bar.style.width : "";
    if (!raw && typeof bar.getAttribute === "function") {
      const m = (bar.getAttribute("style") || "").match(/\bwidth\s*:\s*([^;]+)/i);
      if (m) raw = m[1];
    }
    const pct = String(raw).trim().match(/^(\d+(?:\.\d+)?)%$/);
    if (pct) return clamp(parseFloat(pct[1]), 0, 100);
    if (
      typeof bar.getBoundingClientRect === "function" &&
      bar.parentElement &&
      typeof bar.parentElement.getBoundingClientRect === "function"
    ) {
      const pw = bar.parentElement.getBoundingClientRect().width;
      const w = bar.getBoundingClientRect().width;
      if (pw > 0 && w >= 0) return clamp((w / pw) * 100, 0, 100);
    }
    return null;
  }

  // Returns watched percentage (0..100) from the thumbnail red progress bar, or null.
  function getWatchedPercent(el) {
    if (!el || typeof el.querySelector !== "function") return null;
    const first = el.querySelector(WATCHED_BAR_SELECTOR);
    if (!first) return null;
    if (typeof el.querySelectorAll !== "function") return parseWidthPercent(first);
    const bars = el.querySelectorAll(WATCHED_BAR_SELECTOR);
    if (!bars || bars.length <= 1) return parseWidthPercent(first);
    let total = 0;
    let found = false;
    for (const bar of bars) {
      const pct = parseWidthPercent(bar);
      if (pct != null) {
        total += pct;
        found = true;
      }
    }
    return found ? clamp(total, 0, 100) : null;
  }

  const SHORTS_SHELF_SELECTOR = [
    "ytd-rich-shelf-renderer[is-shorts]",
    "ytd-reel-shelf-renderer",
    "ytm-shorts-lockup-view-model",
    "ytm-shorts-lockup-view-model-v2",
  ].join(",");

  function isShortsSection(el) {
    if (!el || typeof el.querySelector !== "function") return false;
    return !!el.querySelector(SHORTS_SHELF_SELECTOR);
  }

  function isShort(el) {
    return (
      !!el.querySelector('a[href*="/shorts/"]') ||
      el.tagName.toLowerCase() === "ytm-shorts-lockup-view-model" ||
      !!el.closest("ytm-shorts-lockup-view-model")
    );
  }

  // Video length from the thumbnail duration badge (new view-model and classic layouts).
  function extractDuration(el) {
    const bottom = el.querySelector(
      '[class*="ytThumbnailBottomOverlay"], ytd-thumbnail-overlay-time-status-renderer'
    );
    let badge = bottom ? bottom.querySelector("badge-shape, #text") : null;
    if (!badge) badge = el.querySelector("ytd-thumbnail-overlay-time-status-renderer #text");
    if (!badge) return null;
    const text = badge.getAttribute("aria-label") || badge.textContent || "";
    return parseDurationSec(text);
  }

  // A views label must contain a digit AND a view keyword (never a bare channel name).
  function isViewsLabel(text) {
    return !!text && /\d/.test(text) && /(wyświetl|widz|views?)/i.test(text);
  }

  // An age label is relative-time text ("1 dzień temu", "3 days ago").
  function isAgeLabel(text) {
    return !!text && /(temu|ago|yesterday|wczoraj|przed chwil)/i.test(text);
  }

  // Picks the view-count label from a metadata row (array of label strings, DOM order).
  // Prefers an explicit views keyword; else the numeric label immediately before the age.
  function rowViewsText(labels) {
    let views = null;
    let ageIdx = -1;
    for (let i = 0; i < labels.length; i++) {
      if (!views && isViewsLabel(labels[i])) views = labels[i];
      else if (ageIdx < 0 && isAgeLabel(labels[i])) ageIdx = i;
    }
    if (views) return views;
    if (ageIdx > 0) {
      for (let i = ageIdx - 1; i >= 0; i--) {
        if (/\d/.test(labels[i]) && !isAgeLabel(labels[i])) return labels[i];
      }
    }
    return null;
  }

  // Supports both the new view-model markup and the classic ytd-* renderers.
  function extractMetadata(el) {
    let viewsText = null;
    let ageText = null;

    const rows = el.querySelectorAll(
      '[class*="ytContentMetadataViewModelMetadataRow"], [class*="ContentMetadataViewModelMetadataRow"]'
    );
    for (const row of rows) {
      const labels = Array.from(row.querySelectorAll('[class*="MetadataText"]')).map(
        (t) => t.getAttribute("aria-label") || t.textContent || ""
      );
      const last = row.querySelector('[class*="LastPart"]');
      const lastLabel = last ? last.getAttribute("aria-label") || last.textContent || "" : null;
      if (!viewsText) viewsText = rowViewsText(labels);
      if (!ageText) {
        ageText =
          lastLabel && isAgeLabel(lastLabel) ? lastLabel : labels.find(isAgeLabel) || null;
      }
      if (viewsText && ageText) break;
    }

    if (viewsText == null) {
      const line = el.querySelector("#metadata-line");
      const parts = line
        ? Array.from(line.querySelectorAll("span.inline-metadata-item, span"))
            .map((i) => (i.textContent || "").trim())
            .filter(Boolean)
        : [];
      if (parts.length) {
        const vIdx = parts.findIndex((p) => /wyświetl|widz|view|obejrz/i.test(p));
        viewsText = vIdx >= 0 ? parts[vIdx] : parts[0];
        const maybeAge = parts[parts.length - 1];
        if (maybeAge !== viewsText) ageText = maybeAge;
      }
      if (viewsText == null) {
        const vl = el.querySelector("#view-count, .view-count");
        if (vl) viewsText = vl.textContent;
      }
    }

    const views = parseLocalizedNumber(viewsText);
    const ageHours = parseAgeHours(ageText);
    const durationSec = extractDuration(el);
    return { views, ageHours, durationSec, viewsText, ageText };
  }

  // One pass over the page shared by every feature. `items` holds the outermost,
  // non-short tiles exactly once; `getMeta` memoizes extractMetadata per element so
  // badge + filter never parse the same tile twice within a single pass.
  //
  // With `visibleOnly` (the default) only tiles near the viewport are included, so a
  // long feed is not scored item-by-item. Tiles entering view are reported through the
  // listener registered with setViewportListener (content.js triggers a rescan).
  const VIEWPORT_MARGIN = "400px 0px";
  let gate = null;
  let viewportListener = null;

  function viewportGate() {
    if (gate !== null) return gate;
    if (typeof IntersectionObserver !== "function") {
      gate = false;
      return gate;
    }
    const visible = new WeakSet();
    const observed = new WeakSet();
    const io = new IntersectionObserver(
      (entries) => {
        let changed = false;
        for (const e of entries) {
          if (e.isIntersecting) {
            if (!visible.has(e.target)) {
              visible.add(e.target);
              changed = true;
            }
          } else if (visible.delete(e.target)) {
            changed = true;
          }
        }
        if (changed && typeof viewportListener === "function") viewportListener();
      },
      { rootMargin: VIEWPORT_MARGIN }
    );
    gate = {
      ensure(el) {
        if (!observed.has(el)) {
          observed.add(el);
          io.observe(el);
        }
      },
      isVisible(el) {
        return visible.has(el);
      },
    };
    return gate;
  }

  function setViewportListener(fn) {
    viewportListener = fn;
  }

  function createScanContext({ visibleOnly = true } = {}) {
    const vp = visibleOnly ? viewportGate() : false;
    const items = [];
    for (const el of findItems()) {
      if (!isOutermost(el) || isShort(el)) continue;
      if (vp) {
        vp.ensure(el);
        if (!vp.isVisible(el)) continue;
      }
      items.push(el);
    }
    const metaCache = new Map();
    return {
      items,
      visibleOnly: !!vp,
      hidden: typeof document !== "undefined" && !!document.hidden,
      getMeta(el) {
        let m = metaCache.get(el);
        if (!m) {
          m = extractMetadata(el);
          metaCache.set(el, m);
        }
        return m;
      },
    };
  }

  // Nearest renderer exposing `.data` (Polymer) — the source of menu/feedback tokens.
  // Unwraps Firefox's Xray wrapper (`wrappedJSObject`) when running in an isolated content script.
  function unwrap(obj) {
    try {
      return obj && obj.wrappedJSObject ? obj.wrappedJSObject : obj;
    } catch (_) {
      return obj;
    }
  }

  function getRendererData(el) {
    for (const c of el.querySelectorAll("*")) {
      const u = unwrap(c);
      if (u && u.data && typeof u.data === "object") return u.data;
    }
    let node = el;
    while (node && node !== document.body && node.tagName !== "YTD-APP") {
      const u = unwrap(node);
      if (u && u.data && typeof u.data === "object") return u.data;
      node = node.parentElement;
    }
    return null;
  }

  function deepFind(obj, predicate) {
    const seen = new Set();
    const stack = [obj];
    while (stack.length) {
      const node = stack.pop();
      if (!node || typeof node !== "object" || seen.has(node)) continue;
      seen.add(node);
      if (predicate(node)) return node;
      for (const k in node) stack.push(node[k]);
    }
    return null;
  }

  // ----------------------------------------------------------------- algorithm

  // Wilson score interval lower bound — robust against small samples.
  // Reference: Evan Miller, "How Not To Sort By Average Rating"; reddit _sorts.pyx.
  function wilsonLowerBound(successes, n, z = 1.96) {
    if (!n || n <= 0) return 0;
    const p = clamp(successes / n, 0, 1);
    const z2 = z * z;
    const denom = 1 + z2 / n;
    const center = p + z2 / (2 * n);
    const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n);
    return Math.max(0, (center - margin) / denom);
  }

  // Bayesian-smoothed views-per-hour: (V + m) / (T + T0). The single velocity
  // definition used everywhere (scoring, labels, low-quality rule).
  function smoothedVph(views, ageHours, priorViews, priorHours) {
    const t = thresholds();
    const m = priorViews != null ? priorViews : t.priorViews != null ? t.priorViews : 30;
    const t0 = priorHours != null ? priorHours : t.priorHours != null ? t.priorHours : 3;
    return (views + m) / (Math.max(ageHours, 0) + t0);
  }

  // Pinned reference (deterministic). The running self-calibrating mean/std was removed: it made
  // scores relative to the feed, so a 1.1M-view video could be labelled "Low" in a feed full of
  // millions (and flipped at the n>=30 switch). A fixed reference keeps scores monotonic in magnitude.
  const REFERENCE = Object.freeze({
    views: Object.freeze({ mean: 3.3, std: 1.3 }), // log10(views+1) ~= 2k at z=0
    vph: Object.freeze({ mean: 1.6, std: 0.9 }), // log10(vph+1) ~= 40 views/hour at z=0
    er: Object.freeze({ mean: 0.025, std: 0.02 }), // Wilson LB of (L+1·C)/V; census median ~3.67%
  });

  function baselineOf(key) {
    return REFERENCE[key];
  }

  // Value at which each component becomes "above average" (z=0.25) or "high" (z=1),
  // so the UI can say what a video would need to rank higher.
  function targets() {
    const at = (mean, std, z) => Math.round(Math.pow(10, mean + z * std) - 1);
    return {
      viewsAbove: at(REFERENCE.views.mean, REFERENCE.views.std, 0.25),
      viewsHigh: at(REFERENCE.views.mean, REFERENCE.views.std, 1),
      vphAbove: at(REFERENCE.vph.mean, REFERENCE.vph.std, 0.25),
      vphHigh: at(REFERENCE.vph.mean, REFERENCE.vph.std, 1),
      erAbove: REFERENCE.er.mean + 0.25 * REFERENCE.er.std,
      erHigh: REFERENCE.er.mean + REFERENCE.er.std,
    };
  }

  // Low-quality rule. Feed/sidebar expose no like counts, so engagement is usually unknown.
  // Fresh videos are never judged by velocity; old videos are judged by total reach,
  // because views/hour naturally decays for evergreen content.
  function isLowQuality(input, t) {
    const views = input && input.views;
    const ageHours = input && input.ageHours;
    const durationSec = input && input.durationSec;
    const lb = input && input.lb;
    if (views == null) return false;
    t = t || thresholds();
    const minAge = t.lowQualityMinAgeHours != null ? t.lowQualityMinAgeHours : 6;
    const maxViews = t.lowQualityMaxViews != null ? t.lowQualityMaxViews : 100;
    const minVph = t.lowQualityMinVph != null ? t.lowQualityMinVph : 100;
    const oldHours = t.lowQualityOldHours != null ? t.lowQualityOldHours : 48;
    const maxViewsOld = t.lowQualityMaxViewsOld != null ? t.lowQualityMaxViewsOld : 1000;
    const maxEng = t.lowQualityMaxEngagement != null ? t.lowQualityMaxEngagement : 0.002;

    if (views >= 200 && lb != null && lb < maxEng) return true;

    const age = ageHours != null ? ageHours : 0;
    if (age < minAge) return false;

    if (age <= oldHours) {
      if (views < maxViews) return true;
      const vph = smoothedVph(views, age);
      const durationMin = durationSec != null && durationSec > 0 ? durationSec / 60 : null;
      const dw = t.durationWeight != null ? t.durationWeight : 0.25;
      const neutralMin = t.durationNeutralMin != null ? t.durationNeutralMin : 8;
      // Long-form videos gather views more slowly; apply the same length boost >= 1.
      const durBoost =
        durationMin != null && durationMin > neutralMin
          ? clamp(Math.pow(durationMin / neutralMin, dw), 1, 1.8)
          : 1;
      // Smooth the transition between 24h and oldHours (48h) so there is no 5x cliff at 48h.
      const fade = age > 24 && oldHours > 24 ? clamp((age - 24) / (oldHours - 24), 0, 1) : 0;
      const floorVph = smoothedVph(maxViewsOld, oldHours);
      const effectiveMinVph = minVph * (1 - 0.5 * fade) + floorVph * (0.5 * fade);
      return vph * durBoost < effectiveMinVph;
    }
    return views < maxViewsOld;
  }

  // Velocity only informs the score for recent uploads; for older videos views/hour is a lifetime
  // average. Its weight ramps out smoothly between 24h and 72h (no hard cliff). Missing engagement
  // is neutral (zE = 0). Reach + velocity always sum to 0.65.
  const WEIGHTS = { v: 0.3, p: 0.35, e: 0.35 };
  const VELOCITY_FADE_START = 24;
  const VELOCITY_FADE_END = 72;

  const VERDICT_KEY = {
    Low: "low",
    Weak: "weak",
    Suspicious: "suspicious",
    Average: "average",
    Good: "good",
    Strong: "strong",
    Excellent: "excellent",
    Top: "top",
  };

  function componentLabel(z) {
    if (z >= 1) return "high";
    if (z >= 0.25) return "above average";
    if (z <= -1) return "low";
    if (z <= -0.25) return "below average";
    return "typical";
  }

  function scoreFromZ(zV, zP, zE, w) {
    w = w || WEIGHTS;
    const raw = w.v * zV + w.p * zP + w.e * zE;
    return 100 / (1 + Math.exp(-raw));
  }

  // 7 steps on the fixed score scale (deterministic; a 1M-view video is never labelled "Weak").
  function bandForScore(score) {
    if (score < 20) return "Low";
    if (score < 35) return "Weak";
    if (score < 52) return "Average";
    if (score < 64) return "Good";
    if (score < 76) return "Strong";
    if (score < 86) return "Excellent";
    return "Top";
  }

  function verdictOf(score, input, z) {
    if (isLowQuality(input, thresholds())) return "Low";
    if (input.engagementKnown && z.e <= -1 && (z.v >= 1 || z.p >= 1)) return "Suspicious";
    return bandForScore(score);
  }

  // The single source of truth. Pure and deterministic (no baseline side effects).
  function analyze({ views, likes, comments, ageHours, durationSec }) {
    // Defensive: reject missing/absurd counts. A view count parsed from a long digit string
    // becomes a float (e.g. 1.2345678901234568e144) that overflows VPH and ER; treat it as
    // "no data" instead of rendering nonsense. See MAX_COUNT.
    if (!Number.isFinite(views) || views <= 0 || views > MAX_COUNT) return null;
    const t = thresholds();
    const commentWeight = t.commentWeight != null ? t.commentWeight : 1;

    const L = Number.isFinite(likes) && likes >= 0 ? likes : null;
    const C = Number.isFinite(comments) && comments >= 0 ? comments : null;
    // Engagement baseline (~2.5%) is calibrated on (likes + comments) / views where likes
    // make up ~90% of reactions. If likes are unknown (hidden by creator or not yet in DOM),
    // comments alone (~0.25% of views) must NOT be scored against the 2.5% baseline.
    const engagementKnown = L != null;

    const weighted = engagementKnown ? L + commentWeight * (C || 0) : 0;
    const lb = engagementKnown ? wilsonLowerBound(weighted, views) : null;
    const rawRate = engagementKnown ? weighted / views : null;

    const age = ageHours != null ? ageHours : 1;
    const vph = smoothedVph(views, age);

    // Length adjustment: longer videos naturally gather fewer views/hour, short clips more.
    const durationMin = durationSec != null && durationSec > 0 ? durationSec / 60 : null;
    const dw = t.durationWeight != null ? t.durationWeight : 0.25;
    const neutralMin = t.durationNeutralMin != null ? t.durationNeutralMin : 8;
    const durFactor =
      durationMin != null ? clamp(Math.pow(durationMin / neutralMin, dw), 0.6, 1.8) : 1;
    const vphAdj = vph * durFactor;

    const sv = REFERENCE.views;
    const sp = REFERENCE.vph;
    const se = REFERENCE.er;

    const zV = clamp((Math.log10(views + 1) - sv.mean) / sv.std, -4, 4);
    const zP = clamp((Math.log10(vphAdj + 1) - sp.mean) / sp.std, -4, 4);
    const zE = engagementKnown ? clamp((lb - se.mean) / se.std, -4, 4) : 0;

    // Velocity weight fades out between 24h and 72h (lifetime average beyond that).
    const f = clamp((age - VELOCITY_FADE_START) / (VELOCITY_FADE_END - VELOCITY_FADE_START), 0, 1);
    const W = { v: WEIGHTS.v + WEIGHTS.p * f, p: WEIGHTS.p * (1 - f), e: WEIGHTS.e };
    const recent = f < 1;

    const score = scoreFromZ(zV, zP, zE, W);
    const confidence = W.v + W.p + (engagementKnown ? W.e : 0);
    const z = { v: zV, p: zP, e: zE };
    const verdict = verdictOf(score, { views, ageHours, durationSec, lb, engagementKnown }, z);

    let reason = null;
    if (verdict === "Low") {
      reason = isLowQuality({ views, ageHours, durationSec, lb }, t)
        ? "below reach / velocity policy"
        : "low aggregate score";
    } else if (verdict === "Suspicious") {
      reason = "high reach with very low engagement";
    }

    const toSubscore = (zVal) => Math.round(100 / (1 + Math.exp(-0.9 * zVal)));
    const baseViews = Math.max(1, Math.pow(10, sv.mean) - 1);
    const baseVph = Math.max(1, Math.pow(10, sp.mean) - 1);

    return {
      metrics: {
        views,
        likes: L,
        comments: C,
        ageHours,
        durationSec,
        vph,
        vphAdj,
        durFactor,
        lb,
        rawRate,
        engagementKnown,
        recent,
        viewsRatio: views / baseViews,
        vphRatio: vphAdj / baseVph,
        erRatio: rawRate != null ? rawRate / se.mean : null,
      },
      subscores: {
        reach: toSubscore(zV),
        velocity: toSubscore(zP),
        engagement: engagementKnown ? toSubscore(zE) : null,
      },
      z,
      score,
      confidence,
      verdict,
      reason,
      band: VERDICT_KEY[verdict],
      // per-component qualitative labels share the exact z used by the aggregate
      labels: {
        reach: componentLabel(zV),
        velocity: recent ? componentLabel(zP) : "not weighted (old)",
        engagement: engagementKnown ? componentLabel(zE) : "unknown",
      },
    };
  }

  // ---------------------------------------------------------------- monetization

  // Monetization priors (see README "Monetization estimate"). CPM is the advertiser
  // rate in PLN per 1000 impressions; nicheFactor scales it per category; retention
  // estimates average view duration when only the length is known. Ad revenue tracks
  // watch time (pre-roll + one mid-roll per midRollGapMin minutes) far better than raw
  // views, so the model is anchored on estimated watch hours. All values are
  // overridable from window.YTCAL_FEATURES.revenue.
  const REVENUE_DEFAULTS = Object.freeze({
    currency: "PLN",
    country: "PL",
    creatorShare: 0.55, // creator's share of ad revenue
    adFill: 0.45, // share of views that generate at least one ad impression (40-60%)
    midRollGapMin: 8, // mid-roll slots only exist for videos >= 8 minutes
    bandLow: 0.78, // residual CPM/fill uncertainty (combined in quadrature with AVD)
    bandHigh: 1.28,
    rpmScale: 1.0, // multiply the prior RPM (calibration: set ~1.5 for a high-retention PL news channel)
    rpmOverride: null, // absolute RPM in PLN, pins the estimate (own-channel calibration)
    cpmPlnByCountry: Object.freeze({
      PL: 40,
      CZ: 26,
      DE: 60,
      GB: 70,
      US: 100,
      CA: 75,
      AU: 85,
      CH: 85,
      NO: 80,
      NL: 60,
      SE: 60,
      DK: 60,
      FI: 55,
      FR: 50,
      JP: 55,
      KR: 45,
      IT: 42,
      ES: 38,
      PT: 32,
      BR: 16,
      MX: 18,
      TR: 12,
      RU: 12,
      UA: 10,
      IN: 5,
      _default: 40,
    }),
    // CPM multiplier by YouTube category (1.0 = general content). Based on published
    // CPM-by-niche ranges: finance/business highest, tech/education above average,
    // music/pets/nonprofits lowest. Finance/Business are kept for manual overrides;
    // YouTube never emits them as a category string (finance videos land in Howto
    // & Style / Education / News & Politics).
    nicheFactor: Object.freeze({
      default: 1.0,
      Finance: 2.0,
      Business: 1.8,
      "Science & Technology": 1.4,
      Education: 1.2,
      "Howto & Style": 1.15,
      "News & Politics": 1.05,
      Sports: 1.0,
      Documentary: 0.9,
      "Autos & Vehicles": 0.9,
      "Travel & Events": 1.0,
      "People & Blogs": 0.85,
      "Film & Animation": 0.85,
      Comedy: 0.8,
      Entertainment: 0.8,
      Videoblogging: 0.75,
      Gaming: 0.7,
      Movies: 0.7,
      Trailers: 0.6,
      Shows: 0.6,
      Music: 0.5,
      "Pets & Animals": 0.5,
      "Nonprofits & Activism": 0.5,
      "Short Movies": 0.6,
      Shorts: 0.03,
    }),
    // Empirical retention curves (AIR Media-Tech / OverseerOS benchmarks). Both decay
    // with length and can be refined by observed engagement (likeRate = likes / views).
    retention: Object.freeze({
      low: Object.freeze({ base: 0.48, exponent: -0.22 }), // lower typical retention
      high: Object.freeze({ base: 0.74, exponent: -0.18 }), // engaged audience
      min: 0.05,
      max: 0.85,
      floorSec: 20,
    }),
    // Monthly AdSense seasonality multipliers (Jan..Dec; annual mean = 1.00).
    seasonalityByMonth: Object.freeze([0.82, 0.84, 0.92, 0.96, 0.98, 0.98, 0.94, 0.94, 1.0, 1.08, 1.24, 1.3]),
    // Retention multiplier by category (relative percentage viewed vs. the default).
    retentionByNiche: Object.freeze({
      default: 1.0,
      "News & Politics": 1.2,
      Education: 1.15,
      "Howto & Style": 1.15,
      "Science & Technology": 1.1,
      Sports: 1.05,
      Documentary: 1.05,
      Music: 1.0,
      "Nonprofits & Activism": 1.0,
      "Autos & Vehicles": 0.95,
      "Travel & Events": 0.95,
      "Pets & Animals": 0.95,
      Comedy: 0.9,
      "Film & Animation": 0.9,
      Movies: 0.9,
      "Short Movies": 0.9,
      Shorts: 0.9,
      Entertainment: 0.85,
      Gaming: 0.85,
      Videoblogging: 0.85,
      "People & Blogs": 0.85,
      Trailers: 0.8,
      Shows: 0.8,
    }),
  });

  // The player microformat returns canonical English category names (verified: "Music"
  // even under a Polish UI). These aliases map localized/exact-title names as a safety
  // net so a lookup never silently falls back to "default".
  const CATEGORY_ALIASES = Object.freeze({
    "film i animacja": "Film & Animation",
    motoryzacja: "Autos & Vehicles",
    muzyka: "Music",
    zwierzeta: "Pets & Animals",
    "zwierzęta": "Pets & Animals",
    sport: "Sports",
    "krótkie filmy": "Short Movies",
    "podróże i wydarzenia": "Travel & Events",
    gry: "Gaming",
    wideoblogi: "Videoblogging",
    "ludzie i blogi": "People & Blogs",
    komedia: "Comedy",
    rozrywka: "Entertainment",
    "wiadomości i polityka": "News & Politics",
    "instrukcje i styl": "Howto & Style",
    edukacja: "Education",
    "nauka i technologia": "Science & Technology",
    "organizacje non-profit i aktywizm": "Nonprofits & Activism",
  });

  function canonicalCategory(raw) {
    if (!raw) return null;
    const s = String(raw).trim();
    if (REVENUE_DEFAULTS.nicheFactor[s] != null) return s;
    return CATEGORY_ALIASES[s.toLowerCase()] || s;
  }

  // Maps a BCP-47 language code to its primary YouTube ad market (ISO-3166 country).
  const LANG_TO_COUNTRY = Object.freeze({
    pl: "PL",
    cs: "CZ",
    sk: "CZ",
    de: "DE",
    en: "US",
    fr: "FR",
    es: "ES",
    pt: "BR",
    it: "IT",
    nl: "NL",
    sv: "SE",
    no: "NO",
    nb: "NO",
    nn: "NO",
    da: "DK",
    fi: "FI",
    ja: "JP",
    ko: "KR",
    tr: "TR",
    uk: "UA",
    ru: "RU",
    hi: "IN",
    bn: "IN",
    ta: "IN",
    te: "IN",
    mr: "IN",
  });

  // Refines multi-region languages (EN -> US/GB/AU/CA/IN, ES -> ES/MX, PT -> BR/PT)
  // using currency, TLD, spelling and location cues in title + description.
  function refineRegionForLang(lang, text) {
    const s = String(text || "");
    const low = s.toLowerCase();
    if (lang === "en") {
      if (/\.co\.uk\b|£|\b(uk|britain|british|london|bbc|england|scotland|colour|favourite|programme|centre)\b/i.test(s)) {
        return "GB";
      }
      if (/\.com\.au\b|\b(australia|australian|sydney|melbourne)\b/i.test(s)) return "AU";
      if (/\.ca\b|\b(canada|canadian|toronto|vancouver|montreal)\b/i.test(s)) return "CA";
      if (/₹|\b(india|indian|rupees|lakh|crore|mumbai|delhi|bangalore|bengaluru)\b/i.test(s)) return "IN";
      return "US";
    }
    if (lang === "es") {
      if (/\.mx\b|\b(méxico|mexico|cdmx|pesos mexicanos)\b/i.test(low)) return "MX";
      return "ES";
    }
    if (lang === "pt") {
      if (/\.pt\b|\b(portugal|lisboa|porto)\b/i.test(low)) return "PT";
      return "BR";
    }
    return LANG_TO_COUNTRY[lang] || null;
  }

  function parseBcp47(tag) {
    if (!tag || typeof tag !== "string") return null;
    // Strip YouTube audioTrack suffixes like "en.4" or "pl-PL.2"
    const clean = tag.trim().split(".")[0].replace(/_/g, "-");
    const m = clean.match(/^([a-zA-Z]{2,3})(?:-([a-zA-Z]{2}))?(?:-|$)/);
    if (!m) return null;
    return {
      lang: m[1].toLowerCase(),
      region: m[2] ? m[2].toUpperCase() : null,
    };
  }

  // Extracts the original (non-auto-dubbed) audio track language tag from
  // playerResponse.streamingData.adaptiveFormats. Ignores YouTube Auto-Dubbing
  // tracks so a viewer-locale dub (e.g. en-US) never overrides the original language.
  function pickOriginalAudioLang(formats) {
    if (!Array.isArray(formats)) return null;
    let origLang = null;
    let defaultLang = null;
    let fallbackLang = null;
    for (const f of formats) {
      const at = f && f.audioTrack;
      if (!at || !at.id) continue;
      const name = String(at.displayName || "");
      const isDubbed = at.isAutoDubbed === true || /auto[- ]?dub|dubbing/i.test(name);
      if (isDubbed) continue;
      const id = String(at.id);
      if (!origLang && /orig|orygin/i.test(name)) {
        origLang = id;
        break;
      }
      if (!defaultLang && at.audioIsDefault) defaultLang = id;
      if (!fallbackLang) fallbackLang = id;
    }
    return origLang || defaultLang || fallbackLang;
  }

  function detectTextMarket(title, description) {
    const sample = `${title || ""} ${description || ""}`.slice(0, 4000);
    if (!sample.trim()) return null;

    // Non-Latin scripts
    if (/[\u0900-\u097F]/.test(sample)) return { country: "IN", lang: "hi", source: "text-script" };
    if (/[\u3040-\u30FF]/.test(sample)) return { country: "JP", lang: "ja", source: "text-script" };
    if (/[\uAC00-\uD7AF]/.test(sample)) return { country: "KR", lang: "ko", source: "text-script" };
    if (/[А-Яа-яЁёІіЇїЄєҐґ]/.test(sample)) {
      const isUa = /[ІіЇїЄєҐґ]|\b(як|що|це|для|або|від|про|та)\b/i.test(sample);
      return { country: isUa ? "UA" : "RU", lang: isUa ? "uk" : "ru", source: "text-script" };
    }

    // Strip URLs, domains, emails and @handles before Latin stopword scoring so
    // tokens like ".com" in social links never trigger Portuguese ("com") or other languages.
    const stripNoise = (s) =>
      String(s || "")
        .replace(/https?:\/\/\S+/gi, " ")
        .replace(/\bwww\.\S+/gi, " ")
        .replace(/\b[\w.-]+\.(?:com|org|net|io|gg|tv|me|co|pl|de|fr|es|br|uk|ru|store|app|link|ly)\b[^\s]*/gi, " ")
        .replace(/\S+@\S+/g, " ")
        .replace(/@[\w.-]+/g, " ");

    // Latin language scoring (title weighted 3x because descriptions sometimes contain links/loanwords)
    const cleanTitle = stripNoise(title);
    const cleanDesc = stripNoise(description);
    const textWeighted = `${cleanTitle} ${cleanTitle} ${cleanTitle} ${cleanDesc}`.toLowerCase();
    const countMatches = (re) => (textWeighted.match(re) || []).length;

    const scores = {
      pl:
        countMatches(/[ąćęłńóśźż]/g) * 2 +
        countMatches(/\b(się|nie|jest|jak|czy|dla|tylko|przez|oraz|jego|który|bardzo|więc|żeby|będzie|tym|tego|ale|już|co)\b/g) * 3,
      de:
        countMatches(/[äöüß]/g) * 2 +
        countMatches(/\b(und|der|die|das|nicht|mit|auf|für|von|ist|dem|den|sich|auch|ein|eine|wie|wir|ich)\b/g) * 3,
      cs:
        countMatches(/[ěščřžůťďň]/g) * 2 +
        countMatches(/\b(pro|jsem|jsou|který|nebo|jako|když|při|aby|ale|také)\b/g) * 3,
      es:
        countMatches(/[ñ¿¡]/g) * 3 +
        countMatches(/\b(los|las|una|para|con|por|como|más|pero|sus|del|esta|todo|qué|cómo)\b/g) * 3,
      fr:
        countMatches(/[œæç]/g) * 2 +
        countMatches(/\b(les|des|une|dans|pour|que|pas|sur|avec|plus|sont|cette|mais|aux|vous|nous)\b/g) * 3,
      pt:
        countMatches(/[ãõ]/g) * 3 +
        countMatches(/\b(não|uma|com|para|dos|das|mais|como|mas|foi|pelo|você|isso)\b/g) * 3,
      it:
        countMatches(/\b(che|non|per|una|con|del|della|sono|anche|più|questo|dalla|degli|nella)\b/g) * 3,
      en:
        countMatches(/\b(the|and|for|that|with|this|from|your|have|are|was|what|how|why|about|into|more|will|can|not|you|out|all|new|here|our|my|his|her|they|them|their|other|just|when|where|who|been)\b/g) * 3,
    };

    let bestLang = null;
    let bestScore = 0;
    for (const [k, sc] of Object.entries(scores)) {
      if (sc > bestScore) {
        bestScore = sc;
        bestLang = k;
      }
    }
    if (bestLang && bestScore >= 6) {
      return {
        country: refineRegionForLang(bestLang, sample),
        lang: bestLang,
        source: "text-heuristic",
      };
    }
    return null;
  }

  // Detects the language and ad market (country) of a video from:
  //   1. Explicit metadata tags (defaultAudioLanguage / defaultLanguage)
  //   2. Original (non-auto-dubbed) audio track tag in streamingData.adaptiveFormats
  //   3. Auto-generated (ASR) caption language — disambiguated by title/description
  //      when auto-dubbing produces multiple ASR tracks
  //   4. Script + diacritics + stopword analysis of title & description
  //   5. Manual caption track fallback (after text analysis so translated subs don't win)
  //   6. Fallback to the viewer's market
  function detectVideoMarket({
    defaultLanguage,
    audioLang,
    asrLang,
    asrLangs,
    captionLang,
    title,
    description,
    fallbackCountry,
  } = {}) {
    const sample = `${title || ""} ${description || ""}`.slice(0, 4000);
    const resolveTag = (raw, source) => {
      const parsed = parseBcp47(raw);
      if (!parsed || !LANG_TO_COUNTRY[parsed.lang]) return null;
      const country =
        parsed.region && REVENUE_DEFAULTS.cpmPlnByCountry[parsed.region] != null
          ? parsed.region
          : refineRegionForLang(parsed.lang, sample);
      return country ? { country, lang: parsed.lang, source } : null;
    };

    for (const [raw, source] of [
      [defaultLanguage, "video-meta"],
      [audioLang, "audio-track"],
    ]) {
      const hit = resolveTag(raw, source);
      if (hit) return hit;
    }

    const rawAsrList =
      Array.isArray(asrLangs) && asrLangs.length ? asrLangs : asrLang ? [asrLang] : [];
    const asrByLang = new Map();
    for (const raw of rawAsrList) {
      const hit = resolveTag(raw, "captions-asr");
      if (hit && !asrByLang.has(hit.lang)) asrByLang.set(hit.lang, hit);
    }
    if (asrByLang.size === 1) {
      return asrByLang.values().next().value;
    }

    const textHit = detectTextMarket(title, description);
    if (asrByLang.size > 1) {
      if (textHit && asrByLang.has(textHit.lang)) return asrByLang.get(textHit.lang);
      if (textHit) return textHit;
      return asrByLang.values().next().value;
    }
    if (textHit) return textHit;

    const captionHit = resolveTag(captionLang, "captions");
    if (captionHit) return captionHit;

    const fb = String(fallbackCountry || REVENUE_DEFAULTS.country || "PL").toUpperCase();
    return { country: fb, lang: null, source: "viewer-fallback" };
  }

  function revenueConfig() {
    const r = (window.YTCAL_FEATURES && window.YTCAL_FEATURES.revenue) || {};
    const rr = r.retention || {};
    return {
      ...REVENUE_DEFAULTS,
      ...r,
      cpmPlnByCountry: { ...REVENUE_DEFAULTS.cpmPlnByCountry, ...(r.cpmPlnByCountry || {}) },
      nicheFactor: { ...REVENUE_DEFAULTS.nicheFactor, ...(r.nicheFactor || {}) },
      retention: {
        ...REVENUE_DEFAULTS.retention,
        ...rr,
        low: { ...REVENUE_DEFAULTS.retention.low, ...(rr.low || {}) },
        high: { ...REVENUE_DEFAULTS.retention.high, ...(rr.high || {}) },
      },
      retentionByNiche: { ...REVENUE_DEFAULTS.retentionByNiche, ...(r.retentionByNiche || {}) },
    };
  }

  // Estimates a video's revenue from public data using empirical retention curves,
  // optional engagement (likeRate) refinement, optional monthly Q1-Q4 seasonality,
  // and quadrature (RSS) uncertainty combination so retention & CPM ranges never
  // compound worst-case x worst-case.
  function estimateRevenue({ views, durationSec, avgViewDurationSec, category, country, likeRate, month } = {}) {
    if (!Number.isFinite(views) || views <= 0 || views > MAX_COUNT) return null;
    const c = revenueConfig();
    const cat = canonicalCategory(category);

    const ctry = String(country || c.country || "").toUpperCase();
    const cpm = c.cpmPlnByCountry[ctry] != null ? c.cpmPlnByCountry[ctry] : c.cpmPlnByCountry._default;
    const nf = c.nicheFactor[cat] != null ? c.nicheFactor[cat] : c.nicheFactor.default;
    const nb = c.retentionByNiche[cat] != null ? c.retentionByNiche[cat] : c.retentionByNiche.default;
    const floorSec = c.retention.floorSec != null ? c.retention.floorSec : 20;
    const hasDuration = Number.isFinite(durationSec) && durationSec > 0;
    const erFactor =
      Number.isFinite(likeRate) && likeRate > 0 ? clamp(Math.pow(likeRate / 0.025, 0.18), 0.85, 1.25) : 1;
    const seasonMult =
      Number.isInteger(month) && month >= 0 && month <= 11 && Array.isArray(c.seasonalityByMonth) && c.seasonalityByMonth[month] != null
        ? c.seasonalityByMonth[month]
        : 1;

    const retentionAt = (scenario) => {
      const dMin = durationSec / 60;
      const r = clamp(scenario.base * Math.pow(dMin, scenario.exponent) * nb * erFactor, c.retention.min, c.retention.max);
      return r * durationSec;
    };
    const clampAvd = (s) => (hasDuration ? clamp(s, floorSec, durationSec) : Math.max(s, floorSec));

    // A measured AVD (from Studio) collapses the range to the residual CPM band only.
    let avdLowSec;
    let avdHighSec;
    let avdSource;
    if (Number.isFinite(avgViewDurationSec) && avgViewDurationSec > 0) {
      avdLowSec = avdHighSec = clampAvd(avgViewDurationSec);
      avdSource = "measured";
    } else if (hasDuration) {
      avdLowSec = clampAvd(retentionAt(c.retention.low));
      avdHighSec = clampAvd(retentionAt(c.retention.high));
      avdSource = "estimated";
    } else {
      avdLowSec = avdHighSec = 180; // 3 min fallback when even the length is unknown
      avdSource = "fallback";
    }

    const rpmFor = (avdSec) => {
      const avdMin = avdSec / 60;
      const eligible = hasDuration && durationSec >= c.midRollGapMin * 60;
      const midStart = c.midRollGapMin / 2;
      const mid =
        eligible && avdMin > midStart
          ? clamp(Math.log2(1 + (avdMin - midStart) / c.midRollGapMin), 0, 6)
          : 0;
      const adsPerView = 1 + mid;
      let rpm = adsPerView * c.adFill * cpm * nf * c.creatorShare * seasonMult;
      let source = "prior";
      if (Number.isFinite(c.rpmOverride) && c.rpmOverride > 0) {
        rpm = c.rpmOverride;
        source = "override";
      } else if (Number.isFinite(c.rpmScale) && c.rpmScale > 0 && c.rpmScale !== 1) {
        rpm *= c.rpmScale;
        source = "scaled";
      }
      return { rpm, adsPerView, source };
    };

    const lo = rpmFor(avdLowSec);
    const hi = rpmFor(avdHighSec);
    const rpm = Math.sqrt(lo.rpm * hi.rpm);
    // Combine retention uncertainty and residual CPM/fill uncertainty in quadrature (RSS)
    // in log space instead of multiplying worst-case x worst-case.
    const sigRet = lo.rpm > 0 && hi.rpm > lo.rpm ? Math.log(hi.rpm / lo.rpm) / 2 : 0;
    const sigCpmLow = c.bandLow > 0 && c.bandLow < 1 ? Math.log(1 / c.bandLow) : 0;
    const sigCpmHigh = c.bandHigh > 1 ? Math.log(c.bandHigh) : 0;
    const rpmLow = rpm * Math.exp(-Math.hypot(sigRet, sigCpmLow));
    const rpmHigh = rpm * Math.exp(Math.hypot(sigRet, sigCpmHigh));
    const low = (views / 1000) * rpmLow;
    const high = (views / 1000) * rpmHigh;
    const revenue = Math.sqrt(Math.max(0, low * high)); // central estimate (geometric mean)

    return {
      currency: c.currency,
      country: ctry,
      category: cat,
      avdSec: avdLowSec, // primary (conservative) AVD, kept for compatibility
      avdLowSec,
      avdHighSec,
      avdSource,
      adsPerView: lo.adsPerView,
      adsPerViewHigh: hi.adsPerView,
      watchHours: (views * avdLowSec) / 3600,
      watchHoursLow: (views * avdLowSec) / 3600,
      watchHoursHigh: (views * avdHighSec) / 3600,
      rpm,
      rpmLow,
      rpmHigh,
      rpmSource: lo.source,
      revenue,
      low,
      high,
      confidence: avdSource === "measured" ? 0.9 : avdSource === "estimated" ? 0.5 : 0.3,
      cpmPln: cpm,
      nicheFactor: nf,
    };
  }

  function formatNumber(n) {
    if (n == null || !Number.isFinite(n)) return "—";
    return Number(n).toLocaleString("en-US");
  }
  function formatAgeHours(h) {
    if (h == null || !Number.isFinite(h)) return "—";
    if (h < 1) return `${Math.max(1, Math.round(h * 60))}m`;
    if (h < 24) return `${Math.round(h)}h`;
    const d = h / 24;
    if (d < 30) return `${Math.round(d)}d`;
    const mo = h / (24 * 30);
    if (mo < 12) return `${Math.round(mo)}mo`;
    return `${Math.round(h / (24 * 365))}y`;
  }

  function formatDurationSec(s) {
    if (s == null || !Number.isFinite(s)) return "—";
    const t = Math.max(0, Math.round(s));
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const sec = t % 60;
    if (h) return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
    return `${m}:${String(sec).padStart(2, "0")}`;
  }

  // ---- Channel 12-month audit: Innertube /browse parser & quarterly analytics ----

  function ytText(node) {
    if (!node) return "";
    if (typeof node === "string") return node;
    if (typeof node.content === "string") return node.content;
    if (typeof node.simpleText === "string") return node.simpleText;
    if (Array.isArray(node.runs)) return node.runs.map((r) => r.text || "").join("");
    return "";
  }

  function extractLockupDuration(lvm) {
    const overlays =
      lvm &&
      lvm.contentImage &&
      lvm.contentImage.thumbnailViewModel &&
      Array.isArray(lvm.contentImage.thumbnailViewModel.overlays)
        ? lvm.contentImage.thumbnailViewModel.overlays
        : [];
    for (const ov of overlays) {
      const badges =
        ov &&
        ov.thumbnailBottomOverlayViewModel &&
        Array.isArray(ov.thumbnailBottomOverlayViewModel.badges)
          ? ov.thumbnailBottomOverlayViewModel.badges
          : [];
      for (const b of badges) {
        const vm = b && b.thumbnailBadgeViewModel;
        if (!vm) continue;
        const sec =
          parseDurationSec(vm.text) ||
          parseDurationSec(vm.rendererContext && vm.rendererContext.accessibilityContext && vm.rendererContext.accessibilityContext.label);
        if (sec != null) return sec;
      }
      if (ov && ov.thumbnailOverlayTimeStatusRenderer) {
        const sec = parseDurationSec(ytText(ov.thumbnailOverlayTimeStatusRenderer.text));
        if (sec != null) return sec;
      }
    }
    return null;
  }

  function parseBrowseItem(entry, kind) {
    const content = entry && entry.richItemRenderer ? entry.richItemRenderer.content : entry;
    if (!content || typeof content !== "object") return null;

    // 1. 2026 lockupViewModel (Videos tab)
    if (content.lockupViewModel) {
      const lvm = content.lockupViewModel;
      const id = lvm.contentId || null;
      if (!id) return null;
      const meta = lvm.metadata && lvm.metadata.lockupMetadataViewModel;
      const title = ytText(meta && meta.title);
      const rows =
        meta &&
        meta.metadata &&
        meta.metadata.contentMetadataViewModel &&
        Array.isArray(meta.metadata.contentMetadataViewModel.metadataRows)
          ? meta.metadata.contentMetadataViewModel.metadataRows
          : [];
      let views = null;
      let ageHours = null;
      let ageText = "";
      for (const row of rows) {
        const parts = Array.isArray(row && row.metadataParts) ? row.metadataParts : [];
        for (const p of parts) {
          const txt = ytText(p && p.text) || (p && p.accessibilityLabel) || "";
          if (!txt) continue;
          if (views == null) {
            const v = extractViews(txt);
            if (v != null) {
              views = v;
              continue;
            }
          }
          if (ageHours == null) {
            const h = parseAgeHours(txt);
            if (h != null) {
              ageHours = h;
              ageText = txt;
            }
          }
        }
      }
      return {
        id,
        title,
        views: views != null ? views : 0,
        durationSec: extractLockupDuration(lvm),
        ageHours,
        ageText,
        isShort: kind === "short",
      };
    }

    // 2. Legacy videoRenderer / gridVideoRenderer
    const vr = content.videoRenderer || content.gridVideoRenderer;
    if (vr && vr.videoId) {
      const viewsTxt = ytText(vr.viewCountText) || ytText(vr.shortViewCountText);
      const ageTxt = ytText(vr.publishedTimeText);
      return {
        id: vr.videoId,
        title: ytText(vr.title),
        views: extractViews(viewsTxt) || parseLocalizedNumber(viewsTxt) || 0,
        durationSec: parseDurationSec(ytText(vr.lengthText)),
        ageHours: parseAgeHours(ageTxt),
        ageText: ageTxt,
        isShort: kind === "short",
      };
    }

    // 3. 2026 shortsLockupViewModel (Shorts tab)
    if (content.shortsLockupViewModel) {
      const sm = content.shortsLockupViewModel;
      const id =
        (sm.onTap &&
          sm.onTap.innertubeCommand &&
          sm.onTap.innertubeCommand.reelWatchEndpoint &&
          sm.onTap.innertubeCommand.reelWatchEndpoint.videoId) ||
        (typeof sm.entityId === "string" ? sm.entityId.replace(/^shorts-shelf-item-/, "") : null);
      if (!id) return null;
      const title = ytText(sm.overlayMetadata && sm.overlayMetadata.primaryText);
      const secondary = ytText(sm.overlayMetadata && sm.overlayMetadata.secondaryText);
      const views =
        extractViews(secondary) ??
        extractViews(sm.accessibilityText) ??
        parseLocalizedNumber(secondary) ??
        0;
      return {
        id,
        title,
        views,
        durationSec: 45,
        ageHours: null,
        ageText: "",
        isShort: true,
      };
    }

    // 4. Legacy reelItemRenderer (Shorts tab)
    if (content.reelItemRenderer && content.reelItemRenderer.videoId) {
      const r = content.reelItemRenderer;
      const viewsTxt = ytText(r.viewCountText);
      return {
        id: r.videoId,
        title: ytText(r.headline),
        views: extractViews(viewsTxt) || parseLocalizedNumber(viewsTxt) || 0,
        durationSec: 45,
        ageHours: null,
        ageText: "",
        isShort: true,
      };
    }

    return null;
  }

  // Parses a YouTube /youtubei/v1/browse response (initial tab or continuation)
  // into normalized video/short entries plus the next continuation token.
  function parseBrowseItems(resp, kind = "video") {
    const rawList = [];
    const tabs =
      resp &&
      resp.contents &&
      resp.contents.twoColumnBrowseResultsRenderer &&
      Array.isArray(resp.contents.twoColumnBrowseResultsRenderer.tabs)
        ? resp.contents.twoColumnBrowseResultsRenderer.tabs
        : [];
    const selTab = tabs.find((t) => t && t.tabRenderer && t.tabRenderer.selected);
    const grid =
      selTab &&
      selTab.tabRenderer &&
      selTab.tabRenderer.content &&
      selTab.tabRenderer.content.richGridRenderer;
    if (grid && Array.isArray(grid.contents)) rawList.push(...grid.contents);

    const actions = Array.isArray(resp && resp.onResponseReceivedActions)
      ? resp.onResponseReceivedActions
      : [];
    for (const act of actions) {
      const contItems =
        (act && act.appendContinuationItemsAction && act.appendContinuationItemsAction.continuationItems) ||
        (act && act.reloadContinuationItemsCommand && act.reloadContinuationItemsCommand.continuationItems);
      if (Array.isArray(contItems)) rawList.push(...contItems);
    }

    const items = [];
    let continuation = null;
    for (const entry of rawList) {
      if (!entry || typeof entry !== "object") continue;
      if (entry.continuationItemRenderer) {
        const ep = entry.continuationItemRenderer.continuationEndpoint;
        const tok =
          (ep && ep.continuationCommand && ep.continuationCommand.token) ||
          (ep &&
            ep.commandExecutorCommand &&
            Array.isArray(ep.commandExecutorCommand.commands) &&
            ep.commandExecutorCommand.commands.find((c) => c && c.continuationCommand) &&
            ep.commandExecutorCommand.commands.find((c) => c && c.continuationCommand).continuationCommand.token) ||
          null;
        if (tok) continuation = tok;
        continue;
      }
      const parsed = parseBrowseItem(entry, kind);
      if (parsed) items.push(parsed);
    }
    return { items, continuation };
  }

  const PL_MONTH_SHORT = ["Sty", "Lut", "Mar", "Kwi", "Maj", "Cze", "Lip", "Sie", "Wrz", "Paź", "Lis", "Gru"];

  function quarterCalendarLabel(nowMs, qIndexFromOldest) {
    // qIndexFromOldest: 0 = 9..12m ago, 1 = 6..9m ago, 2 = 3..6m ago, 3 = 0..3m ago
    const monthsAgoEnd = (3 - qIndexFromOldest) * 3;
    const monthsAgoStart = monthsAgoEnd + 2;
    const dEnd = new Date(nowMs);
    const dStart = new Date(nowMs);
    dEnd.setMonth(dEnd.getMonth() - monthsAgoEnd);
    dStart.setMonth(dStart.getMonth() - monthsAgoStart);
    return `${PL_MONTH_SHORT[dStart.getMonth()]}–${PL_MONTH_SHORT[dEnd.getMonth()]}`;
  }

  function compactViewsPl(n) {
    if (!Number.isFinite(n) || n <= 0) return "0";
    if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(".", ",")} mln`;
    if (n >= 1e3) return `${Math.round(n / 1e3)} tys.`;
    return String(Math.round(n));
  }

  function medianOf(nums) {
    if (!nums.length) return 0;
    const s = [...nums].sort((a, b) => a - b);
    const mid = s.length >> 1;
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }

  // Aggregates 12-month channel videos, streams & shorts into annual revenue estimates,
  // 12 monthly buckets (with mathematical extrapolation for truncated mega-channels),
  // 4 rolling quarters, popularity trend, and a concise Polish analytical summary.
  function summarizeChannelAudit({
    videos = [],
    streams = [],
    shorts = [],
    truncation = null,
    category = null,
    country = null,
    likeRate = null,
    nowMs = Date.now(),
  } = {}) {
    const HOURS_12M = 365 * 24;
    const HOURS_7D = 7 * 24;
    const HOURS_MONTH = 30 * 24;
    const Q_RANGES = ["9–12 mies. temu", "6–9 mies. temu", "3–6 mies. temu", "ostatnie 3 mies."];

    const makeEmptyMonths = () =>
      Array.from({ length: 12 }, (_, i) => {
        const d = new Date(nowMs);
        d.setDate(1);
        d.setMonth(d.getMonth() - (11 - i));
        return {
          index: i,
          label: PL_MONTH_SHORT[d.getMonth()],
          year: d.getFullYear(),
          videos: 0,
          views: 0,
          low: 0,
          high: 0,
          revenueMid: 0,
          estimated: false,
          tag: null,
        };
      });

    const months = makeEmptyMonths();
    const quarters = [0, 1, 2, 3].map((i) => ({
      index: i,
      label: quarterCalendarLabel(nowMs, i),
      rangeLabel: Q_RANGES[i],
      videos: 0,
      views: 0,
      matureCount: 0,
      matureViews: 0,
      avgViews: 0,
      low: 0,
      high: 0,
      revenueMid: 0,
      sharePct: 0,
      tag: null,
    }));

    let longWhLow = 0;
    let longWhHigh = 0;
    const durations = [];
    const scoredVideos = [];

    const ingestSeries = (list, isStream, truncInfo) => {
      const sMonths = Array.from({ length: 12 }, () => ({
        videos: 0,
        views: 0,
        low: 0,
        high: 0,
        matureCount: 0,
        matureViews: 0,
        estimated: false,
      }));
      let maxObservedAge = 0;
      let count = 0;
      let viewsSum = 0;
      let lowSum = 0;
      let highSum = 0;
      let estimated = false;

      for (const v of list) {
        const views = Number(v.views) || 0;
        const ageHours = Number.isFinite(v.ageHours) ? v.ageHours : null;
        if (ageHours != null && ageHours >= HOURS_12M) continue;
        if (ageHours != null && ageHours > maxObservedAge) maxObservedAge = ageHours;
        const dur = Number.isFinite(v.durationSec) && v.durationSec > 0 ? v.durationSec : undefined;
        if (dur) durations.push(dur);
        let calMonth = null;
        if (ageHours != null) {
          const monthsAgo = clamp(Math.floor(ageHours / HOURS_MONTH), 0, 11);
          const md = new Date(nowMs);
          md.setDate(1);
          md.setMonth(md.getMonth() - monthsAgo);
          calMonth = md.getMonth();
        }
        const rev =
          views > 0 ? estimateRevenue({ views, durationSec: dur, category, country, likeRate, month: calMonth }) : null;
        const rLow = rev ? rev.low : 0;
        const rHigh = rev ? rev.high : 0;
        count += 1;
        viewsSum += views;
        lowSum += rLow;
        highSum += rHigh;
        if (rev) {
          longWhLow += rev.watchHoursLow;
          longWhHigh += rev.watchHoursHigh;
        }
        scoredVideos.push({
          id: v.id,
          title: v.title || "",
          views,
          durationSec: dur || null,
          ageHours,
          isStream,
          revenueMid: rev ? rev.revenue : 0,
        });

        if (ageHours != null) {
          const monthsAgo = clamp(Math.floor(ageHours / HOURS_MONTH), 0, 11);
          const sm = sMonths[11 - monthsAgo];
          sm.videos += 1;
          sm.views += views;
          sm.low += rLow;
          sm.high += rHigh;
          if (ageHours >= HOURS_7D) {
            sm.matureCount += 1;
            sm.matureViews += views;
          }
        }
      }

      // Mathematical extrapolation for mega-channels that hit the page cap before 12 months.
      const truncAge =
        truncInfo && Number.isFinite(truncInfo.maxAgeHours) && truncInfo.maxAgeHours > 0
          ? truncInfo.maxAgeHours
          : maxObservedAge;
      if (truncInfo && count > 0 && truncAge > 0 && truncAge < HOURS_12M) {
        const boundaryMonthsAgo = clamp(Math.floor(truncAge / HOURS_MONTH), 0, 11);
        const cutIdx = 11 - boundaryMonthsAgo;

        // Build robust monthly baseline from fully observed months (strictly newer than cutIdx).
        let baseVideos = 0;
        let baseViews = 0;
        let baseLow = 0;
        let baseHigh = 0;

        const fullMonths = [];
        for (let i = cutIdx + 1; i < 12; i++) {
          if (sMonths[i].videos > 0) fullMonths.push(sMonths[i]);
        }

        if (fullMonths.length >= 2) {
          // Prefer mature full months (exclude partial current month 11 if we have >=2 earlier full months).
          const maturePool = fullMonths.length >= 3 && sMonths[11].videos > 0 ? fullMonths.slice(0, -1) : fullMonths;
          baseVideos = Math.max(1, Math.round(medianOf(maturePool.map((m) => m.videos))));
          baseViews = medianOf(maturePool.map((m) => m.views));
          baseLow = medianOf(maturePool.map((m) => m.low));
          baseHigh = medianOf(maturePool.map((m) => m.high));
        } else if (fullMonths.length === 1) {
          baseVideos = fullMonths[0].videos;
          baseViews = fullMonths[0].views;
          baseLow = fullMonths[0].low;
          baseHigh = fullMonths[0].high;
        } else {
          // Truncated inside the very first month: scale observed rate to 1 full month.
          const observedMonths = Math.max(1 / 30, truncAge / HOURS_MONTH);
          const factor = 1 / observedMonths;
          baseVideos = Math.max(1, Math.round(count * factor));
          baseViews = viewsSum * factor;
          baseLow = lowSum * factor;
          baseHigh = highSum * factor;
        }

        if (baseLow > 0 || baseViews > 0) {
          // Top up the partially fetched boundary month if it falls noticeably short of baseline.
          const cur = sMonths[cutIdx];
          if (cur.low < baseLow * 0.85) {
            const addVideos = Math.max(0, baseVideos - cur.videos);
            const addViews = Math.max(0, baseViews - cur.views);
            const addLow = Math.max(0, baseLow - cur.low);
            const addHigh = Math.max(0, baseHigh - cur.high);
            cur.videos += addVideos;
            cur.views += addViews;
            cur.low += addLow;
            cur.high += addHigh;
            cur.estimated = true;
            count += addVideos;
            viewsSum += addViews;
            lowSum += addLow;
            highSum += addHigh;
            estimated = true;
          }

          // Project monthly baseline onto every unfetched earlier month (0 .. cutIdx - 1).
          for (let i = 0; i < cutIdx; i++) {
            sMonths[i].videos = baseVideos;
            sMonths[i].views = baseViews;
            sMonths[i].low = baseLow;
            sMonths[i].high = baseHigh;
            sMonths[i].estimated = true;
            count += baseVideos;
            viewsSum += baseViews;
            lowSum += baseLow;
            highSum += baseHigh;
            estimated = true;
          }
        }
      }

      // Merge into combined monthly & quarterly buckets.
      for (let i = 0; i < 12; i++) {
        const sm = sMonths[i];
        const m = months[i];
        m.videos += sm.videos;
        m.views += sm.views;
        m.low += sm.low;
        m.high += sm.high;
        if (sm.estimated) m.estimated = true;

        const qIdx = Math.floor(i / 3);
        const q = quarters[qIdx];
        q.videos += sm.videos;
        q.views += sm.views;
        q.low += sm.low;
        q.high += sm.high;
        q.matureCount += sm.matureCount;
        q.matureViews += sm.matureViews;
      }

      return { count, views: viewsSum, low: lowSum, high: highSum, estimated };
    };

    const longRes = ingestSeries(videos, false, truncation && truncation.videos);
    const streamRes = ingestSeries(streams, true, truncation && truncation.streams);
    const longCount = longRes.count;
    const longViews = longRes.views;
    const longLow = longRes.low;
    const longHigh = longRes.high;
    const streamCount = streamRes.count;
    const streamViews = streamRes.views;
    const streamLow = streamRes.low;
    const streamHigh = streamRes.high;
    const combinedLongViews = longViews + streamViews;

    let shortViews = 0;
    let shortLow = 0;
    let shortHigh = 0;
    let shortCount = 0;
    let shortsEstimated = false;
    for (const s of shorts) {
      const views = Number(s.views) || 0;
      shortCount += 1;
      shortViews += views;
      if (views > 0) {
        const rev = estimateRevenue({
          views,
          durationSec: 45,
          category: "Shorts",
          country,
        });
        if (rev) {
          shortLow += rev.low;
          shortHigh += rev.high;
        }
      }
    }
    const shortsTrunc = truncation && truncation.shorts;
    if (
      shortsTrunc &&
      shortCount > 0 &&
      Number.isFinite(shortsTrunc.coveredDays) &&
      shortsTrunc.coveredDays > 0 &&
      shortsTrunc.coveredDays < 350
    ) {
      const scale = clamp(365 / shortsTrunc.coveredDays, 1, 24);
      shortCount = Math.round(shortCount * scale);
      shortViews = Math.round(shortViews * scale);
      shortLow *= scale;
      shortHigh *= scale;
      shortsEstimated = true;
    }

    durations.sort((a, b) => a - b);
    const medianDurMin = durations.length ? durations[Math.floor(durations.length / 2)] / 60 : 0;

    const longMid = Math.sqrt(Math.max(0, longLow * longHigh));
    const streamMid = Math.sqrt(Math.max(0, streamLow * streamHigh));
    const shortMid = Math.sqrt(Math.max(0, shortLow * shortHigh));
    const totalLow = longLow + streamLow + shortLow;
    const totalHigh = longHigh + streamHigh + shortHigh;
    const totalMid = Math.sqrt(Math.max(0, totalLow * totalHigh));

    const nonEmptyMonths = [];
    for (const m of months) {
      m.revenueMid = Math.sqrt(Math.max(0, m.low * m.high));
      if (m.videos > 0) nonEmptyMonths.push(m);
    }
    let bestMonth = null;
    let worstMonth = null;
    if (nonEmptyMonths.length >= 2) {
      const sortedM = [...nonEmptyMonths].sort((a, b) => b.views - a.views || b.videos - a.videos);
      if (sortedM[0].views > sortedM[sortedM.length - 1].views) {
        bestMonth = sortedM[0];
        worstMonth = sortedM[sortedM.length - 1];
        bestMonth.tag = "best";
        worstMonth.tag = "worst";
      }
    }

    const nonEmpty = [];
    for (const q of quarters) {
      q.revenueMid = Math.sqrt(Math.max(0, q.low * q.high));
      q.avgViews = q.matureCount > 0 ? q.matureViews / q.matureCount : q.videos > 0 ? q.views / q.videos : 0;
      q.sharePct = combinedLongViews > 0 ? (q.views / combinedLongViews) * 100 : 0;
      if (q.videos > 0) nonEmpty.push(q);
    }

    let bestQuarter = null;
    let worstQuarter = null;
    if (nonEmpty.length >= 2) {
      const sorted = [...nonEmpty].sort((a, b) => b.views - a.views || b.avgViews - a.avgViews);
      if (sorted[0].views > sorted[sorted.length - 1].views) {
        bestQuarter = sorted[0];
        worstQuarter = sorted[sorted.length - 1];
        bestQuarter.tag = "best";
        worstQuarter.tag = "worst";
      }
    }

    // Popularity trend classification (wzrostowa / spadkowa / mieszana)
    const prevViews = quarters[0].views + quarters[1].views;
    const recentViews = quarters[2].views + quarters[3].views;
    const prevMatureCnt = quarters[0].matureCount + quarters[1].matureCount;
    const prevMatureViews = quarters[0].matureViews + quarters[1].matureViews;
    const recentMatureCnt = quarters[2].matureCount + quarters[3].matureCount;
    const recentMatureViews = quarters[2].matureViews + quarters[3].matureViews;
    const prevAvg = prevMatureCnt > 0 ? prevMatureViews / prevMatureCnt : 0;
    const recentAvg = recentMatureCnt > 0 ? recentMatureViews / recentMatureCnt : 0;

    const halfChangePct = prevViews > 0 ? (recentViews - prevViews) / prevViews : null;
    const avgChangePct = prevAvg > 0 && recentAvg > 0 ? (recentAvg - prevAvg) / prevAvg : null;

    // Normalized linear slope across the 4 quarters (x = [-1.5, -0.5, +0.5, +1.5], sum(x^2) = 5)
    const meanQ = (quarters[0].views + quarters[1].views + quarters[2].views + quarters[3].views) / 4;
    const slope =
      meanQ > 0
        ? (-1.5 * quarters[0].views - 0.5 * quarters[1].views + 0.5 * quarters[2].views + 1.5 * quarters[3].views) /
          (5 * meanQ)
        : 0;

    const estimatedMonthsCount = months.filter((m) => m.estimated).length;

    let status = "mixed";
    let verdictLabel = "Mieszana";
    if (estimatedMonthsCount >= 6) {
      status = "insufficient";
      verdictLabel = "Estymowane";
    } else if (scoredVideos.length < 4 || nonEmpty.length < 2) {
      status = "insufficient";
      verdictLabel = "Za mało danych";
    } else if (
      halfChangePct != null &&
      halfChangePct >= 0.18 &&
      slope >= 0.08 &&
      quarters[3].views >= quarters[2].views * 0.65
    ) {
      status = "rising";
      verdictLabel = "Wzrostowa";
    } else if (
      halfChangePct != null &&
      halfChangePct <= -0.18 &&
      slope <= -0.08 &&
      quarters[3].views <= quarters[2].views * 1.35
    ) {
      status = "falling";
      verdictLabel = "Spadkowa";
    } else if (prevViews === 0 && recentViews > 0 && quarters[3].videos > 0) {
      status = "rising";
      verdictLabel = "Wzrostowa";
    } else if (recentViews === 0 && prevViews > 0) {
      status = "falling";
      verdictLabel = "Spadkowa";
    }

    // Concise Polish analytical summary
    let summary = "";
    if (status === "insufficient") {
      summary = `Kanał opublikował tylko ${scoredVideos.length} długich filmów w ostatnich 12 mies. — za mało do wyznaczenia wiarygodnego trendu kwartalnego.`;
    } else {
      const parts = [];
      if (halfChangePct != null) {
        const pct = Math.abs(Math.round(halfChangePct * 100));
        if (status === "rising") {
          parts.push(`Ostatnie pół roku było o ${pct}% mocniejsze niż wcześniejsze`);
        } else if (status === "falling") {
          parts.push(`Ostatnie pół roku było o ${pct}% słabsze niż wcześniejsze`);
        } else {
          parts.push(
            pct < 12
              ? "Oglądalność w skali roku jest względnie stabilna z sezonowymi wahaniami"
              : `Wyniki falują między kwartałami (${halfChangePct >= 0 ? "+" : "-"}${pct}% półrocze do półrocza)`
          );
        }
        if (prevAvg > 0 && recentAvg > 0) {
          parts[0] += ` (śr. ${compactViewsPl(recentAvg)} vs ${compactViewsPl(prevAvg)} wyśw./film).`;
        } else {
          parts[0] += ".";
        }
      } else if (status === "rising") {
        parts.push("Kanał uruchomił lub wznowił regularne publikacje w ostatnim półroczu.");
      } else if (status === "falling") {
        parts.push("Brak nowych długich filmów w ostatnim półroczu.");
      }
      if (bestQuarter && worstQuarter) {
        parts.push(
          `Najlepszy kwartał: ${bestQuarter.label} (${compactViewsPl(bestQuarter.views)} wyśw., ${bestQuarter.videos} filmów); najsłabszy: ${worstQuarter.label} (${compactViewsPl(worstQuarter.views)} wyśw., ${worstQuarter.videos} filmów).`
        );
      }
      summary = parts.join(" ");
    }

    const topVideos = [...scoredVideos]
      .sort((a, b) => b.views - a.views)
      .slice(0, 3)
      .map((v) => ({
        ...v,
        sharePct: combinedLongViews > 0 ? (v.views / combinedLongViews) * 100 : 0,
      }));

    return {
      long: {
        count: longCount,
        views: longViews,
        low: longLow,
        high: longHigh,
        revenue: longMid,
        watchHoursLow: longWhLow,
        watchHoursHigh: longWhHigh,
        rpmLow: longViews > 0 ? longLow / (longViews / 1000) : 0,
        rpmHigh: longViews > 0 ? longHigh / (longViews / 1000) : 0,
        rpm: longViews > 0 ? longMid / (longViews / 1000) : 0,
        medianDurMin,
        estimated: longRes.estimated,
      },
      streams: {
        count: streamCount,
        views: streamViews,
        low: streamLow,
        high: streamHigh,
        revenue: streamMid,
        rpmLow: streamViews > 0 ? streamLow / (streamViews / 1000) : 0,
        rpmHigh: streamViews > 0 ? streamHigh / (streamViews / 1000) : 0,
        rpm: streamViews > 0 ? streamMid / (streamViews / 1000) : 0,
        estimated: streamRes.estimated,
      },
      shorts: {
        count: shortCount,
        views: shortViews,
        low: shortLow,
        high: shortHigh,
        revenue: shortMid,
        rpmLow: shortViews > 0 ? shortLow / (shortViews / 1000) : 0,
        rpmHigh: shortViews > 0 ? shortHigh / (shortViews / 1000) : 0,
        rpm: shortViews > 0 ? shortMid / (shortViews / 1000) : 0,
        estimated: shortsEstimated,
      },
      hasEstimatedMonths: estimatedMonthsCount > 0,
      estimatedMonthsCount,
      total: {
        views: combinedLongViews + shortViews,
        low: totalLow,
        high: totalHigh,
        revenue: totalMid,
        monthlyLow: totalLow / 12,
        monthlyHigh: totalHigh / 12,
        monthlyRevenue: totalMid / 12,
      },
      months,
      bestMonth,
      worstMonth,
      quarters,
      bestQuarter,
      worstQuarter,
      trend: {
        status,
        verdictLabel,
        halfChangePct,
        avgChangePct,
        slope,
        summary,
      },
      topVideos,
    };
  }

  YTCAL.core = {
    TAG,
    log,
    warn,
    clamp,
    MAX_COUNT,
    parseLocalizedNumber,
    parseAgeHours,
    extractViews,
    parseMonthDate,
    parseDurationSec,
    ITEM_SELECTOR,
    findItems,
    isOutermost,
    isPlaylist,
    getPlaylistId,
    getVideoId,
    getTileId,
    getWatchedPercent,
    isShortsSection,
    isShort,
    extractMetadata,
    createScanContext,
    setViewportListener,
    isViewsLabel,
    isAgeLabel,
    rowViewsText,
    unwrap,
    getRendererData,
    deepFind,
    wilsonLowerBound,
    smoothedVph,
    isLowQuality,
    analyze,
    estimateRevenue,
    pickOriginalAudioLang,
    detectVideoMarket,
    parseBrowseItems,
    summarizeChannelAudit,
    revenueConfig,
    canonicalCategory,
    REVENUE_DEFAULTS,
    bandForScore,
    componentLabel,
    scoreFromZ,
    WEIGHTS,
    REFERENCE,
    baselineOf,
    targets,
    formatNumber,
    formatAgeHours,
    formatDurationSec,
  };
})();
