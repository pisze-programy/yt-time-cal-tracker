// Run: node tests/algorithm.test.js
const fs = require("fs");
const path = require("path");

global.window = global;
window.YTCAL_FEATURES = {
  thresholds: {
    commentWeight: 1,
    minViewsForScore: 100,
    lowQualityMaxViews: 100,
    lowQualityMinAgeHours: 6,
    lowQualityMinVph: 100,
    lowQualityOldHours: 48,
    lowQualityMaxViewsOld: 1000,
    lowQualityMaxEngagement: 0.002,
    priorViews: 30,
    priorHours: 3,
    durationWeight: 0.25,
    durationNeutralMin: 8,
  },
};
window.ytInitialData = null;

eval(fs.readFileSync(path.join(__dirname, "..", "content", "core.js"), "utf8"));

const c = window.YTCAL.core;
const T = window.YTCAL_FEATURES.thresholds;

let pass = 0;
let fail = 0;
function eq(actual, expected, msg) {
  if (actual === expected) pass++;
  else {
    fail++;
    console.error(`FAIL ${msg}: got ${actual}, want ${expected}`);
  }
}
function ok(cond, msg) {
  if (cond) pass++;
  else {
    fail++;
    console.error(`FAIL ${msg}`);
  }
}

// --- localized number parsing (input from YouTube UI, PL + EN) ---
eq(c.parseLocalizedNumber("71 tys."), 71000, "71 tys.");
eq(c.parseLocalizedNumber("2,42 tys."), 2420, "2,42 tys.");
eq(c.parseLocalizedNumber("27 597"), 27597, "27 597");
eq(c.parseLocalizedNumber("1.2M"), 1200000, "1.2M");
eq(c.parseLocalizedNumber("3,4 mln"), 3400000, "3,4 mln");
eq(c.parseLocalizedNumber("84 tysiące wyświetleń"), 84000, "84 tysiące wyświetleń");
eq(c.parseLocalizedNumber("71 tysięcy wyświetleń"), 71000, "71 tysięcy wyświetleń");
eq(c.parseLocalizedNumber("2 miliony wyświetleń"), 2000000, "2 miliony");
eq(c.parseLocalizedNumber("1 234 komentarzy"), 1234, "1 234 komentarzy (no false scale)");
eq(c.parseLocalizedNumber("101 tysięcy wyświetleń"), 101000, "101 tysięcy");
eq(c.parseAgeHours("11 miesięcy temu"), 7920, "11 miesięcy");

// --- metadata row classification (never treat a channel name as views) ---
ok(c.isViewsLabel("49 tysięcy wyświetleń"), "views label PL");
ok(c.isViewsLabel("1.2M views"), "views label EN");
ok(!c.isViewsLabel("Daniel Dalen"), "channel name is not a views label");
ok(!c.isViewsLabel("Zweryfikowano"), "verified badge is not a views label");
ok(c.isAgeLabel("1 dzień temu"), "age label PL");
ok(!c.isAgeLabel("Daniel Dalen"), "channel name is not an age label");
eq(c.parseLocalizedNumber(""), null, "empty -> null");

// A long digit run (e.g. a garbage page value) must not overflow into a huge float.
const junkViews =
  "1 234 567 890 123 456 800 " + Array(42).fill("000").join(" ") + " wyświetleń";
eq(c.parseLocalizedNumber("123456789012345678901234567890"), null, "absurd count -> null");
eq(c.extractViews(junkViews), null, "absurd views text -> null");
eq(c.analyze({ views: 1.2345678901234568e144, ageHours: 1 }), null, "absurd views -> no analysis");

// --- metadata row: views fallback when the aria lacks a views keyword ---
eq(
  c.rowViewsText(["Daniel Dalen", "Zweryfikowano", "17", "1 dzień temu"]),
  "17",
  "views = numeric label before the age"
);
eq(
  c.rowViewsText(["Szewczyk Travel", "101 tysięcy wyświetleń", "11 miesięcy temu"]),
  "101 tysięcy wyświetleń",
  "views = explicit views keyword"
);
eq(c.rowViewsText(["Some Channel", "1 dzień temu"]), null, "no views label -> null");

// --- age parsing ---
eq(c.parseAgeHours("7 godz. temu"), 7, "7 godz.");
eq(c.parseAgeHours("1 dzień temu"), 24, "1 dzień");
eq(c.parseAgeHours("2 tyg. temu"), 336, "2 tyg.");
eq(c.parseAgeHours("3 mies. temu"), 2160, "3 mies.");
eq(c.parseAgeHours("45 min temu"), 0.75, "45 min");
ok(c.parseAgeHours("przed chwilą") < 0.02, "just now ~0");

// --- watch page: view extraction and absolute date parsing ---
eq(c.extractViews("105 tys. wyświetleń  1 dzień temu"), 105000, "extractViews info row");
eq(c.extractViews("105 456 wyświetleń • Data premiery: 3 paź 2026"), 105456, "extractViews tooltip exact");
eq(c.extractViews("1.2M views"), 1200000, "extractViews EN");
eq(c.extractViews("1 dzień temu"), null, "extractViews: no views -> null");
eq(c.parseMonthDate("1 dzień temu"), null, "relative date -> null");
const d = c.parseMonthDate("3 paź 2026");
ok(
  d instanceof Date && d.getUTCFullYear() === 2026 && d.getUTCMonth() === 9 && d.getUTCDate() === 3,
  "parseMonthDate PL"
);

// --- duration parsing / length adjustment ---
eq(c.parseDurationSec("1:00:24"), 3624, "duration clock H:MM:SS");
eq(c.parseDurationSec("6:03"), 363, "duration clock M:SS");
eq(c.parseDurationSec("1 godzina i 24 sekundy"), 3624, "duration aria PL hours");
eq(c.parseDurationSec("28 minut i 16 sekund"), 1696, "duration aria PL minutes");
eq(c.formatDurationSec(3624), "1:00:24", "format duration");
const shortVid = c.analyze({ views: 10000, ageHours: 12, durationSec: 60 });
const longVid = c.analyze({ views: 10000, ageHours: 12, durationSec: 3600 });
ok(longVid.score > shortVid.score, `longer video scores higher (${longVid.score.toFixed(1)} > ${shortVid.score.toFixed(1)})`);

// --- Wilson lower bound ---
ok(c.wilsonLowerBound(0, 18) === 0, "0/18 -> 0");
ok(c.wilsonLowerBound(1, 1) < c.wilsonLowerBound(60, 100), "1/1 < 60/100 (small sample)");

// --- low-quality rule ---
ok(!c.isLowQuality({ views: 84000, ageHours: 24, lb: null }, T), "84000/1d NOT low (regression)");
ok(c.isLowQuality({ views: 18, ageHours: 21, lb: null }, T), "18/21h low");
ok(c.isLowQuality({ views: 466, ageHours: 11, lb: null }, T), "466/11h low (velocity floor)");
ok(c.isLowQuality({ views: 1000, ageHours: 24, lb: null }, T), "1000/1d low (42 vph)");
ok(!c.isLowQuality({ views: 3000, ageHours: 24, lb: null }, T), "3000/1d NOT low (125 vph)");
ok(c.isLowQuality({ views: 120, ageHours: 720, lb: null }, T), "120/30d low (total reach)");
ok(!c.isLowQuality({ views: 5000, ageHours: 72, lb: null }, T), "5000/3d NOT low");
ok(!c.isLowQuality({ views: 18, ageHours: 2, lb: null }, T), "18/2h fresh -> NOT low");
ok(c.isLowQuality({ views: 100000, ageHours: 720, lb: 0.0005 }, T), "many views + near-zero ER -> low");

// --- analyze / verdict: the contradiction cases ---

// A: user's sample — high engagement must yield Strong, and engagement label "high"
const A = c.analyze({ views: 9500, likes: 347, comments: 69, ageHours: 120 });
eq(A.verdict, "Strong", "A verdict Strong");
eq(A.labels.engagement, "above average", "A engagement label above average");
ok(Math.abs(A.confidence - 1) < 1e-9, "A confidence 1.0");

// B: same video on a tile (no likes) — reach only (velocity faded for old videos).
const B = c.analyze({ views: 9500, ageHours: 120 });
eq(B.verdict, "Good", "B raster: reach-only -> Good");
ok(Math.abs(B.confidence - 0.65) < 1e-9, "B confidence 0.65 (reach+velocity, engagement unknown)");
eq(B.labels.engagement, "unknown", "B engagement unknown");

// G: old popular video (101k views / 11 months) must not be penalized by lifetime VPH.
const G = c.analyze({ views: 101000, ageHours: 7920 });
ok(G.verdict === "Strong" || G.verdict === "Top", `G old popular not penalized (${G.verdict} ${G.score.toFixed(1)})`);
eq(G.metrics.recent, false, "G old -> velocity not weighted");
eq(G.labels.velocity, "not weighted (old)", "G velocity label");

// C: missing engagement is neutral, not a different weight vector.
// Compare watch with engagement at the baseline against the no-engagement tile.
const Cw = c.analyze({ views: 10000, likes: 230, comments: 27, ageHours: 12 }); // (L+C)/V ~ median ER
const Ct = c.analyze({ views: 10000, ageHours: 12 });
ok(Math.abs(Cw.score - Ct.score) < 3, `C tile/watch agree at typical engagement (${Cw.score.toFixed(1)} vs ${Ct.score.toFixed(1)})`);
eq(Cw.verdict, Ct.verdict, "C verdict agrees");
eq(c.scoreFromZ(0, 0, 0), 50, "score at baseline z=0 is 50");

// D: boosted — must be Suspicious, never "Strong + boosted"
const D = c.analyze({ views: 100000, likes: 280, comments: 20, ageHours: 3 });
eq(D.verdict, "Suspicious", "D verdict Suspicious");
ok(D.verdict !== "Strong", "D never Strong");

// E / F: blur and badge share one decision; "Low" verdict => blur
eq(c.analyze({ views: 466, ageHours: 11 }).verdict, "Low", "E verdict Low");
eq(c.analyze({ views: 120, ageHours: 720 }).verdict, "Low", "F verdict Low");

// Partial engagement: hidden likes + visible comments must NOT falsely trigger Low/Suspicious
const hiddenLikes = c.analyze({ views: 50000, likes: null, comments: 120, ageHours: 24 });
eq(hiddenLikes.metrics.engagementKnown, false, "comments without likes -> engagementKnown false");
ok(
  hiddenLikes.verdict !== "Low" && hiddenLikes.verdict !== "Suspicious",
  `hidden likes not penalized (${hiddenLikes.verdict})`
);

// Long-form duration boost in low-quality rule and smooth 24h-48h transition
const longPodcast = c.analyze({ views: 900, ageHours: 10, durationSec: 90 * 60 });
ok(longPodcast.verdict !== "Low", `90-min podcast with 900 views/10h is not Low (${longPodcast.verdict})`);
ok(!c.isLowQuality({ views: 3500, ageHours: 46 }, T), "3500 views at 46h not killed by 48h cliff");
ok(
  typeof A.subscores === "object" && A.subscores.reach > 50 && A.subscores.engagement > 50,
  "analyze exposes 0-100 subscores"
);

// Monotonicity: a component labeled "high" must raise the aggregate.
const hiEng = c.analyze({ views: 9500, likes: 347, comments: 69, ageHours: 120 });
const loEng = c.analyze({ views: 9500, likes: 5, comments: 0, ageHours: 120 });
ok(hiEng.score > loEng.score, `engagement raises score (${hiEng.score.toFixed(1)} > ${loEng.score.toFixed(1)})`);
const hiReach = c.analyze({ views: 500000, ageHours: 24 });
const loReach = c.analyze({ views: 5000, ageHours: 24 });
ok(hiReach.score > loReach.score, `reach raises score (${hiReach.score.toFixed(1)} > ${loReach.score.toFixed(1)})`);

// --- 7-step bands (fixed score cuts; no feed dependence) ---
eq(c.bandForScore(10), "Low", "band 10 -> Low");
eq(c.bandForScore(30), "Weak", "band 30 -> Weak");
eq(c.bandForScore(45), "Average", "band 45 -> Average");
eq(c.bandForScore(55), "Good", "band 55 -> Good");
eq(c.bandForScore(68), "Strong", "band 68 -> Strong");
eq(c.bandForScore(80), "Excellent", "band 80 -> Excellent");
eq(c.bandForScore(95), "Top", "band 95 -> Top");

// --- guidance targets are ordered (above-average < high) ---
const tg = c.targets();
ok(tg.viewsAbove < tg.viewsHigh, "targets views above < high");
ok(tg.vphAbove < tg.vphHigh, "targets vph above < high");
ok(tg.erAbove < tg.erHigh, "targets er above < high");

