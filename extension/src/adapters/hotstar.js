/* Playback Pace — JioHotstar / Hotstar adapter.
 * Same overlay approach as Netflix: a compact button inside the player container, right edge, above
 * the control bar. Main video: on watch pages (".../watch" in the path) the largest visible <video>;
 * elsewhere only a large, unmuted video (so muted hero trailers on browse pages are ignored). */
(() => {
  'use strict';
  const PP = (globalThis.PlaybackPace = globalThis.PlaybackPace || {});
  PP.adapters = PP.adapters || {};
  if (PP.adapters.hotstar) return;

  const onWatchPage = () => /\/watch(\/|$)/.test(location.pathname);
  // Best-effort ad markers (Hotstar mostly stitches ads into the stream; not verifiable without a login).
  const AD_SELECTOR = '[class*="ad-badge" i], [class*="adBadge"], [data-testid*="ad-badge" i], [aria-label="Advertisement" i], [class*="ad-countdown" i]';

  function findMain() {
    const videos = document.querySelectorAll('video');
    if (onWatchPage()) return PP.largestVisibleVideo(videos);
    const v = PP.largestVisibleVideo(videos, window.innerWidth * window.innerHeight * 0.45);
    return v && !v.muted ? v : null;
  }

  PP.adapters.hotstar = {
    id: 'hotstar',
    name: 'JioHotstar',
    adNote: 'Ad playing. Your speed applies when the show resumes.',
    matches: (host) => /(^|\.)(jio)?hotstar\.com$/.test(host),

    findMainVideo: findMain,
    isMainVideo(v) {
      return v === findMain();
    },
    isAdPlaying() {
      return document.querySelector(AD_SELECTOR) !== null;
    },
    /** Hotstar's own speed menu: an element labelled "speed", or a menu item like "1.5x" / "Normal". */
    isNativeSpeedIntent(e) {
      if (e.type === 'keydown') return false;
      const t = e.target instanceof Element ? e.target : null;
      if (!t) return false;
      if (t.closest('[aria-label*="speed" i], [class*="speed" i], [data-testid*="speed" i]')) return true;
      const item = t.closest('li, button, [role="menuitem"], [role="menuitemradio"], [role="option"]') || t;
      const text = (item.textContent || '').trim();
      return text.length <= 12 && /^(\d+(\.\d+)?\s*[x×]|normal)$/i.test(text);
    },
    mount(ui, video) {
      const c = PP.findOverlayContainer(video);
      if (!c) return false;
      ui.mountOverlay(c, { right: 'max(2.5%, 18px)', bottom: 'max(130px, 17%)' });
      return true;
    },
    init(ctl) {
      const onNav = () => ctl.scan();
      window.addEventListener('popstate', onNav);
      return () => window.removeEventListener('popstate', onNav);
    },
  };
})();
