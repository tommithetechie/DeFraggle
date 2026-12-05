import {
  AUDIO_CONFIG,
  AUDIO_DEFAULTS,
  AUDIO_PROFILES,
  AUDIO_PROFILE_LIST,
  createAudioEngine,
} from "../js/audio.js";

let failed = 0;
function assert(condition, message) {
  if (!condition) {
    failed += 1;
    console.error("FAIL " + message);
  }
}

// Deterministic virtual clock + timer scheduler for unit testing.
function createFakeClock() {
  let timeMs = 0;
  let nextId = 1;
  const timers = new Map();

  return {
    now: () => timeMs,
    scheduleTimer(fn, ms) {
      const id = nextId++;
      timers.set(id, { fn, fireAt: timeMs + Math.max(0, ms) });
      return id;
    },
    cancelTimer(id) {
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
        timers.delete(earliestId);
        timeMs = item.fireAt;
        item.fn();
      }
      timeMs = target;
    },
  };
}

// Lightweight Web Audio API mock tracking nodes, ramps, state, and cleanup.
function createMockAudioEnv(clock) {
  const contexts = [];

  class MockParam {
    constructor(initial = 0) {
      this.value = initial;
      this.events = [];
    }
    cancelScheduledValues(t) {
      this.events.push({ op: "cancel", t });
    }
    setValueAtTime(v, t) {
      this.value = v;
      this.events.push({ op: "set", v, t });
    }
    linearRampToValueAtTime(v, t) {
      this.value = v;
      this.events.push({ op: "linear", v, t });
    }
    exponentialRampToValueAtTime(v, t) {
      if (v <= 0) throw new RangeError("exponentialRampToValueAtTime target must be > 0");
      this.value = v;
      this.events.push({ op: "exp", v, t });
    }
  }

  class MockNode {
    constructor(kind, ctx) {
      this.kind = kind;
      this.ctx = ctx;
      this.connected = false;
      this.disconnected = false;
      ctx.nodes.push(this);
    }
    connect() {
      this.connected = true;
    }
    disconnect() {
      this.disconnected = true;
    }
  }

  class MockSource extends MockNode {
    constructor(kind, ctx) {
      super(kind, ctx);
      this.started = false;
      this.stopped = false;
      this.onended = null;
    }
    start(when = 0, _offset, duration) {
      this.started = true;
      this.startTime = when;
      if (typeof duration === "number") {
        this.endTime = when + duration;
        this.ctx.scheduledSources.push(this);
      }
    }
    stop(when) {
      this.stopped = true;
      this.endTime = typeof when === "number" ? when : this.ctx.currentTime;
      this.ctx.scheduledSources.push(this);
    }
  }

  class MockAudioContext {
    constructor() {
      this.sampleRate = 44100;
      this.state = "suspended";
      this.destination = { kind: "destination" };
      this.nodes = [];
      this.scheduledSources = [];
      this.buffersCreated = 0;
      this.closed = false;
      contexts.push(this);
    }
    get currentTime() {
      return clock.now() / 1000;
    }
    flushEndedSources() {
      const nowSec = this.currentTime;
      const keep = [];
      for (const src of this.scheduledSources) {
        if (typeof src.endTime === "number" && src.endTime <= nowSec) {
          const cb = src.onended;
          src.onended = null;
          if (cb) cb();
        } else {
          keep.push(src);
        }
      }
      this.scheduledSources = keep;
    }
    createGain() {
      const node = new MockNode("gain", this);
      node.gain = new MockParam(1);
      return node;
    }
    createBiquadFilter() {
      const node = new MockNode("biquad", this);
      node.type = "lowpass";
      node.frequency = new MockParam(350);
      node.Q = new MockParam(1);
      node.gain = new MockParam(0);
      return node;
    }
    createDynamicsCompressor() {
      const node = new MockNode("compressor", this);
      node.threshold = new MockParam(-24);
      node.knee = new MockParam(30);
      node.ratio = new MockParam(12);
      node.attack = new MockParam(0.003);
      node.release = new MockParam(0.25);
      return node;
    }
    createOscillator() {
      const node = new MockSource("oscillator", this);
      node.type = "sine";
      node.frequency = new MockParam(440);
      return node;
    }
    createBuffer(channels, length, sampleRate) {
      this.buffersCreated += 1;
      const data = new Float32Array(length);
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: () => data,
      };
    }
    createBufferSource() {
      const node = new MockSource("bufferSource", this);
      node.buffer = null;
      node.loop = false;
      return node;
    }
    resume() {
      if (!this.closed) this.state = "running";
      return Promise.resolve();
    }
    suspend() {
      if (!this.closed) this.state = "suspended";
      return Promise.resolve();
    }
    close() {
      this.closed = true;
      this.state = "closed";
      return Promise.resolve();
    }
  }

  return { MockAudioContext, contexts };
}