// --- determinism: analyze is pure and feed-independent ---
const a1 = c.analyze({ views: 1100000, ageHours: 7 * 30 * 24 });
const a2 = c.analyze({ views: 1100000, ageHours: 7 * 30 * 24 });
eq(a1.verdict, "Excellent", "1.1M/7mo -> Excellent (not Weak)");
eq(a1.score, a2.score, "same input -> same score (deterministic)");

// --- monetization estimate (watch-time anchored; always a range) ---
const R = c.estimateRevenue({ views: 25262, durationSec: 6018, country: "PL" });
ok(!!R, "estimateRevenue returns a result");
ok(R.low < R.revenue && R.revenue < R.high, "estimate is a range around the central value");
ok(Math.abs(R.revenue - Math.sqrt(R.low * R.high)) < 1e-6, "central = geometric mean of the range");
ok(R.avdLowSec < R.avdHighSec, "watch time is a range (casual < engaged)");
ok(R.watchHoursHigh > R.watchHoursLow && R.watchHoursLow > 0, "watch hours span the range");
ok(R.rpmLow <= R.rpm && R.rpm <= R.rpmHigh, "central RPM sits inside the scenario range");
ok(Math.abs((25262 / 1000) * R.rpmLow - R.low) < 1e-6, "rpmLow matches low revenue");
ok(Math.abs((25262 / 1000) * R.rpmHigh - R.high) < 1e-6, "rpmHigh matches high revenue");
ok(R.adsPerView <= R.adsPerViewHigh, "ad slots per view are ordered");

const R2 = c.estimateRevenue({ views: 25262, durationSec: 6018, country: "PL" });
eq(R.revenue, R2.revenue, "estimateRevenue deterministic");

// 8-minute mid-roll eligibility + smooth concave mid-roll curve (no 2x cliff at 8 min)
const under8 = c.estimateRevenue({ views: 100000, durationSec: 479, avgViewDurationSec: 479 });
const at8 = c.estimateRevenue({ views: 100000, durationSec: 480, avgViewDurationSec: 480 });
eq(under8.adsPerView, 1, "<8 min: pre-roll only (adsPerView 1)");
ok(at8.adsPerView > 1 && at8.adsPerView < 2, ">=8 min with 8 min AVD: smooth concave mid-roll");
ok(at8.rpm > under8.rpm, "mid-roll raises RPM");
const justUnder8Avd = c.estimateRevenue({ views: 100000, durationSec: 1128, avgViewDurationSec: 473 });
const justOver8Avd = c.estimateRevenue({ views: 100000, durationSec: 1128, avgViewDurationSec: 487 });
ok(
  justOver8Avd.rpm / justUnder8Avd.rpm < 1.1,
  `no 2x cliff across 8-min AVD boundary (${(justOver8Avd.rpm / justUnder8Avd.rpm).toFixed(3)})`
);

// monotonic in watch time (same views, longer duration/AVD)
const shortV = c.estimateRevenue({ views: 100000, durationSec: 900, avgViewDurationSec: 600 });
const longV = c.estimateRevenue({ views: 100000, durationSec: 3600, avgViewDurationSec: 2400 });
ok(longV.rpm > shortV.rpm, `longer watch time -> higher RPM (${longV.rpm.toFixed(2)} > ${shortV.rpm.toFixed(2)})`);

// measured AVD is more confident than estimated
const meas = c.estimateRevenue({ views: 100000, durationSec: 1200, avgViewDurationSec: 600 });
const est = c.estimateRevenue({ views: 100000, durationSec: 1200 });
eq(meas.avdSource, "measured", "measured AVD tagged");
eq(est.avdSource, "estimated", "estimated AVD tagged");
ok(meas.confidence > est.confidence, "measured AVD -> higher confidence");

// niche scales the rate
const music = c.estimateRevenue({ views: 100000, durationSec: 1200, avgViewDurationSec: 600, category: "Music" });
const news = c.estimateRevenue({ views: 100000, durationSec: 1200, avgViewDurationSec: 600, category: "News & Politics" });
ok(music.rpm < news.rpm, "Music RPM < News RPM");

// category tables cover the full YouTube set and stay in sync
const NICHES = Object.keys(c.REVENUE_DEFAULTS.nicheFactor).filter(
  (k) => k !== "default" && k !== "Finance" && k !== "Business"
);
const RETS = Object.keys(c.REVENUE_DEFAULTS.retentionByNiche).filter((k) => k !== "default");
ok(NICHES.every((k) => RETS.includes(k)), "every CPM category has a retention entry");
const YT_CATEGORIES = [
  "Film & Animation", "Autos & Vehicles", "Music", "Pets & Animals", "Sports",
  "Short Movies", "Travel & Events", "Gaming", "Videoblogging", "People & Blogs",
  "Comedy", "Entertainment", "News & Politics", "Howto & Style", "Education",
  "Science & Technology", "Nonprofits & Activism",
];
ok(YT_CATEGORIES.every((k) => NICHES.includes(k)), "all 17 YouTube categories have a CPM factor");
ok(YT_CATEGORIES.every((k) => RETS.includes(k)), "all 17 YouTube categories have a retention factor");

// category canonicalization (Polish alias -> canonical English)
eq(c.canonicalCategory("Muzyka"), "Music", "PL alias Muzyka -> Music");
eq(c.canonicalCategory("Wiadomości i polityka"), "News & Politics", "PL alias news");
eq(c.canonicalCategory("Music"), "Music", "canonical passthrough");
eq(c.canonicalCategory("Nieznana"), "Nieznana", "unknown category passthrough");
eq(c.canonicalCategory(null), null, "null category -> null");

// unknown country falls back to the default CPM
const zz = c.estimateRevenue({ views: 100000, durationSec: 1200, country: "ZZ" });
const pl = c.estimateRevenue({ views: 100000, durationSec: 1200, country: "PL" });
eq(zz.cpmPln, pl.cpmPln, "unknown country -> _default CPM");

// detectVideoMarket: language / geo detection for non-PL videos
eq(
  c.detectVideoMarket({ asrLang: "en", title: "How to Build a Startup in 2026" }).country,
  "US",
  "ASR en -> US market"
);
eq(
  c.detectVideoMarket({ defaultLanguage: "en-GB", title: "Review" }).country,
  "GB",
  "explicit en-GB -> GB market"
);
eq(
  c.detectVideoMarket({ asrLang: "en", title: "Best Budget Cars in the UK (£5,000)" }).country,
  "GB",
  "ASR en + UK/£ cue -> GB market"
);
eq(
  c.detectVideoMarket({ audioLang: "de.4", title: "Testbericht" }).country,
  "DE",
  "audioTrack de.4 -> DE market"
);
eq(
  c.detectVideoMarket({ title: "Jak zacząć programować i czy warto się uczyć?" }).country,
  "PL",
  "Polish title heuristic -> PL market"
);
eq(
  c.detectVideoMarket({ title: "Why This New CPU Changes Everything for Gamers" }).country,
  "US",
  "English title heuristic -> US market"
);
eq(
  c.detectVideoMarket({ title: "Як працює нова система в Україні" }).country,
  "UA",
  "Ukrainian Cyrillic heuristic -> UA market"
);
eq(
  c.detectVideoMarket({ fallbackCountry: "PL" }).country,
  "PL",
  "empty signals -> viewer fallback"
);

// Auto-dubbing regression tests: never let en-US auto-dub or alphabetical ASR override PL original
eq(
  c.pickOriginalAudioLang([
    { audioTrack: { id: "en-US.10", displayName: "English (US) auto-dubbed", audioIsDefault: true, isAutoDubbed: true } },
    { audioTrack: { id: "pl.4", displayName: "Polish original", audioIsDefault: false } },
  ]),
  "pl.4",
  "pickOriginalAudioLang: skips isAutoDubbed default, selects Polish original"
);
eq(
  c.pickOriginalAudioLang([
    { audioTrack: { id: "en-US.10", displayName: "English (US) auto-dubbed", audioIsDefault: true } },
    { audioTrack: { id: "pl.4", displayName: "Polski (oryginalna)", audioIsDefault: false } },
  ]),
  "pl.4",
  "pickOriginalAudioLang: detects auto-dubbed via displayName even without flag"
);
eq(
  c.pickOriginalAudioLang([
    { audioTrack: { id: "en-US.10", displayName: "English (US) auto-dubbed", audioIsDefault: true, isAutoDubbed: true } },
  ]),
  null,
  "pickOriginalAudioLang: only auto-dubbed track -> null (do not misclassify)"
);
eq(
  c.pickOriginalAudioLang([
    { audioTrack: { id: "de.4", displayName: "German", audioIsDefault: true } },
  ]),
  "de.4",
  "pickOriginalAudioLang: normal single default track -> de.4"
);
eq(
  c.detectVideoMarket({
    asrLangs: ["en", "pl"],
    title: "Ile zarabia kanał podróżniczy na YouTube w 2026 roku?",
  }).country,
  "PL",
  "multilingual ASR [en, pl] + Polish title -> PL market (not alphabetical US)"
);
eq(
  c.detectVideoMarket({
    asrLangs: ["en", "pl"],
    title: "How Much Does a Travel Channel Make on YouTube in 2026?",
  }).country,
  "US",
  "multilingual ASR [en, pl] + English title -> US market"
);
eq(
  c.detectVideoMarket({
    captionLang: "ru",
    title: "Jak wygląda podróż koleją przez całą Polskę i ile to kosztuje?",
  }).country,
  "PL",
  "Polish title beats manual translated RU caption track"
);
eq(
  c.detectVideoMarket({ captionLang: "de", title: "2026" }).country,
  "DE",
  "manual caption fallback still works when title has no language cues"
);
// Regression (IShowSpeed): ".com" social links in English descriptions must NOT trigger Portuguese/BR
eq(
  c.detectVideoMarket({
    title: "THE RETURN TO ASIA - OFFICIAL TRAILER",
    description:
      "tts donations here/ https://streamlabs.com/ishowspeed " +
      "IG: https://www.instagram.com/ishowspeed X: https://x.com/ishowspeed " +
      "YT: https://youtube.com/@livespeedy https://youtube.com/@speeduniverse " +
      "for donations here join my other channels",
  }).country,
  "US",
  "English video with many .com links -> US (not BR from .com matching Portuguese 'com')"
);
eq(
  c.detectVideoMarket({
    title: "Como fazer uma viagem incrível pelo Brasil com pouco dinheiro",
    description: "Inscreva-se para mais dicas: https://instagram.com/canal",
  }).country,
  "BR",
  "Genuine Portuguese video still detects BR after URL stripping"
);

// calibration knobs: rpmScale multiplies the prior, rpmOverride pins RPM
const baseRpm = c.estimateRevenue({ views: 100000, durationSec: 6000 });
eq(baseRpm.rpmSource, "prior", "default rpmSource = prior");
window.YTCAL_FEATURES.revenue = { rpmScale: 1.5 };
const scaled = c.estimateRevenue({ views: 100000, durationSec: 6000 });
ok(Math.abs(scaled.rpm - baseRpm.rpm * 1.5) < 1e-6, "rpmScale multiplies RPM");
eq(scaled.rpmSource, "scaled", "rpmSource = scaled");
window.YTCAL_FEATURES.revenue = { rpmOverride: 35 };
const pinned = c.estimateRevenue({ views: 100000, durationSec: 6000 });
eq(pinned.rpm, 35, "rpmOverride pins RPM");
eq(pinned.rpmSource, "override", "rpmSource = override");
delete window.YTCAL_FEATURES.revenue;

// invalid inputs -> null
eq(c.estimateRevenue({ views: 0 }), null, "0 views -> null");
eq(c.estimateRevenue({ views: -5 }), null, "negative views -> null");
eq(c.estimateRevenue({ views: 1.2345678901234568e144 }), null, "absurd views -> null");
eq(c.estimateRevenue({}), null, "missing views -> null");

// retention decays with length: a long video is not watched ~half through
const long100 = c.estimateRevenue({ views: 70000, durationSec: 6000 }); // 100 min
ok(long100.avdSec < 0.35 * 6000, `long-video AVD well under half (${Math.round(long100.avdSec / 60)} min)`);
ok(
  long100.watchHours < 35000,
  `70k views on a 100-min video -> < 35k watch hours (${Math.round(long100.watchHours)})`
);
const short5 = c.estimateRevenue({ views: 100000, durationSec: 300 });
const mid20 = c.estimateRevenue({ views: 100000, durationSec: 1200 });
ok(short5.avdSec / 300 > mid20.avdSec / 1200, "retention % declines with length");
ok(short5.avdSec >= 20 && mid20.avdSec >= 20, "AVD respects the absolute floor");
ok(c.estimateRevenue({ views: 100000, durationSec: 6000 }).avdSec <= 6000, "AVD never exceeds duration");

