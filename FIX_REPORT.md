# DeFraggle — Fix & Reliability Report

Branch: `fix/reliability-update`  
Base commit: `05c87ba`

---

## 1. Findings Summary & Resolution Status

### Finding 1: Defragmentation planner reaches a premature stopping point
- **Confirmed:** Yes. 44 of 100 Drive F seeds failed to defragment despite holding 404–550+ free clusters (over 4× the largest fragmented file).
- **Root Cause:** `relocate()` in `js/defrag.js` required a contiguous free run `>= file.size`, while `compact()` (`leftmostShiftable`) skipped all fragmented files (`file.ranges.length !== 1`). Fragmented files pinned scattered free gaps in place, deadlocking both passes.
- **Changes Implemented:**
  - Replaced `leftmostShiftable()` with `leftmostShiftableRange(drive, includeFragmented)` in `js/defrag.js`.
  - `planDefrag()` continues running `relocate()` + contiguous-only `compact(scratch, moves, false)` first (preserving existing minimal move plans on Drives D and E), and when that stalls, runs `compact(scratch, moves, true)` to slide individual ranges of fragmented files left, coalescing scattered free holes within each movable region before retrying `relocate()`.
  - Added `groupId` to moves and `diagnoseDefragOutcome(drive)` in `js/defrag.js` so `openDone()` in `js/main.js` distinguishes complete optimization, genuinely layout-constrained disks (e.g., reserved barriers or zero free space), and planner-limited cases.
  - Updated `test/invariants.mjs` to cover incremental compaction of `[1, 2, 0, 4, 5, 6, 7]` and genuinely layout-constrained reserved-barrier fixtures, plus regression checks for Drive F seeds 1 and 4 and the 400-drive matrix.
- **Files Modified:** `js/defrag.js`, `js/main.js`, `test/invariants.mjs`
- **Verification:** `node test/invariants.mjs` and 400-drive benchmark (100/100 seeds per drive C–F reach `0.0%` fragmentation with 0 invariant violations).
- **Final Status:** **Fixed**
- **Remaining Limitations:** The planner consolidates free space within each movable region between immovable reserved clusters; if a single file is split across reserved barriers and no single region has enough total capacity/free space, it remains fragmented as a layout constraint.

---

### Finding 2: Virtual drive generation terminates prematurely
- **Confirmed:** Yes. 84 of 100 Drive F seeds fell >2% below `usedRatio: 0.86` (minimum `59.17%`), and 9 of 100 Drive C seeds fell >2% below `0.76` (minimum `62.10%`).
- **Root Cause:** `createDrive()` in `js/disk.js` selected a single random `size` via `pickSize()` and executed `if (!ranges) break;` immediately when neither `placeFragmented()` nor `placeContiguous()` could place that size into fragmented remaining gaps.
- **Changes Implemented:** Wrapped placement in `tryPlace(sz)` inside `createDrive()`. When the primary `pickSize()` fails, `createDrive()` inspects free runs (`findRuns(drive.map, 0)`), computes `maxRun`, and retries with `fallbackSize = Math.min(remaining, maxRun)`, preserving profile file sizes early in generation while guaranteeing remaining gaps fill accurately to target utilization.
- **Files Modified:** `js/disk.js`, `test/invariants.mjs`
- **Verification:** 400-drive utilization check in `test/invariants.mjs` verifying every drive across seeds 1–100 is within `±1%` (`±0.01`) of `spec.usedRatio`.
- **Final Status:** **Fixed**
- **Remaining Limitations:** Fallback files placed near the very end of heavily filled drives are bounded by `maxRun`, which is expected given remaining gap sizes.

---

