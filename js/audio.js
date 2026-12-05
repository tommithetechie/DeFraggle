// Mechanical hard drive audio player using sound.mp3 with smooth auto-looping.
//
// Uses progressive HTML5 Audio streaming (never decodes the 10-minute MP3 into
// a large uncompressed PCM buffer) with a dual-deck crossfade looper so
// playback loops seamlessly across the 10-minute boundary without abrupt cuts
// or audible clicks.

export const AUDIO_DEFAULTS = {
  enabled: false,
  muted: false,
  volume: 0.25, // Conservative 25% default
  src: "sound.mp3",
};

export const AUDIO_CONFIG = {
  src: "sound.mp3",
  // Smooth gain ramp durations (ms).
  fadeInMs: 380,
  fadeOutMs: 520,
  pauseFadeMs: 180,
  muteFadeMs: 100,
  volumeFadeMs: 80,
  // Smooth crossfade window before the end of the 10-minute track (seconds).
  crossfadeSec: 2.5,
  // Preview snippet duration (ms), including smooth fade-in and fade-out.
  previewDurationMs: 4200,
  // Polling cadence (ms) only while an active fade/crossfade is in flight.
  fadeTickMs: 25,
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function createAudioEngine({
  src = AUDIO_CONFIG.src,
  createMediaElement = null,
  now = () => (typeof performance !== "undefined" ? performance.now() : Date.now()),
  scheduleTimer = (fn, ms) => globalThis.setTimeout(fn, ms),
  cancelTimer = (id) => globalThis.clearTimeout(id),
  scheduleInterval = (fn, ms) => globalThis.setInterval(fn, ms),
  cancelInterval = (id) => globalThis.clearInterval(id),
} = {}) {
  let enabled = AUDIO_DEFAULTS.enabled;
  let muted = AUDIO_DEFAULTS.muted;
  let volume = AUDIO_DEFAULTS.volume;

  let hidden = false;
  let sessionActive = false;
  let sessionPaused = false;
  let previewing = false;
  let available = true;
  let initError = null;
  let disposed = false;

  // Dual streaming decks for seamless crossfade looping across the 10-min boundary.
  // Created lazily on first user gesture (enable or preview).
  let decks = null; // [deck0, deck1]
  let activeIndex = 0;
  let crossfading = false;

  // Single bounded interval for active gain fades + single preview timer.
  let fadeInterval = null;
  let previewTimer = null;
  let previewToken = 0;

  const metrics = {
    decksCreated: 0,
    playCalls: 0,
    pauseCalls: 0,
    crossfadesStarted: 0,
    crossfadesCompleted: 0,
    previewsStarted: 0,
    playErrors: 0,
  };

  function effectiveTargetVolume() {
    if (disposed || hidden || muted) return 0;
    if (!enabled && !previewing) return 0;
    return clamp(volume, 0, 1);
  }

  function clearPreviewTimer() {
    if (previewTimer !== null) {
      cancelTimer(previewTimer);
      previewTimer = null;
    }
  }

  function stopFadeLoopIfIdle() {
    if (!decks) {
      if (fadeInterval !== null) {
        cancelInterval(fadeInterval);
        fadeInterval = null;
      }
      return;
    }
    const anyFading = decks.some((d) => d.fade !== null);
    if (!anyFading && fadeInterval !== null) {
      cancelInterval(fadeInterval);
      fadeInterval = null;
    }
  }

  function ensureFadeLoop() {
    if (fadeInterval !== null || disposed) return;
    fadeInterval = scheduleInterval(tickFades, AUDIO_CONFIG.fadeTickMs);
  }

  function setDeckVolumeSafe(deck, vol) {
    const v = clamp(Number(vol) || 0, 0, 1);
    deck.level = v;
    try {
      deck.el.volume = v;
    } catch {
      // Ignore volume assignment errors on restricted elements.
    }
  }

  function pauseDeck(deck, { resetTime = false } = {}) {
    deck.fade = null;
    setDeckVolumeSafe(deck, 0);
    if (deck.playing) {
      deck.playing = false;
      metrics.pauseCalls += 1;
    }
    try {
      deck.el.pause();
    } catch {
      // Ignore pause errors.
    }
    if (resetTime) {
      try {
        deck.el.currentTime = 0;
      } catch {
        // Ignore currentTime errors before metadata loads.
      }
    }
  }

  function startFade(deck, targetLevel, durationMs, onComplete = null) {
    const target = clamp(targetLevel, 0, 1);
    if (durationMs <= 0) {
      deck.fade = null;
      setDeckVolumeSafe(deck, target);
      if (onComplete) onComplete();
      stopFadeLoopIfIdle();
      return;
    }
    deck.fade = {
      startLevel: deck.level,
      targetLevel: target,
      startMs: now(),
      durationMs,
      onComplete,
    };
    ensureFadeLoop();
  }

  function tickFades() {
    if (!decks || disposed) {
      stopFadeLoopIfIdle();
      return;
    }
    const t = now();
    for (const deck of decks) {
      const f = deck.fade;
      if (!f) continue;
      const progress = f.durationMs > 0 ? clamp((t - f.startMs) / f.durationMs, 0, 1) : 1;
      const level = f.startLevel + (f.targetLevel - f.startLevel) * progress;
      setDeckVolumeSafe(deck, level);
      if (progress >= 1) {
        const done = f.onComplete;
        deck.fade = null;
        if (done) done();
      }
    }
    stopFadeLoopIfIdle();
  }

  function makeAudioElement() {
    if (createMediaElement) return createMediaElement(src);
    if (typeof globalThis.Audio === "function") {
      const el = new globalThis.Audio();
      el.preload = "none";
      el.loop = true; // Native loop fallback if timeupdate crossfade is throttled
      el.src = src;
      return el;
    }
    return null;
  }

  function buildDeck(index) {
    const el = makeAudioElement();
    if (!el) return null;
    try {
      el.preload = "none";
      el.loop = true;
      el.volume = 0;
    } catch {
      // Ignore property setup failures on custom mocks.
    }

    const deck = {
      index,
      el,
      level: 0,
      playing: false,
      fade: null,
      onTimeUpdate: null,
      onEnded: null,
      onError: null,
    };

    deck.onTimeUpdate = () => {
      if (disposed || !decks || crossfading) return;
      if (index !== activeIndex || !deck.playing) return;
      if (!shouldPlayNow()) return;
      const dur = Number(el.duration);
      const cur = Number(el.currentTime);
      if (!Number.isFinite(dur) || dur <= AUDIO_CONFIG.crossfadeSec * 2) return;
      const remaining = dur - cur;
      if (remaining > 0 && remaining <= AUDIO_CONFIG.crossfadeSec) {
        beginLoopCrossfade(remaining * 1000);
      }
    };

    deck.onEnded = () => {
      if (disposed || !decks || index !== activeIndex) return;
      if (!shouldPlayNow()) {
        deck.playing = false;
        return;
      }
      // Fallback seamless restart if native loop didn't trigger.
      try {
        el.currentTime = 0;
      } catch {
        // Ignore
      }
      playDeckSafe(deck);
    };

    deck.onError = () => {
      metrics.playErrors += 1;
    };

    if (typeof el.addEventListener === "function") {
      el.addEventListener("timeupdate", deck.onTimeUpdate);
      el.addEventListener("ended", deck.onEnded);
      el.addEventListener("error", deck.onError);
    }

    metrics.decksCreated += 1;
    return deck;
  }

  function ensureDecks() {
    if (disposed || !available) return null;
    if (decks) return decks;
    try {
      const d0 = buildDeck(0);
      const d1 = buildDeck(1);
      if (!d0 || !d1) {
        available = false;
        initError = "HTML5 Audio is unavailable in this browser.";
        return null;
      }
      decks = [d0, d1];
      activeIndex = 0;
      return decks;
    } catch (error) {
      available = false;
      initError = error && error.message ? error.message : "Failed to initialize audio playback.";
      decks = null;
      return null;
    }
  }

  function playDeckSafe(deck) {
    if (!deck || disposed) return false;
    deck.playing = true;
    metrics.playCalls += 1;
    try {
      const result = deck.el.play();
      if (result && typeof result.catch === "function") {
        result.catch(() => {
          metrics.playErrors += 1;
        });
      }
      return true;
    } catch {
      metrics.playErrors += 1;
      deck.playing = false;
      return false;
    }
  }

  function shouldPlayNow() {
    if (disposed || hidden) return false;
    if (previewing) return true;
    return enabled && sessionActive && !sessionPaused;
  }

  function beginLoopCrossfade(remainingMs) {
    if (!decks || crossfading || !shouldPlayNow()) return;
    const outgoing = decks[activeIndex];
    const nextIndex = activeIndex === 0 ? 1 : 0;
    const incoming = decks[nextIndex];
    const fadeMs = clamp(remainingMs, 250, AUDIO_CONFIG.crossfadeSec * 1000);

    crossfading = true;
    metrics.crossfadesStarted += 1;
    activeIndex = nextIndex;

    pauseDeck(incoming, { resetTime: true });
    playDeckSafe(incoming);
    startFade(incoming, effectiveTargetVolume(), fadeMs);
    startFade(outgoing, 0, fadeMs, () => {
      pauseDeck(outgoing, { resetTime: true });
      crossfading = false;
      metrics.crossfadesCompleted += 1;
    });
  }

  function startPlayback({ fadeMs = AUDIO_CONFIG.fadeInMs, resetTime = false } = {}) {
    if (!ensureDecks()) return false;
    const active = decks[activeIndex];
    const standby = decks[activeIndex === 0 ? 1 : 0];
    if (!crossfading) {
      pauseDeck(standby, { resetTime: true });
    }
    if (resetTime) {
      try {
        active.el.currentTime = 0;
      } catch {
        // Ignore
      }
    }
    if (!active.playing) {
      playDeckSafe(active);
    }
    startFade(active, effectiveTargetVolume(), fadeMs);
    return true;
  }

  function stopPlayback({ fadeMs = AUDIO_CONFIG.fadeOutMs, resetTime = false } = {}) {
    if (!decks) return;
    crossfading = false;
    for (const deck of decks) {
      if (!deck.playing && deck.level === 0) {
        if (resetTime) pauseDeck(deck, { resetTime: true });
        continue;
      }
      startFade(deck, 0, fadeMs, () => {
        pauseDeck(deck, { resetTime });
      });
    }
  }

  function syncActiveGain(fadeMs = AUDIO_CONFIG.volumeFadeMs) {
    if (!decks) return;
    const target = effectiveTargetVolume();
    const active = decks[activeIndex];
    if (active.playing) {
      startFade(active, target, fadeMs);
    }
  }

  function cancelPreview({ immediate = false } = {}) {
    if (!previewing && previewTimer === null) return;
    previewToken += 1;
    clearPreviewTimer();
    previewing = false;
    if (!shouldPlayNow()) {
      stopPlayback({ fadeMs: immediate ? 0 : AUDIO_CONFIG.pauseFadeMs, resetTime: false });
    } else {
      syncActiveGain(AUDIO_CONFIG.volumeFadeMs);
    }
  }

  // --- Public API ---

  function initFromUserGesture() {
    if (disposed) return false;
    return Boolean(ensureDecks());
  }

  function setEnabled(nextEnabled) {
    const next = Boolean(nextEnabled);
    if (next === enabled) return;
    enabled = next;
    cancelPreview({ immediate: !enabled });

    if (enabled) {
      ensureDecks();
      if (sessionActive && !sessionPaused && !hidden) {
        startPlayback({ fadeMs: AUDIO_CONFIG.fadeInMs });
      }
    } else {
      stopPlayback({ fadeMs: AUDIO_CONFIG.pauseFadeMs, resetTime: false });
    }
  }

  function setMuted(nextMuted) {
    const next = Boolean(nextMuted);
    if (next === muted) return;
    muted = next;
    syncActiveGain(AUDIO_CONFIG.muteFadeMs);
  }

  function setVolume(nextVolume) {
    const clamped = clamp(Number(nextVolume), 0, 1);
    if (!Number.isFinite(clamped)) return;
    volume = clamped;
    syncActiveGain(AUDIO_CONFIG.volumeFadeMs);
  }

  function onSessionStart() {
    cancelPreview({ immediate: true });
    sessionActive = true;
    sessionPaused = false;
    if (!enabled || hidden) return;
    startPlayback({ fadeMs: AUDIO_CONFIG.fadeInMs });
  }

  function onPause() {
    if (!sessionActive) return;
    sessionPaused = true;
    if (!previewing) {
      stopPlayback({ fadeMs: AUDIO_CONFIG.pauseFadeMs, resetTime: false });
    }
  }

  function onResume() {
    if (!sessionActive) return;
    sessionPaused = false;
    if (!enabled || hidden) return;
    startPlayback({ fadeMs: AUDIO_CONFIG.fadeInMs });
  }

  function onSessionComplete() {
    sessionActive = false;
    sessionPaused = false;
    if (!previewing) {
      stopPlayback({ fadeMs: AUDIO_CONFIG.fadeOutMs, resetTime: false });
    }
  }

  function onStop() {
    cancelPreview({ immediate: false });
    sessionActive = false;
    sessionPaused = false;
    stopPlayback({ fadeMs: AUDIO_CONFIG.fadeOutMs, resetTime: false });
  }

  function onReset() {
    cancelPreview({ immediate: true });
    sessionActive = false;
    sessionPaused = false;
    stopPlayback({ fadeMs: AUDIO_CONFIG.pauseFadeMs, resetTime: true });
  }

  function onClose() {
    cancelPreview({ immediate: false });
    sessionActive = false;
    sessionPaused = false;
    stopPlayback({ fadeMs: AUDIO_CONFIG.fadeOutMs, resetTime: false });
  }

  function setHidden(isHidden) {
    const next = Boolean(isHidden);
    if (next === hidden) return;
    hidden = next;
    if (hidden) {
      cancelPreview({ immediate: true });
      stopPlayback({ fadeMs: 0, resetTime: false });
    } else if (enabled && sessionActive && !sessionPaused) {
      startPlayback({ fadeMs: AUDIO_CONFIG.fadeInMs });
    }
  }

  function previewSound() {
    if (disposed || hidden) return false;
    cancelPreview({ immediate: true });
    if (!ensureDecks()) return false;

    previewing = true;
    metrics.previewsStarted += 1;
    const token = ++previewToken;
    const keepRunningAfter = enabled && sessionActive && !sessionPaused;

    startPlayback({ fadeMs: AUDIO_CONFIG.fadeInMs });

    const fadeOutAtMs = Math.max(400, AUDIO_CONFIG.previewDurationMs - AUDIO_CONFIG.fadeOutMs);
    previewTimer = scheduleTimer(() => {
      if (token !== previewToken || disposed) return;
      previewTimer = null;
      previewing = false;
      if (!keepRunningAfter && !shouldPlayNow()) {
        stopPlayback({ fadeMs: AUDIO_CONFIG.fadeOutMs, resetTime: false });
      }
    }, fadeOutAtMs);

    return true;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    previewToken += 1;
    clearPreviewTimer();
    if (fadeInterval !== null) {
      cancelInterval(fadeInterval);
      fadeInterval = null;
    }
    previewing = false;
    sessionActive = false;
    sessionPaused = false;
    crossfading = false;
    if (decks) {
      for (const deck of decks) {
        pauseDeck(deck, { resetTime: true });
        if (typeof deck.el.removeEventListener === "function") {
          if (deck.onTimeUpdate) deck.el.removeEventListener("timeupdate", deck.onTimeUpdate);
          if (deck.onEnded) deck.el.removeEventListener("ended", deck.onEnded);
          if (deck.onError) deck.el.removeEventListener("error", deck.onError);
        }
      }
      decks = null;
    }
  }

  function getState() {
    const active = decks ? decks[activeIndex] : null;
    const isPlaying = Boolean(decks && decks.some((d) => d.playing));
    return {
      src,
      enabled,
      muted,
      volume,
      available,
      initError,
      hidden,
      sessionActive,
      sessionPaused,
      previewing,
      initialized: Boolean(decks),
      playing: isPlaying,
      crossfading,
      activeDeck: activeIndex,
      activeLevel: active ? active.level : 0,
      hasFadeInterval: fadeInterval !== null,
      hasPreviewTimer: previewTimer !== null,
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
    onSessionStart,
    onPause,
    onResume,
    onSessionComplete,
    onStop,
    onReset,
    onClose,
    setHidden,
    previewSound,
    cancelPreview,
    dispose,
    getState,
    getMetrics,
  };
}
