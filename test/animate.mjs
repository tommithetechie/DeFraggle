import { ACTIVITY_RATES, ANALYZE_RATES, DEFRAG_RATES, IDLE_RATES, createLoop } from "../js/animate.js";

let failed = 0;

function assert(condition, message) {
  if (!condition) {
    failed += 1;
    console.error("FAIL " + message);
  }
}

function createFakeClock() {
  let time = 1000;
  let nextId = 1;
  const callbacks = new Map();
  return {
    now: () => time,
    requestFrame: (cb) => {
      const id = nextId++;
      callbacks.set(id, cb);
      return id;
    },
    cancelFrame: (id) => {
      callbacks.delete(id);
    },
    advance(ms) {
      time += ms;
      const pending = [...callbacks.entries()];
      callbacks.clear();
      for (const [, cb] of pending) cb(time);
    },
    pendingCount: () => callbacks.size,
  };
}

function simulateDuration({ hz, speed, mode = "defrag", seconds = 5, reduced = false }) {
  const clock = createFakeClock();
  let processed = 0;
  let paints = 0;
  let lastElapsed = 0;
  const loop = createLoop({
    now: clock.now,
    requestFrame: clock.requestFrame,
    cancelFrame: clock.cancelFrame,
    step(budget) {
      processed += budget;
      return { done: false };
    },
    paint(res) {
      paints += 1;
      lastElapsed = res.elapsed;
    },
  });
  loop.setSpeed(speed);
  loop.setReduced(reduced);
  loop.start(mode);
  const frameMs = 1000 / hz;
  const frames = Math.round(seconds * hz);
  for (let i = 0; i < frames; i += 1) {
    clock.advance(frameMs);
  }
  loop.stop();
  return { processed, paints, lastElapsed, pending: clock.pendingCount() };
}

// 1. Refresh-rate independence across 30Hz, 60Hz, 120Hz, and 144Hz.
for (const speed of Object.keys(DEFRAG_RATES)) {
  const expected = DEFRAG_RATES[speed] * 4;
  for (const hz of [30, 60, 120, 144]) {
    const res = simulateDuration({ hz, speed, seconds: 4 });
    assert(
      Math.abs(res.processed - expected) <= 1,
      "defrag " + speed + " at " + hz + "Hz processed " + res.processed + " vs expected " + expected
    );
    assert(res.pending === 0, "no leaked callbacks after stop");
  }
}

for (const speed of Object.keys(ANALYZE_RATES)) {
  const expected = ANALYZE_RATES[speed] * 2;
  for (const hz of [30, 60, 120, 144]) {
    const res = simulateDuration({ hz, speed, mode: "analyze", seconds: 2 });
    assert(
      Math.abs(res.processed - expected) <= 2,
      "analyze " + speed + " at " + hz + "Hz processed " + res.processed + " vs expected " + expected
    );
  }
}

// 2. Reduced motion preserves distinct speeds while coalescing paints.
{
  const slowNormal = simulateDuration({ hz: 60, speed: "slow", seconds: 3, reduced: false });
  const slowReduced = simulateDuration({ hz: 60, speed: "slow", seconds: 3, reduced: true });
  const normalReduced = simulateDuration({ hz: 60, speed: "normal", seconds: 3, reduced: true });
  assert(slowReduced.processed === slowNormal.processed, "reduced motion keeps slow rate unchanged");
  assert(normalReduced.processed > slowReduced.processed, "reduced motion keeps normal distinct from slow");
  assert(slowReduced.paints < slowNormal.paints, "reduced motion coalesces paints (" + slowReduced.paints + " < " + slowNormal.paints + ")");
}