### Finding 3: Modal focus trap bypass and systematic focus loss
- **Confirmed:** Yes. Clicking `.modal` backdrop dropped `document.activeElement` to `document.body` and bypassed `trapTab`, `openAbout()` hid `#start-menu` before capturing `previouslyFocused`, and disabling active toolbar buttons or hiding `#app-window`/`#launcher` left focus on `document.body`.
- **Root Cause:** Background `#shell` lacked `inert`, modal backdrop `mousedown` didn't retain focus, `openAbout()` cleared focus context before `openModal()`, and `syncControls()` / `setWindowVisible()` did not relocate focus when disabling/hiding the active element.
- **Changes Implemented:**
  - Wrapped desktop and taskbar in `<div id="shell">` in `index.html` and toggled `shell.inert` when modals open/close in `js/main.js`.
  - Added backdrop `mousedown` handler and `!modal.contains(document.activeElement)` guard in `trapTab()` to prevent focus escape.
  - Updated `openAbout(event)` to capture the opener (`taskStart` or `event.currentTarget`) before closing the Start menu.
  - Added `isFocusableVisible()` / `fallbackFocusTarget()` in `js/main.js`, focus handoff in `syncControls()`, and explicit focus targets in `minimizeWindow()`, `closeWindow()`, and `setWindowVisible()`.
- **Files Modified:** `index.html`, `js/main.js`, `test/browser.mjs`
- **Verification:** Verified via Playwright across Chromium, Firefox, and WebKit (backdrop click + `Tab`, `Escape` focus restoration, Start → About restoration, and keyboard Pause/Resume focus handoff).
- **Final Status:** **Fixed**
- **Remaining Limitations:** On macOS WebKit, mouse-clicking a `<button>` does not give the button DOM focus by browser convention; keyboard focus handoff applies when controls are keyboard-focused/activated.

---

### Finding 4: Error handling incorrectly reports 100% completion
- **Confirmed:** Yes. `finish(result)` in `js/main.js` unconditionally called `setProgress(1)` before checking `result.error`, and reported `"the disk was left as it was"` even when earlier moves had mutated `drive`.
- **Root Cause:** Error handling shared the normal completion path in `finish(result)` and `onPaint(result)`.
- **Changes Implemented:**
  - `onPaint(result)` now routes `result.done` directly to `finish(result)`.
  - In `finish(result)`, when `result.error` is true, progress stays at the last valid ratio (`result.progress`), `checkInvariants(drive)` is verified in `step()`, no completion dialog opens, and the status message accurately distinguishes pre-move failure, mid-session failure with earlier valid moves preserved, and invariant failure.
- **Files Modified:** `js/main.js`, `test/invariants.mjs`
- **Verification:** Code inspection and `test/invariants.mjs` atomic error-path assertions (`moveCluster` checks preconditions before mutating `map` or `ranges`).
- **Final Status:** **Fixed**
- **Remaining Limitations:** The UI error path in `main.js` is verified by code inspection and unit-level `moveCluster` atomicity tests rather than injected runtime fault tests in Playwright.

---

### Finding 5: Frame-rate-dependent simulation speed, clamped elapsed timer, and collapsed reduced-motion speeds
- **Confirmed:** Yes. `animate.js` used fixed per-frame `SPEED_BUDGET`, capped frame `elapsed` deltas at `64ms`, and collapsed `slow`/`normal` to `80` under `prefers-reduced-motion: reduce`.
- **Root Cause:** `createLoop()` lacked a time-based accumulator, separate active wall-clock tracking, and visibility handling.
- **Changes Implemented:**
  - Rewrote `js/animate.js` around time-based rates (`DEFRAG_RATES`: Slow `2/s`, Normal `10/s`, Fast `60/s`, Turbo `600/s`; `ANALYZE_RATES`: Slow `180/s`, Normal `600/s`, Fast `1,800/s`, Turbo `6,000/s`).
  - Separated monotonic active `elapsed` (excluding paused and `document.hidden` periods, without capping slow frame durations) from the `carry` operation budget (clamped to `MAX_STEP_DT_MS = 100` and `MAX_BATCH_PER_FRAME = 600` to prevent stall bursts).
  - Under `prefers-reduced-motion: reduce`, preserved all four distinct speeds while coalescing Canvas paints (`REDUCED_PAINT_INTERVAL_MS = 200`) and suppressing flashing cluster marks in `js/main.js`.
  - Added sub-second `HH:MM:SS.cc` formatting in `formatElapsed()` for `< 10s` completed/stopped runs.
  - Guarded against duplicate loops with `runId` + `cancelFrame`.