// Screenshot fixture: ~3M-view long news video, AVD ~37 min. The Studio rows in that
// range report ~82k-118k PLN, so the estimate must land in the same order of magnitude.
const fixture = c.estimateRevenue({
  views: 3000000, durationSec: 3600, avgViewDurationSec: 37 * 60,
  category: "News & Politics", country: "PL",
});
ok(
  fixture.revenue >= 60000 && fixture.revenue <= 130000,
  `fixture revenue plausible (${Math.round(fixture.revenue)} PLN, want 60k-130k)`
);
ok(fixture.rpm >= 25 && fixture.rpm <= 45, `fixture RPM plausible (${fixture.rpm.toFixed(1)}, want 25-45)`);

// Screenshot fixture (2026): PL Travel & Events channel (GDZIE BĄDŹ, Jan–Oct 2026,
// ~486.5k long-form views, AVD ~10.3 min, manual ad breaks) earned ~9 262 PLN (~19.0 PLN RPM).
const travelFixture = c.estimateRevenue({
  views: 486500, durationSec: 25.7 * 60, avgViewDurationSec: 10.3 * 60,
  category: "Travel & Events", country: "PL",
});
ok(
  travelFixture.low <= 9262 && 9262 <= travelFixture.high,
  `PL Travel 2026 real (~9262 PLN) inside measured range (${Math.round(travelFixture.low)}-${Math.round(travelFixture.high)})`
);
const travelEst = c.estimateRevenue({
  views: 486500, durationSec: 25.7 * 60,
  category: "Travel & Events", country: "PL",
});
ok(
  travelEst.low <= 9262 && 9262 <= travelEst.high,
  `PL Travel 2026 real (~9262 PLN) inside estimated range (${Math.round(travelEst.low)}-${Math.round(travelEst.high)})`
);
ok(
  travelEst.high / travelEst.low < 2.0,
  `quadrature keeps estimated range tight (${(travelEst.high / travelEst.low).toFixed(2)}x, want < 2.0x)`
);

// Engagement (likeRate) refinement & monthly Q1-Q4 seasonality
const erLow = c.estimateRevenue({ views: 100000, durationSec: 1800, category: "Travel & Events", country: "PL", likeRate: 0.01 });
const erHigh = c.estimateRevenue({ views: 100000, durationSec: 1800, category: "Travel & Events", country: "PL", likeRate: 0.05 });
ok(erHigh.avdLowSec > erLow.avdLowSec && erHigh.rpm > erLow.rpm, "higher likeRate raises estimated retention & RPM");

const janRev = c.estimateRevenue({ views: 100000, durationSec: 1800, category: "Travel & Events", country: "PL", month: 0 });
const decRev = c.estimateRevenue({ views: 100000, durationSec: 1800, category: "Travel & Events", country: "PL", month: 11 });
ok(decRev.rpm > janRev.rpm * 1.4, "Q4 Dec seasonality clearly exceeds Q1 Jan");
const seasonMean = c.REVENUE_DEFAULTS.seasonalityByMonth.reduce((a, b) => a + b, 0) / 12;
ok(Math.abs(seasonMean - 1) < 1e-9, "seasonality multipliers average to 1.0");

// Shorts realistic Polish RPM (~0.22–0.40 PLN)
const shortPl = c.estimateRevenue({ views: 1000000, durationSec: 45, category: "Shorts", country: "PL" });
ok(
  shortPl.rpm >= 0.2 && shortPl.rpm <= 0.45,
  `PL Shorts RPM realistic (${shortPl.rpm.toFixed(2)} PLN, want 0.20-0.45)`
);

// parseAgeHours singular Polish forms without leading digit
eq(c.parseAgeHours("rok temu"), 24 * 365, "parseAgeHours: rok temu");
eq(c.parseAgeHours("miesiąc temu"), 24 * 30, "parseAgeHours: miesiąc temu");
eq(c.parseAgeHours("tydzień temu"), 24 * 7, "parseAgeHours: tydzień temu");

// Channel 12-month audit: parseBrowseItems (2026 lockupViewModel + shortsLockupViewModel + continuation)
{
  const browseResp = {
    contents: {
      twoColumnBrowseResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              selected: true,
              content: {
                richGridRenderer: {
                  contents: [
                    {
                      richItemRenderer: {
                        content: {
                          lockupViewModel: {
                            contentId: "vid12345678",
                            contentImage: {
                              thumbnailViewModel: {
                                overlays: [
                                  {
                                    thumbnailBottomOverlayViewModel: {
                                      badges: [{ thumbnailBadgeViewModel: { text: "40:10" } }],
                                    },
                                  },
                                ],
                              },
                            },
                            metadata: {
                              lockupMetadataViewModel: {
                                title: { content: "INDIE Odwiedziliśmy Munnar" },
                                metadata: {
                                  contentMetadataViewModel: {
                                    metadataRows: [
                                      {
                                        metadataParts: [
                                          { text: { content: "83 tys. wyświetleń" } },
                                          { text: { content: "2 miesiące temu" } },
                                        ],
                                      },
                                    ],
                                  },
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                    {
                      continuationItemRenderer: {
                        continuationEndpoint: { continuationCommand: { token: "CONT_TOK_1" } },
                      },
                    },
                  ],
                },
              },
            },
          },
        ],
      },
    },
  };
  const pv = c.parseBrowseItems(browseResp, "video");
  eq(pv.items.length, 1, "parseBrowseItems: 1 lockupViewModel extracted");
  eq(pv.items[0].id, "vid12345678", "parseBrowseItems: videoId");
  eq(pv.items[0].views, 83000, "parseBrowseItems: views");
  eq(pv.items[0].durationSec, 2410, "parseBrowseItems: duration 40:10");
  eq(pv.items[0].ageHours, 60 * 24, "parseBrowseItems: age 2 months");
  eq(pv.continuation, "CONT_TOK_1", "parseBrowseItems: continuation token");

  const shortsContResp = {
    onResponseReceivedActions: [
      {
        appendContinuationItemsAction: {
          continuationItems: [
            {
              richItemRenderer: {
                content: {
                  shortsLockupViewModel: {
                    onTap: { innertubeCommand: { reelWatchEndpoint: { videoId: "shrt9876543" } } },
                    overlayMetadata: {
                      primaryText: { content: "Te skały wyglądają niesamowicie" },
                      secondaryText: { content: "2,6 tys. wyświetleń" },
                    },
                  },
                },
              },
            },
          ],
        },
      },
    ],
  };
  const ps = c.parseBrowseItems(shortsContResp, "short");
  eq(ps.items.length, 1, "parseBrowseItems: 1 shortsLockupViewModel extracted");
  eq(ps.items[0].id, "shrt9876543", "parseBrowseItems: short videoId");
  eq(ps.items[0].views, 2600, "parseBrowseItems: short views");
  eq(ps.items[0].isShort, true, "parseBrowseItems: isShort flag");
}

// Channel 12-month audit: summarizeChannelAudit trends (rising / falling / mixed) & best/worst quarters
{
  const day = 24;
  const makeV = (id, views, monthsAgo) => ({
    id,
    title: id,
    views,
    durationSec: 1800,
    ageHours: monthsAgo * 30.4375 * day,
  });

  // Rising channel: Q1=100k, Q2=150k, Q3=250k, Q4=400k (+ old video at 13m must be ignored)
  const rising = c.summarizeChannelAudit({
    videos: [
      makeV("old", 999999, 13),
      makeV("q1a", 50000, 10.5), makeV("q1b", 50000, 9.8),
      makeV("q2a", 75000, 7.5), makeV("q2b", 75000, 6.8),
      makeV("q3a", 125000, 4.5), makeV("q3b", 125000, 3.8),
      makeV("q4a", 200000, 1.5), makeV("q4b", 200000, 0.8),
    ],
    shorts: [{ id: "s1", views: 1000000 }],
    category: "Travel & Events",
    country: "PL",
    nowMs: Date.UTC(2026, 11, 5),
  });
  eq(rising.long.count, 8, "summarizeChannelAudit: ignores >=12m video");
  eq(rising.trend.status, "rising", "summarizeChannelAudit: rising trend detected");
  eq(rising.bestQuarter.index, 3, "summarizeChannelAudit: newest quarter is best");
  eq(rising.worstQuarter.index, 0, "summarizeChannelAudit: oldest quarter is worst");
  ok(rising.shorts.revenue > 200 && rising.shorts.revenue < 450, "summarizeChannelAudit: 1M PL shorts revenue realistic");
  ok(rising.total.low < rising.total.revenue && rising.total.revenue < rising.total.high, "summarizeChannelAudit: total range ordered");

  // Falling channel: Q1=400k, Q2=300k, Q3=150k, Q4=100k
  const falling = c.summarizeChannelAudit({
    videos: [
      makeV("q1a", 200000, 10.5), makeV("q1b", 200000, 9.5),
      makeV("q2a", 150000, 7.5), makeV("q2b", 150000, 6.5),
      makeV("q3a", 75000, 4.5), makeV("q3b", 75000, 3.5),
      makeV("q4a", 50000, 1.5), makeV("q4b", 50000, 0.8),
    ],
    category: "Travel & Events",
    country: "PL",
    nowMs: Date.UTC(2026, 11, 5),
  });
  eq(falling.trend.status, "falling", "summarizeChannelAudit: falling trend detected");
  eq(falling.bestQuarter.index, 0, "summarizeChannelAudit: Q1 best on falling channel");
  eq(falling.worstQuarter.index, 3, "summarizeChannelAudit: Q4 worst on falling channel");

  // Mixed / seasonal channel: Q1=300k, Q2=100k, Q3=350k, Q4=110k
  const mixed = c.summarizeChannelAudit({
    videos: [
      makeV("q1a", 150000, 10.5), makeV("q1b", 150000, 9.5),
      makeV("q2a", 50000, 7.5), makeV("q2b", 50000, 6.5),
      makeV("q3a", 175000, 4.5), makeV("q3b", 175000, 3.5),
      makeV("q4a", 55000, 1.5), makeV("q4b", 55000, 0.8),
    ],
    category: "Travel & Events",
    country: "PL",
    nowMs: Date.UTC(2026, 11, 5),
  });
  eq(mixed.trend.status, "mixed", "summarizeChannelAudit: oscillating quarters -> mixed");
  eq(mixed.bestQuarter.index, 2, "summarizeChannelAudit: Q3 best on seasonal channel");
  eq(mixed.worstQuarter.index, 1, "summarizeChannelAudit: Q2 worst on seasonal channel");

  // 12-month buckets: exact 1-to-1 mapping for parseAgeHours labels (0..11 months ago)
  const monthly = c.summarizeChannelAudit({
    videos: [
      { id: "m0", views: 50000, durationSec: 1200, ageHours: c.parseAgeHours("3 dni temu") },
      { id: "m1", views: 90000, durationSec: 1200, ageHours: c.parseAgeHours("1 miesiąc temu") },
      { id: "m2", views: 200000, durationSec: 1200, ageHours: c.parseAgeHours("2 miesiące temu") },
      { id: "m11", views: 30000, durationSec: 1200, ageHours: c.parseAgeHours("11 miesięcy temu") },
    ],
    category: "Travel & Events",
    country: "PL",
    nowMs: Date.UTC(2026, 11, 5),
  });
  eq(monthly.months.length, 12, "summarizeChannelAudit: returns 12 monthly buckets");
  eq(monthly.months[11].views, 50000, "months[11] = current month (3 dni temu)");
  eq(monthly.months[10].views, 90000, "months[10] = 1 miesiąc temu (no collision with current month)");
  eq(monthly.months[9].views, 200000, "months[9] = 2 miesiące temu");
  eq(monthly.months[0].views, 30000, "months[0] = 11 miesięcy temu");
  eq(monthly.bestMonth.index, 9, "bestMonth tagged at index 9");
  eq(monthly.worstMonth.index, 0, "worstMonth tagged at index 0");

  // Livestreams (Na żywo) are tracked in summary.streams and included in total & monthly bars
  const withStreams = c.summarizeChannelAudit({
    videos: [{ id: "v1", views: 100000, durationSec: 1200, ageHours: c.parseAgeHours("1 miesiąc temu") }],
    streams: [{ id: "st1", views: 500000, durationSec: 10800, ageHours: c.parseAgeHours("2 miesiące temu") }],
    shorts: [{ id: "s1", views: 1000000 }],
    category: "Gaming",
    country: "US",
    nowMs: Date.UTC(2026, 11, 5),
  });
  eq(withStreams.long.count, 1, "summarizeChannelAudit: long.count excludes streams");
  eq(withStreams.streams.count, 1, "summarizeChannelAudit: streams.count tracks streams");
  eq(withStreams.streams.views, 500000, "summarizeChannelAudit: streams.views");
  ok(withStreams.streams.revenue > withStreams.long.revenue, "3h 500k stream earns more than 20m 100k video");
  ok(withStreams.months[9].views === 500000 && withStreams.months[9].revenueMid > 0, "streams appear in monthly bars");
  ok(
    Math.abs(withStreams.total.low - (withStreams.long.low + withStreams.streams.low + withStreams.shorts.low)) < 1e-6,
    "total.low sums long + streams + shorts"
  );

  // Truncated mega-channel (e.g. Kanał Zero): extrapolates missing earlier months & marks them estimated
  const truncated = c.summarizeChannelAudit({
    videos: [
      { id: "v_cur", views: 200000, durationSec: 1800, ageHours: c.parseAgeHours("10 dni temu") },
      { id: "v_m1", views: 400000, durationSec: 1800, ageHours: c.parseAgeHours("1 miesiąc temu") },
      { id: "v_m2", views: 420000, durationSec: 1800, ageHours: c.parseAgeHours("2 miesiące temu") },
      { id: "v_m3_part", views: 50000, durationSec: 1800, ageHours: c.parseAgeHours("3 miesiące temu") },
    ],
    streams: [
      { id: "s_cur", views: 100000, durationSec: 3600, ageHours: c.parseAgeHours("5 dni temu") },
      { id: "s_m1", views: 180000, durationSec: 3600, ageHours: c.parseAgeHours("1 miesiąc temu") },
      { id: "s_m2", views: 200000, durationSec: 3600, ageHours: c.parseAgeHours("2 miesiące temu") },
      { id: "s_m3", views: 190000, durationSec: 3600, ageHours: c.parseAgeHours("3 miesiące temu") },
      { id: "s_m4", views: 170000, durationSec: 3600, ageHours: c.parseAgeHours("4 miesiące temu") },
      { id: "s_m5_part", views: 30000, durationSec: 3600, ageHours: c.parseAgeHours("5 miesięcy temu") },
    ],
    shorts: [{ id: "sh1", views: 10000000 }],
    truncation: {
      videos: { maxAgeHours: c.parseAgeHours("3 miesiące temu") },
      streams: { maxAgeHours: c.parseAgeHours("5 miesięcy temu") },
      shorts: { coveredDays: 90 },
    },
    category: "People & Blogs",
    country: "PL",
    nowMs: Date.UTC(2026, 11, 5),
  });
  ok(truncated.hasEstimatedMonths, "truncated mega-channel sets hasEstimatedMonths");
  ok(truncated.months.every((m) => m.revenueMid > 0), "all 12 months filled (no empty zeros before cutoff)");
  ok(!truncated.months[11].estimated && !truncated.months[10].estimated && !truncated.months[9].estimated, "fully observed recent months stay non-estimated");
  ok(truncated.months[0].estimated && truncated.months[4].estimated && truncated.months[8].estimated, "earlier missing/partial months marked estimated");
  ok(truncated.shorts.estimated && truncated.shorts.views > 35000000, "truncated shorts extrapolated proportionally to 365 days");
  ok(truncated.trend.status !== "rising", "truncated mega-channel does not emit false 'rising' trend");
}

// --- verdict filter chips + tile scanner DOM-recycling & re-injection ---
eval(fs.readFileSync(path.join(__dirname, "..", "content", "tile-scanner.js"), "utf8"));
eval(fs.readFileSync(path.join(__dirname, "..", "content", "features", "quality-filter.js"), "utf8"));
eq(window.YTCAL.VERDICT_CHIPS.length, 8, "8 verdict chips");
ok(
  window.YTCAL.VERDICT_CHIPS.includes("Low") && window.YTCAL.VERDICT_CHIPS.includes("Top"),
  "chips include Low + Top"
);
ok(window.YTCAL.verdictShouldBlur("Low", ["Low"]), "Low hidden -> blur");
ok(!window.YTCAL.verdictShouldBlur("Good", ["Low"]), "Good visible -> no blur");
ok(!window.YTCAL.verdictShouldBlur("Low", []), "empty hidden -> no blur");
ok(!window.YTCAL.verdictShouldBlur("Low", null), "null hidden -> no blur");

// Verify createTileScanner handles DOM recycling (videoId change) and wiped inner DOM
{
  let currentId = "vid_A";
  let hasInjectedNode = false;
  let handleCalls = 0;
  const fakeTile = {
    getAttribute: (k) => (k === "video-id" ? currentId : null),
    querySelector: () => null,
  };
  const fakeCtx = {
    items: [fakeTile],
    getMeta: () => ({ views: 5000, ageHours: 10, durationSec: 300 }),
  };
  const scan = window.YTCAL.createTileScanner({
    rescanMs: 30000,
    retryMs: 500,
    shouldSkip: () => hasInjectedNode,
    handle: () => {
      handleCalls++;
      hasInjectedNode = true;
    },
  });

  scan(fakeCtx);
  eq(handleCalls, 1, "scanner: initial pass runs handle");

  scan(fakeCtx);
  eq(handleCalls, 1, "scanner: throttled when same videoId and intact");

  // Simulate YouTube wiping inner DOM (e.g. rebuilding thumbnail/overlay)
  hasInjectedNode = false;
  scan(fakeCtx);
  eq(handleCalls, 2, "scanner: re-runs immediately when rendered DOM is wiped");

  // Simulate YouTube recycling the same DOM element for a different video
  currentId = "vid_B";
  scan(fakeCtx);
  eq(handleCalls, 3, "scanner: re-runs immediately when videoId changes on recycled tile");
}

// --- performance regressions: time-tracker event-driven sampling & watch-stats stability ---
{
  const vm = require("vm");

  // 1. TimeTrackerFeature: zero intervals while paused/idle; starts on play, stops on pause, counts watch time.
  let intervalsActive = 0;
  let intervalFn = null;
  let sentEvents = [];
  let nowPerf = 1000;
  const videoListeners = {};
  const fakeVideo = {
    tagName: "VIDEO",
    paused: true,
    currentTime: 0,
    addEventListener(ev, fn) { (videoListeners[ev] = videoListeners[ev] || []).push(fn); },
    removeEventListener(ev, fn) {
      if (videoListeners[ev]) videoListeners[ev] = videoListeners[ev].filter((f) => f !== fn);
    },
  };
  const docListeners = {};
  const winListeners = {};
  const ttCtx = vm.createContext({
    performance: { now: () => nowPerf },
    Date,
    URL,
    URLSearchParams,
    setInterval(fn) { intervalsActive++; intervalFn = fn; return 1; },
    clearInterval() { intervalsActive = Math.max(0, intervalsActive - 1); intervalFn = null; },
    setTimeout() { return 2; },
    clearTimeout() {},
    document: {
      title: "Perf Test - YouTube",
      querySelector: (s) => (s === "video" ? fakeVideo : null),
      addEventListener(ev, fn) { (docListeners[ev] = docListeners[ev] || []).push(fn); },
    },
    location: { href: "https://www.youtube.com/watch?v=abc123", pathname: "/watch" },
    addEventListener(ev, fn) { (winListeners[ev] = winListeners[ev] || []).push(fn); },
    browser: {
      runtime: { sendMessage: (m) => { sentEvents.push(m); return Promise.resolve(); } },
      storage: { local: { get: () => Promise.resolve({}), set: () => Promise.resolve(), remove: () => Promise.resolve() } },
    },
    console: { log() {}, warn() {}, error() {} },
    YTCAL_FEATURES: { timeTracker: true },
  });
  ttCtx.window = ttCtx;
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "..", "content", "features", "time-tracker.js"), "utf8"),
    ttCtx
  );
  const tt = new ttCtx.YTCAL.TimeTrackerFeature();
  tt.start();
  eq(intervalsActive, 0, "time-tracker: no interval while video is paused");

  // Start playing -> interval starts
  fakeVideo.paused = false;
  (videoListeners.play || []).forEach((fn) => fn());
  eq(intervalsActive, 1, "time-tracker: interval starts on play");

  // Advance 185s of playback and pause -> final slice sampled, interval stops
  nowPerf += 185000;
  fakeVideo.currentTime = 185;
  fakeVideo.paused = true;
  (videoListeners.pause || []).forEach((fn) => fn());
  eq(intervalsActive, 0, "time-tracker: interval stops on pause");

  // Navigate away -> commits >= 180s session
  ttCtx.location.pathname = "/";
  (winListeners["yt:navigate"] || []).forEach((fn) => fn());
  eq(sentEvents.length, 1, "time-tracker: commits session after play+pause");
  ok(sentEvents[0].durationSec >= 180, `time-tracker: accumulated watch time (${sentEvents[0].durationSec}s >= 180s)`);
}

