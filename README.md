# Playback Pace

A lightweight Chrome (Manifest V3) extension for **YouTube**, **Netflix** and **JioHotstar/Hotstar**: playback speed, forced video quality, sponsor skipping and auto-skip.

### On real YouTube

**Skip sponsor button + sponsor markers on the progress bar** (green = sponsor, yellow = self-promo), with the `2×` speed button in the controls:

![Playback Pace on YouTube: Skip sponsor button and coloured sponsor markers on the progress bar](docs/images/youtube-real-skip-sponsor.jpg)

**Speed panel opened from the `2×` button:**

![Playback Pace speed panel open in the YouTube player](docs/images/youtube-real-speed-panel.jpg)

### More views

| Speed panel in the player | Skip sponsor (like YouTube Premium) |
|---|---|
| ![Playback speed panel in the YouTube player](docs/images/youtube-speed-panel.png) | ![Skip sponsor button and coloured segment markers on the progress bar](docs/images/youtube-skip-sponsor.png) |
| **Auto-skip with Undo** | **Toolbar popup with all settings** |
| ![Toast saying "Skipped subscribe reminder" with an Undo button](docs/images/youtube-auto-skipped.png) | <img src="docs/images/popup.png" alt="Popup with speed, video quality, sponsor and auto-skip settings" width="288"> |

<sub>The "More views" screenshots come from the mock players used by the automated tests, so the player around the Playback Pace UI is simplified.</sub>

## Features

**Playback speed** (all three sites)
- A compact **`1×` button** in the player. Click it for **1× · 2× · 3× · 5×** presets, a **0.25×–5× slider** (0.05× steps), an **exact-value field** (type `1.35`) and **Reset to 1×**.
- The button always shows the **actual** speed. Your speed is **remembered** across videos, sites, refreshes and Chrome restarts.

