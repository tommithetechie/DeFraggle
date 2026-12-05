# DeFraggle v0.4 — Mechanical Hard Drive Audio Report

Branch: `feature/mechanical-audio` (based on `main` at `9cdbaf8`, verified v0.3 Endless implementation)

---

## 1. Acoustic Research & Reference Sources

Before designing the synthesizer, historical acoustic characteristics of 1995–2002 Parallel ATA (IDE) mechanical hard drives were researched across major manufacturers and acoustic engineering references. All synthesis in DeFraggle is **100% procedural**; no copyrighted audio recordings were copied, bundled, or redistributed.

### Historical Drive Characteristics (1995–2002)

- **Quantum (Fireball TM/ST/EX, Bigfoot):** Known for a warm, bass-rich mechanical "grumble" during random seeks and defragmentation; oversized 5.25" *Bigfoot* enclosures added lower-pitched chassis resonance.
- **Maxtor (DiamondMax / 7000–9000 series):** Characterized by a noticeable spin-up whine and energetic, sharp clicking during rapid seeks on 7,200 RPM models.
- **Seagate (Medalist, Barracuda ATA II–IV):** Spanned hollow, coarse steel-case knocks on mid-90s *Medalist* units through the milestone fluid-dynamic bearing (FDB) and Automatic Acoustic Management (AAM) hush of the early-2000s *Barracuda ATA IV*.
- **Western Digital (Caviar AC series):** Recognizable dry, hollow, muffled-typewriter rattle during sustained disk access on Windows 95/98 desktops.
- **IBM (Deskstar DTTA / GXP series):** Fast 7,200 RPM voice-coil actuators producing crisp, tight, high-frequency typewriter-like seek ticks.

### Physical Acoustic Mechanisms Modeled