{
  const vm = require("vm");

  // 2. content.js: disconnects MutationObserver while idle and ignores own .ytcal-* mutations.
  let activeObservers = 0;
  let observerCb = null;
  let mutateRuns = 0;
  let scheduledTimers = [];
  let docHidden = true;
  let docFocused = false;
  const docListeners = {};
  const winListeners = {};
  const ctx = vm.createContext({
    performance: { now: () => 5000 },
    setTimeout(fn) { scheduledTimers.push(fn); return scheduledTimers.length; },
    clearTimeout() { scheduledTimers = []; },
    MutationObserver: class {
      constructor(cb) { observerCb = cb; }
      observe() { activeObservers++; }
      disconnect() { activeObservers = Math.max(0, activeObservers - 1); }
    },
    Event: class { constructor(t) { this.type = t; } },
    history: { pushState() {}, replaceState() {} },
    document: {
      documentElement: { classList: { toggle() {} } },
      body: {},
      get hidden() { return docHidden; },
      hasFocus: () => docFocused,
      addEventListener(ev, fn) { (docListeners[ev] = docListeners[ev] || []).push(fn); },
    },
    addEventListener(ev, fn) { (winListeners[ev] = winListeners[ev] || []).push(fn); },
    dispatchEvent() {},
    console: { log() {}, warn() {}, error() {} },
    YTCAL_FEATURES: { scoreBadge: true, timeTracker: false, qualityFilter: false, watchStats: false },
    YTCAL: {
      core: { setViewportListener() {}, createScanContext: () => ({ items: [] }) },
      ScoreBadgeFeature: class {
        start() {}
        onNavigate() {}
        onMutate() { mutateRuns++; }
      },
    },
  });
  ctx.window = ctx;
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "content.js"), "utf8"), ctx);
  eq(activeObservers, 0, "content.js: MutationObserver stays disconnected when booted idle");

  // Become active -> observer connects
  docHidden = false;
  docFocused = true;
  (docListeners.visibilitychange || []).forEach((fn) => fn());
  eq(activeObservers, 1, "content.js: MutationObserver connects when tab becomes active");

  // Own .ytcal-* mutation must not schedule a follow-up mutate pass
  scheduledTimers = [];
  observerCb([{ target: { nodeType: 1, closest: () => null }, addedNodes: [{ nodeType: 1, className: "ytcal-thumb-badge" }], removedNodes: [] }]);
  eq(scheduledTimers.length, 0, "content.js: ignores own .ytcal-* DOM mutations");

  // External YouTube mutation schedules a pass
  observerCb([{ target: { nodeType: 1, closest: () => null }, addedNodes: [{ nodeType: 1, className: "ytd-rich-item-renderer" }], removedNodes: [] }]);
  eq(scheduledTimers.length, 1, "content.js: schedules pass on external DOM mutation");

  // Return to idle -> observer disconnects and pending timer is cleared
  docHidden = true;
  docFocused = false;
  (docListeners.visibilitychange || []).forEach((fn) => fn());
  eq(activeObservers, 0, "content.js: MutationObserver disconnects on idle");
  eq(scheduledTimers.length, 0, "content.js: clears pending mutate timer on idle");
}

{
  const vm = require("vm");

  // 3. Playables hiding: root CSS flag toggles with hidePlayables and ITEM_SELECTOR skips mini-game cards.
  ok(
    c.ITEM_SELECTOR.includes("ytd-rich-item-renderer:not([is-mini-game-card-shelf])"),
    "core.js: ITEM_SELECTOR excludes mini-game shelf items"
  );

  const bootWithFlags = (flags) => {
    const toggled = {};
    const ctx = vm.createContext({
      performance: { now: () => 5000 },
      setTimeout() { return 1; },
      clearTimeout() {},
      MutationObserver: class { observe() {} disconnect() {} },
      Event: class { constructor(t) { this.type = t; } },
      history: { pushState() {}, replaceState() {} },
      document: {
        documentElement: { classList: { toggle(name, force) { toggled[name] = Boolean(force); } } },
        body: {},
        hidden: true,
        hasFocus: () => false,
        addEventListener() {},
      },
      addEventListener() {},
      dispatchEvent() {},
      console: { log() {}, warn() {}, error() {} },
      YTCAL_FEATURES: Object.assign(
        { scoreBadge: false, timeTracker: false, qualityFilter: false, watchStats: false },
        flags
      ),
      YTCAL: { core: { setViewportListener() {}, createScanContext: () => ({ items: [] }) } },
    });
    ctx.window = ctx;
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "content.js"), "utf8"), ctx);
    return toggled;
  };

  eq(bootWithFlags({})["ytcal-hide-playables"], true, "content.js: ytcal-hide-playables defaults ON");
  eq(
    bootWithFlags({ hidePlayables: false })["ytcal-hide-playables"],
    false,
    "content.js: ytcal-hide-playables respects hidePlayables: false"
  );
}

