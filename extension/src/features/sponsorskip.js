/* Playback Pace — YouTube sponsor / promo skipping (segments from the SponsorBlock community database).
 *  - "button" mode: a "Skip sponsor ▸" button appears in the player while a segment is playing,
 *    in the same spot and style as YouTube's own skip button.
 *  - "auto" mode: the segment is skipped as soon as it starts, with a 5 s "Skipped · Undo" toast.
 *  - Optional coloured markers on the progress bar show where the segments are.
 * Ads are never touched here (YouTube's own ads are handled by autoskip.js). */
(() => {
  'use strict';
  const PP = (globalThis.PlaybackPace = globalThis.PlaybackPace || {});
  if (PP.sponsorSkip || location.hostname !== 'www.youtube.com' || !PP.core) return;

  const { settings } = PP.core;
  const LABELS = {
    sponsor: 'sponsor', selfpromo: 'self-promo', interaction: 'subscribe reminder', intro: 'intro',
    outro: 'end cards', preview: 'recap', filler: 'filler', music_offtopic: 'non-music part',
  };
  const COLORS = {
    sponsor: '#00d400', selfpromo: '#ffff00', interaction: '#cc00ff', intro: '#00ffff',
    outro: '#0202ed', preview: '#008fd6', filler: '#7300ff', music_offtopic: '#ff9900',
  };
  const ATTR = 'data-playback-pace-sb';

  const CSS = `
:host{all:initial}
.sb-btn{all:unset;box-sizing:border-box;position:absolute;right:0;bottom:calc(var(--pp-sb-bottom,72px));pointer-events:auto;
  display:flex;align-items:center;gap:8px;height:40px;padding:0 14px 0 18px;cursor:pointer;
  background:rgba(0,0,0,.72);color:#fff;border:1px solid rgba(255,255,255,.35);border-right:0;border-radius:20px 0 0 20px;
  font:500 15px/1 "YouTube Sans","Roboto",Arial,sans-serif;transition:background .12s,opacity .2s;opacity:1}
.sb-btn:hover{background:rgba(40,40,40,.9)}
.sb-btn:focus-visible{outline:2px solid #3ea6ff;outline-offset:2px}
.sb-btn[hidden],.sb-toast[hidden]{display:none}
.sb-dot{width:9px;height:9px;border-radius:50%;flex:none}
.sb-arrow{font-size:18px;line-height:1}
.sb-toast{position:absolute;left:12px;bottom:calc(var(--pp-sb-bottom,72px));pointer-events:auto;display:flex;align-items:center;gap:12px;
  padding:9px 10px 9px 14px;border-radius:8px;background:rgba(28,28,28,.94);color:#fff;
  font:400 14px/1.2 "YouTube Sans","Roboto",Arial,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.4)}
.sb-undo{all:unset;cursor:pointer;color:#3ea6ff;font-weight:600;padding:4px 8px;border-radius:6px}
.sb-undo:hover{background:rgba(62,166,255,.15)}
`;

  let cfg = PP.core.normSettings(null);
  let ready = false; // settings loaded
  let video = null;
  let videoId = null;
  let segments = [];
  let reqSeq = 0;
  let lastError = '';
  const autoSkipped = new Set(); // uuids auto-skipped this video (don't fight the user if they seek back)
  const undone = new Set(); // uuids the user chose to watch
  let toastTimer = 0;

  /* ---------- UI (shadow DOM, inside #movie_player so it works in fullscreen) ---------- */

  const host = document.createElement('div');
  host.setAttribute(ATTR, 'root');
  host.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:2147482990;margin:0;padding:0;border:0;background:none;';
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = CSS;
  shadow.appendChild(style);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'sb-btn';
  btn.hidden = true;
  const dot = document.createElement('span');
  dot.className = 'sb-dot';
  const btnText = document.createElement('span');
  const arrow = document.createElement('span');
  arrow.className = 'sb-arrow';
  arrow.textContent = '⏭';
  btn.append(dot, btnText, arrow);
  shadow.appendChild(btn);

  const toast = document.createElement('div');
  toast.className = 'sb-toast';
  toast.hidden = true;
  toast.setAttribute('role', 'status');
  const toastText = document.createElement('span');
  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'sb-undo';
  undoBtn.textContent = 'Undo';
  toast.append(toastText, undoBtn);
  shadow.appendChild(toast);

  // Keep clicks from reaching the player (which would toggle play/pause).
  for (const type of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'keydown', 'keyup']) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }

  let btnSeg = null;
  let toastSeg = null;
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    if (btnSeg) skip(btnSeg);
  });
  undoBtn.addEventListener('click', (e) => {
    e.preventDefault();
    if (toastSeg && video) {
      undone.add(toastSeg.uuid);
      video.currentTime = toastSeg.start;
    }
    hideToast();
  });

  const player = () => document.getElementById('movie_player');
  const isAd = () => !!player()?.classList.contains('ad-showing');

  function mountHost() {
    const p = player();
    if (!p) return false;
    if (host.parentNode !== p) p.appendChild(host);
    // Sit just above the control bar.
    const bar = p.querySelector('.ytp-chrome-bottom');
    const h = bar ? bar.getBoundingClientRect().height : 48;
    host.style.setProperty('--pp-sb-bottom', `${Math.round(h + 22)}px`);
    for (const n of document.querySelectorAll(`[${ATTR}="root"]`)) if (n !== host) n.remove();
    return true;
  }

  function showButton(seg) {
    if (!mountHost()) return;
    btnSeg = seg;
    const label = `Skip ${LABELS[seg.category] || 'segment'}`;
    if (btnText.textContent !== label) btnText.textContent = label;
    dot.style.background = COLORS[seg.category] || '#fff';
    btn.setAttribute('aria-label', label);
    btn.hidden = false;
  }
  function hideButton() {
    btnSeg = null;
    btn.hidden = true;
  }
  function showToast(seg) {
    if (!mountHost()) return;
    toastSeg = seg;
    toastText.textContent = `Skipped ${LABELS[seg.category] || 'segment'}`;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 5000);
  }
  function hideToast() {
    clearTimeout(toastTimer);
    toastSeg = null;
    toast.hidden = true;
  }

  /* ---------- progress-bar markers ---------- */

  let markerBox = null;
  function renderMarkers() {
    const p = player();
    const bar = p?.querySelector('.ytp-progress-bar');
    const dur = video?.duration;
    const want = cfg.sbMode !== 'off' && cfg.sbMarkers && segments.length && bar && Number.isFinite(dur) && dur > 0;
    if (!want) {
      markerBox?.remove();
      return;
    }
    if (!markerBox) {
      markerBox = document.createElement('div');
      markerBox.setAttribute(ATTR, 'markers');
      markerBox.style.cssText = 'position:absolute;left:0;right:0;top:0;bottom:0;pointer-events:none;z-index:40;';
    }
    if (markerBox.parentNode !== bar) bar.appendChild(markerBox);
    markerBox.textContent = '';
    for (const s of segments) {
      const m = document.createElement('div');
      const left = (Math.max(0, s.start) / dur) * 100;
      const width = Math.max(0.25, ((Math.min(dur, s.end) - Math.max(0, s.start)) / dur) * 100);
      m.style.cssText = `position:absolute;top:0;bottom:0;left:${left}%;width:${width}%;background:${COLORS[s.category] || '#fff'};opacity:.75;`;
      m.title = LABELS[s.category] || s.category;
      markerBox.appendChild(m);
    }
  }

  /* ---------- segments ---------- */

  function currentVideoId() {
    try {
      const u = new URL(location.href);
      if (u.pathname === '/watch') return u.searchParams.get('v');
      const m = u.pathname.match(/^\/(?:live|embed)\/([\w-]{11})/);
      if (m) return m[1];
    } catch { /* ignore */ }
    return document.querySelector('ytd-watch-flexy')?.getAttribute('video-id') || null; // miniplayer
  }

  async function refresh() {
    if (!ready) return;
    const id = currentVideoId();
    if (id === videoId) return;
    videoId = id;
    segments = [];
    autoSkipped.clear();
    undone.clear();
    hideButton();
    hideToast();
    renderMarkers();
    if (!id || cfg.sbMode === 'off') return;
    const cats = Object.entries(cfg.sbCats).filter(([, on]) => on).map(([c]) => c);
    if (!cats.length) return;
    const seq = ++reqSeq;
    let res = null;
    try {
      res = await chrome.runtime.sendMessage({ type: 'pp:sb-segments', videoId: id, categories: cats });
    } catch (e) {
      res = { ok: false, segments: [], error: String(e?.message || e) };
    }
    if (seq !== reqSeq || id !== videoId) return; // navigated meanwhile
    lastError = res?.ok ? '' : res?.error || 'lookup failed';
    segments = (res?.segments || []).filter((s) => cfg.sbCats[s.category]);
    renderMarkers();
    tick();
  }

  function refetch() {
    videoId = null; // force
    refresh();
  }

  function skip(seg, auto = false) {
    if (!video) return;
    const dur = Number.isFinite(video.duration) ? video.duration : Infinity;
    video.currentTime = Math.min(seg.end, dur);
    hideButton();
    if (auto) {
      autoSkipped.add(seg.uuid);
      showToast(seg);
    }
  }

  function tick() {
    if (!video || cfg.sbMode === 'off' || !segments.length || isAd()) { hideButton(); return; }
    const t = video.currentTime;
    const seg = segments.find((s) => t >= s.start && t < s.end - 0.25 && !undone.has(s.uuid));
    if (!seg) { hideButton(); return; }
    if (cfg.sbMode === 'auto') {
      if (!autoSkipped.has(seg.uuid)) skip(seg, true);
      else hideButton();
    } else {
      showButton(seg);
    }
    if (markerBox && !markerBox.isConnected) renderMarkers();
  }

  /* ---------- wiring ---------- */

  function setVideo(v) {
    video = v && v.closest?.('#movie_player') ? v : null;
    refresh();
  }

  document.addEventListener('timeupdate', (e) => { if (e.target === video) tick(); }, true);
  document.addEventListener('seeked', (e) => { if (e.target === video) tick(); }, true);
  document.addEventListener('durationchange', (e) => { if (e.target === video) renderMarkers(); }, true);
  document.addEventListener('loadedmetadata', (e) => { if (e.target === video) { refresh(); renderMarkers(); } }, true);
  document.addEventListener('yt-navigate-finish', () => refresh());
  document.addEventListener('fullscreenchange', () => { mountHost(); renderMarkers(); });

  (PP.videoListeners = PP.videoListeners || []).push(setVideo);
  (PP.stateProviders = PP.stateProviders || []).push(() => ({
    sponsor: { mode: cfg.sbMode, count: segments.length, error: lastError },
  }));

  settings.get().then((s) => {
    cfg = s;
    ready = true;
    setVideo(PP.controller?.video || player()?.querySelector('video'));
  });
  settings.onChange((s) => {
    const catsChanged = JSON.stringify(s.sbCats) !== JSON.stringify(cfg.sbCats);
    const modeChanged = (s.sbMode === 'off') !== (cfg.sbMode === 'off');
    cfg = s;
    if (catsChanged || modeChanged) refetch();
    else { renderMarkers(); tick(); }
  });

  PP.sponsorSkip = { refresh, get segments() { return segments; } };
})();
