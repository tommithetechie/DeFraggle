// Procedural mechanical hard drive audio engine (Web Audio API).
//
// Synthesizes 1995-2002 IDE hard drive acoustics without prerecorded samples:
//   1. Continuous spindle motor harmonics + aerodynamic/bearing noise + subtle drift.
//   2. Spin-up acceleration (with startup head-unpark calibration) and spin-down coasting.
//   3. Voice-coil actuator seeks (body torque thump + resonant enclosure knock + braking clack).
//   4. Organic read/write chatter bursts aggregated safely across Slow..Turbo speeds.
//   5. Occasional subtle idle servo/thermal calibration during active idle phases.
//
// Acoustic parameters are centralized in AUDIO_DEFAULTS, AUDIO_CONFIG, and
// AUDIO_PROFILES below so every profile can be fine-tuned by ear without
// modifying synthesis logic.

export const AUDIO_DEFAULTS = {
  enabled: false,
  muted: false,
  volume: 0.25, // Conservative 25% default
  profile: "classic1998",
  spindleEnabled: true,
  seekEnabled: true,
  spinTransitionsEnabled: true,
};

export const AUDIO_CONFIG = {
  // Overall output ceiling before mute gain; paired with perceptual volume curve.
  masterCeiling: 0.9,
  volumeCurveExponent: 1.45,

  // Strict concurrency & scheduling limits for multi-hour Endless reliability.
  maxActiveVoices: 8,
  maxScheduledBurstClicks: 4,
  windageBufferSeconds: 3.0,
  transientBufferSeconds: 0.35,

  // Smooth parameter ramps to prevent audible clicks or pops.
  gainRampSec: 0.028,
  muteRampSec: 0.025,
  toggleRampSec: 0.04,
  quickFadeSec: 0.12,

  // Master dynamics compressor keeps peaks natural and prevents clipping.
  compressor: {
    threshold: -15,
    knee: 14,
    ratio: 4.5,
    attack: 0.003,
    release: 0.14,
  },

  // Minimum intervals between aggregated activity events per speed (ms).
  rateLimitsMs: {
    analyze: { slow: 85, normal: 60, fast: 46, turbo: 36 },
    relocate: { slow: 45, normal: 52, fast: 38, turbo: 28 },
    compact: { slow: 45, normal: 46, fast: 34, turbo: 26 },
    activity: { slow: 70, normal: 60, fast: 45, turbo: 36 },
  },

  // Natural controller cadence: brief breathing pause after dense Fast/Turbo bursts.
  burstCadence: {
    minBurstsBeforeGap: 5,
    maxBurstsBeforeGap: 11,
    gapMinMs: 42,
    gapMaxMs: 95,
  },

  // Idle thermal/servo calibration cadence (ms) while idling during a session.
  idleCalibration: {
    minDelayMs: 5500,
    maxDelayMs: 12500,
  },

  // Auto-spindown delay after a finite Classic pass finishes without further action.
  postCompleteIdleMs: 6000,

  // Preview sequence timings (ms).
  preview: {
    spinUpMs: 950,
    settleMs: 320,
    activityMs: 1250,
    spinDownMs: 850,
  },
};

export const AUDIO_PROFILES = {
  classic1998: {
    id: "classic1998",
    label: "Classic IDE (1998)",
    description: "5,400 RPM ball-bearing hum with balanced mechanical clicking and warm chatter.",
    rpm: 5400,
    spindle: {
      fundamentalHz: 90,
      level: 0.24,
      harmonics: [
        { mult: 1, type: "sine", weight: 0.44 },
        { mult: 2, type: "triangle", weight: 0.24 },
        { mult: 3, type: "sine", weight: 0.11 },
        { mult: 5, type: "sine", weight: 0.045 },
      ],
      toneLowpassHz: 620,
      driftRateHz: 0.21,
      driftDepthHz: 24,
      airflowFreqHz: 330,
      airflowQ: 0.95,
      airflowLevel: 0.16,
      bearingFreqHz: 1380,
      bearingQ: 1.5,
      bearingLevel: 0.075,
      startFreqRatio: 0.24,
      endFreqRatio: 0.18,
    },
    chassis: {
      lowShelfFreqHz: 220,
      lowShelfGainDb: 2.5,
      bodyPeakFreqHz: 380,
      bodyPeakQ: 1.2,
      bodyPeakGainDb: 2.0,
      highCutFreqHz: 4800,
      highCutQ: 0.7,
    },
    seek: {
      level: 0.62,
      bodyFreqHz: 225,
      bodyDecayMs: 11,
      bodyWeight: 0.48,
      knockFreqHz: 1180,
      knockQ: 5.2,
      knockDecayMs: 9.5,
      knockWeight: 0.72,
      clackFreqHz: 2150,
      clackQ: 4.4,
      clackDecayMs: 6.5,
      clackWeight: 0.34,
      attackMs: 0.8,
      doubleSeekThreshold: 0.24,
      doubleDelayMinMs: 6,
      doubleDelayMaxMs: 14,
      pitchJitter: 0.14,
      ampJitter: 0.28,
    },
    chatter: {
      level: 0.46,
      minSpacingMs: 18,
      maxSpacingMs: 42,
      rateScale: 1.0,
    },
    spinUpSec: 2.1,
    spinDownSec: 1.75,
  },

  clunky1995: {
    id: "clunky1995",
    label: "Clunky HDD (1995)",
    description: "4,500 RPM heavier vibration with deeper, chunkier actuator knocks.",
    rpm: 4500,
    spindle: {
      fundamentalHz: 75,
      level: 0.31,
      harmonics: [
        { mult: 1, type: "sine", weight: 0.48 },
        { mult: 2, type: "triangle", weight: 0.30 },
        { mult: 3, type: "triangle", weight: 0.15 },
        { mult: 4, type: "sine", weight: 0.08 },
      ],
      toneLowpassHz: 520,
      driftRateHz: 0.17,
      driftDepthHz: 20,
      airflowFreqHz: 260,
      airflowQ: 1.1,
      airflowLevel: 0.20,
      bearingFreqHz: 980,
      bearingQ: 1.75,
      bearingLevel: 0.11,
      startFreqRatio: 0.22,
      endFreqRatio: 0.16,
    },
    chassis: {
      lowShelfFreqHz: 190,
      lowShelfGainDb: 4.0,
      bodyPeakFreqHz: 310,
      bodyPeakQ: 1.4,
      bodyPeakGainDb: 3.5,
      highCutFreqHz: 3800,
      highCutQ: 0.75,
    },
    seek: {
      level: 0.78,
      bodyFreqHz: 162,
      bodyDecayMs: 16,
      bodyWeight: 0.66,
      knockFreqHz: 830,
      knockQ: 6.4,
      knockDecayMs: 13.5,
      knockWeight: 0.85,
      clackFreqHz: 1560,
      clackQ: 5.0,
      clackDecayMs: 9.0,
      clackWeight: 0.42,
      attackMs: 0.7,
      doubleSeekThreshold: 0.18,
      doubleDelayMinMs: 8,
      doubleDelayMaxMs: 18,
      pitchJitter: 0.16,
      ampJitter: 0.30,
    },
    chatter: {
      level: 0.56,
      minSpacingMs: 22,
      maxSpacingMs: 48,
      rateScale: 1.18,
    },
    spinUpSec: 2.6,
    spinDownSec: 2.2,
  },

  performance2000: {
    id: "performance2000",
    label: "Performance HDD (2000)",
    description: "7,200 RPM higher rotational tone with crisp, rapid typewriter-like seeks.",
    rpm: 7200,
    spindle: {
      fundamentalHz: 120,
      level: 0.25,
      harmonics: [
        { mult: 1, type: "sine", weight: 0.38 },
        { mult: 2, type: "triangle", weight: 0.26 },
        { mult: 3, type: "sine", weight: 0.16 },
        { mult: 6, type: "sine", weight: 0.05 },
      ],
      toneLowpassHz: 920,
      driftRateHz: 0.29,
      driftDepthHz: 32,
      airflowFreqHz: 440,
      airflowQ: 1.0,
      airflowLevel: 0.15,
      bearingFreqHz: 2050,
      bearingQ: 2.1,
      bearingLevel: 0.085,
      startFreqRatio: 0.26,
      endFreqRatio: 0.20,
    },
    chassis: {
      lowShelfFreqHz: 240,
      lowShelfGainDb: 1.0,
      bodyPeakFreqHz: 480,
      bodyPeakQ: 1.1,
      bodyPeakGainDb: 1.5,
      highCutFreqHz: 6200,
      highCutQ: 0.7,
    },
    seek: {
      level: 0.64,
      bodyFreqHz: 285,
      bodyDecayMs: 7.5,
      bodyWeight: 0.36,
      knockFreqHz: 1680,
      knockQ: 6.0,
      knockDecayMs: 6.5,
      knockWeight: 0.74,
      clackFreqHz: 2950,
      clackQ: 5.0,
      clackDecayMs: 4.5,
      clackWeight: 0.48,
      attackMs: 0.5,
      doubleSeekThreshold: 0.26,
      doubleDelayMinMs: 4.5,
      doubleDelayMaxMs: 11,
      pitchJitter: 0.12,
      ampJitter: 0.26,
    },
    chatter: {
      level: 0.50,
      minSpacingMs: 13,
      maxSpacingMs: 32,
      rateScale: 0.80,
    },
    spinUpSec: 1.85,
    spinDownSec: 1.55,
  },

  quiet: {
    id: "quiet",
    label: "Quiet HDD",
    description: "Fluid-dynamic bearing hush with soft, dampened seeks for long Endless sessions.",
    rpm: 5400,
    spindle: {
      fundamentalHz: 90,
      level: 0.13,
      harmonics: [
        { mult: 1, type: "sine", weight: 0.46 },
        { mult: 2, type: "sine", weight: 0.14 },
        { mult: 3, type: "sine", weight: 0.04 },
      ],
      toneLowpassHz: 420,
      driftRateHz: 0.15,
      driftDepthHz: 14,
      airflowFreqHz: 290,
      airflowQ: 0.85,
      airflowLevel: 0.11,
      bearingFreqHz: 720,
      bearingQ: 0.9,
      bearingLevel: 0.032,
      startFreqRatio: 0.26,
      endFreqRatio: 0.20,
    },
    chassis: {
      lowShelfFreqHz: 200,
      lowShelfGainDb: 1.5,
      bodyPeakFreqHz: 320,
      bodyPeakQ: 0.9,
      bodyPeakGainDb: 0.5,
      highCutFreqHz: 2600,
      highCutQ: 0.65,
    },
    seek: {
      level: 0.36,
      bodyFreqHz: 185,
      bodyDecayMs: 12,
      bodyWeight: 0.42,
      knockFreqHz: 920,
      knockQ: 3.1,
      knockDecayMs: 10,
      knockWeight: 0.56,
      clackFreqHz: 1580,
      clackQ: 2.6,
      clackDecayMs: 7.0,
      clackWeight: 0.18,
      attackMs: 1.4,
      doubleSeekThreshold: 0.36,
      doubleDelayMinMs: 7,
      doubleDelayMaxMs: 14,
      pitchJitter: 0.10,
      ampJitter: 0.22,
    },
    chatter: {
      level: 0.28,
      minSpacingMs: 24,
      maxSpacingMs: 52,
      rateScale: 1.25,
    },
    spinUpSec: 1.95,
    spinDownSec: 1.55,
  },
};

