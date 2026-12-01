/* Playback Pace — the speed controls view (presets, slider, exact value, reset).
 * Shared by the in-player panel (inside a shadow root) and the toolbar popup.
 * Built with createElement only (YouTube enforces Trusted Types, so no innerHTML). */
(() => {
  'use strict';
  const PP = (globalThis.PlaybackPace = globalThis.PlaybackPace || {});
  if (PP.createSpeedControls) return;

  PP.CONTROLS_CSS = `
.pp-controls{display:flex;flex-direction:column;gap:12px;color:#f1f1f1;font-size:13px;line-height:1.3;
  font-family:"YouTube Sans","Roboto","Netflix Sans","Helvetica Neue",Arial,system-ui,sans-serif;}
.pp-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.pp-title{font-weight:600;font-size:13px;letter-spacing:.2px;color:#fff}
.pp-reset{all:unset;cursor:pointer;font-size:12px;color:#c9c9c9;padding:4px 8px;border-radius:6px}
.pp-reset:hover{color:#fff;background:rgba(255,255,255,.12)}
.pp-presets{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
.pp-preset{all:unset;box-sizing:border-box;cursor:pointer;text-align:center;font-weight:700;font-size:16px;
  padding:9px 0;border-radius:8px;background:rgba(255,255,255,.1);color:#fff;transition:background .12s}
.pp-preset:hover{background:rgba(255,255,255,.2)}
.pp-preset[aria-pressed="true"]{background:#fff;color:#0f0f0f}
.pp-custom{display:flex;align-items:center;gap:10px}
.pp-range{flex:1;min-width:0;margin:0;accent-color:#fff;height:20px;cursor:pointer;background:transparent}
.pp-num-wrap{display:flex;align-items:center;border-radius:6px;background:rgba(255,255,255,.1);padding:0 6px 0 2px}
.pp-num-wrap:hover{background:rgba(255,255,255,.16)}
.pp-num{all:unset;box-sizing:border-box;width:3.4em;text-align:right;padding:5px 2px;font-weight:600;font-size:14px;
  color:#fff;cursor:text;font-variant-numeric:tabular-nums}
.pp-num[aria-invalid="true"]{color:#ff8a80}
.pp-x{font-weight:600;font-size:14px;color:#ddd}
.pp-note{min-height:0;font-size:12px;color:#ffd27a}
.pp-note:empty{display:none}
.pp-reset:focus-visible,.pp-preset:focus-visible,.pp-range:focus-visible{
  outline:2px solid #3ea6ff;outline-offset:2px}
.pp-num-wrap:focus-within{box-shadow:0 0 0 2px #3ea6ff}
.pp-num:focus-visible{outline:none}
`;

  function h(doc, tag, attrs = {}, children = []) {
    const el = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') el.textContent = v;
      else if (k === 'class') el.className = v;
      else el.setAttribute(k, v);
    }
    for (const c of children) el.appendChild(c);
    return el;
  }

  /**
   * @param {Document} doc
   * @param {{onSelect:(speed:number, opts:{live:boolean})=>void}} handlers
   */
  PP.createSpeedControls = function createSpeedControls(doc, { onSelect }) {
    const { PRESETS, MIN, MAX, STEP, format, parse, same, round2, DEFAULT } = PP.core;

    const reset = h(doc, 'button', { class: 'pp-reset', type: 'button', 'aria-label': 'Reset speed to 1×', text: 'Reset to 1×' });
    const head = h(doc, 'div', { class: 'pp-head' }, [h(doc, 'span', { class: 'pp-title', text: 'Playback speed' }), reset]);

    const presetBtns = PRESETS.map((p) =>
      h(doc, 'button', { class: 'pp-preset', type: 'button', 'data-speed': String(p), 'aria-pressed': 'false', 'aria-label': `${p} times speed`, text: format(p) })
    );
    const presets = h(doc, 'div', { class: 'pp-presets', role: 'group', 'aria-label': 'Speed presets' }, presetBtns);

    const range = h(doc, 'input', {
      class: 'pp-range', type: 'range', min: String(MIN), max: String(MAX), step: String(STEP), value: '1', 'aria-label': 'Custom speed',
    });
    const num = h(doc, 'input', {
      class: 'pp-num', type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false',
      'aria-label': `Exact speed, ${MIN} to ${MAX}`, value: '1',
    });
    const numWrap = h(doc, 'label', { class: 'pp-num-wrap', title: 'Click to type an exact speed' }, [num, h(doc, 'span', { class: 'pp-x', 'aria-hidden': 'true', text: '×' })]);
    const custom = h(doc, 'div', { class: 'pp-custom' }, [range, numWrap]);

    const note = h(doc, 'div', { class: 'pp-note', role: 'status', 'aria-live': 'polite' });
    const el = h(doc, 'div', { class: 'pp-controls' }, [head, presets, custom, note]);

    let desired = DEFAULT;
    let inputError = '';
    let externalNote = '';
    const renderNote = () => { note.textContent = inputError || externalNote; };

    presetBtns.forEach((btn, i) => {
      btn.addEventListener('click', () => onSelect(Number(btn.dataset.speed), { live: false }));
      btn.addEventListener('keydown', (e) => {
        let j = null;
        if (e.key === 'ArrowRight') j = (i + 1) % presetBtns.length;
        else if (e.key === 'ArrowLeft') j = (i - 1 + presetBtns.length) % presetBtns.length;
        else if (e.key === 'Home') j = 0;
        else if (e.key === 'End') j = presetBtns.length - 1;
        if (j !== null) { e.preventDefault(); presetBtns[j].focus(); }
      });
    });
    reset.addEventListener('click', () => onSelect(1, { live: false }));

    range.addEventListener('input', () => {
      const v = round2(Number(range.value));
      num.value = String(v);
      range.setAttribute('aria-valuetext', format(v));
      onSelect(v, { live: true });
    });
    range.addEventListener('change', () => onSelect(round2(Number(range.value)), { live: false }));

    const commitNum = () => {
      const v = parse(num.value);
      if (v === null) {
        inputError = `Enter a speed from ${MIN} to ${MAX}.`;
        num.setAttribute('aria-invalid', 'true');
        renderNote();
        return false;
      }
      inputError = '';
      num.removeAttribute('aria-invalid');
      renderNote();
      if (!same(v, desired)) onSelect(v, { live: false });
      num.value = String(v);
      return true;
    };
    const revertNum = () => {
      inputError = '';
      num.removeAttribute('aria-invalid');
      num.value = String(round2(desired));
      renderNote();
    };
    num.addEventListener('focus', () => num.select());
    num.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commitNum(); num.select(); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const base = parse(num.value) ?? desired;
        const next = PP.core.clamp(base + (e.key === 'ArrowUp' ? STEP : -STEP));
        num.value = String(next);
        commitNum();
      } else if (e.key === 'Escape') revertNum();
    });
    num.addEventListener('blur', () => { if (!commitNum()) revertNum(); });

    function update({ desired: d, note: n = '' }) {
      desired = d;
      externalNote = n;
      for (const b of presetBtns) b.setAttribute('aria-pressed', String(same(Number(b.dataset.speed), d)));
      range.value = String(d);
      range.setAttribute('aria-valuetext', format(d));
      if (doc.activeElement !== num && el.getRootNode().activeElement !== num) {
        num.value = String(round2(d));
        num.removeAttribute('aria-invalid');
        inputError = '';
      }
      renderNote();
    }

    function focusInitial() {
      const active = presetBtns.find((b) => b.getAttribute('aria-pressed') === 'true');
      (active || range).focus();
    }

    return { el, update, focusInitial, revert: revertNum };
  };
})();
