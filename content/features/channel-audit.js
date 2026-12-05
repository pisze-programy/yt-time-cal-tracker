// channel-audit.js — On-demand 12-month channel revenue & quarterly popularity audit.
// Mounts a distinct green "Ile zarabia?" button with a coin icon inside YouTube's
// channel header actions and expands a paced analytical summary panel below it.
(function () {
  "use strict";

  const YTCAL = (window.YTCAL = window.YTCAL || {});
  const ORIGIN = "https://www.youtube.com";
  const CACHE_KEY = "ytcal_channel_audit_v5";
  const MAX_CACHE_ENTRIES = 30;
  const VIDEOS_PARAMS = "EgZ2aWRlb3PyBgQKAjoA";
  const SHORTS_PARAMS = "EgZzaG9ydHPyBgUKA5oBAA==";
  const HOURS_12M = 365 * 24;
  const MS_12M = 365 * 24 * 3600 * 1000;
  const CHANNEL_PATH_RE = /^\/(?:@[^/]+|channel\/UC[a-zA-Z0-9_-]+|c\/[^/]+|user\/[^/]+)/;

  const SVG_NS = "http://www.w3.org/2000/svg";

  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === "className") el.className = v;
        else if (k === "textContent") el.textContent = v;
        else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
        else el.setAttribute(k, String(v));
      }
    }
    for (const ch of children.flat()) {
      if (ch == null || ch === false) continue;
      el.appendChild(typeof ch === "string" ? document.createTextNode(ch) : ch);
    }
    return el;
  }

  function createCoinSvg() {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "18");
    svg.setAttribute("height", "18");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    const circle = document.createElementNS(SVG_NS, "circle");
    circle.setAttribute("cx", "12");
    circle.setAttribute("cy", "12");
    circle.setAttribute("r", "9.5");
    circle.setAttribute("fill", "none");
    circle.setAttribute("stroke", "currentColor");
    circle.setAttribute("stroke-width", "1.9");
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute(
      "d",
      "M12 6.5v11M14.8 9.2c0-1.15-1.25-1.95-2.8-1.95s-2.8.8-2.8 1.95c0 1.25 1.15 1.75 2.8 2.1 1.65.35 2.8.85 2.8 2.15 0 1.2-1.25 2.05-2.8 2.05s-2.8-.85-2.8-2.05"
    );
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.9");
    path.setAttribute("stroke-linecap", "round");
    svg.appendChild(circle);
    svg.appendChild(path);
    return svg;
  }

  function ytcfgGet(key) {
    try {
      const win = YTCAL.core.unwrap ? YTCAL.core.unwrap(window) : window;
      const cfg = win.ytcfg;
      if (!cfg) return null;
      if (typeof cfg.get === "function") {
        const v = cfg.get(key);
        if (v != null) return v;
      }
      if (cfg.data_ && cfg.data_[key] != null) return cfg.data_[key];
    } catch (_) {}
    return null;
  }

  function buildInnertubeContext() {
    const existing = ytcfgGet("INNERTUBE_CONTEXT");
    if (existing && existing.client) {
      return {
        client: {
          clientName: existing.client.clientName || "WEB",
          clientVersion: existing.client.clientVersion || ytcfgGet("INNERTUBE_CLIENT_VERSION") || "2.20261201.00.00",
          hl: existing.client.hl || document.documentElement.lang || "pl",
          gl: existing.client.gl || "PL",
          visitorData: existing.client.visitorData || ytcfgGet("VISITOR_DATA") || undefined,
        },
      };
    }
    return {
      client: {
        clientName: "WEB",
        clientVersion: ytcfgGet("INNERTUBE_CLIENT_VERSION") || "2.20261201.00.00",
        hl: document.documentElement.lang || "pl",
        gl: "PL",
      },
    };
  }

  function storageApi() {
    try {
      if (typeof browser !== "undefined" && browser.storage && browser.storage.local) return browser.storage.local;
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) return chrome.storage.local;
    } catch (_) {}
    return null;
  }

  async function readCache(channelId, ttlMs) {
    const api = storageApi();
    if (!api || !channelId) return null;
    try {
      const res = await new Promise((resolve) => {
        const maybe = api.get(CACHE_KEY, (data) => resolve(data || {}));
        if (maybe && typeof maybe.then === "function") maybe.then(resolve, () => resolve({}));
      });
      const map = (res && res[CACHE_KEY]) || {};
      const entry = map[channelId];
      if (!entry || !entry.savedAt) return null;
      if (Date.now() - entry.savedAt > ttlMs) return null;
      return entry;
    } catch (_) {
      return null;
    }
  }

  async function writeCache(channelId, payload) {
    const api = storageApi();
    if (!api || !channelId) return;
    try {
      const res = await new Promise((resolve) => {
        const maybe = api.get(CACHE_KEY, (data) => resolve(data || {}));
        if (maybe && typeof maybe.then === "function") maybe.then(resolve, () => resolve({}));
      });
      const map = Object.assign({}, (res && res[CACHE_KEY]) || {});
      map[channelId] = payload;
      const entries = Object.entries(map).sort((a, b) => (b[1].savedAt || 0) - (a[1].savedAt || 0));
      const trimmed = Object.fromEntries(entries.slice(0, MAX_CACHE_ENTRIES));
      await new Promise((resolve) => {
        const maybe = api.set({ [CACHE_KEY]: trimmed }, () => resolve());
        if (maybe && typeof maybe.then === "function") maybe.then(resolve, resolve);
      });
    } catch (_) {}
  }

  function sleepAbortable(ms, signal) {
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }
      const onAbort = () => {
        clearTimeout(t);
        reject(new DOMException("Aborted", "AbortError"));
      };
      const t = setTimeout(() => {
        if (signal) signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      if (signal) signal.addEventListener("abort", onAbort, { once: true });
    });
  }

  // Serial, polite innertube client with jitter, exponential backoff and abort support.
  class PacedClient {
    constructor({ delayMs = 500, jitterMs = 150, signal, onRequest } = {}) {
      this.delayMs = delayMs;
      this.jitterMs = jitterMs;
      this.signal = signal;
      this.onRequest = onRequest;
      this.count = 0;
      this.context = buildInnertubeContext();
      this.apiKey = ytcfgGet("INNERTUBE_API_KEY");
    }

    async post(endpoint, body) {
      if (this.signal && this.signal.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      if (this.count > 0) {
        const jitter = (Math.random() * 2 - 1) * this.jitterMs;
        await sleepAbortable(Math.max(150, this.delayMs + jitter), this.signal);
      }

      const url =
        `${ORIGIN}/youtubei/v1/${endpoint}?prettyPrint=false` +
        (this.apiKey ? `&key=${encodeURIComponent(this.apiKey)}` : "");
      const payload = JSON.stringify(Object.assign({ context: this.context }, body));
      const backoffs = [2000, 5000, 10000];

      for (let attempt = 0; attempt <= backoffs.length; attempt++) {
        this.count += 1;
        if (this.onRequest) this.onRequest(this.count);
        const res = await fetch(url, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: payload,
          signal: this.signal,
        });
        if (res.ok) return res.json();
        if ((res.status === 429 || res.status >= 500) && attempt < backoffs.length) {
          await sleepAbortable(backoffs[attempt], this.signal);
          continue;
        }
        throw new Error(`HTTP ${res.status} (${endpoint})`);
      }
      throw new Error(`Request failed (${endpoint})`);
    }
  }

  function formatPlnCompact(n) {
    if (!Number.isFinite(n) || n <= 0) return "0";
    if (n >= 999500) return `${(n / 1e6).toFixed(2).replace(".", ",")} mln`;
    if (n >= 10000) return `${Math.round(n / 1e3).toLocaleString("pl-PL")} tys.`;
    return Math.round(n).toLocaleString("pl-PL");
  }

  function formatDecimal1Pl(val) {
    const rounded = Math.round(val * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace(".", ",");
  }

  function formatPlnShort(n) {
    if (!Number.isFinite(n) || n <= 0) return "";
    const r = Math.round(n);
    if (r <= 0) return "<1 zł";
    if (r >= 999500) return `${formatDecimal1Pl(r / 1e6)}M zł`;
    if (r >= 1e4) return `${Math.round(r / 1e3)}k zł`;
    if (r >= 1e3) return `${formatDecimal1Pl(r / 1e3)}k zł`;
    return `${r} zł`;
  }

  function formatPlnAxis(n) {
    if (!Number.isFinite(n) || n <= 0) return "0";
    if (n >= 1e6) return `${formatDecimal1Pl(n / 1e6)} mln`;
    if (n >= 1e3) return `${formatDecimal1Pl(n / 1e3)} tys.`;
    return String(Math.round(n));
  }

  function formatViewsCompact(n) {
    if (!Number.isFinite(n) || n <= 0) return "0";
    if (n >= 999500000) return `${(n / 1e9).toFixed(1).replace(".", ",")} mld`;
    if (n >= 999500) return `${(n / 1e6).toFixed(1).replace(".", ",")} mln`;
    if (n >= 1e3) return `${Math.round(n / 1e3).toLocaleString("pl-PL")} tys.`;
    return String(Math.round(n));
  }

  function formatFilmCount(n) {
    const k = Math.max(0, Math.round(Number(n) || 0));
    if (k === 1) return "1 film";
    const mod10 = k % 10;
    const mod100 = k % 100;
    if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) return `${k} filmy`;
    return `${k} filmów`;
  }

  function computeNiceScale(maxValue) {
    if (!Number.isFinite(maxValue) || maxValue <= 0) {
      return { max: 0, step: 0, ticks: [0] };
    }
    const eff = Math.max(4, maxValue);
    const roughStep = eff / 4;
    const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
    const norm = roughStep / mag;
    let step;
    if (norm <= 1.2) step = 1 * mag;
    else if (norm <= 2.5) step = 2 * mag;
    else if (norm <= 5.5) step = 5 * mag;
    else step = 10 * mag;
    const max = Math.ceil(eff / step) * step;
    const ticks = [];
    for (let v = 0; v <= max + step * 0.001; v += step) {
      ticks.push(Math.round(v * 1000) / 1000);
    }
    return { max, step, ticks };
  }

  YTCAL.channelAuditUtils = {
    computeNiceScale,
    formatPlnShort,
    formatPlnAxis,
    formatPlnCompact,
    formatViewsCompact,
    formatFilmCount,
  };

  function formatAgeAgo(savedAt) {
    const mins = Math.max(0, Math.round((Date.now() - savedAt) / 60000));
    if (mins < 2) return "przed chwilą";
    if (mins < 60) return `${mins} min temu`;
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return `${hrs} godz. temu`;
    const days = Math.round(hrs / 24);
    if (days < 30) return days === 1 ? "1 dzień temu" : `${days} dni temu`;
    const months = Math.round(days / 30);
    return `${months} mies. temu`;
  }

  function mostFrequent(list) {
    const counts = new Map();
    let best = null;
    let bestCount = 0;
    for (const v of list) {
      if (!v) continue;
      const c = (counts.get(v) || 0) + 1;
      counts.set(v, c);
      if (c > bestCount) {
        bestCount = c;
        best = v;
      }
    }
    return best;
  }

  YTCAL.ChannelAuditFeature = class ChannelAuditFeature {
    #channelKey = null;
    #channelId = null;
    #actionWrap = null;
    #buttonEl = null;
    #panelEl = null;
    #open = false;
    #running = false;
    #abort = null;
    #result = null;

    start() {
      this.#sync();
    }

    onNavigate() {
      this.#sync();
    }

    onMutate() {
      if (!this.#isChannelPage()) {
        if (this.#actionWrap || this.#panelEl) this.#teardown();
        return;
      }
      const key = this.#currentChannelKey();
      if (key !== this.#channelKey) {
        this.#sync();
        return;
      }
      // Re-mount if YouTube re-rendered its header DOM.
      if (!this.#actionWrap || !this.#actionWrap.isConnected || !this.#panelEl || !this.#panelEl.isConnected) {
        this.#mount();
      }
    }

    #config() {
      const cfg = (window.YTCAL_FEATURES && window.YTCAL_FEATURES.channelAuditConfig) || {};
      return {
        delayMs: cfg.delayMs != null ? cfg.delayMs : 500,
        jitterMs: cfg.jitterMs != null ? cfg.jitterMs : 150,
        maxPagesPerTab: cfg.maxPagesPerTab != null ? cfg.maxPagesPerTab : 12,
        sampleCount: cfg.sampleCount != null ? cfg.sampleCount : 5,
        cacheTtlHours: cfg.cacheTtlHours != null ? cfg.cacheTtlHours : 8760,
      };
    }

    #isChannelPage() {
      return CHANNEL_PATH_RE.test(location.pathname || "");
    }

    #currentChannelKey() {
      const m = (location.pathname || "").match(CHANNEL_PATH_RE);
      return m ? decodeURIComponent(m[0]).toLowerCase() : null;
    }

    #activeBrowse() {
      const list = document.querySelectorAll('ytd-browse[page-subtype="channels"]');
      for (const el of list) {
        if (!el.hasAttribute("hidden") && el.offsetParent !== null) return el;
      }
      return list[0] || null;
    }

    #readChannelIdentity() {
      const m = (location.pathname || "").match(/^\/channel\/(UC[a-zA-Z0-9_-]+)/);
      let channelId = m ? m[1] : null;
      let channelTitle = "";
      let videosParams = VIDEOS_PARAMS;
      let shortsParams = SHORTS_PARAMS;
      let streamsParams = null;

      const browse = this.#activeBrowse();
      const data = browse ? YTCAL.core.getRendererData(browse) : null;
      const meta = data && data.metadata && data.metadata.channelMetadataRenderer;
      if (meta) {
        if (!channelId && meta.externalId) channelId = meta.externalId;
        if (meta.title) channelTitle = meta.title;
      }

      const tabs =
        data &&
        data.contents &&
        data.contents.twoColumnBrowseResultsRenderer &&
        Array.isArray(data.contents.twoColumnBrowseResultsRenderer.tabs)
          ? data.contents.twoColumnBrowseResultsRenderer.tabs
          : [];
      for (const t of tabs) {
        const ep = t && t.tabRenderer && t.tabRenderer.endpoint;
        const url = ep && ep.commandMetadata && ep.commandMetadata.webCommandMetadata && ep.commandMetadata.webCommandMetadata.url;
        const params = ep && ep.browseEndpoint && ep.browseEndpoint.params;
        if (!url || !params) continue;
        if (/\/videos$/i.test(url)) videosParams = params;
        else if (/\/shorts$/i.test(url)) shortsParams = params;
        else if (/\/streams$/i.test(url)) streamsParams = params;
      }

      if (!channelId) {
        try {
          const win = YTCAL.core.unwrap ? YTCAL.core.unwrap(window) : window;
          const initMeta = win.ytInitialData && win.ytInitialData.metadata && win.ytInitialData.metadata.channelMetadataRenderer;
          if (initMeta && initMeta.externalId) {
            const key = this.#currentChannelKey() || "";
            const urls = [initMeta.canonicalChannelUrl, initMeta.vanityChannelUrl, initMeta.channelUrl]
              .filter(Boolean)
              .map((u) => decodeURIComponent(String(u)).toLowerCase());
            if (!key || urls.some((u) => u.includes(key))) {
              channelId = initMeta.externalId;
              if (!channelTitle && initMeta.title) channelTitle = initMeta.title;
            }
          }
        } catch (_) {}
      }

      if (!channelTitle) {
        const h1 = (browse || document).querySelector(
          "yt-page-header-renderer h1, #channel-header #text.ytd-channel-name"
        );
        if (h1) channelTitle = (h1.textContent || "").trim();
      }

      const hasMembershipBtn = Boolean(
        (browse || document).querySelector(
          'yt-page-header-renderer button[aria-label*="Wesprzyj"], yt-page-header-renderer button[aria-label*="Join"]'
        )
      );

      return { channelId, channelTitle, videosParams, shortsParams, streamsParams, hasMembershipBtn };
    }

    #sync() {
      if (!this.#isChannelPage()) {
        this.#teardown();
        return;
      }
      const nextKey = this.#currentChannelKey();
      if (nextKey !== this.#channelKey) {
        this.#cancelRun();
        this.#channelKey = nextKey;
        this.#channelId = null;
        this.#result = null;
        this.#open = false;
        this.#removeDom();
      }
      this.#mount();
    }

    #teardown() {
      this.#cancelRun();
      this.#channelKey = null;
      this.#channelId = null;
      this.#result = null;
      this.#open = false;
      this.#removeDom();
    }

    #cancelRun() {
      if (this.#abort) {
        try {
          this.#abort.abort();
        } catch (_) {}
        this.#abort = null;
      }
      this.#running = false;
    }

    #removeDom() {
      if (this.#actionWrap && this.#actionWrap.parentNode) this.#actionWrap.remove();
      if (this.#panelEl && this.#panelEl.parentNode) this.#panelEl.remove();
      this.#actionWrap = null;
      this.#buttonEl = null;
      this.#panelEl = null;
    }

    #mount() {
      const root = this.#activeBrowse() || document;
      const header =
        root.querySelector("yt-page-header-renderer") ||
        root.querySelector("#channel-header-container") ||
        root.querySelector("#channel-header");
      if (!header) return;

      const actionsHost =
        header.querySelector("yt-flexible-actions-view-model") ||
        header.querySelector("#buttons");
      if (!actionsHost) return;

      // Remove any stale duplicates before mounting.
      const existingBtn = actionsHost.querySelector(".ytcal-channel-action");
      if (existingBtn && existingBtn !== this.#actionWrap) existingBtn.remove();

      if (!this.#actionWrap) {
        this.#buttonEl = h(
          "button",
          {
            type: "button",
            className: "ytcal-earn-btn",
            "aria-expanded": "false",
            title: "Policz szacowane roczne zarobki i trend popularności kanału (ostatnie 12 mies.)",
            onClick: () => this.#onTriggerClick(),
          },
          createCoinSvg(),
          h("span", { className: "ytcal-earn-btn-label" }, "Ile zarabia?")
        );
        this.#actionWrap = h(
          "div",
          { className: "ytFlexibleActionsViewModelAction ytcal-channel-action" },
          this.#buttonEl
        );
      }
      if (!this.#actionWrap.isConnected || this.#actionWrap.parentNode !== actionsHost) {
        actionsHost.appendChild(this.#actionWrap);
      }

      if (!this.#panelEl) {
        this.#panelEl = h("section", {
          className: "ytcal-channel-audit",
          "aria-live": "polite",
        });
      }
      const panelAnchor = header.closest("ytd-tabbed-page-header") || header;
      const target = header.parentNode ? header : panelAnchor;
      if (!this.#panelEl.isConnected || this.#panelEl.previousElementSibling !== target) {
        // Place panel immediately after yt-page-header-renderer (or tabbed header fallback)
        if (target && target.parentNode) {
          target.parentNode.insertBefore(this.#panelEl, target.nextSibling);
        }
      }

      this.#syncOpenState();
      if (this.#result) this.#renderResult();
    }

    #syncOpenState() {
      if (this.#panelEl) {
        this.#panelEl.classList.toggle("open", this.#open);
        this.#panelEl.setAttribute("aria-hidden", String(!this.#open));
      }
      if (this.#buttonEl) {
        this.#buttonEl.setAttribute("aria-expanded", String(this.#open));
        this.#buttonEl.classList.toggle("is-active", this.#open);
        this.#buttonEl.classList.toggle("is-loading", this.#running);
      }
    }

    async #onTriggerClick() {
      if (this.#running) {
        this.#open = !this.#open;
        this.#syncOpenState();
        return;
      }
      if (this.#result) {
        this.#open = !this.#open;
        this.#syncOpenState();
        return;
      }

      this.#open = true;
      this.#syncOpenState();

      // Check 24h local cache first for instant load (0 network requests).
      const cfg = this.#config();
      const ident = this.#readChannelIdentity();
      if (ident.channelId) {
        const cached = await readCache(ident.channelId, cfg.cacheTtlHours * 3600 * 1000);
        if (cached && this.#currentChannelKey() === this.#channelKey) {
          this.#channelId = ident.channelId;
          this.#result = cached;
          this.#renderResult();
          return;
        }
      }

      this.#runAudit(false);
    }

    #renderProgress(state) {
      if (!this.#panelEl) return;
      const pct = Math.max(4, Math.min(100, Math.round(state.pct || 0)));
      const inner = h(
        "div",
        { className: "ytcal-ca-inner" },
        h(
          "div",
          { className: "ytcal-ca-top" },
          h(
            "div",
            { className: "ytcal-ca-title-wrap" },
            h("span", { className: "ytcal-ca-spinner", "aria-hidden": "true" }),
            h("b", null, state.stage || "Analizuję ostatnie 12 miesięcy…")
          ),
          h(
            "button",
            {
              type: "button",
              className: "ytcal-ca-btn-subtle",
              onClick: () => {
                this.#cancelRun();
                this.#syncOpenState();
                if (this.#result) this.#renderResult();
                else this.#renderMessage("Analiza anulowana.", true);
              },
            },
            "Anuluj"
          )
        ),
        h(
          "div",
          { className: "ytcal-ca-progress-track" },
          h("div", { className: "ytcal-ca-progress-fill", style: `width:${pct}%` })
        ),
        h(
          "div",
          { className: "ytcal-ca-progress-meta" },
          h("span", null, state.detail || ""),
          h("span", null, `${pct}%`)
        )
      );
      this.#panelEl.replaceChildren(inner);
    }

    #renderMessage(msg, allowRetry) {
      if (!this.#panelEl) return;
      const inner = h(
        "div",
        { className: "ytcal-ca-inner ytcal-ca-msg" },
        h("span", null, msg),
        allowRetry
          ? h(
              "button",
              {
                type: "button",
                className: "ytcal-ca-btn-subtle",
                onClick: () => this.#runAudit(true),
              },
              "Spróbuj ponownie"
            )
          : null
      );
      this.#panelEl.replaceChildren(inner);
    }

    async #resolveChannelId(client, ident) {
      if (ident.channelId) return ident.channelId;
      const url = `${ORIGIN}${this.#currentChannelKey() || location.pathname}`;
      const res = await client.post("navigation/resolve_url", { url });
      return (res && res.endpoint && res.endpoint.browseEndpoint && res.endpoint.browseEndpoint.browseId) || null;
    }

    async #probePublishMs(client, videoId) {
      const pr = await client.post("player", { videoId });
      const mf = (pr && pr.microformat && pr.microformat.playerMicroformatRenderer) || {};
      const dateStr = mf.publishDate || mf.uploadDate || null;
      const ms = dateStr ? Date.parse(dateStr) : NaN;
      return { ms: Number.isFinite(ms) ? ms : null, pr };
    }

    async #runAudit(forceFresh) {
      this.#cancelRun();
      const cfg = this.#config();
      const ident = this.#readChannelIdentity();
      const runKey = this.#channelKey;
      const abort = new AbortController();
      this.#abort = abort;
      this.#running = true;
      this.#syncOpenState();

      let reqCount = 0;
      const progress = {
        stage: "1/3 · Pobieranie filmów…",
        detail: "Łączenie z kanałem…",
        pct: 8,
      };
      this.#renderProgress(progress);

      const client = new PacedClient({
        delayMs: cfg.delayMs,
        jitterMs: cfg.jitterMs,
        signal: abort.signal,
        onRequest: (n) => {
          reqCount = n;
        },
      });

      const core = YTCAL.core;
      const nowMs = Date.now();
      const cutoffMs = nowMs - MS_12M;
      const videos = [];
      const streams = [];
      let shorts = [];
      let streamsParams = ident.streamsParams || null;
      let truncatedVideos = false;
      let truncatedStreams = false;
      let truncatedShorts = false;
      let oldestVideoAge = 0;
      let oldestStreamAge = 0;
      let lastShortProbeMs = null;
      let partialWarning = null;

      try {
        const channelId = await this.#resolveChannelId(client, ident);
        if (!channelId) throw new Error("Nie udało się odczytać ID kanału.");
        this.#channelId = channelId;

        if (!forceFresh) {
          const cached = await readCache(channelId, cfg.cacheTtlHours * 3600 * 1000);
          if (cached && this.#channelKey === runKey) {
            this.#running = false;
            this.#abort = null;
            this.#result = cached;
            this.#syncOpenState();
            this.#renderResult();
            return;
          }
        }

        // ---- Phase 1: Long-form videos (stop as soon as ageHours >= 12 months) ----
        const seenVideoIds = new Set();
        let cont = null;
        let reachedCutoff = false;
        for (let page = 1; page <= cfg.maxPagesPerTab; page++) {
          const resp =
            page === 1
              ? await client.post("browse", { browseId: channelId, params: ident.videosParams })
              : await client.post("browse", { continuation: cont });
          if (page === 1 && !streamsParams) {
            const respTabs =
              resp &&
              resp.contents &&
              resp.contents.twoColumnBrowseResultsRenderer &&
              Array.isArray(resp.contents.twoColumnBrowseResultsRenderer.tabs)
                ? resp.contents.twoColumnBrowseResultsRenderer.tabs
                : [];
            for (const t of respTabs) {
              const ep = t && t.tabRenderer && t.tabRenderer.endpoint;
              const url = ep && ep.commandMetadata && ep.commandMetadata.webCommandMetadata && ep.commandMetadata.webCommandMetadata.url;
              const params = ep && ep.browseEndpoint && ep.browseEndpoint.params;
              if (url && params && /\/streams$/i.test(url)) {
                streamsParams = params;
                break;
              }
            }
          }
          const parsed = core.parseBrowseItems(resp, "video");
          let lastAgeTxt = "";
          for (const item of parsed.items) {
            if (!item.id || seenVideoIds.has(item.id)) continue;
            seenVideoIds.add(item.id);
            if (item.ageText) lastAgeTxt = item.ageText;
            if (item.ageHours != null && item.ageHours >= HOURS_12M) {
              reachedCutoff = true;
              continue;
            }
            if (item.ageHours != null && item.ageHours > oldestVideoAge) oldestVideoAge = item.ageHours;
            videos.push(item);
          }

          progress.pct = Math.min(38, 10 + page * 5);
          progress.detail =
            `${videos.length} filmów` + (lastAgeTxt ? ` · ${lastAgeTxt}` : "");
          this.#renderProgress(progress);

          cont = parsed.continuation;
          if (reachedCutoff || !cont || !parsed.items.length) break;
          if (page === cfg.maxPagesPerTab) truncatedVideos = true;
        }

        // ---- Phase 1b: Livestreams / Na żywo (only if channel has a /streams tab) ----
        if (streamsParams) {
          progress.stage = "1/3 · Pobieranie transmisji na żywo…";
          progress.pct = 42;
          progress.detail = "Ładowanie archiwum transmisji…";
          this.#renderProgress(progress);

          const seenStreamIds = new Set();
          let stCont = null;
          let stCutoff = false;
          try {
            for (let page = 1; page <= cfg.maxPagesPerTab; page++) {
              const resp =
                page === 1
                  ? await client.post("browse", { browseId: channelId, params: streamsParams })
                  : await client.post("browse", { continuation: stCont });
              const parsed = core.parseBrowseItems(resp, "video");
              let lastAgeTxt = "";
              for (const item of parsed.items) {
                if (!item.id || seenStreamIds.has(item.id) || seenVideoIds.has(item.id)) continue;
                seenStreamIds.add(item.id);
                if (item.ageText) lastAgeTxt = item.ageText;
                if (item.ageHours != null && item.ageHours >= HOURS_12M) {
                  stCutoff = true;
                  continue;
                }
                if (item.ageHours != null && item.ageHours > oldestStreamAge) oldestStreamAge = item.ageHours;
                streams.push(item);
              }
              progress.pct = Math.min(52, 42 + page * 2);
              progress.detail =
                `${streams.length} transmisji` + (lastAgeTxt ? ` · ${lastAgeTxt}` : "");
              this.#renderProgress(progress);

              stCont = parsed.continuation;
              if (stCutoff || !stCont || !parsed.items.length) break;
              if (page === cfg.maxPagesPerTab) truncatedStreams = true;
            }
          } catch (err) {
            if (err && err.name === "AbortError") throw err;
          }
        }

        // ---- Phase 2: Shorts (paginate + probe page tail + binary search 12m cutoff) ----
        progress.stage = "2/3 · Pobieranie Shortsów…";
        progress.pct = 54;
        progress.detail = "Ładowanie Shortsów…";
        this.#renderProgress(progress);

        const allShorts = [];
        const seenShortIds = new Set();
        let sCont = null;
        let prevPageEnd = 0;
        let cutoffReachedShorts = false;
        const playerCache = new Map();

        try {
          for (let page = 1; page <= cfg.maxPagesPerTab; page++) {
            const resp =
              page === 1
                ? await client.post("browse", { browseId: channelId, params: ident.shortsParams })
                : await client.post("browse", { continuation: sCont });
            const parsed = core.parseBrowseItems(resp, "short");
            const added = [];
            for (const item of parsed.items) {
              if (!item.id || seenShortIds.has(item.id)) continue;
              seenShortIds.add(item.id);
              allShorts.push(item);
              added.push(item);
            }
            if (!added.length) break;

            // Probe the oldest Short on this page to see if we crossed 12 months.
            const tail = allShorts[allShorts.length - 1];
            const probe = await this.#probePublishMs(client, tail.id);
            if (probe.pr) playerCache.set(tail.id, probe.pr);
            if (probe.ms != null) lastShortProbeMs = probe.ms;

            progress.pct = Math.min(76, 56 + page * 3);
            progress.detail = `${allShorts.length} Shortsów`;
            this.#renderProgress(progress);

            if (probe.ms != null && probe.ms < cutoffMs) {
              // Binary search exact 12-month boundary within [prevPageEnd, allShorts.length - 1].
              let lo = prevPageEnd;
              let hi = allShorts.length - 1;
              let cut = allShorts.length - 1;
              while (lo <= hi) {
                const mid = (lo + hi) >> 1;
                const cand = allShorts[mid];
                let ms;
                if (cand.id === tail.id) {
                  ms = probe.ms;
                } else {
                  const p = await this.#probePublishMs(client, cand.id);
                  if (p.pr) playerCache.set(cand.id, p.pr);
                  ms = p.ms;
                }
                if (ms == null || ms >= cutoffMs) {
                  lo = mid + 1;
                } else {
                  cut = mid;
                  hi = mid - 1;
                }
              }
              shorts = allShorts.slice(0, cut);
              cutoffReachedShorts = true;
              break;
            }

            prevPageEnd = allShorts.length;
            sCont = parsed.continuation;
            if (!sCont) {
              shorts = allShorts;
              break;
            }
            if (page === cfg.maxPagesPerTab) {
              shorts = allShorts;
              truncatedShorts = true;
            }
          }
          if (!cutoffReachedShorts && !shorts.length && allShorts.length) {
            shorts = allShorts;
          }
        } catch (err) {
          if (err && err.name === "AbortError") throw err;
          // Some channels have no Shorts tab or return an error there — continue with long videos.
          partialWarning = "Nie udało się pobrać pełnej zakładki Shorts (policzono długie filmy).";
        }

        // ---- Phase 3: Sample up to N videos via /player for category, market & auto-dubbing ----
        progress.stage = "3/3 · Analiza kategorii i rynku…";
        progress.pct = 82;
        this.#renderProgress(progress);

        const pool = videos.length ? videos : streams.length ? streams : shorts;
        const sampleIds = [];
        if (pool.length) {
          const n = Math.min(cfg.sampleCount, pool.length);
          for (let i = 0; i < n; i++) {
            const idx = n === 1 ? 0 : Math.round((i * (pool.length - 1)) / (n - 1));
            const id = pool[idx] && pool[idx].id;
            if (id && !sampleIds.includes(id)) sampleIds.push(id);
          }
        }

        const categories = [];
        const countries = [];
        const likeRates = [];
        let hasAutoDubbing = false;

        for (let i = 0; i < sampleIds.length; i++) {
          const id = sampleIds[i];
          progress.pct = 82 + Math.round(((i + 1) / Math.max(1, sampleIds.length)) * 16);
          progress.detail = `Kategoria i rynek (${i + 1}/${sampleIds.length})`;
          this.#renderProgress(progress);

          let pr = playerCache.get(id);
          if (!pr) {
            try {
              pr = await client.post("player", { videoId: id });
            } catch (err) {
              if (err && err.name === "AbortError") throw err;
              continue;
            }
          }
          const mf = (pr && pr.microformat && pr.microformat.playerMicroformatRenderer) || {};
          const vd = (pr && pr.videoDetails) || {};
          if (mf.category) categories.push(core.canonicalCategory(mf.category));
          const sampleLikes = Number(mf.likeCount);
          const sampleViews = Number(vd.viewCount);
          if (Number.isFinite(sampleLikes) && Number.isFinite(sampleViews) && sampleLikes > 0 && sampleViews >= 100) {
            likeRates.push(sampleLikes / sampleViews);
          }

          const formats =
            pr && pr.streamingData && Array.isArray(pr.streamingData.adaptiveFormats)
              ? pr.streamingData.adaptiveFormats
              : [];
          for (const f of formats) {
            const at = f && f.audioTrack;
            if (at && (at.isAutoDubbed === true || /auto[- ]?dub|dubbing/i.test(String(at.displayName || "")))) {
              hasAutoDubbing = true;
            }
          }
          const audioLang = core.pickOriginalAudioLang(formats);

          const tracks =
            pr &&
            pr.captions &&
            pr.captions.playerCaptionsTracklistRenderer &&
            Array.isArray(pr.captions.playerCaptionsTracklistRenderer.captionTracks)
              ? pr.captions.playerCaptionsTracklistRenderer.captionTracks
              : [];
          const asrLangs = [];
          let captionLang = null;
          for (const tr of tracks) {
            if (!tr || !tr.languageCode) continue;
            if (tr.kind === "asr") asrLangs.push(String(tr.languageCode));
            else if (!captionLang) captionLang = String(tr.languageCode);
          }

          const mkt = core.detectVideoMarket({
            defaultLanguage: mf.defaultAudioLanguage || vd.defaultAudioLanguage || mf.defaultLanguage || null,
            audioLang,
            asrLang: asrLangs[0] || null,
            asrLangs,
            captionLang,
            title: vd.title || "",
            description: vd.shortDescription || "",
            fallbackCountry: (ytcfgGet("GL") || "PL").toUpperCase(),
          });
          if (mkt && mkt.country) countries.push(mkt.country);
        }

        const category = mostFrequent(categories) || null;
        const country = mostFrequent(countries) || (ytcfgGet("GL") || "PL").toUpperCase();
        likeRates.sort((a, b) => a - b);
        const likeRate = likeRates.length ? likeRates[likeRates.length >> 1] : null;
        const c = core.revenueConfig();
        const cpmPln = c.cpmPlnByCountry[country] != null ? c.cpmPlnByCountry[country] : c.cpmPlnByCountry._default;
        const nicheFactor = c.nicheFactor[category] != null ? c.nicheFactor[category] : c.nicheFactor.default;

        const truncation = {
          videos: truncatedVideos ? { maxAgeHours: oldestVideoAge } : null,
          streams: truncatedStreams ? { maxAgeHours: oldestStreamAge } : null,
          shorts:
            truncatedShorts && lastShortProbeMs != null
              ? { coveredDays: Math.max(1, (nowMs - lastShortProbeMs) / (24 * 3600 * 1000)) }
              : null,
        };

        const summary = core.summarizeChannelAudit({
          videos,
          streams,
          shorts,
          truncation,
          category,
          country,
          likeRate,
          nowMs,
        });

        const payload = {
          channelId,
          channelTitle: ident.channelTitle || this.#channelKey || "",
          savedAt: Date.now(),
          requests: reqCount,
          category,
          country,
          cpmPln,
          nicheFactor,
          likeRate,
          hasAutoDubbing,
          hasMemberships: ident.hasMembershipBtn,
          truncatedVideos,
          truncatedStreams,
          truncatedShorts,
          partialWarning,
          summary,
        };

        if (this.#channelKey !== runKey) return;
        this.#result = payload;
        this.#running = false;
        this.#abort = null;
        this.#syncOpenState();
        this.#renderResult();
        writeCache(channelId, payload);
      } catch (err) {
        if (err && err.name === "AbortError") return;
        this.#running = false;
        this.#abort = null;
        this.#syncOpenState();
        if (videos.length > 0 || streams.length > 0) {
          // Graceful degradation: show partial results if we already fetched videos.
          const country = (ytcfgGet("GL") || "PL").toUpperCase();
          const c = core.revenueConfig();
          const cpmPln = c.cpmPlnByCountry[country] != null ? c.cpmPlnByCountry[country] : c.cpmPlnByCountry._default;
          this.#result = {
            channelId: this.#channelId,
            channelTitle: ident.channelTitle || "",
            savedAt: Date.now(),
            requests: reqCount,
            category: null,
            country,
            cpmPln,
            nicheFactor: 1.0,
            hasAutoDubbing: false,
            hasMemberships: ident.hasMembershipBtn,
            truncatedVideos: true,
            truncatedShorts: true,
            partialWarning: `Wynik częściowy (${err.message || "limit zapytań"}).`,
            summary: core.summarizeChannelAudit({ videos, streams, shorts, country, nowMs }),
          };
          this.#renderResult();
        } else {
          this.#renderMessage(`Nie udało się pobrać danych kanału: ${err && err.message ? err.message : "błąd sieci"}.`, true);
        }
      }
    }

    #renderResult() {
      if (!this.#panelEl || !this.#result) return;
      const r = this.#result;
      const s = r.summary;
      const months = Array.isArray(s.months) ? s.months : [];

      const low = s.total.low;
      const high = s.total.high;
      const mid = Number.isFinite(s.total.revenue) ? s.total.revenue : Math.sqrt(Math.max(0, low * high));
      const moMid = mid / 12;

      const trendIcons = { rising: "↗", falling: "↘", mixed: "〰", insufficient: "·" };
      const trendIcon = trendIcons[s.trend.status] || "·";

      const monthRevs = months.map((m) =>
        Number.isFinite(m.revenueMid)
          ? Math.max(0, m.revenueMid)
          : Number.isFinite(m.low) && Number.isFinite(m.high)
          ? Math.sqrt(Math.max(0, m.low * m.high))
          : 0
      );
      const maxRev = Math.max(0, ...monthRevs);
      const avgRev = monthRevs.length ? monthRevs.reduce((acc, v) => acc + v, 0) / monthRevs.length : 0;
      const scale = computeNiceScale(maxRev);

      let chartBody;
      if (maxRev <= 0 || months.length === 0) {
        chartBody = h(
          "div",
          { className: "ytcal-ca-chart-empty" },
          "Brak długich filmów z ostatnich 12 mies. — wykres miesięczny pokazuje przychód z długich publikacji."
        );
      } else {
        const yTicks = scale.ticks.map((val) => {
          const pct = (val / scale.max) * 100;
          return h(
            "span",
            { className: "ytcal-ca-ytick", style: `bottom:${pct.toFixed(2)}%` },
            formatPlnAxis(val)
          );
        });

        const gridLines = scale.ticks.map((val) => {
          const pct = (val / scale.max) * 100;
          return h("div", {
            className: "ytcal-ca-gridline" + (val === 0 ? " is-zero" : ""),
            style: `bottom:${pct.toFixed(2)}%`,
          });
        });

        const barCols = months.map((m, idx) => {
          const rev = monthRevs[idx];
          const barPct = rev > 0 ? Math.min(100, (rev / scale.max) * 100) : 0;
          const isYearStart = idx > 0 && m.year !== months[idx - 1].year;
          const isEst = Boolean(m.estimated);
          const tip =
            m.videos > 0
              ? `${m.label} ${m.year}${isEst ? " (estymacja)" : ""}: ~${formatPlnCompact(rev)} zł (${formatPlnCompact(m.low)}–${formatPlnCompact(m.high)} zł) · ${formatViewsCompact(m.views)} wyśw. · ${formatFilmCount(m.videos)}`
              : `${m.label} ${m.year}: brak nowych długich filmów`;

          const colCls =
            "ytcal-ca-col" +
            (isYearStart ? " is-year-start" : "") +
            (isEst ? " is-estimated" : "") +
            (rev <= 0 ? " is-empty" : "");

          return h(
            "div",
            { className: colCls, title: tip, tabindex: "0", "aria-label": tip },
            rev > 0
              ? h(
                  "span",
                  {
                    className: "ytcal-ca-bar-val",
                    style: `bottom:max(calc(${barPct.toFixed(2)}% + 4px), 6px)`,
                  },
                  formatPlnShort(rev)
                )
              : null,
            rev > 0
              ? h("div", { className: "ytcal-ca-bar", style: `height:${barPct.toFixed(2)}%` })
              : null
          );
        });

        const xCols = months.map((m, idx) => {
          const isYearStart = idx > 0 && m.year !== months[idx - 1].year;
          const showYear = idx === 0 || isYearStart;
          return h(
            "div",
            { className: "ytcal-ca-xcol" + (isYearStart ? " is-year-start" : "") },
            h("span", { className: "ytcal-ca-xmonth" }, m.label),
            h("span", { className: "ytcal-ca-xyear" }, showYear ? String(m.year) : "")
          );
        });

        const avgPct = avgRev > 0 && scale.max > 0 ? Math.min(100, (avgRev / scale.max) * 100) : 0;
        const avgLine =
          avgRev > 0 && scale.max > 0
            ? h(
                "div",
                {
                  className: "ytcal-ca-avgline" + (avgPct > 86 ? " is-below" : ""),
                  style: `bottom:${avgPct.toFixed(2)}%`,
                  "aria-hidden": "true",
                },
                h("span", { className: "ytcal-ca-avglabel" }, `Śr. ${formatPlnShort(avgRev)}`)
              )
            : null;

        chartBody = h(
          "div",
          { className: "ytcal-ca-chart-scroll" },
          h(
            "div",
            {
              className: "ytcal-ca-chart-grid",
              role: "figure",
              "aria-label": "Wykres szacowanych zarobków miesięcznych w złotych za ostatnie 12 miesięcy",
            },
            h("div", { className: "ytcal-ca-yunit" }, "zł / mies."),
            h("div", { className: "ytcal-ca-top-spacer" }),
            h("div", { className: "ytcal-ca-yaxis", "aria-hidden": "true" }, ...yTicks),
            h(
              "div",
              { className: "ytcal-ca-plot" },
              h("div", { className: "ytcal-ca-gridlines", "aria-hidden": "true" }, ...gridLines),
              h("div", { className: "ytcal-ca-bars" }, ...barCols),
              avgLine
            ),
            h("div", { className: "ytcal-ca-xcorner" }),
            h("div", { className: "ytcal-ca-xaxis" }, ...xCols)
          )
        );
      }

      const metaTags = [
        h("span", { className: "ytcal-ca-pill" }, `${r.country} · ${r.cpmPln} zł CPM`),
        r.category
          ? h("span", { className: "ytcal-ca-pill" }, `${r.category} ×${r.nicheFactor}`)
          : null,
        Number.isFinite(r.likeRate) && r.likeRate > 0
          ? h(
              "span",
              {
                className: "ytcal-ca-pill",
                title: "Średni stosunek polubień do wyświetleń (koryguje estymowaną retencję)",
              },
              `ER ${(r.likeRate * 100).toFixed(1).replace(".", ",")}%`
            )
          : null,
        r.hasAutoDubbing
          ? h(
              "span",
              {
                className: "ytcal-ca-pill is-warn",
                title: "Wykryto YouTube Auto-Dubbing — część odsłon może pochodzić z rynków zagranicznych o innym CPM",
              },
              "Auto-Dubbing"
            )
          : null,
        r.hasMemberships
          ? h(
              "span",
              {
                className: "ytcal-ca-pill is-info",
                title: "Kanał ma aktywny przycisk Wesprzyj (przychód z członkostw jest ponad AdSense)",
              },
              "+ Wesprzyj"
            )
          : null,
      ];

      const hasEstMonths = Boolean(s.hasEstimatedMonths || months.some((m) => m.estimated));
      const warnings = [];
      if (hasEstMonths || r.truncatedVideos || r.truncatedStreams || r.truncatedShorts) {
        warnings.push(
          "Duży kanał — pobrano najnowsze publikacje, a starsze miesiące (szare słupki) oszacowano matematycznie."
        );
      }
      if (r.partialWarning) warnings.push(r.partialWarning);

      const inner = h(
        "div",
        { className: "ytcal-ca-inner" },
        h(
          "div",
          { className: "ytcal-ca-top" },
          h(
            "div",
            { className: "ytcal-ca-title-wrap" },
            h("span", { className: "ytcal-ca-heading" }, "Szacowane zarobki · 12 mies."),
            ...metaTags
          ),
          h(
            "div",
            { className: "ytcal-ca-controls" },
            h("span", { className: "ytcal-ca-updated" }, formatAgeAgo(r.savedAt)),
            h(
              "button",
              {
                type: "button",
                className: "ytcal-ca-btn-subtle",
                onClick: () => this.#runAudit(true),
              },
              "Odśwież"
            ),
            h(
              "button",
              {
                type: "button",
                className: "ytcal-ca-btn-subtle",
                "aria-label": "Zwiń analizę",
                onClick: () => {
                  this.#open = false;
                  this.#syncOpenState();
                },
              },
              "✕"
            )
          )
        ),

        warnings.length
          ? h("div", { className: "ytcal-ca-notice" }, warnings.join(" "))
          : null,

        // Compact 2-line revenue summary
        h(
          "div",
          { className: "ytcal-ca-money-compact" },
          h(
            "div",
            { className: "ytcal-ca-money-line1" },
            h(
              "span",
              { className: "ytcal-ca-money-big" },
              `~${formatPlnCompact(mid)} zł`,
              h("span", { className: "ytcal-ca-money-unit" }, " / rok")
            ),
            h(
              "span",
              { className: "ytcal-ca-money-mo" },
              `(${formatPlnCompact(low)} – ${formatPlnCompact(high)} zł · ~${formatPlnCompact(moMid)} zł / mies.)`
            )
          ),
          h(
            "div",
            { className: "ytcal-ca-money-line2" },
            h(
              "span",
              null,
              `Długie (${s.long.count} · ${formatViewsCompact(s.long.views)} wyśw.): `,
              h("b", null, `~${formatPlnCompact(s.long.low)}–${formatPlnCompact(s.long.high)} zł`)
            ),
            s.streams && s.streams.count > 0
              ? h(
                  "span",
                  null,
                  `Transmisje (${s.streams.count} · ${formatViewsCompact(s.streams.views)} wyśw.): `,
                  h("b", null, `~${formatPlnCompact(s.streams.low)}–${formatPlnCompact(s.streams.high)} zł`)
                )
              : null,
            s.shorts.count > 0
              ? h(
                  "span",
                  null,
                  `Shorts (${s.shorts.count} · ${formatViewsCompact(s.shorts.views)} wyśw.): `,
                  h("b", null, `~${formatPlnCompact(s.shorts.low)}–${formatPlnCompact(s.shorts.high)} zł`)
                )
              : h("span", null, "Shorts: brak w ostatnich 12 mies.")
          )
        ),

        // 12-month vertical bar chart (monthly revenue in PLN)
        h(
          "div",
          { className: "ytcal-ca-msection" },
          h(
            "div",
            { className: "ytcal-ca-qsection-head" },
            h(
              "div",
              { className: "ytcal-ca-mhead-left" },
              h(
                "span",
                { className: "ytcal-ca-card-label" },
                s.streams && s.streams.count > 0
                  ? "Szacowane zarobki miesięcznie (filmy i transmisje)"
                  : "Szacowane zarobki miesięcznie (długie filmy)"
              ),
              h(
                "span",
                { className: `ytcal-ca-trend-badge is-${s.trend.status}` },
                `${trendIcon} ${s.trend.verdictLabel}`
              )
            ),
            h(
              "span",
              { className: "ytcal-ca-qnote" },
              `${formatFilmCount(s.long.count + (s.streams ? s.streams.count : 0))} · ${formatViewsCompact(s.long.views + (s.streams ? s.streams.views : 0))} wyśw.`
            )
          ),
          chartBody
        ),

        h(
          "div",
          { className: "ytcal-ca-foot" },
          avgRev > 0
            ? h(
                "span",
                { className: "ytcal-ca-foot-avg" },
                h("span", { className: "ytcal-ca-avgswatch", "aria-hidden": "true" }),
                `Śr. ~${formatPlnCompact(avgRev)} zł/mies.`
              )
            : null,
          hasEstMonths
            ? h(
                "span",
                { className: "ytcal-ca-foot-est" },
                h("span", { className: "ytcal-ca-estswatch", "aria-hidden": "true" }),
                "Estymowane"
              )
            : null,
          h(
            "span",
            null,
            "Szacunek brutto z reklam i YT Premium na podstawie publikacji z ostatnich 12 mies. (bez współprac sponsorskich)."
          )
        )
      );

      this.#panelEl.replaceChildren(inner);
    }
  };
})();