- **Files Modified:** `js/animate.js`, `js/main.js`, `test/animate.mjs`, `test/browser.mjs`
- **Verification:** Deterministic `test/animate.mjs` across 30 Hz, 60 Hz, 120 Hz, and 144 Hz simulated clocks, pause/resume/visibility, 2s stall cap, speed changes, and reduced motion; Playwright sub-second elapsed & reduced-motion checks across 3 browsers.
- **Final Status:** **Fixed**
- **Remaining Limitations:** Very short synchronous zero-move defrag completions report `00:00:00`.

---

### Finding 6: Progress becomes inaccurate when stopping
- **Confirmed:** Yes. `stopSession()` called `finishCurrentGroup()` and `updateView(null)` without updating `progressBar` or `progressReadout`.
- **Root Cause:** `finishCurrentGroup()` advanced `session.index` post-hoc while `stopSession()` left stale `progressRatio` displayed.
- **Changes Implemented:** Because every individual `applyPlannedMove()` maintains all virtual filesystem invariants, removed `finishCurrentGroup()` and made `stopSession()` stop immediately at the current cluster boundary, updating `progressBar`, `progressReadout`, `elapsedInput`, status text (`"Stopped at XX%..."` / `"Stopped. Analysis cancelled at XX%."`), and drive stats accurately.
- **Files Modified:** `js/main.js`, `test/invariants.mjs`, `test/browser.mjs`
- **Verification:** `test/invariants.mjs` partial-playback checks and Playwright Stop tests across Chromium, Firefox, and WebKit.
- **Final Status:** **Fixed**
- **Remaining Limitations:** None.

---

### Finding 7: Maximized window overflows `100vh` vertically by 12px
- **Confirmed:** Yes. `98.css` `.window` uses `content-box` with `3px` padding, causing `#app-window.is-maximized` + `.desktop` padding + `body` bottom padding to exceed `100vh` by `12px` (and unmaximized `#app-window` to extend `6px` past `100%` of `.desktop` content width).
- **Root Cause:** Missing `box-sizing: border-box` and mismatched padding/height calculations in `css/app.css`.
- **Changes Implemented:** Added `box-sizing: border-box` to `body`, `#app-window`, and `.modal .window` in `css/app.css`, aligned maximized `body` / `.desktop` padding (`34px` + `8px` = `42px`), and used `100dvh` with `100vh` fallback without modifying `vendor/98.css/98.css`.
- **Files Modified:** `css/app.css`, `test/browser.mjs`
- **Verification:** Playwright assertions confirming `scrollHeight - innerHeight <= 0` and `scrollWidth - innerWidth <= 0` when maximized at `1280×800`, and zero horizontal overflow at `768×1024` and `375×667` across Chromium, Firefox, and WebKit.
- **Final Status:** **Fixed**
- **Remaining Limitations:** On extremely short viewports (< ~520px tall), `.window-body` scrolls internally when maximized as intended.

---

### Finding 8: Keyboard navigation, focus indicators, and Start menu defects
- **Confirmed:** Yes. Title-bar buttons had `outline: none` from `98.css` with no `:focus-visible` override; `.dialog-copy a:focus-visible` matched nothing; `#start-menu` followed `.taskbar` in DOM order, used `aria-haspopup="true"` without menu semantics, didn't move focus on open, and navigated away in the same tab.
- **Root Cause:** CSS selector gaps and DOM ordering / attribute choices in `index.html`, `css/app.css`, and `js/main.js`.
- **Changes Implemented:**
  - Added `.title-bar-controls button:focus-visible` and replaced `.dialog-copy a:focus-visible` with `.modal a:focus-visible` in `css/app.css`.
  - Moved `#start-menu` immediately after `#task-start` inside `.taskbar`, removed `aria-haspopup="true"` in favor of disclosure `aria-expanded` + `aria-controls`, and added `target="_blank" rel="noopener noreferrer"` to `tommi.fun` in `index.html`.
  - Updated `js/main.js` so opening `#start-menu` moves focus to `#start-about`, and `focusin` outside closes the menu cleanly.
