/* Playback Pace — YouTube adapter.
 * Main video: the <video> inside #movie_player (watch page + miniplayer). Home-page hover previews
 * live in a separate player (#inline-preview-player) and Shorts in #shorts-player; both are ignored.
 * Button: inserted into .ytp-right-controls just before the settings gear, using YouTube's own
 * .ytp-button class so it inherits height, hover and auto-hide. */
(() => {
  'use strict';
  const PP = (globalThis.PlaybackPace = globalThis.PlaybackPace || {});
  PP.adapters = PP.adapters || {};
  if (PP.adapters.youtube) return;

  let observedPlayer = null;
  let classObserver = null;
  let wasAd = false;

  const player = () => document.getElementById('movie_player');
  const isAdPlayer = (p) => !!p && (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting'));

  PP.adapters.youtube = {
    id: 'youtube',
    name: 'YouTube',
    adNote: 'Ad playing. Your speed applies when the video starts.',
    matches: (host) => host === 'www.youtube.com',

    findMainVideo() {
      const p = player();
      return p?.querySelector('video.html5-main-video') || p?.querySelector('video') || null;
    },
    isMainVideo(v) {
      return v.closest('#movie_player') !== null;
    },
    isAdPlaying() {
      return isAdPlayer(player());
    },

    /** Deliberate speed changes through YouTube's own UI: the settings menu / speed panel, or Shift+< / Shift+>. */
    isNativeSpeedIntent(e) {
      if (e.type === 'keydown') {
        const t = e.target;
        const editable = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
        return !editable && (e.key === '>' || e.key === '<');
      }
      const t = e.target instanceof Element ? e.target : null;
      return !!t?.closest('#movie_player .ytp-settings-menu, #movie_player .ytp-popup, #movie_player .ytp-panel');
    },

    mount(ui, video) {
      const p = video.closest('#movie_player');
      const rc = p?.querySelector('.ytp-chrome-bottom .ytp-right-controls') || p?.querySelector('.ytp-right-controls');
      if (!p || !rc) return false;
      const btn = ui.getInlineButton('ytp-button pp-yt-btn');
      const gear = rc.querySelector('.ytp-settings-button');
      if (gear) {
        if (btn.parentNode !== gear.parentNode || btn.nextElementSibling !== gear) gear.parentNode.insertBefore(btn, gear);
      } else if (btn.parentNode !== rc) {
        rc.insertBefore(btn, rc.firstChild);
      }
      ui.mountInline(p);
      return true;
    },

    /** Watch the player's class list for ad start/end (event-driven, no polling). */
    onVideoChanged(video, ctl) {
      const p = video?.closest('#movie_player') || null;
      if (p === observedPlayer) return;
      classObserver?.disconnect();
      classObserver = null;
      observedPlayer = p;
      if (!p) return;
      wasAd = isAdPlayer(p);
      classObserver = new MutationObserver(() => {
        const ad = isAdPlayer(p);
        if (ad !== wasAd) {
          wasAd = ad;
          ctl.onAdStateChange(ad);
        }
      });
      classObserver.observe(p, { attributes: true, attributeFilter: ['class'] });
    },

    init(ctl) {
      const onNav = () => ctl.scan();
      document.addEventListener('yt-navigate-finish', onNav);
      document.addEventListener('yt-player-updated', onNav);
      return () => {
        document.removeEventListener('yt-navigate-finish', onNav);
        document.removeEventListener('yt-player-updated', onNav);
        classObserver?.disconnect();
      };
    },
  };
})();
