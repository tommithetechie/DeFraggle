import { AUDIO_CONFIG, AUDIO_DEFAULTS, createAudioEngine } from "../js/audio.js";

let failed = 0;
function assert(condition, message) {
  if (!condition) {
    failed += 1;
    console.error("FAIL " + message);
  }
}

// Deterministic virtual clock supporting both setTimeout and setInterval.
function createFakeClock() {
  let timeMs = 0;
  let nextId = 1;
  const timers = new Map();

  return {
    now: () => timeMs,
    scheduleTimer(fn, ms) {
      const id = nextId++;
      timers.set(id, { fn, fireAt: timeMs + Math.max(0, ms), interval: null });
      return id;
    },
    cancelTimer(id) {
      timers.delete(id);
    },
    scheduleInterval(fn, ms) {
      const id = nextId++;
      const step = Math.max(1, ms);
      timers.set(id, { fn, fireAt: timeMs + step, interval: step });
      return id;
    },
    cancelInterval(id) {
      timers.delete(id);
    },
    pendingCount() {
      return timers.size;
    },
    advance(ms) {
      const target = timeMs + ms;
      while (true) {
        let earliestId = null;
        let earliestTime = Infinity;
        for (const [id, item] of timers.entries()) {
          if (item.fireAt <= target && item.fireAt < earliestTime) {
            earliestTime = item.fireAt;
            earliestId = id;
          }
        }
        if (earliestId === null) break;
        const item = timers.get(earliestId);
        timeMs = item.fireAt;
        if (item.interval !== null) {
          item.fireAt += item.interval;
        } else {
          timers.delete(earliestId);
        }
        item.fn();
      }
      timeMs = target;
    },
  };
}

function createMockMediaEnv(durationSec = 600.03) {
  const elements = [];

  function createMediaElement(src) {
    const listeners = new Map();
    const el = {
      src,
      preload: "auto",
      loop: false,
      volume: 1,
      duration: durationSec,
      currentTime: 0,
      paused: true,
      playCount: 0,
      pauseCount: 0,
      play() {
        this.paused = false;
        this.playCount += 1;
        return Promise.resolve();
      },
      pause() {
        this.paused = true;
        this.pauseCount += 1;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        if (listeners.has(type)) listeners.get(type).delete(fn);
      },
      emit(type) {
        if (!listeners.has(type)) return;
        for (const fn of [...listeners.get(type)]) fn();
      },
      listenerCount(type) {
        return listeners.has(type) ? listeners.get(type).size : 0;
      },
    };
    elements.push(el);
    return el;
  }

  return { createMediaElement, elements };
}

// 1. Defaults & lazy initialization.
assert(AUDIO_DEFAULTS.enabled === false, "audio disabled by default");
assert(AUDIO_DEFAULTS.volume === 0.25, "conservative 25% default volume");
assert(AUDIO_DEFAULTS.src === "sound.mp3", "default audio source is sound.mp3");

{
  const clock = createFakeClock();
  const env = createMockMediaEnv();
  const engine = createAudioEngine({
    createMediaElement: env.createMediaElement,
    now: clock.now,
    scheduleTimer: clock.scheduleTimer,
    cancelTimer: clock.cancelTimer,
    scheduleInterval: clock.scheduleInterval,
    cancelInterval: clock.cancelInterval,
  });

  assert(engine.getState().initialized === false, "no decks created at construction");
  engine.onSessionStart();
  assert(engine.getState().initialized === false, "no decks created while disabled");
  assert(env.elements.length === 0, "0 audio elements created while disabled");
  assert(clock.pendingCount() === 0, "0 timers while disabled");
  engine.dispose();
}

// 2. Graceful degradation when HTML5 Audio is unavailable or throws.
{
  const clock = createFakeClock();
  const engine = createAudioEngine({
    createMediaElement() {
      throw new Error("Audio unavailable");
    },
    now: clock.now,
    scheduleTimer: clock.scheduleTimer,
    cancelTimer: clock.cancelTimer,
    scheduleInterval: clock.scheduleInterval,
    cancelInterval: clock.cancelInterval,
  });

  engine.setEnabled(true);
  engine.onSessionStart();
  engine.previewSound();
  assert(engine.getState().available === false, "marks unavailable when Audio throws");
  assert(engine.getState().initialized === false, "does not retain broken decks");
  engine.dispose();
}