{
  // 4. Playlist / YouTube Mix detection and blur behavior in QualityFilterFeature.
  const vm = require("vm");

  const makeTile = ({ tagName = "YTD-RICH-ITEM-RENDERER", href = null, hostClass = "", hasStack = false } = {}) => {
    const classes = new Set();
    const children = [];
    const tile = {
      tagName,
      dataset: {},
      style: {},
      classList: {
        add(k) { classes.add(k); },
        remove(k) { classes.delete(k); },
        contains(k) { return classes.has(k); },
        toggle(k, force) {
          if (force === undefined) {
            if (classes.has(k)) classes.delete(k);
            else classes.add(k);
          } else if (force) classes.add(k);
          else classes.delete(k);
        },
      },
      getAttribute() { return null; },
      appendChild(node) {
        node.remove = () => {
          const i = children.indexOf(node);
          if (i >= 0) children.splice(i, 1);
        };
        children.push(node);
        return node;
      },
      querySelector(sel) {
        if (sel === ".ytcal-overlay" || sel === ".ytcal-actions") {
          const cls = sel.slice(1);
          return children.find((ch) => ch.className === cls) || null;
        }
        if (sel.includes("yt-collection-thumbnail-view-model") && hasStack) return {};
        if (sel.includes('a[href*="list="]') && href && href.includes("list=")) {
          return { getAttribute: () => href };
        }
        if (sel.includes('a[href*="/watch?v="]') && href && href.includes("/watch?v=")) {
          return { getAttribute: () => href };
        }
        if (sel.includes('a[href^="/playlist?"]') && href && href.startsWith("/playlist?")) {
          return { getAttribute: () => href };
        }
        if (sel.includes('[class*="content-id-"]') && hostClass.includes("content-id-")) {
          return { className: hostClass };
        }
        return null;
      },
    };
    return tile;
  };

  const mixTile = makeTile({
    href: "/watch?v=6nLfSN2u5gg&list=RD6nLfSN2u5gg&start_radio=1",
    hostClass: "ytLockupViewModelHost ytLockupViewModelCollectionStack2 content-id-RD6nLfSN2u5gg",
    hasStack: true,
  });
  const purePlaylistTile = makeTile({
    href: "/playlist?list=PL1234567890",
    hasStack: true,
  });
  const classOnlyMixTile = makeTile({
    hostClass: "ytLockupViewModelHost content-id-RDabcdef12345",
    hasStack: true,
  });
  const classicRadioTile = makeTile({
    tagName: "YTD-RADIO-RENDERER",
    href: "/watch?v=6nLfSN2u5gg&list=RD6nLfSN2u5gg&start_radio=1",
  });
  const normalVideoTile = makeTile({
    href: "/watch?v=dQw4w9WgXcQ",
  });
  const playlistVideoRow = makeTile({
    tagName: "YTD-PLAYLIST-VIDEO-RENDERER",
    href: "/watch?v=dQw4w9WgXcQ&list=PL1234567890&index=1",
  });

  ok(c.isPlaylist(mixTile), "core.isPlaylist: YouTube Mix lockup -> true");
  ok(c.isPlaylist(purePlaylistTile), "core.isPlaylist: regular stacked playlist -> true");
  ok(c.isPlaylist(classicRadioTile), "core.isPlaylist: classic ytd-radio-renderer -> true");
  ok(!c.isPlaylist(normalVideoTile), "core.isPlaylist: normal video tile -> false");
  ok(!c.isPlaylist(playlistVideoRow), "core.isPlaylist: video row inside playlist page -> false");

  eq(c.getPlaylistId(mixTile), "RD6nLfSN2u5gg", "core.getPlaylistId: Mix list param");
  eq(c.getPlaylistId(purePlaylistTile), "PL1234567890", "core.getPlaylistId: /playlist?list= param");
  eq(c.getPlaylistId(classOnlyMixTile), "RDabcdef12345", "core.getPlaylistId: content-id class fallback");
  eq(c.getTileId(mixTile), "pl:RD6nLfSN2u5gg", "core.getTileId: playlist prefix separates Mix from video");
  eq(c.getTileId(purePlaylistTile), "pl:PL1234567890", "core.getTileId: playlist-only tile gets stable key");
  eq(c.getTileId(normalVideoTile), "dQw4w9WgXcQ", "core.getTileId: regular video uses videoId");

  const runQualityFilter = ({ flags = {}, pathname = "/", tiles = [] }) => {
    const makeDomNode = (tag) => {
      const listeners = {};
      return {
        tagName: tag.toUpperCase(),
        className: "",
        children: [],
        setAttribute() {},
        appendChild(ch) { this.children.push(ch); return ch; },
        append(...chs) { this.children.push(...chs); },
        addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
        click() { (listeners.click || []).forEach((fn) => fn({ preventDefault() {}, stopPropagation() {}, currentTarget: this })); },
        querySelectorAll() { return []; },
      };
    };
    const qfCtx = vm.createContext({
      Date,
      URL,
      URLSearchParams,
      Set,
      WeakMap,
      Map,
      console: { log() {}, warn() {}, error() {} },
      location: { origin: "https://www.youtube.com", pathname },
      localStorage: { getItem: () => null, setItem() {} },
      document: {
        body: null,
        createElement: (tag) => makeDomNode(tag),
        createElementNS: (_ns, tag) => makeDomNode(tag),
        querySelector: () => null,
        contains: () => false,
        addEventListener() {},
      },
      addEventListener() {},
      YTCAL_FEATURES: Object.assign({ qualityFilter: true, verdictFilter: false }, flags),
      YTCAL: { core: c },
    });
    qfCtx.window = qfCtx;
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "content", "tile-scanner.js"), "utf8"), qfCtx);
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "..", "content", "features", "quality-filter.js"), "utf8"),
      qfCtx
    );
    const feat = new qfCtx.YTCAL.QualityFilterFeature();
    const scanCtx = { items: tiles, getMeta: () => ({ views: null, ageHours: null, durationSec: null }) };
    feat.scan(scanCtx);
    return { feat, scanCtx };
  };

  // Blurs Mix + regular playlist by default on Home, and keeps Reveal state across rescans.
  const homeMix = makeTile({ href: "/watch?v=6nLfSN2u5gg&list=RD6nLfSN2u5gg&start_radio=1", hasStack: true });
  const homePl = makeTile({ href: "/playlist?list=PL1234567890", hasStack: true });
  const { feat, scanCtx } = runQualityFilter({ flags: { blurPlaylists: true }, pathname: "/", tiles: [homeMix, homePl] });
  ok(homeMix.classList.contains("ytcal-low-quality"), "quality-filter: blurs Mix tile on home");
  ok(Boolean(homeMix.querySelector(".ytcal-overlay")), "quality-filter: attaches blur overlay to Mix tile");
  ok(Boolean(homeMix.querySelector(".ytcal-actions")), "quality-filter: attaches reveal/dismiss actions to Mix tile");
  ok(homePl.classList.contains("ytcal-low-quality"), "quality-filter: blurs regular stacked playlist tile on home");

  // Clicking overlay reveals playlist-only tile and persists across subsequent scans.
  homePl.querySelector(".ytcal-overlay").click();
  ok(homePl.classList.contains("ytcal-revealed"), "quality-filter: clicking overlay reveals playlist tile");
  feat.scan(scanCtx);
  ok(homePl.classList.contains("ytcal-revealed"), "quality-filter: revealed playlist stays revealed on rescan");

  // Respects blurPlaylists: false
  const unblurredMix = makeTile({ href: "/watch?v=6nLfSN2u5gg&list=RD6nLfSN2u5gg&start_radio=1", hasStack: true });
  runQualityFilter({ flags: { blurPlaylists: false }, pathname: "/", tiles: [unblurredMix] });
  ok(!unblurredMix.classList.contains("ytcal-low-quality"), "quality-filter: respects blurPlaylists: false");

  // Does not blur playlists on dedicated /feed/playlists page
  const ownPl = makeTile({ href: "/playlist?list=PLown", hasStack: true });
  runQualityFilter({ flags: { blurPlaylists: true }, pathname: "/feed/playlists", tiles: [ownPl] });
  ok(!ownPl.classList.contains("ytcal-low-quality"), "quality-filter: skips playlist blur on /feed/playlists");
}

{
  // 5. Watched-video progress bar detection and blur (>= watchedMinPercent, default 80%).
  const vm = require("vm");

  const makeWatchedTile = ({ href = "/watch?v=ckTeNg4xw2w", width = null, styleAttr = null, rect = null } = {}) => {
    const classes = new Set();
    const children = [];
    let barState = { width, styleAttr, rect };
    const makeBar = () => {
      if (barState.width == null && barState.styleAttr == null && barState.rect == null) return null;
      return {
        style: barState.width != null ? { width: barState.width } : {},
        getAttribute(name) {
          return name === "style" ? barState.styleAttr : null;
        },
        getBoundingClientRect: barState.rect ? () => ({ width: barState.rect.w }) : undefined,
        parentElement: barState.rect ? { getBoundingClientRect: () => ({ width: barState.rect.pw }) } : null,
      };
    };
    const styleProps = {};
    return {
      tagName: "YTD-RICH-ITEM-RENDERER",
      dataset: {},
      style: {
        setProperty(k, v) { styleProps[k] = v; },
        removeProperty(k) { delete styleProps[k]; },
        getPropertyValue(k) { return styleProps[k] || ""; },
      },
      setBar(next) { barState = Object.assign({ width: null, styleAttr: null, rect: null }, next); },
      classList: {
        add(k) { classes.add(k); },
        remove(k) { classes.delete(k); },
        contains(k) { return classes.has(k); },
        toggle(k, force) {
          if (force === undefined) {
            if (classes.has(k)) classes.delete(k);
            else classes.add(k);
          } else if (force) classes.add(k);
          else classes.delete(k);
        },
      },
      getAttribute() { return null; },
      appendChild(node) {
        node.remove = () => {
          const i = children.indexOf(node);
          if (i >= 0) children.splice(i, 1);
        };
        children.push(node);
        return node;
      },
      querySelector(sel) {
        if (sel === ".ytcal-overlay" || sel === ".ytcal-actions") {
          const cls = sel.slice(1);
          return children.find((ch) => ch.className === cls) || null;
        }
        if (sel.includes("WatchedProgressBarSegment")) return makeBar();
        if (sel.includes('a[href*="/watch?v="]') && href) return { getAttribute: () => href };
        return null;
      },
      querySelectorAll(sel) {
        if (sel.includes("WatchedProgressBarSegment")) {
          const b = makeBar();
          return b ? [b] : [];
        }
        return [];
      },
    };
  };

  eq(c.getWatchedPercent(makeWatchedTile({ styleAttr: "width: 100%;" })), 100, "getWatchedPercent: style attr 100%");
  eq(c.getWatchedPercent(makeWatchedTile({ width: "82.5%" })), 82.5, "getWatchedPercent: style.width 82.5%");
  eq(c.getWatchedPercent(makeWatchedTile({ rect: { w: 160, pw: 200 } })), 80, "getWatchedPercent: rect fallback 80%");
  eq(c.getWatchedPercent(makeWatchedTile({})), null, "getWatchedPercent: unwatched -> null");

  const runWatchedQF = ({ flags = {}, pathname = "/", tiles = [], views = 678000, ageHours = 1440 }) => {
    const makeDomNode = (tag) => {
      const listeners = {};
      return {
        tagName: tag.toUpperCase(),
        className: "",
        children: [],
        setAttribute() {},
        appendChild(ch) { this.children.push(ch); return ch; },
        append(...chs) { this.children.push(...chs); },
        addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
        click() { (listeners.click || []).forEach((fn) => fn({ preventDefault() {}, stopPropagation() {}, currentTarget: this })); },
        querySelectorAll() { return []; },
      };
    };
    const qfCtx = vm.createContext({
      Date,
      URL,
      URLSearchParams,
      Set,
      WeakMap,
      Map,
      console: { log() {}, warn() {}, error() {} },
      location: { origin: "https://www.youtube.com", pathname },
      localStorage: { getItem: () => null, setItem() {} },
      document: {
        body: null,
        createElement: (tag) => makeDomNode(tag),
        createElementNS: (_ns, tag) => makeDomNode(tag),
        querySelector: () => null,
        contains: () => false,
        addEventListener() {},
      },
      addEventListener() {},
      YTCAL_FEATURES: Object.assign({ qualityFilter: true, verdictFilter: false }, flags),
      YTCAL: { core: c },
    });
    qfCtx.window = qfCtx;
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "content", "tile-scanner.js"), "utf8"), qfCtx);
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "..", "content", "features", "quality-filter.js"), "utf8"),
      qfCtx
    );
    const feat = new qfCtx.YTCAL.QualityFilterFeature();
    const scanCtx = { items: tiles, getMeta: () => ({ views, ageHours, durationSec: 237 }) };
    feat.scan(scanCtx);
    return { feat, scanCtx };
  };

  // >= 80% blurs even an Excellent video, keeps verdict attribute, and < 80% stays unblurred.
  const watched100 = makeWatchedTile({ href: "/watch?v=ckTeNg4xw2w", styleAttr: "width: 100%;" });
  const watched80 = makeWatchedTile({ href: "/watch?v=bbbbbbbbbbb", width: "80%" });
  const watched79 = makeWatchedTile({ href: "/watch?v=ccccccccccc", width: "79%" });
  const { feat: wFeat, scanCtx: wCtx } = runWatchedQF({
    flags: { blurWatched: true, watchedMinPercent: 80 },
    pathname: "/",
    tiles: [watched100, watched80, watched79],
  });
  ok(watched100.classList.contains("ytcal-low-quality"), "watched: 100% video is blurred");
  eq(watched100.dataset.ytcalReason, "watched", "watched: sets data-ytcal-reason=watched");
  eq(watched100.style.getPropertyValue("--ytcal-watched-pct"), "100%", "watched: sets --ytcal-watched-pct=100%");
  eq(watched100.dataset.ytcalVerdict, "Excellent", "watched: preserves verdict metadata");
  ok(watched80.classList.contains("ytcal-low-quality"), "watched: exact 80% threshold is blurred");
  eq(watched80.style.getPropertyValue("--ytcal-watched-pct"), "80%", "watched: sets --ytcal-watched-pct=80%");
  ok(!watched79.classList.contains("ytcal-low-quality"), "watched: 79% stays unblurred");
  eq(watched79.style.getPropertyValue("--ytcal-watched-pct"), "", "watched: 79% does not set --ytcal-watched-pct");

  // Reveal persists across rescans.
  watched100.querySelector(".ytcal-overlay").click();
  ok(watched100.classList.contains("ytcal-revealed"), "watched: clicking overlay reveals video");
  wFeat.scan(wCtx);
  ok(watched100.classList.contains("ytcal-revealed"), "watched: revealed video stays revealed on rescan");

  // Lazy progress bar hydration on an already-settled tile blurs immediately on next scan.
  const lazyTile = makeWatchedTile({ href: "/watch?v=ddddddddddd" });
  const { feat: lazyFeat, scanCtx: lazyCtx } = runWatchedQF({
    flags: { blurWatched: true },
    pathname: "/",
    tiles: [lazyTile],
  });
  ok(!lazyTile.classList.contains("ytcal-low-quality"), "watched lazy: initially unwatched");
  lazyTile.setBar({ styleAttr: "width: 100%;" });
  lazyFeat.scan(lazyCtx);
  ok(lazyTile.classList.contains("ytcal-low-quality"), "watched lazy: blurs immediately once bar hydrates");

  // Custom threshold, flag disable, and history page exemption.
  const watched85 = makeWatchedTile({ href: "/watch?v=eeeeeeeeeee", width: "85%" });
  runWatchedQF({ flags: { blurWatched: true, watchedMinPercent: 90 }, pathname: "/", tiles: [watched85] });
  ok(!watched85.classList.contains("ytcal-low-quality"), "watched: respects custom watchedMinPercent");

  const flagOffTile = makeWatchedTile({ href: "/watch?v=fffffffffff", width: "100%" });
  runWatchedQF({ flags: { blurWatched: false }, pathname: "/", tiles: [flagOffTile] });
  ok(!flagOffTile.classList.contains("ytcal-low-quality"), "watched: respects blurWatched: false");

  const historyTile = makeWatchedTile({ href: "/watch?v=ggggggggggg", width: "100%" });
  runWatchedQF({ flags: { blurWatched: true }, pathname: "/feed/history", tiles: [historyTile] });
  ok(!historyTile.classList.contains("ytcal-low-quality"), "watched: skips blur on /feed/history");

  const youTile = makeWatchedTile({ href: "/watch?v=hhhhhhhhhhh", width: "100%" });
  runWatchedQF({ flags: { blurWatched: true }, pathname: "/feed/you", tiles: [youTile] });
  ok(!youTile.classList.contains("ytcal-low-quality"), "watched: skips blur on /feed/you");
}

