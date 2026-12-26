/* Playback Pace — popup: settings for sponsor skip, forced quality and auto-skip, plus a live
 * "Picture: 1080p" line that shows the resolution the site is really sending. Built with createElement only. */
(() => {
  'use strict';
  const PP = globalThis.PlaybackPace;
  const { settings, SB_CATEGORIES } = PP.core;
  const root = document.getElementById('extras');
  const pictureEl = document.getElementById('picture');

  const CAT_LABELS = {
    sponsor: 'Sponsors', selfpromo: 'Self-promotion', interaction: 'Subscribe reminders', intro: 'Intros',
    outro: 'End cards', preview: 'Recaps / previews', filler: 'Filler / tangents', music_offtopic: 'Non-music (music videos)',
  };
  const QUALITY_LABELS = { off: 'Site decides', highest: 'Highest available', 2160: '2160p (4K)', 1440: '1440p', 1080: '1080p', 720: '720p', 480: '480p' };

  function h(tag, attrs = {}, children = []) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') el.textContent = v;
      else if (k === 'class') el.className = v;
      else el.setAttribute(k, v);
    }
    for (const c of children) el.append(c);
    return el;
  }
  const select = (id, options, labels) => h('select', { id }, options.map((o) => h('option', { value: o, text: labels[o] })));
  const checkbox = (id, text) => {
    const input = h('input', { type: 'checkbox', id });
    return { input, label: h('label', { class: 'ck', for: id }, [input, text]) };
  };

  // --- Quality
  const qSel = select('pp-quality', PP.core.QUALITY_OPTIONS, QUALITY_LABELS);
  const qualitySec = h('section', { class: 'ex' }, [
    h('h2', { text: 'Video quality' }),
    h('div', { class: 'ex-row' }, [h('label', { for: 'pp-quality', text: 'Always play at' }), qSel]),
    h('div', { class: 'ex-hint', text: 'If a video doesn\'t have that quality, the next best one below it is used.' }),
  ]);

  // --- Sponsor skip
  const sbSel = select('pp-sb', ['off', 'button', 'auto'], { off: 'Off', button: 'Show skip button', auto: 'Skip automatically' });
  const markers = checkbox('pp-sb-markers', 'Mark segments on the progress bar');
  const catBoxes = SB_CATEGORIES.map((c) => ({ c, ...checkbox(`pp-cat-${c}`, CAT_LABELS[c]) }));
  const cats = h('div', { class: 'ex-cats' }, catBoxes.map((x) => x.label));
  const sbSec = h('section', { class: 'ex' }, [
    h('h2', { text: 'YouTube sponsors & promos' }),
    h('div', { class: 'ex-row' }, [h('label', { for: 'pp-sb', text: 'In-video promotions' }), sbSel]),
    cats,
    markers.label,
    h('div', { class: 'ex-hint' }, ['Segments come from the community ', h('a', { href: 'https://sponsor.ajay.app', target: '_blank', rel: 'noopener', text: 'SponsorBlock' }), ' database.']),
  ]);

  // --- Auto-skip
  const intro = checkbox('pp-intro', 'Skip intros & recaps (Netflix, JioHotstar)');
  const next = checkbox('pp-next', 'Play next episode at the credits');
  const ads = checkbox('pp-ytads', 'Press "Skip" on skippable YouTube ads');
  const autoSec = h('section', { class: 'ex' }, [h('h2', { text: 'Auto-skip' }), intro.label, next.label, ads.label]);

  root.append(qualitySec, sbSec, autoSec);

  function fill(s) {
    qSel.value = s.quality;
    sbSel.value = s.sbMode;
    markers.input.checked = s.sbMarkers;
    for (const x of catBoxes) x.input.checked = !!s.sbCats[x.c];
    cats.hidden = s.sbMode === 'off';
    markers.input.disabled = s.sbMode === 'off';
    intro.input.checked = s.skipIntro;
    next.input.checked = s.autoNext;
    ads.input.checked = s.ytSkipAds;
  }

  qSel.addEventListener('change', () => settings.set({ quality: qSel.value }).then(refreshPicture));
  sbSel.addEventListener('change', () => settings.set({ sbMode: sbSel.value }).then((s) => s && fill(s)));
  markers.input.addEventListener('change', () => settings.set({ sbMarkers: markers.input.checked }));
  for (const x of catBoxes) x.input.addEventListener('change', () => settings.set({ sbCats: { [x.c]: x.input.checked } }));
  intro.input.addEventListener('change', () => settings.set({ skipIntro: intro.input.checked }));
  next.input.addEventListener('change', () => settings.set({ autoNext: next.input.checked }));
  ads.input.addEventListener('change', () => settings.set({ ytSkipAds: ads.input.checked }));

  // --- Picture line
  async function tabState() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) return null;
      return await chrome.tabs.sendMessage(tab.id, { type: 'pp:getState' });
    } catch {
      return null;
    }
  }

  function setPicture(parts) {
    pictureEl.textContent = '';
    for (const p of parts) {
      if (typeof p === 'string') pictureEl.append(p);
      else pictureEl.append(h(p.warn ? 'span' : 'strong', p.warn ? { class: 'warn', text: p.warn } : { text: p.b }));
    }
  }

  async function refreshPicture() {
    const st = await tabState();
    if (!st?.hasVideo || st.ad || !st.height) { setPicture([]); return; }
    const parts = ['Picture: ', { b: `${st.height}p` }];
    const q = st.extra?.quality;
    const pref = q?.pref || 'off';
    const sb = st.extra?.sponsor;
    if (pref !== 'off') {
      const want = pref === 'highest' ? null : Number(pref);
      const target = typeof q.status?.target === 'number' ? q.status.target : want;
      // A stream labelled 1080p is often 1080 wide-ish but a bit less tall (e.g. 1920×800 for cinema
      // ratios), so only warn when it's clearly below the target.
      if (target && st.height < target * 0.7) {
        parts.push(' ', { warn: `· below ${target}p. ${st.site} is sending a lower-resolution stream (browser DRM limit, plan or network), so it will look soft.` });
      } else if (q.status?.error === 'menu-unavailable') {
        parts.push(' ', { warn: '· Netflix\'s stream menu wasn\'t available, so its own choice is used.' });
      }
    }
    if (sb && sb.mode !== 'off' && st.site === 'YouTube') {
      parts.push(sb.error ? ` · Sponsor lookup failed.` : ` · ${sb.count} skippable segment${sb.count === 1 ? '' : 's'}.`);
    }
    setPicture(parts);
  }

  settings.get().then(fill);
  settings.onChange(fill);
  refreshPicture();
  setInterval(refreshPicture, 1500);
})();
