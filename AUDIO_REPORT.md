# DeFraggle v0.4 — Mechanical Hard Drive Audio Report

Branch: `feature/mechanical-audio` (based on `main` at `9cdbaf8`, verified v0.3 Endless implementation)

---

## 1. Overview & Audio Asset

DeFraggle v0.4 adds optional authentic mechanical hard drive audio using the user-supplied 10-minute recording `sound.mp3` (`600.03 s`, 44.1 kHz stereo, 256 kbps MP3, `~19.2 MB`).

After initial procedural Web Audio prototyping, the audio engine in `js/audio.js` was replaced with a lightweight streaming HTML5 Audio dual-deck looper that plays `sound.mp3` directly and crossfades smoothly across the 10-minute loop boundary during extended Endless sessions.

---

## 2. Streaming & Smooth Auto-Loop Architecture (`js/audio.js`)

Decoding a 10-minute stereo 44.1 kHz MP3 into an uncompressed Web Audio `AudioBuffer` would require ~211 MB of RAM and multi-second startup latency. Instead, `createAudioEngine()` streams `sound.mp3` progressively using two lazily-created `HTMLAudioElement` decks:

- **Lazy loading (`preload="none"`):** No audio elements are created and `sound.mp3` is not fetched until the user enables sound in **Sound Properties** or clicks **Preview Sound**.
- **Dual-deck crossfade looping:**
  - Normally, only the active deck plays while the standby deck stays paused at `0:00`.
  - When `timeupdate` reports `<= 2.5 s` remaining before `duration`, the standby deck starts from `0:00` and fades up to target volume while the active deck fades smoothly to `0`, pauses, and rewinds to `0:00`.
  - Both decks also set `el.loop = true` and register an `ended` fallback so playback keeps looping even if browser timer throttling delays a `timeupdate` event.
- **Click-free gain ramping:** A single bounded `25 ms` fade interval runs *only* while a fade or crossfade is active and clears itself immediately when idle.

### Configurable Parameters (`AUDIO_DEFAULTS` & `AUDIO_CONFIG` in `js/audio.js`)

| Parameter | Value | Purpose |
|---|---:|---|
| `AUDIO_DEFAULTS.enabled` | `false` | Disabled by default |
| `AUDIO_DEFAULTS.volume` | `0.25` | Conservative 25% initial volume |
| `AUDIO_CONFIG.src` | `"sound.mp3"` | Audio source path |
| `AUDIO_CONFIG.fadeInMs` | `380 ms` | Smooth fade-in on Start, Resume, Preview |
| `AUDIO_CONFIG.fadeOutMs` | `520 ms` | Smooth fade-out on Stop, Close, Classic finish |
| `AUDIO_CONFIG.pauseFadeMs` | `180 ms` | Quick smooth fade on Pause, Reset, Disable |
| `AUDIO_CONFIG.muteFadeMs` | `100 ms` | Smooth mute/unmute transition |
| `AUDIO_CONFIG.crossfadeSec` | `2.5 s` | Overlap crossfade window at the 10-minute loop point |
| `AUDIO_CONFIG.previewDurationMs` | `4200 ms` | Preview snippet length |

---

## 3. UI & Simulation Integration

- **Sound Properties dialog (`#sound-dialog`):** Accessible from the toolbar **Sound** button or **Start → Sound Properties**, reusing DeFraggle's modal `shell.inert`, focus trap, backdrop guard, and `Escape` focus restoration. Contains:
  - **Enable hard drive sounds** checkbox (unchecked by default)
  - **Master Volume** slider (`0–100%`, default `25%`)
  - **Preview Sound** button (plays a ~4.2 s preview even while sound is disabled; cancels cleanly when closing the dialog)
  - **OK** button
- **Taskbar Mute button (`#task-mute`):** Compact speaker icon + label next to the Win98 taskbar clock (`aria-pressed`), independently muting/unmuting output without altering the enabled setting.
- **Session lifecycle sync (`js/main.js`):**
  - **Analyze / Defragment (Classic & Endless):** Smoothly fades in and plays `sound.mp3`; stays playing smoothly across Endless passes.
  - **Pause / Resume:** Smoothly fades out and pauses while preserving `currentTime`, then fades back in from the exact paused position on Resume.
  - **Stop / Close / Classic Complete:** Smoothly fades out and pauses both decks.
  - **Reset:** Smoothly fades out, pauses, and rewinds to `0:00`.
  - **Hidden tab (`visibilitychange`):** Immediately pauses playback when hidden; fades back in when visible if an active unpaused session is running.
  - **Page exit (`pagehide` / `beforeunload`):** Disposes decks, clears timers, and removes event listeners.

---

## 4. Actual Test Results

### Unit & Lifecycle Suite (`npm run test:unit`)

- `test/invariants.mjs`: **Passed**
- `test/animate.mjs`: **Passed**
- `test/activity.mjs`: **Passed**
- `test/audio.mjs`: **Passed** — verified disabled-by-default lazy initialization, graceful unavailable-Audio fallback, fade-in/fade-out, volume clamping, smooth mute/unmute, pause/resume position preservation, **4 consecutive 10-minute dual-deck crossfade loop cycles** (still only 2 decks, zero leaked timers), preview-while-disabled cleanup, hidden-tab pause/resume, stop/reset/close, and `dispose()` listener cleanup.

### Multi-Browser Playwright Suite (`npm run test:browser`)

Verified with **0 console errors** and **0 page errors** across all three browsers (test server includes `audio/mpeg` MIME and HTTP `206 Partial Content` `Range` support):

- **Chromium:** Passed
- **Firefox:** Passed
- **WebKit:** Passed

---

## 5. Known Limitations & Notes

- **Asset size (`sound.mp3`, ~19.2 MB):** Because `preload="none"` is set, visitors who leave sound disabled never download the MP3. Static hosts (such as Vercel) serve MP3s with HTTP byte-range streaming automatically; note that Python's built-in `http.server` for local dev serves the file sequentially without `206 Partial Content` range headers (which still plays and loops fine linearly).
- **Licensing / distribution:** Ensure you have distribution rights for `sound.mp3` before pushing or deploying it to a public repository or live site.