export const AUDIO_PROFILE_LIST = Object.values(AUDIO_PROFILES);

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function safeDisconnect(node) {
  if (!node) return;
  try {
    node.disconnect();
  } catch {
    // Ignore disconnect errors on already-disconnected nodes.
  }
}

function safeStop(node, when) {
  if (!node) return;
  try {
    if (typeof when === "number") node.stop(when);
    else node.stop();
  } catch {
    // Ignore stop errors on nodes that already ended or never started.
  }
}

function safeRampLinear(param, target, now, durationSec) {
  if (!param) return;
  const dur = Math.max(0.004, durationSec || 0.025);
  try {
    param.cancelScheduledValues(now);
    const current = Number.isFinite(param.value) ? param.value : target;
    param.setValueAtTime(current, now);
    param.linearRampToValueAtTime(target, now + dur);
  } catch {
    try {
      param.value = target;
    } catch {
      // Ignore fallback failures.
    }
  }
}

function safeRampExp(param, target, now, durationSec) {
  if (!param) return;
  const safeTarget = Math.max(0.0001, target);
  const dur = Math.max(0.004, durationSec || 0.025);
  try {
    param.cancelScheduledValues(now);
    const current = Math.max(0.0001, Number.isFinite(param.value) ? param.value : safeTarget);
    param.setValueAtTime(current, now);
    param.exponentialRampToValueAtTime(safeTarget, now + dur);
  } catch {
    safeRampLinear(param, safeTarget, now, dur);
  }
}

function perceptualVolume(volume) {
  const v = clamp(Number(volume) || 0, 0, 1);
  if (v <= 0) return 0;
  return Math.pow(v, AUDIO_CONFIG.volumeCurveExponent) * AUDIO_CONFIG.masterCeiling;
}

// Seamless pink/brown-tilted noise buffer for spindle windage & bearing bed.
function buildWindageBuffer(ctx, rand) {
  const sampleRate = ctx.sampleRate || 44100;
  const length = Math.max(256, Math.floor(sampleRate * AUDIO_CONFIG.windageBufferSeconds));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  for (let i = 0; i < length; i += 1) {
    const white = rand() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.950 * b2 + white * 0.048;
    b3 = 0.850 * b3 + white * 0.095;
    data[i] = (b0 + b1 + b2 + b3 + white * 0.14) * 0.55;
  }

  // Equal-power loop seam crossfade over ~80ms so multi-hour looping never clicks.
  const fadeSamples = Math.min(Math.floor(sampleRate * 0.08), Math.floor(length / 4));
  for (let i = 0; i < fadeSamples; i += 1) {
    const t = i / fadeSamples;
    const fadeIn = Math.sin(t * Math.PI * 0.5);
    const fadeOut = Math.cos(t * Math.PI * 0.5);
    const tailIndex = length - fadeSamples + i;
    data[i] = data[i] * fadeIn + data[tailIndex] * fadeOut;
  }
  return buffer;
}

// Reusable crisp mechanical transient noise pool sliced at random offsets per click.
function buildTransientBuffer(ctx, rand) {
  const sampleRate = ctx.sampleRate || 44100;
  const length = Math.max(256, Math.floor(sampleRate * AUDIO_CONFIG.transientBufferSeconds));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  let prev = 0;
  for (let i = 0; i < length; i += 1) {
    const white = rand() * 2 - 1;
    // Slight high-pass crispness mixed with natural broadband texture.
    const crisp = white - prev * 0.35;
    prev = white;
    data[i] = clamp(crisp * 0.72, -0.98, 0.98);
  }
  return buffer;
}

