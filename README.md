# DeFraggle 💾

Remember when defragmenting your hard drive meant watching hundreds of colorful little squares rearrange themselves?

I wanted to bring that experience back.

DeFraggle is a browser-based recreation of the classic Windows 98 Disk Defragmenter. No installation, no downloads, no actual hard drives. Just a little bit of computing nostalgia.

**[Try DeFraggle in your browser](https://defraggle.vercel.app/)**

## What it does

- Four simulated hard drives with different fragmentation patterns.
- **Endless mode (default):** Runs continuously until you press Stop or close the window — analyzing, defragmenting, and simulating everyday Windows 98 background computer activity (creating temp files, updating browser cache, saving documents and game data, deleting old files) between passes so the virtual drive genuinely evolves over time.
- **Classic mode:** Runs a single finite defragmentation pass and displays the completion summary dialog when finished.
- A virtual filesystem that actually rearranges simulated file clusters and consolidates free space incrementally.
- Time-based simulation speeds (Slow, Normal, Fast, and Turbo) that run consistently across display refresh rates.
- **Optional mechanical hard drive audio:** Procedurally synthesized 1995–2002 IDE hard drive acoustics (spindle motor hum, spin-up/spin-down, head-seeking clicks, read/write chatter, and idle calibration) synchronized with virtual disk activity via the native Web Audio API. Disabled by default.
- Pause, resume, stop, reset, session details, and Sound Properties controls.
- A classic Windows 98-inspired interface with minimize, maximize, close, and taskbar mute controls.

It's not just a predetermined animation. DeFraggle actually calculates fragmentation, relocates virtual clusters, simulates real allocation changes between passes in Endless mode, and slides file ranges left to consolidate free space. Reserved system clusters never move, so if reserved barriers or disk capacity prevent a contiguous region large enough for a file, it remains fragmented.

Everything happens in your browser's memory. DeFraggle never accesses or modifies your actual filesystem.

## Simulation speed & controls

Defragmentation, analysis, and simulated disk activity run on a single time-based scheduler rather than per-frame counts, so playback feels consistent across 30 Hz, 60 Hz, 120 Hz, and 144 Hz displays:

- **Defragmentation rates:** Slow (`2` moves/sec), Normal (`10` moves/sec), Fast (`60` moves/sec), Turbo (`600` moves/sec).
- **Analysis rates:** Slow (`180` clusters/sec), Normal (`600` clusters/sec), Fast (`1,800` clusters/sec), Turbo (`6,000` clusters/sec).
- **Pause & Stop:** Pause freezes the current phase (analysis, defragmentation, or background activity) and active elapsed clock without catch-up bursts on resume. Stop halts cleanly at the current safe operation boundary and reports cumulative session stats.
- **Browser visibility & Minimize:** Minimizing the simulated Win98 window keeps the simulation running while the browser tab stays visible. Switching to another browser tab automatically suspends the simulation and excludes hidden time from the elapsed clock.
- **Reduced motion:** When `prefers-reduced-motion: reduce` is active, Canvas repaints are coalesced and transient flashing highlights are suppressed while keeping all four speed settings distinct.

## Mechanical hard drive audio (optional)

DeFraggle includes a zero-dependency procedural audio engine (`js/audio.js`) built on the native Web Audio API that recreates the subtle mechanical soundscape of a late-1990s IDE hard drive inside a desktop PC case.

- **Disabled by default:** No `AudioContext` is created until you enable sound in **Sound Properties** (`Sound` toolbar button or **Start → Sound Properties**) or press **Preview Sound**. Initial volume defaults to a conservative **25%**.
- **Four acoustic profiles:**
  - **Classic IDE (1998)** *(default)* — 5,400 RPM ball-bearing hum with balanced mechanical clicking and warm chatter.
  - **Clunky HDD (1995)** — 4,500 RPM heavier motor vibration with deeper, chunkier actuator knocks.
  - **Performance HDD (2000)** — 7,200 RPM higher rotational tone with quicker, sharper typewriter-like seeks.
  - **Quiet HDD** — Fluid-dynamic bearing hush with dampened seeks designed for extended Endless sessions.
- **Individual layer controls & quick mute:** Toggle spindle motor hum, seek/read-write chatter, and spin-up/spin-down independently, test profiles with **Preview Sound**, or silence output immediately using the taskbar **Mute** control.
- **Synchronized & resource-safe:** Audio reacts to analysis scans, cluster relocation distances, compaction bursts, and Endless background file events; aggregates high-speed Turbo activity into bounded bursts (`maxActiveVoices: 8`); suspends automatically when the browser tab is hidden; and spins down cleanly on Stop, Reset, or Close.

## Built with

- HTML
- CSS
- Vanilla JavaScript
- HTML Canvas
- Web Audio API (procedural synthesis, no audio files)
- [98.css](https://github.com/jdan/98.css)

No frameworks, backend, or build process. Just good old-fashioned web development.

## Run locally

Want to explore the code or host your own copy?

Clone the repository:

```bash
git clone https://github.com/tommithetechie/DeFraggle.git
cd DeFraggle
```

Start a local server using Python:

```bash
python3 -m http.server 8080
```

Open http://localhost:8080 in your browser.

## Testing

Run the virtual filesystem, animation timing, multi-cycle Endless activity, and audio lifecycle tests with Node.js (no extra dependencies required):

```bash
npm run test:unit
# or directly:
node test/invariants.mjs && node test/animate.mjs && node test/activity.mjs && node test/audio.mjs
```

To run the full suite including Playwright browser smoke tests (Chromium, Firefox, and WebKit), install the development-only dependency once:

```bash
npm install
npx playwright install
npm test
```

Playwright is strictly a development/CI test dependency and is not part of the static web application.

## Remaining limitations

- The simplified defragmentation planner consolidates free space within each movable region between reserved clusters; it does not swap fragments across immovable reserved barriers.
- Automated Playwright checks verify DOM state, focus management, live-region updates, layout overflow, and Web Audio lifecycle/resource bounds across browsers, but full manual testing with assistive technologies (NVDA/VoiceOver/JAWS) and human subjective listening evaluation of the synthesized hard drive acoustics remain recommended.

## Self-hosting

DeFraggle can be hosted on any static web hosting service. No build step is required.

## Credits

The interface uses 98.css 0.1.21 (MIT), including its pixel font (CC BY-SA 3.0). Third-party license notices are included in `vendor/98.css/`.

## About

DeFraggle is a little passion project built out of curiosity, nostalgia, and a love for technology.

Created by [@tommithetechie](https://x.com/tommithetechie).

More experiments and projects at [tommi.fun](https://tommi.fun).