1. **Spindle Rotational Fundamentals & Harmonics:**
   - 4,500 RPM = `75 Hz` fundamental (`150, 225, 300 Hz` harmonics)
   - 5,400 RPM = `90 Hz` fundamental (`180, 270, 450 Hz` harmonics)
   - 7,200 RPM = `120 Hz` fundamental (`240, 360, 720 Hz` harmonics; 2nd and 3rd harmonics intersect the `250–450 Hz` 3.5" platter-stack structural resonance band)
2. **Bearings & Aerodynamic Windage:**
   - 1995–2000 ball-bearing motors generate soft broadband windage plus subtle mid-high bearing raceway texture (`950–2100 Hz`), whereas Fluid Dynamic Bearing (FDB) drives replace metal-on-metal ball texture with a smoother, low-level hydrodynamic hush.
   - Reference methodology: SilentPCReview (SPCR) spectral analysis emphasis on avoiding fatiguing narrowband whines in the ear's sensitive `1–4 kHz` band and modeling PC chassis acoustic coupling.
3. **Voice-Coil Actuator (VCA) Two-Part Seek Transients:**
   - Real seeks consist of an initial acceleration torque impulse (low-mid chassis/bay thump `150–300 Hz` + modal arm/cover knock `800–2200 Hz`, `4–16 ms`) followed on longer seeks by a braking/settling clack (`5–18 ms` later) rather than periodic electronic beeps or metallic "click-of-death" slams.
4. **Spin-Up, Spin-Down, and Thermal/Servo Recalibration:**
   - Power-on sweeps spindle fundamentals and airflow upward over ~`1.8–2.6 s`, finishing with a brief Track-0 head-unpark calibration tick sequence.
   - Power-off parks the actuator with a single soft clack and coasts rotational pitch smoothly down into silence over ~`1.5–2.2 s`.
   - Idle sessions produce occasional, subtle servo/thermal calibration double-ticks rather than steady chatter.

---

## 2. Audio Synthesis Architecture (`js/audio.js`)

DeFraggle uses a modular, zero-dependency Web Audio API engine (`createAudioEngine`) with a single lazily initialized `AudioContext`:

```
[Spindle Harmonic Bank + Slow Drift LFO + Windage/Bearing Loop] ──┐
                                                                  ├──► [Chassis Bus]
[Ephemeral Voice-Coil Transients (capped at 8 active voices)] ────┘         │
                                                                            ▼
                                                        [Low-Shelf + Body Peak + High-Cut]
                                                                            │
                                                                            ▼
                                                             [DynamicsCompressorNode]
                                                                            │
                                                                            ▼
                                                      [masterGain (perceptual curve)]
                                                                            │
                                                                            ▼
                                                         [muteGain (smooth 25ms ramp)]
                                                                            │
                                                                            ▼
                                                                   [ctx.destination]
```

### Key Synthesis Components

- **Shared Pre-Generated Buffers (allocated once per `AudioContext`):**
  - `windage` (`3.0 s` mono): 4-pole pink/brown-tilted aerodynamic noise with an `80 ms` equal-power loop seam crossfade so multi-hour looping never clicks.
  - `transient` (`0.35 s` mono): Crisp mechanical broadband texture sliced at randomized offsets on every seek/chatter click so consecutive clicks never sound identical.
- **Spindle Motor Rig:** 3–4 harmonic oscillators (`sine`/`triangle`) routed through a warm lowpass filter modulated by a slow `0.15–0.29 Hz` drift LFO (preventing static synthesizer drone), combined with dual bandpass filters (`airflowFilter` + `bearingFilter`) fed by the looping `windage` buffer.
- **Chassis Bus:** Shared `lowshelf` + `peaking` body resonance + `lowpass` enclosure rolloff simulating a hard drive mounted inside a closed steel beige-box tower rather than a raw close-miked oscillator.
- **Actuator Transient Voices:** Each voice pairs a pitch-dropping low-mid torque oscillator (`bodyOsc`) with a resonant bandpass-filtered noise slice (`knockFilter`), randomized in pitch (`±10–16%`), amplitude (`±22–30%`), and platter track position (`±6%`). Longer virtual seeks trigger a delayed secondary deceleration clack.
- **Click-Free Parameter Ramping:** All volume, mute, layer toggle, profile, spin-up, and spin-down transitions use safe `cancelScheduledValues` + `setValueAtTime` + linear/exponential ramps (avoiding `cancelAndHoldAtTime`, which is unsupported in Firefox, and clamping exponential targets strictly `> 0`).

---

## 3. Sound Profiles & Configurable Parameters

All acoustic parameters are centralized in `AUDIO_DEFAULTS`, `AUDIO_CONFIG`, and `AUDIO_PROFILES` in `js/audio.js`.

| Profile ID | UI Label | RPM (`f0`) | Spindle Level | Bearing Band | Seek Body / Knock / Clack | Chassis High-Cut | Spin-Up / Down |
|---|---|---:|---:|---:|---|---:|---:|
| `classic1998` *(default)* | Classic IDE (1998) | 5,400 (`90 Hz`) | `0.24` | `1380 Hz` (`Q 1.5`) | `225 / 1180 / 2150 Hz` | `4800 Hz` | `2.10 s / 1.75 s` |
| `clunky1995` | Clunky HDD (1995) | 4,500 (`75 Hz`) | `0.31` | `980 Hz` (`Q 1.75`) | `162 / 830 / 1560 Hz` | `3800 Hz` | `2.60 s / 2.20 s` |
| `performance2000` | Performance HDD (2000) | 7,200 (`120 Hz`) | `0.25` | `2050 Hz` (`Q 2.1`) | `285 / 1680 / 2950 Hz` | `6200 Hz` | `1.85 s / 1.55 s` |
| `quiet` | Quiet HDD | 5,400 (`90 Hz`) | `0.13` | `720 Hz` (`Q 0.9`) | `185 / 920 / 1580 Hz` | `2600 Hz` | `1.95 s / 1.55 s` |

### Default Settings (`AUDIO_DEFAULTS`)

- `enabled`: `false` (disabled by default; zero `AudioContext` allocation until user opt-in or Preview)
- `muted`: `false` (independent taskbar `#task-mute` toggle)
- `volume`: `0.25` (25% conservative initial volume, mapped via `volume^1.45 * 0.9`)
- `profile`: `"classic1998"`
- `spindleEnabled`: `true`
- `seekEnabled`: `true`
- `spinTransitionsEnabled`: `true`

---

## 4. Integration With Simulation Events

`js/main.js` summarizes activity **once per animation frame** (never per individual cluster move) and forwards it to `audio.onActivity(event)`:

- **Analyze:** Tracks whether cluster scanning crossed file/fragment boundaries (`crossedBoundary`); triggers light sequential read chatter with occasional soft seeks.
- **Relocate:** Aggregates per-frame move count, normalized virtual seek distance (`maxDistance`, `avgDistance`), head position, and `groupId` transitions; longer distances produce deeper torque thumps and two-part accelerate/brake seek clacks paired with trailing write chatter.
- **Compact:** Produces recognizable rhythmic-organic bursts of back-and-forth chatter with stronger double-seeks when transitioning to a new file group.
- **Endless Background Activity:** Distinguishes file `create` (allocation seek + write burst), `delete` (crisp FAT/directory double-tick), and `modify` (moderate seek + short read/write ripple).
- **Idle / Pass-Pause:** Halts active chatter immediately; keeps spindle hum running and schedules occasional subtle idle calibration (`5.5–12.5 s` randomized window).
- **Pause / Resume:** Pause emits a single soft settle click, halts active chatter and idle calibration, and preserves spindle hum; Resume restores activity cleanly.
- **Stop / Reset / Close / Page Navigation:** Stop and Close trigger natural spin-down into silence; Reset performs a fast clean stop/spin-down; `pagehide` and `beforeunload` immediately dispose the audio graph.
- **High-Speed Aggregation (Fast / Turbo):** Enforces per-phase/per-speed minimum intervals (`26–85 ms` scaled by profile and randomized `±22%`) plus natural controller cadence breathing gaps (`42–95 ms` every `5–11` bursts) so Turbo (`600` moves/sec) sounds like an intensely busy vintage drive rather than an unintelligible buzz.

---

## 5. Performance & Resource Management

- **Single `AudioContext`:** Lazily created on user gesture (enabling audio, clicking Preview, or starting a session while enabled) and reused across all profiles, previews, and Endless cycles.
- **Shared Buffers:** Only 2 `AudioBuffer` objects (`windage` and `transient`) are ever allocated for the entire lifetime of the page.
- **Strict Voice Cap:** `AUDIO_CONFIG.maxActiveVoices = 8`. Excess bursts at Turbo speed are dropped cleanly rather than flooding the audio graph.
- **Guaranteed Node Cleanup:** Every transient voice registers `onended` handlers that stop and `.disconnect()` all oscillators, buffer sources, filters, and gains, backed by a periodic expiration sweep and immediate teardown on `stop`/`reset`/`disable`/`hidden`/`dispose`.
- **Bounded Timers:** At most one timer per purpose (`spinTimer`, `idleCalTimer`, `postCompleteTimer`) plus token-guarded preview timers; all timers are cleared on cancellation, disable, hide, or disposal.
- **Zero Idle CPU:** When disabled, hidden, or spun down after Stop/Reset/Close, the spindle rig is torn down and `AudioContext.suspend()` is called.

---

## 6. Actual Test Results

### Unit & Lifecycle Suite (`npm run test:unit`)

- `test/invariants.mjs`: **Passed** (400 seeded drives C–F, regressions, atomic moves, interrupted playback)
- `test/animate.mjs`: **Passed** (30/60/120/144 Hz consistency, `setMode()`, pause/resume/hidden exclusion)
- `test/activity.mjs`: **Passed** (480 multi-drive cycles + 500-cycle extended Endless run)
- `test/audio.mjs`: **Passed** (defaults, lazy initialization, unavailable-API fallback, enable/disable, spin-up/down, all 4 profiles, volume clamping, mute, pause/resume, idle calibration, stop/reset/close, preview-while-disabled, hidden-tab suspend/resume, and a 50-cycle Turbo Endless stress run verifying `1` AudioContext, `2` buffers, `<= 8` active voices, `100%` voice cleanup, and `0` retained timers)

### Multi-Browser Playwright Suite (`npm run test:browser`)

Verified across all three engines with **0 console errors** and **0 page errors**:

- **Chromium:** Passed (all existing v0.2/v0.3 checks + Sound Properties dialog, focus trap & Escape restore, Preview while disabled, enable/profile/volume/layer controls, taskbar Mute toggle, Endless multi-pass audio bounds, Pause/Resume, hidden-tab suspension, Stop/Close spin-down, disable cleanup, maximized & mobile zero-overflow)
- **Firefox:** Passed
- **WebKit:** Passed

### Headless `OfflineAudioContext` Waveform Verification (Chromium, 25% volume, 3.0 s render)

| Profile | RPM | Peak | Peak (dBFS) | RMS (dBFS) | Zero-Crossing Rate | Clipped |
|---|---:|---:|---:|---:|---:|---|
| `classic1998` | 5,400 | `0.1110` | `-19.1 dBFS` | `-29.8 dBFS` | `221 Hz` | No |
| `clunky1995` | 4,500 | `0.1156` | `-18.7 dBFS` | `-27.6 dBFS` | `212 Hz` | No |
| `performance2000` | 7,200 | `0.1030` | `-19.7 dBFS` | `-31.0 dBFS` | `286 Hz` | No |
| `quiet` | 5,400 | `0.1044` | `-19.6 dBFS` | `-31.5 dBFS` | `181 Hz` | No |

### Real-Browser Soak Test (Chromium, Turbo, Drive C, Audio Enabled, 12 seconds + Stop)

| Time | Passes | Relocated | DOM Nodes | Used JS Heap | AudioContexts | Buffers | Active Voices | Voices Created / Cleaned | Dropped by Cap |
|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|
| 0 s | 0 | 0 | 234 | 7.94 MB | 1 | 2 | 1 | 1 / 0 | 0 |
| 3 s | 0 | 1,670 | 234 | 8.49 MB | 1 | 2 | 1 | 284 / 283 | 54 |
| 6 s | 1 | 3,084 | 234 | 9.79 MB | 1 | 2 | 6 | 548 / 542 | 84 |
| 9 s | 3 | 4,135 | 234 | 3.70 MB | 1 | 2 | 6 | 773 / 767 | 105 |
| 12 s | 4 | 5,546 | 234 | 3.72 MB | 1 | 2 | 7 | 1,039 / 1,032 | 134 |
| Post-Stop | 4 | 5,546 | 234 | — | 1 | 2 | **0** | **1,044 / 1,044** | 135 |

After Stop completed spin-down: `powerState === "off"`, `spindleActive === false`, `activeVoiceCount === 0`, `pendingTimers === 0`, and `100%` of transient voices were cleaned up.

---

## 7. Listening Tests & Known Limitations

- **No human subjective listening evaluation yet:** All verification in this automated build environment was performed via headless Playwright, Node unit/lifecycle tests, and `OfflineAudioContext` waveform metrics. **Automated tests cannot verify subjective nostalgic realism.** Please listen directly through desktop speakers and headphones across all four profiles, Slow/Normal/Fast/Turbo speeds, and extended Endless playback before finalizing parameter values.
- **Inherent limits of pure procedural synthesis:** Real mechanical hard drives exhibit complex micro-resonances from cast-aluminum housings, steel mounting rails, and magnetic head suspension assemblies. Pure Web Audio synthesis captures the rotational hum, bearing airflow, and two-part modal knock very cleanly with zero asset weight, but if critical listening finds the actuator transients slightly too "filtered-noise" or "synthetic" on headphones, a **hybrid approach** is recommended:
  - Keep the procedural spindle motor, spin-up/down pitch envelope, chassis EQ, and simulation-driven cadence engine in `js/audio.js`.
  - Optionally replace or blend the `transient` buffer with 4–8 short (`10–25 ms`) **CC0 / Public Domain** mechanical micro-click impulse samples (e.g., sourced from verified CC0 Freesound packs or self-recorded vintage hardware) with randomized pitch-rate (`0.88–1.14`) and bandpass variation.
- **Browser autoplay policies:** Some strict browser configurations may delay `AudioContext.resume()` until a direct button click if settings are changed programmatically; clicking **Preview Sound**, **Defragment**, or toggling the **Enable hard drive sounds** checkbox provides a valid user gesture across Chromium, Firefox, and WebKit.

---

## 8. Recommended Parameters for Acoustic Tuning

Every key acoustic knob lives in `js/audio.js` inside `AUDIO_CONFIG` and `AUDIO_PROFILES.<profile>`:

1. **Overall loudness & 25% comfort level:**
   - `AUDIO_CONFIG.masterCeiling` (`0.9`) and `AUDIO_CONFIG.volumeCurveExponent` (`1.45`). Lower `masterCeiling` or raise `volumeCurveExponent` (e.g. `1.7`) if 25% feels too loud on sensitive headphones.
2. **Spindle warmth vs. hum prominence:**
   - `profile.spindle.level` (`0.13–0.31`) — overall motor hum level.
   - `profile.spindle.bearingLevel` & `bearingFreqHz` — adjusts the subtle ball-bearing whir; lower `bearingLevel` or `bearingQ` if it sounds too airy/whiny.
   - `profile.spindle.toneLowpassHz` — lower to warm up motor harmonics, raise for more audible metallic whine.
3. **Actuator click character (hollow knock vs. sharp tick):**
   - `profile.seek.bodyFreqHz` & `bodyWeight` — deeper thump / PC case thud.
   - `profile.seek.knockFreqHz`, `knockQ`, & `knockDecayMs` — the core "tock/clack" resonance. Higher `knockQ` (`6–8`) sounds more hollow/metallic; lower `knockQ` (`2.5–4`) sounds softer and more muffled.
   - `profile.seek.clackFreqHz` & `clackWeight` — crispness of the secondary braking click.
   - `profile.chassis.highCutFreqHz` — global "PC case panel" warmth filter (`2600–6200 Hz`). Lowering this quickly tames any perceived harshness.
4. **Turbo/Fast burst density & rhythm:**
   - `AUDIO_CONFIG.rateLimitsMs` — increase values (e.g., `turbo: 38–45`) for sparser, calmer chatter at high speeds.
   - `AUDIO_CONFIG.burstCadence` — adjust `minBurstsBeforeGap`, `maxBurstsBeforeGap`, and `gapMinMs`/`gapMaxMs` to tune the natural breathing rhythm during long Endless Turbo runs.