// 3. Pause/Resume and hidden-tab periods exclude inactive time and prevent catch-up.
{
  const clock = createFakeClock();
  let processed = 0;
  let lastPaint = null;
  const loop = createLoop({
    now: clock.now,
    requestFrame: clock.requestFrame,
    cancelFrame: clock.cancelFrame,
    step(budget) {
      processed += budget;
      return { done: false };
    },
    paint(res) {
      lastPaint = res;
    },
  });
  loop.setSpeed("normal");
  loop.start("defrag");
  for (let i = 0; i < 60; i += 1) clock.advance(1000 / 60); // 1s -> 10 moves
  const beforePause = processed;
  loop.pause();
  clock.advance(5000); // 5s paused
  assert(processed === beforePause, "paused loop did not advance");
  assert(clock.pendingCount() === 0, "paused loop canceled pending frame");
  loop.resume();
  clock.advance(1000 / 60);
  assert(processed - beforePause <= 1, "resume had no catch-up burst");
  assert(Math.abs(lastPaint.elapsed - 1016.67) < 5, "elapsed excluded 5s pause: " + lastPaint.elapsed);

  // Hidden tab suspends and excludes hidden duration.
  const beforeHide = processed;
  loop.setHidden(true);
  clock.advance(4000);
  assert(processed === beforeHide, "hidden loop did not advance");
  loop.setHidden(false);
  clock.advance(1000 / 60);
  assert(processed - beforeHide <= 1, "unhide had no catch-up burst");
  assert(lastPaint.elapsed < 1100, "elapsed excluded hidden time: " + lastPaint.elapsed);
  loop.stop();
}

// 4. Large frame gap caps budget catch-up while tracking real active elapsed time.
{
  const clock = createFakeClock();
  let processed = 0;
  let lastPaint = null;
  const loop = createLoop({
    now: clock.now,
    requestFrame: clock.requestFrame,
    cancelFrame: clock.cancelFrame,
    step(budget) {
      processed += budget;
      return { done: false };
    },
    paint(res) {
      lastPaint = res;
    },
  });
  loop.setSpeed("normal"); // 10/sec -> 100ms cap = max 1 move on stall
  loop.start("defrag");
  clock.advance(2000); // 2s single slow frame
  assert(processed === 1, "2s stall capped budget to 100ms (1 move), got " + processed);
  assert(Math.round(lastPaint.elapsed) === 2000, "active elapsed kept real 2000ms, got " + lastPaint.elapsed);
  loop.stop();
}

// 5. Speed changes mid-run and duplicate start() prevention.
{
  const clock = createFakeClock();
  let processed = 0;
  const loop = createLoop({
    now: clock.now,
    requestFrame: clock.requestFrame,
    cancelFrame: clock.cancelFrame,
    step(budget) {
      processed += budget;
      return { done: false };
    },
    paint() {},
  });
  loop.setSpeed("slow");
  loop.start("defrag");
  loop.start("defrag"); // restarting must cancel prior loop
  assert(clock.pendingCount() === 1, "restarting loop never creates duplicate rAF callbacks");
  for (let i = 0; i < 60; i += 1) clock.advance(1000 / 60);
  assert(processed === 2, "slow rate after 1s = 2, got " + processed);
  loop.setSpeed("fast");
  for (let i = 0; i < 60; i += 1) clock.advance(1000 / 60);
  assert(Math.abs(processed - 62) <= 1, "fast rate added ~60 moves in 1s, total " + processed);
  loop.stop();
}

// 6. Seamless mode switching (Endless lifecycle) preserves continuous elapsed time and resets carry.
{
  const clock = createFakeClock();
  let processed = 0;
  let lastElapsed = 0;
  const loop = createLoop({
    now: clock.now,
    requestFrame: clock.requestFrame,
    cancelFrame: clock.cancelFrame,
    step(budget) {
      processed += budget;
      return { done: false };
    },
    paint(res) {
      lastElapsed = res.elapsed;
    },
  });
  loop.setSpeed("normal");
  loop.start("analyze");
  for (let i = 0; i < 60; i += 1) clock.advance(1000 / 60); // 1s analyze -> ~600
  assert(Math.abs(processed - ANALYZE_RATES.normal) <= 2, "analyze mode 1s = ~600, got " + processed);
  processed = 0;
  loop.setMode("activity");
  for (let i = 0; i < 120; i += 1) clock.advance(1000 / 60); // 2s activity -> ~2
  assert(Math.abs(processed - Math.floor(ACTIVITY_RATES.normal * 2)) <= 1, "activity mode 2s = ~2, got " + processed);
  processed = 0;
  loop.setMode("idle");
  for (let i = 0; i < 60; i += 1) clock.advance(1000 / 60); // 1s idle -> ~1
  assert(Math.abs(processed - IDLE_RATES.normal) <= 1, "idle mode 1s = ~1, got " + processed);
  assert(Math.abs(lastElapsed - 4000) < 10, "elapsed stayed continuous across mode switches: " + lastElapsed);
  loop.stop();
}

if (failed) {
  console.error(failed + " animation assertion(s) failed");
  process.exit(1);
}
console.log("All animation tests passed.");
