/* Playback Pace — shared constants, parsing/formatting and storage. Loaded by content scripts and the popup. */
(() => {
  'use strict';
  const PP = (globalThis.PlaybackPace = globalThis.PlaybackPace || {});
  if (PP.core) return;

  const MIN = 0.25;
  const MAX = 5;
  const STEP = 0.05;
  const DEFAULT = 1;
  const PRESETS = [1, 2, 3, 5];
  const KEY = 'speed';

  const round2 = (n) => Math.round(n * 100) / 100;

  /** Clamp any value into the supported range, rounded to 0.01. */
  function clamp(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return DEFAULT;
    return round2(Math.min(MAX, Math.max(MIN, n)));
  }

  /** Parse user-typed text like "1.35", "1,35", "1.35x". Returns null if invalid/out of range. */
  function parse(text) {
    const s = String(text ?? '')
      .trim()
      .replace(',', '.')
      .replace(/\s*[x×]\s*$/i, '');
    if (!/^(\d+(\.\d*)?|\.\d+)$/.test(s)) return null;
    const n = Number(s);
    if (!(n >= MIN && n <= MAX)) return null;
    return round2(n);
  }

  /** 1 -> "1×", 1.35 -> "1.35×", 0.5 -> "0.5×" */
  const format = (v) => `${String(round2(v))}×`;
  const same = (a, b) => Math.abs(a - b) < 0.005;

  const store = {
    async get() {
      try {
        const r = await chrome.storage.local.get({ [KEY]: DEFAULT });
        return clamp(r[KEY]);
      } catch {
        return DEFAULT;
      }
    },
    async set(v) {
      try {
        await chrome.storage.local.set({ [KEY]: clamp(v) });
      } catch {
        /* extension context invalidated (e.g. extension reloaded) */
      }
    },
    onChange(cb) {
      const listener = (changes, area) => {
        if (area === 'local' && changes[KEY]) cb(clamp(changes[KEY].newValue ?? DEFAULT));
      };
      chrome.storage.onChanged.addListener(listener);
      return () => chrome.storage.onChanged.removeListener(listener);
    },
  };

  /* ---------- feature settings (sponsor skip, quality, auto-skip) ---------- */

  const SETTINGS_KEY = 'settings';
  const SB_CATEGORIES = ['sponsor', 'selfpromo', 'interaction', 'intro', 'outro', 'preview', 'filler', 'music_offtopic'];
  const QUALITY_OPTIONS = ['off', 'highest', '2160', '1440', '1080', '720', '480'];
  const SETTINGS_DEFAULTS = Object.freeze({
    sbMode: 'button', // 'off' | 'button' | 'auto'
    sbCats: { sponsor: true, selfpromo: true, interaction: true, intro: false, outro: false, preview: false, filler: false, music_offtopic: false },
    sbMarkers: true,
    quality: 'off', // see QUALITY_OPTIONS
    skipIntro: true, // Netflix / JioHotstar "Skip intro" / "Skip recap"
    autoNext: false, // Netflix / JioHotstar next episode at the credits
    ytSkipAds: true, // press YouTube's own "Skip" button on skippable ads
  });

  function normSettings(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const d = SETTINGS_DEFAULTS;
    const cats = {};
    for (const c of SB_CATEGORIES) cats[c] = typeof r.sbCats?.[c] === 'boolean' ? r.sbCats[c] : d.sbCats[c];
    return {
      sbMode: ['off', 'button', 'auto'].includes(r.sbMode) ? r.sbMode : d.sbMode,
      sbCats: cats,
      sbMarkers: typeof r.sbMarkers === 'boolean' ? r.sbMarkers : d.sbMarkers,
      quality: QUALITY_OPTIONS.includes(String(r.quality)) ? String(r.quality) : d.quality,
      skipIntro: typeof r.skipIntro === 'boolean' ? r.skipIntro : d.skipIntro,
      autoNext: typeof r.autoNext === 'boolean' ? r.autoNext : d.autoNext,
      ytSkipAds: typeof r.ytSkipAds === 'boolean' ? r.ytSkipAds : d.ytSkipAds,
    };
  }

  const settings = {
    async get() {
      try {
        const r = await chrome.storage.local.get(SETTINGS_KEY);
        return normSettings(r[SETTINGS_KEY]);
      } catch {
        return normSettings(null);
      }
    },
    async set(patch) {
      try {
        const cur = await settings.get();
        const next = normSettings({ ...cur, ...patch, sbCats: { ...cur.sbCats, ...(patch?.sbCats || {}) } });
        await chrome.storage.local.set({ [SETTINGS_KEY]: next });
        return next;
      } catch {
        return null;
      }
    },
    onChange(cb) {
      const listener = (changes, area) => {
        if (area === 'local' && changes[SETTINGS_KEY]) cb(normSettings(changes[SETTINGS_KEY].newValue));
      };
      chrome.storage.onChanged.addListener(listener);
      return () => chrome.storage.onChanged.removeListener(listener);
    },
  };

  PP.core = {
    MIN, MAX, STEP, DEFAULT, PRESETS, KEY, clamp, parse, format, same, round2, store,
    SETTINGS_KEY, SETTINGS_DEFAULTS, SB_CATEGORIES, QUALITY_OPTIONS, normSettings, settings,
  };
})();
