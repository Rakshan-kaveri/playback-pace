/* Playback Pace — toolbar popup. Same controls as the in-player panel; always works as a fallback.
 * Choosing a speed here writes chrome.storage.local, which every open player tab picks up. */
(() => {
  'use strict';
  const PP = globalThis.PlaybackPace;
  const { store, format, same } = PP.core;

  const style = document.createElement('style');
  style.textContent = PP.CONTROLS_CSS;
  document.head.appendChild(style);

  const statusEl = document.getElementById('status');
  let desired = PP.core.DEFAULT;
  let tabState = null;
  let saveTimer = 0;

  const controls = PP.createSpeedControls(document, {
    onSelect(v, { live }) {
      desired = v;
      render();
      clearTimeout(saveTimer);
      if (live) saveTimer = setTimeout(() => store.set(v).then(refreshSoon), 150);
      else store.set(v).then(refreshSoon);
    },
  });
  document.getElementById('controls').appendChild(controls.el);

  function setStatus(parts) {
    statusEl.textContent = '';
    for (const p of parts) {
      if (typeof p === 'string') statusEl.append(p);
      else { const s = document.createElement('strong'); s.textContent = p.b; statusEl.append(s); }
    }
  }

  function render() {
    const note = tabState?.note || '';
    controls.update({ desired, note });
    if (!tabState) {
      setStatus(['No supported video is active in this tab. Your choice is saved as the default for YouTube, Netflix and JioHotstar.']);
    } else if (!tabState.hasVideo) {
      setStatus([`No supported video is active on ${tabState.site} right now. Your choice is saved as the default.`]);
    } else {
      const parts = [`${tabState.site}: playing at `, { b: format(tabState.actual) }];
      if (tabState.ad) parts.push(' (ad)');
      parts.push('.');
      if (!tabState.inline) parts.push(' The in-player button could not be placed on this page, so use these controls.');
      setStatus(parts);
    }
  }

  async function queryTab() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) return null;
      const res = await chrome.tabs.sendMessage(tab.id, { type: 'pp:getState' });
      return res && typeof res === 'object' ? res : null;
    } catch {
      return null; // no content script in this tab (unsupported site, or page opened before install)
    }
  }

  let refreshT = 0;
  function refreshSoon() {
    clearTimeout(refreshT);
    refreshT = setTimeout(async () => {
      tabState = await queryTab();
      if (tabState && !same(tabState.desired, desired)) desired = tabState.desired;
      render();
    }, 250);
  }

  (async () => {
    desired = await store.get();
    tabState = await queryTab();
    if (tabState) desired = tabState.desired;
    render();
    controls.focusInitial();
  })();
})();
