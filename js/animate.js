// Time-based animation scheduler.
//
// Simulation progress advances by elapsed active time (clusters/second), so
// playback speed stays consistent across 30Hz, 60Hz, 120Hz, and 144Hz displays.
// Active elapsed time uses a monotonic clock and excludes manually paused and
// hidden-tab intervals. Operation budgets clamp large frame deltas to prevent
// sudden catch-up bursts after browser throttling or stalls.

export const DEFRAG_RATES = {
  slow: 2,
  normal: 10,
  fast: 60,
  turbo: 600,
};

export const ANALYZE_RATES = {
  slow: 180,
  normal: 600,
  fast: 1800,
  turbo: 6000,
};

export const ACTIVITY_RATES = {
  slow: 0.6,
  normal: 1.2,
  fast: 4,
  turbo: 20,
};

export const IDLE_RATES = {
  slow: 0.5,
  normal: 1,
  fast: 3,
  turbo: 10,
};

const MAX_STEP_DT_MS = 100;
const MAX_BATCH_PER_FRAME = 600;
const REDUCED_PAINT_INTERVAL_MS = 200;

export function createLoop({
  step,
  paint,
  now = () => performance.now(),
  requestFrame = (cb) => globalThis.requestAnimationFrame(cb),
  cancelFrame = (id) => globalThis.cancelAnimationFrame(id),
}) {
  let frame = 0;
  let runId = 0;
  let running = false;
  let paused = false;
  let hidden = false;
  let mode = "defrag";
  let speed = "normal";
  let reduced = false;
  let elapsed = 0;
  let lastNow = 0;
  let carry = 0;
  let lastPaintAt = 0;

  function currentRate() {
    if (mode === "analyze") return ANALYZE_RATES[speed] || ANALYZE_RATES.normal;
    if (mode === "activity") return ACTIVITY_RATES[speed] || ACTIVITY_RATES.normal;
    if (mode === "idle") return IDLE_RATES[speed] || IDLE_RATES.normal;
    return DEFRAG_RATES[speed] || DEFRAG_RATES.normal;
  }

  function cancel() {
    if (frame) {
      cancelFrame(frame);
      frame = 0;
    }
  }

  function schedule() {
    if (frame || !running || paused || hidden) return;
    const activeRun = runId;
    frame = requestFrame((ts) => tick(ts, activeRun));
  }

  function tick(_rafTs, activeRun) {
    frame = 0;
    if (activeRun !== runId || !running || paused || hidden) return;

    const current = now();
    const dtMs = lastNow ? Math.max(0, current - lastNow) : 0;
    lastNow = current;
    elapsed += dtMs;

    const budgetDt = Math.min(dtMs, MAX_STEP_DT_MS);
    carry = Math.min(MAX_BATCH_PER_FRAME, carry + (budgetDt / 1000) * currentRate());
    const count = Math.floor(carry);
    carry -= count;

    const result = step(count);
    const shouldPaint =
      result.done ||
      !reduced ||
      lastPaintAt === 0 ||
      current - lastPaintAt >= REDUCED_PAINT_INTERVAL_MS;

    if (shouldPaint) {
      lastPaintAt = current;
      paint({ ...result, elapsed, paused: false, reduced, processed: count });
    }

    if (result.done || activeRun !== runId || !running || paused || hidden) {
      if (result.done) {
        running = false;
        lastNow = 0;
      }
      return;
    }

    schedule();
  }

  return {
    setSpeed(value) {
      if (Object.prototype.hasOwnProperty.call(DEFRAG_RATES, value)) speed = value;
    },
    setMode(nextMode) {
      if (nextMode === "analyze" || nextMode === "defrag" || nextMode === "activity" || nextMode === "idle") {
        mode = nextMode;
        carry = 0;
      }
    },
    setReduced(value) {
      reduced = Boolean(value);
    },
    setHidden(value) {
      const next = Boolean(value);
      if (next === hidden) return;
      const current = now();
      if (next) {
        if (running && !paused && lastNow) elapsed += Math.max(0, current - lastNow);
        hidden = true;
        lastNow = 0;
        cancel();
      } else {
        hidden = false;
        if (running && !paused) {
          lastNow = current;
          schedule();
        }
      }
    },
    start(nextMode = "defrag") {
      runId += 1;
      cancel();
      running = true;
      paused = false;
      mode =
        nextMode === "analyze" || nextMode === "activity" || nextMode === "idle"
          ? nextMode
          : "defrag";
      elapsed = 0;
      carry = 0;
      lastPaintAt = 0;
      lastNow = hidden ? 0 : now();
      schedule();
    },
    pause() {
      if (!running || paused) return;
      const current = now();
      if (lastNow && !hidden) elapsed += Math.max(0, current - lastNow);
      paused = true;
      lastNow = 0;
      cancel();
    },
    resume() {
      if (!running || !paused) return;
      paused = false;
      if (!hidden) {
        lastNow = now();
        schedule();
      }
    },
    stop() {
      runId += 1;
      running = false;
      paused = false;
      lastNow = 0;
      carry = 0;
      cancel();
    },
    isActive() {
      return running;
    },
    isPaused() {
      return paused;
    },
    getElapsed() {
      return elapsed;
    },
  };
}
