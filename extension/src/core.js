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

  PP.core = { MIN, MAX, STEP, DEFAULT, PRESETS, KEY, clamp, parse, format, same, round2, store };
})();
