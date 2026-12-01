// End-to-end tests: real Chrome (for Testing) + the unpacked extension, against mock players served
// on the real hostnames (mapped to localhost). Profile persists between launches to test restarts.
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');
const EXT = path.resolve(__dirname, '../extension');
const PROFILE = '/tmp/pp-profile';
const YT = 'https://www.youtube.com/watch?v=abc';
const NF = 'https://www.netflix.com/watch/1';
const HS = 'https://www.hotstar.com/in/shows/demo/1/watch';

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch() {
  return puppeteer.launch({
    executablePath: process.env.CHROME || '/usr/bin/google-chrome',
    headless: 'new',
    userDataDir: PROFILE,
    args: [
      `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`,
      '--host-resolver-rules=MAP www.youtube.com 127.0.0.1:8443, MAP www.netflix.com 127.0.0.1:8443, MAP www.hotstar.com 127.0.0.1:8443',
      '--ignore-certificate-errors', '--no-proxy-server', '--autoplay-policy=no-user-gesture-required', '--no-sandbox', '--window-size=1280,800',
    ],
    defaultViewport: { width: 1280, height: 800 },
  });
}

const mainRate = (page, sel = 'video') => page.evaluate((s) => document.querySelector(s)?.playbackRate, sel);
const btnCount = (page) => page.evaluate(() => document.querySelectorAll('[data-playback-pace="button"]').length
  + [...document.querySelectorAll('[data-playback-pace="root"]')].reduce((n, h) => n + h.shadowRoot.querySelectorAll('.pp-obtn:not([hidden])').length, 0));
const rootCount = (page) => page.evaluate(() => document.querySelectorAll('[data-playback-pace="root"]').length);
const ytLabel = (page) => page.evaluate(() => document.querySelector('.pp-yt-btn')?.textContent);
const ovLabel = (page) => page.evaluate(() => document.querySelector('[data-playback-pace="root"]')?.shadowRoot.querySelector('.pp-obtn')?.textContent);
const shadowEl = (page, sel) => page.evaluateHandle((s) => document.querySelector('[data-playback-pace="root"]').shadowRoot.querySelector(s), sel);
const panelOpen = (page) => page.evaluate(() => { const p = document.querySelector('[data-playback-pace="root"]')?.shadowRoot.querySelector('.pp-panel'); return !!p && !p.hidden; });
const note = (page) => page.evaluate(() => document.querySelector('[data-playback-pace="root"]')?.shadowRoot.querySelector('.pp-note')?.textContent || '');

async function waitRate(page, want, sel = 'video', ms = 4000) {
  const t = Date.now();
  let r;
  while (Date.now() - t < ms) { r = await mainRate(page, sel); if (Math.abs(r - want) < 0.005) return r; await sleep(100); }
  return r;
}
async function openYtPanel(page) { await page.click('.pp-yt-btn'); await sleep(150); }
async function clickPreset(page, s) { const h = await shadowEl(page, `.pp-preset[data-speed="${s}"]`); await h.click(); await sleep(150); }