**Forced video quality** (new in 1.1)
- Pick **Highest available, 2160p, 1440p, 1080p, 720p or 480p** in the popup. If a video doesn't have that quality, the next best one below it is used.
- **YouTube:** set through the player's own quality API on every video, after ads, and again if the player quietly drops back to "Auto".
- **JioHotstar:** if the page's player is Shaka Player (exposed as `window.shaka`), Playback Pace sets a **minimum resolution** for its adaptive streaming, so it can't drift down to a blurry low rung. It can still go higher. See [why Hotstar can still look blurry](#why-hotstar-or-netflix-can-still-look-blurry).
- **Netflix:** uses Netflix's built-in stream menu (Ctrl+Alt+Shift+S) to pin the best bitrate it offers your browser, once per episode.
- The popup shows the **real picture resolution** the site is sending (for example "Picture: 720p · below 1080p"), so you can tell when a stream is soft and why.

**Skip sponsors on YouTube** (new in 1.1)
- **Show skip button** (default): a **"Skip sponsor ⏭"** button appears in the player while a sponsor read is playing, like YouTube Premium's skip button.
- **Skip automatically:** jumps over it as soon as it starts and shows **"Skipped sponsor · Undo"** for 5 seconds.
- Choose what counts: sponsors, self-promotion, subscribe reminders (on by default), plus intros, end cards, recaps, filler and non-music sections.
- Coloured **markers on the progress bar** show where the segments are.
- Segment times come from the community [SponsorBlock](https://sponsor.ajay.app) database.

**Auto-skip** (new in 1.1)
- **Skip intros & recaps** on Netflix and JioHotstar by pressing their own "Skip intro" / "Skip recap" buttons (on by default).
- **Play next episode at the credits** (off by default). It only presses "Next episode" in the last 90 seconds, so the normal next-episode control is never hit mid-show.
- **Press "Skip" on skippable YouTube ads** as soon as the button appears (on by default). Unskippable ads are left alone.

**Privacy.** No analytics, no remote code, no dependencies. Permissions: `storage`, plus access to `sponsor.ajay.app` for the sponsor lookup. That lookup never sends the video ID: it sends the first 4 characters of the ID's SHA-256 hash and picks the right video out of the matching results locally. Content scripts run on the three sites only.

## Install (Load unpacked)

1. Unzip the download. You'll have a `playback-pace/` folder with `extension/` inside it.
2. Open Chrome and go to `chrome://extensions`.
3. Turn on **Developer mode** (top-right switch).
4. Click **Load unpacked** and select the **`playback-pace/extension`** folder (the one with `manifest.json` in it).
5. Optional: click the puzzle icon in the toolbar and pin **Playback Pace**.
6. Reload any YouTube, Netflix or Hotstar tab that was already open.

To update after you change the code, click the **reload** icon on the extension's card in `chrome://extensions`, then refresh the video tab.

## Using it

| Where | How |
|---|---|
| YouTube | `1×` button in the bottom-right controls, just left of the ⚙ settings gear. It hides with the controls. |
| Netflix / Hotstar | A small `1×` pill at the right edge of the player, above the seek bar. It appears when you move the mouse and hides after 3 s of no movement. |
| Any tab | The toolbar icon opens the popup: speed, video quality, sponsor and auto-skip settings, and the current picture resolution. |
| YouTube sponsors | "Skip sponsor ⏭" appears at the bottom-right of the player during a segment. In auto mode, use **Undo** on the toast to watch it. |

Keyboard: Tab to the button and press Enter or Space. Focus goes to the active preset. ←/→ move between presets. The slider and number field take ↑/↓. Enter applies a typed value. **Esc** or a click outside closes the panel. All of this works in fullscreen.

## How it works

```
extension/
  manifest.json
  src/core.js            constants, parse/format, chrome.storage wrapper (shared with popup)
  src/controls.js        presets + slider + exact field view (shared with popup)
  src/ui.js              in-player button + panel (shadow DOM), inline or overlay mount
  src/controller.js      the single speed controller
  src/adapters/*.js      youtube / netflix / hotstar: main-video, ad, native-control and placement rules
  src/features/quality.js      forced quality: settings bridge, Netflix stream menu, resolution report
  src/features/sponsorskip.js  YouTube sponsor skip button, auto-skip + Undo, progress-bar markers
  src/features/autoskip.js     presses the sites' own skip-intro / next-episode / skip-ad buttons
  src/main/quality-main.js     page-world script: YouTube quality API + Shaka Player floor
  background.js          service worker: SponsorBlock lookup (hash-prefix, cached 10 min)
  src/content.css        styles for the inline YouTube button
  popup/                 toolbar popup (popup.js = speed, extras.js = the other settings)
  icons/
docs/images/             README screenshots (regenerate with tests/screenshots.js)
tests/                   end-to-end tests (real Chrome + mock players)
```

- **Finding the main video.** On YouTube it's the `<video>` inside `#movie_player`. Home-page hover previews and Shorts are ignored. On Netflix it's the largest visible video, and only on `/watch/` pages. On Hotstar it's the largest visible video on `…/watch` pages; elsewhere only a large, unmuted one counts, so muted hero trailers are skipped.
- **Restoring your speed.** Every time the main video element or its source changes, the controller applies your speed. It applies it again on `loadedmetadata`, `canplay` and `playing`, plus four one-shot retries (0.25 s, 1 s, 2.5 s, 5 s). Nothing polls. Media events are caught with capture listeners on `document`, so a replaced `<video>` element is picked up automatically.
- **Player resets and your own changes.** If the rate changes and Playback Pace didn't cause it, there are two cases:
  - It came right after you clicked the site's own speed menu, or pressed YouTube's Shift+`<`/`>`. That counts as a deliberate change, so it's saved as your new speed.
  - Anything else is treated as a player reset and your speed is re-applied. If the player resets more than 5 times in 10 s, Playback Pace stops for that video and shows the actual rate with a short note, for example "JioHotstar appears to limit speed to 4× here".
- **Ads.** On YouTube, ads are detected from the player's `ad-showing` class. Ads play at their own speed, their speed is never saved, and your speed comes back when the content resumes. On Netflix and Hotstar, ad detection is best-effort (see limitations).
- **Pitch** is preserved with `preservesPitch = true`. After every change the effective rate is read back, and the button shows what is really playing.
- **Forced quality.** YouTube's quality API and Shaka Player only exist in the page's own JavaScript, so `src/main/quality-main.js` runs there (`"world": "MAIN"`, at `document_start` so it can catch Shaka as it loads). The normal content script sends it your preference through a DOM event. It has no access to extension APIs.
- **Sponsor segments** are looked up once per video by the background worker and cached. The skip button and toast live in a shadow root inside the player, so they work in fullscreen and don't clash with YouTube's styles.

## Tests

```bash
cd tests
./setup.sh                 # makes mock media + a local TLS cert, installs puppeteer-core
node site/server.js &      # serves mock YouTube/Netflix/Hotstar players on :8443
node e2e.test.js           # speed: launches Chrome with the unpacked extension (CHROME=/path/to/chrome to override)
node features.test.js      # quality, sponsor skip, auto-skip (uses a fake SponsorBlock server)
node screenshots.js        # regenerates docs/images/
```

The suite loads the real extension in Chrome. Requests to `www.youtube.com`, `www.netflix.com` and `www.hotstar.com` are redirected to local mock players that copy each site's behaviour: startup speed resets, video-element swaps, ads, native speed menus, and a player that caps speed at 4×. The same profile is reused between launches, which is how the browser-restart cases are tested.

Branded Chrome 137+ ignores `--load-extension`. Use Chrome for Testing or Chromium for the automated tests. Normal "Load unpacked" works in any Chrome.

## Why Hotstar or Netflix can still look blurry

Picking 1080p in a menu doesn't guarantee a 1080p picture. Common causes:

- **Browser DRM level.** Desktop Chrome uses software Widevine. Streaming services often cap browsers like that below their top quality, for example 720p on Netflix in Chrome. Microsoft Edge on Windows or the official apps can get more. No extension can get around this: the higher-quality stream is never sent.
- **Adaptive streaming dropping down.** On a slow or unsteady connection the player switches to a lower rung. On JioHotstar, Playback Pace's minimum-resolution floor stops this when the player is reachable. A higher floor needs more bandwidth, so expect buffering on a weak connection.
- **The stream itself.** Some titles are only encoded in lower resolutions or with heavy compression, so even the top rung looks soft.

The popup's **Picture** line shows the resolution actually being decoded, so you can see which case you're in.

## Known limitations

- **Forced quality on JioHotstar** works only when its player is exposed as Shaka Player (`window.shaka`). That couldn't be verified on the live site without a subscription. If it isn't, the setting does nothing there and the site's own quality choice is used. The Picture line still works.
- **Netflix's stream menu** (Ctrl+Alt+Shift+S) is an unofficial debug panel. If Netflix removes or changes it, the popup says so and Netflix's own choice is used. A pinned bitrate also stops Netflix from adapting, so on a slow connection it may buffer.
- **Skip-intro / next-episode / skip-ad buttons** are found by their labels and the sites' own markers. A redesign can rename them, which stops auto-skip until the selectors are updated. YouTube may also ignore programmatic clicks on its skip-ad button.
- **Sponsor segments** are community-submitted, so new or less popular videos may have none, and times can be slightly off.

- **Netflix and Hotstar ads.** The selectors for the ad-supported plans are best guesses and haven't been confirmed live. Hotstar mostly stitches ads into the stream, so they can't always be told apart from the show.
- **Netflix's own speed menu** only goes up to 1.5×. Speeds above that come from this extension and work through the standard video API.
- **YouTube's own menu** still says "Normal" when Playback Pace sets a custom speed, because the extension uses the video element directly. The Playback Pace button shows the true speed.
- **YouTube Shorts and embeds** on other sites aren't targeted.
- **Site redesigns** can move things. If the in-player button can't be placed, the toolbar popup still controls the speed.
