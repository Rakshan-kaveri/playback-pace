# Playback Pace

A lightweight Chrome (Manifest V3) extension that does one thing: playback speed on **YouTube**, **Netflix** and **JioHotstar/Hotstar**.

- A compact **`1×` button** in the player. Click it for a small panel with **1× · 2× · 3× · 5×** presets, a **0.25×–5× slider** (0.05× steps) and an **exact-value field** (click the number and type something like `1.35`). There's also **Reset to 1×**.
- The button always shows the **actual** speed, for example `1.35×`.
- Your speed is **remembered** in `chrome.storage.local` and used across all three services, so it survives refreshes, the next video or episode, and Chrome restarts. It starts at 1× on a fresh install.
- A **toolbar popup** has the same controls. Use it if the in-player button can't be placed. It tells you when no supported video is active.

No analytics, no remote code, no dependencies. The only permission is `storage`, and the content scripts run on the three sites only.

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
| Any tab | The toolbar icon opens the popup. |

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
  src/content.css        styles for the inline YouTube button
  popup/                 toolbar popup
  icons/
tests/                   end-to-end tests (real Chrome + mock players)
```

- **Finding the main video.** On YouTube it's the `<video>` inside `#movie_player`. Home-page hover previews and Shorts are ignored. On Netflix it's the largest visible video, and only on `/watch/` pages. On Hotstar it's the largest visible video on `…/watch` pages; elsewhere only a large, unmuted one counts, so muted hero trailers are skipped.
- **Restoring your speed.** Every time the main video element or its source changes, the controller applies your speed. It applies it again on `loadedmetadata`, `canplay` and `playing`, plus four one-shot retries (0.25 s, 1 s, 2.5 s, 5 s). Nothing polls. Media events are caught with capture listeners on `document`, so a replaced `<video>` element is picked up automatically.
- **Player resets and your own changes.** If the rate changes and Playback Pace didn't cause it, there are two cases:
  - It came right after you clicked the site's own speed menu, or pressed YouTube's Shift+`<`/`>`. That counts as a deliberate change, so it's saved as your new speed.
  - Anything else is treated as a player reset and your speed is re-applied. If the player resets more than 5 times in 10 s, Playback Pace stops for that video and shows the actual rate with a short note, for example "JioHotstar appears to limit speed to 4× here".
- **Ads.** On YouTube, ads are detected from the player's `ad-showing` class. Ads play at their own speed, their speed is never saved, and your speed comes back when the content resumes. On Netflix and Hotstar, ad detection is best-effort (see limitations).
- **Pitch** is preserved with `preservesPitch = true`. After every change the effective rate is read back, and the button shows what is really playing.

## Tests

```bash
cd tests
./setup.sh                 # makes mock media + a local TLS cert, installs puppeteer-core
node site/server.js &      # serves mock YouTube/Netflix/Hotstar players on :8443
node e2e.test.js           # launches Chrome with the unpacked extension (CHROME=/path/to/chrome to override)
```

The suite loads the real extension in Chrome. Requests to `www.youtube.com`, `www.netflix.com` and `www.hotstar.com` are redirected to local mock players that copy each site's behaviour: startup speed resets, video-element swaps, ads, native speed menus, and a player that caps speed at 4×. The same profile is reused between launches, which is how the browser-restart cases are tested.

Branded Chrome 137+ ignores `--load-extension`. Use Chrome for Testing or Chromium for the automated tests. Normal "Load unpacked" works in any Chrome.

## Known limitations

- **Netflix and Hotstar ads.** The selectors for the ad-supported plans are best guesses and haven't been confirmed live. Hotstar mostly stitches ads into the stream, so they can't always be told apart from the show.
- **Netflix's own speed menu** only goes up to 1.5×. Speeds above that come from this extension and work through the standard video API.
- **YouTube's own menu** still says "Normal" when Playback Pace sets a custom speed, because the extension uses the video element directly. The Playback Pace button shows the true speed.
- **YouTube Shorts and embeds** on other sites aren't targeted.
- **Site redesigns** can move things. If the in-player button can't be placed, the toolbar popup still controls the speed.