// 3. Enable, fade-in, volume, mute, pause/resume (preserving position), smooth 10-min crossfade looping, stop, reset, close.
{
  const clock = createFakeClock();
  const env = createMockMediaEnv(600);
  const engine = createAudioEngine({
    createMediaElement: env.createMediaElement,
    now: clock.now,
    scheduleTimer: clock.scheduleTimer,
    cancelTimer: clock.cancelTimer,
    scheduleInterval: clock.scheduleInterval,
    cancelInterval: clock.cancelInterval,
  });

  engine.setEnabled(true);
  assert(engine.getState().initialized === true, "decks created on enable");
  assert(env.elements.length === 2, "exactly 2 streaming decks created");
  assert(env.elements[0].src === "sound.mp3" && env.elements[1].src === "sound.mp3", "both decks use sound.mp3");
  assert(env.elements[0].loop === true && env.elements[1].loop === true, "native loop fallback enabled");

  // Start session -> smooth fade-in to 25%.
  engine.onSessionStart();
  assert(engine.getState().playing === true, "playing after session start");
  clock.advance(AUDIO_CONFIG.fadeInMs + 50);
  assert(Math.abs(env.elements[0].volume - 0.25) < 0.001, `faded in to 0.25 (got ${env.elements[0].volume})`);
  assert(engine.getState().hasFadeInterval === false, "fade interval stops once idle");

  // Volume change + clamping.
  engine.setVolume(0.6);
  clock.advance(150);
  assert(Math.abs(env.elements[0].volume - 0.6) < 0.001, `volume ramped to 0.6 (got ${env.elements[0].volume})`);
  engine.setVolume(2);
  assert(engine.getState().volume === 1, "volume clamped to 1");
  engine.setVolume(-1);
  assert(engine.getState().volume === 0, "volume clamped to 0");
  engine.setVolume(0.4);
  clock.advance(150);

  // Mute & Unmute smoothly.
  engine.setMuted(true);
  clock.advance(150);
  assert(env.elements[0].volume === 0, "muted fades volume to 0");
  engine.setMuted(false);
  clock.advance(150);
  assert(Math.abs(env.elements[0].volume - 0.4) < 0.001, "unmute restores volume to 0.4");

  // Pause fades out and keeps currentTime; Resume continues seamlessly.
  env.elements[0].currentTime = 142.5;
  engine.onPause();
  clock.advance(AUDIO_CONFIG.pauseFadeMs + 50);
  assert(engine.getState().playing === false, "pause stops playback after fade-out");
  assert(env.elements[0].paused === true, "deck 0 paused");
  assert(env.elements[0].currentTime === 142.5, "pause preserves track position");

  engine.onResume();
  clock.advance(AUDIO_CONFIG.fadeInMs + 50);
  assert(engine.getState().playing === true, "resume restarts playback");
  assert(env.elements[0].currentTime === 142.5, "resume continues from paused position");

  // Smooth auto-loop crossfade across 10-minute boundary (multiple consecutive loops!).
  for (let loopCycle = 0; loopCycle < 4; loopCycle += 1) {
    const outgoingIdx = engine.getState().activeDeck;
    const incomingIdx = outgoingIdx === 0 ? 1 : 0;
    env.elements[outgoingIdx].currentTime = 598.0; // 2.0s remaining (< 2.5s crossfade window)
    env.elements[outgoingIdx].emit("timeupdate");

    assert(engine.getState().crossfading === true, `loop ${loopCycle}: crossfade started`);
    assert(engine.getState().activeDeck === incomingIdx, `loop ${loopCycle}: active deck swapped to ${incomingIdx}`);
    assert(env.elements[incomingIdx].paused === false, `loop ${loopCycle}: incoming deck started`);
    assert(env.elements[incomingIdx].currentTime === 0, `loop ${loopCycle}: incoming deck starts at 0`);

    clock.advance(2100);
    assert(engine.getState().crossfading === false, `loop ${loopCycle}: crossfade completed`);
    assert(env.elements[outgoingIdx].paused === true, `loop ${loopCycle}: outgoing deck paused`);
    assert(env.elements[outgoingIdx].currentTime === 0, `loop ${loopCycle}: outgoing deck rewound to 0`);
    assert(Math.abs(env.elements[incomingIdx].volume - 0.4) < 0.001, `loop ${loopCycle}: incoming deck at target volume`);
  }
  assert(engine.getMetrics().crossfadesCompleted === 4, "4 smooth loop crossfades completed");
  assert(engine.getMetrics().decksCreated === 2, "still only 2 decks created across all loops");

  // Stop fades out cleanly.
  engine.onStop();
  clock.advance(AUDIO_CONFIG.fadeOutMs + 50);
  assert(engine.getState().playing === false, "stop halts playback");
  assert(clock.pendingCount() === 0, "0 timers after stop");

  // Reset stops and resets position to 0.
  engine.onSessionStart();
  clock.advance(500);
  const activeBeforeReset = engine.getState().activeDeck;
  env.elements[activeBeforeReset].currentTime = 88;
  engine.onReset();
  clock.advance(AUDIO_CONFIG.pauseFadeMs + 50);
  assert(engine.getState().playing === false, "reset halts playback");
  assert(env.elements[activeBeforeReset].currentTime === 0, "reset rewinds track to 0");

  // Close stops cleanly.
  engine.onSessionStart();
  clock.advance(500);
  engine.onClose();
  clock.advance(AUDIO_CONFIG.fadeOutMs + 50);
  assert(engine.getState().playing === false, "close halts playback");
  assert(clock.pendingCount() === 0, "0 timers after close");

  // Dispose removes listeners and clears resources.
  engine.dispose();
  assert(env.elements[0].listenerCount("timeupdate") === 0, "dispose removed deck 0 listeners");
  assert(env.elements[1].listenerCount("timeupdate") === 0, "dispose removed deck 1 listeners");
  assert(clock.pendingCount() === 0, "0 timers after dispose");
}

