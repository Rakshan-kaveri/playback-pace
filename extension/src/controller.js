/* Playback Pace — the shared speed controller. One instance per tab; the site adapter tells it which
 * <video> is the main one, whether an ad is playing, and where to put the button.
 *
 * Restore strategy (bounded, event-driven):
 *  - A "session" starts whenever the main video element or its source changes.
 *  - The saved speed is applied at session start, on loadedmetadata / canplay / playing, and by
 *    four one-shot retries (0.25s, 1s, 2.5s, 5s). No intervals, no polling.
 *  - A rate change we didn't make is either (a) a deliberate change through the site's own speed
 *    control (recent trusted click/key the adapter recognises) → adopted and saved, or (b) a player
 *    reset → re-applied, unless it happens more than 5 times in 10 s, in which case we stop fighting
 *    for that video and show the actual rate with a short explanation.
 *  - Ads and previews are never touched and their speed is never saved. */
(() => {
  'use strict';
  const PP = (globalThis.PlaybackPace = globalThis.PlaybackPace || {});
  if (PP.controllerStarted) return;
  PP.controllerStarted = true;

  const { store, clamp, format, same } = PP.core;
  const RETRY_DELAYS = [250, 1000, 2500, 5000];
  const INTENT_WINDOW_MS = 1500;
  const FIGHT_WINDOW_MS = 10000;
  const FIGHT_LIMIT = 5;
  const MEDIA_EVENTS = ['loadstart', 'loadedmetadata', 'canplay', 'playing', 'ratechange', 'emptied'];

  const adapter = Object.values(PP.adapters || {}).find((a) => a.matches(location.hostname));
  if (!adapter) return;

  const now = () => performance.now();

  class Controller {
    constructor(site) {
      this.adapter = site;
      this.desired = PP.core.DEFAULT;
      this.video = null;
      this.session = null;
      this.expect = null; // {rate, until} — the change we just made
      this.lastIntentAt = -Infinity;
      this.rejected = null; // {asked, got}
      this.retryTimers = [];
      this.reapplyTimer = 0;
      this.saveTimer = 0;
      this.lastScanAt = 0;
      this.ui = new PP.PaceUI({ onSelect: (v, o) => this.select(v, o) });
    }

    async start() {
      this.desired = await store.get();
      store.onChange((v) => {
        if (same(v, this.desired)) return;
        this.desired = v;
        this.resetSessionGuards();
        this.apply();
      });

      for (const type of MEDIA_EVENTS) document.addEventListener(type, (e) => this.onMediaEvent(e), true);
      for (const type of ['click', 'pointerup', 'keydown']) window.addEventListener(type, (e) => this.onUserInput(e), true);
      document.addEventListener('fullscreenchange', () => this.scan(true));
      document.addEventListener('visibilitychange', () => { if (!document.hidden) this.scan(true); });
      window.addEventListener('pointermove', () => this.scan(false), { passive: true });
      this.adapter.init?.(this);

      chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
        if (msg?.type === 'pp:getState') { this.scan(true); sendResponse(this.getState()); }
        return false;
      });

      this.scan(true);
    }

    /* ---------- discovery ---------- */

    /** Find the main video and make sure the button is in place. Cheap; throttled unless forced. */
    scan(force) {
      const t = now();
      if (!force && t - this.lastScanAt < 750) return;
      this.lastScanAt = t;
      const v = this.adapter.findMainVideo();
      if (v !== this.video) this.attach(v);
      else if (v && this.ui.mode === 'overlay' && PP.findOverlayContainer(v) !== this.ui.container) this.mountUI();
      else if (v && !this.ui.mounted) this.mountUI();
    }

    attach(video) {
      this.video = video;
      this.adapter.onVideoChanged?.(video, this);
      for (const fn of PP.videoListeners || []) { try { fn(video); } catch { /* feature error */ } }
      if (!video) {
        this.clearTimers();
        this.session = null;
        this.ui.unmount();
        return;
      }
      this.mountUI();
      this.newSession();
    }

    mountUI() {
      if (!this.video) return;
      let ok = false;
      try { ok = this.adapter.mount(this.ui, this.video); } catch { ok = false; }
      if (!ok) this.ui.unmount(); // popup remains as the fallback
      this.render();
    }

    /* ---------- sessions & applying ---------- */

    newSession() {
      this.clearTimers();
      this.session = { src: this.video?.currentSrc || '', resets: [], gaveUp: false, cappedAt: null };
      this.rejected = null;
      this.apply();
      this.retryTimers = RETRY_DELAYS.map((ms) => setTimeout(() => this.apply(), ms));
    }

    resetSessionGuards() {
      if (this.session) { this.session.resets = []; this.session.gaveUp = false; this.session.cappedAt = null; }
      this.rejected = null;
    }

    clearTimers() {
      this.retryTimers.forEach(clearTimeout);
      this.retryTimers = [];
      clearTimeout(this.reapplyTimer);
    }

    apply() {
      const v = this.video;
      if (v && v.isConnected && this.session && !this.session.gaveUp && !this.adapter.isAdPlaying(v)) {
        if (!same(v.playbackRate, this.desired)) this.setRate(v, this.desired);
      }
      this.render();
    }

    setRate(v, rate) {
      this.expect = { rate, until: now() + 2000 };
      try {
        if ('preservesPitch' in v) v.preservesPitch = true;
        v.playbackRate = rate;
      } catch {
        /* NotSupportedError: rate outside what the media pipeline accepts */
      }
      const got = v.playbackRate;
      this.rejected = same(got, rate) ? null : { asked: rate, got };
    }

    /* ---------- events ---------- */

    onMediaEvent(e) {
      const t = e.target;
      if (!(t instanceof HTMLVideoElement)) return;
      if (t !== this.video) {
        if (e.type !== 'ratechange' && e.type !== 'emptied' && this.adapter.isMainVideo(t)) this.scan(true);
        return;
      }
      switch (e.type) {
        case 'loadstart':
          if (t.currentSrc !== this.session?.src) this.newSession();
          break;
        case 'loadedmetadata':
        case 'canplay':
        case 'playing':
          if (this.session && t.currentSrc && t.currentSrc !== this.session.src) this.newSession();
          else this.apply();
          if (!this.ui.mounted) this.mountUI();
          break;
        case 'ratechange':
          this.onRateChange(t);
          break;
        default:
          break;
      }
    }

    onRateChange(v) {
      const r = v.playbackRate;
      const ex = this.expect;
      if (ex && now() < ex.until && same(r, ex.rate)) { this.render(); return; } // our own change
      if (this.adapter.isAdPlaying(v) || !this.session) { this.render(); return; }

      if (now() - this.lastIntentAt < INTENT_WINDOW_MS) {
        // Deliberate change through the site's own speed control → becomes the new preference.
        this.lastIntentAt = -Infinity;
        this.adopt(r);
        return;
      }
      if (same(r, this.desired)) { this.render(); return; }

      // Player reset: re-apply, but stop if the player keeps fighting.
      const s = this.session;
      const t = now();
      s.resets = s.resets.filter((x) => t - x < FIGHT_WINDOW_MS);
      s.resets.push(t);
      if (s.resets.length > FIGHT_LIMIT) {
        s.gaveUp = true;
        s.cappedAt = r;
        this.clearTimers();
        this.render();
        return;
      }
      clearTimeout(this.reapplyTimer);
      this.reapplyTimer = setTimeout(() => this.apply(), 60);
    }

    onUserInput(e) {
      if (!e.isTrusted) return;
      const path = e.composedPath();
      if (path.includes(this.ui.host) || (this.ui.inlineBtn && path.includes(this.ui.inlineBtn))) return;
      try {
        if (this.adapter.isNativeSpeedIntent(e)) this.lastIntentAt = now();
      } catch { /* ignore adapter errors */ }
    }

    onAdStateChange(isAd) {
      if (isAd) { this.render(); return; }
      // Ad finished: give the main content a fresh, bounded restore window.
      this.newSession();
    }

    /* ---------- user choices ---------- */

    /** From our panel. Live slider moves apply immediately and save shortly after. */
    select(value, { live = false } = {}) {
      const v = clamp(value);
      this.desired = v;
      this.resetSessionGuards();
      this.apply();
      clearTimeout(this.saveTimer);
      if (live) this.saveTimer = setTimeout(() => store.set(v), 300);
      else store.set(v);
    }

    /** From the site's own control. */
    adopt(rate) {
      const v = clamp(rate);
      this.desired = v;
      this.resetSessionGuards();
      if (!same(rate, v) && this.video) this.setRate(this.video, v); // outside 0.25–5: bring into range
      store.set(v);
      this.render();
    }

    /* ---------- state ---------- */

    getState() {
      const v = this.video;
      const ad = !!v && this.adapter.isAdPlaying(v);
      const actual = v ? v.playbackRate : null;
      return {
        site: this.adapter.name,
        hasVideo: !!v,
        inline: this.ui.mounted,
        desired: this.desired,
        actual,
        ad,
        height: v ? v.videoHeight || 0 : 0,
        note: this.noteText(v, ad, actual),
        extra: Object.assign({}, ...(PP.stateProviders || []).map((fn) => { try { return fn() || {}; } catch { return {}; } })),
      };
    }

    noteText(v, ad, actual) {
      if (!v) return '';
      if (ad) return this.adapter.adNote;
      const s = this.session;
      if (s?.gaveUp) {
        if (actual < this.desired) {
          return `${this.adapter.name} appears to limit speed to ${format(actual)} here (you chose ${format(this.desired)}).`;
        }
        return `${this.adapter.name} kept resetting the speed, so Playback Pace stopped overriding it for this video. Playing at ${format(actual)}.`;
      }
      if (this.rejected && !same(actual, this.desired)) {
        return `${this.adapter.name} didn't accept ${format(this.rejected.asked)}; playing at ${format(actual)}.`;
      }
      return '';
    }

    render() {
      const st = this.getState();
      const shown = st.hasVideo && !st.ad && st.actual != null ? st.actual : st.desired;
      const label = format(shown);
      const aria = st.ad ? `Playback speed ${format(st.desired)} (ad playing)` : `Playback speed ${label}`;
      this.ui.setState({ label, ariaLabel: aria, desired: st.desired, note: st.note });
    }
  }

  const ctl = new Controller(adapter);
  PP.controller = ctl;
  ctl.start();
})();