{
  // 6. ChannelAuditFeature: monthly revenue bar chart scale, PLN formatting, and DOM rendering.
  const vm = require("vm");

  const makeEl = (tag) => {
    const attrs = {};
    const listeners = {};
    const children = [];
    const classes = new Set();
    const syncClass = (v) => {
      classes.clear();
      String(v || "")
        .split(/\s+/)
        .filter(Boolean)
        .forEach((cls) => classes.add(cls));
    };
    const node = {
      tagName: String(tag).toUpperCase(),
      parentNode: null,
      children,
      get className() {
        return Array.from(classes).join(" ");
      },
      set className(v) {
        syncClass(v);
      },
      classList: {
        add(k) { classes.add(k); },
        remove(k) { classes.delete(k); },
        contains(k) { return classes.has(k); },
        toggle(k, force) {
          if (force === undefined) {
            if (classes.has(k)) classes.delete(k);
            else classes.add(k);
          } else if (force) classes.add(k);
          else classes.delete(k);
        },
      },
      get isConnected() {
        return this.parentNode != null;
      },
      get nextSibling() {
        if (!this.parentNode) return null;
        const i = this.parentNode.children.indexOf(this);
        return i >= 0 ? this.parentNode.children[i + 1] || null : null;
      },
      get previousElementSibling() {
        if (!this.parentNode) return null;
        const i = this.parentNode.children.indexOf(this);
        return i > 0 ? this.parentNode.children[i - 1] || null : null;
      },
      textContent: "",
      setAttribute(k, v) {
        attrs[k] = String(v);
        if (k === "class") syncClass(v);
      },
      getAttribute(k) {
        return k in attrs ? attrs[k] : null;
      },
      hasAttribute(k) {
        return k in attrs;
      },
      appendChild(ch) {
        if (ch && typeof ch === "object") ch.parentNode = this;
        children.push(ch);
        return ch;
      },
      insertBefore(ch, ref) {
        if (ch && typeof ch === "object") ch.parentNode = this;
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, ch);
        else children.push(ch);
        return ch;
      },
      replaceChildren(...next) {
        children.length = 0;
        for (const ch of next) this.appendChild(ch);
      },
      remove() {
        if (!this.parentNode) return;
        const i = this.parentNode.children.indexOf(this);
        if (i >= 0) this.parentNode.children.splice(i, 1);
        this.parentNode = null;
      },
      addEventListener(ev, fn) {
        (listeners[ev] = listeners[ev] || []).push(fn);
      },
      click() {
        (listeners.click || []).forEach((fn) => fn({ preventDefault() {}, stopPropagation() {} }));
      },
      closest() {
        return null;
      },
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const out = [];
        const match = (n) => {
          if (!n || typeof n !== "object" || !n.tagName) return false;
          if (sel.startsWith(".")) {
            const parts = sel.slice(1).split(".");
            return parts.every((p) => n.classList && n.classList.contains(p));
          }
          return n.tagName.toLowerCase() === sel.toLowerCase();
        };
        const walk = (n) => {
          for (const ch of n.children || []) {
            if (match(ch)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
    };
    return node;
  };

  const getText = (n) => {
    if (!n) return "";
    if (typeof n === "string") return n;
    if (n.nodeType === 3) return n.textContent || "";
    return (n.textContent || "") + (n.children || []).map(getText).join("");
  };

  const makeChannelSandbox = (cachedPayload) => {
    const browse = makeEl("ytd-browse");
    browse.setAttribute("page-subtype", "channels");
    browse.offsetParent = {};
    const header = makeEl("yt-page-header-renderer");
    const actionsHost = makeEl("yt-flexible-actions-view-model");
    header.appendChild(actionsHost);
    browse.appendChild(header);

    const store = cachedPayload ? { ytcal_channel_audit_v5: { UCtest123: cachedPayload } } : {};
    const caCtx = vm.createContext({
      Date,
      Math,
      Number,
      String,
      Array,
      Object,
      Map,
      Set,
      Promise,
      AbortController,
      DOMException,
      URL,
      URLSearchParams,
      console: { log() {}, warn() {}, error() {} },
      location: { pathname: "/channel/UCtest123", origin: "https://www.youtube.com" },
      chrome: {
        storage: {
          local: {
            get(_key, cb) { cb(store); },
            set(next, cb) { Object.assign(store, next); if (cb) cb(); },
          },
        },
      },
      document: {
        documentElement: { lang: "pl" },
        createElement: (tag) => makeEl(tag),
        createElementNS: (_ns, tag) => makeEl(tag),
        createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
        querySelector: (sel) => browse.querySelector(sel),
        querySelectorAll: (sel) => (sel.includes("ytd-browse") ? [browse] : browse.querySelectorAll(sel)),
      },
      YTCAL_FEATURES: { channelAudit: true },
      YTCAL: { core: Object.assign({}, c, { getRendererData: () => null }) },
    });
    caCtx.window = caCtx;
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "..", "content", "features", "channel-audit.js"), "utf8"),
      caCtx
    );
    return { caCtx, browse, actionsHost };
  };

  // Pure helper tests
  const { caCtx: utilCtx } = makeChannelSandbox(null);
  const u = utilCtx.YTCAL.channelAuditUtils;

  eq(u.computeNiceScale(0).max, 0, "computeNiceScale(0) -> max 0");
  eq(u.computeNiceScale(-10).max, 0, "computeNiceScale(-10) -> max 0");
  eq(u.computeNiceScale(NaN).max, 0, "computeNiceScale(NaN) -> max 0");
  for (const v of [0.5, 3, 10, 420, 900, 1100, 1200, 4800, 8700, 14320, 82000, 1100000, 1500000]) {
    const sc = u.computeNiceScale(v);
    ok(sc.max >= v && sc.max > 0, `computeNiceScale(${v}): max ${sc.max} >= ${v}`);
    ok(sc.ticks.length >= 3 && sc.ticks.length <= 7, `computeNiceScale(${v}): clean tick count (${sc.ticks.length})`);
    eq(sc.ticks[0], 0, `computeNiceScale(${v}): starts at 0`);
    eq(sc.ticks[sc.ticks.length - 1], sc.max, `computeNiceScale(${v}): ends at max`);
    // Every formatted axis label must parse back to the exact gridline value (no rounded lies like 2.5 -> 3 or 1250 -> 1,3 tys.)
    const parseAxis = (lbl) => {
      if (lbl.endsWith(" mln")) return parseFloat(lbl.replace(" mln", "").replace(",", ".")) * 1e6;
      if (lbl.endsWith(" tys.")) return parseFloat(lbl.replace(" tys.", "").replace(",", ".")) * 1e3;
      return parseFloat(lbl);
    };
    ok(
      sc.ticks.every((tv) => Math.abs(parseAxis(u.formatPlnAxis(tv)) - tv) < 1e-6),
      `computeNiceScale(${v}): every Y-axis label matches exact gridline value (${sc.ticks.map(u.formatPlnAxis).join(", ")})`
    );
  }
  eq(u.computeNiceScale(10).ticks.map(u.formatPlnAxis).join(","), "0,2,4,6,8,10", "computeNiceScale(10): exact integer ticks");
  eq(u.computeNiceScale(1100).ticks.map(u.formatPlnAxis).join(","), "0,500,1 tys.,1,5 tys.", "computeNiceScale(1100): exact tys. ticks");
  eq(u.computeNiceScale(1100000).ticks.map(u.formatPlnAxis).join(","), "0,500 tys.,1 mln,1,5 mln", "computeNiceScale(1100000): exact mln ticks");

  eq(u.formatPlnCompact(999600), "1,00 mln", "formatPlnCompact(999600) -> 1,00 mln (not 1000 tys.)");
  eq(u.formatViewsCompact(999600), "1,0 mln", "formatViewsCompact(999600) -> 1,0 mln (not 1000 tys.)");
  eq(u.formatViewsCompact(6e9), "6,0 mld", "formatViewsCompact(6e9) -> 6,0 mld");

  eq(u.formatPlnShort(0), "", "formatPlnShort(0) -> empty");
  eq(u.formatPlnShort(0.3), "<1 zł", "formatPlnShort(0.3) -> <1 zł");
  eq(u.formatPlnShort(85), "85 zł", "formatPlnShort(85) -> 85 zł");
  eq(u.formatPlnShort(999), "999 zł", "formatPlnShort(999) -> 999 zł");
  eq(u.formatPlnShort(1000), "1k zł", "formatPlnShort(1000) -> 1k zł");
  eq(u.formatPlnShort(4250), "4,3k zł", "formatPlnShort(4250) -> 4,3k zł");
  eq(u.formatPlnShort(9999), "10k zł", "formatPlnShort(9999) -> 10k zł");
  eq(u.formatPlnShort(12400), "12k zł", "formatPlnShort(12400) -> 12k zł");
  eq(u.formatPlnShort(999999), "1M zł", "formatPlnShort(999999) -> 1M zł");
  eq(u.formatPlnShort(1450000), "1,5M zł", "formatPlnShort(1450000) -> 1,5M zł");

  eq(u.formatPlnAxis(0), "0", "formatPlnAxis(0) -> 0");
  eq(u.formatPlnAxis(500), "500", "formatPlnAxis(500) -> 500");
  eq(u.formatPlnAxis(2500), "2,5 tys.", "formatPlnAxis(2500) -> 2,5 tys.");
  eq(u.formatPlnAxis(10000), "10 tys.", "formatPlnAxis(10000) -> 10 tys.");
  eq(u.formatPlnAxis(1500000), "1,5 mln", "formatPlnAxis(1500000) -> 1,5 mln");

  eq(u.formatFilmCount(0), "0 filmów", "formatFilmCount(0)");
  eq(u.formatFilmCount(1), "1 film", "formatFilmCount(1)");
  eq(u.formatFilmCount(2), "2 filmy", "formatFilmCount(2)");
  eq(u.formatFilmCount(5), "5 filmów", "formatFilmCount(5)");
  eq(u.formatFilmCount(12), "12 filmów", "formatFilmCount(12)");
  eq(u.formatFilmCount(22), "22 filmy", "formatFilmCount(22)");

  // DOM render test: 12-month revenue chart spanning 2025 -> 2026
  const summary = c.summarizeChannelAudit({
    videos: [
      { id: "v0", views: 40000, durationSec: 900, ageHours: c.parseAgeHours("11 miesięcy temu") },
      { id: "v1", views: 180000, durationSec: 900, ageHours: c.parseAgeHours("5 miesięcy temu") },
      { id: "v2", views: 95000, durationSec: 900, ageHours: c.parseAgeHours("1 miesiąc temu") },
      { id: "v3", views: 120000, durationSec: 900, ageHours: c.parseAgeHours("5 dni temu") },
    ],
    shorts: [],
    category: "Science & Technology",
    country: "PL",
    nowMs: Date.UTC(2026, 2, 15), // March 2026 -> months span Apr 2025 .. Mar 2026
  });
  const cachedPayload = {
    channelId: "UCtest123",
    channelTitle: "Test Channel",
    savedAt: Date.now(),
    category: "Science & Technology",
    country: "PL",
    cpmPln: 18,
    nicheFactor: 1.35,
    hasAutoDubbing: false,
    hasMemberships: false,
    truncatedVideos: false,
    truncatedShorts: false,
    partialWarning: null,
    summary,
  };

  const { caCtx, browse, actionsHost } = makeChannelSandbox(cachedPayload);
  const feat = new caCtx.YTCAL.ChannelAuditFeature();
  feat.start();
  const btn = actionsHost.querySelector(".ytcal-earn-btn");
  ok(Boolean(btn), "channel-audit: mounts green Ile zarabia? button");
  ok(Boolean(btn.querySelector("svg")), "channel-audit: button includes coin svg");
  eq(getText(btn), "Ile zarabia?", "channel-audit: button label preserved");

  // Trigger click -> loads from cache and renders chart asynchronously on microtask
  const flush = () => new Promise((r) => setImmediate(r));
  (async () => {
    btn.click();
    await flush();
    const panel = browse.querySelector(".ytcal-channel-audit");
    ok(panel && panel.classList.contains("open"), "channel-audit: panel opens on click");
    eq(panel.getAttribute("aria-hidden"), "false", "channel-audit: aria-hidden=false when open");
    // Repeated onNavigate on same tabbed channel must not detach/re-insert panel
    const tabbed = makeEl("ytd-tabbed-page-header");
    const hdr = browse.querySelector("yt-page-header-renderer");
    hdr.closest = (sel) => (sel === "ytd-tabbed-page-header" ? tabbed : null);
    let reinserts = 0;
    const origInsert = browse.insertBefore;
    browse.insertBefore = function (a, b) {
      reinserts += 1;
      return origInsert.call(this, a, b);
    };
    feat.onNavigate();
    feat.onNavigate();
    eq(reinserts, 0, "channel-audit: onNavigate inside ytd-tabbed-page-header does not re-insert panel");
    // Clicking again closes panel and restores aria-hidden=true
    btn.click();
    eq(panel.classList.contains("open"), false, "channel-audit: panel closes on second click");
    eq(panel.getAttribute("aria-hidden"), "true", "channel-audit: aria-hidden=true when closed");
    btn.click();
    const chart = panel.querySelector(".ytcal-ca-chart-grid");
    ok(Boolean(chart), "channel-audit: renders clean grid bar chart");
    eq(getText(chart.querySelector(".ytcal-ca-yunit")), "zł / mies.", "chart: Y-axis unit is zł / mies.");
    const cols = chart.querySelectorAll(".ytcal-ca-col");
    eq(cols.length, 12, "chart: renders 12 monthly columns");
    const bars = chart.querySelectorAll(".ytcal-ca-bar");
    eq(bars.length, 4, "chart: renders bars only for non-zero revenue months (4 of 12)");
    const valLabels = chart.querySelectorAll(".ytcal-ca-bar-val");
    eq(valLabels.length, 4, "chart: renders direct PLN value labels for non-zero months");
    ok(valLabels.every((el) => getText(el).includes("zł")), "chart: every bar label explicitly displays zł");
    ok(
      cols.every((el) => !el.classList.contains("is-best") && !el.classList.contains("is-worst")),
      "chart: no rainbow best/worst bar classes"
    );
    const xCols = chart.querySelectorAll(".ytcal-ca-xcol");
    eq(xCols.length, 12, "chart: renders 12 X-axis month cells");
    const yearSplitCols = chart.querySelectorAll(".ytcal-ca-xcol.is-year-start");
    eq(yearSplitCols.length, 1, "chart: marks exact year transition boundary (2025 -> 2026)");
    const zeroLines = chart.querySelectorAll(".ytcal-ca-gridline.is-zero");
    eq(zeroLines.length, 1, "chart: renders baseline gridline at 0");
    // Verify bar heights match revenueMid / scale.max (and no NaN)
    const maxRev = Math.max(...summary.months.map((m) => m.revenueMid));
    const sc = u.computeNiceScale(maxRev);
    const expectedTopPct = ((maxRev / sc.max) * 100).toFixed(2);
    ok(
      bars.some((b) => b.getAttribute("style") === `height:${expectedTopPct}%`),
      `chart: tallest bar height matches revenueMid/scale.max (${expectedTopPct}%)`
    );
    const avgLine = chart.querySelector(".ytcal-ca-avgline");
    ok(Boolean(avgLine), "chart: renders dashed average reference line");
    const avgRev = summary.months.reduce((a, m) => a + m.revenueMid, 0) / summary.months.length;
    const expectedAvgPct = ((avgRev / sc.max) * 100).toFixed(2);
    eq(avgLine && avgLine.getAttribute("style"), `bottom:${expectedAvgPct}%`, "chart: average line positioned at avgRev/scale.max");
    const footAvg = panel.querySelector(".ytcal-ca-foot-avg");
    ok(Boolean(footAvg && getText(footAvg).includes("Śr.")), "chart: footer includes Śr. average legend");
    eq(chart.querySelectorAll(".ytcal-ca-col.is-estimated").length, 0, "chart: non-truncated channel has 0 gray estimated bars");
    eq(panel.querySelector(".ytcal-ca-foot-est"), null, "chart: non-truncated channel hides Estymowane swatch");

    // Truncated mega-channel renders gray .is-estimated columns + Estymowane footer legend
    const truncSummary = c.summarizeChannelAudit({
      videos: [
        { id: "t0", views: 300000, durationSec: 1800, ageHours: c.parseAgeHours("10 dni temu") },
        { id: "t1", views: 400000, durationSec: 1800, ageHours: c.parseAgeHours("1 miesiąc temu") },
        { id: "t2", views: 410000, durationSec: 1800, ageHours: c.parseAgeHours("2 miesiące temu") },
      ],
      truncation: { videos: { maxAgeHours: c.parseAgeHours("2 miesiące temu") } },
      category: "People & Blogs",
      country: "PL",
      nowMs: Date.UTC(2026, 11, 5),
    });
    const { caCtx: trCtx, browse: trBrowse, actionsHost: trHost } = makeChannelSandbox({
      ...cachedPayload,
      truncatedVideos: true,
      summary: truncSummary,
    });
    const trFeat = new trCtx.YTCAL.ChannelAuditFeature();
    trFeat.start();
    trHost.querySelector(".ytcal-earn-btn").click();
    await flush();
    const trPanel = trBrowse.querySelector(".ytcal-channel-audit");
    ok(trPanel.querySelectorAll(".ytcal-ca-col.is-estimated").length >= 9, "chart: truncated channel renders gray .is-estimated bars for missing months");
    ok(Boolean(trPanel.querySelector(".ytcal-ca-foot-est")), "chart: truncated channel renders Estymowane footer swatch");

    // Legacy cached entry missing revenueMid falls back to sqrt(low*high)
    const legacySummary = JSON.parse(JSON.stringify(summary));
    for (const m of legacySummary.months) delete m.revenueMid;
    const { caCtx: legCtx, browse: legBrowse, actionsHost: legHost } = makeChannelSandbox({
      ...cachedPayload,
      summary: legacySummary,
    });
    const legFeat = new legCtx.YTCAL.ChannelAuditFeature();
    legFeat.start();
    legHost.querySelector(".ytcal-earn-btn").click();
    await flush();
    const legPanel = legBrowse.querySelector(".ytcal-channel-audit");
    eq(legPanel.querySelectorAll(".ytcal-ca-bar").length, 4, "chart: legacy cache without revenueMid still renders 4 bars");

    // Empty / Shorts-only channel renders empty state cleanly
    const emptySummary = c.summarizeChannelAudit({
      videos: [],
      shorts: [{ id: "s1", views: 50000 }],
      country: "PL",
      nowMs: Date.UTC(2026, 2, 15),
    });
    const { caCtx: emptyCtx, browse: emptyBrowse, actionsHost: emptyHost } = makeChannelSandbox({
      ...cachedPayload,
      summary: emptySummary,
    });
    const emptyFeat = new emptyCtx.YTCAL.ChannelAuditFeature();
    emptyFeat.start();
    emptyHost.querySelector(".ytcal-earn-btn").click();
    await flush();
    const emptyPanel = emptyBrowse.querySelector(".ytcal-channel-audit");
    ok(Boolean(emptyPanel.querySelector(".ytcal-ca-chart-empty")), "chart: Shorts-only channel renders clean empty state");
    eq(emptyPanel.querySelectorAll(".ytcal-ca-bar").length, 0, "chart: zero bars when no long-form revenue");

    // --- Regression: blurred tiles show badge BOTH above blur mask AND after unblurring (even < 100 views) ---
    {
      const makeTile = ({ id, isPlaylist = false }) => {
        const classes = new Set();
        const children = [];
        const thumbChildren = [];
        const makeEl = (tag) => {
          const listeners = {};
          const node = {
            tagName: tag.toUpperCase(),
            className: "",
            textContent: "",
            title: "",
            dataset: {},
            children: [],
            setAttribute() {},
            appendChild(ch) {
              ch.remove = () => {
                const i = this.children.indexOf(ch);
                if (i >= 0) this.children.splice(i, 1);
              };
              this.children.push(ch);
              return ch;
            },
            append(...chs) { chs.forEach((ch) => this.appendChild(ch)); },
            addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
            click() { (listeners.click || []).forEach((fn) => fn({ preventDefault() {}, stopPropagation() {}, currentTarget: this })); },
            querySelector(sel) {
              if (sel === ".ytcal-thumb-badge .ytcal-badge") {
                const w = this.children.find((ch) => ch.className.includes("ytcal-thumb-badge"));
                return w ? w.children[0] || null : null;
              }
              return null;
            },
            querySelectorAll(sel) {
              if (sel === ".ytcal-filter-chip") {
                return this.children.filter((ch) => ch.className.includes("ytcal-filter-chip"));
              }
              return [];
            },
          };
          return node;
        };
        const thumb = {
          tagName: "YT-THUMBNAIL-VIEW-MODEL",
          children: thumbChildren,
          appendChild(ch) {
            ch.remove = () => {
              const i = thumbChildren.indexOf(ch);
              if (i >= 0) thumbChildren.splice(i, 1);
            };
            thumbChildren.push(ch);
            return ch;
          },
          querySelector(sel) {
            if (sel === ".ytcal-thumb-badge .ytcal-badge") {
              const w = thumbChildren.find((ch) => ch.className.includes("ytcal-thumb-badge"));
              return w ? w.children[0] || null : null;
            }
            return null;
          },
        };
        const tile = {
          tagName: isPlaylist ? "YTD-PLAYLIST-RENDERER" : "YTD-RICH-ITEM-RENDERER",
          dataset: {},
          style: { setProperty() {}, removeProperty() {} },
          classList: {
            add(k) { classes.add(k); },
            remove(k) { classes.delete(k); },
            contains(k) { return classes.has(k); },
            toggle(k, force) {
              if (force === undefined) { if (classes.has(k)) classes.delete(k); else classes.add(k); }
              else if (force) classes.add(k);
              else classes.delete(k);
            },
          },
          getAttribute() { return null; },
          appendChild(ch) {
            ch.remove = () => {
              const i = children.indexOf(ch);
              if (i >= 0) children.splice(i, 1);
            };
            children.push(ch);
            return ch;
          },
          querySelector(sel) {
            if (sel === "yt-thumbnail-view-model") return thumb;
            if (sel === ".ytcal-overlay") return children.find((ch) => ch.className === "ytcal-overlay") || null;
            if (sel === ".ytcal-actions") return children.find((ch) => ch.className === "ytcal-actions") || null;
            if (sel === ".ytcal-overlay-badge") return children.find((ch) => ch.className.includes("ytcal-overlay-badge")) || null;
            if (sel.includes(".ytcal-thumb-badge")) {
              return thumbChildren.find((ch) => ch.className.includes("ytcal-thumb-badge")) || null;
            }
            if (sel.includes('a[href*="/watch?v="]')) return { getAttribute: () => `/watch?v=${id}` };
            return null;
          },
          querySelectorAll(sel) {
            if (sel.includes(".ytcal-thumb-badge")) {
              return thumbChildren.filter((ch) => ch.className.includes("ytcal-thumb-badge"));
            }
            return [];
          },
          _thumb: thumb,
          _children: children,
          _makeEl: makeEl,
        };
        return tile;
      };

      const runBoth = ({ tiles, metas, flags = {}, hidden = ["Low", "Weak"] }) => {
        const makeEl = tiles[0]._makeEl;
        const bodyChildren = [];
        const sbCtx = vm.createContext({
          Date, URL, URLSearchParams, Set, WeakMap, Map,
          console: { log() {}, warn() {}, error() {} },
          location: { origin: "https://www.youtube.com", pathname: "/" },
          localStorage: {
            getItem: (k) => (k === "ytcal.verdictHidden" ? JSON.stringify(hidden) : null),
            setItem() {},
          },
          document: {
            body: { appendChild(ch) { bodyChildren.push(ch); return ch; } },
            createElement: (tag) => makeEl(tag),
            createElementNS: (_ns, tag) => makeEl(tag),
            querySelector: () => null,
            contains: () => false,
            addEventListener() {},
          },
          addEventListener() {},
          YTCAL_FEATURES: Object.assign(
            {
              qualityFilter: true,
              scoreBadge: true,
              verdictFilter: true,
              blurPlaylists: true,
              thresholds: { minViewsForScore: 0 },
            },
            flags
          ),
          YTCAL: {
            core: Object.assign({}, c, {
              findItems: () => tiles,
              isOutermost: () => true,
              isShort: () => false,
              extractMetadata: (el) => metas.get(el),
            }),
          },
        });
        sbCtx.window = sbCtx;
        vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "content", "tile-scanner.js"), "utf8"), sbCtx);
        vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "content", "features", "quality-filter.js"), "utf8"), sbCtx);
        vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "content", "features", "score-badge.js"), "utf8"), sbCtx);
        const qf = new sbCtx.YTCAL.QualityFilterFeature();
        const sb = new sbCtx.YTCAL.ScoreBadgeFeature();
        const scanCtx = { items: tiles, getMeta: (el) => metas.get(el) };
        // Run in exact production order: qualityFilter first, then scoreBadge.
        qf.start(scanCtx);
        sb.start(scanCtx);
        return { qf, sb, bodyChildren };
      };

      // Case 1: Fresh 8-view video (2 min ago -> Weak · 33), filtered out by Weak filter
      const lowViewTile = makeTile({ id: "hiroshima01" });
      const playlistTile = makeTile({ id: "playlist001", isPlaylist: true });
      const metas = new Map([
        [lowViewTile, { views: 8, ageHours: 2 / 60, durationSec: 625 }],
        [playlistTile, { views: null, ageHours: null, durationSec: null }],
      ]);
      const { bodyChildren } = runBoth({ tiles: [lowViewTile, playlistTile], metas, hidden: ["Low", "Weak"] });

      ok(lowViewTile.classList.contains("ytcal-low-quality"), "blurred badge: 8-view Weak video is blurred");
      eq(lowViewTile.querySelector(".ytcal-overlay-badge"), null, "blurred badge: no duplicate overlay badge");
      const thumbBadge = lowViewTile._thumb.querySelector(".ytcal-thumb-badge .ytcal-badge");
      ok(Boolean(thumbBadge), "blurred badge: single .ytcal-thumb-badge rendered for 8-view video");
      ok(thumbBadge && thumbBadge.textContent.startsWith("Weak"), "blurred badge: thumb badge shows Weak");

      // Playlist stays blurred WITHOUT any verdict badge
      ok(playlistTile.classList.contains("ytcal-low-quality"), "blurred badge: playlist stays blurred");
      eq(playlistTile._thumb.querySelector(".ytcal-thumb-badge .ytcal-badge"), null, "blurred badge: playlist has no thumb badge");

      // Unblur via bottom filter bar chip click -> single thumb badge stays visible!
      const bar = bodyChildren.find((n) => n.className === "ytcal-filter-bar");
      const weakChip = bar && bar.children.find((b) => b.dataset && b.dataset.verdict === "Weak");
      ok(Boolean(weakChip), "blurred badge: Weak chip exists on bottom bar");
      weakChip.click();
      ok(!lowViewTile.classList.contains("ytcal-low-quality"), "blurred badge: clicking Weak chip unblurs tile");
      ok(Boolean(lowViewTile._thumb.querySelector(".ytcal-thumb-badge .ytcal-badge")), "blurred badge: thumb badge stays visible after unblurring");

      // Case 2: scoreBadge: false blurs without rendering any badge
      const disabledTile = makeTile({ id: "disabled001" });
      const dMetas = new Map([[disabledTile, { views: 8, ageHours: 2 / 60, durationSec: 625 }]]);
      runBoth({ tiles: [disabledTile], metas: dMetas, flags: { scoreBadge: false }, hidden: ["Low", "Weak"] });
      ok(disabledTile.classList.contains("ytcal-low-quality"), "scoreBadge:false still blurs tile");
      eq(disabledTile._thumb.querySelector(".ytcal-thumb-badge .ytcal-badge"), null, "scoreBadge:false does not render thumb badge");
    }

    {
      // 7. Home Shorts shelf blur (ytd-rich-section-renderer[page-subtype="home"] with is-shorts).
      const vm = require("vm");

      const makeSection = ({ isShorts = true, firstShortHref = "/shorts/h-Ut8WHRHD0" } = {}) => {
        const classes = new Set();
        const children = [];
        let state = { isShorts, firstShortHref };
        return {
          tagName: "YTD-RICH-SECTION-RENDERER",
          dataset: {},
          style: { display: "" },
          setState(next) {
            state = Object.assign(state, next);
          },
          classList: {
            add(k) { classes.add(k); },
            remove(k) { classes.delete(k); },
            contains(k) { return classes.has(k); },
            toggle(k, force) {
              if (force === undefined) {
                if (classes.has(k)) classes.delete(k);
                else classes.add(k);
              } else if (force) classes.add(k);
              else classes.delete(k);
            },
          },
          getAttribute(name) {
            return name === "page-subtype" ? "home" : null;
          },
          appendChild(node) {
            node.remove = () => {
              const i = children.indexOf(node);
              if (i >= 0) children.splice(i, 1);
            };
            children.push(node);
            return node;
          },
          querySelector(sel) {
            if (sel === ".ytcal-overlay" || sel === ".ytcal-actions") {
              const cls = sel.slice(1);
              return children.find((ch) => ch.className === cls) || null;
            }
            if (sel.includes("ytd-rich-shelf-renderer[is-shorts]")) {
              return state.isShorts ? {} : null;
            }
            if (sel.includes('a[href*="/shorts/"]') && state.firstShortHref) {
              return { getAttribute: () => state.firstShortHref };
            }
            return null;
          },
        };
      };

      const makeDomNode = (tag) => {
        const listeners = {};
        return {
          tagName: tag.toUpperCase(),
          className: "",
          children: [],
          setAttribute() {},
          appendChild(ch) { this.children.push(ch); return ch; },
          append(...chs) { this.children.push(...chs); },
          addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
          click() { (listeners.click || []).forEach((fn) => fn({ preventDefault() {}, stopPropagation() {}, currentTarget: this })); },
          querySelectorAll() { return []; },
        };
      };

      const runShortsQF = ({ flags = {}, sections = [] } = {}) => {
        const qfCtx = vm.createContext({
          Date,
          URL,
          URLSearchParams,
          Set,
          WeakMap,
          WeakSet,
          Map,
          console: { log() {}, warn() {}, error() {} },
          location: { origin: "https://www.youtube.com", pathname: "/" },
          localStorage: { getItem: () => null, setItem() {} },
          document: {
            body: null,
            createElement: (tag) => makeDomNode(tag),
            createElementNS: (_ns, tag) => makeDomNode(tag),
            querySelector: () => null,
            querySelectorAll: (sel) => (sel.includes('page-subtype="home"') ? sections : []),
            contains: () => false,
            addEventListener() {},
          },
          addEventListener() {},
          YTCAL_FEATURES: Object.assign({ qualityFilter: true, verdictFilter: false }, flags),
          YTCAL: { core: c },
        });
        qfCtx.window = qfCtx;
        vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "content", "tile-scanner.js"), "utf8"), qfCtx);
        vm.runInContext(
          fs.readFileSync(path.join(__dirname, "..", "content", "features", "quality-filter.js"), "utf8"),
          qfCtx
        );
        const feat = new qfCtx.YTCAL.QualityFilterFeature();
        const scanCtx = { items: [], getMeta: () => ({ views: null, ageHours: null, durationSec: null }) };
        feat.scan(scanCtx);
        return { feat, scanCtx };
      };

      const shortsSec = makeSection({ isShorts: true, firstShortHref: "/shorts/h-Ut8WHRHD0" });
      const newsSec = makeSection({ isShorts: false, firstShortHref: null });
      ok(c.isShortsSection(shortsSec), "isShortsSection: detects home Shorts shelf");
      ok(!c.isShortsSection(newsSec), "isShortsSection: ignores non-Shorts shelf");

      const { feat: sFeat, scanCtx: sCtx } = runShortsQF({
        flags: { blurShorts: true },
        sections: [shortsSec, newsSec],
      });
      ok(shortsSec.classList.contains("ytcal-low-quality"), "shorts shelf: blurs Shorts section on home");
      eq(shortsSec.dataset.ytcalReason, "shorts", "shorts shelf: sets data-ytcal-reason=shorts");
      ok(Boolean(shortsSec.querySelector(".ytcal-overlay")), "shorts shelf: attaches blur overlay");
      ok(Boolean(shortsSec.querySelector(".ytcal-actions")), "shorts shelf: attaches reveal/hide actions");
      ok(!newsSec.classList.contains("ytcal-low-quality"), "shorts shelf: leaves non-Shorts section unblurred");

      // Clicking overlay reveals Shorts section and persists across rescans.
      shortsSec.querySelector(".ytcal-overlay").click();
      ok(shortsSec.classList.contains("ytcal-revealed"), "shorts shelf: clicking overlay reveals section");
      sFeat.scan(sCtx);
      ok(shortsSec.classList.contains("ytcal-revealed"), "shorts shelf: stays revealed on rescan");

      // Clicking dismiss hides the Shorts section without calling feedback API, and recycling unhides it.
      const dismissBtn = shortsSec.querySelector(".ytcal-actions").children[1];
      dismissBtn.click();
      eq(shortsSec.style.display, "none", "shorts shelf: dismiss hides section");
      shortsSec.setState({ firstShortHref: "/shorts/qWJUWinWWnQ" });
      sFeat.scan(sCtx);
      eq(shortsSec.style.display, "", "shorts shelf: recycled section with new Shorts unhides");
      ok(!shortsSec.classList.contains("ytcal-revealed"), "shorts shelf: recycled section is blurred again");

      // Recycling into a non-Shorts section clears blur.
      shortsSec.setState({ isShorts: false, firstShortHref: null });
      sFeat.scan(sCtx);
      ok(!shortsSec.classList.contains("ytcal-low-quality"), "shorts shelf: clears blur when recycled to non-Shorts");

      // Respects blurShorts: false.
      const flagOffSec = makeSection({ isShorts: true });
      runShortsQF({ flags: { blurShorts: false }, sections: [flagOffSec] });
      ok(!flagOffSec.classList.contains("ytcal-low-quality"), "shorts shelf: respects blurShorts: false");
    }

    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  })();
}