// 4. Preview playback works while disabled and stops cleanly.
{
  const clock = createFakeClock();
  const env = createMockMediaEnv(600);
  const engine = createAudioEngine({
    createMediaElement: env.createMediaElement,
    now: clock.now,
    scheduleTimer: clock.scheduleTimer,
    cancelTimer: clock.cancelTimer,
    scheduleInterval: clock.scheduleInterval,
    cancelInterval: clock.cancelInterval,
  });

  assert(engine.getState().enabled === false, "starts disabled for preview");
  assert(engine.previewSound() === true, "previewSound returns true");
  assert(engine.getState().previewing === true && engine.getState().playing === true, "preview playing");
  clock.advance(AUDIO_CONFIG.previewDurationMs + 200);
  assert(engine.getState().previewing === false, "preview ended");
  assert(engine.getState().playing === false, "preview stopped cleanly");
  assert(clock.pendingCount() === 0, "0 timers after preview");
  engine.dispose();
}

// 5. Hidden-tab suspension & visibility restore.
{
  const clock = createFakeClock();
  const env = createMockMediaEnv(600);
  const engine = createAudioEngine({
    createMediaElement: env.createMediaElement,
    now: clock.now,
    scheduleTimer: clock.scheduleTimer,
    cancelTimer: clock.cancelTimer,
    scheduleInterval: clock.scheduleInterval,
    cancelInterval: clock.cancelInterval,
  });

  engine.setEnabled(true);
  engine.onSessionStart();
  clock.advance(500);
  assert(engine.getState().playing === true, "playing before tab hide");

  engine.setHidden(true);
  assert(engine.getState().playing === false, "immediately paused on hidden tab");
  assert(clock.pendingCount() === 0, "0 timers while hidden");

  engine.setHidden(false);
  clock.advance(500);
  assert(engine.getState().playing === true, "resumed playback on visible tab");

  // Disable cleanly stops playback.
  engine.setEnabled(false);
  clock.advance(300);
  assert(engine.getState().playing === false, "disable stops playback");
  assert(clock.pendingCount() === 0, "0 timers when disabled");
  engine.dispose();
}

if (failed) {
  console.error(failed + " audio assertion(s) failed");
  process.exit(1);
}
console.log("All sound.mp3 audio engine unit and lifecycle tests passed.");