(async () => {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  let browser = await launch();
  let page = await browser.newPage();

  // ---------- YouTube ----------
  await page.goto(YT); await page.waitForSelector('.pp-yt-btn', { timeout: 8000 });
  await sleep(1200);
  check('YT: first-install default is 1×', (await mainRate(page, '.html5-main-video')) === 1 && (await ytLabel(page)) === '1×');
  const order = await page.evaluate(() => [...document.querySelector('.ytp-right-controls').children].map((c) => c.className.split(' ').find((x) => x !== 'ytp-button')));
  check('YT: button sits just before the settings gear', order.indexOf('pp-yt-btn') === order.indexOf('ytp-settings-button') - 1, order.join(','));

  await openYtPanel(page);
  check('YT: panel opens', await panelOpen(page));
  const geo = await page.evaluate(() => { const b = document.querySelector('.pp-yt-btn').getBoundingClientRect(); const p = document.querySelector('[data-playback-pace="root"]').shadowRoot.querySelector('.pp-panel').getBoundingClientRect(); return { pb: p.bottom, bt: b.top, pl: p.left, pr: p.right, bcx: b.left + b.width / 2 }; });
  check('YT: panel is directly above the button', geo.pb <= geo.bt && geo.bt - geo.pb < 20 && geo.pl <= geo.bcx && geo.pr >= geo.bcx, JSON.stringify(geo));
  const focused = await page.evaluate(() => document.querySelector('[data-playback-pace="root"]').shadowRoot.activeElement?.dataset.speed);
  check('YT: keyboard focus moves into panel (active preset)', focused === '1');
  await page.keyboard.press('ArrowRight');
  const focused2 = await page.evaluate(() => document.querySelector('[data-playback-pace="root"]').shadowRoot.activeElement?.dataset.speed);
  check('YT: arrow keys move between presets', focused2 === '2');
  await page.keyboard.press('Escape'); await sleep(100);
  check('YT: Escape closes panel and returns focus to button', !(await panelOpen(page)) && await page.evaluate(() => document.activeElement?.classList.contains('pp-yt-btn')));

  await openYtPanel(page);
  const toggles0 = await page.evaluate(() => window.__pauseToggles);
  await clickPreset(page, 3);
  check('YT: 3× preset applies', (await mainRate(page, '.html5-main-video')) === 3 && (await ytLabel(page)) === '3×');
  check('YT: clicks in panel do not reach the player (no play/pause toggle)', (await page.evaluate(() => window.__pauseToggles)) === toggles0);
  const pressed = await page.evaluate(() => [...document.querySelector('[data-playback-pace="root"]').shadowRoot.querySelectorAll('.pp-preset[aria-pressed="true"]')].map((b) => b.dataset.speed));
  check('YT: active preset highlighted', pressed.join() === '3');
  check('YT: preview video untouched', (await mainRate(page, '#preview')) === 1);
  await page.mouse.click(5, 5); await sleep(100);
  check('YT: outside click closes panel', !(await panelOpen(page)));

  await page.reload(); await page.waitForSelector('.pp-yt-btn');
  const r3 = await waitRate(page, 3, '.html5-main-video'); await sleep(1500); // mock resets to 1 at +50ms and +700ms
  const r3b = await mainRate(page, '.html5-main-video');
  check('ACCEPT YT: 3× survives refresh (despite startup resets)', r3 === 3 && r3b === 3 && (await ytLabel(page)) === '3×', `rate=${r3b}`);

  // next video, same element
  await page.evaluate(() => window.ytNext(false)); await sleep(1500);
  check('ACCEPT YT: next video (same element) plays at 3×, one button', (await mainRate(page, '.html5-main-video')) === 3 && (await btnCount(page)) === 1 && (await rootCount(page)) === 1);
  // next video, replaced element
  await page.evaluate(() => window.ytNext(true)); await sleep(1500);
  check('ACCEPT YT: next video (replaced <video>) plays at 3×, one button', (await mainRate(page, '.html5-main-video')) === 3 && (await btnCount(page)) === 1 && (await rootCount(page)) === 1);
  for (let i = 0; i < 3; i++) { await page.evaluate((x) => window.ytNext(x), i % 2 === 0); await sleep(600); }
  check('YT: repeated navigations still one button', (await btnCount(page)) === 1 && (await rootCount(page)) === 1);

  // foreign reset without user intent -> restored, not saved
  await page.evaluate(() => window.ytReset()); await sleep(400);
  check('YT: player reset (no user action) is re-applied, not saved', (await mainRate(page, '.html5-main-video')) === 3);

  // ad: untouched, not saved, restore after
  await page.evaluate(() => window.ytAd()); await sleep(700);
  const adRate = await mainRate(page, '.html5-main-video');
  check('YT: ad plays at its own speed (not overridden)', adRate === 1, `adRate=${adRate}`);
  await sleep(2500);
  check('YT: speed restored after ad; ad speed not saved', (await mainRate(page, '.html5-main-video')) === 3);

  // native settings menu -> adopted and saved
  await page.click('.ytp-settings-button'); await page.click('#rate15'); await sleep(400);
  check('YT: deliberate change via YouTube settings menu is respected', (await mainRate(page, '.html5-main-video')) === 1.5 && (await ytLabel(page)) === '1.5×');
  await page.reload(); await page.waitForSelector('.pp-yt-btn'); await sleep(1500);
  check('YT: native 1.5× choice persisted', (await mainRate(page, '.html5-main-video')) === 1.5);

  // custom typed value
  await openYtPanel(page);
  const num = await shadowEl(page, '.pp-num'); await num.click(); await page.keyboard.type('1.35'); await page.keyboard.press('Enter'); await sleep(200);
  check('YT: typing 1.35 applies exact value', (await mainRate(page, '.html5-main-video')) === 1.35 && (await ytLabel(page)) === '1.35×');
  await page.keyboard.press('Escape');
  // invalid input
  await openYtPanel(page);
  await num.click(); await page.keyboard.type('9'); await page.keyboard.press('Enter'); await sleep(100);
  check('YT: out-of-range input rejected with message', (await mainRate(page, '.html5-main-video')) === 1.35 && /0\.25 to 5/.test(await note(page)));
  await page.keyboard.press('Escape');
  // slider
  await openYtPanel(page);
  const range = await shadowEl(page, '.pp-range'); await range.focus(); await page.keyboard.press('ArrowRight'); await sleep(500);
  check('YT: slider moves in 0.05 steps', (await mainRate(page, '.html5-main-video')) === 1.4, String(await mainRate(page, '.html5-main-video')));
  await page.keyboard.press('ArrowLeft'); await sleep(500);
  await page.keyboard.press('Escape');

  // fullscreen
  await page.click('.ytp-fullscreen-button'); await sleep(600);
  const fs1 = await page.evaluate(() => !!document.fullscreenElement && document.fullscreenElement.id === 'movie_player');
  await openYtPanel(page);
  const fsOk = await page.evaluate(() => { const root = document.querySelector('[data-playback-pace="root"]'); const p = root.shadowRoot.querySelector('.pp-panel').getBoundingClientRect(); return document.fullscreenElement?.contains(root) && p.top >= 0 && p.bottom <= innerHeight && p.width > 100; });
  await clickPreset(page, 2);
  check('ACCEPT YT: control works in fullscreen', fs1 && fsOk && (await mainRate(page, '.html5-main-video')) === 2, `fs=${fs1} panelInFs=${fsOk}`);
  await page.keyboard.press('Escape'); await page.evaluate(() => document.exitFullscreen().catch(() => {})); await sleep(300);

  // narrow window
  await page.setViewport({ width: 420, height: 700 }); await page.evaluate(() => { const p = document.getElementById('movie_player'); p.style.width = '380px'; p.style.height = '214px'; p.style.margin = '0'; });
  await openYtPanel(page);
  const narrow = await page.evaluate(() => { const r = document.querySelector('[data-playback-pace="root"]').shadowRoot.querySelector('.pp-panel').getBoundingClientRect(); const c = document.getElementById('movie_player').getBoundingClientRect(); return { l: r.left >= c.left, r: r.right <= c.right, t: r.top >= c.top - 1 }; });
  check('YT: panel fits narrow player', narrow.l && narrow.r && narrow.t, JSON.stringify(narrow));
  await page.keyboard.press('Escape');
  await page.setViewport({ width: 1280, height: 800 });

  // 1.35 then browser restart
  await page.reload(); await page.waitForSelector('.pp-yt-btn'); await sleep(800);
  await openYtPanel(page);
  const num2 = await shadowEl(page, '.pp-num'); await num2.click(); await page.keyboard.type('1.35'); await page.keyboard.press('Enter'); await sleep(400);
  await browser.close();

  browser = await launch(); page = await browser.newPage();
  await page.goto(YT); await page.waitForSelector('.pp-yt-btn'); await sleep(1500);
  check('ACCEPT YT: 1.35× survives a browser restart', (await mainRate(page, '.html5-main-video')) === 1.35 && (await ytLabel(page)) === '1.35×');

  // ---------- Netflix ----------
  const nf = await browser.newPage();
  await nf.goto(NF); await nf.waitForSelector('[data-playback-pace="root"]', { timeout: 8000 }); await sleep(1200);
  check('ACCEPT NF: saved 1.35× is the default on Netflix after restart', (await mainRate(nf)) === 1.35 && (await ovLabel(nf)) === '1.35×');
  const nfGeo = await nf.evaluate(() => { const b = document.querySelector('[data-playback-pace="root"]').shadowRoot.querySelector('.pp-obtn').getBoundingClientRect(); const s = document.querySelector('.seek').getBoundingClientRect(); const sub = document.querySelector('.subs').getBoundingClientRect(); const btns = [...document.querySelectorAll('.btns button')].map((x) => x.getBoundingClientRect()); const hit = (a, c) => !(a.right <= c.left || a.left >= c.right || a.bottom <= c.top || a.top >= c.bottom); const subText = document.createRange(); subText.selectNodeContents(document.querySelector('.subs')); const st = subText.getBoundingClientRect(); return { seek: hit(b, s), subs: hit(b, st), btns: btns.some((x) => hit(b, x)) }; });
  check('NF: overlay button clear of seek bar, subtitles, buttons (mock layout)', !nfGeo.seek && !nfGeo.subs && !nfGeo.btns, JSON.stringify(nfGeo));
  await nf.mouse.move(600, 400); await nf.mouse.move(640, 420); await sleep(200);
  const visible = await nf.evaluate(() => document.querySelector('[data-playback-pace="root"]').shadowRoot.querySelector('.pp-obtn').classList.contains('pp-visible'));
  await sleep(3400);
  const hidden = await nf.evaluate(() => !document.querySelector('[data-playback-pace="root"]').shadowRoot.querySelector('.pp-obtn').classList.contains('pp-visible'));
  check('NF: button shows on pointer activity and auto-hides', visible && hidden);
  await nf.mouse.move(600, 400); await nf.mouse.move(610, 410); await sleep(200);
  (await shadowEl(nf, '.pp-obtn')).click(); await sleep(200);
  await clickPreset(nf, 1);
  check('ACCEPT NF: selecting 1× clears the custom speed', (await mainRate(nf)) === 1 && (await ovLabel(nf)) === '1×' && await nf.evaluate(() => !document.querySelector('[data-playback-pace="root"]').shadowRoot.querySelector('.pp-preset[aria-pressed="true"][data-speed="3"]')));
  await clickPreset(nf, 3);
  await nf.reload(); await nf.waitForSelector('[data-playback-pace="root"]'); await sleep(1200);
  check('ACCEPT NF: 3× survives refresh', (await mainRate(nf)) === 3);
  await nf.evaluate(() => window.nfNext()); await sleep(1500);
  check('ACCEPT NF: next episode (remounted player) at 3×, one button', (await mainRate(nf)) === 3 && (await btnCount(nf)) === 1 && (await rootCount(nf)) === 1);
  await nf.click('[data-uia=control-speed]'); await nf.click('#nf15'); await sleep(400);
  check('NF: deliberate change via Netflix speed menu is saved', (await mainRate(nf)) === 1.5 && (await ovLabel(nf)) === '1.5×');
  await nf.click('[data-uia=control-fullscreen]'); await sleep(600);
  await nf.mouse.move(600, 400); await nf.mouse.move(620, 400); await sleep(300);
  const nfFs = await nf.evaluate(() => { const r = document.querySelector('[data-playback-pace="root"]'); return !!document.fullscreenElement && document.fullscreenElement.contains(r); });
  (await shadowEl(nf, '.pp-obtn')).click(); await sleep(200);
  await clickPreset(nf, 2);
  check('ACCEPT NF: control works in fullscreen', nfFs && (await mainRate(nf)) === 2, `inFs=${nfFs}`);
  await nf.evaluate(() => document.exitFullscreen().catch(() => {})); await sleep(300);
  await nf.evaluate(() => window.nfBrowse()); await sleep(1200);
  check('NF: browse-page billboard preview untouched, no button', (await mainRate(nf, '#billboard')) === 1 && (await rootCount(nf)) === 0);
  await nf.close();

  // ---------- Hotstar ----------
  const hs = await browser.newPage();
  await hs.goto(HS); await hs.waitForSelector('[data-playback-pace="root"]', { timeout: 8000 }); await sleep(1200);
  check('HS: saved 2× applied on Hotstar', (await mainRate(hs)) === 2 && (await ovLabel(hs)) === '2×');
  await hs.mouse.move(500, 300); await hs.mouse.move(520, 300); await sleep(200);
  (await shadowEl(hs, '.pp-obtn')).click(); await sleep(200);
  await clickPreset(hs, 5); await sleep(1500);
  const capRate = await mainRate(hs); const capLabel = await ovLabel(hs); const capNote = await note(hs);
  check('HS: player that caps at 4× → button shows actual 4× with explanation, no endless fight', capRate === 4 && capLabel === '4×' && /limit/.test(capNote), `${capLabel} / "${capNote}"`);
  const evts = await hs.evaluate(() => new Promise((res) => { let n = 0; const v = document.querySelector('video'); const f = () => n++; v.addEventListener('ratechange', f); setTimeout(() => { v.removeEventListener('ratechange', f); res(n); }, 2000); }));
  check('HS: no continuous re-applying after giving up', evts === 0, `ratechanges in 2s: ${evts}`);
  await clickPreset(hs, 3); await sleep(300);
  check('HS: choosing an accepted speed recovers (3×)', (await mainRate(hs)) === 3 && (await note(hs)) === '');
  await hs.reload(); await hs.waitForSelector('[data-playback-pace="root"]'); await sleep(1200);
  check('ACCEPT HS: 3× survives refresh', (await mainRate(hs)) === 3);
  await hs.click('#fs'); await sleep(600);
  await hs.mouse.move(500, 300); await hs.mouse.move(520, 310); await sleep(400);
  const hsFs = await hs.evaluate(() => { const r = document.querySelector('[data-playback-pace="root"]'); return !!document.fullscreenElement && document.fullscreenElement.contains(r); });
  (await shadowEl(hs, '.pp-obtn')).click(); await sleep(200);
  await clickPreset(hs, 2);
  check('ACCEPT HS: control works in fullscreen', hsFs && (await mainRate(hs)) === 2, `inFs=${hsFs}`);
  await hs.evaluate(() => document.exitFullscreen().catch(() => {}));

  // ---------- Popup ----------
  const extId = require('crypto').createHash('sha256').update(EXT).digest('hex').slice(0, 32).replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
  if (extId) {
    const pp = await browser.newPage();
    await pp.goto(`chrome-extension://${extId}/popup/popup.html`); await sleep(500);
    const st = await pp.$eval('#status', (e) => e.textContent);
    check('POPUP: says no supported video when tab has none', /No supported video/.test(st), st);
    await (await pp.$('.pp-preset[data-speed="5"]')).click(); await sleep(300);
    await hs.bringToFront(); await sleep(800);
    check('POPUP: choosing 5× updates open player tabs via storage', Math.abs((await mainRate(page, '.html5-main-video')) - 5) < 0.01, String(await mainRate(page, '.html5-main-video')));
  } else check('POPUP: extension id found', false, 'no extension target');

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(results, null, 2));
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
