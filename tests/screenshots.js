// Regenerates the README screenshots in docs/images/ from the real extension running on the mock players.
// Run after setup.sh with the mock server up:  node site/server.js &  node screenshots.js
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');
const EXT = path.resolve(__dirname, '../extension');
const OUT = path.resolve(__dirname, '../docs/images');
const PROFILE = '/tmp/pp-profile-shots';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', userDataDir: PROFILE,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`,
      '--host-resolver-rules=MAP www.youtube.com 127.0.0.1:8443, MAP www.netflix.com 127.0.0.1:8443, MAP www.hotstar.com 127.0.0.1:8443, MAP sponsor.ajay.app 127.0.0.1:8443',
      '--ignore-certificate-errors', '--no-proxy-server', '--autoplay-policy=no-user-gesture-required', '--no-sandbox'],
    defaultViewport: { width: 1280, height: 800, deviceScaleFactor: 2 },
  });
  const sw = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'));
  const id = new URL(sw.url()).host;
  const page = await browser.newPage();
  const shot = async (name, el, pad = 0) => {
    const box = await (await page.$(el)).boundingBox();
    await page.screenshot({ path: path.join(OUT, name), clip: { x: box.x - pad, y: box.y - pad, width: box.width + 2 * pad, height: box.height + 2 * pad } });
    console.log('saved', name);
  };
  const pause = () => page.evaluate(() => document.querySelector('video.html5-main-video, video').pause());
  // Calm background instead of the colour-bar test pattern, keeping the current position.
  const calm = () => page.evaluate(() => new Promise((res) => {
    const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
    const t = v.currentTime; v.src = '/media/shot.webm';
    v.addEventListener('loadeddata', () => { v.currentTime = t; setTimeout(res, 200); }, { once: true });
  }));

  // 1. YouTube speed button + panel
  await page.goto('https://www.youtube.com/watch?v=abc'); await page.waitForSelector('.pp-yt-btn'); await sleep(1500); await calm();
  await page.click('.pp-yt-btn'); await sleep(300);
  const h = await page.evaluateHandle(() => document.querySelector('[data-playback-pace="root"]').shadowRoot.querySelector('.pp-preset[data-speed="2"]'));
  await h.click(); await sleep(400); await pause();
  await shot('youtube-speed-panel.png', '#movie_player');
  await page.keyboard.press('Escape');

  // 2. Sponsor skip button + progress-bar markers
  await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ'); await page.waitForSelector('.pp-yt-btn'); await sleep(1500);
  await calm();
  await page.evaluate(() => { const v = document.querySelector('.html5-main-video'); v.playbackRate = 1; v.currentTime = 5; }); await sleep(700); await pause();
  await shot('youtube-skip-sponsor.png', '#movie_player');

  // 3. Auto-skip toast
  const popup = await browser.newPage();
  await popup.goto(`chrome-extension://${id}/popup/popup.html`);
  await popup.evaluate(() => PlaybackPace.core.settings.set({ sbMode: 'auto' }));
  await page.bringToFront();
  await page.evaluate(() => { const v = document.querySelector('.html5-main-video'); v.currentTime = 19.5; v.play(); }); await sleep(1500); await pause();
  await shot('youtube-auto-skipped.png', '#movie_player');
  await popup.evaluate(() => PlaybackPace.core.settings.set({ sbMode: 'button', quality: '1080' }));

  // 4. Popup with all settings
  await popup.setViewport({ width: 288, height: 900, deviceScaleFactor: 2 });
  await popup.reload(); await sleep(800);
  await popup.evaluate(() => document.activeElement?.blur());
  const ph = await popup.evaluate(() => Math.ceil(document.querySelector('main').getBoundingClientRect().height));
  await popup.screenshot({ path: path.join(OUT, 'popup.png'), clip: { x: 0, y: 0, width: 288, height: ph } });
  console.log('saved popup.png');

  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
