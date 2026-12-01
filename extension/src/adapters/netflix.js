/* Playback Pace — Netflix adapter.
 * Netflix's control bar is a React tree that unmounts when idle, so injecting into it is fragile.
 * Instead we float a compact button inside the player container, at the right edge above the
 * seek bar (clear of centred subtitles and of Netflix's own buttons), auto-hidden with pointer idle.
 * Main video: only on /watch/ pages; the largest visible <video> (title-card previews on browse
 * pages are ignored). */
(() => {
  'use strict';
  const PP = (globalThis.PlaybackPace = globalThis.PlaybackPace || {});
  PP.adapters = PP.adapters || {};
  if (PP.adapters.netflix) return;

  // Best-effort ad markers for the ad-supported plan (not verifiable without that plan).
  const AD_SELECTOR = '[data-uia*="ad-break" i], [data-uia*="ads-info" i], [data-uia*="advert" i], [data-uia*="ad-countdown" i]';

  PP.adapters.netflix = {
    id: 'netflix',
    name: 'Netflix',
    adNote: 'Ad playing. Your speed applies when the show resumes.',
    matches: (host) => host === 'www.netflix.com',

    findMainVideo() {
      if (!location.pathname.startsWith('/watch')) return null;
      return PP.largestVisibleVideo(document.querySelectorAll('video'));
    },
    isMainVideo(v) {
      return location.pathname.startsWith('/watch') && v === this.findMainVideo();
    },
    isAdPlaying() {
      return document.querySelector(AD_SELECTOR) !== null;
    },
    /** Netflix's own speed menu (0.5×–1.5×). */
    isNativeSpeedIntent(e) {
      if (e.type === 'keydown') return false;
      const t = e.target instanceof Element ? e.target : null;
      return !!t?.closest('[data-uia*="speed" i], [data-uia*="playback-rate" i]');
    },
    mount(ui, video) {
      const c = PP.findOverlayContainer(video);
      if (!c) return false;
      ui.mountOverlay(c, { right: 'max(3%, 20px)', bottom: 'max(150px, 19%)' });
      return true;
    },
    init(ctl) {
      const onNav = () => ctl.scan();
      window.addEventListener('popstate', onNav);
      return () => window.removeEventListener('popstate', onNav);
    },
  };
})();
