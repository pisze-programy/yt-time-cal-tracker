// quality-filter.js — blurs tiles whose verdict is filtered out and provides reveal/dismiss actions.
// Uses the same core.analyze verdict as the badge, so blur and badge can never disagree.
// The floating bottom chip bar (always visible across YouTube, hidden in fullscreen)
// toggles blur per verdict; default blurs Low.
(function () {
  "use strict";

  const YTCAL = (window.YTCAL = window.YTCAL || {});

  const VERDICTS = ["Low", "Weak", "Average", "Good", "Strong", "Excellent", "Top", "Suspicious"];
  const BAND = {
    Low: "low",
    Weak: "weak",
    Average: "average",
    Good: "good",
    Strong: "strong",
    Excellent: "excellent",
    Top: "top",
    Suspicious: "suspicious",
  };

  function verdictFilterOn() {
    return !window.YTCAL_FEATURES || window.YTCAL_FEATURES.verdictFilter !== false;
  }

  function blurPlaylistsOn() {
    return !window.YTCAL_FEATURES || window.YTCAL_FEATURES.blurPlaylists !== false;
  }

  function blurShortsOn() {
    return !window.YTCAL_FEATURES || window.YTCAL_FEATURES.blurShorts !== false;
  }

  function isPlaylistsPage() {
    return typeof location !== "undefined" && /\/playlists\/?$/i.test(location.pathname || "");
  }

  function blurWatchedOn() {
    return !window.YTCAL_FEATURES || window.YTCAL_FEATURES.blurWatched !== false;
  }

  function watchedMinPercent() {
    const raw = window.YTCAL_FEATURES && window.YTCAL_FEATURES.watchedMinPercent;
    return typeof raw === "number" && Number.isFinite(raw) ? raw : 80;
  }

  function isHistoryPage() {
    return (
      typeof location !== "undefined" &&
      /^\/feed\/(?:history|you|library)(?:\/|$)/i.test(location.pathname || "")
    );
  }

  function defaultHidden() {
    const f = window.YTCAL_FEATURES || {};
    return Array.isArray(f.verdictHiddenByDefault) ? f.verdictHiddenByDefault.slice() : ["Low"];
  }

  // Pure predicate (unit-tested): is this verdict currently blurred?
  function shouldBlurVerdict(verdict, hidden) {
    return (hidden || []).indexOf(verdict) !== -1;
  }

  // Persisted across reloads and tabs (same origin). Falls back to the flag
  // default when nothing is stored yet or storage is unavailable.
  const STORE_KEY = "ytcal.verdictHidden";
  function loadHidden() {
    try {
      const raw = window.localStorage.getItem(STORE_KEY);
      if (raw == null) return defaultHidden();
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return defaultHidden();
      const known = arr.filter((v) => VERDICTS.indexOf(v) !== -1);
      return known.length || arr.length === 0 ? known : defaultHidden();
    } catch (_) {
      return defaultHidden();
    }
  }
  function saveHidden(hidden) {
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(Array.from(hidden)));
    } catch (_) {}
  }

  YTCAL.VERDICT_CHIPS = VERDICTS;
  YTCAL.verdictShouldBlur = shouldBlurVerdict;

  const REVEAL_PATH =
    "M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z";
  const DISMISS_PATH =
    "M12 1C5.925 1 1 5.925 1 12s4.925 11 11 11 11-4.925 11-11S18.075 1 12 1Zm0 2a9 9 0 018.246 12.605L4.755 6.661A8.99 8.99 0 0112 3ZM3.754 8.393l15.491 8.944A9 9 0 013.754 8.393Z";

  function createSvg(pathD) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", pathD);
    svg.appendChild(path);
    return svg;
  }

  YTCAL.QualityFilterFeature = class extends YTCAL.TileFeature {
    #revealed = new Set();
    #revealedSections = new WeakSet();
    #hidden = new Set(loadHidden());
    #bar = null;
    #listenersBound = false;

    #isHidden(verdict) {
      if (!verdictFilterOn()) return verdict === "Low";
      return this.#hidden.has(verdict);
    }

    #scan = YTCAL.createTileScanner({
      // Intact check: when blurred, the overlay and action buttons must be present.
      shouldSkip: (el) =>
        el.classList.contains("ytcal-low-quality") && !!el.querySelector(".ytcal-actions"),
      handle: (el, meta) => {
        this.#applyToTile(el, meta);
      },
    });

    constructor() {
      super("qualityFilter");
    }

    scan(ctx) {
      this.#scan(ctx);
      this.#scanShortsShelves();
      this.#ensureBar();
    }

    // --- unified floating bottom verdict chip bar ---

    #isFullscreen() {
      return Boolean(
        document.fullscreenElement ||
          document.webkitFullscreenElement ||
          document.querySelector(
            "ytd-watch-flexy[fullscreen], ytd-app[fullscreen], .html5-video-player.ytp-fullscreen"
          )
      );
    }

    #syncFullscreen() {
      if (!this.#bar) return;
      const fs = this.#isFullscreen();
      if (this.#bar.hidden !== fs) this.#bar.hidden = fs;
    }

    #ensureBar() {
      const show = this.enabled && verdictFilterOn();
      const existing = this.#bar && document.contains(this.#bar)
        ? this.#bar
        : document.querySelector(".ytcal-filter-bar");
      if (!show) {
        if (existing) existing.remove();
        this.#bar = null;
        return;
      }
      if (!document.body) return;

      if (existing) {
        if (this.#bar !== existing) {
          this.#bar = existing;
          this.#syncBar();
        }
        this.#syncFullscreen();
        return;
      }

      const bar = document.createElement("div");
      bar.className = "ytcal-filter-bar";
      bar.setAttribute("role", "toolbar");
      bar.setAttribute("aria-label", "Filtr werdyktów");
      for (const v of VERDICTS) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `ytcal-filter-chip ytcal-band-${BAND[v]}`;
        b.dataset.verdict = v;
        const chipName = document.createElement("span");
        chipName.className = "ytcal-chip-name";
        chipName.textContent = v;
        b.appendChild(chipName);
        b.setAttribute("aria-pressed", String(!this.#hidden.has(v)));
        b.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.#toggle(v);
        });
        bar.appendChild(b);
      }

      document.body.appendChild(bar);
      this.#bar = bar;
      this.#syncBar();
      this.#syncFullscreen();

      if (!this.#listenersBound) {
        this.#listenersBound = true;
        const onFs = () => this.#syncFullscreen();
        document.addEventListener("fullscreenchange", onFs);
        document.addEventListener("webkitfullscreenchange", onFs);
        window.addEventListener("storage", (e) => {
          if (e.key === STORE_KEY) {
            this.#hidden = new Set(loadHidden());
            this.#syncBar();
            this.#applyToAll();
          }
        });
      }
    }

    #syncBar() {
      if (!this.#bar) return;
      for (const b of this.#bar.querySelectorAll(".ytcal-filter-chip")) {
        const v = b.dataset.verdict;
        const active = !this.#hidden.has(v);
        b.setAttribute("aria-pressed", String(active));
        b.title = active
          ? `${v}: widoczne — kliknij, aby ukrywać (blur)`
          : `${v}: ukrywane (blur) — kliknij, aby pokazywać`;
      }
    }

    #toggle(verdict) {
      if (this.#hidden.has(verdict)) this.#hidden.delete(verdict);
      else this.#hidden.add(verdict);
      saveHidden(this.#hidden);
      this.#syncBar();
      this.#applyToAll();
    }

    #tileKey(el) {
      const core = YTCAL.core;
      return typeof core.getTileId === "function" ? core.getTileId(el) : core.getVideoId(el);
    }

    #clearBlur(el) {
      el.classList.remove("ytcal-low-quality");
      delete el.dataset.ytcalReason;
      if (el.style && typeof el.style.removeProperty === "function") {
        el.style.removeProperty("--ytcal-watched-pct");
      }
      const overlay = el.querySelector(".ytcal-overlay");
      if (overlay) overlay.remove();
      const actions = el.querySelector(".ytcal-actions");
      if (actions) actions.remove();
    }

    #applyToTile(el, meta) {
      const core = YTCAL.core;
      const isPlaylist = typeof core.isPlaylist === "function" && core.isPlaylist(el);
      const id = this.#tileKey(el);

      // If YouTube recycled a previously dismissed tile node for a new video/playlist, unhide it.
      if (el.dataset.ytcalDismissedId && el.dataset.ytcalDismissedId !== (id || "")) {
        delete el.dataset.ytcalDismissedId;
        if (el.style.display === "none") el.style.display = "";
      }

      el.classList.toggle("ytcal-revealed", Boolean(id && this.#revealed.has(id)));

      if (isPlaylist) {
        delete el.dataset.ytcalVerdict;
        if (el.style && typeof el.style.removeProperty === "function") {
          el.style.removeProperty("--ytcal-watched-pct");
        }
        if (blurPlaylistsOn() && !isPlaylistsPage()) {
          el.dataset.ytcalReason = "playlist";
          el.classList.add("ytcal-low-quality");
          if (!el.querySelector(".ytcal-actions")) {
            this.#renderActions(el);
          }
        } else {
          this.#clearBlur(el);
        }
        return;
      }

      const watchedPct =
        typeof core.getWatchedPercent === "function" ? core.getWatchedPercent(el) : null;
      const watchedHidden =
        blurWatchedOn() &&
        !isHistoryPage() &&
        watchedPct != null &&
        watchedPct >= watchedMinPercent();

      let verdictHidden = false;
      if (meta.views != null) {
        const a = core.analyze({
          views: meta.views,
          ageHours: meta.ageHours,
          durationSec: meta.durationSec,
        });
        if (a) {
          el.dataset.ytcalVerdict = a.verdict;
          verdictHidden = this.#isHidden(a.verdict);
        } else {
          delete el.dataset.ytcalVerdict;
        }
      } else {
        delete el.dataset.ytcalVerdict;
      }

      if (watchedHidden || verdictHidden) {
        if (watchedHidden) {
          el.dataset.ytcalReason = "watched";
          if (el.style && typeof el.style.setProperty === "function") {
            el.style.setProperty("--ytcal-watched-pct", `${watchedPct}%`);
          }
        } else {
          delete el.dataset.ytcalReason;
          if (el.style && typeof el.style.removeProperty === "function") {
            el.style.removeProperty("--ytcal-watched-pct");
          }
        }
        el.classList.add("ytcal-low-quality");
        if (!el.querySelector(".ytcal-actions")) {
          this.#renderActions(el);
        }
      } else {
        this.#clearBlur(el);
      }
    }

    // Bypass the scanner throttle: a chip toggle applies immediately to every tile.
    #applyToAll() {
      const core = YTCAL.core;
      for (const el of core.findItems()) {
        if (!core.isOutermost(el) || core.isShort(el)) continue;
        const meta = core.extractMetadata(el);
        this.#applyToTile(el, meta);
      }
    }

    #shortsSectionKey(el) {
      const vid = YTCAL.core.getVideoId(el);
      return vid ? `shorts:${vid}` : null;
    }

    #scanShortsShelves() {
      if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return;
      const core = YTCAL.core;
      const sections = document.querySelectorAll('ytd-rich-section-renderer[page-subtype="home"]');
      for (const el of sections) {
        const isShorts = typeof core.isShortsSection === "function" && core.isShortsSection(el);
        const key = isShorts ? this.#shortsSectionKey(el) : null;

        if (el.dataset.ytcalDismissedId && el.dataset.ytcalDismissedId !== (key || "")) {
          delete el.dataset.ytcalDismissedId;
          if (el.style && el.style.display === "none") el.style.display = "";
        }

        if (!isShorts || !blurShortsOn()) {
          if (el.dataset.ytcalReason === "shorts") {
            this.#clearBlur(el);
            el.classList.remove("ytcal-revealed");
            this.#revealedSections.delete(el);
          }
          continue;
        }

        const revealed = Boolean((key && this.#revealed.has(key)) || this.#revealedSections.has(el));
        el.classList.toggle("ytcal-revealed", revealed);
        el.dataset.ytcalReason = "shorts";
        el.classList.add("ytcal-low-quality");
        if (!el.querySelector(".ytcal-actions")) {
          this.#renderActions(el, {
            dismissLabel: "Hide",
            onReveal: () => {
              const k = this.#shortsSectionKey(el);
              el.classList.add("ytcal-revealed");
              if (k) this.#revealed.add(k);
              else this.#revealedSections.add(el);
            },
            onDismiss: () => {
              const k = this.#shortsSectionKey(el);
              el.dataset.ytcalDismissedId = k || "__shorts__";
              el.style.display = "none";
              if (k) this.#revealed.delete(k);
              this.#revealedSections.delete(el);
            },
          });
        }
      }
    }

    #renderActions(el, { dismissLabel = "Not interested", onReveal, onDismiss } = {}) {
      if (el.querySelector(".ytcal-actions")) return;

      const handleReveal = () => {
        if (onReveal) onReveal();
        else this.#reveal(el, this.#tileKey(el));
      };
      const handleDismiss = (btn) => {
        if (onDismiss) onDismiss(btn);
        else this.#dismiss(el, this.#tileKey(el), btn);
      };

      const overlay = document.createElement("div");
      overlay.className = "ytcal-overlay";
      overlay.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        handleReveal();
      });

      const actions = document.createElement("div");
      actions.className = "ytcal-actions";

      const revealBtn = document.createElement("button");
      revealBtn.className = "ytcal-btn ytcal-reveal";
      revealBtn.title = "Reveal";
      revealBtn.setAttribute("aria-label", "Reveal");
      revealBtn.appendChild(createSvg(REVEAL_PATH));
      revealBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        handleReveal();
      });

      const dismissBtn = document.createElement("button");
      dismissBtn.className = "ytcal-btn ytcal-dismiss";
      dismissBtn.title = dismissLabel;
      dismissBtn.setAttribute("aria-label", dismissLabel);
      dismissBtn.appendChild(createSvg(DISMISS_PATH));
      dismissBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        handleDismiss(e.currentTarget);
      });

      actions.append(revealBtn, dismissBtn);

      el.appendChild(overlay);
      el.appendChild(actions);
    }

    #reveal(el, id) {
      el.classList.add("ytcal-revealed");
      if (id) this.#revealed.add(id);
    }

    async #dismiss(el, id, btn) {
      const core = YTCAL.core;
      const feedbackId =
        (typeof core.isPlaylist === "function" &&
        core.isPlaylist(el) &&
        typeof core.getPlaylistId === "function"
          ? core.getPlaylistId(el)
          : null) || core.getVideoId(el);
      try {
        if (btn) btn.disabled = true;
        await YTCAL.feedback.sendNotInterested(el, feedbackId);
      } catch (err) {
        YTCAL.core.warn("dismiss failed", err);
      }
      el.dataset.ytcalDismissedId = id || "__unknown__";
      el.style.display = "none";
      if (id) this.#revealed.delete(id);
    }
  };
})();
