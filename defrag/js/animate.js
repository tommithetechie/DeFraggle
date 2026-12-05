const SPEED_BUDGET = {
  slow: 1,
  normal: 10,
  fast: 48,
  turbo: 220,
};

export function createLoop({ step, paint }) {
  let frame = 0;
  let running = false;
  let paused = false;
  let speed = "normal";
  let reduced = false;
  let elapsed = 0;
  let last = 0;

  function budget() {
    const base = SPEED_BUDGET[speed] || SPEED_BUDGET.normal;
    if (!reduced) return base;
    return Math.max(80, base * 8);
  }

  function tick(now) {
    if (!running || paused) return;
    if (!last) last = now;
    elapsed += Math.min(64, now - last);
    last = now;
    const result = step(budget());
    paint({ ...result, elapsed, paused: false });
    if (result.done || !running || paused) {
      if (result.done) running = false;
      frame = 0;
      return;
    }
    frame = requestAnimationFrame(tick);
  }

  return {
    setSpeed(value) {
      if (Object.prototype.hasOwnProperty.call(SPEED_BUDGET, value)) speed = value;
    },
    setReduced(value) {
      reduced = Boolean(value);
    },
    start() {
      running = true;
      paused = false;
      elapsed = 0;
      last = 0;
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(tick);
    },
    pause() {
      paused = true;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    },
    resume() {
      if (!running) return;
      paused = false;
      last = 0;
      if (!frame) frame = requestAnimationFrame(tick);
    },
    stop() {
      running = false;
      paused = false;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    },
    isActive() {
      return running;
    },
  };
}