export function createAudioEngine({
  AudioContextClass = null,
  now = () => (typeof performance !== "undefined" ? performance.now() : Date.now()),
  scheduleTimer = (fn, ms) => globalThis.setTimeout(fn, ms),
  cancelTimer = (id) => globalThis.clearTimeout(id),
  random = () => Math.random(),
} = {}) {
  let enabled = AUDIO_DEFAULTS.enabled;
  let muted = AUDIO_DEFAULTS.muted;
  let volume = AUDIO_DEFAULTS.volume;
  let profileId = AUDIO_DEFAULTS.profile;
  let spindleEnabled = AUDIO_DEFAULTS.spindleEnabled;
  let seekEnabled = AUDIO_DEFAULTS.seekEnabled;
  let spinTransitionsEnabled = AUDIO_DEFAULTS.spinTransitionsEnabled;

  let hidden = false;
  let sessionActive = false;
  let sessionPaused = false;
  let sessionPhase = "off"; // off | analyze | relocate | compact | activity | idle | pass-pause
  let powerState = "off"; // off | spinning-up | running | spinning-down
  let available = true;
  let initError = null;
  let disposed = false;

  // Web Audio graph (single lazily-created AudioContext).
  let ctx = null;
  let buffers = null;
  let bus = null; // { chassisLow, chassisBody, chassisHigh, compressor, masterGain, muteGain, actuatorInput }
  let spindleRig = null; // Active continuous nodes while motor is powered.
  const activeVoices = new Set();

  // Timers & tokens (bounded: at most one timer per purpose, always cleared on cancel/dispose).
  let spinTimer = null;
  let spinToken = 0;
  let idleCalTimer = null;
  let postCompleteTimer = null;
  let previewTimers = [];
  let previewToken = 0;
  let previewing = false;
  let previewOwnedSpindle = false;

  // Activity aggregation state.
  let lastActivityMs = 0;
  let burstCooldownUntilMs = 0;
  let burstsSinceGap = 0;
  let nextGapAt = AUDIO_CONFIG.burstCadence.minBurstsBeforeGap;
  let lastHeadPosNorm = 0.25;

  // Counters for diagnostics and automated tests.
  const metrics = {
    contextCreations: 0,
    buffersCreated: 0,
    spindleStarts: 0,
    spindleStops: 0,
    spinUps: 0,
    spinDowns: 0,
    voicesCreated: 0,
    voicesCleaned: 0,
    voicesDroppedByCap: 0,
    previewsStarted: 0,
    idleCalibrations: 0,
    suspends: 0,
    resumes: 0,
  };

  function getProfile() {
    return AUDIO_PROFILES[profileId] || AUDIO_PROFILES[AUDIO_DEFAULTS.profile];
  }

  function resolveAudioContextClass() {
    if (AudioContextClass) return AudioContextClass;
    if (typeof globalThis !== "undefined") {
      return globalThis.AudioContext || globalThis.webkitAudioContext || null;
    }
    return null;
  }

  function clearSpinTimer() {
    if (spinTimer !== null) {
      cancelTimer(spinTimer);
      spinTimer = null;
    }
  }

  function clearIdleCalTimer() {
    if (idleCalTimer !== null) {
      cancelTimer(idleCalTimer);
      idleCalTimer = null;
    }
  }

  function clearPostCompleteTimer() {
    if (postCompleteTimer !== null) {
      cancelTimer(postCompleteTimer);
      postCompleteTimer = null;
    }
  }

  function clearPreviewTimers() {
    for (const id of previewTimers) cancelTimer(id);
    previewTimers = [];
  }

  function ensureContext() {
    if (disposed || !available) return null;
    if (ctx) return ctx;

    const Ctor = resolveAudioContextClass();
    if (!Ctor) {
      available = false;
      initError = "Web Audio API is unavailable in this browser.";
      return null;
    }

    try {
      ctx = new Ctor();
      metrics.contextCreations += 1;

      const chassisLow = ctx.createBiquadFilter();
      chassisLow.type = "lowshelf";
      const chassisBody = ctx.createBiquadFilter();
      chassisBody.type = "peaking";
      const chassisHigh = ctx.createBiquadFilter();
      chassisHigh.type = "lowpass";

      const compressor = ctx.createDynamicsCompressor();
      const compCfg = AUDIO_CONFIG.compressor;
      compressor.threshold.value = compCfg.threshold;
      compressor.knee.value = compCfg.knee;
      compressor.ratio.value = compCfg.ratio;
      compressor.attack.value = compCfg.attack;
      compressor.release.value = compCfg.release;

      const masterGain = ctx.createGain();
      masterGain.gain.value = perceptualVolume(volume);

      const muteGain = ctx.createGain();
      muteGain.gain.value = shouldOutputBeAudible() ? 1 : 0;

      const actuatorInput = ctx.createGain();
      actuatorInput.gain.value = 1;

      actuatorInput.connect(chassisLow);
      chassisLow.connect(chassisBody);
      chassisBody.connect(chassisHigh);
      chassisHigh.connect(compressor);
      compressor.connect(masterGain);
      masterGain.connect(muteGain);
      muteGain.connect(ctx.destination);

      bus = {
        chassisLow,
        chassisBody,
        chassisHigh,
        compressor,
        masterGain,
        muteGain,
        actuatorInput,
      };

      buffers = {
        windage: buildWindageBuffer(ctx, random),
        transient: buildTransientBuffer(ctx, random),
      };
      metrics.buffersCreated += 2;

      applyChassisProfile(getProfile(), false);
      return ctx;
    } catch (error) {
      available = false;
      initError = error && error.message ? error.message : "Failed to initialize Web Audio.";
      ctx = null;
      bus = null;
      buffers = null;
      return null;
    }
  }

  function shouldOutputBeAudible() {
    if (disposed || hidden || muted) return false;
    return enabled || previewing;
  }

  function resumeContextSafe() {
    if (!ctx || disposed || hidden) return;
    if (ctx.state === "suspended" && typeof ctx.resume === "function") {
      metrics.resumes += 1;
      try {
        const result = ctx.resume();
        if (result && typeof result.catch === "function") {
          result.catch(() => {});
        }
      } catch {
        // Ignore resume errors when blocked by autoplay policy.
      }
    }
  }

  function suspendContextSafe() {
    if (!ctx || disposed) return;
    if (ctx.state === "running" && typeof ctx.suspend === "function") {
      metrics.suspends += 1;
      try {
        const result = ctx.suspend();
        if (result && typeof result.catch === "function") {
          result.catch(() => {});
        }
      } catch {
        // Ignore suspend errors.
      }
    }
  }

  function syncMuteAndVolume(immediate = false) {
    if (!ctx || !bus) return;
    const t = ctx.currentTime;
    const targetVol = perceptualVolume(volume);
    const targetMute = shouldOutputBeAudible() ? 1 : 0;
    if (immediate) {
      try {
        bus.masterGain.gain.cancelScheduledValues(t);
        bus.masterGain.gain.setValueAtTime(targetVol, t);
        bus.muteGain.gain.cancelScheduledValues(t);
        bus.muteGain.gain.setValueAtTime(targetMute, t);
      } catch {
        bus.masterGain.gain.value = targetVol;
        bus.muteGain.gain.value = targetMute;
      }
    } else {
      safeRampLinear(bus.masterGain.gain, targetVol, t, AUDIO_CONFIG.gainRampSec);
      safeRampLinear(bus.muteGain.gain, targetMute, t, AUDIO_CONFIG.muteRampSec);
    }
  }

  function applyChassisProfile(profile, smooth = true) {
    if (!ctx || !bus) return;
    const t = ctx.currentTime;
    const c = profile.chassis;
    if (!smooth) {
      bus.chassisLow.frequency.value = c.lowShelfFreqHz;
      bus.chassisLow.gain.value = c.lowShelfGainDb;
      bus.chassisBody.frequency.value = c.bodyPeakFreqHz;
      bus.chassisBody.Q.value = c.bodyPeakQ;
      bus.chassisBody.gain.value = c.bodyPeakGainDb;
      bus.chassisHigh.frequency.value = c.highCutFreqHz;
      bus.chassisHigh.Q.value = c.highCutQ;
      return;
    }
    const dur = AUDIO_CONFIG.toggleRampSec;
    safeRampExp(bus.chassisLow.frequency, c.lowShelfFreqHz, t, dur);
    safeRampLinear(bus.chassisLow.gain, c.lowShelfGainDb, t, dur);
    safeRampExp(bus.chassisBody.frequency, c.bodyPeakFreqHz, t, dur);
    safeRampLinear(bus.chassisBody.Q, c.bodyPeakQ, t, dur);
    safeRampLinear(bus.chassisBody.gain, c.bodyPeakGainDb, t, dur);
    safeRampExp(bus.chassisHigh.frequency, c.highCutFreqHz, t, dur);
    safeRampLinear(bus.chassisHigh.Q, c.highCutQ, t, dur);
  }

  function cleanupVoice(voice) {
    if (!activeVoices.has(voice)) return;
    activeVoices.delete(voice);
    metrics.voicesCleaned += 1;
    for (const src of voice.sources) {
      src.onended = null;
      safeStop(src);
    }
    for (const node of voice.nodes) {
      safeDisconnect(node);
    }
  }

  function sweepExpiredVoices() {
    if (!ctx || activeVoices.size === 0) return;
    const t = ctx.currentTime;
    for (const voice of [...activeVoices]) {
      if (voice.endTime + 0.05 < t) {
        cleanupVoice(voice);
      }
    }
  }

  function stopAllVoices() {
    for (const voice of [...activeVoices]) {
      cleanupVoice(voice);
    }
  }

  function teardownSpindleRig() {
    if (!spindleRig) return;
    const rig = spindleRig;
    spindleRig = null;
    metrics.spindleStops += 1;
    for (const item of rig.oscillators) {
      safeStop(item.osc);
      safeDisconnect(item.osc);
      safeDisconnect(item.gain);
    }
    safeStop(rig.driftLfo);
    safeDisconnect(rig.driftLfo);
    safeDisconnect(rig.driftGain);
    safeStop(rig.noiseSource);
    safeDisconnect(rig.noiseSource);
    safeDisconnect(rig.toneLowpass);
    safeDisconnect(rig.airflowFilter);
    safeDisconnect(rig.airflowGain);
    safeDisconnect(rig.bearingFilter);
    safeDisconnect(rig.bearingGain);
    safeDisconnect(rig.spindleMaster);
  }

  function createSpindleRig(profile, startRatio = 1) {
    if (!ctx || !bus || !buffers) return null;
    teardownSpindleRig();

    const t = ctx.currentTime;
    const s = profile.spindle;
    const spindleMaster = ctx.createGain();
    spindleMaster.gain.setValueAtTime(0.0001, t);
    spindleMaster.connect(bus.chassisLow);

    const toneLowpass = ctx.createBiquadFilter();
    toneLowpass.type = "lowpass";
    toneLowpass.frequency.setValueAtTime(Math.max(120, s.toneLowpassHz * startRatio), t);
    toneLowpass.Q.value = 0.7;
    toneLowpass.connect(spindleMaster);

    const oscillators = [];
    for (const h of s.harmonics) {
      const osc = ctx.createOscillator();
      osc.type = h.type;
      const startFreq = Math.max(18, s.fundamentalHz * h.mult * startRatio);
      osc.frequency.setValueAtTime(startFreq, t);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(h.weight, t);
      osc.connect(gain);
      gain.connect(toneLowpass);
      osc.start(t);
      oscillators.push({ osc, gain, mult: h.mult, weight: h.weight });
    }

    // Subtle slow drift prevents static, artificial-sounding continuous oscillators.
    const driftLfo = ctx.createOscillator();
    driftLfo.type = "sine";
    driftLfo.frequency.setValueAtTime(s.driftRateHz, t);
    const driftGain = ctx.createGain();
    driftGain.gain.setValueAtTime(s.driftDepthHz, t);
    driftLfo.connect(driftGain);
    driftGain.connect(toneLowpass.frequency);
    driftLfo.start(t);

    // Looping aerodynamic airflow + ball-bearing raceway noise.
    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = buffers.windage;
    noiseSource.loop = true;

    const airflowFilter = ctx.createBiquadFilter();
    airflowFilter.type = "bandpass";
    airflowFilter.frequency.setValueAtTime(Math.max(80, s.airflowFreqHz * Math.max(0.4, startRatio)), t);
    airflowFilter.Q.value = s.airflowQ;
    const airflowGain = ctx.createGain();
    airflowGain.gain.setValueAtTime(s.airflowLevel * Math.max(0.15, startRatio), t);

    const bearingFilter = ctx.createBiquadFilter();
    bearingFilter.type = "bandpass";
    bearingFilter.frequency.setValueAtTime(Math.max(180, s.bearingFreqHz * Math.max(0.35, startRatio)), t);
    bearingFilter.Q.value = s.bearingQ;
    const bearingGain = ctx.createGain();
    bearingGain.gain.setValueAtTime(s.bearingLevel * Math.max(0.1, startRatio), t);

    noiseSource.connect(airflowFilter);
    airflowFilter.connect(airflowGain);
    airflowGain.connect(spindleMaster);

    noiseSource.connect(bearingFilter);
    bearingFilter.connect(bearingGain);
    bearingGain.connect(spindleMaster);

    noiseSource.start(t);

    metrics.spindleStarts += 1;
    spindleRig = {
      profileId: profile.id,
      spindleMaster,
      toneLowpass,
      oscillators,
      driftLfo,
      driftGain,
      noiseSource,
      airflowFilter,
      airflowGain,
      bearingFilter,
      bearingGain,
    };
    return spindleRig;
  }

  function targetSpindleLevel(profile) {
    return spindleEnabled ? profile.spindle.level : 0;
  }

  function syncSpindleToggle(smooth = true) {
    if (!ctx || !spindleRig) return;
    if (powerState === "spinning-down") return;
    const profile = getProfile();
    const target = targetSpindleLevel(profile);
    const t = ctx.currentTime;
    if (smooth) {
      safeRampLinear(spindleRig.spindleMaster.gain, target, t, AUDIO_CONFIG.toggleRampSec);
    } else {
      spindleRig.spindleMaster.gain.setValueAtTime(target, t);
    }
  }

  // Synthesize a single voice-coil actuator impulse (body thump + modal knock/clack).
  function playSingleTransient({
    intensity = 0.7,
    distanceNorm = 0.3,
    headPosNorm = 0.5,
    timeOffsetSec = 0,
    isChatter = false,
    useSecondaryTone = false,
  } = {}) {
    if (!ctx || !bus || !buffers || !seekEnabled || !shouldOutputBeAudible()) return false;
    sweepExpiredVoices();
    if (activeVoices.size >= AUDIO_CONFIG.maxActiveVoices) {
      metrics.voicesDroppedByCap += 1;
      return false;
    }

    const profile = getProfile();
    const sk = profile.seek;
    const t0 = ctx.currentTime + Math.max(0, timeOffsetSec);

    const pitchVar = 1 + (random() * 2 - 1) * sk.pitchJitter;
    const ampVar = 1 + (random() * 2 - 1) * sk.ampJitter;
    // Inner vs outer platter track position subtly shifts enclosure resonance (~±6%).
    const posShift = 0.94 + clamp(headPosNorm, 0, 1) * 0.12;
    const distScale = 0.8 + clamp(distanceNorm, 0, 1) * 0.45;
    const baseLevel = (isChatter ? profile.chatter.level : sk.level) * clamp(intensity, 0.12, 1.35) * ampVar;

    const attackSec = (sk.attackMs / 1000) * (isChatter ? 1.15 : 1.0);
    const bodyDecaySec = (sk.bodyDecayMs / 1000) * (isChatter ? 0.68 : 0.85 + distanceNorm * 0.45);
    const knockDecaySec = ((useSecondaryTone ? sk.clackDecayMs : sk.knockDecayMs) / 1000) * (isChatter ? 0.72 : 1.0);
    const totalDur = Math.max(bodyDecaySec, knockDecaySec) + attackSec + 0.014;
    const endTime = t0 + totalDur;

    const nodes = [];
    const sources = [];

    // 1. Low-mid body thump (voice-coil torque reaction against HDA & steel bay).
    const bodyOsc = ctx.createOscillator();
    bodyOsc.type = isChatter ? "sine" : "triangle";
    const startBodyHz = Math.max(55, sk.bodyFreqHz * pitchVar * (1.06 - distanceNorm * 0.18));
    bodyOsc.frequency.setValueAtTime(startBodyHz, t0);
    bodyOsc.frequency.exponentialRampToValueAtTime(Math.max(42, startBodyHz * 0.56), t0 + bodyDecaySec);

    const bodyGain = ctx.createGain();
    const bodyPeak = Math.max(0.0002, baseLevel * sk.bodyWeight * distScale * (isChatter ? 0.65 : 1.0));
    bodyGain.gain.setValueAtTime(0.0001, t0);
    bodyGain.gain.linearRampToValueAtTime(bodyPeak, t0 + attackSec);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, t0 + attackSec + bodyDecaySec);
    bodyGain.gain.linearRampToValueAtTime(0, endTime);

    bodyOsc.connect(bodyGain);
    bodyGain.connect(bus.actuatorInput);
    nodes.push(bodyOsc, bodyGain);
    sources.push(bodyOsc);

    // 2. Resonant modal knock/clack (filtered transient noise slice).
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = buffers.transient;
    const maxOffset = Math.max(0, buffers.transient.duration - totalDur - 0.01);
    const sliceOffset = maxOffset > 0 ? random() * maxOffset : 0;

    const knockFilter = ctx.createBiquadFilter();
    knockFilter.type = "bandpass";
    const centerHz = (useSecondaryTone ? sk.clackFreqHz : sk.knockFreqHz) * pitchVar * posShift;
    knockFilter.frequency.setValueAtTime(clamp(centerHz, 240, 7500), t0);
    knockFilter.Q.value = (useSecondaryTone ? sk.clackQ : sk.knockQ) * (isChatter ? 0.85 : 1.0);

    const knockGain = ctx.createGain();
    const knockWeight = useSecondaryTone ? sk.clackWeight : sk.knockWeight;
    const knockPeak = Math.max(0.0002, baseLevel * knockWeight * (isChatter ? 0.85 : distScale));
    knockGain.gain.setValueAtTime(0.0001, t0);
    knockGain.gain.linearRampToValueAtTime(knockPeak, t0 + attackSec * 0.75);
    knockGain.gain.exponentialRampToValueAtTime(0.0001, t0 + attackSec + knockDecaySec);
    knockGain.gain.linearRampToValueAtTime(0, endTime);

    noiseSrc.connect(knockFilter);
    knockFilter.connect(knockGain);
    knockGain.connect(bus.actuatorInput);
    nodes.push(noiseSrc, knockFilter, knockGain);
    sources.push(noiseSrc);

    const voice = { nodes, sources, endTime };
    activeVoices.add(voice);
    metrics.voicesCreated += 1;

    // Clean up all nodes as soon as the primary source completes.
    let remaining = sources.length;
    const onSourceEnded = () => {
      remaining -= 1;
      if (remaining <= 0) cleanupVoice(voice);
    };
    bodyOsc.onended = onSourceEnded;
    noiseSrc.onended = onSourceEnded;

    bodyOsc.start(t0);
    bodyOsc.stop(endTime);
    noiseSrc.start(t0, sliceOffset, totalDur);

    return true;
  }

  function triggerSeek({
    distanceNorm = 0.35,
    intensity = 0.8,
    headPosNorm = 0.5,
    timeOffsetSec = 0,
    forceDouble = false,
  } = {}) {
    if (!seekEnabled || !shouldOutputBeAudible()) return;
    const profile = getProfile();
    const sk = profile.seek;
    const dist = clamp(distanceNorm, 0, 1);

    // Acceleration impulse (initial click/thump).
    playSingleTransient({
      intensity,
      distanceNorm: dist,
      headPosNorm,
      timeOffsetSec,
      isChatter: false,
      useSecondaryTone: false,
    });

    // Deceleration / settling clack on longer seeks or explicit double-clicks.
    if (forceDouble || dist >= sk.doubleSeekThreshold) {
      const delayMs =
        sk.doubleDelayMinMs +
        (sk.doubleDelayMaxMs - sk.doubleDelayMinMs) * Math.min(1, dist + random() * 0.25);
      playSingleTransient({
        intensity: intensity * (0.58 + random() * 0.22),
        distanceNorm: dist * 0.7,
        headPosNorm,
        timeOffsetSec: timeOffsetSec + delayMs / 1000,
        isChatter: false,
        useSecondaryTone: true,
      });
    }
  }

  function triggerChatterBurst({
    clicks = 3,
    intensity = 0.55,
    distanceNorm = 0.15,
    headPosNorm = 0.5,
    timeOffsetSec = 0,
  } = {}) {
    if (!seekEnabled || !shouldOutputBeAudible()) return;
    const profile = getProfile();
    const ch = profile.chatter;
    const count = clamp(Math.round(clicks), 1, AUDIO_CONFIG.maxScheduledBurstClicks);
    let offsetSec = Math.max(0, timeOffsetSec);

    for (let i = 0; i < count; i += 1) {
      const contour = i === 0 ? 0.92 : i === count - 1 ? 0.74 : 0.82 + random() * 0.24;
      playSingleTransient({
        intensity: intensity * contour,
        distanceNorm,
        headPosNorm,
        timeOffsetSec: offsetSec,
        isChatter: true,
        useSecondaryTone: i % 2 === 1 && random() > 0.35,
      });
      const stepMs = ch.minSpacingMs + random() * (ch.maxSpacingMs - ch.minSpacingMs);
      offsetSec += stepMs / 1000;
    }
  }

  function triggerCalibrationMovement(isStartup = false) {
    if (!seekEnabled || !shouldOutputBeAudible()) return;
    if (isStartup) {
      // Classic Track-0 head unpark + calibration ticks after spin-up.
      playSingleTransient({ intensity: 0.58, distanceNorm: 0.45, headPosNorm: 0.1, timeOffsetSec: 0, isChatter: false, useSecondaryTone: false });
      playSingleTransient({ intensity: 0.42, distanceNorm: 0.2, headPosNorm: 0.14, timeOffsetSec: 0.048, isChatter: true, useSecondaryTone: true });
      playSingleTransient({ intensity: 0.35, distanceNorm: 0.15, headPosNorm: 0.18, timeOffsetSec: 0.105, isChatter: true, useSecondaryTone: false });
    } else {
      metrics.idleCalibrations += 1;
      playSingleTransient({ intensity: 0.30, distanceNorm: 0.18, headPosNorm: 0.25 + random() * 0.5, timeOffsetSec: 0, isChatter: true, useSecondaryTone: false });
      playSingleTransient({ intensity: 0.24, distanceNorm: 0.12, headPosNorm: 0.3 + random() * 0.4, timeOffsetSec: 0.028 + random() * 0.018, isChatter: true, useSecondaryTone: true });
    }
  }

  function scheduleIdleCalibration() {
    clearIdleCalTimer();
    if (disposed || !enabled || muted || hidden || !seekEnabled) return;
    if (!sessionActive || sessionPaused) return;
    if (sessionPhase !== "idle" && sessionPhase !== "pass-pause") return;
    if (powerState !== "running") return;

    const { minDelayMs, maxDelayMs } = AUDIO_CONFIG.idleCalibration;
    const delayMs = minDelayMs + random() * (maxDelayMs - minDelayMs);
    idleCalTimer = scheduleTimer(() => {
      idleCalTimer = null;
      if (
        !disposed &&
        enabled &&
        !muted &&
        !hidden &&
        seekEnabled &&
        sessionActive &&
        !sessionPaused &&
        (sessionPhase === "idle" || sessionPhase === "pass-pause") &&
        powerState === "running"
      ) {
        triggerCalibrationMovement(false);
        scheduleIdleCalibration();
      }
    }, delayMs);
  }

  function startSpinUp({ durationSec = null, isPreview = false } = {}) {
    clearPostCompleteTimer();
    clearSpinTimer();
    const audioCtx = ensureContext();
    if (!audioCtx || !bus) return;
    resumeContextSafe();
    syncMuteAndVolume(false);

    const profile = getProfile();
    const s = profile.spindle;
    const t = audioCtx.currentTime;

    // If already running with matching profile, simply ensure spindle gain matches toggle.
    if (powerState === "running" && spindleRig && spindleRig.profileId === profile.id) {
      syncSpindleToggle(true);
      return;
    }

    // If spindle motor is toggled off, enter logical running state without creating continuous oscillators.
    if (!spindleEnabled) {
      teardownSpindleRig();
      powerState = "running";
      return;
    }

    const doRamp = spinTransitionsEnabled;
    const rampSec = doRamp ? (durationSec ?? profile.spinUpSec) : AUDIO_CONFIG.quickFadeSec;

    const startRatio = doRamp ? s.startFreqRatio : 1;
    const rig = createSpindleRig(profile, startRatio);
    if (!rig) return;

    const targetGain = targetSpindleLevel(profile);
    if (doRamp) {
      metrics.spinUps += 1;
      powerState = "spinning-up";
      // Subtle motor-start electrical/bearing impulse.
      if (seekEnabled && spindleEnabled) {
        playSingleTransient({ intensity: 0.34, distanceNorm: 0.1, headPosNorm: 0.05, timeOffsetSec: 0.02, isChatter: true, useSecondaryTone: false });
      }
      for (const item of rig.oscillators) {
        safeRampExp(item.osc.frequency, Math.max(20, s.fundamentalHz * item.mult), t, rampSec);
      }
      safeRampExp(rig.toneLowpass.frequency, s.toneLowpassHz, t, rampSec);
      safeRampExp(rig.airflowFilter.frequency, s.airflowFreqHz, t, rampSec);
      safeRampLinear(rig.airflowGain.gain, s.airflowLevel, t, rampSec);
      safeRampExp(rig.bearingFilter.frequency, s.bearingFreqHz, t, rampSec);
      safeRampLinear(rig.bearingGain.gain, s.bearingLevel, t, rampSec);
      safeRampLinear(rig.spindleMaster.gain, targetGain, t, rampSec * 0.85);

      const token = ++spinToken;
      spinTimer = scheduleTimer(() => {
        if (token !== spinToken || disposed) return;
        spinTimer = null;
        powerState = "running";
        if (!isPreview && seekEnabled && shouldOutputBeAudible()) {
          triggerCalibrationMovement(true);
        }
        if (sessionActive && !sessionPaused && (sessionPhase === "idle" || sessionPhase === "pass-pause")) {
          scheduleIdleCalibration();
        }
      }, Math.round(rampSec * 1000));
    } else {
      powerState = "running";
      safeRampLinear(rig.spindleMaster.gain, targetGain, t, rampSec);
    }
  }

  function startSpinDown({ durationSec = null, immediate = false } = {}) {
    clearPostCompleteTimer();
    clearIdleCalTimer();
    clearSpinTimer();

    if (powerState === "off" && !spindleRig) {
      stopAllVoices();
      return;
    }

    if (!ctx || !spindleRig || immediate) {
      stopAllVoices();
      teardownSpindleRig();
      powerState = "off";
      if (!sessionActive && !previewing) suspendContextSafe();
      return;
    }

    const profile = getProfile();
    const s = profile.spindle;
    const t = ctx.currentTime;
    const doRamp = spinTransitionsEnabled && spindleEnabled && shouldOutputBeAudible();
    const rampSec = doRamp ? (durationSec ?? profile.spinDownSec) : AUDIO_CONFIG.quickFadeSec;

    if (doRamp) {
      metrics.spinDowns += 1;
      if (seekEnabled) {
        // Soft head-parking clack as drive spins down.
        playSingleTransient({ intensity: 0.44, distanceNorm: 0.35, headPosNorm: 0.05, timeOffsetSec: 0, isChatter: false, useSecondaryTone: true });
      }
      for (const item of spindleRig.oscillators) {
        safeRampExp(item.osc.frequency, Math.max(18, s.fundamentalHz * item.mult * s.endFreqRatio), t, rampSec);
      }
      safeRampExp(spindleRig.toneLowpass.frequency, Math.max(100, s.toneLowpassHz * 0.3), t, rampSec);
      safeRampExp(spindleRig.airflowFilter.frequency, Math.max(70, s.airflowFreqHz * 0.35), t, rampSec);
      safeRampExp(spindleRig.bearingFilter.frequency, Math.max(140, s.bearingFreqHz * 0.3), t, rampSec);
    }

    safeRampLinear(spindleRig.spindleMaster.gain, 0, t, rampSec);
    powerState = "spinning-down";

    const token = ++spinToken;
    spinTimer = scheduleTimer(() => {
      if (token !== spinToken || disposed) return;
      spinTimer = null;
      teardownSpindleRig();
      powerState = "off";
      if (!sessionActive && !previewing) suspendContextSafe();
    }, Math.round(rampSec * 1000) + 40);
  }

  function cancelPreview() {
    if (!previewing && previewTimers.length === 0) return;
    previewToken += 1;
    clearPreviewTimers();
    previewing = false;
    if (previewOwnedSpindle) {
      previewOwnedSpindle = false;
      if (!enabled || !sessionActive) {
        startSpinDown({ immediate: !enabled || hidden || muted });
      }
    }
    syncMuteAndVolume(false);
  }

  function rebuildSpindleForProfile() {
    const profile = getProfile();
    applyChassisProfile(profile, true);
    if (!ctx || !spindleRig) return;
    if (powerState === "running" || powerState === "spinning-up") {
      clearSpinTimer();
      const rig = createSpindleRig(profile, 1);
      if (rig) {
        safeRampLinear(rig.spindleMaster.gain, targetSpindleLevel(profile), ctx.currentTime, AUDIO_CONFIG.toggleRampSec);
        powerState = "running";
      }
    }
  }

  function pickNextBurstGap() {
    const { minBurstsBeforeGap, maxBurstsBeforeGap } = AUDIO_CONFIG.burstCadence;
    return minBurstsBeforeGap + Math.floor(random() * (maxBurstsBeforeGap - minBurstsBeforeGap + 1));
  }

  // --- Public API ---

  function initFromUserGesture() {
    if (disposed) return false;
    const audioCtx = ensureContext();
    if (!audioCtx) return false;
    resumeContextSafe();
    return true;
  }

  function setEnabled(nextEnabled) {
    const next = Boolean(nextEnabled);
    if (next === enabled) return;
    enabled = next;
    cancelPreview();

    if (enabled) {
      ensureContext();
      resumeContextSafe();
      syncMuteAndVolume(false);
      if (sessionActive && !hidden) {
        startSpinUp();
      }
    } else {
      clearPostCompleteTimer();
      clearIdleCalTimer();
      clearSpinTimer();
      stopAllVoices();
      if (ctx && spindleRig) {
        safeRampLinear(spindleRig.spindleMaster.gain, 0, ctx.currentTime, AUDIO_CONFIG.gainRampSec);
      }
      teardownSpindleRig();
      powerState = "off";
      syncMuteAndVolume(false);
      suspendContextSafe();
    }
  }

  function setMuted(nextMuted) {
    const next = Boolean(nextMuted);
    if (next === muted) return;
    muted = next;
    if (muted) {
      clearIdleCalTimer();
    } else if (enabled || previewing) {
      ensureContext();
      resumeContextSafe();
    }
    syncMuteAndVolume(false);
    if (!muted && sessionActive && !sessionPaused && (sessionPhase === "idle" || sessionPhase === "pass-pause")) {
      scheduleIdleCalibration();
    }
  }

  function setVolume(nextVolume) {
    const clamped = clamp(Number(nextVolume), 0, 1);
    if (!Number.isFinite(clamped)) return;
    volume = clamped;
    syncMuteAndVolume(false);
  }

  function setProfile(nextProfileId) {
    if (!Object.prototype.hasOwnProperty.call(AUDIO_PROFILES, nextProfileId)) return;
    if (profileId === nextProfileId) return;
    profileId = nextProfileId;
    rebuildSpindleForProfile();
  }

  function setSpindleEnabled(next) {
    const val = Boolean(next);
    if (spindleEnabled === val) return;
    spindleEnabled = val;
    if (spindleEnabled && enabled && sessionActive && !hidden && powerState === "running" && !spindleRig) {
      const audioCtx = ensureContext();
      if (audioCtx) {
        const rig = createSpindleRig(getProfile(), 1);
        if (rig) {
          safeRampLinear(rig.spindleMaster.gain, targetSpindleLevel(getProfile()), audioCtx.currentTime, AUDIO_CONFIG.toggleRampSec);
        }
      }
    } else if (!spindleEnabled && spindleRig && powerState !== "spinning-down") {
      syncSpindleToggle(true);
    } else {
      syncSpindleToggle(true);
    }
  }

  function setSeekEnabled(next) {
    const val = Boolean(next);
    if (seekEnabled === val) return;
    seekEnabled = val;
    if (!seekEnabled) {
      clearIdleCalTimer();
      stopAllVoices();
    } else if (sessionActive && !sessionPaused && (sessionPhase === "idle" || sessionPhase === "pass-pause")) {
      scheduleIdleCalibration();
    }
  }

  function setSpinTransitionsEnabled(next) {
    spinTransitionsEnabled = Boolean(next);
  }

  function onSessionStart(initialPhase = "analyze") {
    cancelPreview();
    clearPostCompleteTimer();
    sessionActive = true;
    sessionPaused = false;
    sessionPhase = initialPhase;
    lastActivityMs = 0;
    burstCooldownUntilMs = 0;
    burstsSinceGap = 0;
    nextGapAt = pickNextBurstGap();

    if (!enabled || hidden) return;
    startSpinUp();
  }

  function onPause() {
    sessionPaused = true;
    clearIdleCalTimer();
    if (enabled && seekEnabled && shouldOutputBeAudible() && powerState === "running") {
      // Single soft settle click as active seeks halt; spindle hum stays on.
      playSingleTransient({ intensity: 0.28, distanceNorm: 0.1, headPosNorm: lastHeadPosNorm, isChatter: true, useSecondaryTone: true });
    }
  }

  function onResume() {
    if (!sessionActive) return;
    sessionPaused = false;
    if (!enabled || hidden) return;
    resumeContextSafe();
    if (powerState === "off" || powerState === "spinning-down") {
      startSpinUp();
    } else if (sessionPhase === "idle" || sessionPhase === "pass-pause") {
      scheduleIdleCalibration();
    }
  }

  function onSessionComplete({ keepSpinningBrief = true } = {}) {
    sessionActive = false;
    sessionPaused = false;
    sessionPhase = "off";
    clearIdleCalTimer();
    if (!enabled || powerState === "off") return;

    if (keepSpinningBrief) {
      clearPostCompleteTimer();
      postCompleteTimer = scheduleTimer(() => {
        postCompleteTimer = null;
        if (!sessionActive && !previewing && powerState !== "off") {
          startSpinDown();
        }
      }, AUDIO_CONFIG.postCompleteIdleMs);
    } else {
      startSpinDown();
    }
  }

  function onStop() {
    cancelPreview();
    sessionActive = false;
    sessionPaused = false;
    sessionPhase = "off";
    clearIdleCalTimer();
    clearPostCompleteTimer();
    if (powerState !== "off") {
      startSpinDown();
    }
  }

  function onReset() {
    cancelPreview();
    sessionActive = false;
    sessionPaused = false;
    sessionPhase = "off";
    clearIdleCalTimer();
    clearPostCompleteTimer();
    stopAllVoices();
    if (powerState !== "off") {
      startSpinDown({ durationSec: 0.45, immediate: !spinTransitionsEnabled || !enabled || muted || hidden });
    }
  }

  function onClose() {
    cancelPreview();
    sessionActive = false;
    sessionPaused = false;
    sessionPhase = "off";
    clearIdleCalTimer();
    clearPostCompleteTimer();
    if (powerState !== "off") {
      startSpinDown();
    }
  }

  function setHidden(isHidden) {
    const next = Boolean(isHidden);
    if (next === hidden) return;
    hidden = next;
    if (hidden) {
      cancelPreview();
      clearIdleCalTimer();
      clearPostCompleteTimer();
      stopAllVoices();
      syncMuteAndVolume(true);
      suspendContextSafe();
    } else {
      if (enabled && sessionActive) {
        resumeContextSafe();
        syncMuteAndVolume(false);
        if (powerState === "off" || powerState === "spinning-down") {
          startSpinUp();
        } else if (!sessionPaused && (sessionPhase === "idle" || sessionPhase === "pass-pause")) {
          scheduleIdleCalibration();
        }
      } else {
        syncMuteAndVolume(false);
      }
    }
  }

  function onActivity(event) {
    if (!event || disposed) return;
    const prevPhase = sessionPhase;
    if (event.kind) sessionPhase = event.kind;

    if (!enabled || hidden || sessionPaused || !sessionActive) return;

    // Handle idle / pass-pause transitions: stop active chatter, schedule subtle idle calibration.
    if (event.kind === "idle" || event.kind === "pass-pause") {
      if (prevPhase !== "idle" && prevPhase !== "pass-pause") {
        scheduleIdleCalibration();
      }
      return;
    }

    clearIdleCalTimer();
    if (!seekEnabled || !shouldOutputBeAudible()) return;
    if (powerState === "off") {
      startSpinUp();
      return;
    }

    const tNow = now();
    const profile = getProfile();
    const speed = event.speed || "normal";
    const kindKey =
      event.kind === "analyze"
        ? "analyze"
        : event.kind === "compact"
          ? "compact"
          : event.kind === "fs-activity"
            ? "activity"
            : "relocate";

    const rateTable = AUDIO_CONFIG.rateLimitsMs[kindKey] || AUDIO_CONFIG.rateLimitsMs.relocate;
    const baseMinMs = (rateTable[speed] || rateTable.normal) * profile.chatter.rateScale;

    // Allow micro-breathing gaps on Fast/Turbo so bursts sound organic rather than a continuous buzz.
    if ((speed === "fast" || speed === "turbo") && tNow < burstCooldownUntilMs) {
      return;
    }

    const minIntervalMs = baseMinMs * (0.78 + random() * 0.44);
    if (lastActivityMs && tNow - lastActivityMs < minIntervalMs) {
      return;
    }

    lastActivityMs = tNow;
    const total = Math.max(1, event.totalClusters || 1);
    const headNorm = clamp((event.headPos || 0) / total, 0, 1);
    const headTravel = Math.abs(headNorm - lastHeadPosNorm);
    lastHeadPosNorm = headNorm;

    if (speed === "fast" || speed === "turbo") {
      burstsSinceGap += 1;
      if (burstsSinceGap >= nextGapAt) {
        burstsSinceGap = 0;
        nextGapAt = pickNextBurstGap();
        const { gapMinMs, gapMaxMs } = AUDIO_CONFIG.burstCadence;
        burstCooldownUntilMs = tNow + gapMinMs + random() * (gapMaxMs - gapMinMs);
      }
    }

    // Light attenuation during spin-up so seeks fade in naturally if activity begins immediately.
    const spinScale = powerState === "spinning-up" ? 0.6 : 1.0;

    if (event.kind === "analyze") {
      // Light sequential read chatter with occasional subtle track seek.
      const intensity = (speed === "turbo" ? 0.48 : speed === "fast" ? 0.44 : 0.36) * spinScale;
      if (event.crossedBoundary || random() < 0.16) {
        triggerSeek({
          distanceNorm: 0.12 + random() * 0.18,
          intensity: intensity * 0.9,
          headPosNorm: headNorm,
        });
      } else {
        triggerChatterBurst({
          clicks: speed === "slow" ? 1 : 2,
          intensity,
          distanceNorm: 0.08,
          headPosNorm: headNorm,
        });
      }
      return;
    }

    if (event.kind === "relocate") {
      const dist = clamp(Math.max(event.maxDistance || 0, headTravel), 0.05, 1);
      const count = Math.max(1, event.count || 1);
      const intensity = clamp(0.62 + dist * 0.35 + (event.groupChanged ? 0.14 : 0), 0.45, 1.15) * spinScale;

      // Distinct mechanical seek scaled by virtual seek distance.
      triggerSeek({
        distanceNorm: dist,
        intensity,
        headPosNorm: headNorm,
        forceDouble: Boolean(event.groupChanged) || dist >= profile.seek.doubleSeekThreshold,
      });

      // Pair multi-cluster bursts with softer trailing write chatter.
      if (count >= 2 || speed === "fast" || speed === "turbo") {
        triggerChatterBurst({
          clicks: Math.min(3, 1 + Math.floor(Math.log2(count + 1))),
          intensity: 0.56 * spinScale,
          distanceNorm: dist * 0.4,
          headPosNorm: headNorm,
          timeOffsetSec: 0.018 + random() * 0.012,
        });
      }
      return;
    }

    if (event.kind === "compact") {
      const dist = clamp(Math.max(event.maxDistance || 0, headTravel), 0.04, 0.85);
      const count = Math.max(1, event.count || 1);
      // Compaction has recognizable dense back-and-forth chatter bursts, with a stronger seek at group starts.
      if (event.groupChanged) {
        triggerSeek({
          distanceNorm: Math.max(0.24, dist),
          intensity: 0.84 * spinScale,
          headPosNorm: headNorm,
          forceDouble: true,
        });
      }
      const burstClicks = count >= 4 ? 3 : count >= 2 ? 2 : 1;
      triggerChatterBurst({
        clicks: burstClicks,
        intensity: (0.64 + Math.min(0.22, count * 0.03)) * spinScale,
        distanceNorm: dist * 0.55,
        headPosNorm: headNorm,
        timeOffsetSec: event.groupChanged ? 0.02 : 0,
      });
      return;
    }

    if (event.kind === "fs-activity") {
      if (event.deleted > 0 && !event.created && !event.modified) {
        // Quick FAT/directory update double-tick.
        triggerSeek({
          distanceNorm: 0.16,
          intensity: 0.52 * spinScale,
          headPosNorm: headNorm,
          forceDouble: true,
        });
      } else if (event.created > 0) {
        // File creation: allocation seek + write chatter burst.
        triggerSeek({
          distanceNorm: Math.max(0.25, headTravel),
          intensity: 0.72 * spinScale,
          headPosNorm: headNorm,
        });
        triggerChatterBurst({
          clicks: 3,
          intensity: 0.56 * spinScale,
          distanceNorm: 0.2,
          headPosNorm: headNorm,
          timeOffsetSec: 0.022,
        });
      } else {
        // File modification (expand/shrink): moderate seek + short ripple.
        triggerSeek({
          distanceNorm: Math.max(0.2, headTravel),
          intensity: 0.62 * spinScale,
          headPosNorm: headNorm,
        });
        triggerChatterBurst({
          clicks: 2,
          intensity: 0.48 * spinScale,
          distanceNorm: 0.14,
          headPosNorm: headNorm,
          timeOffsetSec: 0.02,
        });
      }
    }
  }

  function previewSound() {
    if (disposed || hidden) return false;
    cancelPreview();
    const audioCtx = ensureContext();
    if (!audioCtx || !bus) return false;

    previewing = true;
    metrics.previewsStarted += 1;
    const token = ++previewToken;
    resumeContextSafe();
    syncMuteAndVolume(false);

    const cfg = AUDIO_CONFIG.preview;
    const alreadyRunning = enabled && sessionActive && (powerState === "running" || powerState === "spinning-up");
    previewOwnedSpindle = !alreadyRunning;

    const scheduleStep = (fn, delayMs) => {
      const id = scheduleTimer(() => {
        if (token !== previewToken || disposed) return;
        fn();
      }, delayMs);
      previewTimers.push(id);
    };

    let cursorMs = 0;

    if (previewOwnedSpindle && (spindleEnabled || spinTransitionsEnabled)) {
      startSpinUp({ durationSec: cfg.spinUpMs / 1000, isPreview: true });
      cursorMs += spinTransitionsEnabled ? cfg.spinUpMs : 140;
    }

    cursorMs += cfg.settleMs;

    // Play a short, representative sequence of seeks and read/write chatter.
    if (seekEnabled) {
      scheduleStep(() => {
        triggerCalibrationMovement(true);
      }, cursorMs);

      scheduleStep(() => {
        triggerSeek({ distanceNorm: 0.62, intensity: 0.85, headPosNorm: 0.25, forceDouble: true });
        triggerChatterBurst({ clicks: 3, intensity: 0.58, distanceNorm: 0.22, headPosNorm: 0.3, timeOffsetSec: 0.03 });
      }, cursorMs + 220);

      scheduleStep(() => {
        triggerChatterBurst({ clicks: 3, intensity: 0.52, distanceNorm: 0.16, headPosNorm: 0.48 });
      }, cursorMs + 480);

      scheduleStep(() => {
        triggerSeek({ distanceNorm: 0.82, intensity: 0.92, headPosNorm: 0.72, forceDouble: true });
        triggerChatterBurst({ clicks: 4, intensity: 0.64, distanceNorm: 0.28, headPosNorm: 0.68, timeOffsetSec: 0.025 });
      }, cursorMs + 720);

      scheduleStep(() => {
        triggerSeek({ distanceNorm: 0.35, intensity: 0.72, headPosNorm: 0.4 });
      }, cursorMs + 1040);
    }

    cursorMs += cfg.activityMs;

    scheduleStep(() => {
      if (previewOwnedSpindle && (!enabled || !sessionActive)) {
        startSpinDown({ durationSec: cfg.spinDownMs / 1000 });
      }
    }, cursorMs);

    const endDelayMs = cursorMs + (previewOwnedSpindle ? cfg.spinDownMs + 80 : 120);
    scheduleStep(() => {
      previewing = false;
      previewOwnedSpindle = false;
      clearPreviewTimers();
      syncMuteAndVolume(false);
      if (!enabled && powerState === "off") suspendContextSafe();
    }, endDelayMs);

    return true;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    previewToken += 1;
    spinToken += 1;
    clearPreviewTimers();
    clearSpinTimer();
    clearIdleCalTimer();
    clearPostCompleteTimer();
    previewing = false;
    previewOwnedSpindle = false;
    sessionActive = false;
    sessionPaused = false;
    sessionPhase = "off";
    stopAllVoices();
    if (ctx && bus) {
      try {
        bus.muteGain.gain.cancelScheduledValues(ctx.currentTime);
        bus.muteGain.gain.setValueAtTime(0, ctx.currentTime);
      } catch {
        // Ignore
      }
    }
    teardownSpindleRig();
    powerState = "off";
    if (bus) {
      safeDisconnect(bus.actuatorInput);
      safeDisconnect(bus.chassisLow);
      safeDisconnect(bus.chassisBody);
      safeDisconnect(bus.chassisHigh);
      safeDisconnect(bus.compressor);
      safeDisconnect(bus.masterGain);
      safeDisconnect(bus.muteGain);
      bus = null;
    }
    if (ctx && typeof ctx.close === "function") {
      try {
        const res = ctx.close();
        if (res && typeof res.catch === "function") res.catch(() => {});
      } catch {
        // Ignore close errors.
      }
    }
    ctx = null;
    buffers = null;
  }

  function getState() {
    return {
      enabled,
      muted,
      volume,
      profile: profileId,
      spindleEnabled,
      seekEnabled,
      spinTransitionsEnabled,
      available,
      initError,
      hidden,
      sessionActive,
      sessionPaused,
      sessionPhase,
      powerState,
      previewing,
      hasContext: Boolean(ctx),
      contextState: ctx ? ctx.state : "uninitialized",
      spindleActive: Boolean(spindleRig),
      activeVoiceCount: activeVoices.size,
      pendingPreviewTimers: previewTimers.length,
      hasIdleCalTimer: idleCalTimer !== null,
      hasSpinTimer: spinTimer !== null,
    };
  }

  function getMetrics() {
    return { ...metrics };
  }

  return {
    initFromUserGesture,
    setEnabled,
    setMuted,
    setVolume,
    setProfile,
    setSpindleEnabled,
    setSeekEnabled,
    setSpinTransitionsEnabled,
    onSessionStart,
    onPause,
    onResume,
    onSessionComplete,
    onStop,
    onReset,
    onClose,
    setHidden,
    onActivity,
    previewSound,
    cancelPreview,
    dispose,
    getState,
    getMetrics,
  };
}
