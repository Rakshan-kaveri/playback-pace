// End-to-end tests for the 1.1 features: forced quality, YouTube sponsor skip, auto-skip.
// Same setup as e2e.test.js (mock players on the real hostnames), plus a fake SponsorBlock server.
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');
const EXT = path.resolve(__dirname, '../extension');
const PROFILE = '/tmp/pp-profile-features';
const SB_VIDEO = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch() {
  return puppeteer.launch({
    executablePath: process.env.CHROME || '/usr/bin/google-chrome',
    headless: 'new',
    userDataDir: PROFILE,
    args: [
      `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`,
      '--host-resolver-rules=MAP www.youtube.com 127.0.0.1:8443, MAP www.netflix.com 127.0.0.1:8443, MAP www.hotstar.com 127.0.0.1:8443, MAP sponsor.ajay.app 127.0.0.1:8443',
      '--ignore-certificate-errors', '--no-proxy-server', '--autoplay-policy=no-user-gesture-required', '--no-sandbox', '--window-size=1280,800',
    ],
    defaultViewport: { width: 1280, height: 800 },
  });
}

async function extPage(browser) {
  const t = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'), { timeout: 10000 });
  const id = new URL(t.url()).host;
  const p = await browser.newPage();
  await p.goto(`chrome-extension://${id}/popup/popup.html`);
  return { p, id };
}
const setSettings = (popup, patch) => popup.evaluate((patch) => PlaybackPace.core.settings.set(patch), patch);
const sbShadow = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector('[data-playback-pace-sb="root"]')?.shadowRoot.querySelector(s);
  return el ? { hidden: el.hidden, text: el.textContent } : null;
}, sel);
const vtime = (page) => page.evaluate(() => document.querySelector('.html5-main-video').currentTime);
const seek = (page, t) => page.evaluate((t) => { document.querySelector('.html5-main-video').currentTime = t; }, t);

