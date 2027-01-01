# FloatPlayer — Picture in Picture for YouTube

_[Русская версия](README.ru.md)_

**FloatPlayer is a Chrome extension that moves a YouTube video into an always-on-top window with its own controls.** It uses Document Picture-in-Picture and relocates the real player rather than starting a second one, so playback never restarts and account, history, quality and captions survive the move. The window shows the video and one control panel: seeking, speed from 0.25x to 3x, volume up to 300%, A-B loop, night mode and a sleep timer. Shorts play in the window too, with auto-advance and search by keyword. Manifest V3, 14 locales, vitest suite, built by a shell script with no bundler.

<div align="center">

[![Star on GitHub](https://img.shields.io/github/stars/n23eos/floatplayer?style=for-the-badge&logo=github&label=Star%20this%20repo&color=FFD700&labelColor=1a1a1a)](https://github.com/n23eos/floatplayer)

</div>

- Chrome Web Store materials — [store/LISTING.md](store/LISTING.md)
- Privacy policy — [PRIVACY.md](PRIVACY.md)
- Author — [@Raincoat_talk](https://x.com/Raincoat_talk)

## Version 1.23.1

- **Core & playback hardening**: safe rollback and cleanup on PiP setup failures or early bailouts; playback hotkeys ignore modifier combinations (`Alt`, `Ctrl`, `Meta`), keep working after clicking panel buttons, and skip percentage `0–9` seeking on live streams; improved `audioBoost` sleep fade/mute state and `watchLiveStall` guards; chapters dropdown renders above side panels and closes on outside video clicks without triggering pause; Shorts PiP displays Like/Dislike buttons cleanly in the bottom panel.
- **Page & feature reliability**: saved Night Mode applies on page load; page panel stays open while typing in inputs; serialized `playlistsStore` writes prevent lost items or duplicate default playlists; 1-track playlist repeat seeks smoothly to `0`; live chat iframe unloads via `about:blank`; comments panel recovers and supports Retry on errors; SPA Shorts→Watch reaction targeting ignores hidden Shorts containers.
- **UI, CSS & accessibility**: non-disruptive `options` saving without flashing or dropping focus; accurate closing status in `popup`; improved dark-mode contrast, `:focus-visible`, `prefers-reduced-motion`, and cleaned-up CSS/localization/docs.

## Version 1.23.0

- **Personal playlists (off by default)**: enable in Settings to build and play
  your own local YouTube playlists right inside the mini-player, page panel, and
  homepage thumbnails. Supports multiple playlists, reordering, duplicate
  protection, shuffle, repeat, live toggling without reopening PiP, and JSON
  export/import in Settings.
- **Reliability & UX polish**: controls, play/pause badge, time display, and
  queue auto-advance now rebind cleanly if YouTube replaces `<video>`; fixed
  overlapping action buttons in recommendation/queue cards and raised the side
  drawer above the bottom controls in narrow windows; added click-to-play and
  Clear for the queue, Next-button queue priority, clickable Mute/Unmute on the
  volume icon, compact time display in the PiP header, Escape dismissal for side
  panels, and lighter `<head>`/metadata observers.

## Version 1.22.1

Live timing uses YouTube's native indicators instead of an inflated media
buffer. The live button returns to the broadcast edge. The popup now shows
the installed version and update checks. Chrome-prepared updates can be
applied after closing the player. Unpacked installations still require
replacing the local files and reloading the extension.

## Version 1.22

Hover over a supported video thumbnail on the YouTube homepage to show the
small FloatPlayer button beside its duration. It opens the full player and
navigates the source tab to the selected video without changing your saved
window mode. Keyboard focus also reveals the button. Ads and Shorts are excluded.

## Version 1.20

- Compact page controls with a shared More menu, pinned tools and a draggable
  handle. Position is stored relative to the player and can be reset.
- Direct speed presets: 1×, 1.25×, 1.5× and 2× on the page and in PiP.
- Shorts use a compact 3-row bottom panel, a Repeat/Next switch and history
  in More.
- The last 100 Shorts are stored on this device, with recording and clear
  controls in settings. History navigation preserves the search playlist.
- Save a channel's speed and volume from More; amplification above 100%
  requires an explicit checkbox. Manage saved profiles in settings.
- Publication date, views and channel ID are verified against the current
  video. Stale page markup falls back to the video's own YouTube watch page.

## Why it beats native PiP and other extensions

| | Chrome native PiP | Popup extensions | **FloatPlayer** |
|---|---|---|---|
| Always on top | ✅ | ❌ (ordinary window) | ✅ (Document PiP) |
| Seeking, speed, volume | ❌ | ✅ | ✅ |
| Same video stream (no restart) | ✅ | ❌ (second player) | ✅ (moves the real player) |
| Shorts with auto-advance | ❌ | ❌ | ✅ |
| Shorts by keyword, played in the window | ❌ | ❌ | ✅ |
| Clean window without YouTube UI | ❌ | ❌ | ✅ (whitelist: video only) |

Playback never restarts: the actual YouTube player moves into the window, so
your account, history, quality and captions are preserved. YouTube ads are
neither blocked nor skipped (Web Store safe).

## Version 1.19

A simpler main panel with More and pinnable tools; live settings; PiP-first
command routing and the target video's title in the popup. The per-tab queue
survives reloads, supports reordering / adding next, and retains failed items.
Shorts search cancels stale requests and shows progress, errors and position.

More includes CC, available caption languages, size and background, plus
window size presets. Caption availability depends on YouTube's player API.
The sleep timer survives closing PiP (not reloading the source tab), supports
end of video and +10 minutes, and optionally fades sound for the last ten seconds.
Window mode changes apply on the next opening. New strings are translated into
English and Russian; other locales use English for the new strings.

Hidden chat is unloaded and hidden queue thumbnails are not rendered. Timeline
fallback polling is reduced from 20 to 6 calls per minute; data events refresh
immediately. This is a call-count reduction, not a measured CPU percentage.

## Features

### Regular videos

- **Player button** (to the left of YouTube's own button group) or `Alt+P`
  pops the video into the mini-window.
- **One bottom panel** (a translucent capsule, appears on hover), symmetric
  around its centre and never breaking apart when the window is narrowed:
  - the playback row in the middle:
    `[−30] [◀ previous] [⏯ play/pause] [▶ next] [+30]`;
  - **volume 0–100%** controls native video volume; 100–300% adds smooth
    Web Audio gain. **Speed** supports 0.25x–3x with a configurable step
    plus direct `1× / 1.25× / 1.5× / 2×` presets;
  - **More** contains the tools below. Check a tool to pin it to the panel;
  - **A-B loop**: click 1 sets point A, click 2 sets point B, click 3 resets;
    plus loop for the whole video and autoplay of the next one;
  - **night mode** in two strengths and the **sleep timer** — 15–90 min
    presets or a custom value (1–720 min); the video pauses when it runs out;
  - the side-column toggle (comments, live chat, recommendations);
  - a **LIVE** badge on streams: how far behind the live edge you are, click
    to jump back to it.
- **Compact page panel on YouTube** (optional): draggable handle, direct speed
  and volume controls, two PiP mode buttons (full / clean video) and a shared
  More menu with pinnable tools.
- **Red progress strip** at the bottom: click or drag to seek, thickens on
  hover, chapter ticks on it and the chapter name in a tooltip above the panel.
  During ads a separate **white ad-progress strip** appears above it
  (the red one freezes at the video position).
- **Click zones on the video**: left third seeks back 10 s, right third
  forward 10 s, center toggles pause. A "« 10s" / "» 10s" pill flashes at
  the corresponding edge.
- **Paused state**: a translucent ▶ badge appears in the center — click it
  to resume.
- **Side column**: an arrow at the right edge opens comments (endless
  scrolling, pinned and creator comments marked), a stream's live chat, or a
  column of up to 20 recommendations (thumbnail + title) — switch videos right
  inside the window.
- **SponsorBlock**: in-video sponsor segments are highlighted in green on the
  progress strip and skipped automatically out of the box; turn auto-skip off
  and a "Skip sponsor segment" button appears inside a segment instead.
  Community data from sponsor.ajay.app (only the video ID is sent); the whole
  feature can be turned off in the options.

### Shorts

- **A button above Like** in the action rail pops the short into a vertical
  mini-window (sized for 9:16).
- **Compact 3-row bottom panel**: playback controls (`◀ / ▶`), volume slider
  with mute, and tools row (`Like/Dislike`, speed presets, auto-advance toggle,
  keyword search, and More with history, sleep timer, night mode, captions and
  window size).
- **Auto-advance**: when a short ends the next one starts automatically
  (the switch in the panel and the checkbox in the options are the same
  setting).
- **Search by keyword** (the search button): a field opens over the panel, type
  a word and press Enter — the window plays shorts found for it. Forward/back and
  auto-advance then walk that list instead of the algorithmic feed; the button
  stays highlighted while the mode is on, `Esc` or a second click turns it off.
  The search itself is a same-origin request to YouTube's own `/results` page
  (no new permissions, no third-party host), and it takes the first page of
  results (~30 shorts), stopping on the last one.
- The ◀/▶ buttons — and the `↑`/`↓` keys — scroll the Shorts feed straight from
  the window.

### Chapters and PiP modes

With controls offers the current chapter and chapter navigation when YouTube
provides chapter data. Compact mode hides the interface when the pointer leaves.
Video only uses Chrome Native PiP without custom chapter controls. Choose the
mode from either the page panel or the extension popup.

### The window

- **Drag from anywhere**: press and hold on the video, move — the window
  follows; release and it stays. Controls remain clickable.
- **Video proportions**: opening requests a size matching the video; Chrome
  may apply its own limits or a previously chosen size. More → Window size
  provides three presets and Fit video. Optional automatic fitting runs only
  when Chrome permits it. Video remains letterboxed inside the window.
- **Size memory** — stored separately for landscape videos and vertical
  Shorts. (Window position cannot be set — the Document PiP API only accepts
  a size; Chrome partially remembers where the window was on its own.)
- **The sleep timer hides the UI**: while it counts down, every panel is
  hidden even under the cursor; moving the mouse reveals them for 3 seconds.
- **Video only**: YouTube's interface inside the window is hidden by a
  whitelist rule (only the video, captions and the loading spinner survive),
  so shopping overlays, cards, endscreens and any future YouTube overlays
  can never leak in.
- **Two window modes** (in the options): "Full (with panel)" — the Document PiP
  window described above, with the panel, the progress strip and the side
  column, under Chrome's thin address strip; "Clean video (no strip)" — native
  PiP with no address strip at all, but no panels of ours either, just the
  video and the system buttons.
- **Auto-PiP** (optional, Chrome 120+): leave the tab and the video pops out
  by itself.

### Keyboard shortcuts

| Where | Keys | Action |
|---|---|---|
| Any Chrome window | `Alt+P` (⌥P on Mac) | toggle the mini-window |
| Any Chrome window | `Alt+K` / `Alt+J` / `Alt+L` | pause / −5 s / +5 s |
| Inside the window | `Space` or `K` | pause |
| Inside the window | `←` / `→` | ±5 s |
| Inside the window | `↑` / `↓` | volume ±10% (previous / next short on Shorts) |
| Inside the window | `M` | mute |

Rebind them at `chrome://extensions/shortcuts`.

### Options page

- Playback preferences: automatic window aspect fitting (`autoFit`), 10-second
  sleep timer audio fade (`sleepFade`).
- Mini-window style: "Full (with panel)" or "Clean video (no strip)".
- Auto-PiP when leaving the tab.
- Compact panel mode (hide until hover).
- Control panel size: 100–200% slider (135% by default; touch screens get a bit more).
- Panel on the YouTube page itself.
- Chat and comments background opacity (0–100%).
- SponsorBlock on/off, auto-skip on/off, and the segment categories.
- Speed slider step (0.1x / 0.25x / 0.5x) and Shorts auto-advance.
- Volume ceiling (100 / 200 / 300%).
- Personal playlists: enable/disable, JSON export/import and clear.
- Shorts history (keep last 100 locally / clear) and saved channel profiles.
- Interface: 14 locales (English fallback for newer strings outside EN/RU).

### Miscellaneous

- A feedback form (Google Form) opens when the extension is uninstalled.
- Minimal permissions: `storage` plus the youtube.com and
  sponsor.ajay.app hosts. No bundler, no remote code, no analytics.

## Installation (development)

1. `chrome://extensions` → enable Developer mode.
2. "Load unpacked" → pick the **`extension/`** folder (that one, not the
   repository root).
3. Open a video on YouTube. After updating the extension, press F5 on open
   YouTube tabs.

Build for the Web Store: `npm run build` → `dist/floatplayer-<version>.zip`.

## Honest limitations

- Chrome 116+ (older versions fall back to native PiP).
- The Chrome strip showing the site address cannot be removed — it is an
  anti-phishing requirement for every Document PiP window (it auto-hides when
  the cursor is away). For no strip at all, use "clean video" mode.
- Window transparency and click-through are impossible in the Chrome API.
- One PiP window per browser.
- Window position cannot be set programmatically (size only).
- Seeking is unavailable during YouTube ads — there is nothing to seek, the
  main video is not loaded at that moment.

## Development

```
extension/
├── manifest.json           MV3, default_locale: en
├── shared/                 settings schema, local records & playlists store
├── content/                content scripts (load order matters)
│   ├── constants.js        YouTube selectors + defaults (single edit point)
│   ├── utils.js            pure logic (covered by tests)
│   ├── ui.js               shared SVG icons and <video> rebinding observer
│   ├── settings.js         chrome.storage.sync + cache
│   ├── player-api.js       player DOM wrapper (watch + shorts + live)
│   ├── audio-boost.js      Web Audio gain (0–300% volume)
│   ├── night-mode.js       night mode over the video
│   ├── pip-tooltip.js      in-window tooltips instead of native title
│   ├── navigation.js       confirmed SPA navigation helper
│   ├── watch-queue.js      per-tab watch queue
│   ├── playlists.js        personal playlists runtime
│   ├── sleep-timer.js      tab-scoped sleep timer + audio fade
│   ├── pip-sleep.js        sleep timer popover in PiP
│   ├── window-size.js      PiP resize presets
│   ├── pip-captions.js     captions controls in PiP
│   ├── pip-search.js       Shorts keyword search popover in PiP
│   ├── pip-menu.js         More menu & tool pinning
│   ├── surface-controls.js shared controls & styles for page/PiP surfaces
│   ├── panel-position.js   draggable relative position for page panel
│   ├── shorts-runtime.js   Shorts auto-advance, loop & visit history
│   ├── channel-profiles.js per-channel speed/volume profiles
│   ├── playback-hotkeys.js in-window keyboard shortcuts
│   ├── pip-history.js      Shorts history dialog in More
│   ├── pip-playlists.js    playlists UI in PiP side drawer & page popover
│   ├── pip-controls.js     the bottom panel
│   ├── pip-progress.js     red/white progress strips, chapters, segments
│   ├── pip-related.js      recommendations & queue column
│   ├── pip-nav.js          playback buttons, click zones, pause badge
│   ├── pip-comments.js     comments in the side column
│   ├── pip-chat.js         live chat in the side column
│   ├── video-metadata.js   video date, views, channel ID & reaction counts
│   ├── pip-reactions.js    like/dislike buttons in the window
│   ├── shorts-search.js    Shorts by keyword: search, list, stepping
│   ├── pip-extras.js       mouse-wheel volume & copy link with timecode
│   ├── pip-overlay.js      page overlay while player is in PiP
│   ├── pip-controller.js   moves the player into Document PiP and back
│   ├── thumbnail-launch.js homepage thumbnail PiP & playlist buttons
│   ├── sponsor-block.js    SponsorBlock segments + auto-skip
│   ├── page-panel.js       floating control panel over the page player
│   ├── page-controls.js    page-side night mode & SVG icon builder
│   ├── inject-button.js    page buttons, SPA navigation, commands
│   ├── yt-navigate-bridge.js  MAIN world: YouTube SPA router bridge
│   └── captions-bridge.js     MAIN world: native player captions API bridge
├── pip/pip.css             PiP window styles (video-only whitelist)
├── background/             service worker (hotkeys, install/update, updates)
├── options/                options page (i18n via data-i18n)
├── popup/                  toolbar popup: tab state, mode, updates & quick switches
├── welcome/                first-run and post-update interactive guide
└── _locales/               14 languages, en is the default
```

Tests: `npm install && npm test` — Vitest suite covering DOM, async flows,
storage, i18n, and pure logic (A–B loop, speed stepping, time formatting,
SponsorBlock segments, live range, playlists, hotkeys).

## Manual E2E checklist before a release

- [ ] Regular video: pop out, every control, return via the X and the button.
- [ ] Click zones: left/center/right; ▶ badge while paused; no double toggle.
- [ ] Switching videos from the recommendations column (window survives,
      aspect rebuilt).
- [ ] Playlist: ◀/▶ from the window.
- [ ] Ads: white strip above the red one, everything restored afterwards.
- [ ] SponsorBlock: green segments, automatic skip (on a video with a segment).
- [ ] Shorts: button above Like, vertical window, ◀/▶ and ↑/↓, auto-advance.
- [ ] Shorts bottom panel: like/dislike, auto-advance toggle (syncs with
      options), search, and history in More.
- [ ] Shorts by keyword: search, ◀/▶ and auto-advance over the found list,
      `Esc` and a second click on search turn the mode off.
- [ ] Comments in the side column on a regular video; live chat on a stream.
- [ ] The chapter tooltip is drawn above the panel, not under it.
- [ ] Sleep timer: preset and "custom…", UI hides, pauses when it runs out.
- [ ] Resizing: letterboxed with no leftovers, snaps back to the aspect ratio.
- [ ] Hotkeys from another Chrome window and inside the window.
- [ ] Options apply without a page reload; en/ru locales.
- [ ] Uninstalling the extension opens the feedback form.

## Development checks

`npm run check` validates versions, JS syntax and manifest/HTML resources.
`npm run build` runs validation and tests before producing the ZIP.
`npm run preview` starts a real Document PiP fixture at
`http://127.0.0.1:8765/watch?v=AAAAAAAAAAA`; ffmpeg generates the local sample
videos. YouTube APIs and chrome.storage are mocked, so this does not establish
live YouTube compatibility. Fixture files are excluded from the extension ZIP.
See [STATUS.md](STATUS.md) for verification results and remaining limitations.

## Development with OpenSpec

Future changes use OpenSpec: proposal → specs → design → tasks → implementation
→ verification → archive. In Codex, start with
`$openspec-propose <change description>`.
Install with `npm ci`; validate specifications with `npm run spec:check`.
See [the workflow guide (Russian)](docs/openspec.md) for commands and project conventions.

## Support

FloatPlayer is free, ad-free and collects nothing. If it saves you time:

[![ETH](https://img.shields.io/badge/ETH-0x7777...88C4-blue?logo=ethereum&style=flat-square)](https://etherscan.io/address/0x77777da54702AC8789D53fc7cC6201C29a1A88C4)[![Donate](https://img.shields.io/badge/donate-crypto-orange?style=flat-square)](https://etherscan.io/address/0x77777da54702AC8789D53fc7cC6201C29a1A88C4)

[![Buy me a coffee](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/n23eos)
