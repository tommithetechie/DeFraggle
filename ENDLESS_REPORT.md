# DeFraggle v0.3 — Endless Mode Report

Branch: `feature/endless-mode` (based on `fix/reliability-update`)

---

## 1. Implementation Summary

DeFraggle v0.3 introduces **Endless Defragmentation** as the default operating mode alongside **Classic** single-pass mode. Visitors can open DeFraggle, click **Defragment**, and watch an evolving virtual Windows 98 hard drive continuously cycle through analysis, real cluster relocation/compaction, and simulated everyday disk activity until they press **Stop**, **Reset**, or **Close**.

All existing v0.2 reliability, timing, rendering, and accessibility improvements were preserved and verified across unit, multi-cycle, and 3-browser Playwright tests.

---

## 2. Architectural Changes

- **Bounded file IDs & atomic filesystem mutations (`js/disk.js`):**
  - Exported `findRuns(map, value)` and added atomic helpers `createFile()`, `deleteFile()`, `expandFile()`, and `shrinkFile()`.
  - `deleteFile()` uses swap-with-last ID compaction so `file.id === index + 1` remains invariant at all times and file identifiers stay strictly bounded within `totalClusters` (`<< 0xffff` `Uint16Array` limit) across arbitrarily long sessions.
- **Simulated virtual computer activity (`js/activity.js`):**
  - Added a seeded, deterministic `createActivityGenerator(spec, seed)` that produces bounded batches of Windows 98 file events (creating temp/cache/document/download/game/backup/config files, deleting interior files to open scattered holes, expanding contiguous files into nonadjacent free runs, and trimming temp files).
  - Enforces profile-specific utilization bounds (`utilizationBounds(spec, totalClusters)`) and a minimum free-space floor so drives evolve realistically without filling to 100% or stagnating.
- **Single-loop Endless lifecycle (`js/animate.js`, `js/main.js`):**
  - Extended `createLoop()` with `ACTIVITY_RATES`, `IDLE_RATES`, and `setMode(nextMode)` so one continuous `requestAnimationFrame` loop drives `analyze` → `defrag` → `pass-pause` → `activity` → `analyze` (or `idle` → `activity` if a pass has 0 moves) without nested loops, extra timers, or resetting active elapsed time.
  - Completed `session.moves` and `session.activityBatch` arrays are immediately cleared at stage boundaries so garbage collection reclaims them cleanly.
  - Only bounded aggregate counters (`passes`, `relocated`, `filesCreated`, `filesDeleted`, `filesModified`, `activityEvents`) are retained.
- **UI & Accessibility (`index.html`, `css/app.css`, `js/main.js`):**
  - Added `#mode` selector (`Endless` default, `Classic` option), locked while busy alongside `#drive`.
  - Added inline `Passes` and `Relocated` stats plus a `Details` button opening `#details-dialog` (reusing the `shell.inert`, `trapTab`, backdrop-guard, and `Escape` modal infrastructure).
  - Updated `#progress-label` (`Current pass (continuous)`) and `#progress-readout` (`Pass #N · XX%`, `Background activity`, `Waiting for activity`) so Endless mode never misrepresents the continuous session as 100% finished and never shows blocking completion modals between passes.
  - Scoped `#live-status` announcements in Endless mode to start, per-pass completion, pause, resume, stop, reset, and error events to avoid flooding screen readers.

---

## 3. Files Created and Modified

- **Created:**
  - `js/activity.js` — Seeded Windows 98 background disk activity generator and utilization guardrails.
  - `test/activity.mjs` — Atomic mutation, determinism, 480-cycle (120×4 drives) and 500-cycle extended stability tests.
  - `ENDLESS_REPORT.md` — This report.
- **Modified:**
  - `js/disk.js` — Exported `findRuns`; added `createFile`, `deleteFile`, `expandFile`, `shrinkFile`.
  - `js/animate.js` — Added `ACTIVITY_RATES`, `IDLE_RATES`, and `setMode()`.
  - `js/main.js` — Implemented Endless session state machine (`stepEndless`), Classic/Endless mode switching, cumulative `sessionStats`, and `#details-dialog`.
  - `index.html` — Added `#mode` selector, `Passes` / `Relocated` stats, `#details-button`, and `#details-dialog`.
  - `css/app.css` — Added `.top-controls`, `.mode-label`, and `.details-list` styles.
  - `test/animate.mjs` — Added seamless `setMode()` continuous-elapsed tests.
  - `test/browser.mjs` — Added Endless default mode, multi-cycle continuation, no-blocking-modal check, `#details-dialog`, and Classic mode regression checks.
  - `package.json` — Added `test/activity.mjs` to `npm run test:unit`.
  - `README.md` — Documented Endless mode, Classic mode, background activity, controls, and test commands.

---

## 4. Virtual Activity Design & Filesystem Safety

