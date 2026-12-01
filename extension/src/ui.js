/* Playback Pace — in-player UI: the "1×" button and the panel above it.
 * Two mount modes:
 *  - inline:  the adapter supplies a slot in the site's own control bar (YouTube).
 *  - overlay: we float a compact button inside the player container (Netflix, Hotstar),
 *             shown on pointer activity and auto-hidden like native controls.
 * The panel always lives in a shadow root inside the player container, so it stays visible in fullscreen. */
(() => {
  'use strict';
  const PP = (globalThis.PlaybackPace = globalThis.PlaybackPace || {});
  if (PP.PaceUI) return;

  const ATTR = 'data-playback-pace';
  const IDLE_MS = 3000;

  const PANEL_CSS = `
:host{all:initial}
.pp-panel{position:absolute;box-sizing:border-box;pointer-events:auto;width:288px;max-width:calc(100% - 16px);
  padding:12px 14px 14px;border-radius:12px;background:rgba(28,28,28,.94);
  box-shadow:0 8px 28px rgba(0,0,0,.5);backdrop-filter:blur(6px);overflow:auto;
  font-family:"YouTube Sans","Roboto","Netflix Sans","Helvetica Neue",Arial,system-ui,sans-serif}
.pp-panel[hidden]{display:none}
.pp-obtn{all:unset;box-sizing:border-box;position:absolute;pointer-events:none;opacity:0;
  right:var(--pp-right,24px);bottom:var(--pp-bottom,120px);min-width:52px;height:34px;padding:0 10px;
  display:flex;align-items:center;justify-content:center;border-radius:17px;cursor:pointer;
  background:rgba(20,20,20,.72);color:#fff;font:700 15px/1 "Netflix Sans","Roboto","Helvetica Neue",Arial,system-ui,sans-serif;
  font-variant-numeric:tabular-nums;border:1px solid rgba(255,255,255,.25);transition:opacity .2s,background .12s,transform .12s}
.pp-obtn[hidden]{display:none}
.pp-obtn.pp-visible,.pp-obtn:focus-visible,.pp-obtn[aria-expanded="true"]{opacity:1;pointer-events:auto}
.pp-obtn:hover{background:rgba(60,60,60,.9);transform:scale(1.05)}
.pp-obtn:focus-visible{outline:2px solid #3ea6ff;outline-offset:2px}
`;

  // Events that must not leak to the player (which would toggle play/pause, seek, or trigger shortcuts).
  const ISOLATE = ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend',
    'keydown', 'keyup', 'keypress', 'wheel', 'contextmenu'];

  class PaceUI {
    constructor({ onSelect }) {
      this.onSelect = onSelect;
      this.isOpen = false;
      this.mode = null; // 'inline' | 'overlay' | null
      this.container = null;
      this.inlineBtn = null;
      this.mountAbort = null;
      this.idleTimer = 0;
      this.label = '1×';
      this.ariaLabel = 'Playback speed 1×';

      // Host element + shadow root (panel + optional overlay button).
      this.host = document.createElement('div');
      this.host.setAttribute(ATTR, 'root');
      this.host.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:2147483000;margin:0;padding:0;border:0;background:none;';
      this.shadow = this.host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = PANEL_CSS + PP.CONTROLS_CSS;
      this.shadow.appendChild(style);

      this.overlayBtn = document.createElement('button');
      this.overlayBtn.type = 'button';
      this.overlayBtn.className = 'pp-obtn';
      this.overlayBtn.hidden = true;
      this.wireButton(this.overlayBtn);
      this.shadow.appendChild(this.overlayBtn);

      this.panel = document.createElement('div');
      this.panel.className = 'pp-panel';
      this.panel.id = 'pp-panel';
      this.panel.setAttribute('role', 'dialog');
      this.panel.setAttribute('aria-label', 'Playback speed');
      this.panel.hidden = true;
      this.controls = PP.createSpeedControls(document, { onSelect: (v, o) => this.onSelect(v, o) });
      this.panel.appendChild(this.controls.el);
      this.shadow.appendChild(this.panel);

      for (const type of ISOLATE) {
        this.host.addEventListener(type, (e) => {
          if (type === 'keydown' && e.key === 'Escape' && this.isOpen) {
            e.preventDefault();
            this.close(true);
          }
          e.stopPropagation();
        });
      }

      this.onDocPointerDown = (e) => {
        if (!this.isOpen) return;
        const path = e.composedPath();
        if (path.includes(this.host) || (this.inlineBtn && path.includes(this.inlineBtn))) return;
        this.close(false);
      };
      this.onDocKeyDown = (e) => {
        if (this.isOpen && e.key === 'Escape') { this.close(true); }
      };
      this.onReflow = () => { if (this.isOpen) this.position(); };
    }

    wireButton(btn) {
      btn.setAttribute(ATTR, 'button');
      btn.setAttribute('aria-haspopup', 'dialog');
      btn.setAttribute('aria-expanded', 'false');
      btn.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); this.toggle(); });
      btn.addEventListener('dblclick', (e) => e.stopPropagation());
      btn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') e.stopPropagation();
        if (e.key === 'Escape' && this.isOpen) { e.preventDefault(); this.close(true); }
      });
    }

    get button() { return this.mode === 'inline' ? this.inlineBtn : this.overlayBtn; }
    get mounted() { return !!this.mode && this.host.isConnected && !!this.button?.isConnected; }

    /** Inline mode, step 1: the adapter gets our button (with the site's classes) and inserts it into its control bar. */
    getInlineButton(className) {
      if (!this.inlineBtn) {
        this.inlineBtn = document.createElement('button');
        this.inlineBtn.type = 'button';
        this.wireButton(this.inlineBtn);
      }
      if (this.inlineBtn.className !== className) this.inlineBtn.className = className;
      return this.inlineBtn;
    }

    /** Inline mode, step 2: attach the panel host to the player container. */
    mountInline(container) {
      this.prepare(container);
      this.overlayBtn.hidden = true;
      this.overlayBtn.classList.remove('pp-visible');
      this.mode = 'inline';
      this.render();
    }

    /** Overlay mode: float our own button inside the player container. */
    mountOverlay(container, { right = '24px', bottom = '120px' } = {}) {
      const changed = this.container !== container;
      this.prepare(container);
      if (this.inlineBtn) { this.inlineBtn.remove(); }
      this.overlayBtn.hidden = false;
      this.host.style.setProperty('--pp-right', right);
      this.host.style.setProperty('--pp-bottom', bottom);
      this.mode = 'overlay';
      if (changed) {
        const signal = this.mountAbort.signal;
        const show = () => this.showOverlayBriefly();
        container.addEventListener('pointermove', show, { passive: true, signal });
        container.addEventListener('pointerdown', show, { passive: true, signal });
        container.addEventListener('pointerleave', () => this.hideOverlaySoon(400), { passive: true, signal });
      }
      this.render();
    }

    /** Ensure the shadow host is inside `container` (moving it if the player changed). */
    prepare(container) {
      removeStrays(this);
      if (this.container !== container || !this.host.isConnected) {
        if (this.container !== container) {
          this.mountAbort?.abort();
          this.mountAbort = new AbortController();
          if (this.isOpen) this.close(false);
        }
        this.container = container;
        container.appendChild(this.host);
      }
    }

    unmount() {
      this.close(false);
      this.mountAbort?.abort();
      this.mountAbort = null;
      this.inlineBtn?.remove();
      this.host.remove();
      this.container = null;
      this.mode = null;
    }

    showOverlayBriefly() {
      if (this.mode !== 'overlay') return;
      this.overlayBtn.classList.add('pp-visible');
      this.hideOverlaySoon(IDLE_MS);
    }
    hideOverlaySoon(ms) {
      clearTimeout(this.idleTimer);
      this.idleTimer = setTimeout(() => {
        if (!this.isOpen) this.overlayBtn.classList.remove('pp-visible');
      }, ms);
    }

    setState({ label, ariaLabel, desired, note }) {
      this.label = label;
      this.ariaLabel = ariaLabel;
      this.controls.update({ desired, note });
      this.render();
    }

    render() {
      for (const b of [this.inlineBtn, this.overlayBtn]) {
        if (!b) continue;
        if (b.textContent !== this.label) b.textContent = this.label;
        b.setAttribute('aria-label', this.ariaLabel);
        b.title = this.ariaLabel;
      }
    }

    toggle() { this.isOpen ? this.close(true) : this.open(); }

    open() {
      if (!this.mounted) return;
      this.isOpen = true;
      this.panel.hidden = false;
      this.button.setAttribute('aria-expanded', 'true');
      this.button.setAttribute('aria-controls', 'pp-panel');
      if (this.mode === 'overlay') this.overlayBtn.classList.add('pp-visible');
      this.position();
      document.addEventListener('pointerdown', this.onDocPointerDown, true);
      document.addEventListener('keydown', this.onDocKeyDown, true);
      window.addEventListener('resize', this.onReflow);
      document.addEventListener('fullscreenchange', this.onReflow);
      this.controls.focusInitial();
    }

    close(restoreFocus) {
      if (!this.isOpen) return;
      this.isOpen = false;
      const hadFocus = this.shadow.activeElement != null;
      this.controls.revert();
      this.panel.hidden = true;
      this.button?.setAttribute('aria-expanded', 'false');
      document.removeEventListener('pointerdown', this.onDocPointerDown, true);
      document.removeEventListener('keydown', this.onDocKeyDown, true);
      window.removeEventListener('resize', this.onReflow);
      document.removeEventListener('fullscreenchange', this.onReflow);
      if (restoreFocus && hadFocus && this.button?.isConnected) this.button.focus({ preventScroll: true });
      if (this.mode === 'overlay') this.hideOverlaySoon(IDLE_MS);
    }

    /** Place the panel directly above the button, clamped inside the player container. */
    position() {
      const btn = this.button;
      if (!btn || !this.container) return;
      const c = this.host.getBoundingClientRect();
      const b = btn.getBoundingClientRect();
      const p = this.panel;
      const margin = 8;
      p.style.maxHeight = '';
      const width = Math.min(288, Math.max(160, c.width - 2 * margin));
      p.style.width = `${width}px`;
      let left = b.left + b.width / 2 - c.left - width / 2;
      left = Math.max(margin, Math.min(left, c.width - width - margin));
      const bottom = Math.max(margin, c.bottom - b.top + margin);
      const avail = c.height - bottom - margin;
      p.style.left = `${Math.round(left)}px`;
      p.style.bottom = `${Math.round(bottom)}px`;
      p.style.top = 'auto';
      if (avail < p.scrollHeight) p.style.maxHeight = `${Math.max(80, Math.floor(avail))}px`;
    }
  }

  /** Remove any duplicate Playback Pace nodes left over (e.g. from a previous extension instance). */
  function removeStrays(ui) {
    for (const n of document.querySelectorAll(`[${ATTR}]`)) {
      if (n !== ui.host && n !== ui.inlineBtn) n.remove();
    }
  }

  /** Pick the overlay container for a video: the outermost positioned ancestor roughly the video's size,
   *  constrained to the fullscreen element when one is active. */
  PP.findOverlayContainer = function findOverlayContainer(video) {
    const fs = document.fullscreenElement;
    const vr = video.getBoundingClientRect();
    let best = null;
    for (let el = video.parentElement; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      const r = el.getBoundingClientRect();
      if (r.width < vr.width - 2 || r.height < vr.height - 2) continue; // smaller wrapper, keep climbing
      if (r.width > vr.width * 1.6 + 4 || r.height > vr.height * 1.6 + 4) break; // page-level container
      if (getComputedStyle(el).position !== 'static') best = el;
      if (el === fs) break;
    }
    if (fs && fs.contains(video) && (!best || !fs.contains(best))) best = fs;
    return best || video.parentElement;
  };

  /** Largest visible <video> among candidates (ignores tiny thumbnails/previews). */
  PP.largestVisibleVideo = function largestVisibleVideo(videos, minArea = 200 * 112) {
    let best = null;
    let bestArea = minArea;
    for (const v of videos) {
      if (!v.isConnected) continue;
      const r = v.getBoundingClientRect();
      const area = r.width * r.height;
      if (area < bestArea) continue;
      const cs = getComputedStyle(v);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      best = v;
      bestArea = area;
    }
    return best;
  };

  PP.PaceUI = PaceUI;
  PP.UI_ATTR = ATTR;
})();
