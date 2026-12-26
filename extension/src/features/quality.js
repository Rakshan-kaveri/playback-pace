/* Playback Pace — forced quality, isolated-world half.
 *  - Passes the saved preference to the page-world script (src/main/quality-main.js) for YouTube and
 *    Shaka-based players (JioHotstar).
 *  - Netflix: uses Netflix's own built-in stream menu (Ctrl+Alt+Shift+S → "Video Bitrate" → Override)
 *    to pin the top bitrate it offers this browser, once per title. Netflix decides what's on that list:
 *    plan, title and browser DRM limits still apply.
 *  - Reports the real decoded resolution (video.videoHeight) so the popup can say when a site is
 *    sending a lower-resolution stream than you asked for — the usual cause of a "1080p but blurry" picture. */
(() => {
  'use strict';
  const PP = (globalThis.PlaybackPace = globalThis.PlaybackPace || {});
  if (PP.quality || !PP.core) return;

  const { settings } = PP.core;
  const site = PP.controller?.adapter?.id || '';
  let pref = 'off';
  let status = null; // last report from the page-world script
  let video = null;
  let netflixDoneFor = '';

  const send = () => document.dispatchEvent(new CustomEvent('pp:quality-pref', { detail: pref }));

  document.addEventListener('pp:quality-hello', send);
  document.addEventListener('pp:quality-status', (e) => {
    try { status = JSON.parse(e.detail); } catch { /* ignore */ }
  });

  /* ---------- Netflix stream menu ---------- */

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const visible = (el) => !!el && el.getClientRects().length > 0;

  function toggleNetflixMenu() {
    const init = { key: 'S', code: 'KeyS', keyCode: 83, which: 83, ctrlKey: true, altKey: true, shiftKey: true, bubbles: true, cancelable: true };
    (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', init));
    (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keyup', init));
  }

  function findNetflixVideoSelect(root) {
    // The menu has labelled <select>s: "Audio Bitrate", "Video Bitrate / VMAF", "CDN"…
    for (const sel of root.querySelectorAll('select')) {
      const label = (sel.parentElement?.textContent || '').toLowerCase();
      if (label.includes('video bitrate')) return sel;
    }
    return null;
  }

  function pickOption(sel) {
    const opts = [...sel.options];
    if (!opts.length) return null;
    const heightOf = (o) => Number((o.textContent.match(/(\d{3,4})p\b/) || o.textContent.match(/\d{3,4}x(\d{3,4})/) || [])[1]) || 0;
    const bitrateOf = (o) => Number((o.textContent.match(/\d+/) || [0])[0]);
    const want = pref === 'highest' ? Infinity : Number(pref);
    const labelled = opts.filter(heightOf);
    if (labelled.length && Number.isFinite(want)) {
      const ok = labelled.filter((o) => heightOf(o) <= want);
      const pool = ok.length ? ok : labelled;
      return pool.sort((a, b) => heightOf(b) - heightOf(a) || bitrateOf(b) - bitrateOf(a))[0];
    }
    return opts.sort((a, b) => bitrateOf(b) - bitrateOf(a))[0];
  }

  async function applyNetflix() {
    if (pref === 'off' || !video || !location.pathname.startsWith('/watch')) return;
    const key = location.pathname;
    if (netflixDoneFor === key) return;
    netflixDoneFor = key;
    toggleNetflixMenu();
    let sel = null;
    for (let i = 0; i < 10 && !sel; i++) { await sleep(150); sel = findNetflixVideoSelect(document); }
    if (!sel) { status = { site: 'netflix', target: null, error: 'menu-unavailable' }; return; }
    const panel = sel.closest('div[class*="player-streams"]') || sel.parentElement?.parentElement || document;
    const opt = pickOption(sel);
    if (opt) {
      for (const o of sel.options) o.selected = o === opt;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const override = [...panel.querySelectorAll('button')].find((b) => /override/i.test(b.textContent));
    override?.click();
    status = { site: 'netflix', target: opt ? opt.textContent.trim() : null };
    await sleep(300);
    if (visible(sel)) toggleNetflixMenu(); // close it if it's still open
  }

  /* ---------- wiring ---------- */

  function onVideo(v) {
    video = v;
    // Already playing when we got here (content scripts load at document_idle)?
    if (site === 'netflix' && v && !v.paused && netflixDoneFor !== location.pathname) setTimeout(applyNetflix, 2500);
  }
  if (site === 'netflix') {
    // Once per title (the path changes for every episode), a moment after playback starts.
    document.addEventListener('playing', (e) => {
      if (e.target === video && netflixDoneFor !== location.pathname) setTimeout(applyNetflix, 2500);
    }, true);
  }

  (PP.videoListeners = PP.videoListeners || []).push(onVideo);
  (PP.stateProviders = PP.stateProviders || []).push(() => ({ quality: { pref, status } }));

  settings.get().then((s) => { pref = s.quality; send(); });
  settings.onChange((s) => {
    if (s.quality === pref) return;
    pref = s.quality;
    netflixDoneFor = '';
    send();
    if (site === 'netflix') applyNetflix();
  });

  PP.quality = { get pref() { return pref; }, get status() { return status; } };
})();
