/* Playback Pace — forced quality, page-world half (manifest "world": "MAIN", document_start).
 * Runs in the page's own JS context because the player APIs live there. It has no chrome.* access:
 * the isolated content script (features/quality.js) sends the preference with a DOM CustomEvent
 * ("pp:quality-pref", detail = 'off' | 'highest' | '2160' | …) and we report back with
 * "pp:quality-status" (detail = JSON string).
 *
 *  - YouTube: movie_player.setPlaybackQualityRange(q, q) — the same call YouTube's own quality menu
 *    makes — re-applied on every new video, after ads and whenever the player changes it.
 *  - Shaka Player (used by many streaming sites, which may include JioHotstar): if the page exposes
 *    window.shaka, we catch every Player and set abr.restrictions.minHeight to your quality (or the
 *    best the stream offers below it). Adaptive bitrate stays on above that floor, so the picture
 *    can't silently drop to a blurry low rung, but it can still go higher. */
(() => {
  'use strict';
  if (window.__playbackPaceQuality) return;
  window.__playbackPaceQuality = true;

  const host = location.hostname;
  const IS_YT = host === 'www.youtube.com';
  let pref = 'off';

  const wantHeight = () => (pref === 'highest' ? Infinity : Number(pref) || 0);
  const report = (o) => {
    try { document.dispatchEvent(new CustomEvent('pp:quality-status', { detail: JSON.stringify(o) })); } catch { /* ignore */ }
  };

  /* ---------------- YouTube ---------------- */

  const YT_H = { highres: 4320, hd2880: 2880, hd2160: 2160, hd1440: 1440, hd1080: 1080, hd720: 720, large: 480, medium: 360, small: 240, tiny: 144 };
  let ytTimers = [];

  function ytApply() {
    if (pref === 'off') return;
    const p = document.getElementById('movie_player');
    if (!p || typeof p.getAvailableQualityLevels !== 'function') return;
    if (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting')) return;
    let levels;
    try { levels = (p.getAvailableQualityLevels() || []).filter((l) => l in YT_H); } catch { return; }
    if (!levels.length) return;
    levels.sort((a, b) => YT_H[b] - YT_H[a]);
    const want = wantHeight();
    const target = levels.find((l) => YT_H[l] <= want) || levels[levels.length - 1];
    let cur = '';
    try { cur = p.getPlaybackQuality?.() || ''; } catch { /* ignore */ }
    if (cur !== target) {
      try { p.setPlaybackQualityRange?.(target, target); } catch { /* ignore */ }
      try { p.setPlaybackQuality?.(target); } catch { /* ignore */ }
    }
    report({ site: 'youtube', target: YT_H[target], available: levels.map((l) => YT_H[l]) });
  }

  function ytSchedule() {
    ytTimers.forEach(clearTimeout);
    ytTimers = [0, 400, 1500, 4000].map((ms) => setTimeout(ytApply, ms));
  }

  if (IS_YT) {
    document.addEventListener('yt-navigate-finish', ytSchedule);
    document.addEventListener('yt-player-updated', ytSchedule);
    for (const t of ['loadeddata', 'playing']) {
      document.addEventListener(t, (e) => {
        if (e.target instanceof HTMLVideoElement && e.target.closest('#movie_player')) ytSchedule();
      }, true);
    }
    // Re-apply if the player quietly switches quality (e.g. its own "auto" kicking back in).
    let hooked = null;
    const hookPlayer = () => {
      const p = document.getElementById('movie_player');
      if (!p || p === hooked || typeof p.addEventListener !== 'function') return;
      hooked = p;
      try {
        p.addEventListener('onPlaybackQualityChange', () => setTimeout(ytApply, 250));
        p.addEventListener('onStateChange', (s) => { if (s === 1 || s === -1) ytSchedule(); });
      } catch { /* ignore */ }
    };
    document.addEventListener('yt-navigate-finish', hookPlayer);
    document.addEventListener('yt-player-updated', hookPlayer);
    document.addEventListener('playing', hookPlayer, true);
  }

  /* ---------------- Shaka Player (generic; JioHotstar and others) ---------------- */

  const players = new Set();

  function shakaApply(pl) {
    let tracks;
    try { tracks = pl.getVariantTracks?.() || []; } catch { return; }
    const heights = [...new Set(tracks.map((t) => t.height).filter((h) => h > 0))].sort((a, b) => b - a);
    if (!heights.length) return;
    let floor = 0;
    if (pref !== 'off') {
      const want = wantHeight();
      floor = heights.find((h) => h <= want) || heights[heights.length - 1];
    }
    if (pl.__ppFloor !== floor) {
      pl.__ppFloor = floor;
      try { pl.configure({ abr: { restrictions: { minHeight: floor } } }); } catch { /* ignore */ }
      // Switch right away instead of waiting for ABR's next decision.
      const active = tracks.find((t) => t.active);
      if (floor && active && active.height < floor) {
        const best = tracks.filter((t) => t.height === floor).sort((a, b) => b.bandwidth - a.bandwidth)[0];
        try { if (best) pl.selectVariantTrack(best, true); } catch { /* ignore */ }
      }
    }
    report({ site: 'shaka', target: floor || null, available: heights });
  }

  function track(pl) {
    if (!pl || players.has(pl)) return;
    players.add(pl);
    const again = () => shakaApply(pl);
    try {
      for (const ev of ['trackschanged', 'loaded', 'streaming', 'variantchanged']) pl.addEventListener(ev, again);
    } catch { /* ignore */ }
  }

  function hookShaka(sh) {
    try {
      const P = sh?.Player;
      if (typeof P !== 'function' || P.prototype.__ppHooked) return;
      P.prototype.__ppHooked = true;
      for (const m of ['load', 'attach']) {
        const orig = P.prototype[m];
        if (typeof orig !== 'function') continue;
        P.prototype[m] = function ppHooked(...args) {
          track(this);
          return orig.apply(this, args);
        };
      }
    } catch { /* ignore */ }
  }

  if (!IS_YT) {
    if (window.shaka) hookShaka(window.shaka);
    else {
      try {
        let value;
        Object.defineProperty(window, 'shaka', {
          configurable: true,
          enumerable: true,
          get: () => value,
          set: (v) => { value = v; hookShaka(v); },
        });
      } catch { /* ignore */ }
    }
  }

  /* ---------------- preference from the isolated script ---------------- */

  document.addEventListener('pp:quality-pref', (e) => {
    const v = String(e.detail || 'off');
    if (!/^(off|highest|\d{3,4})$/.test(v)) return;
    const changed = v !== pref;
    pref = v;
    if (IS_YT) { if (changed) ytSchedule(); return; }
    for (const pl of players) { if (changed) pl.__ppFloor = undefined; shakaApply(pl); }
  });
  document.dispatchEvent(new CustomEvent('pp:quality-hello'));
})();
