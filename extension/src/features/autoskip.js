/* Playback Pace — presses the sites' own skip buttons for you, the moment they appear.
 *  - Netflix / JioHotstar: "Skip intro", "Skip recap" (setting: skipIntro), and "Next episode" at the
 *    credits (setting: autoNext; only in the last 90 s / 10% so the normal next-episode control is never hit mid-show).
 *  - YouTube: the "Skip" button on skippable ads (setting: ytSkipAds). Unskippable ads are left alone.
 * Event-driven: one MutationObserver, coalesced to at most one check every 250 ms. */
(() => {
  'use strict';
  const PP = (globalThis.PlaybackPace = globalThis.PlaybackPace || {});
  if (PP.autoSkip || !PP.core) return;

  const site = PP.controller?.adapter?.id || '';
  if (!site) return;
  let cfg = PP.core.normSettings(null);

  const RULES = {
    netflix: {
      intro: ['[data-uia="player-skip-intro"]', '[data-uia="player-skip-recap"]', '[data-uia="player-skip-preplay"]'],
      next: ['[data-uia="next-episode-seamless-button"]', '[data-uia="next-episode-seamless-button-draining"]'],
      introText: /^skip (intro|recap)/i,
      nextText: /^next episode$/i,
    },
    hotstar: {
      intro: ['[data-testid*="skip-intro" i]', '[data-testid*="skip-recap" i]', '[aria-label*="skip intro" i]', '[aria-label*="skip recap" i]'],
      next: ['[data-testid*="next-episode" i]', '[aria-label*="next episode" i]'],
      introText: /^skip (intro|recap|introduction|opening|credits)$/i,
      nextText: /^(next episode|play next|watch next)/i,
    },
    youtube: {
      ad: ['.ytp-skip-ad-button', '.ytp-ad-skip-button-modern', '.ytp-ad-skip-button', 'button.ytp-ad-skip-button-container'],
    },
  };
  const rules = RULES[site];
  if (!rules) return;

  const clickedAt = new WeakMap();
  const visible = (el) => {
    if (!el?.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
  };

  function press(el) {
    const t = performance.now();
    if (t - (clickedAt.get(el) || -Infinity) < 2000) return false;
    clickedAt.set(el, t);
    el.click();
    return true;
  }

  function bySelectors(list) {
    for (const s of list || []) {
      for (const el of document.querySelectorAll(s)) if (visible(el)) return el;
    }
    return null;
  }

  function byText(re) {
    if (!re) return null;
    for (const el of document.querySelectorAll('button, [role="button"]')) {
      const text = (el.textContent || el.getAttribute('aria-label') || '').trim();
      if (text.length <= 30 && re.test(text) && visible(el)) return el;
    }
    return null;
  }

  function nearEnd() {
    const v = PP.controller?.video;
    if (!v || !Number.isFinite(v.duration) || v.duration <= 0) return false;
    return v.duration - v.currentTime < Math.min(90, v.duration * 0.1); // last 90 s (or last 10% of short videos)
  }

  function check() {
    if (site === 'youtube') {
      if (!cfg.ytSkipAds) return;
      const p = document.getElementById('movie_player');
      if (!p?.classList.contains('ad-showing')) return;
      const b = bySelectors(rules.ad);
      if (b) press(b);
      return;
    }
    if (cfg.skipIntro) {
      const b = bySelectors(rules.intro) || byText(rules.introText);
      if (b) { press(b); return; }
    }
    if (cfg.autoNext && nearEnd()) {
      const b = bySelectors(rules.next) || byText(rules.nextText);
      if (b) press(b);
    }
  }

  let pending = 0;
  const schedule = () => {
    if (pending) return;
    pending = setTimeout(() => { pending = 0; try { check(); } catch { /* ignore */ } }, 250);
  };

  const enabled = () => (site === 'youtube' ? cfg.ytSkipAds : cfg.skipIntro || cfg.autoNext);
  const mo = new MutationObserver(schedule);
  // The credits arrive with time, not always with a DOM change.
  document.addEventListener('timeupdate', (e) => {
    if (site !== 'youtube' && cfg.autoNext && e.target === PP.controller?.video && nearEnd()) schedule();
  }, true);
  function sync() {
    mo.disconnect();
    if (!enabled()) return;
    mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'aria-hidden'] });
    schedule();
  }

  PP.core.settings.get().then((s) => { cfg = s; sync(); });
  PP.core.settings.onChange((s) => { cfg = s; sync(); });

  PP.autoSkip = { check };
})();