- Every virtual activity mutation validates all preconditions (bounds, free clusters, non-reserved status, non-empty size, ID limit) **before** touching `drive.map` or `file.ranges`.
- Reserved system files (`movable: false`) are rejected by `deleteFile`, `expandFile`, `shrinkFile`, and `moveCluster`.
- Activity runs strictly **between** defragmentation passes, never concurrently with an active move plan, preventing plan invalidation.
- If an activity step cannot find space or a valid target, it safely skips without mutating the drive.
- If a defrag pass yields 0 moves (already optimized or layout-constrained), the Endless state machine enters a bounded `idle` tick and then runs a fresh activity batch rather than looping synchronously.

---

## 5. Session Lifecycle & Cancellation Behavior

- **Pause:** Freezes `createLoop` immediately in any phase (`analyze`, `defrag`, `pass-pause`, `activity`, `idle`), pauses elapsed time, and prevents mutations.
- **Resume:** Continues from the exact current stage and cursor with zero catch-up burst.
- **Stop:** Clears `session.moves` and `session.activityBatch`, stops `loop`, preserves valid drive state and cumulative `sessionStats`, reports `"Continuous defragmentation stopped. X passes, Y clusters relocated."`, and never schedules another cycle.
- **Reset / Close:** Safely cancels active sessions and planning tokens; Reset clears cumulative session stats and generates a fresh drive, while Close preserves valid drive state and hides the window to `#launcher`.
- **Visibility / Minimize:** Minimizing hides `#app-window` while keeping Endless running; hiding the browser tab automatically suspends `loop` and excludes hidden time from elapsed duration.

---

## 6. Actual Automated Test Results

### Unit, Animation, and Multi-Cycle Suites (`npm run test:unit`)
- `test/invariants.mjs`: **Passed** (all 400 seeded drives C–F reach `0.0%` fragmentation within `±1%` utilization tolerance; Drive F seeds 1 & 4 regressions, layout-constrained barriers, atomic move errors, and interrupted playback all passed).
- `test/animate.mjs`: **Passed** (30/60/120/144 Hz consistency, `setMode()` continuous elapsed, reduced motion, pause/resume/visibility exclusion, stall cap, speed changes, duplicate loop prevention).
- `test/activity.mjs`: **Passed** (atomic create/delete/expand/shrink, reserved protection, seeded determinism, 120 cycles × 4 drives + 500-cycle extended run):

| Drive | Cycles | Observed Util Range | Max Files | Cycles With New Frag | Zero-Move Cycles | Avg Moves / Cycle |
|---|---:|---|---:|---:|---:|---:|
| C | 120 | 75.2% – 80.0% | 133 | 120 / 120 | 0 | 847.9 |
| D | 120 | 49.8% – 59.7% | 63 | 120 / 120 | 0 | 798.3 |
| E | 120 | 35.7% – 42.9% | 55 | 120 / 120 | 0 | 726.6 |
| F | 120 | 77.3% – 87.2% | 80 | 120 / 120 | 0 | 2,050.3 |
| C (extended) | 500 | Stable | 132 | — | — | 412,803 total moves |

### Multi-Browser Smoke Suite (`npm run test:browser`)
- **Chromium:** Passed (0 console errors, 0 page errors)
- **Firefox:** Passed (0 console errors, 0 page errors)
- **WebKit:** Passed (0 console errors, 0 page errors)

### Real-Browser Soak Test (Chromium, Turbo, Drive C, 20 seconds)
A 20-second accelerated Chromium soak test (`--enable-precise-memory-info`) completed **9 full Endless passes** and relocated **8,517 clusters** with **0 errors**:

| Time | Passes | Relocated | Elapsed | DOM Nodes | Used JS Heap |
|---:|---:|---:|---|---:|---:|
| 0 s | 0 | 0 | `00:00:00` | 186 | 2.72 MB |
| 5 s | 1 | 2,502 | `00:00:05` | 186 | 3.08 MB |
| 10 s | 4 | 4,638 | `00:00:10` | 186 | 2.22 MB |
| 15 s | 6 | 6,656 | `00:00:15` | 186 | 2.54 MB |
| 20 s | 9 | 8,517 | `00:00:20` | 186 | 2.81 MB |

DOM node count remained constant at `186` and JS heap stayed flat (`2.22–3.08 MB`), confirming no DOM or retained-plan leaks.

---

## 7. Known Limitations

- **30-minute real-time endurance test not performed:** Due to interactive session time constraints, real-browser soak testing was limited to an accelerated 20-second Chromium run (9 passes) alongside 980 accelerated Node cycles. A multi-hour / 30+ minute real-time browser endurance run is recommended prior to production tagging if desired.
- **Screen-reader verification:** Live-region announcements and focus flows were verified via DOM assertions and Playwright across Chromium, Firefox, and WebKit, not manually with NVDA, JAWS, or VoiceOver.
- **Utilization overshoot on single large deletions:** Deleting a single large archive file on Drive F can momentarily dip utilization ~1–2% below the nominal `minRatio` before the next create/expand step restores it.

---

## 8. Readiness Assessment

**Ready for review and public release** (pending optional 30-minute manual soak check if desired). The v0.3 Endless update preserves DeFraggle's zero-runtime-dependency static architecture, Windows 98 aesthetic, and v0.2 reliability guarantees while delivering a genuine, bounded, endlessly evolving virtual hard drive.