// Deterministic PRNG for repeatable unit assertions.
function makeRng(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// 1. Defaults & profile configuration sanity.
assert(AUDIO_DEFAULTS.enabled === false, "audio disabled by default");
assert(AUDIO_DEFAULTS.volume === 0.25, "conservative 25% default volume");
assert(AUDIO_DEFAULTS.profile === "classic1998", "Classic IDE (1998) is default profile");
assert(AUDIO_PROFILE_LIST.length === 4, "exactly 4 acoustic profiles configured");
for (const key of ["classic1998", "clunky1995", "performance2000", "quiet"]) {
  assert(Boolean(AUDIO_PROFILES[key]), `profile ${key} exists`);
}

// 2. Lazy initialization & disabled-by-default behavior.
{
  const clock = createFakeClock();
  const env = createMockAudioEnv(clock);
  const engine = createAudioEngine({
    AudioContextClass: env.MockAudioContext,
    now: clock.now,
    scheduleTimer: clock.scheduleTimer,
    cancelTimer: clock.cancelTimer,
    random: makeRng(1),
  });

  assert(engine.getState().hasContext === false, "no AudioContext created at construction");
  engine.onSessionStart("analyze");
  engine.onActivity({ kind: "relocate", count: 5, speed: "normal", maxDistance: 0.5, headPos: 50, totalClusters: 1000 });
  assert(engine.getState().hasContext === false, "no AudioContext created while disabled");
  assert(engine.getMetrics().voicesCreated === 0, "no voices created while disabled");
  assert(clock.pendingCount() === 0, "no timers created while disabled");
  engine.dispose();
}

// 3. Unavailable Web Audio API degrades gracefully without throwing.
{
  const clock = createFakeClock();
  const engine = createAudioEngine({
    AudioContextClass: class FailingAudioContext {
      constructor() {
        throw new Error("AudioContext blocked");
      }
    },
    now: clock.now,
    scheduleTimer: clock.scheduleTimer,
    cancelTimer: clock.cancelTimer,
    random: makeRng(2),
  });
  engine.setEnabled(true);
  engine.onSessionStart("defrag");
  engine.onActivity({ kind: "relocate", count: 3, speed: "normal", maxDistance: 0.4, headPos: 10, totalClusters: 100 });
  engine.previewSound();
  const st = engine.getState();
  assert(st.available === false, "marks unavailable when AudioContext constructor throws");
  assert(st.hasContext === false, "does not retain broken context");
  engine.dispose();
}

// 4. Enable, spin-up, activity, profile change, volume, mute, pause/resume, stop, reset, close.
{
  const clock = createFakeClock();
  const env = createMockAudioEnv(clock);
  const engine = createAudioEngine({
    AudioContextClass: env.MockAudioContext,
    now: clock.now,
    scheduleTimer: clock.scheduleTimer,
    cancelTimer: clock.cancelTimer,
    random: makeRng(3),
  });

  engine.setEnabled(true);
  assert(engine.getState().hasContext === true, "AudioContext created on enable");
  assert(engine.getMetrics().contextCreations === 1, "exactly 1 AudioContext created");
  assert(engine.getMetrics().buffersCreated === 2, "2 shared noise buffers pre-generated once");

  // Start session -> spin-up.
  engine.onSessionStart("analyze");
  assert(engine.getState().powerState === "spinning-up", "enters spinning-up on session start");
  assert(engine.getState().spindleActive === true, "spindle rig created during spin-up");

  // Complete spin-up -> running + startup calibration clicks.
  clock.advance(2500);
  env.contexts[0].flushEndedSources();
  assert(engine.getState().powerState === "running", "settles to running after spin-up");
  assert(engine.getMetrics().spinUps === 1, "recorded 1 spin-up");

  // Activity across analyze, relocate, compact, fs-activity.
  const beforeVoices = engine.getMetrics().voicesCreated;
  engine.onActivity({ kind: "analyze", count: 10, speed: "normal", headPos: 100, totalClusters: 1200, crossedBoundary: true });
  clock.advance(120);
  engine.onActivity({ kind: "relocate", count: 2, speed: "normal", maxDistance: 0.6, groupChanged: true, headPos: 600, totalClusters: 1200 });
  clock.advance(120);
  engine.onActivity({ kind: "compact", count: 3, speed: "normal", maxDistance: 0.2, groupChanged: true, headPos: 400, totalClusters: 1200 });
  clock.advance(120);
  engine.onActivity({ kind: "fs-activity", created: 1, deleted: 0, modified: 0, speed: "normal", headPos: 300, totalClusters: 1200 });
  assert(engine.getMetrics().voicesCreated > beforeVoices, "simulation events synthesized voices");

  // Flush ended transients and confirm cleanup.
  clock.advance(300);
  env.contexts[0].flushEndedSources();
  assert(engine.getState().activeVoiceCount === 0, "completed transient voices cleaned up");

  // Volume & Mute.
  engine.setVolume(0.6);
  assert(Math.abs(engine.getState().volume - 0.6) < 1e-6, "volume updated to 0.6");
  engine.setVolume(2.5);
  assert(engine.getState().volume === 1, "volume clamped to 1.0");
  engine.setVolume(-0.5);
  assert(engine.getState().volume === 0, "volume clamped to 0.0");
  engine.setVolume(0.35);

  engine.setMuted(true);
  assert(engine.getState().muted === true, "muted state set");
  const mutedVoicesBefore = engine.getMetrics().voicesCreated;
  clock.advance(100);
  engine.onActivity({ kind: "relocate", count: 4, speed: "fast", maxDistance: 0.8, headPos: 800, totalClusters: 1200 });
  assert(engine.getMetrics().voicesCreated === mutedVoicesBefore, "no transient voices spawned while muted");
  engine.setMuted(false);

  // Profile change while running rebuilds spindle without creating another AudioContext.
  const startsBeforeProfile = engine.getMetrics().spindleStarts;
  engine.setProfile("performance2000");
  assert(engine.getState().profile === "performance2000", "profile switched to performance2000");
  assert(engine.getMetrics().spindleStarts === startsBeforeProfile + 1, "spindle rebuilt for new profile");
  assert(engine.getMetrics().contextCreations === 1, "still only 1 AudioContext after profile change");

  // Pause stops active chatter and idle calibration while keeping spindle on.
  engine.onPause();
  assert(engine.getState().sessionPaused === true, "paused state reflected");
  assert(engine.getState().spindleActive === true, "spindle continues while paused");
  const voicesOnPause = engine.getMetrics().voicesCreated;
  clock.advance(150);
  engine.onActivity({ kind: "relocate", count: 4, speed: "normal", maxDistance: 0.7, headPos: 500, totalClusters: 1200 });
  assert(engine.getMetrics().voicesCreated === voicesOnPause, "no chatter while paused");

  // Resume restores activity; idle phase schedules calibration.
  engine.onResume();
  assert(engine.getState().sessionPaused === false, "resumed state reflected");
  engine.onActivity({ kind: "idle" });
  assert(engine.getState().hasIdleCalTimer === true, "idle phase scheduled calibration timer");
  clock.advance(13000);
  env.contexts[0].flushEndedSources();
  assert(engine.getMetrics().idleCalibrations >= 1, "idle calibration fired during idle phase");

  // Stop triggers spin-down and tears down spindle rig cleanly.
  engine.onStop();
  assert(engine.getState().powerState === "spinning-down", "stop triggers spin-down");
  clock.advance(2500);
  env.contexts[0].flushEndedSources();
  assert(engine.getState().powerState === "off", "powerState reaches off after spin-down");
  assert(engine.getState().spindleActive === false, "spindle rig torn down after spin-down");
  assert(engine.getState().activeVoiceCount === 0, "0 active voices after spin-down");
  assert(clock.pendingCount() === 0, "0 lingering timers after stop");

  // Start + Reset cleans up cleanly.
  engine.onSessionStart("defrag");
  clock.advance(2500);
  engine.onReset();
  clock.advance(1000);
  env.contexts[0].flushEndedSources();
  assert(engine.getState().powerState === "off", "reset returns drive to off");
  assert(engine.getState().spindleActive === false, "reset tears down spindle");
  assert(clock.pendingCount() === 0, "0 timers after reset");

  // Start + Close triggers spin-down and cleans up.
  engine.onSessionStart("defrag");
  clock.advance(2500);
  engine.onClose();
  assert(engine.getState().powerState === "spinning-down", "close triggers spin-down");
  clock.advance(2500);
  env.contexts[0].flushEndedSources();
  assert(engine.getState().powerState === "off" && engine.getState().spindleActive === false, "close completes clean spin-down");
  assert(clock.pendingCount() === 0, "0 timers after close");

  engine.dispose();
  assert(env.contexts[0].closed === true, "dispose closes AudioContext");
}

// 5. Preview playback works even when sound checkbox is disabled, and cleans up completely.
{
  const clock = createFakeClock();
  const env = createMockAudioEnv(clock);
  const engine = createAudioEngine({
    AudioContextClass: env.MockAudioContext,
    now: clock.now,
    scheduleTimer: clock.scheduleTimer,
    cancelTimer: clock.cancelTimer,
    random: makeRng(4),
  });

  assert(engine.getState().enabled === false, "starts disabled for preview test");
  const ok = engine.previewSound();
  assert(ok === true, "previewSound returns true");
  assert(engine.getState().previewing === true, "previewing flag active");
  assert(engine.getState().spindleActive === true, "preview spins up spindle");

  clock.advance(1600);
  assert(engine.getMetrics().voicesCreated > 0, "preview synthesized seek/chatter sounds");

  // Finish preview cleanly.
  clock.advance(3000);
  env.contexts[0].flushEndedSources();
  assert(engine.getState().previewing === false, "preview finished");
  assert(engine.getState().powerState === "off", "preview spun down to off");
  assert(engine.getState().spindleActive === false, "preview tore down spindle");
  assert(engine.getState().contextState === "suspended", "context suspended after preview when disabled");
  assert(clock.pendingCount() === 0, "0 timers after preview completion");
  engine.dispose();
}

// 6. Hidden-tab suspension & resume behavior.
{
  const clock = createFakeClock();
  const env = createMockAudioEnv(clock);
  const engine = createAudioEngine({
    AudioContextClass: env.MockAudioContext,
    now: clock.now,
    scheduleTimer: clock.scheduleTimer,
    cancelTimer: clock.cancelTimer,
    random: makeRng(5),
  });

  engine.setEnabled(true);
  engine.onSessionStart("defrag");
  clock.advance(2500);
  assert(engine.getState().contextState === "running", "context running before hide");

  engine.setHidden(true);
  assert(engine.getState().contextState === "suspended", "context suspended when tab hidden");
  const voicesWhileHidden = engine.getMetrics().voicesCreated;
  engine.onActivity({ kind: "relocate", count: 10, speed: "turbo", maxDistance: 0.9, headPos: 500, totalClusters: 1200 });
  assert(engine.getMetrics().voicesCreated === voicesWhileHidden, "no voices created while tab hidden");

  engine.setHidden(false);
  assert(engine.getState().contextState === "running", "context resumed when tab visible again");

  // Disabling stops processing and suspends context.
  engine.setEnabled(false);
  assert(engine.getState().spindleActive === false, "disable tears down spindle");
  assert(engine.getState().contextState === "suspended", "disable suspends context");
  assert(clock.pendingCount() === 0, "disable clears all timers");
  engine.dispose();
}

// 7. Extended Turbo Endless stress test: voice cap, rate aggregation, buffer reuse, cleanup.
{
  const clock = createFakeClock();
  const env = createMockAudioEnv(clock);
  const engine = createAudioEngine({
    AudioContextClass: env.MockAudioContext,
    now: clock.now,
    scheduleTimer: clock.scheduleTimer,
    cancelTimer: clock.cancelTimer,
    random: makeRng(6),
  });

  engine.setEnabled(true);
  engine.setProfile("performance2000");
  engine.onSessionStart("analyze");
  clock.advance(2500);

  let maxObservedVoices = 0;
  // Simulate 50 rapid Turbo Endless cycles (hundreds of frames, thousands of cluster moves).
  for (let cycle = 0; cycle < 50; cycle += 1) {
    // Analyze frames
    for (let f = 0; f < 6; f += 1) {
      clock.advance(16);
      env.contexts[0].flushEndedSources();
      engine.onActivity({
        kind: "analyze",
        count: 200,
        speed: "turbo",
        headPos: f * 200,
        totalClusters: 1248,
        crossedBoundary: true,
      });
      maxObservedVoices = Math.max(maxObservedVoices, engine.getState().activeVoiceCount);
    }
    // Relocate + compact frames (600 moves/sec -> ~10 moves/frame)
    for (let f = 0; f < 16; f += 1) {
      clock.advance(16);
      env.contexts[0].flushEndedSources();
      engine.onActivity({
        kind: f < 10 ? "relocate" : "compact",
        count: 10,
        speed: "turbo",
        maxDistance: 0.45,
        avgDistance: 0.25,
        groupChanged: f % 3 === 0,
        headPos: (f * 73) % 1248,
        totalClusters: 1248,
      });
      maxObservedVoices = Math.max(maxObservedVoices, engine.getState().activeVoiceCount);
    }
    // Pass pause + background activity
    engine.onActivity({ kind: "pass-pause" });
    clock.advance(100);
    for (let a = 0; a < 4; a += 1) {
      clock.advance(50);
      env.contexts[0].flushEndedSources();
      engine.onActivity({
        kind: "fs-activity",
        created: a % 3 === 0 ? 1 : 0,
        deleted: a % 3 === 1 ? 1 : 0,
        modified: a % 3 === 2 ? 1 : 0,
        speed: "turbo",
        headPos: (a * 211) % 1248,
        totalClusters: 1248,
      });
      maxObservedVoices = Math.max(maxObservedVoices, engine.getState().activeVoiceCount);
    }
  }

  const m = engine.getMetrics();
  assert(m.contextCreations === 1, `50 Endless cycles used 1 AudioContext (got ${m.contextCreations})`);
  assert(m.buffersCreated === 2, `50 Endless cycles reused 2 buffers (got ${m.buffersCreated})`);
  assert(
    maxObservedVoices <= AUDIO_CONFIG.maxActiveVoices,
    `active voices stayed <= ${AUDIO_CONFIG.maxActiveVoices} (max=${maxObservedVoices})`
  );
  // 50 cycles * (6*200 + 16*10 + 4) = 68,200 virtual operations aggregated into bounded voices.
  assert(m.voicesCreated > 100 && m.voicesCreated < 2500, `Turbo aggregation bounded voice count (${m.voicesCreated})`);

  engine.onStop();
  clock.advance(2500);
  env.contexts[0].flushEndedSources();
  assert(engine.getState().activeVoiceCount === 0, "all voices cleaned up after 50-cycle stop");
  assert(engine.getMetrics().voicesCleaned === engine.getMetrics().voicesCreated, "100% of created voices cleaned up");
  assert(clock.pendingCount() === 0, "0 timers retained after 50-cycle stop");

  engine.dispose();
}

if (failed) {
  console.error(failed + " audio assertion(s) failed");
  process.exit(1);
}
console.log("All audio engine unit and lifecycle tests passed.");