- **Files Modified:** `index.html`, `css/app.css`, `js/main.js`, `test/browser.mjs`
- **Verification:** Playwright keyboard tests on `#task-start`, `#start-menu`, and `Escape` across Chromium, Firefox, and WebKit.
- **Final Status:** **Fixed**
- **Remaining Limitations:** Screen-reader UX was not manually tested with assistive technology.

---

### Finding 9: Small Canvas cells render incorrect colors and legend swatches ignore DPR
- **Confirmed:** Yes. At `size === 1`, decorative overlays in `paintKind()` overwrote the base cell fill; `drawSwatch()` ignored `window.devicePixelRatio`.
- **Root Cause:** `paintKind()` drew 1px overlays unconditionally regardless of `size`, and `drawSwatch()` hardcoded `14×14`.
- **Changes Implemented:** Suppressed decorative overlays in `paintKind()` below `size === 3` (and `free`/`fragmented` below `size === 4`) so solid legend base colors are preserved at `1×1` and `2×2`; updated `drawSwatch()` to scale backing canvas dimensions by `Math.max(1, Math.round(window.devicePixelRatio || 1))`.
- **Files Modified:** `js/render.js`, `test/browser.mjs`
- **Verification:** Playwright pixel-sampling test at `200×600` (`dpr: 1`, Drive F) confirming `#000080`, `#c00000`, and `#ffffff` cells are preserved, plus `28×28` HiDPI legend swatch check at `dpr: 2` across all 3 browsers.
- **Final Status:** **Fixed**
- **Remaining Limitations:** None.

---

### Finding 10: Redundant calculations, double completion repaints, and noisy live-region announcements
- **Confirmed:** Yes. `updateView()` called `computeStats()` twice per frame, `onPaint()` + `finish()` painted and updated `#map-summary` twice on completion, and `#map-summary` had `aria-live="polite"` firing every `900ms`.
- **Root Cause:** Uncached DOM updates, duplicate completion calls, and placing `aria-live="polite"` directly on `#map-summary`.
- **Changes Implemented:**
  - Cached DOM string/progress values in `domCache` in `js/main.js`, skipped `computeStats()` and Canvas redraw on `processed === 0` ticks, computed `driveStats` once per update, and routed `result.done` directly to `finish(result)`.
  - Removed `aria-live="polite"` from `#map-summary` and added a dedicated `#live-status` `aria-live="polite"` region in `index.html` that announces only lifecycle events (start, finish, pause, resume, stop, reset, error) and `25%` / `50%` / `75%` milestones.
- **Files Modified:** `index.html`, `js/main.js`
- **Verification:** Verified via code inspection and Playwright test runs (zero console/page errors; lifecycle & milestone logic verified).
- **Final Status:** **Fixed**
- **Remaining Limitations:** Live-region output was checked in DOM logic rather than with a physical screen reader.

---

### Finding 11: Close behaves identically to Minimize, plus lack of animation/UI tests
- **Confirmed:** Yes. Both `#close-button` and `#min-button` called `setWindowVisible(false)`, and only `test/invariants.mjs` existed.
- **Root Cause:** Shared click handler and no test harness for `animate.js` or browser UI.
- **Changes Implemented:**
  - Separated `minimizeWindow()` (preserves active session, focuses `#task-window`) from `closeWindow()` (safely stops any active planning/session, hides window, preserves valid drive state, focuses `#launcher`) in `js/main.js`.
  - Added `test/animate.mjs`, `test/browser.mjs` (Playwright smoke suite for Chromium, Firefox, and WebKit), `package.json` (`devDependencies: playwright`), `.gitignore`, and `.github/workflows/test.yml`.
- **Files Modified:** `js/main.js`, `test/animate.mjs`, `test/browser.mjs`, `package.json`, `.gitignore`, `.github/workflows/test.yml`
- **Verification:** `npm test` passed across Node unit/animation suites and Chromium, Firefox, and WebKit browser suites.
- **Final Status:** **Fixed**
- **Remaining Limitations:** None for local/CI smoke coverage.