(async () => {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const browser = await launch();
  const { p: popup } = await extPage(browser);
  const page = await browser.newPage();

  // ---------- defaults ----------
  const d = await popup.evaluate(() => PlaybackPace.core.settings.get());
  check('SETTINGS: defaults (button mode, quality off, intro skip on)', d.sbMode === 'button' && d.quality === 'off' && d.skipIntro && !d.autoNext && d.ytSkipAds);

  // ---------- YouTube quality ----------
  await page.goto('https://www.youtube.com/watch?v=abc'); await page.waitForSelector('.pp-yt-btn'); await sleep(1500);
  check('YT QUALITY: "Site decides" leaves the player alone', (await page.evaluate(() => window.__qCalls.length)) === 0);
  await setSettings(popup, { quality: '1080' }); await sleep(800);
  check('YT QUALITY: 1080p preference applied via player API', (await page.evaluate(() => window.__q)) === 'hd1080');
  await setSettings(popup, { quality: '1440' }); await sleep(800);
  check('YT QUALITY: 1440p not offered → best below it (1080p)', (await page.evaluate(() => window.__q)) === 'hd1080');
  await setSettings(popup, { quality: '480' }); await sleep(800);
  check('YT QUALITY: 480p → "large"', (await page.evaluate(() => window.__q)) === 'large');
  await page.evaluate(() => { window.__q = 'auto'; window.ytNext(true); }); await sleep(2000);
  check('YT QUALITY: re-applied on the next video', (await page.evaluate(() => window.__q)) === 'large');

  // ---------- YouTube skippable ad ----------
  await page.evaluate(() => window.ytSkippableAd()); await sleep(1800);
  check('YT ADS: YouTube\'s own "Skip" button is pressed', (await page.evaluate(() => window.__adSkipped)) === 1);

  // ---------- Sponsor skip: button mode ----------
  await page.goto(SB_VIDEO); await page.waitForSelector('.pp-yt-btn'); await sleep(1500);
  const hits = await page.evaluate(() => fetch('/__sbhits').then((r) => r.json()));
  check('SB: lookup sends only a 4-char hash prefix, never the video ID', hits.length > 0 && hits.every((h) => /\/api\/skipSegments\/[0-9a-f]{4}\?/.test(h) && !h.includes('dQw4w9WgXcQ')), hits[0]);
  const markers = await page.evaluate(() => document.querySelectorAll('.ytp-progress-bar [data-playback-pace-sb="markers"] > div').length);
  check('SB: 2 segments marked on the progress bar', markers === 2);
  await seek(page, 5); await sleep(700);
  const b = await sbShadow(page, '.sb-btn');
  check('SB: "Skip sponsor" button appears inside the segment', b && !b.hidden && /Skip sponsor/.test(b.text), JSON.stringify(b));
  await page.evaluate(() => document.querySelector('[data-playback-pace-sb="root"]').shadowRoot.querySelector('.sb-btn').click()); await sleep(400);
  const t1 = await vtime(page);
  check('SB: clicking it jumps to the segment end', t1 >= 9 && t1 < 11, String(t1));
  check('SB: button hides after the segment', (await sbShadow(page, '.sb-btn')).hidden);
  check('SB: player did not toggle play/pause from the click', (await page.evaluate(() => window.__pauseToggles)) === 0);

  // ---------- Sponsor skip: auto mode ----------
  await setSettings(popup, { sbMode: 'auto' }); await sleep(300);
  await seek(page, 19.6); await sleep(1500);
  const t2 = await vtime(page);
  const toast = await sbShadow(page, '.sb-toast');
  check('SB AUTO: subscribe reminder skipped automatically', t2 >= 23, String(t2));
  check('SB AUTO: "Skipped … Undo" toast shown', toast && !toast.hidden && /Skipped subscribe reminder/.test(toast.text), JSON.stringify(toast));
  await page.evaluate(() => document.querySelector('[data-playback-pace-sb="root"]').shadowRoot.querySelector('.sb-undo').click()); await sleep(1200);
  const t3 = await vtime(page);
  check('SB AUTO: Undo goes back and lets it play', t3 >= 20 && t3 < 23, String(t3));
  await setSettings(popup, { sbCats: { interaction: false } }); await sleep(1200);
  check('SB: turning a category off removes its marker', (await page.evaluate(() => document.querySelectorAll('[data-playback-pace-sb="markers"] > div').length)) === 1);
  await setSettings(popup, { sbMode: 'off' }); await sleep(500);
  check('SB: off → no markers', (await page.evaluate(() => document.querySelectorAll('[data-playback-pace-sb="markers"]').length)) === 0);

  // ---------- Popup picture line ----------
  await page.bringToFront();
  const st = await popup.evaluate(async () => {
    for (const t of await chrome.tabs.query({})) {
      try { const r = await chrome.tabs.sendMessage(t.id, { type: 'pp:getState' }); if (r) return r; } catch { /* no content script */ }
    }
    return null;
  });
  check('POPUP: state reports real decoded resolution + quality info', st.height === 360 && st.extra?.quality?.pref === '480', JSON.stringify({ h: st.height, q: st.extra?.quality }));

  // ---------- Hotstar: Shaka floor + skip intro + next episode ----------
  await setSettings(popup, { quality: '1080', autoNext: true });
  await page.goto('https://www.hotstar.com/in/shows/demo/1/watch'); await sleep(1500);
  const sh = await page.evaluate(() => window.__shaka);
  check('HS QUALITY: Shaka ABR floor set to 1080p', sh.configs.some((c) => c.includes('"minHeight":1080')), sh.configs.join(' '));
  check('HS QUALITY: switched up from 360p to 1080p immediately', sh.selected === 1080);
  await page.evaluate(() => window.hsIntro()); await sleep(900);
  check('HS: "Skip Intro" pressed automatically', (await page.evaluate(() => window.__introClicks)) === 1);
  check('HS: "Next Episode" NOT pressed mid-episode', (await page.evaluate(() => window.__nextClicks)) === 0);
  await page.evaluate(() => { const v = document.querySelector('video'); v.currentTime = v.duration - 2; }); await sleep(900);
  check('HS: "Next Episode" pressed at the credits', (await page.evaluate(() => window.__nextClicks)) >= 1);
  await setSettings(popup, { quality: 'off' }); await sleep(500);
  check('HS QUALITY: off → floor removed', (await page.evaluate(() => window.__shaka.configs.at(-1))).includes('"minHeight":0'));

  // ---------- Netflix: stream menu + skip intro ----------
  await setSettings(popup, { quality: '1080' });
  await page.goto('https://www.netflix.com/watch/1'); await sleep(4500);
  check('NF QUALITY: stream menu → 1080p bitrate overridden', (await page.evaluate(() => window.__override)) === '3000 (1920x1080)', await page.evaluate(() => window.__override));
  check('NF QUALITY: stream menu closed again', (await page.evaluate(() => document.querySelector('.player-streams'))) === null);
  await page.evaluate(() => window.nfIntro()); await sleep(900);
  check('NF: "Skip Intro" pressed automatically', (await page.evaluate(() => window.__nfIntro)) === 1);
  await setSettings(popup, { skipIntro: false }); await sleep(200);
  await page.evaluate(() => window.nfIntro()); await sleep(900);
  check('NF: setting off → intro button left alone', (await page.evaluate(() => window.__nfIntro)) === 1);

  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