---

## 2. Before-and-After Measured Comparison

### 400-Drive Matrix (Seeds 1–100 per Drive)

| Drive | Target Util | Before Util (Min / Avg / Max) | After Util (Min / Avg / Max) | Before Leftover Frag Seeds | After Leftover Frag Seeds | Before After-Frag (Avg / Max) | After After-Frag (Avg / Max) | Before Avg Moves | After Avg Moves | Before Avg Plan Time | After Avg Plan Time |
|---|---:|---|---:|---:|---:|---|---:|---:|---:|---:|---:|
| C | 0.76 | 0.6210 / 0.7547 / 0.7596 | 0.7596 / 0.7596 / 0.7596 | 0 / 100 | 0 / 100 | 0.00% / 0.00% | 0.00% / 0.00% | 1,858.5 | 1,894.7 | 0.320 ms | 0.298 ms |
| D | 0.58 | 0.5798 / 0.5798 / 0.5798 | 0.5798 / 0.5798 / 0.5798 | 0 / 100 | 0 / 100 | 0.00% / 0.00% | 0.00% / 0.00% | 1,281.9 | 1,281.9 | 0.095 ms | 0.093 ms |
| E | 0.40 | 0.3999 / 0.3999 / 0.3999 | 0.3999 / 0.3999 / 0.3999 | 0 / 100 | 0 / 100 | 0.00% / 0.00% | 0.00% / 0.00% | 834.2 | 834.2 | 0.092 ms | 0.079 ms |
| F | 0.86 | 0.5917 / 0.7831 / 0.8597 | 0.8597 / 0.8597 / 0.8597 | 44 / 100 | 0 / 100 | 22.41% / 67.61% | 0.00% / 0.00% | 3,282.2 | 9,473.6 | 0.414 ms | 0.974 ms |

- **Drive F Seed 1:** `70.1% -> 52.8%` (`1,287` moves, `18` fragmented files left) **before** vs `71.0% -> 0.0%` (`10,064` moves, `0` fragmented files left) **after**.
- **Drive F Seed 4:** `62.8% -> 56.9%` (`23` fragmented files left) **before** vs `0.0%` (`0` fragmented files left) **after**.

### Animation Processing Rates

| Speed | Before (60 Hz) | Before (120 Hz) | After (30 / 60 / 120 / 144 Hz Defrag) | After (30 / 60 / 120 / 144 Hz Analyze) |
|---|---:|---:|---:|---:|
| Slow | 60 moves/s | 120 moves/s | 2 moves/s | 180 clusters/s |
| Normal | 600 moves/s | 1,200 moves/s | 10 moves/s | 600 clusters/s |
| Fast | 2,880 moves/s | 5,760 moves/s | 60 moves/s | 1,800 clusters/s |
| Turbo | 13,200 moves/s | 26,400 moves/s | 600 moves/s | 6,000 clusters/s |

### Automated Test Coverage

| Suite | Before | After |
|---|---|---|
| Virtual filesystem (`test/invariants.mjs`) | Basic invariants on seeds 1–7 | Full 400-drive utilization & defrag matrix, Drive F seeds 1 & 4 regressions, incremental compaction, layout-constrained barriers, idempotent re-run, atomic error checks, interrupted playback |
| Animation (`test/animate.mjs`) | None | 30/60/120/144 Hz consistency, reduced motion, pause/resume/visibility clock exclusion, stall budget cap, speed switching, no duplicate loops |
| Browser smoke (`test/browser.mjs`) | None | Chromium, Firefox, and WebKit end-to-end flows, focus/keyboard/backdrop trapping, Start menu, Minimize vs Close, Maximize/Mobile overflow, 1px cell colors, reduced motion |
| CI (`.github/workflows/test.yml`) | None | GitHub Actions workflow running `npm run test:unit` and Chromium Playwright smoke tests on push/PR |
